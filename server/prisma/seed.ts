import 'dotenv/config';
import { Role, ClinicType, VerificationStatus, QueueStatus, TokenType, TokenStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma.js';

async function main() {
  const passwordHash = process.env.DEMO_MODE === 'true'
    ? await bcrypt.hash('password123', 10)
    : null;
  const admin = await prisma.user.upsert({
    where: { email: 'admin@mediqueue.local' },
    update: { name: 'MediQueue Admin', passwordHash, role: Role.ADMIN },
    create: {
      name: 'MediQueue Admin',
      email: 'admin@mediqueue.local',
      passwordHash,
      role: Role.ADMIN
    }
  });

  const clinic = await prisma.clinic.upsert({
    where: { registrationNumber: 'REG-CLINIC-001' },
    update: {
      name: 'Apollo City Health Clinic',
      type: ClinicType.CLINIC,
      address: '74 Park Street, Kolkata - 700016',
      verificationStatus: VerificationStatus.VERIFIED,
      verifiedById: admin.id,
      verifiedAt: new Date()
    },
    create: {
      name: 'Apollo City Health Clinic',
      type: ClinicType.CLINIC,
      registrationNumber: 'REG-CLINIC-001',
      address: '74 Park Street, Kolkata - 700016',
      verificationStatus: VerificationStatus.VERIFIED,
      verifiedById: admin.id,
      verifiedAt: new Date()
    }
  });

  const receptionistUser = await prisma.user.upsert({
    where: { email: 'reception@apollo.com' },
    update: { name: 'Anita Roy', passwordHash, role: Role.RECEPTIONIST, clinicId: clinic.id },
    create: {
      name: 'Anita Roy',
      phone: '+91 9830055555',
      email: 'reception@apollo.com',
      passwordHash,
      role: Role.RECEPTIONIST,
      clinicId: clinic.id
    }
  });

  const doctorOneUser = await prisma.user.upsert({
    where: { email: 'dr.sen@apollo.com' },
    update: { name: 'Dr. Debolina Sen', passwordHash, role: Role.DOCTOR },
    create: {
      name: 'Dr. Debolina Sen',
      phone: '+91 9830012345',
      email: 'dr.sen@apollo.com',
      passwordHash,
      role: Role.DOCTOR
    }
  });
  const doctorTwoUser = await prisma.user.upsert({
    where: { email: 'dr.mukherjee@apollo.com' },
    update: { name: 'Dr. Rajesh Mukherjee', passwordHash, role: Role.DOCTOR },
    create: {
      name: 'Dr. Rajesh Mukherjee',
      phone: '+91 9830067890',
      email: 'dr.mukherjee@apollo.com',
      passwordHash,
      role: Role.DOCTOR
    }
  });

  const doctorOne = await prisma.doctor.upsert({
    where: { userId: doctorOneUser.id },
    update: { clinicId: clinic.id, specialty: 'General Physician', avgConsultMinutes: 10, queueStatus: QueueStatus.ACTIVE, verificationStatus: VerificationStatus.VERIFIED, roomNumber: 'Cabin 102' },
    create: {
      userId: doctorOneUser.id,
      clinicId: clinic.id,
      specialty: 'General Physician',
      medicalRegNumber: 'MRC-GP-001',
      verificationStatus: VerificationStatus.VERIFIED,
      avgConsultMinutes: 10,
      queueStatus: QueueStatus.ACTIVE,
      roomNumber: 'Cabin 102'
    }
  });
  const doctorTwo = await prisma.doctor.upsert({
    where: { userId: doctorTwoUser.id },
    update: { clinicId: clinic.id, specialty: 'Pediatrics', avgConsultMinutes: 12, queueStatus: QueueStatus.ACTIVE, verificationStatus: VerificationStatus.VERIFIED, roomNumber: 'Cabin 105' },
    create: {
      userId: doctorTwoUser.id,
      clinicId: clinic.id,
      specialty: 'Pediatrics',
      medicalRegNumber: 'MRC-PED-002',
      verificationStatus: VerificationStatus.VERIFIED,
      avgConsultMinutes: 12,
      queueStatus: QueueStatus.ACTIVE,
      roomNumber: 'Cabin 105'
    }
  });

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const firstAppointment = new Date(today);
  firstAppointment.setHours(10, 0, 0, 0);
  if (firstAppointment <= new Date()) {
    today.setDate(today.getDate() + 1);
  }

  const queueOne = await prisma.queue.upsert({
    where: { id: 'queue-doc-1' },
    update: { doctorId: doctorOne.id, clinicId: clinic.id, date: today, status: QueueStatus.ACTIVE, pausedReason: null },
    create: { id: 'queue-doc-1', doctorId: doctorOne.id, clinicId: clinic.id, date: today, status: QueueStatus.ACTIVE }
  });
  const queueTwo = await prisma.queue.upsert({
    where: { id: 'queue-doc-2' },
    update: { doctorId: doctorTwo.id, clinicId: clinic.id, date: today, status: QueueStatus.ACTIVE, pausedReason: null },
    create: { id: 'queue-doc-2', doctorId: doctorTwo.id, clinicId: clinic.id, date: today, status: QueueStatus.ACTIVE }
  });

  await Promise.all([doctorOne, doctorTwo].flatMap((doctor, index) => {
    const start = new Date(today);
    start.setHours(index === 0 ? 10 : 11, 0, 0, 0);
    const end = new Date(today);
    end.setHours(index === 0 ? 12 : 13, 0, 0, 0);
    return [
      prisma.slot.upsert({
        where: { id: `slot-${doctor.id}-morning` },
        update: { doctorId: doctor.id, clinicId: clinic.id, date: today, startTime: start, endTime: end, capacity: 10 },
        create: { id: `slot-${doctor.id}-morning`, doctorId: doctor.id, clinicId: clinic.id, date: today, startTime: start, endTime: end, capacity: 10 }
      })
    ];
  }));

  for (const patient of [
    { name: 'Aarav Sharma', phone: '+91 9800112233' },
    { name: 'Priyanka Das', phone: '+91 9800223344' },
    { name: 'Rohan Banerjee', phone: '+91 9800334455' },
    { name: 'Kavita Ghosh', phone: '+91 9811223344' },
    { name: 'Sourav Ganguly', phone: '+91 9876543210' },
    { name: 'Asha Das', phone: '+91 9876543211' },
    { name: 'Ravi Kumar', phone: '+91 9876543212' }
  ]) {
    await prisma.user.upsert({
      where: { phone: patient.phone },
      update: { name: patient.name, role: Role.PATIENT },
      create: { name: patient.name, phone: patient.phone, role: Role.PATIENT }
    });
  }

  const seededPatients = await prisma.user.findMany({
    where: { phone: { in: ['+91 9800112233', '+91 9800223344', '+91 9800334455', '+91 9811223344'] } },
    select: { id: true, phone: true }
  });
  const patientIds = new Map(seededPatients.map((patient) => [patient.phone, patient.id]));
  const firstSlot = await prisma.slot.findFirst({ where: { doctorId: doctorOne.id } });
  const secondSlot = await prisma.slot.findFirst({ where: { doctorId: doctorTwo.id } });
  const souravId = await prisma.user.findUnique({
    where: { phone: '+91 9876543210' },
    select: { id: true }
  });
  const existingSouravToken = souravId && await prisma.token.findFirst({
    where: { patientId: souravId.id, doctorId: doctorOne.id, type: TokenType.BOOKED },
    select: { id: true }
  });
  const queueOneEntries = [
    { id: 'qe-1', number: 1, phone: '+91 9800112233', status: TokenStatus.IN_CONSULT, minutesAgo: 35, calledMinutesAgo: 5 },
    { id: 'qe-2', number: 2, phone: '+91 9800223344', status: TokenStatus.ACCEPTED, minutesAgo: 30 },
    { id: existingSouravToken?.id ?? 'qe-4', number: 4, phone: '+91 9876543210', status: TokenStatus.ACCEPTED, minutesAgo: 15 }
  ];
  for (const entry of queueOneEntries) {
    const patientId = patientIds.get(entry.phone) ??
      (await prisma.user.findUnique({ where: { phone: entry.phone }, select: { id: true } }))?.id;
    if (!patientId) continue;
    const createdAt = new Date(Date.now() - entry.minutesAgo * 60 * 1000);
    await prisma.token.upsert({
      where: { id: entry.id },
      update: {
        queueId: queueOne.id,
        number: entry.number,
        patientId,
        doctorId: doctorOne.id,
        slotId: firstSlot?.id,
        type: TokenType.BOOKED,
        concern: 'General consultation',
        specialty: 'General Physician',
        status: entry.status,
        acceptedAt: createdAt,
        createdAt,
        calledAt: entry.calledMinutesAgo !== undefined ? new Date(Date.now() - entry.calledMinutesAgo * 60 * 1000) : null,
        completedAt: null
      },
      create: {
        id: entry.id,
        queueId: queueOne.id,
        number: entry.number,
        patientId,
        doctorId: doctorOne.id,
        slotId: firstSlot?.id,
        type: TokenType.BOOKED,
        concern: 'General consultation',
        specialty: 'General Physician',
        status: entry.status,
        acceptedAt: createdAt,
        calledAt: entry.calledMinutesAgo !== undefined ? new Date(Date.now() - entry.calledMinutesAgo * 60 * 1000) : null,
        createdAt
      }
    });
  }
  await prisma.token.upsert({
    where: { id: 'qe-3' },
    update: {
      queueId: queueOne.id,
      number: 3,
      doctorId: doctorOne.id,
      type: TokenType.WALKIN,
      walkInName: 'Rohan Banerjee (Walk-in)',
      walkInPhone: '+91 9800334455',
      status: TokenStatus.ACCEPTED,
      createdAt: new Date(Date.now() - 20 * 60 * 1000),
      completedAt: null
    },
    create: {
      id: 'qe-3',
      queueId: queueOne.id,
      number: 3,
      doctorId: doctorOne.id,
      type: TokenType.WALKIN,
      walkInName: 'Rohan Banerjee (Walk-in)',
      walkInPhone: '+91 9800334455',
      status: TokenStatus.ACCEPTED,
      concern: 'Walk-in',
      specialty: 'General Physician',
      createdAt: new Date(Date.now() - 20 * 60 * 1000)
    }
  });
  const kavita = patientIds.get('+91 9811223344');
  if (kavita) {
    await prisma.token.upsert({
      where: { id: 'qe-2-1' },
      update: {
        queueId: queueTwo.id,
        number: 1,
        patientId: kavita,
        doctorId: doctorTwo.id,
        slotId: secondSlot?.id,
        type: TokenType.BOOKED,
        status: TokenStatus.ACCEPTED,
        concern: "Child's health",
        specialty: 'Pediatrics',
        acceptedAt: new Date(),
        createdAt: new Date(Date.now() - 10 * 60 * 1000)
      },
      create: {
        id: 'qe-2-1',
        queueId: queueTwo.id,
        number: 1,
        patientId: kavita,
        doctorId: doctorTwo.id,
        slotId: secondSlot?.id,
        type: TokenType.BOOKED,
        concern: "Child's health",
        specialty: 'Pediatrics',
        status: TokenStatus.ACCEPTED,
        acceptedAt: new Date(),
        createdAt: new Date(Date.now() - 10 * 60 * 1000)
      }
    });
  }

  void receptionistUser;
  console.log(`Seeded MediQueue admin ${admin.email} and clinic ${clinic.name}`);
  if (passwordHash) {
    console.log('Demo staff passwords enabled because DEMO_MODE=true');
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
