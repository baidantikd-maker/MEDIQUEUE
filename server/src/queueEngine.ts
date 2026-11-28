import { Prisma, QueueStatus as PrismaQueueStatus, TokenStatus, TokenType, VerificationStatus } from '@prisma/client';
import { prisma } from './lib/prisma.js';
import { withDatabaseRetry } from './lib/retryDatabase.js';
import type { Queue, QueueEntry, QueueSnapshot } from './types.js';

type TransactionClient = Prisma.TransactionClient;

const activeTokenStatuses: TokenStatus[] = [
  TokenStatus.ACCEPTED,
  TokenStatus.CALLED,
  TokenStatus.IN_CONSULT,
  TokenStatus.DONE,
  TokenStatus.SKIPPED
];

export const concernSpecialties = {
  'Fever/Cold': 'General physician',
  Skin: 'Dermatologist',
  'Tooth pain': 'Dentist',
  "Child's health": 'Pediatrician',
  Other: 'General physician'
} as const;

export type BookingConcern = keyof typeof concernSpecialties;

export function specialtiesForSearch(specialty: string): string[] {
  return specialty.toLowerCase() === 'pediatrician'
    ? ['Pediatrician', 'Pediatrics']
    : [specialty];
}

export function isBookingConcern(value: unknown): value is BookingConcern {
  return typeof value === 'string' && Object.hasOwn(concernSpecialties, value);
}

async function nextTokenNumber(transaction: TransactionClient, queueId: string): Promise<number> {
  const aggregate = await transaction.token.aggregate({
    where: { queueId, number: { not: null } },
    _max: { number: true }
  });
  return (aggregate._max.number ?? 0) + 1;
}

export function formatQueueToken(type: TokenType, number: number): string {
  return `${type === TokenType.WALKIN ? 'W' : 'A'}-${String(number).padStart(3, '0')}`;
}

function toEntry(token: {
  id: string;
  queueId: string | null;
  patientId: string | null;
  walkInName: string | null;
  walkInPhone: string | null;
  number: number | null;
  type: TokenType;
  status: TokenStatus;
  createdAt: Date;
  calledAt: Date | null;
  completedAt: Date | null;
  patient: { name: string; phone: string | null } | null;
}): QueueEntry | null {
  if (!token.queueId || token.number === null || !activeTokenStatuses.includes(token.status)) {
    return null;
  }

  const status: QueueEntry['status'] = token.status === TokenStatus.CALLED
    ? 'CALLED'
    : token.status === TokenStatus.IN_CONSULT
      ? 'IN_PROGRESS'
      : token.status === TokenStatus.DONE
        ? 'COMPLETED'
        : token.status === TokenStatus.SKIPPED
          ? 'SKIPPED'
          : 'WAITING';

  const displayCode = formatQueueToken(token.type, token.number);
  return {
    id: token.id,
    queueId: token.queueId,
    patientId: token.patientId ?? undefined,
    patientName: token.walkInName ?? token.patient?.name ?? 'Patient',
    patientPhone: token.walkInPhone ?? token.patient?.phone ?? undefined,
    token: displayCode,
    displayCode,
    entryType: token.type === TokenType.WALKIN ? 'WALK_IN' : 'BOOKED',
    position: 0,
    status,
    joinedAt: token.createdAt.toISOString(),
    calledAt: token.calledAt?.toISOString(),
    completedAt: token.completedAt?.toISOString()
  };
}

async function bumpQueueVersion(transaction: TransactionClient, queueId: string) {
  await transaction.queue.update({
    where: { id: queueId },
    data: { version: { increment: 1 } }
  });
}

export interface CreateBookingInput {
  patientId: string;
  patientName: string;
  patientPhone: string;
  concern: BookingConcern;
  mode: 'HOSPITAL' | 'DOCTOR';
  clinicId?: string;
  doctorId?: string;
  slotId?: string;
}

