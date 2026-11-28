import { User, DoctorProfile, Clinic, AvailabilitySlot, Booking, Queue } from './types.js';

class InMemoryDatabase {
  users: Map<string, User> = new Map();
  doctors: Map<string, DoctorProfile> = new Map();
  clinics: Map<string, Clinic> = new Map();
  slots: Map<string, AvailabilitySlot> = new Map();
  bookings: Map<string, Booking> = new Map();
  queues: Map<string, Queue> = new Map();
}

export const db = new InMemoryDatabase();
