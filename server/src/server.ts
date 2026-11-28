import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { randomUUID } from 'node:crypto';
import { Server as SocketIOServer } from 'socket.io';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Prisma, Role, VerificationStatus } from '@prisma/client';
import cors, { type CorsOptions } from 'cors';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { z } from 'zod';
import { formatQueueToken, isBookingConcern, QueueEngine, specialtiesForSearch } from './queueEngine.js';
import { accountVerificationStatus, assertAuthConfiguration, authRouter, canManageQueue, requireAuth, requireRole, requireVerified, verifyAuthToken, type AuthClaims } from './auth.js';
import { prisma } from './lib/prisma.js';
import { withDatabaseRetry } from './lib/retryDatabase.js';
import type { QueueSnapshot } from './types.js';

assertAuthConfiguration();

const app = express();
const httpServer = createServer(app);
const allowedOrigins = new Set(
const defaultOrigins = ['https://mediqueue-one-phi.vercel.app', 'http://localhost:5173'];
const allowedOrigins = new Set([
  ...defaultOrigins,
  ...(process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/^["']|["']$/g, '').replace(/\/+$/, ''))
    .filter(Boolean)
]);
const vercelPreview = /^https:\/\/mediqueue[a-z0-9-]*\.vercel\.app$/;
console.log('CORS allowed origins:', [...allowedOrigins]);
const corsOptions: CorsOptions = {
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.has(origin) || vercelPreview.test(origin));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
};
function positiveIntegerEnv(name: string, defaultValue: number): number {
  const configuredValue = process.env[name];
  if (configuredValue === undefined) return defaultValue;
  const value = Number(configuredValue);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

const authRateLimitWindowMs = positiveIntegerEnv('AUTH_RATE_LIMIT_WINDOW_MS', 60_000);
const authRateLimitMax = positiveIntegerEnv('AUTH_RATE_LIMIT_MAX', 10);
const publicRateLimitWindowMs = positiveIntegerEnv('PUBLIC_RATE_LIMIT_WINDOW_MS', 60_000);
const publicRateLimitMax = positiveIntegerEnv('PUBLIC_RATE_LIMIT_MAX', 300);
if (authRateLimitMax * 60_000 < 10 * authRateLimitWindowMs) {
  throw new Error('AUTH_RATE_LIMIT_MAX must allow at least 10 attempts per minute');
}
const authRateLimiter = rateLimit({
  windowMs: authRateLimitWindowMs,
  limit: authRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  skipFailedRequests: false
});

app.use((req, res, next) => {
  const requestId = randomUUID();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
});

function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    void handler(req, res, next).catch(next);
  };
}

const io = new SocketIOServer(httpServer, {
  cors: corsOptions
});

app.set('trust proxy', 1);
app.use(helmet());
app.use(cors(corsOptions));
app.use(express.json());
app.use('/api/v1/auth', authRateLimiter, authRouter);

const publicReadLimiter = rateLimit({
  windowMs: publicRateLimitWindowMs,
  limit: publicRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false
});

const verificationDecisionSchema = z.object({
  approve: z.boolean(),
  reason: z.string().trim().max(500).optional()
});
const availabilitySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
  slotMinutes: z.number().int().min(5).max(240),
  capacity: z.number().int().min(1).max(100)
}).strict();

function utcDate(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function localCalendarDate(value: Date): Date {
  return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()));
}

async function ensureDoctorQueue(
  database: Pick<Prisma.TransactionClient, 'queue'>,
  doctorId: string,
  clinicId: string,
  date: Date
) {
  const queueDate = utcDate(date);
  return database.queue.upsert({
    where: { doctorId_date: { doctorId, date: queueDate } },
    create: { id: randomUUID(), doctorId, clinicId, date: queueDate },
    update: {},
    select: { id: true, status: true }
  });
}

async function backfillVerifiedDoctorQueues(): Promise<void> {
  const today = localCalendarDate(new Date());
  const tomorrow = new Date(today);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const doctors = await withDatabaseRetry(() => prisma.doctor.findMany({
    where: {
      verificationStatus: VerificationStatus.VERIFIED,
      queues: { none: { date: { gte: today, lt: tomorrow } } }
    },
    select: { id: true, clinicId: true }
  }));
  await Promise.all(doctors.map((doctor) =>
    ensureDoctorQueue(prisma, doctor.id, doctor.clinicId, today)
  ));
  if (doctors.length > 0) {
    console.log(`[queue-backfill] Ensured today's queue for ${doctors.length} verified doctor(s)`);
  }
}

app.get('/health', asyncHandler(async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    console.error('[health] Database query failed', error);
    res.status(503).json({ status: 'error', database: 'unavailable' });
  }
}));

async function getDatabaseDoctorId(queueId: string): Promise<string | null> {
  const queue = await withDatabaseRetry(() =>
    prisma.queue.findUnique({ where: { id: queueId }, select: { doctorId: true } })
  );
  return queue?.doctorId ?? null;
}

const requireQueueManager: RequestHandler = async (req, res, next) => {
  const auth = req.auth;
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (auth.role !== Role.DOCTOR && auth.role !== Role.RECEPTIONIST) {
    return res.status(403).json({ error: 'Only doctors or receptionists can manage a queue' });
  }

  try {
    const doctorId = await getDatabaseDoctorId(req.params.queueId);
    if (!doctorId) {
      return res.status(404).json({ error: 'Queue or doctor not found' });
    }
    if (!await canManageQueue(auth, doctorId)) {
      return res.status(403).json({ error: 'You cannot manage this doctor queue' });
    }
    return next();
  } catch (error) {
    return next(error);
  }
};

