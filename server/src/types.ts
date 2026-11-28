export type Role = 'PATIENT' | 'DOCTOR' | 'RECEPTIONIST' | 'ADMIN';

export type SlotStatus = 'OPEN' | 'FULL' | 'CANCELLED';

export type BookingStatus = 'CONFIRMED' | 'CANCELLED' | 'COMPLETED';

export type QueueStatus = 'ACTIVE' | 'PAUSED' | 'CLOSED';

export type EntryType = 'BOOKED' | 'WALK_IN';

export type EntryStatus = 'WAITING' | 'CALLED' | 'IN_PROGRESS' | 'SKIPPED' | 'COMPLETED' | 'CANCELLED';

export interface User {
  id: string;
  name: string;
  phone: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface DoctorProfile {
  id: string;
  userId: string;
  name: string;
  specialization: string;
  avgConsultationMinutes: number;
  clinicId: string;
  clinicName: string;
  roomNumber: string;
}

export interface Clinic {
  id: string;
  name: string;
  address: string;
  phone: string;
}

export interface AvailabilitySlot {
  id: string;
  doctorId: string;
  clinicId: string;
  startsAt: string; // ISO
  endsAt: string;   // ISO
  capacity: number;
  bookedCount: number;
  status: SlotStatus;
}

export interface Booking {
  id: string;
  patientId: string;
  patientName: string;
  patientPhone: string;
  doctorId: string;
  slotId: string;
  token: string;
  status: BookingStatus;
  createdAt: string;
  queueId: string;
}

export interface QueueEntry {
  id: string;
  queueId: string;
  patientId?: string;
  patientName: string;
  patientPhone?: string;
  bookingId?: string;
  token: string;
  displayCode: string;
  entryType: EntryType;
  position: number;
  status: EntryStatus;
  joinedAt: string;
  calledAt?: string;
  completedAt?: string;
}

export interface Queue {
  id: string;
  doctorId: string;
  clinicId: string;
  status: QueueStatus;
  version: number;
  entries: QueueEntry[];
  currentEntryId?: string;
  pausedReason?: string;
  updatedAt: string;
}

export interface QueueSnapshot {
  queueId: string;
  status: QueueStatus;
  version: number;
  doctor: {
    id: string;
    name: string;
    specialization: string;
    avgConsultationMinutes: number;
    roomNumber: string;
  };
  clinic: {
    id: string;
    name: string;
    address: string;
  };
  currentServing: QueueEntry | null;
  waitingCount: number;
  entries: QueueEntry[];
  patientEntry?: {
    token: string;
    displayCode: string;
    status: EntryStatus;
    position: number;
    patientsAhead: number;
    etaMinutes: number;
    estimatedTime: string;
  };
}
