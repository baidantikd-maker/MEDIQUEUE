import 'dotenv/config';
import express from 'express';
import { randomUUID } from 'crypto';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Role } from '@prisma/client';
import cors from 'cors';
import { formatQueueToken, isBookingConcern, QueueEngine, specialtiesForSearch } from './queueEngine.js';
import { accountVerificationStatus, assertAuthConfiguration, authRouter, canManageQueue, requireAuth, requireRole, requireVerified, verifyAuthToken, type AuthClaims } from './auth.js';
import { prisma } from './lib/prisma.js';
import { withDatabaseRetry } from './lib/retryDatabase.js';
import type { QueueSnapshot } from './types.js';

assertAuthConfiguration();

const app = express();
const httpServer = createServer(app);
const frontendOrigins = (process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    void handler(req, res, next).catch(next);
  };
}

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: frontendOrigins,
    methods: ['GET', 'POST']
  }
});

app.use(cors({ origin: frontendOrigins }));
app.use(express.json());
app.use('/api/v1/auth', authRouter);

app.get('/health', asyncHandler(async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    console.error('[health] Database query failed', error);
    res.status(503).json({ status: 'error', database: 'unavailable' });
  }
}));

// Admin review is backed by the same records that control clinic and doctor access.
app.get('/api/v1/admin/registrations', requireAuth, requireRole(Role.ADMIN), asyncHandler(async (_req, res) => {
  const [clinics, doctors] = await Promise.all([
    prisma.clinic.findMany({
      where: { verificationStatus: 'PENDING' },
      select: { id: true, name: true, type: true, registrationNumber: true, address: true, createdAt: true },
      orderBy: { createdAt: 'asc' }
    }),
    prisma.doctor.findMany({
      where: { verificationStatus: 'PENDING' },
      include: {
        user: { select: { name: true, email: true, phone: true } },
        clinic: { select: { id: true, name: true, verificationStatus: true } }
      },
      orderBy: { createdAt: 'asc' }
    })
  ]);
  res.json({
    success: true,
    data: {
      clinics,
      doctors: doctors.map((doctor) => ({
        id: doctor.id,
        name: doctor.user.name,
        email: doctor.user.email,
        phone: doctor.user.phone,
        specialty: doctor.specialty,
        medicalRegNumber: doctor.medicalRegNumber,
        clinic: doctor.clinic,
        createdAt: doctor.createdAt
      }))
    }
  });
}));

app.post('/api/v1/admin/clinics/:id/review', requireAuth, requireRole(Role.ADMIN), asyncHandler(async (req, res) => {
  const { action, reason } = req.body as { action?: unknown; reason?: unknown };
  if (action !== 'approve' && action !== 'reject') {
    return res.status(400).json({ success: false, error: 'action must be approve or reject' });
  }
  const clinic = await prisma.clinic.findUnique({ where: { id: req.params.id }, select: { id: true } });
  if (!clinic) return res.status(404).json({ success: false, error: 'Clinic not found' });
  const updated = await prisma.clinic.update({
    where: { id: clinic.id },
    data: {
      verificationStatus: action === 'approve' ? 'VERIFIED' : 'REJECTED',
      verifiedById: req.auth!.userId,
      verifiedAt: action === 'approve' ? new Date() : null,
      rejectionReason: action === 'reject' && typeof reason === 'string' ? reason.trim() : null
    },
    select: { id: true, name: true, verificationStatus: true }
  });
  return res.json({ success: true, data: updated });
}));