export interface BookingRecord {
  id: string;
  patientId: string;
  patientName: string;
  patientPhone: string | null;
  doctorId: string;
  doctorName: string;
  clinicId: string;
  clinicName: string;
  slotId: string;
  queueId: string;
  concern: string;
  specialty: string;
  status: 'REQUESTED' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  token: string | null;
  displayCode: string | null;
  rejectionReason?: string;
  createdAt: string;
  slotStartsAt: string;
  etaMinutes?: number;
}

export interface BookingOperationResult {
  success: boolean;
  booking?: BookingRecord;
  error?: string;
  statusCode?: number;
}

export class QueueEngine {
  static calculateETA(patientsAhead: number, avgConsultationMinutes: number): { etaMinutes: number; estimatedTime: string } {
    const etaMinutes = Math.max(0, patientsAhead * avgConsultationMinutes);
    const estimatedDate = new Date(Date.now() + etaMinutes * 60000);
    const estimatedTime = estimatedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return { etaMinutes, estimatedTime };
  }

  static async getQueueSnapshot(queueId: string, patientTokenOrId?: string): Promise<QueueSnapshot | null> {
    const queue = await prisma.queue.findUnique({
      where: { id: queueId },
      include: {
        doctor: { include: { user: true } },
        clinic: true,
        tokens: {
          include: { patient: { select: { name: true, phone: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
        }
      }
    });
    if (!queue) return null;

    const entries = queue.tokens
      .map(toEntry)
      .filter((entry): entry is QueueEntry => entry !== null)
      .map((entry, index) => ({ ...entry, position: index + 1 }));
    const currentServing = entries.find((entry) => entry.status === 'CALLED' || entry.status === 'IN_PROGRESS') ?? null;
    const waitingEntries = entries.filter((entry) => entry.status === 'WAITING');
    let patientEntry: QueueSnapshot['patientEntry'];

    if (patientTokenOrId) {
      const targetEntry = entries.find((entry) =>
        entry.token === patientTokenOrId || entry.id === patientTokenOrId || entry.patientId === patientTokenOrId
      );
      if (targetEntry?.status === 'WAITING') {
        const indexInWaiting = waitingEntries.findIndex((entry) => entry.id === targetEntry.id);
        const patientsAhead = Math.max(0, indexInWaiting + (currentServing ? 1 : 0));
        const { etaMinutes, estimatedTime } = this.calculateETA(patientsAhead, queue.doctor.avgConsultMinutes);
        patientEntry = {
          token: targetEntry.token,
          displayCode: targetEntry.displayCode,
          status: targetEntry.status,
          position: indexInWaiting + 1,
          patientsAhead,
          etaMinutes,
          estimatedTime
        };
      } else if (targetEntry) {
        patientEntry = {
          token: targetEntry.token,
          displayCode: targetEntry.displayCode,
          status: targetEntry.status,
          position: targetEntry.status === 'CALLED' || targetEntry.status === 'IN_PROGRESS' ? 0 : -1,
          patientsAhead: 0,
          etaMinutes: 0,
          estimatedTime: 'Now'
        };
      }
    }

    return {
      queueId: queue.id,
      status: queue.status,
      version: queue.version,
      doctor: {
        id: queue.doctor.id,
        name: queue.doctor.user.name,
        specialization: queue.doctor.specialty,
        avgConsultationMinutes: queue.doctor.avgConsultMinutes,
        roomNumber: queue.doctor.roomNumber ?? ''
      },
      clinic: { id: queue.clinic.id, name: queue.clinic.name, address: queue.clinic.address },
      currentServing,
      waitingCount: waitingEntries.length,
      entries,
      patientEntry
    };
  }

  static async findQueueToken(queueId: string, publicToken: string) {
    const match = /^([AW])-(\d+)$/.exec(publicToken);
    if (!match) return null;
    const type = match[1] === 'W' ? TokenType.WALKIN : TokenType.BOOKED;
    const number = Number(match[2]);
    return prisma.token.findFirst({
      where: { queueId, type, number },
      select: { id: true, patientId: true, walkInPhone: true, status: true }
    });
  }

  static async callNext(queueId: string): Promise<{ success: boolean; entry?: QueueEntry; error?: string }> {
    return withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
      const queue = await transaction.queue.findUnique({ where: { id: queueId } });
      if (!queue) return { success: false, error: 'Queue not found' };
      if (queue.status === PrismaQueueStatus.PAUSED) {
        return { success: false, error: 'Queue is currently paused' };
      }

      const current = await transaction.token.findFirst({
        where: { queueId, status: { in: [TokenStatus.CALLED, TokenStatus.IN_CONSULT] } },
        orderBy: [{ calledAt: 'asc' }, { id: 'asc' }]
      });
      if (current) {
        await transaction.token.update({
          where: { id: current.id },
          data: { status: TokenStatus.DONE, completedAt: new Date() }
        });
      }

      const next = await transaction.token.findFirst({
        where: { queueId, status: TokenStatus.ACCEPTED },
        include: { patient: { select: { name: true, phone: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
      });
      await bumpQueueVersion(transaction, queueId);
      if (!next) return { success: false, error: 'No waiting patients in queue' };

      const called = await transaction.token.update({
        where: { id: next.id },
        data: { status: TokenStatus.CALLED, calledAt: new Date() },
        include: { patient: { select: { name: true, phone: true } } }
      });
      const entry = toEntry(called);
      return entry ? { success: true, entry } : { success: false, error: 'Unable to load called patient' };
    }, { timeout: 30_000 }));
  }

  static async startConsultation(queueId: string, entryId: string): Promise<{ success: boolean; error?: string }> {
    return withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
      const updated = await transaction.token.updateMany({
        where: { id: entryId, queueId, status: TokenStatus.CALLED },
        data: { status: TokenStatus.IN_CONSULT }
      });
      if (!updated.count) return { success: false, error: 'Called queue entry not found' };
      await bumpQueueVersion(transaction, queueId);
      return { success: true };
    }));
  }