const requireQueueAccess: RequestHandler = async (req, res, next) => {
  const auth = req.auth;
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  if (auth.role !== Role.PATIENT) {
    return requireQueueManager(req, res, next);
  }

  const token = typeof req.query.token === 'string' ? req.query.token : undefined;
  if (!token) {
    return res.status(403).json({ error: 'A valid patient token is required to view this queue' });
  }

  try {
    const patient = await withDatabaseRetry(() => prisma.user.findUnique({
      where: { id: auth.userId },
      select: { phone: true, role: true }
    }));
    const entry = await withDatabaseRetry(() => QueueEngine.findQueueToken(req.params.queueId, token));
    if (!patient || patient.role !== Role.PATIENT || !entry ||
      (entry.patientId !== auth.userId && !(patient.phone && entry.walkInPhone === patient.phone))) {
      return res.status(403).json({ error: 'This queue token does not belong to your account' });
    }
    return next();
  } catch (error) {
    return next(error);
  }
};

async function socketCanAccessQueue(auth: AuthClaims, queueId: string, patientToken?: string): Promise<boolean> {
  if (auth.role === Role.PATIENT) {
    if (!patientToken) return false;
    const patient = await withDatabaseRetry(() =>
      prisma.user.findUnique({ where: { id: auth.userId }, select: { phone: true, role: true } })
    );
    const entry = await withDatabaseRetry(() => QueueEngine.findQueueToken(queueId, patientToken));
    return Boolean(patient && patient.role === Role.PATIENT && entry &&
      (entry.patientId === auth.userId || Boolean(patient.phone && entry.walkInPhone === patient.phone)));
  }
  if (auth.role !== Role.DOCTOR && auth.role !== Role.RECEPTIONIST) return false;
  if (await accountVerificationStatus(auth.userId, auth.role) !== 'VERIFIED') return false;
  const doctorId = await getDatabaseDoctorId(queueId);
  return Boolean(doctorId && await canManageQueue(auth, doctorId));
}

function patientSafeSnapshot(snapshot: QueueSnapshot, token: string): QueueSnapshot {
  const targetEntry = snapshot.entries.find((entry) => entry.token === token);
  const currentServing = snapshot.currentServing
    ? {
        ...snapshot.currentServing,
        patientId: undefined,
        patientName: 'Patient in consultation',
        patientPhone: undefined
      }
    : null;
  const entries = [
    ...(currentServing ? [currentServing] : []),
    ...(targetEntry && targetEntry.id !== currentServing?.id
      ? [{ ...targetEntry, patientPhone: undefined }]
      : [])
  ];
  return { ...snapshot, currentServing, entries };
}

// Broadcast helper function ensuring <100ms real-time event updates
export const broadcastQueueUpdate = async (queueId: string) => {
  const snapshot = await withDatabaseRetry(() => QueueEngine.getQueueSnapshot(queueId));
  if (!snapshot) return;

  // Broadcast to all clients viewing this queue
  io.to(`queue:${queueId}`).emit('queue:updated', snapshot);

  // Send a redacted snapshot to each patient's private room.
  for (const entry of snapshot.entries) {
    const patientSnapshot = await withDatabaseRetry(() => QueueEngine.getQueueSnapshot(queueId, entry.token));
    if (patientSnapshot) {
      io.to(`patient:${entry.token}`).emit('queue:updated', patientSafeSnapshot(patientSnapshot, entry.token));
    }

    // Check turn approaching alerts (e.g. patients with patientsAhead <= 1)
    if (entry.status === 'WAITING') {
      if (patientSnapshot && patientSnapshot.patientEntry) {
        if (patientSnapshot.patientEntry.patientsAhead <= 1) {
          io.to(`patient:${entry.token}`).emit('queue:turn-approaching', {
            token: entry.token,
            displayCode: entry.displayCode,
            patientsAhead: patientSnapshot.patientEntry.patientsAhead,
            etaMinutes: patientSnapshot.patientEntry.etaMinutes,
            message: patientSnapshot.patientEntry.patientsAhead === 0 
              ? 'Your turn is next! Please proceed to the consultation room.'
              : 'There is only 1 patient ahead of you. Please be near the waiting area.'
          });
        }
      }
    }
  }
};

/* ========================================================
   REST API Endpoints (/api/v1)
   ======================================================== */

// 1. Public discovery of verified clinics and doctors
app.get('/api/v1/clinics', publicReadLimiter, asyncHandler(async (req, res) => {
  const specialty = typeof req.query.specialty === 'string' ? req.query.specialty.trim() : '';
  const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
  const specialtyTerms = specialty ? specialtiesForSearch(specialty) : undefined;
  const clinics = await prisma.clinic.findMany({
    where: {
      verificationStatus: 'VERIFIED',
      ...(city ? { city: { contains: city, mode: 'insensitive' as const } } : {}),
      doctors: {
        some: {
          verificationStatus: 'VERIFIED',
          ...(specialtyTerms ? { specialty: { in: specialtyTerms, mode: 'insensitive' as const } } : {})
        }
      }
    },
    select: { id: true, name: true, type: true, city: true, address: true },
    orderBy: { name: 'asc' }
  });
  res.json({ success: true, data: clinics });
}));

