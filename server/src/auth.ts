import 'dotenv/config';
import { Router, Request, Response, NextFunction } from 'express';
import { sign, verify } from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { ClinicType, Role, VerificationStatus } from '@prisma/client';
import { prisma } from './lib/prisma.js';
import { withDatabaseRetry } from './lib/retryDatabase.js';

export interface AuthClaims {
  userId: string;
  role: Role;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthClaims;
    }
  }
}

const router = Router();

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured');
  }
  return secret;
}

function issueToken(claims: AuthClaims): string {
  return sign(claims, jwtSecret(), { expiresIn: '7d' });
}

export function assertAuthConfiguration() {
  const secret = jwtSecret();
  if (secret.trim().length < 32 || /^(replace|change|your_)/i.test(secret.trim())) {
    throw new Error('JWT_SECRET must be a non-placeholder value with at least 32 characters');
  }
}

export function verifyAuthToken(token: string): AuthClaims {
  const decoded = verify(token, jwtSecret());
  if (typeof decoded === 'string' || typeof decoded.userId !== 'string' ||
    !Object.values(Role).includes(decoded.role as Role)) {
    throw new Error('Invalid authentication token');
  }
  return { userId: decoded.userId, role: decoded.role as Role };
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authorization = req.header('authorization');
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    req.auth = verifyAuthToken(token);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.auth.role)) {
      return res.status(403).json({ error: 'You do not have permission to access this resource' });
    }
    return next();
  };
}

