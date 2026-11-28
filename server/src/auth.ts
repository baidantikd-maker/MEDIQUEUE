import 'dotenv/config';
import { Router, Request, Response, NextFunction } from 'express';
import { sign, verify } from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { ClinicType, Prisma, Role, VerificationStatus } from '@prisma/client';
import { prisma } from './lib/prisma.js';
import { withDatabaseRetry } from './lib/retryDatabase.js';
import { z } from 'zod';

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
const otpChallenges = new Map<string, { code: string; expiresAt: number }>();
const otpForDemo = '123456';
const patientRegistrationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(7).max(20),
  password: z.string().min(8).max(128)
});
const unifiedLoginSchema = z.object({
  identifier: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128)
});
const doctorRegistrationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(7).max(20),
  password: z.string().min(8).max(128),
  specialty: z.string().trim().min(2).max(100),
  practiceType: z.enum(['HOSPITAL', 'PRIVATE_CLINIC', 'BOTH']),
  registrationNumber: z.string().trim().min(1).max(100),
  clinicRegistrationNumber: z.string().trim().min(1).max(100).optional(),
  clinicName: z.string().trim().min(2).max(150),
  city: z.string().trim().min(2).max(100),
  address: z.string().trim().max(300).optional(),
  clinicId: z.string().uuid().optional()
});

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function uniqueConstraintField(error: unknown, hasClinicRegistrationNumber: boolean): string {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return 'unknown';
  const target = error.meta?.target;
  const fields = Array.isArray(target) ? target.map(String) : [String(target ?? '')];
  const targetText = fields.join(' ').toLowerCase();

  if (targetText.includes('email')) return 'email';
  if (targetText.includes('phone')) return 'phone';
  if (targetText.includes('medicalregnumber')) return 'registrationNumber';
  if (targetText.includes('registrationnumber')) {
    return hasClinicRegistrationNumber ? 'clinicRegistrationNumber' : 'registrationNumber';
  }
  return fields.filter(Boolean).join(', ') || 'unknown';
}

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

router.post('/patient/login', (req, res) => {
  if (process.env.DEMO_MODE !== 'true') {
    return res.status(503).json({ error: 'Patient OTP delivery is not configured' });
  }
  const phone = isRecord(req.body) ? req.body.phone : undefined;
  if (typeof phone !== 'string' || phone.trim().length < 7 || phone.trim().length > 20) {
    return res.status(400).json({ error: 'A valid phone number is required' });
  }
  const normalizedPhone = phone.trim();
  otpChallenges.set(normalizedPhone, { code: otpForDemo, expiresAt: Date.now() + 5 * 60 * 1000 });
  console.log(`[MediQueue demo OTP] ${otpForDemo}`);
  return res.json({ message: 'OTP sent. Use the demo code printed in the server console.' });
});

router.post('/patient/register', async (req, res, next) => {
  const parsed = patientRegistrationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Provide a valid name, email, phone, and password of at least 8 characters' });
  }

  try {
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const user = await withDatabaseRetry(() => prisma.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        phone: parsed.data.phone,
        passwordHash,
        role: Role.PATIENT
      },
      select: { id: true, name: true, email: true, phone: true, role: true }
    }));
    return res.status(201).json({
      token: issueToken({ userId: user.id, role: user.role }),
      user
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return res.status(409).json({ error: 'An account with this email or phone already exists' });
    }
    return next(error);
  }
});