async function findPublicDoctors(where: Prisma.DoctorWhereInput, city = '') {
  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(startOfToday);
  endOfToday.setDate(endOfToday.getDate() + 1);
  const queueDate = localCalendarDate(now);
  const nextQueueDate = new Date(queueDate);
  nextQueueDate.setUTCDate(nextQueueDate.getUTCDate() + 1);

  const doctors = await prisma.doctor.findMany({
    where: {
      ...where,
      verificationStatus: VerificationStatus.VERIFIED,
      clinic: {
        verificationStatus: VerificationStatus.VERIFIED,
        ...(city ? { city: { contains: city, mode: 'insensitive' as const } } : {})
      }
    },
    select: {
      id: true,
      clinicId: true,
      specialty: true,
      practiceType: true,
      avgConsultMinutes: true,
      queueStatus: true,
      roomNumber: true,
      user: { select: { name: true } },
      clinic: { select: { id: true, name: true, city: true, type: true } },
      queues: {
        where: { date: { gte: queueDate, lt: nextQueueDate } },
        orderBy: { date: 'asc' },
        take: 1,
        select: {
          id: true,
          status: true,
          tokens: {
            where: { status: { in: ['ACCEPTED', 'CALLED', 'IN_CONSULT'] } },
            select: { id: true }
          }
        }
      },
      slots: {
        where: { startTime: { gte: now, lt: endOfToday } },
        orderBy: { startTime: 'asc' },
        select: {
          startTime: true,
          capacity: true,
          tokens: {
            where: { status: { in: ['REQUESTED', 'ACCEPTED'] } },
            select: { id: true }
          }
        }
      }
    },
    orderBy: { user: { name: 'asc' } }
  });

  return Promise.all(doctors.map(async (doctor) => {
    const queue = doctor.queues[0] ??
      await ensureDoctorQueue(prisma, doctor.id, doctor.clinicId, queueDate);
    const currentQueueLength = doctor.queues[0]?.tokens.length ?? 0;
    const availableSlots = doctor.slots.map((slot) => ({
      startTime: slot.startTime,
      remaining: Math.max(0, slot.capacity - slot.tokens.length)
    }));
    return {
      id: doctor.id,
      doctorId: doctor.id,
      name: doctor.user.name,
      specialty: doctor.specialty,
      practiceType: doctor.practiceType,
      clinic: doctor.clinic,
      queueId: queue?.id ?? null,
      slotsLeftToday: availableSlots.reduce((total, slot) => total + slot.remaining, 0),
      nextAvailableSlot: availableSlots.find((slot) => slot.remaining > 0)?.startTime.toISOString() ?? null,
      currentQueueLength,
      estimatedWaitMinutes: currentQueueLength * doctor.avgConsultMinutes,
      queueStatus: queue?.status ?? doctor.queueStatus,
      specialization: doctor.specialty,
      avgConsultationMinutes: doctor.avgConsultMinutes,
      clinicId: doctor.clinicId,
      clinicName: doctor.clinic.name,
      roomNumber: doctor.roomNumber ?? ''
    };
  }));
}

app.get('/api/v1/doctors', publicReadLimiter, asyncHandler(async (req, res) => {
  const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
  const specialty = typeof req.query.specialty === 'string' ? req.query.specialty.trim() : '';
  const clinicId = typeof req.query.clinicId === 'string' ? req.query.clinicId.trim() : '';
  const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
  const specialtyTerms = specialty ? specialtiesForSearch(specialty) : undefined;
  const data = await findPublicDoctors({
    ...(name ? { user: { name: { contains: name, mode: 'insensitive' } } } : {}),
    ...(clinicId ? { clinicId } : {}),
    ...(specialtyTerms ? { specialty: { in: specialtyTerms, mode: 'insensitive' } } : {})
  }, city);
  res.json({ success: true, data });
}));

app.get('/api/v1/doctors/:doctorId', publicReadLimiter, asyncHandler(async (req, res) => {
  const data = await findPublicDoctors({ id: req.params.doctorId });
  if (!data.length) {
    return res.status(404).json({ success: false, error: 'Doctor not found' });
  }
  return res.json({ success: true, data: data[0] });
}));