export async function requireVerified(req: Request, res: Response, next: NextFunction) {
  if (!req.auth) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    if (await accountVerificationStatus(req.auth.userId, req.auth.role) !== VerificationStatus.VERIFIED) {
      return res.status(403).json({ error: 'Your account is waiting for verification' });
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

export async function canManageQueue(user: AuthClaims, doctorId: string): Promise<boolean> {
  if (user.role === Role.DOCTOR) {
    return withDatabaseRetry(() =>
      prisma.doctor.findFirst({ where: { id: doctorId, userId: user.userId } })
    ).then(Boolean);
  }
  if (user.role === Role.RECEPTIONIST) {
    const [receptionist, doctor] = await Promise.all([
      withDatabaseRetry(() => prisma.user.findUnique({ where: { id: user.userId }, select: { clinicId: true } })),
      withDatabaseRetry(() => prisma.doctor.findUnique({ where: { id: doctorId }, select: { clinicId: true } }))
    ]);
    return Boolean(receptionist?.clinicId && doctor?.clinicId === receptionist.clinicId);
  }
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function queueIdForUser(user: { id: string; role: Role; clinicId: string | null }): Promise<string | undefined> {
  if (user.role === Role.DOCTOR) {
    const doctor = await withDatabaseRetry(() => prisma.doctor.findUnique({
      where: { userId: user.id },
      select: { queues: { orderBy: { date: 'desc' }, take: 1, select: { id: true } } }
    }));
    return doctor?.queues[0]?.id;
  }
  const clinicId = user.clinicId;
  if (user.role === Role.RECEPTIONIST && clinicId) {
    const queue = await withDatabaseRetry(() => prisma.queue.findFirst({
      where: { clinicId },
      orderBy: [{ date: 'desc' }, { id: 'asc' }],
      select: { id: true }
    }));
    return queue?.id;
  }
  return undefined;
}

router.post('/patient/register', async (req, res, next) => {
  const body: unknown = req.body;
  const name = isRecord(body) ? body.name : undefined;
  const phone = isRecord(body) ? body.phone : undefined;
  const password = isRecord(body) ? body.password : undefined;
  if (typeof name !== 'string' || name.trim().length < 2 ||
    typeof phone !== 'string' || phone.trim().length < 7 || phone.trim().length > 20 ||
    typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Provide your name, a valid phone number, and a password with at least 8 characters' });
  }

  const normalizedPhone = phone.trim();
  try {
    const existing = await prisma.user.findUnique({ where: { phone: normalizedPhone } });
    if (existing?.role !== undefined && existing.role !== Role.PATIENT) {
      return res.status(409).json({ error: 'This phone number is associated with a staff account' });
    }
    if (existing?.passwordHash) {
      return res.status(409).json({ error: 'An account already exists for this phone number. Sign in instead.' });
    }
    if (existing) {
      const appointments = await prisma.token.count({ where: { patientId: existing.id } });
      if (appointments > 0) {
        return res.status(409).json({ error: 'This phone number is linked to existing appointments. Contact the clinic to set up password access.' });
      }
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const patient = existing
      ? await prisma.user.update({ where: { id: existing.id }, data: { name: name.trim(), passwordHash } })
      : await prisma.user.create({ data: { name: name.trim(), phone: normalizedPhone, passwordHash, role: Role.PATIENT } });
    return res.json({
      token: issueToken({ userId: patient.id, role: Role.PATIENT }),
      user: { id: patient.id, name: patient.name, phone: patient.phone, role: patient.role }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/patient/login', async (req, res, next) => {
  const body: unknown = req.body;
  const phone = isRecord(body) ? body.phone : undefined;
  const password = isRecord(body) ? body.password : undefined;
  if (typeof phone !== 'string' || phone.trim().length < 7 || phone.trim().length > 20 ||
    typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'A valid phone number and password are required' });
  }
  try {
    const patient = await prisma.user.findUnique({ where: { phone: phone.trim() } });
    const validPassword = patient?.role === Role.PATIENT && patient.passwordHash
      ? await bcrypt.compare(password, patient.passwordHash)
      : false;
    if (!patient || patient.role !== Role.PATIENT || !validPassword) {
      return res.status(401).json({ error: 'Invalid phone number or password' });
    }
    return res.json({
      token: issueToken({ userId: patient.id, role: Role.PATIENT }),
      user: { id: patient.id, name: patient.name, phone: patient.phone, role: patient.role }
    });
  } catch (error) {
    return next(error);
  }
});

async function passwordLogin(req: Request, res: Response, next: NextFunction, expectedRole?: Role) {
  const body: unknown = req.body;
  const email = isRecord(body) ? body.email : undefined;
  const password = isRecord(body) ? body.password : undefined;
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  try {
    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (process.env.DEMO_MODE !== 'true' && password === 'password123') {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    const validPassword = user?.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!user || !validPassword || (expectedRole && user.role !== expectedRole) ||
      (expectedRole === undefined && user.role !== Role.DOCTOR && user.role !== Role.RECEPTIONIST)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const verificationStatus = await accountVerificationStatus(user.id, user.role);
    const queueId = await queueIdForUser(user);
    return res.json({
      token: issueToken({ userId: user.id, role: user.role }),
      user: { id: user.id, name: user.name, email: user.email, role: user.role, queueId },
      verificationStatus
    });
  } catch (error) {
    return next(error);
  }
}

export async function accountVerificationStatus(userId: string, role: Role): Promise<VerificationStatus> {
  if (role === Role.ADMIN || role === Role.PATIENT) {
    return VerificationStatus.VERIFIED;
  }
  if (role === Role.DOCTOR) {
    const doctor = await withDatabaseRetry(() => prisma.doctor.findUnique({
      where: { userId },
      select: { verificationStatus: true, clinic: { select: { verificationStatus: true } } }
    }));
    if (doctor?.verificationStatus === VerificationStatus.REJECTED ||
      doctor?.clinic.verificationStatus === VerificationStatus.REJECTED) {
      return VerificationStatus.REJECTED;
    }
    return doctor && doctor.verificationStatus === VerificationStatus.VERIFIED &&
      doctor.clinic.verificationStatus === VerificationStatus.VERIFIED
      ? VerificationStatus.VERIFIED
      : VerificationStatus.PENDING;
  }
  const user = await withDatabaseRetry(() => prisma.user.findUnique({
    where: { id: userId },
    select: { clinic: { select: { verificationStatus: true } } }
  }));
  if (user?.clinic?.verificationStatus === VerificationStatus.REJECTED) {
    return VerificationStatus.REJECTED;
  }
  return user?.clinic?.verificationStatus === VerificationStatus.VERIFIED
    ? VerificationStatus.VERIFIED
    : VerificationStatus.PENDING;
}

router.post('/staff/login', (req, res, next) => passwordLogin(req, res, next));
router.post('/admin/login', (req, res, next) => passwordLogin(req, res, next, Role.ADMIN));

router.post('/staff/register', async (req, res, next) => {
  const body: unknown = req.body;
  if (!isRecord(body) || typeof body.name !== 'string' || typeof body.email !== 'string' ||
    typeof body.password !== 'string' || body.password.length < 8 ||
    (body.role !== Role.DOCTOR && body.role !== Role.RECEPTIONIST)) {
    return res.status(400).json({ error: 'Provide name, email, password (8+ characters), and a valid staff role' });
  }

  try {
    const email = body.email.trim().toLowerCase();
    if (await prisma.user.findUnique({ where: { email } })) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    if (body.role === Role.DOCTOR) {
      const clinicInput = body.clinic;
      if (!isRecord(clinicInput) || typeof clinicInput.name !== 'string' ||
        typeof clinicInput.address !== 'string' || typeof clinicInput.registrationNumber !== 'string' ||
        typeof body.specialty !== 'string' || typeof body.medicalRegNumber !== 'string') {
        return res.status(400).json({ error: 'Doctor registration requires specialty, medical registration number, and clinic details' });
      }
      const clinicType = Object.values(ClinicType).includes(clinicInput.type as ClinicType)
        ? clinicInput.type as ClinicType
        : ClinicType.CLINIC;
      const passwordHash = await bcrypt.hash(body.password, 10);
      const created = await prisma.$transaction(async (transaction) => {
        const clinic = await transaction.clinic.create({
          data: {
            name: clinicInput.name as string,
            address: clinicInput.address as string,
            registrationNumber: clinicInput.registrationNumber as string,
            type: clinicType
          }
        });
        const user = await transaction.user.create({
          data: {
            name: body.name as string,
            email,
            phone: typeof body.phone === 'string' ? body.phone.trim() : undefined,
            passwordHash,
            role: Role.DOCTOR
          }
        });
        const doctor = await transaction.doctor.create({
          data: {
            userId: user.id,
            clinicId: clinic.id,
            specialty: body.specialty as string,
            medicalRegNumber: body.medicalRegNumber as string
          }
        });
        return { user, doctor };
      });
      return res.status(201).json({
        message: 'Registration submitted. Your account is waiting for verification.',
        user: { id: created.user.id, name: created.user.name, email: created.user.email, role: created.user.role },
        doctorId: created.doctor.id,
        verificationStatus: created.doctor.verificationStatus
      });
    }

    return res.status(400).json({ error: 'Receptionist registration requires a clinic invitation; self-joining is not allowed' });
  } catch (error) {
    return next(error);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const auth = req.auth;
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const user = await prisma.user.findUnique({
      where: { id: auth.userId },
      select: { id: true, name: true, email: true, phone: true, role: true, clinicId: true }
    });
    if (!user || user.role !== auth.role) {
      return res.status(401).json({ error: 'This account is no longer available' });
    }
    const verificationStatus = await accountVerificationStatus(user.id, user.role);
    const queueId = await queueIdForUser(user);
    return res.json({ user: { ...user, queueId, verificationStatus } });
  } catch (error) {
    return next(error);
  }
});

export const authRouter = router;
