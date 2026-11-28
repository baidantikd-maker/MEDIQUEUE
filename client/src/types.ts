export type Role = 'PATIENT' | 'DOCTOR' | 'RECEPTIONIST' | 'ADMIN';

export interface DoctorProfile {
  id: string;
  name: string;
  specialization: string;
  avgConsultationMinutes: number;
  clinicId: string;
  clinicName: string;
  roomNumber: string;
  clinic?: {
    id: string;
    name: string;
    address: string;
    phone: string;
  };
}

export interface AvailabilitySlot {
  id: string;
  doctorId: string;
  clinicId: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  bookedCount: number;
  remainingSlots: number;
  status: 'OPEN' | 'FULL' | 'CANCELLED';
}

export interface QueueEntry {
  id: string;
  queueId: string;
  patientId?: string;
  patientName: string;
  patientPhone?: string;
  bookingId?: string;
  token: string;
  displayCode?: string;
  entryType: 'BOOKED' | 'WALK_IN';
  position: number;
  status: 'WAITING' | 'CALLED' | 'IN_PROGRESS' | 'SKIPPED' | 'COMPLETED' | 'CANCELLED';
  joinedAt: string;
  calledAt?: string;
  completedAt?: string;
}

export interface QueueSnapshot {
  queueId: string;
  status: 'ACTIVE' | 'PAUSED' | 'CLOSED';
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
    displayCode?: string;
    status: 'WAITING' | 'CALLED' | 'IN_PROGRESS' | 'SKIPPED' | 'COMPLETED' | 'CANCELLED';
    position: number;
    patientsAhead: number;
    etaMinutes: number;
    estimatedTime: string;
  };
}