app.get('/api/v1/admin/pending', requireAuth, requireRole(Role.ADMIN), asyncHandler(async (_req, res) => {
  const [clinics, doctors] = await Promise.all([
    prisma.clinic.findMany({
      where: { verificationStatus: VerificationStatus.PENDING },
      select: {
        id: true,
        name: true,
        type: true,
        registrationNumber: true,
        city: true,
        verificationStatus: true
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
    }),
    prisma.doctor.findMany({
      where: { verificationStatus: VerificationStatus.PENDING },
      select: {
        id: true,
        specialty: true,
        practiceType: true,
        medicalRegNumber: true,
        verificationStatus: true,
        user: { select: { name: true } },
        queues: {
          orderBy: [{ date: 'desc' }, { id: 'asc' }],
          take: 1,
          select: { id: true }
        },
        clinic: {
          select: {
            id: true,
            name: true,
            type: true,
            registrationNumber: true,
            city: true
          }
        }
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
    })
  ]);
  res.json({
    success: true,
    data: {
      clinics,
      doctors: doctors.map((doctor) => ({
        id: doctor.id,
        doctorId: doctor.id,
        queueId: doctor.queues[0]?.id ?? null,
        name: doctor.user.name,
        specialty: doctor.specialty,
        practiceType: doctor.practiceType,
        city: doctor.clinic.city,
        registrationNumber: doctor.medicalRegNumber,
        medicalRegNumber: doctor.medicalRegNumber,
        verificationStatus: doctor.verificationStatus,
        clinic: doctor.clinic
      }))
    }
  });
}));

async function verifyRegistration(
  model: 'clinic' | 'doctor',
  id: string,
  adminId: string,
  approve: boolean,
  reason?: string
) {
  const data = {
    verificationStatus: approve ? VerificationStatus.VERIFIED : VerificationStatus.REJECTED,
    verifiedById: adminId,
    verifiedAt: new Date(),
    rejectionReason: approve ? null : reason ?? null
  };
  if (model === 'clinic') {
    return prisma.clinic.update({
      where: { id },
      data,
      select: {
        id: true,
        verificationStatus: true,
        verifiedById: true,
        verifiedAt: true,
        rejectionReason: true
      }
    });
  }
  return prisma.$transaction(async (transaction) => {
    const doctor = await transaction.doctor.update({
      where: { id },
      data,
      select: {
        id: true,
        clinicId: true,
        verificationStatus: true,
        verifiedById: true,
        verifiedAt: true,
        rejectionReason: true
      }
    });
    const today = localCalendarDate(new Date());
    const tomorrow = new Date(today);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const queue = approve
      ? await ensureDoctorQueue(transaction, doctor.id, doctor.clinicId, today)
      : await transaction.queue.findFirst({
        where: { doctorId: doctor.id, date: { gte: today, lt: tomorrow } },
        select: { id: true }
      });
    return {
      id: doctor.id,
      verificationStatus: doctor.verificationStatus,
      verifiedById: doctor.verifiedById,
      verifiedAt: doctor.verifiedAt,
      rejectionReason: doctor.rejectionReason,
      queueId: queue?.id ?? null
    };
  }, { timeout: 30_000 });
}

for (const model of ['clinic', 'doctor'] as const) {
  app.post(`/api/v1/admin/${model}s/:id/verify`, requireAuth, requireRole(Role.ADMIN), asyncHandler(async (req, res, next) => {
    const parsed = verificationDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'approve must be a boolean and reason must be at most 500 characters' });
    }
    const auth = req.auth;
    if (!auth) {
      return res.status(401).json({ success: false, error: 'Authentication required' });
    }
    try {
      const data = await verifyRegistration(model, req.params.id, auth.userId, parsed.data.approve, parsed.data.reason);
      return res.json({ success: true, data: { ...data, ...(model === 'doctor' ? { doctorId: data.id } : {}) } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return res.status(404).json({ success: false, error: `${model === 'clinic' ? 'Clinic' : 'Doctor'} not found` });
      }
      return next(error);
    }
  }));
}

// 2. Doctor Availability Slots & Remaining count
app.get('/api/v1/doctors/:doctorId/availability', requireAuth, requireRole(Role.PATIENT), asyncHandler(async (req, res) => {
  const { doctorId } = req.params;
  const doctor = await prisma.doctor.findFirst({
    where: {
      id: doctorId,
      verificationStatus: 'VERIFIED',
      queueStatus: 'ACTIVE',
      clinic: { verificationStatus: 'VERIFIED' }
    },
    include: { user: true, clinic: true }
  });
  if (!doctor) {
    return res.status(404).json({ success: false, error: 'Doctor not found' });
  }

  const databaseSlots = await prisma.slot.findMany({
    where: { doctorId, clinicId: doctor.clinicId, startTime: { gte: new Date() } },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }]
  });
  const queue = await ensureDoctorQueue(prisma, doctor.id, doctor.clinicId, localCalendarDate(new Date()));
  const slots = await Promise.all(databaseSlots.map(async (slot) => {
    const bookedCount = await prisma.token.count({
      where: { slotId: slot.id, status: { in: ['REQUESTED', 'ACCEPTED'] } }
    });
    return {
      id: slot.id,
      doctorId: slot.doctorId,
      clinicId: slot.clinicId,
      startsAt: slot.startTime.toISOString(),
      endsAt: slot.endTime.toISOString(),
      capacity: slot.capacity,
      bookedCount,
      status: bookedCount >= slot.capacity ? 'FULL' : 'OPEN',
      remainingSlots: Math.max(0, slot.capacity - bookedCount)
    };
  }));
  const doctorProfile = {
    id: doctor.id,
    doctorId: doctor.id,
    queueId: queue?.id ?? null,
    userId: doctor.userId,
    name: doctor.user.name,
    specialization: doctor.specialty,
    avgConsultationMinutes: doctor.avgConsultMinutes,
    clinicId: doctor.clinicId,
    clinicName: doctor.clinic.name,
    roomNumber: doctor.roomNumber ?? ''
  };

  res.json({
    success: true,
    data: {
      doctor: doctorProfile,
      queueId: queue?.id,
      slots
    }
  });
}));

