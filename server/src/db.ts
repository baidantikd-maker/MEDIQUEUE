import { User, DoctorProfile, Clinic, AvailabilitySlot, Booking, Queue, QueueEntry } from './types.js';

class MockDatabase {
  users: Map<string, User> = new Map();
  doctors: Map<string, DoctorProfile> = new Map();
  clinics: Map<string, Clinic> = new Map();
  slots: Map<string, AvailabilitySlot> = new Map();
  bookings: Map<string, Booking> = new Map();
  queues: Map<string, Queue> = new Map();

  constructor() {
    this.seedInitialData();
  }

  seedInitialData() {
    // 1. Clinics
    const clinic1: Clinic = {
      id: 'clinic-1',
      name: 'Apollo City Health Clinic',
      address: '74 Park Street, Kolkata - 700016',
      phone: '+91 33 2288 1234'
    };
    this.clinics.set(clinic1.id, clinic1);

    // 2. Users
    const doctorUser: User = {
      id: 'user-doc-1',
      name: 'Dr. Debolina Sen',
      phone: '+91 9830012345',
      email: 'dr.sen@apollo.com',
      role: 'DOCTOR',
      createdAt: new Date().toISOString()
    };
    const doctorUser2: User = {
      id: 'user-doc-2',
      name: 'Dr. Rajesh Mukherjee',
      phone: '+91 9830067890',
      email: 'dr.mukherjee@apollo.com',
      role: 'DOCTOR',
      createdAt: new Date().toISOString()
    };
    const receptionistUser: User = {
      id: 'user-rec-1',
      name: 'Anita Roy (Front Desk)',
      phone: '+91 9830055555',
      email: 'reception@apollo.com',
      role: 'RECEPTIONIST',
      createdAt: new Date().toISOString()
    };
    const patientUser: User = {
      id: 'user-pat-1',
      name: 'Sourav Ganguly',
      phone: '+91 9876543210',
      email: 'sourav@example.com',
      role: 'PATIENT',
      createdAt: new Date().toISOString()
    };

    [doctorUser, doctorUser2, receptionistUser, patientUser].forEach(u => this.users.set(u.id, u));

    // 3. Doctor Profiles
    const docProfile1: DoctorProfile = {
      id: 'doc-1',
      userId: doctorUser.id,
      name: doctorUser.name,
      specialization: 'General Physician & Cardiology',
      avgConsultationMinutes: 10,
      clinicId: clinic1.id,
      clinicName: clinic1.name,
      roomNumber: 'Cabin 102'
    };
    const docProfile2: DoctorProfile = {
      id: 'doc-2',
      userId: doctorUser2.id,
      name: doctorUser2.name,
      specialization: 'Pediatrics & Child Care',
      avgConsultationMinutes: 12,
      clinicId: clinic1.id,
      clinicName: clinic1.name,
      roomNumber: 'Cabin 105'
    };
    this.doctors.set(docProfile1.id, docProfile1);
    this.doctors.set(docProfile2.id, docProfile2);

    // 4. Slots for Dr. Sen
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const slot1Start = new Date(today.getTime() + 10 * 3600 * 1000); // 10:00 AM
    const slot1End = new Date(today.getTime() + 12 * 3600 * 1000);   // 12:00 PM
    const slot2Start = new Date(today.getTime() + 14 * 3600 * 1000); // 2:00 PM
    const slot2End = new Date(today.getTime() + 16 * 3600 * 1000);   // 4:00 PM

    const s1: AvailabilitySlot = {
      id: 'slot-1',
      doctorId: docProfile1.id,
      clinicId: clinic1.id,
      startsAt: slot1Start.toISOString(),
      endsAt: slot1End.toISOString(),
      capacity: 10,
      bookedCount: 4,
      status: 'OPEN'
    };
    const s2: AvailabilitySlot = {
      id: 'slot-2',
      doctorId: docProfile1.id,
      clinicId: clinic1.id,
      startsAt: slot2Start.toISOString(),
      endsAt: slot2End.toISOString(),
      capacity: 12,
      bookedCount: 0,
      status: 'OPEN'
    };
    const s3: AvailabilitySlot = {
      id: 'slot-3',
      doctorId: docProfile2.id,
      clinicId: clinic1.id,
      startsAt: slot1Start.toISOString(),
      endsAt: slot1End.toISOString(),
      capacity: 8,
      bookedCount: 1,
      status: 'OPEN'
    };
    this.slots.set(s1.id, s1);
    this.slots.set(s2.id, s2);
    this.slots.set(s3.id, s3);

    // 5. Queues
    const queue1: Queue = {
      id: 'queue-doc-1',
      doctorId: docProfile1.id,
      clinicId: clinic1.id,
      status: 'ACTIVE',
      version: 4,
      entries: [
        {
          id: 'qe-1',
          queueId: 'queue-doc-1',
          patientName: 'Aarav Sharma',
          patientPhone: '+91 9800112233',
          token: 'A-001',
          entryType: 'BOOKED',
          position: 1,
          status: 'IN_PROGRESS',
          joinedAt: new Date(Date.now() - 35 * 60000).toISOString(),
          calledAt: new Date(Date.now() - 5 * 60000).toISOString()
        },
        {
          id: 'qe-2',
          queueId: 'queue-doc-1',
          patientName: 'Priyanka Das',
          patientPhone: '+91 9800223344',
          token: 'A-002',
          entryType: 'BOOKED',
          position: 2,
          status: 'WAITING',
          joinedAt: new Date(Date.now() - 30 * 60000).toISOString()
        },
        {
          id: 'qe-3',
          queueId: 'queue-doc-1',
          patientName: 'Rohan Banerjee (Walk-in)',
          patientPhone: '+91 9800334455',
          token: 'W-003',
          entryType: 'WALK_IN',
          position: 3,
          status: 'WAITING',
          joinedAt: new Date(Date.now() - 20 * 60000).toISOString()
        },
        {
          id: 'qe-4',
          queueId: 'queue-doc-1',
          patientId: patientUser.id,
          patientName: patientUser.name,
          patientPhone: patientUser.phone,
          bookingId: 'book-init-1',
          token: 'A-004',
          entryType: 'BOOKED',
          position: 4,
          status: 'WAITING',
          joinedAt: new Date(Date.now() - 15 * 60000).toISOString()
        }
      ],
      currentEntryId: 'qe-1',
      updatedAt: new Date().toISOString()
    };

    const bookingInit: Booking = {
      id: 'book-init-1',
      patientId: patientUser.id,
      patientName: patientUser.name,
      patientPhone: patientUser.phone,
      doctorId: docProfile1.id,
      slotId: s1.id,
      token: 'A-004',
      status: 'CONFIRMED',
      createdAt: new Date(Date.now() - 15 * 60000).toISOString(),
      queueId: queue1.id
    };
    this.bookings.set(bookingInit.id, bookingInit);

    const queue2: Queue = {
      id: 'queue-doc-2',
      doctorId: docProfile2.id,
      clinicId: clinic1.id,
      status: 'ACTIVE',
      version: 1,
      entries: [
        {
          id: 'qe-2-1',
          queueId: 'queue-doc-2',
          patientName: 'Kavita Ghosh',
          patientPhone: '+91 9811223344',
          token: 'B-001',
          entryType: 'BOOKED',
          position: 1,
          status: 'WAITING',
          joinedAt: new Date(Date.now() - 10 * 60000).toISOString()
        }
      ],
      updatedAt: new Date().toISOString()
    };

    this.queues.set(queue1.id, queue1);
    this.queues.set(queue2.id, queue2);
  }
}

export const db = new MockDatabase();