  static async complete(queueId: string, entryId: string): Promise<{ success: boolean; error?: string }> {
    return withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
      const updated = await transaction.token.updateMany({
        where: { id: entryId, queueId, status: { in: [TokenStatus.CALLED, TokenStatus.IN_CONSULT] } },
        data: { status: TokenStatus.DONE, completedAt: new Date() }
      });
      if (!updated.count) return { success: false, error: 'Active queue entry not found' };
      await bumpQueueVersion(transaction, queueId);
      return { success: true };
    }));
  }

  static async skip(queueId: string, entryId: string): Promise<{ success: boolean; error?: string }> {
    return withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
      const updated = await transaction.token.updateMany({
        where: { id: entryId, queueId, status: { in: [TokenStatus.ACCEPTED, TokenStatus.CALLED, TokenStatus.IN_CONSULT] } },
        data: { status: TokenStatus.SKIPPED }
      });
      if (!updated.count) return { success: false, error: 'Queue entry not found' };
      await bumpQueueVersion(transaction, queueId);
      return { success: true };
    }));
  }

  static async togglePause(
    queueId: string,
    paused: boolean,
    reason?: string
  ): Promise<{ success: boolean; queue?: Queue; error?: string }> {
    const queue = await withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
      const existing = await transaction.queue.findUnique({ where: { id: queueId } });
      if (!existing) return null;
      return transaction.queue.update({
        where: { id: queueId },
        data: {
          status: paused ? PrismaQueueStatus.PAUSED : PrismaQueueStatus.ACTIVE,
          pausedReason: paused ? (reason || 'Doctor momentarily away') : null,
          version: { increment: 1 }
        }
      });
    }));
    if (!queue) return { success: false, error: 'Queue not found' };
    return {
      success: true,
      queue: {
        id: queue.id,
        doctorId: queue.doctorId,
        clinicId: queue.clinicId,
        status: queue.status,
        version: queue.version,
        entries: [],
        pausedReason: queue.pausedReason ?? undefined,
        updatedAt: queue.updatedAt.toISOString()
      }
    };
  }

  static async addWalkIn(
    queueId: string,
    patientName: string,
    patientPhone?: string
  ): Promise<{ success: boolean; entry?: QueueEntry; error?: string }> {
    return withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
      const queue = await transaction.queue.findUnique({ where: { id: queueId } });
      if (!queue) return { success: false, error: 'Queue not found' };
      const token = await transaction.token.create({
        data: {
          queueId,
          doctorId: queue.doctorId,
          type: TokenType.WALKIN,
          number: await nextTokenNumber(transaction, queueId),
          walkInName: patientName,
          walkInPhone: patientPhone,
          status: TokenStatus.ACCEPTED
        },
        include: { patient: { select: { name: true, phone: true } } }
      });
      await bumpQueueVersion(transaction, queueId);
      const entry = toEntry(token);
      return entry ? { success: true, entry } : { success: false, error: 'Unable to create walk-in token' };
    }));
  }

  static async createBooking(input: CreateBookingInput): Promise<BookingOperationResult> {
    if (!isBookingConcern(input.concern)) {
      return { success: false, error: 'A supported concern is required', statusCode: 400 };
    }
    if (input.mode === 'HOSPITAL' && !input.clinicId) {
      return { success: false, error: 'A clinic is required for hospital booking', statusCode: 400 };
    }
    if (input.mode === 'DOCTOR' && (!input.doctorId || !input.slotId)) {
      return { success: false, error: 'A doctor and slot are required for doctor booking', statusCode: 400 };
    }

    const specialty = concernSpecialties[input.concern];
    const searchTerms = specialtiesForSearch(specialty);
    try {
      return await withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
        const now = new Date();
        const doctors = await transaction.doctor.findMany({
          where: {
            verificationStatus: VerificationStatus.VERIFIED,
            queueStatus: PrismaQueueStatus.ACTIVE,
            clinic: { verificationStatus: VerificationStatus.VERIFIED },
            specialty: { in: searchTerms, mode: 'insensitive' },
            ...(input.mode === 'HOSPITAL'
              ? { clinicId: input.clinicId }
              : { id: input.doctorId })
          },
          include: {
            user: { select: { name: true } },
            clinic: { select: { id: true, name: true, autoAccept: true } },
            slots: {
              where: {
                startTime: { gte: now },
                ...(input.mode === 'DOCTOR' ? { id: input.slotId } : {})
              },
              orderBy: { startTime: 'asc' }
            }
          }
        });

        const candidates: Array<{
          doctor: (typeof doctors)[number];
          slot: (typeof doctors)[number]['slots'][number];
          queueId: string;
          etaMinutes: number;
          slotStartsAt: Date;
        }> = [];

        for (const doctor of doctors) {
          for (const slot of doctor.slots) {
            if (slot.clinicId !== doctor.clinicId) continue;
            const queue = await transaction.queue.findFirst({
              where: { doctorId: doctor.id, date: slot.date, status: PrismaQueueStatus.ACTIVE },
              select: { id: true }
            });
            if (!queue) continue;

            const bookedCount = await transaction.token.count({
              where: {
                slotId: slot.id,
                status: { in: [TokenStatus.REQUESTED, TokenStatus.ACCEPTED] }
              }
            });
            if (bookedCount >= slot.capacity) continue;

            const patientsAhead = await transaction.token.count({
              where: {
                queueId: queue.id,
                status: { in: [TokenStatus.ACCEPTED, TokenStatus.CALLED, TokenStatus.IN_CONSULT] }
              }
            });
            candidates.push({
              doctor,
              slot,
              queueId: queue.id,
              etaMinutes: patientsAhead * doctor.avgConsultMinutes,
              slotStartsAt: slot.startTime
            });
          }
        }

        candidates.sort((left, right) =>
          left.etaMinutes - right.etaMinutes ||
          left.slotStartsAt.getTime() - right.slotStartsAt.getTime() ||
          left.doctor.id.localeCompare(right.doctor.id)
        );
        const selected = candidates[0];
        if (!selected) {
          return {
            success: false,
            error: 'No verified doctor with an active queue and available upcoming slot was found',
            statusCode: 409
          };
        }

        const status = selected.doctor.clinic.autoAccept ? TokenStatus.ACCEPTED : TokenStatus.REQUESTED;
        const number = status === TokenStatus.ACCEPTED
          ? await nextTokenNumber(transaction, selected.queueId)
          : null;
        const token = await transaction.token.create({
          data: {
            queueId: selected.queueId,
            doctorId: selected.doctor.id,
            slotId: selected.slot.id,
            patientId: input.patientId,
            type: TokenType.BOOKED,
            number,
            concern: input.concern,
            specialty,
            status,
            acceptedAt: status === TokenStatus.ACCEPTED ? new Date() : null
          }
        });
        await bumpQueueVersion(transaction, selected.queueId);
        const displayCode = number === null
          ? null
          : formatQueueToken(TokenType.BOOKED, number);
        return {
          success: true,
          booking: {
            id: token.id,
            patientId: input.patientId,
            patientName: input.patientName,
            patientPhone: input.patientPhone,
            doctorId: selected.doctor.id,
            doctorName: selected.doctor.user.name,
            clinicId: selected.doctor.clinic.id,
            clinicName: selected.doctor.clinic.name,
            slotId: selected.slot.id,
            queueId: selected.queueId,
            concern: input.concern,
            specialty,
            token: displayCode,
            displayCode,
            status: status === TokenStatus.ACCEPTED ? 'ACCEPTED' : 'REQUESTED',
            createdAt: token.createdAt.toISOString(),
            slotStartsAt: selected.slot.startTime.toISOString(),
            etaMinutes: number === null ? undefined : selected.etaMinutes
          }
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 }));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
        return { success: false, error: 'Booking conflicted with another request; please try again', statusCode: 409 };
      }
      throw error;
    }
  }

  static async acceptRequest(tokenId: string): Promise<BookingOperationResult> {
    try {
      return await withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
        const request = await transaction.token.findUnique({
          where: { id: tokenId },
          include: {
            patient: { select: { name: true, phone: true } },
            doctor: { include: { user: { select: { name: true } }, clinic: { select: { id: true, name: true } } } },
            slot: true
          }
        });
        if (!request) return { success: false, error: 'Booking request not found', statusCode: 404 };
        if (request.status !== TokenStatus.REQUESTED || !request.queueId || !request.patient || !request.slot) {
          return { success: false, error: 'Booking request is no longer pending', statusCode: 409 };
        }

        const number = await nextTokenNumber(transaction, request.queueId);
        const patientsAhead = await transaction.token.count({
          where: {
            queueId: request.queueId,
            status: { in: [TokenStatus.ACCEPTED, TokenStatus.CALLED, TokenStatus.IN_CONSULT] }
          }
        });
        const updated = await transaction.token.updateMany({
          where: { id: tokenId, status: TokenStatus.REQUESTED },
          data: { status: TokenStatus.ACCEPTED, number, acceptedAt: new Date() }
        });
        if (updated.count !== 1) {
          return { success: false, error: 'Booking request is no longer pending', statusCode: 409 };
        }
        await bumpQueueVersion(transaction, request.queueId);

        const displayCode = formatQueueToken(request.type, number);
        return {
          success: true,
          booking: {
            id: request.id,
            patientId: request.patientId!,
            patientName: request.patient.name,
            patientPhone: request.patient.phone,
            doctorId: request.doctorId,
            doctorName: request.doctor.user.name,
            clinicId: request.doctor.clinic.id,
            clinicName: request.doctor.clinic.name,
            slotId: request.slotId!,
            queueId: request.queueId,
            concern: request.concern ?? '',
            specialty: request.specialty ?? request.doctor.specialty,
            status: 'ACCEPTED',
            token: displayCode,
            displayCode,
            createdAt: request.createdAt.toISOString(),
            slotStartsAt: request.slot.startTime.toISOString(),
            etaMinutes: patientsAhead * request.doctor.avgConsultMinutes
          }
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
        return { success: false, error: 'Booking request changed concurrently; please try again', statusCode: 409 };
      }
      throw error;
    }
  }

  static async rejectRequest(tokenId: string, reason?: string): Promise<BookingOperationResult> {
    return withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
      const request = await transaction.token.findUnique({
        where: { id: tokenId },
        include: {
          patient: { select: { name: true, phone: true } },
          doctor: { include: { user: { select: { name: true } }, clinic: { select: { id: true, name: true } } } },
          slot: true
        }
      });
      if (!request) return { success: false, error: 'Booking request not found', statusCode: 404 };
      if (request.status !== TokenStatus.REQUESTED || !request.queueId || !request.patient || !request.slot) {
        return { success: false, error: 'Booking request is no longer pending', statusCode: 409 };
      }

      const updated = await transaction.token.updateMany({
        where: { id: tokenId, status: TokenStatus.REQUESTED },
        data: { status: TokenStatus.REJECTED, rejectionReason: reason ?? null }
      });
      if (updated.count !== 1) {
        return { success: false, error: 'Booking request is no longer pending', statusCode: 409 };
      }
      await bumpQueueVersion(transaction, request.queueId);
      return {
        success: true,
        booking: {
          id: request.id,
          patientId: request.patientId!,
          patientName: request.patient.name,
          patientPhone: request.patient.phone,
          doctorId: request.doctorId,
          doctorName: request.doctor.user.name,
          clinicId: request.doctor.clinic.id,
          clinicName: request.doctor.clinic.name,
          slotId: request.slotId!,
          queueId: request.queueId,
          concern: request.concern ?? '',
          specialty: request.specialty ?? request.doctor.specialty,
          status: 'REJECTED',
          token: null,
          displayCode: null,
          rejectionReason: reason,
          createdAt: request.createdAt.toISOString(),
          slotStartsAt: request.slot.startTime.toISOString()
        }
      };
    }));
  }

  static async cancelBooking(tokenId: string, patientId: string): Promise<BookingOperationResult> {
    return withDatabaseRetry(() => prisma.$transaction(async (transaction) => {
      const booking = await transaction.token.findFirst({
        where: {
          id: tokenId,
          patientId,
          status: { in: [TokenStatus.REQUESTED, TokenStatus.ACCEPTED] }
        },
        include: {
          patient: { select: { name: true, phone: true } },
          doctor: { include: { user: { select: { name: true } }, clinic: { select: { id: true, name: true } } } },
          slot: true
        }
      });
      if (!booking?.queueId || !booking.patient || !booking.slot) {
        return { success: false, error: 'Active booking not found', statusCode: 404 };
      }

      const updated = await transaction.token.updateMany({
        where: {
          id: tokenId,
          patientId,
          status: { in: [TokenStatus.REQUESTED, TokenStatus.ACCEPTED] }
        },
        data: { status: TokenStatus.CANCELLED }
      });
      if (updated.count !== 1) {
        return { success: false, error: 'Booking can no longer be cancelled', statusCode: 409 };
      }
      await bumpQueueVersion(transaction, booking.queueId);
      const displayCode = booking.number === null
        ? null
        : formatQueueToken(booking.type, booking.number);
      return {
        success: true,
        booking: {
          id: booking.id,
          patientId,
          patientName: booking.patient.name,
          patientPhone: booking.patient.phone,
          doctorId: booking.doctorId,
          doctorName: booking.doctor.user.name,
          clinicId: booking.doctor.clinic.id,
          clinicName: booking.doctor.clinic.name,
          slotId: booking.slotId!,
          queueId: booking.queueId,
          concern: booking.concern ?? '',
          specialty: booking.specialty ?? booking.doctor.specialty,
          status: 'CANCELLED',
          token: displayCode,
          displayCode,
          createdAt: booking.createdAt.toISOString(),
          slotStartsAt: booking.slot.startTime.toISOString()
        }
      };
    }));
  }
}