app.post('/api/v1/doctors/me/availability', requireAuth, requireRole(Role.DOCTOR), requireVerified, asyncHandler(async (req, res, next) => {
  const parsed = availabilitySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: 'Provide a date, ISO startTime/endTime with timezone, slotMinutes (5-240), and capacity (1-100)'
    });
  }
  const auth = req.auth;
  if (!auth) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const date = new Date(`${parsed.data.date}T00:00:00.000Z`);
  const startTime = new Date(parsed.data.startTime);
  const endTime = new Date(parsed.data.endTime);
  const durationMs = endTime.getTime() - startTime.getTime();
  const slotLengthMs = parsed.data.slotMinutes * 60_000;
  if (Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== parsed.data.date ||
    parsed.data.startTime.slice(0, 10) !== parsed.data.date ||
    parsed.data.endTime.slice(0, 10) !== parsed.data.date ||
    startTime.getTime() <= Date.now() ||
    startTime.getUTCSeconds() !== 0 || startTime.getUTCMilliseconds() !== 0 ||
    endTime.getUTCSeconds() !== 0 || endTime.getUTCMilliseconds() !== 0 ||
    durationMs <= 0 || durationMs > 24 * 60 * 60 * 1000 || durationMs % slotLengthMs !== 0) {
    return res.status(400).json({
      success: false,
      error: 'Availability must be future, within one calendar day, and evenly divisible into slotMinutes'
    });
  }

  const doctor = await withDatabaseRetry(() => prisma.doctor.findFirst({
    where: {
      userId: auth.userId,
      verificationStatus: VerificationStatus.VERIFIED,
      clinic: { verificationStatus: VerificationStatus.VERIFIED }
    },
    select: { id: true, clinicId: true }
  }));
  if (!doctor) {
    return res.status(404).json({ success: false, error: 'Verified doctor profile not found' });
  }

  const slotRows: Array<Prisma.SlotCreateManyInput & { id: string; startTime: Date; endTime: Date; capacity: number }> = [];
  for (let start = startTime.getTime(); start < endTime.getTime(); start += slotLengthMs) {
    slotRows.push({
      id: randomUUID(),
      doctorId: doctor.id,
      clinicId: doctor.clinicId,
      date,
      startTime: new Date(start),
      endTime: new Date(start + slotLengthMs),
      capacity: parsed.data.capacity
    });
  }

  try {
    const result = await withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
      const overlaps = await transaction.slot.findMany({
        where: {
          doctorId: doctor.id,
          date,
          startTime: { lt: endTime },
          endTime: { gt: startTime }
        },
        select: { id: true },
        take: 1
      });
      if (overlaps.length > 0) {
        return { conflict: true as const };
      }

      const queue = await ensureDoctorQueue(transaction, doctor.id, doctor.clinicId, date);
      const created = await transaction.slot.createMany({ data: slotRows });
      if (created.count !== slotRows.length) {
        throw new Error('Not all availability slots were created');
      }
      return { conflict: false as const, queueId: queue.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 }));

    if (result.conflict) {
      return res.status(409).json({ success: false, error: 'Availability overlaps existing slots' });
    }
    return res.status(201).json({
      success: true,
      data: {
        doctorId: doctor.id,
        queueId: result.queueId,
        date: parsed.data.date,
        slots: slotRows.map((slot) => ({
          id: slot.id,
          startTime: slot.startTime.toISOString(),
          endTime: slot.endTime.toISOString(),
          capacity: slot.capacity
        }))
      }
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === 'P2002' || error.code === 'P2034')) {
      return res.status(409).json({ success: false, error: 'Availability conflicted with another update; retry the request' });
    }
    return next(error);
  }
}));

// 3. Create a booking request (or an accepted booking for auto-accept clinics)
app.post('/api/v1/bookings', requireAuth, requireRole(Role.PATIENT), async (req, res, next) => {
  const body: unknown = req.body;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return res.status(400).json({ success: false, error: 'A booking request is required' });
  }
  const bookingBody = body as Record<string, unknown>;

  try {
    const auth = req.auth;
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const patient = await withDatabaseRetry(() => prisma.user.findUnique({
      where: { id: auth.userId },
      select: { name: true, phone: true, role: true }
    }));
    if (!patient || patient.role !== Role.PATIENT || !patient.phone) {
      return res.status(403).json({ error: 'A patient account with a phone number is required to book' });
    }

    const concern = bookingBody.concern === undefined ? 'Other' : bookingBody.concern;
    if (!isBookingConcern(concern)) {
      return res.status(400).json({ success: false, error: 'A supported concern is required' });
    }
    const mode = bookingBody.mode === undefined
      ? 'DOCTOR'
      : bookingBody.mode;
    if (mode !== 'HOSPITAL' && mode !== 'DOCTOR') {
      return res.status(400).json({ success: false, error: 'Booking mode must be HOSPITAL or DOCTOR' });
    }

    const result = await QueueEngine.createBooking({
      patientId: auth.userId,
      patientName: typeof bookingBody.patientName === 'string' && bookingBody.patientName.trim()
        ? bookingBody.patientName.trim()
        : patient.name,
      patientPhone: patient.phone,
      concern,
      mode,
      clinicId: typeof bookingBody.clinicId === 'string' ? bookingBody.clinicId : undefined,
      doctorId: typeof bookingBody.doctorId === 'string' ? bookingBody.doctorId : undefined,
      slotId: typeof bookingBody.slotId === 'string' ? bookingBody.slotId : undefined
    });
    if (!result.success) {
      return res.status(result.statusCode ?? 400).json({ success: false, error: result.error });
    }
    const booking = result.booking;
    if (booking) {
      io.to(`user:${booking.patientId}`).emit('booking:updated', booking);
      if (booking.status === 'REQUESTED') {
        io.to(`doctor:${booking.doctorId}`).emit('request:new', booking);
        io.to(`clinic:${booking.clinicId}`).emit('request:new', booking);
      }
      await broadcastQueueUpdate(booking.queueId);
    }
    return res.status(201).json(result);
  } catch (error) {
    return next(error);
  }
});