router.post('/doctor/register', async (req, res, next) => {
  const parsed = doctorRegistrationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Doctor registration details are invalid',
      details: parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
        code: issue.code
      })),
      requestId: res.locals.requestId
    });
  }

  try {
    const data = parsed.data;
    const passwordHash = await bcrypt.hash(data.password, 12);
    const result = await withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
      let clinicId = data.clinicId;
      if (clinicId) {
        const clinic = await transaction.clinic.findUnique({
          where: { id: clinicId },
          select: { id: true, type: true, verificationStatus: true }
        });
        if (!clinic || clinic.type !== ClinicType.HOSPITAL ||
          clinic.verificationStatus !== VerificationStatus.VERIFIED) {
          return { error: 'clinicId must reference a verified hospital' as const };
        }
      } else {
        const clinic = await transaction.clinic.create({
          data: {
            name: data.clinicName,
            type: data.practiceType === 'HOSPITAL' ? ClinicType.HOSPITAL : ClinicType.CLINIC,
            registrationNumber: data.clinicRegistrationNumber ?? data.registrationNumber,
            city: data.city,
            address: data.address ?? '',
            verificationStatus: VerificationStatus.PENDING
          },
          select: { id: true }
        });
        clinicId = clinic.id;
      }

      const user = await transaction.user.create({
        data: {
          name: data.name,
          email: data.email,
          phone: data.phone,
          passwordHash,
          role: Role.DOCTOR
        },
        select: { id: true, name: true, email: true, phone: true, role: true }
      });
      const doctor = await transaction.doctor.create({
        data: {
          userId: user.id,
          clinicId,
          specialty: data.specialty,
          practiceType: data.practiceType,
          medicalRegNumber: data.registrationNumber,
          avgConsultMinutes: 10,
          verificationStatus: VerificationStatus.PENDING
        },
        select: { id: true, clinicId: true, verificationStatus: true, practiceType: true }
      });
      return { user, doctor };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));

    if ('error' in result) {
      return res.status(400).json({ error: result.error, requestId: res.locals.requestId });
    }
    return res.status(201).json({
      token: issueToken({ userId: result.user.id, role: result.user.role }),
      user: {
        ...result.user,
        verificationStatus: result.doctor.verificationStatus,
        clinicId: result.doctor.clinicId,
        doctorId: result.doctor.id,
        queueId: null,
        practiceType: result.doctor.practiceType
      }
    });
  } catch (error) {
    console.error(`[request ${res.locals.requestId}] Doctor registration failed`, error);
    if (isUniqueConstraintError(error)) {
      const field = uniqueConstraintField(error, Boolean(parsed.data.clinicRegistrationNumber));
      return res.status(409).json({
        error: `${field} is already registered`,
        field,
        requestId: res.locals.requestId
      });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      return res.status(409).json({
        error: 'Registration conflicted with another request; please retry',
        requestId: res.locals.requestId
      });
    }
    if (error instanceof Prisma.PrismaClientValidationError) {
      return res.status(400).json({
        error: 'Doctor registration data failed validation',
        details: error.message,
        requestId: res.locals.requestId
      });
    }
    return next(error);
  }
});

router.post('/patient/verify-otp', async (req, res, next) => {
  if (process.env.DEMO_MODE !== 'true') {
    return res.status(503).json({ error: 'Patient OTP verification is disabled outside demo mode' });
  }
  const body: unknown = req.body;
  const phone = isRecord(body) ? body.phone : undefined;
  const code = isRecord(body) ? body.otp : undefined;
  if (typeof phone !== 'string' || typeof code !== 'string') {
    return res.status(400).json({ error: 'Phone number and OTP are required' });
  }

  const normalizedPhone = phone.trim();
  const challenge = otpChallenges.get(normalizedPhone);
  if (!challenge || challenge.expiresAt < Date.now() || challenge.code !== code) {
    return res.status(401).json({ error: 'Invalid or expired OTP' });
  }
  otpChallenges.delete(normalizedPhone);

  try {
    const existing = await withDatabaseRetry(() => prisma.user.findUnique({ where: { phone: normalizedPhone } }));
    if (existing && existing.role !== Role.PATIENT) {
      return res.status(409).json({ error: 'This phone number is associated with a staff account' });
    }
    const patient = existing ?? await withDatabaseRetry(() => prisma.user.create({
      data: { name: normalizedPhone, phone: normalizedPhone, role: Role.PATIENT }
    }));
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
    const user = await withDatabaseRetry(() =>
      prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } })
    );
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

router.post('/login', async (req, res, next) => {
  const parsed = unifiedLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(401).json({ error: 'Invalid identifier or password' });
  }

  const identifier = parsed.data.identifier;
  const where = identifier.includes('@')
    ? { email: identifier.toLowerCase() }
    : { phone: identifier };
  try {
    const user = await withDatabaseRetry(() => prisma.user.findUnique({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        passwordHash: true,
        role: true,
        clinicId: true,
        doctor: { select: { id: true, clinicId: true } }
      }
    }));
    const passwordMatches = user?.passwordHash
      ? await bcrypt.compare(parsed.data.password, user.passwordHash)
      : false;
    if (!user || !passwordMatches ||
      (user.role !== Role.PATIENT && user.role !== Role.DOCTOR && user.role !== Role.RECEPTIONIST)) {
      return res.status(401).json({ error: 'Invalid identifier or password' });
    }

    const verificationStatus = await accountVerificationStatus(user.id, user.role);
    const responseUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      verificationStatus,
      clinicId: user.doctor?.clinicId ?? user.clinicId,
      doctorId: user.doctor?.id ?? null
    };
    return res.json({
      token: issueToken({ userId: user.id, role: user.role }),
      user: responseUser
    });
  } catch (error) {
    return next(error);
  }
});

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
