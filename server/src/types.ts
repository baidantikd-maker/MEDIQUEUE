export type Role = 'PATIENT' | 'DOCTOR' | 'RECEPTIONIST' | 'ADMIN';
export type AuthRole = 'PATIENT' | 'DOCTOR' | 'ADMIN';
export type ApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type PracticeType = 'hospital' | 'clinic' | 'both';

export type SlotStatus = 'AVAILABLE' | 'ALMOST_FULL' | 'FULL' | 'CANCELLED';
export type QueueStatus = 'ACTIVE' | 'PAUSED' | 'CLOSED';
export type EntryType = 'BOOKED' | 'WALK_IN';
export type EntryStatus = 'WAITING' | 'CALLED' | 'IN_PROGRESS' | 'SKIPPED' | 'COMPLETED' | 'CANCELLED';

export interface AdminRecord {
  id: string;
  fullName: string;
  email: string;
  state: string;
  city: string;
  createdAt: string;
}

export interface PatientRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  state: string;
  city: string;
  age?: number | null;
  gender?: 'Male' | 'Female' | 'Other' | null;
  createdAt: string;
}

export interface DoctorApplicationRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  state: string;
  city: string;
  registrationNumber: string;
  practiceType: PracticeType;
  hospitalName: string;
  clinicName: string;
  specialization: string;
  department: string;
  status: ApplicationStatus;
  submittedAt: string;
  reviewedAt?: string | null;
}

export interface DoctorRecord {
  id: string;
  applicationId?: string | null;
  name: string;
  email: string;
  phone: string;
  state: string;
  city: string;
  registrationNumber: string;
  practiceType: PracticeType;
  hospitalName: string;
  clinicName: string;
  title: string;
  specialization: string;
  department: string;
  clinic: string;
  roomNumber: string;
  rating: number;
  reviewsCount: number;
  experienceYears: number;
  avatar: string;
  avgConsultationMinutes: number;
  availableDays: string[];
  slotsCount: number;
  remainingSlots: number;
  about: string;
  queueId?: string;
}

export interface SlotRecord {
  id: string;
  doctorId: string;
  time: string;
  period: 'Morning' | 'Afternoon' | 'Evening';
  startsAt?: string | null;
  endsAt?: string | null;
  capacity: number;
  bookedCount: number;
  remainingSlots: number;
  status: SlotStatus;
}

export interface QueueEntryRecord {
  id: string;
  queueId: string;
  doctorId: string;
  patientId?: string | null;
  slotId?: string | null;
  slotTime: string;
  token: string;
  patientName: string;
  patientPhone: string;
  patientAge?: number | null;
  patientGender?: 'Male' | 'Female' | 'Other' | null;
  reason?: string | null;
  entryType: EntryType;
  position: number;
  patientsAhead: number;
  estimatedWaitMinutes: number;
  priority?: boolean;
  status: EntryStatus;
  notes?: string | null;
  joinedAt: string;
  calledAt?: string | null;
  completedAt?: string | null;
}

export interface QueueEventLogRecord {
  id: string;
  queueId?: string | null;
  doctorId?: string | null;
  timestamp: string;
  message: string;
  type: 'info' | 'call' | 'complete' | 'skip' | 'walkin' | 'pause';
  token?: string | null;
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
  currentServing: QueueEntryRecord | null;
  waitingCount: number;
  entries: QueueEntryRecord[];
  patientEntry?: {
    token: string;
    status: EntryStatus;
    position: number;
    patientsAhead: number;
    etaMinutes: number;
    estimatedTime: string;
  };
}