app.get('/api/v1/bookings/me', requireAuth, requireRole(Role.PATIENT), asyncHandler(async (req, res) => {
  const auth = req.auth;
  if (!auth) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }
  const bookings = await withDatabaseRetry(() => prisma.token.findMany({
    where: { patientId: auth.userId },
    select: {
      id: true,
      doctorId: true,
      queueId: true,
      slotId: true,
      type: true,
      number: true,
      concern: true,
      specialty: true,
      status: true,
      createdAt: true,
      acceptedAt: true,
      calledAt: true,
      completedAt: true,
      rejectionReason: true,
      doctor: {
        select: {
          specialty: true,
          user: { select: { name: true } },
          clinic: { select: { id: true, name: true } }
        }
      },
      slot: { select: { startTime: true, endTime: true } }
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
  }));
  return res.json({
    success: true,
    data: bookings.map((booking) => {
      const displayCode = booking.number === null
        ? null
        : formatQueueToken(booking.type, booking.number);
      return {
        id: booking.id,
        doctorId: booking.doctorId,
        doctorName: booking.doctor.user.name,
        clinicId: booking.doctor.clinic.id,
        clinicName: booking.doctor.clinic.name,
        queueId: booking.queueId,
        slotId: booking.slotId,
        slotStartsAt: booking.slot?.startTime.toISOString(),
        slotEndsAt: booking.slot?.endTime.toISOString(),
        type: booking.type,
        number: booking.number,
        token: displayCode,
        displayCode,
        concern: booking.concern,
        specialty: booking.specialty ?? booking.doctor.specialty,
        status: booking.status,
        createdAt: booking.createdAt.toISOString(),
        acceptedAt: booking.acceptedAt?.toISOString(),
        calledAt: booking.calledAt?.toISOString(),
        completedAt: booking.completedAt?.toISOString(),
        rejectionReason: booking.rejectionReason
      };
    })
  });
}));