app.post('/api/v1/admin/doctors/:id/review', requireAuth, requireRole(Role.ADMIN), asyncHandler(async (req, res) => {
  const { action, schedule } = req.body as { action?: unknown; schedule?: unknown };
  if (action !== 'approve' && action !== 'reject') {
    return res.status(400).json({ success: false, error: 'action must be approve or reject' });
  }
  const doctor = await prisma.doctor.findUnique({ where: { id: req.params.id }, select: { id: true, clinic: { select: { verificationStatus: true } } } });
  if (!doctor) return res.status(404).json({ success: false, error: 'Doctor not found' });
  if (action === 'approve' && doctor.clinic.verificationStatus !== 'VERIFIED') {
    return res.status(409).json({ success: false, error: 'Verify the doctor’s clinic before approving the doctor' });
  }
  let updated;
  if (action === 'approve') {
    if (typeof schedule !== 'object' || schedule === null || Array.isArray(schedule)) {
      return res.status(400).json({ success: false, error: 'An initial schedule is required to approve a doctor' });
    }
    const value = schedule as Record<string, unknown>;
    const dateText = value.date;
    const startText = value.startTime;
    const endText = value.endTime;
    const capacity = value.capacity;
    if (typeof dateText !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateText) ||
      typeof startText !== 'string' || !/^\d{2}:\d{2}$/.test(startText) ||
      typeof endText !== 'string' || !/^\d{2}:\d{2}$/.test(endText) ||
      typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 1 || capacity > 200) {
      return res.status(400).json({ success: false, error: 'Provide a valid date, start/end time, and capacity from 1 to 200' });
    }
    const date = new Date(`${dateText}T00:00:00`);
    const startTime = new Date(`${dateText}T${startText}:00`);
    const endTime = new Date(`${dateText}T${endText}:00`);
    if (!Number.isFinite(date.getTime()) || !Number.isFinite(startTime.getTime()) ||
      !Number.isFinite(endTime.getTime()) || endTime <= startTime || startTime <= new Date()) {
      return res.status(400).json({ success: false, error: 'Schedule must start in the future and end after its start time' });
    }
    updated = await prisma.$transaction(async (transaction) => {
      const approved = await transaction.doctor.update({
        where: { id: doctor.id },
        data: { verificationStatus: 'VERIFIED' },
        select: { id: true, clinicId: true, verificationStatus: true }
      });
      const queue = await transaction.queue.upsert({
        where: { doctorId_date: { doctorId: approved.id, date } },
        update: { status: 'ACTIVE', pausedReason: null },
        create: { id: randomUUID(), doctorId: approved.id, clinicId: approved.clinicId, date }
      });
      await transaction.slot.create({
        data: { doctorId: approved.id, clinicId: approved.clinicId, date, startTime, endTime, capacity }
      });
      return { id: approved.id, verificationStatus: approved.verificationStatus, queueId: queue.id };
    });
  } else {
    updated = await prisma.doctor.update({
      where: { id: doctor.id },
      data: { verificationStatus: 'REJECTED' },
      select: { id: true, verificationStatus: true }
    });
  }
  return res.json({ success: true, data: updated });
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

// 1. Verified clinics and doctors available to patients
app.get('/api/v1/clinics', requireAuth, requireRole(Role.PATIENT), asyncHandler(async (req, res) => {
  const specialty = typeof req.query.specialty === 'string' ? req.query.specialty.trim() : '';
  const specialtyTerms = specialty ? specialtiesForSearch(specialty) : undefined;
  const clinics = await prisma.clinic.findMany({
    where: {
      verificationStatus: 'VERIFIED',
      doctors: {
        some: {
          verificationStatus: 'VERIFIED',
          ...(specialtyTerms ? { specialty: { in: specialtyTerms, mode: 'insensitive' as const } } : {})
        }
      }
    },
    select: { id: true, name: true, type: true, address: true },
    orderBy: { name: 'asc' }
  });
  res.json({ success: true, data: clinics });
}));

app.get('/api/v1/doctors', requireAuth, requireRole(Role.PATIENT), asyncHandler(async (req, res) => {
  const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
  const specialty = typeof req.query.specialty === 'string' ? req.query.specialty.trim() : '';
  const specialtyTerms = specialty ? specialtiesForSearch(specialty) : undefined;
  const doctors = await prisma.doctor.findMany({
    where: {
      verificationStatus: 'VERIFIED',
      clinic: { verificationStatus: 'VERIFIED' },
      ...(name ? { user: { name: { contains: name, mode: 'insensitive' } } } : {}),
      ...(specialtyTerms ? { specialty: { in: specialtyTerms, mode: 'insensitive' } } : {})
    },
    include: { user: true, clinic: true },
    orderBy: { user: { name: 'asc' } }
  });
  res.json({
    success: true,
    data: doctors.map((doctor) => ({
      id: doctor.id,
      userId: doctor.userId,
      name: doctor.user.name,
      specialization: doctor.specialty,
      avgConsultationMinutes: doctor.avgConsultMinutes,
      clinicId: doctor.clinicId,
      clinicName: doctor.clinic.name,
      roomNumber: doctor.roomNumber ?? '',
      clinic: {
        id: doctor.clinic.id,
        name: doctor.clinic.name,
        address: doctor.clinic.address
      }
    }))
  });
}));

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
  const queue = await prisma.queue.findFirst({
    where: { doctorId, status: 'ACTIVE' },
    orderBy: [{ date: 'desc' }, { id: 'asc' }],
    select: { id: true }
  });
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

app.get('/api/v1/bookings/mine', requireAuth, requireRole(Role.PATIENT), asyncHandler(async (req, res) => {
  const auth = req.auth;
  if (!auth) return res.status(401).json({ success: false, error: 'Authentication required' });
  const tokens = await withDatabaseRetry(() => prisma.token.findMany({
    where: { patientId: auth.userId },
    include: {
      doctor: { include: { user: { select: { name: true } }, clinic: { select: { name: true } } } },
      slot: { select: { startTime: true } },
      queue: { select: { id: true } }
    },
    orderBy: { createdAt: 'desc' }
  }));
  return res.json({
    success: true,
    data: tokens.map((entry) => ({
      id: entry.id,
      queueId: entry.queue?.id ?? '',
      token: entry.number === null || !entry.queueId ? null : formatQueueToken(entry.type, entry.number),
      status: entry.status === 'REQUESTED' ? 'REQUESTED' :
        ['ACCEPTED', 'CALLED', 'IN_CONSULT', 'DONE'].includes(entry.status) ? 'ACCEPTED' :
          entry.status === 'REJECTED' ? 'REJECTED' : 'CANCELLED',
      rejectionReason: entry.rejectionReason ?? undefined,
      doctorName: entry.doctor.user.name,
      clinicName: entry.doctor.clinic.name,
      concern: entry.concern ?? '',
      specialty: entry.specialty ?? entry.doctor.specialty,
      slotStartsAt: entry.slot?.startTime.toISOString() ?? entry.createdAt.toISOString()
    }))
  });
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
  console.error(error);
  if (res.headersSent) return next(error);
  return res.status(500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 5000;
httpServer.listen(PORT, () => {
  console.log(`MediQueue Backend API & Socket.IO server running on port ${PORT}`);
});