app.get('/api/v1/requests', requireAuth, requireRole(Role.DOCTOR, Role.RECEPTIONIST), requireVerified, asyncHandler(async (req, res) => {
  const doctorId = typeof req.query.doctorId === 'string' ? req.query.doctorId : '';
  const auth = req.auth;
  if (!doctorId || !auth) {
    return res.status(400).json({ success: false, error: 'doctorId is required' });
  }
  if (!await canManageQueue(auth, doctorId)) {
    return res.status(403).json({ success: false, error: 'You cannot manage requests for this doctor' });
  }

  const requests = await prisma.token.findMany({
    where: { doctorId, status: 'REQUESTED' },
    include: {
      patient: { select: { id: true, name: true, phone: true } },
      slot: { select: { id: true, startTime: true, endTime: true } },
      doctor: { include: { user: { select: { name: true } }, clinic: { select: { id: true, name: true } } } }
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
  });
  res.json({
    success: true,
    data: requests.map((request) => ({
      id: request.id,
      patientId: request.patientId,
      patientName: request.patient?.name ?? 'Patient',
      patientPhone: request.patient?.phone,
      doctorId: request.doctorId,
      doctorName: request.doctor.user.name,
      clinicId: request.doctor.clinic.id,
      clinicName: request.doctor.clinic.name,
      slotId: request.slotId,
      slotStartsAt: request.slot?.startTime.toISOString(),
      concern: request.concern,
      specialty: request.specialty,
      status: request.status,
      createdAt: request.createdAt.toISOString()
    }))
  });
}));

async function ensureRequestManager(
  tokenId: string,
  auth: AuthClaims | undefined,
  res: Response
): Promise<boolean> {
  if (!auth) {
    res.status(401).json({ error: 'Authentication required' });
    return false;
  }
  const request = await withDatabaseRetry(() =>
    prisma.token.findUnique({ where: { id: tokenId }, select: { doctorId: true } })
  );
  if (!request) {
    res.status(404).json({ error: 'Booking request not found' });
    return false;
  }
  if (!await canManageQueue(auth, request.doctorId)) {
    res.status(403).json({ error: 'You cannot manage this doctor queue' });
    return false;
  }
  return true;
}

app.post('/api/v1/requests/:id/accept', requireAuth, requireRole(Role.DOCTOR, Role.RECEPTIONIST), requireVerified, asyncHandler(async (req, res) => {
  if (!await ensureRequestManager(req.params.id, req.auth, res)) return;
  const result = await QueueEngine.acceptRequest(req.params.id);
  if (!result.success || !result.booking) {
    return res.status(result.statusCode ?? 400).json({ success: false, error: result.error });
  }
  io.to(`user:${result.booking.patientId}`).emit('booking:updated', result.booking);
  io.to(`doctor:${result.booking.doctorId}`).emit('request:updated', result.booking);
  io.to(`clinic:${result.booking.clinicId}`).emit('request:updated', result.booking);
  await broadcastQueueUpdate(result.booking.queueId);
  return res.json(result);
}));

app.post('/api/v1/requests/:id/reject', requireAuth, requireRole(Role.DOCTOR, Role.RECEPTIONIST), requireVerified, asyncHandler(async (req, res) => {
  if (!await ensureRequestManager(req.params.id, req.auth, res)) return;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : undefined;
  const result = await QueueEngine.rejectRequest(req.params.id, reason);
  if (!result.success || !result.booking) {
    return res.status(result.statusCode ?? 400).json({ success: false, error: result.error });
  }
  io.to(`user:${result.booking.patientId}`).emit('booking:updated', result.booking);
  io.to(`doctor:${result.booking.doctorId}`).emit('request:updated', result.booking);
  io.to(`clinic:${result.booking.clinicId}`).emit('request:updated', result.booking);
  await broadcastQueueUpdate(result.booking.queueId);
  return res.json(result);
}));

app.post('/api/v1/bookings/:id/cancel', requireAuth, requireRole(Role.PATIENT), asyncHandler(async (req, res) => {
  const auth = req.auth;
  if (!auth) return res.status(401).json({ error: 'Authentication required' });
  const result = await QueueEngine.cancelBooking(req.params.id, auth.userId);
  if (!result.success || !result.booking) {
    return res.status(result.statusCode ?? 400).json({ success: false, error: result.error });
  }
  io.to(`user:${result.booking.patientId}`).emit('booking:updated', result.booking);
  io.to(`doctor:${result.booking.doctorId}`).emit('request:updated', result.booking);
  io.to(`clinic:${result.booking.clinicId}`).emit('request:updated', result.booking);
  await broadcastQueueUpdate(result.booking.queueId);
  return res.json(result);
}));

// 4. Get Queue Snapshot & ETA calculation for patient or staff
app.get(
  '/api/v1/queues/:queueId',
  requireAuth,
  requireRole(Role.PATIENT, Role.DOCTOR, Role.RECEPTIONIST),
  requireVerified,
  requireQueueAccess,
  asyncHandler(async (req, res) => {
  const { queueId } = req.params;
  const token = req.query.token as string | undefined;

  const snapshot = await withDatabaseRetry(() => QueueEngine.getQueueSnapshot(queueId, token));
  if (!snapshot) {
    return res.status(404).json({ success: false, error: 'Queue not found' });
  }

  const responseSnapshot = req.auth?.role === Role.PATIENT && token
    ? patientSafeSnapshot(snapshot, token)
    : snapshot;
  res.json({ success: true, data: responseSnapshot });
  })
);

// 5. Call Next Patient
app.post('/api/v1/queues/:queueId/call-next', requireAuth, requireRole(Role.DOCTOR, Role.RECEPTIONIST), requireVerified, requireQueueManager, asyncHandler(async (req, res) => {
  const { queueId } = req.params;
  const result = await QueueEngine.callNext(queueId);

  if (!result.success) {
    if (result.error === 'No waiting patients in queue') {
      await broadcastQueueUpdate(queueId);
    }
    return res.status(400).json(result);
  }

  await broadcastQueueUpdate(queueId);
  io.to(`queue:${queueId}`).emit('queue:patient-called', result.entry);

  res.json(result);
}));

// 6. Complete Consultation
app.post('/api/v1/queues/:queueId/entries/:entryId/complete', requireAuth, requireRole(Role.DOCTOR, Role.RECEPTIONIST), requireVerified, requireQueueManager, asyncHandler(async (req, res) => {
  const { queueId, entryId } = req.params;
  const result = await QueueEngine.complete(queueId, entryId);

  if (!result.success) {
    return res.status(400).json(result);
  }

  await broadcastQueueUpdate(queueId);
  res.json(result);
}));

// 7. Skip Patient (No-Show)
app.post('/api/v1/queues/:queueId/entries/:entryId/skip', requireAuth, requireRole(Role.DOCTOR, Role.RECEPTIONIST), requireVerified, requireQueueManager, asyncHandler(async (req, res) => {
  const { queueId, entryId } = req.params;
  const result = await QueueEngine.skip(queueId, entryId);

  if (!result.success) {
    return res.status(400).json(result);
  }

  await broadcastQueueUpdate(queueId);
  res.json(result);
}));

// 8. Start Consultation (In-Progress)
app.post('/api/v1/queues/:queueId/entries/:entryId/start', requireAuth, requireRole(Role.DOCTOR, Role.RECEPTIONIST), requireVerified, requireQueueManager, asyncHandler(async (req, res) => {
  const { queueId, entryId } = req.params;
  const result = await QueueEngine.startConsultation(queueId, entryId);

  if (!result.success) {
    return res.status(400).json(result);
  }

  await broadcastQueueUpdate(queueId);
  res.json(result);
}));

// 9. Pause / Resume Queue
app.post('/api/v1/queues/:queueId/pause', requireAuth, requireRole(Role.DOCTOR, Role.RECEPTIONIST), requireVerified, requireQueueManager, asyncHandler(async (req, res) => {
  const { queueId } = req.params;
  const { paused, reason } = req.body;
  if (typeof paused !== 'boolean') {
    return res.status(400).json({ success: false, error: 'paused must be a boolean' });
  }
  const result = await QueueEngine.togglePause(queueId, paused, typeof reason === 'string' ? reason : undefined);

  if (!result.success) {
    return res.status(400).json(result);
  }

  await broadcastQueueUpdate(queueId);
  res.json(result);
}));

// 10. Add Walk-in Patient (Receptionist)
app.post('/api/v1/queues/:queueId/walk-ins', requireAuth, requireRole(Role.DOCTOR, Role.RECEPTIONIST), requireVerified, requireQueueManager, asyncHandler(async (req, res) => {
  const { queueId } = req.params;
  const { patientName, patientPhone } = req.body;

  if (!patientName) {
    return res.status(400).json({ success: false, error: 'Patient name is required' });
  }

  const result = await QueueEngine.addWalkIn(queueId, patientName, typeof patientPhone === 'string' ? patientPhone : undefined);
  if (!result.success) {
    return res.status(400).json(result);
  }

  await broadcastQueueUpdate(queueId);
  res.status(201).json(result);
}));

/* ========================================================
   Socket.IO Gateway with scoped rooms (queue:<queueId>)
   ======================================================== */

io.use(async (socket, next) => {
  const token: unknown = socket.handshake.auth?.token;
  if (typeof token !== 'string' || !token) {
    return next(new Error('Authentication required'));
  }

  let auth: AuthClaims;
  try {
    auth = verifyAuthToken(token);
  } catch {
    return next(new Error('Invalid or expired authentication token'));
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: auth.userId },
      select: { role: true }
    });
    if (!user || user.role !== auth.role) {
      return next(new Error('Invalid authentication token'));
    }
    if (auth.role === Role.PATIENT) {
      await socket.join(`user:${auth.userId}`);
    } else if ((auth.role === Role.DOCTOR || auth.role === Role.RECEPTIONIST) &&
      await accountVerificationStatus(auth.userId, auth.role) === 'VERIFIED') {
      if (auth.role === Role.DOCTOR) {
        const doctor = await prisma.doctor.findUnique({
          where: { userId: auth.userId },
          select: { id: true, clinicId: true }
        });
        if (doctor) {
          await socket.join(`doctor:${doctor.id}`);
          await socket.join(`clinic:${doctor.clinicId}`);
        }
      } else {
        const receptionist = await prisma.user.findUnique({
          where: { id: auth.userId },
          select: { clinicId: true }
        });
        if (receptionist?.clinicId) await socket.join(`clinic:${receptionist.clinicId}`);
      }
    }
    socket.data.auth = auth;
    return next();
  } catch (error) {
    console.error(error);
    return next(new Error('Unable to verify socket session'));
  }
});

io.on('connection', (socket) => {
  socket.on('queue:join', async (payload: unknown) => {
    if (typeof payload !== 'object' || payload === null || !('queueId' in payload) ||
      typeof payload.queueId !== 'string' || !payload.queueId) {
      socket.emit('queue:error', { error: 'A valid queueId is required' });
      return;
    }
    const queueId = payload.queueId;
    const patientToken = 'token' in payload && typeof payload.token === 'string'
      ? payload.token
      : undefined;
    const auth = socket.data.auth as AuthClaims | undefined;
    if (!auth || !await socketCanAccessQueue(auth, queueId, patientToken)) {
      socket.emit('queue:error', { error: 'You do not have permission to join this queue' });
      return;
    }

    const previousQueueId = socket.data.joinedQueueId as string | undefined;
    const previousPatientToken = socket.data.patientToken as string | undefined;
    if (previousQueueId) {
      await socket.leave(`queue:${previousQueueId}`);
    }
    if (previousPatientToken) {
      await socket.leave(`patient:${previousPatientToken}`);
    }

    if (auth.role === Role.PATIENT) {
      await socket.join(`patient:${patientToken}`);
      socket.data.patientToken = patientToken;
      socket.data.joinedQueueId = queueId;
    } else {
      await socket.join(`queue:${queueId}`);
      socket.data.patientToken = undefined;
      socket.data.joinedQueueId = queueId;
    }

    const snapshot = await QueueEngine.getQueueSnapshot(
      queueId,
      auth.role === Role.PATIENT ? patientToken : undefined
    );
    if (!snapshot) {
      socket.emit('queue:error', { error: 'Queue not found' });
      return;
    }
    socket.emit(
      'queue:snapshot',
      auth.role === Role.PATIENT && patientToken
        ? patientSafeSnapshot(snapshot, patientToken)
        : snapshot
    );
  });

  socket.on('queue:leave', async (payload: unknown) => {
    const queueId = typeof payload === 'object' && payload !== null && 'queueId' in payload &&
      typeof payload.queueId === 'string'
      ? payload.queueId
      : undefined;
    if (!queueId || socket.data.joinedQueueId !== queueId) return;
    await socket.leave(`queue:${queueId}`);
    const patientToken = socket.data.patientToken as string | undefined;
    if (patientToken) {
      await socket.leave(`patient:${patientToken}`);
    }
    socket.data.joinedQueueId = undefined;
    socket.data.patientToken = undefined;
  });
});

app.use((error: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error(`[request ${res.locals.requestId}] Unhandled server error`, error);
  if (res.headersSent) return next(error);
  return res.status(500).json({ error: 'Internal server error', requestId: res.locals.requestId });
});

const PORT = Number(process.env.PORT ?? 5000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}
httpServer.listen(PORT, () => {
  console.log(`MediQueue Backend API & Socket.IO server running on port ${PORT}`);
  void backfillVerifiedDoctorQueues().catch((error: unknown) => {
    console.error('[queue-backfill] Failed to backfill verified doctor queues', error);
  });
});
