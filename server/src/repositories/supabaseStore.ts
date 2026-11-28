import { getSupabaseClient } from '../lib/supabase.js';
import { hashPassword, verifyPassword } from '../lib/auth.js';
import {
  AdminRecord,
  ApplicationStatus,
  DoctorApplicationRecord,
  DoctorRecord,
  PatientRecord,
  PracticeType,
  QueueEntryRecord,
  QueueEventLogRecord,
  QueueSnapshot,
  QueueStatus,
  SlotRecord,
} from '../types.js';

const DEFAULT_AVATAR =
  'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?auto=format&fit=crop&w=400&q=80';

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function formatClockTime(iso: string | Date): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(typeof iso === 'string' ? new Date(iso) : iso);
}

function buildClinicLabel(row: {
  practice_type: string;
  hospital_name?: string | null;
  clinic_name?: string | null;
  city?: string | null;
  state?: string | null;
}): string {
  const places = [row.hospital_name, row.clinic_name].filter((v) => Boolean(v && v.trim()));
  const location = [row.city, row.state].filter((v) => Boolean(v && v.trim())).join(', ');
  if (places.length > 0 && location) return `${places.join(' · ')} (${location})`;
  if (places.length > 0) return places.join(' · ');
  if (location) return `MediQueue Clinic (${location})`;
  return 'MediQueue Clinic';
}

function mapAdmin(row: any): AdminRecord {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    state: row.state || '',
    city: row.city || '',
    createdAt: row.created_at,
  };
}

function mapPatient(row: any): PatientRecord {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone || '',
    state: row.state || '',
    city: row.city || '',
    age: row.age ?? null,
    gender: row.gender ?? null,
    createdAt: row.created_at,
  };
}

function mapApplication(row: any): DoctorApplicationRecord {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    state: row.state || '',
    city: row.city || '',
    registrationNumber: row.registration_number,
    practiceType: row.practice_type as PracticeType,
    hospitalName: row.hospital_name || '',
    clinicName: row.clinic_name || '',
    specialization: row.specialization || 'General Medicine',
    department: row.department || 'General OPD',
    status: row.status as ApplicationStatus,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at ?? null,
  };
}

function mapSlot(row: any): SlotRecord {
  const capacity = Number(row.capacity) || 10;
  const bookedCount = Number(row.booked_count) || 0;
  return {
    id: row.id,
    doctorId: row.doctor_id,
    time: row.time_label,
    period: row.period,
    startsAt: row.starts_at ?? null,
    endsAt: row.ends_at ?? null,
    capacity,
    bookedCount,
    remainingSlots: Math.max(0, capacity - bookedCount),
    status: row.status,
  };
}

function mapDoctor(row: any, slots: SlotRecord[] = [], queueId?: string): DoctorRecord {
  const docSlots = slots.filter((s) => s.doctorId === row.id);
  const remainingSlots = docSlots.reduce((acc, s) => acc + Math.max(0, s.capacity - s.bookedCount), 0);

  return {
    id: row.id,
    applicationId: row.application_id ?? null,
    name: row.full_name,
    email: row.email,
    phone: row.phone || '',
    state: row.state || '',
    city: row.city || '',
    registrationNumber: row.registration_number,
    practiceType: row.practice_type as PracticeType,
    hospitalName: row.hospital_name || '',
    clinicName: row.clinic_name || '',
    title: row.title || 'Consultant Physician',
    specialization: row.specialization || 'General Medicine',
    department: row.department || 'General OPD',
    clinic: buildClinicLabel(row),
    roomNumber: row.room_number || 'Room 101',
    rating: Number(row.rating ?? 4.9),
    reviewsCount: Number(row.reviews_count ?? 0),
    experienceYears: Number(row.experience_years ?? 5),
    avatar: row.avatar || DEFAULT_AVATAR,
    avgConsultationMinutes: Number(row.avg_consultation_minutes ?? 10),
    availableDays: Array.isArray(row.available_days) ? row.available_days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    slotsCount: docSlots.length,
    remainingSlots,
    about: row.about || 'Verified specialist practicing on MediQueue.',
    queueId,
  };
}

function computeDerivedQueueEntries(rawEntries: any[], avgMinutesByDoctor: Map<string, number>): QueueEntryRecord[] {
  // Group by doctor_id so positions & patientsAhead are computed per doctor's queue
  const byDoctor = new Map<string, any[]>();
  for (const row of rawEntries) {
    const list = byDoctor.get(row.doctor_id) ?? [];
    list.push(row);
    byDoctor.set(row.doctor_id, list);
  }

  const result: QueueEntryRecord[] = [];

  for (const [doctorId, docRows] of byDoctor.entries()) {
    const avgMinutes = avgMinutesByDoctor.get(doctorId) ?? 10;

    // Sort waiting/called consistently: priority first, then position, then joined_at
    const sorted = [...docRows].sort((a, b) => {
      if (a.priority !== b.priority) return a.priority ? -1 : 1;
      if ((a.position ?? 0) !== (b.position ?? 0)) return (a.position ?? 0) - (b.position ?? 0);
      return new Date(a.joined_at).getTime() - new Date(b.joined_at).getTime();
    });

    const activeWaiting = sorted.filter((e) => e.status === 'WAITING' || e.status === 'CALLED');

    for (const row of sorted) {
      let position = 0;
      let patientsAhead = 0;
      let estimatedWaitMinutes = 0;

      if (row.status === 'WAITING' || row.status === 'CALLED') {
        const idx = activeWaiting.findIndex((e) => e.id === row.id);
        if (idx !== -1) {
          position = idx + 1;
          patientsAhead = idx;
          estimatedWaitMinutes = patientsAhead * avgMinutes;
        }
      }

      result.push({
        id: row.id,
        queueId: row.queue_id,
        doctorId: row.doctor_id,
        patientId: row.patient_id ?? null,
        slotId: row.slot_id ?? null,
        slotTime: row.slot_time || 'Walk-in Queue',
        token: row.token,
        patientName: row.patient_name,
        patientPhone: row.patient_phone || '',
        patientAge: row.patient_age ?? null,
        patientGender: row.patient_gender ?? null,
        reason: row.reason ?? null,
        entryType: row.entry_type,
        position,
        patientsAhead,
        estimatedWaitMinutes,
        priority: Boolean(row.priority),
        status: row.status,
        notes: row.notes ?? null,
        joinedAt: formatClockTime(row.joined_at),
        calledAt: row.called_at ? formatClockTime(row.called_at) : null,
        completedAt: row.completed_at ? formatClockTime(row.completed_at) : null,
      });
    }
  }

  return result;
}

function mapLog(row: any): QueueEventLogRecord {
  return {
    id: row.id,
    queueId: row.queue_id ?? null,
    doctorId: row.doctor_id ?? null,
    timestamp: formatClockTime(row.created_at),
    message: row.message,
    type: row.event_type,
    token: row.token ?? null,
  };
}

async function ensureDoctorQueueAndSlots(doctorId: string): Promise<string> {
  const supabase = getSupabaseClient();

  const { data: existingQueue } = await supabase
    .from('queues')
    .select('id')
    .eq('doctor_id', doctorId)
    .maybeSingle();

  let queueId = existingQueue?.id as string | undefined;
  if (!queueId) {
    const { data: createdQueue, error: queueErr } = await supabase
      .from('queues')
      .insert({ doctor_id: doctorId, status: 'ACTIVE', version: 1 })
      .select('id')
      .single();
    if (queueErr) throw new Error(queueErr.message);
    queueId = createdQueue.id;
  }

  const { data: existingSlots } = await supabase
    .from('availability_slots')
    .select('id')
    .eq('doctor_id', doctorId)
    .limit(1);

  if (!existingSlots || existingSlots.length === 0) {
    const today = new Date();
    const makeIso = (hour: number, minute: number) => {
      const d = new Date(today);
      d.setHours(hour, minute, 0, 0);
      return d.toISOString();
    };

    const defaultSlots = [
      {
        doctor_id: doctorId,
        time_label: '09:00 AM - 12:00 PM',
        period: 'Morning',
        starts_at: makeIso(9, 0),
        ends_at: makeIso(12, 0),
        capacity: 10,
        booked_count: 0,
        status: 'AVAILABLE',
      },
      {
        doctor_id: doctorId,
        time_label: '02:00 PM - 05:00 PM',
        period: 'Afternoon',
        starts_at: makeIso(14, 0),
        ends_at: makeIso(17, 0),
        capacity: 10,
        booked_count: 0,
        status: 'AVAILABLE',
      },
      {
        doctor_id: doctorId,
        time_label: '06:00 PM - 08:30 PM',
        period: 'Evening',
        starts_at: makeIso(18, 0),
        ends_at: makeIso(20, 30),
        capacity: 8,
        booked_count: 0,
        status: 'AVAILABLE',
      },
    ];

    const { error: slotsErr } = await supabase.from('availability_slots').insert(defaultSlots);
    if (slotsErr) throw new Error(slotsErr.message);
  }

  return queueId!;
}

async function createDoctorFromApplicationRow(appRow: any): Promise<DoctorRecord> {
  const supabase = getSupabaseClient();

  const { data: existingDoc } = await supabase
    .from('doctors')
    .select('*')
    .eq('email', normalizeEmail(appRow.email))
    .maybeSingle();

  let doctorRow = existingDoc;

  if (!doctorRow) {
    const { data: inserted, error: insertErr } = await supabase
      .from('doctors')
      .insert({
        application_id: appRow.id,
        full_name: appRow.full_name.startsWith('Dr.') ? appRow.full_name : `Dr. ${appRow.full_name}`,
        email: normalizeEmail(appRow.email),
        phone: appRow.phone || '',
        password_hash: appRow.password_hash,
        state: appRow.state || '',
        city: appRow.city || '',
        registration_number: appRow.registration_number,
        practice_type: appRow.practice_type,
        hospital_name: appRow.hospital_name || '',
        clinic_name: appRow.clinic_name || '',
        specialization: appRow.specialization || 'General Medicine',
        department: appRow.department || 'General OPD',
        room_number: 'Room 101',
        about: `Verified ${appRow.specialization || 'medical'} specialist serving in ${appRow.city || 'India'}.`,
      })
      .select('*')
      .single();

    if (insertErr) throw new Error(insertErr.message);
    doctorRow = inserted;
  }

  const queueId = await ensureDoctorQueueAndSlots(doctorRow.id);
  const { data: docSlots } = await supabase
    .from('availability_slots')
    .select('*')
    .eq('doctor_id', doctorRow.id);

  return mapDoctor(doctorRow, (docSlots || []).map(mapSlot), queueId);
}

async function insertLog(params: {
  queueId?: string | null;
  doctorId?: string | null;
  token?: string | null;
  eventType: QueueEventLogRecord['type'];
  message: string;
}) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.from('queue_event_logs').insert({
    queue_id: params.queueId ?? null,
    doctor_id: params.doctorId ?? null,
    token: params.token ?? null,
    event_type: params.eventType,
    message: params.message,
  });
  if (error) {
    console.error('Failed to insert queue_event_logs:', error.message);
  }
}

export const SupabaseStore = {
  /* ---------------- ADMINS ---------------- */
  async createAdmin(input: {
    fullName: string;
    email: string;
    password: string;
    state: string;
    city: string;
  }): Promise<{ ok: true; admin: AdminRecord } | { ok: false; statusCode: number; message: string }> {
    const supabase = getSupabaseClient();
    const email = normalizeEmail(input.email);

    const { data: existing, error: lookupErr } = await supabase
      .from('admins')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (lookupErr) throw new Error(lookupErr.message);
    if (existing) {
      return { ok: false, statusCode: 409, message: 'An admin account already uses this email.' };
    }

    const { data, error } = await supabase
      .from('admins')
      .insert({
        full_name: input.fullName.trim(),
        email,
        password_hash: hashPassword(input.password),
        state: input.state.trim(),
        city: input.city.trim(),
      })
      .select('id, full_name, email, state, city, created_at')
      .single();

    if (error) throw new Error(error.message);
    return { ok: true, admin: mapAdmin(data) };
  },

  async signInAdmin(input: {
    email: string;
    password: string;
    state?: string;
    city?: string;
  }): Promise<{ ok: true; admin: AdminRecord } | { ok: false; statusCode: number; message: string }> {
    const supabase = getSupabaseClient();
    const email = normalizeEmail(input.email);

    const { data: row, error } = await supabase
      .from('admins')
      .select('*')
      .eq('email', email)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!row || !verifyPassword(input.password, row.password_hash)) {
      return { ok: false, statusCode: 401, message: 'Email or password is incorrect.' };
    }

    let updatedRow = row;
    if (input.state && input.city) {
      const { data: saved } = await supabase
        .from('admins')
        .update({ state: input.state.trim(), city: input.city.trim() })
        .eq('id', row.id)
        .select('*')
        .single();
      if (saved) updatedRow = saved;
    }

    return { ok: true, admin: mapAdmin(updatedRow) };
  },

  async getAdminById(id: string): Promise<AdminRecord | null> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('admins')
      .select('id, full_name, email, state, city, created_at')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapAdmin(data) : null;
  },

  /* ---------------- PATIENTS ---------------- */
  async createPatient(input: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    state: string;
    city: string;
    age?: number;
    gender?: 'Male' | 'Female' | 'Other';
  }): Promise<{ ok: true; patient: PatientRecord } | { ok: false; statusCode: number; message: string }> {
    const supabase = getSupabaseClient();
    const email = normalizeEmail(input.email);

    const { data: existing, error: lookupErr } = await supabase
      .from('patients')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (lookupErr) throw new Error(lookupErr.message);
    if (existing) {
      return { ok: false, statusCode: 409, message: 'A patient account already exists with this email.' };
    }

    const { data, error } = await supabase
      .from('patients')
      .insert({
        full_name: input.fullName.trim(),
        email,
        phone: input.phone.trim(),
        password_hash: hashPassword(input.password),
        state: input.state.trim(),
        city: input.city.trim(),
        age: input.age ?? null,
        gender: input.gender ?? null,
      })
      .select('id, full_name, email, phone, state, city, age, gender, created_at')
      .single();

    if (error) throw new Error(error.message);
    return { ok: true, patient: mapPatient(data) };
  },

  async signInPatient(input: {
    email: string;
    password: string;
    state?: string;
    city?: string;
  }): Promise<{ ok: true; patient: PatientRecord } | { ok: false; statusCode: number; message: string }> {
    const supabase = getSupabaseClient();
    const email = normalizeEmail(input.email);

    const { data: row, error } = await supabase
      .from('patients')
      .select('*')
      .eq('email', email)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!row || !verifyPassword(input.password, row.password_hash)) {
      return { ok: false, statusCode: 401, message: 'Invalid email or password.' };
    }

    let updatedRow = row;
    if (input.state && input.city) {
      const { data: saved } = await supabase
        .from('patients')
        .update({ state: input.state.trim(), city: input.city.trim() })
        .eq('id', row.id)
        .select('*')
        .single();
      if (saved) updatedRow = saved;
    }

    return { ok: true, patient: mapPatient(updatedRow) };
  },

  async getPatientById(id: string): Promise<PatientRecord | null> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('patients')
      .select('id, full_name, email, phone, state, city, age, gender, created_at')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapPatient(data) : null;
  },

  /* ---------------- DOCTOR APPLICATIONS & DOCTORS ---------------- */
  async createDoctorApplication(input: {
    fullName: string;
    email: string;
    phone: string;
    state: string;
    city: string;
    registrationNumber: string;
    practiceType: PracticeType;
    hospitalName: string;
    clinicName: string;
    specialization?: string;
    department?: string;
    password: string;
  }): Promise<{ ok: true; application: DoctorApplicationRecord; message: string } | { ok: false; statusCode: number; message: string }> {
    const supabase = getSupabaseClient();
    const email = normalizeEmail(input.email);

    const { data: existing, error: lookupErr } = await supabase
      .from('doctor_applications')
      .select('*')
      .eq('email', email)
      .maybeSingle();

    if (lookupErr) throw new Error(lookupErr.message);

    if (existing?.status === 'PENDING') {
      return { ok: false, statusCode: 409, message: 'Your application is already awaiting review.' };
    }
    if (existing?.status === 'APPROVED') {
      return { ok: false, statusCode: 409, message: 'Your application is already approved. Please sign in.' };
    }

    const payload = {
      full_name: input.fullName.trim(),
      email,
      phone: input.phone.trim(),
      state: input.state.trim(),
      city: input.city.trim(),
      registration_number: input.registrationNumber.trim(),
      password_hash: hashPassword(input.password),
      practice_type: input.practiceType,
      hospital_name: input.hospitalName.trim(),
      clinic_name: input.clinicName.trim(),
      specialization: input.specialization?.trim() || 'General Medicine',
      department: input.department?.trim() || 'General OPD',
      status: 'PENDING',
      submitted_at: new Date().toISOString(),
      reviewed_at: null,
      reviewed_by_admin_id: null,
    };

    const query = existing
      ? supabase.from('doctor_applications').update(payload).eq('id', existing.id)
      : supabase.from('doctor_applications').insert(payload);

    const { data, error } = await query.select('*').single();
    if (error) throw new Error(error.message);

    return {
      ok: true,
      application: mapApplication(data),
      message: 'Your application has been sent to the admin for review.',
    };
  },

  async listDoctorApplications(): Promise<DoctorApplicationRecord[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('doctor_applications')
      .select('*')
      .order('submitted_at', { ascending: false });

    if (error) throw new Error(error.message);
    return (data || []).map(mapApplication);
  },

  async reviewDoctorApplication(
    applicationId: string,
    status: Exclude<ApplicationStatus, 'PENDING'>,
    adminId?: string
  ): Promise<{ application: DoctorApplicationRecord; doctor?: DoctorRecord }> {
    const supabase = getSupabaseClient();

    const { data: appRow, error } = await supabase
      .from('doctor_applications')
      .update({
        status,
        reviewed_at: new Date().toISOString(),
        reviewed_by_admin_id: adminId ?? null,
      })
      .eq('id', applicationId)
      .select('*')
      .single();

    if (error || !appRow) {
      throw new Error(error?.message || 'Doctor application not found.');
    }

    let doctor: DoctorRecord | undefined;
    if (status === 'APPROVED') {
      doctor = await createDoctorFromApplicationRow(appRow);
    }

    return { application: mapApplication(appRow), doctor };
  },

  async signInDoctor(input: {
    email: string;
    password: string;
    state?: string;
    city?: string;
  }): Promise<{ ok: true; doctor: DoctorRecord } | { ok: false; statusCode: number; message: string }> {
    const supabase = getSupabaseClient();
    const email = normalizeEmail(input.email);

    const { data: docRow, error: docErr } = await supabase
      .from('doctors')
      .select('*')
      .eq('email', email)
      .maybeSingle();

    if (docErr) throw new Error(docErr.message);

    if (docRow) {
      if (!verifyPassword(input.password, docRow.password_hash)) {
        return { ok: false, statusCode: 401, message: 'Check your email and password, then try again.' };
      }

      let finalDocRow = docRow;
      if (input.state && input.city) {
        const { data: saved } = await supabase
          .from('doctors')
          .update({ state: input.state.trim(), city: input.city.trim() })
          .eq('id', docRow.id)
          .select('*')
          .single();
        if (saved) finalDocRow = saved;
      }

      const queueId = await ensureDoctorQueueAndSlots(finalDocRow.id);
      const { data: slotsRows } = await supabase
        .from('availability_slots')
        .select('*')
        .eq('doctor_id', finalDocRow.id);

      return { ok: true, doctor: mapDoctor(finalDocRow, (slotsRows || []).map(mapSlot), queueId) };
    }

    // Fallback check against doctor_applications to surface accurate approval state
    const { data: appRow, error: appErr } = await supabase
      .from('doctor_applications')
      .select('*')
      .eq('email', email)
      .maybeSingle();

    if (appErr) throw new Error(appErr.message);

    if (!appRow) {
      return { ok: false, statusCode: 403, message: 'Submit a doctor application before signing in.' };
    }
    if (appRow.status === 'PENDING') {
      return { ok: false, statusCode: 403, message: 'Your application is awaiting admin review.' };
    }
    if (appRow.status === 'REJECTED') {
      return {
        ok: false,
        statusCode: 403,
        message: 'Your application was rejected. Contact the clinic administrator for more information.',
      };
    }

    // Approved application without doctor row yet
    if (!verifyPassword(input.password, appRow.password_hash)) {
      return { ok: false, statusCode: 401, message: 'Check your email and password, then try again.' };
    }
    const doctor = await createDoctorFromApplicationRow(appRow);
    return { ok: true, doctor };
  },

  async getDoctorById(id: string): Promise<DoctorRecord | null> {
    const supabase = getSupabaseClient();
    const { data: docRow, error } = await supabase
      .from('doctors')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!docRow) return null;

    const { data: slotsRows } = await supabase.from('availability_slots').select('*').eq('doctor_id', id);
    const { data: queueRow } = await supabase.from('queues').select('id').eq('doctor_id', id).maybeSingle();
    return mapDoctor(docRow, (slotsRows || []).map(mapSlot), queueRow?.id);
  },

  async listDoctors(): Promise<DoctorRecord[]> {
    const supabase = getSupabaseClient();
    const [{ data: docRows, error: docErr }, { data: slotRows }, { data: queueRows }] = await Promise.all([
      supabase.from('doctors').select('*').eq('is_active', true).order('created_at', { ascending: true }),
      supabase.from('availability_slots').select('*').order('created_at', { ascending: true }),
      supabase.from('queues').select('id, doctor_id'),
    ]);

    if (docErr) throw new Error(docErr.message);
    const slots = (slotRows || []).map(mapSlot);
    const queueByDoc = new Map<string, string>();
    for (const q of queueRows || []) {
      queueByDoc.set(q.doctor_id, q.id);
    }

    return (docRows || []).map((row) => mapDoctor(row, slots, queueByDoc.get(row.id)));
  },

  async getDoctorAvailability(doctorId: string) {
    const supabase = getSupabaseClient();
    const doctor = await this.getDoctorById(doctorId);
    if (!doctor) return null;

    const { data: slotRows, error } = await supabase
      .from('availability_slots')
      .select('*')
      .eq('doctor_id', doctorId)
      .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);

    const queueId = doctor.queueId || (await ensureDoctorQueueAndSlots(doctorId));
    return {
      doctor,
      queueId,
      slots: (slotRows || []).map(mapSlot),
    };
  },

  async updateDoctorAvgTime(doctorId: string, minutes: number): Promise<DoctorRecord | null> {
    const supabase = getSupabaseClient();
    const clamped = Math.max(1, Math.min(120, Math.round(minutes)));
    const { data, error } = await supabase
      .from('doctors')
      .update({ avg_consultation_minutes: clamped })
      .eq('id', doctorId)
      .select('*')
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) return null;

    const { data: queueRow } = await supabase.from('queues').select('id').eq('doctor_id', doctorId).maybeSingle();
    await insertLog({
      queueId: queueRow?.id ?? null,
      doctorId,
      eventType: 'info',
      message: `Average consultation time updated to ${clamped} mins for ${data.full_name}.`,
    });

    return this.getDoctorById(doctorId);
  },

  async createSlot(input: {
    doctorId: string;
    time: string;
    period: 'Morning' | 'Afternoon' | 'Evening';
    capacity: number;
  }): Promise<SlotRecord> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('availability_slots')
      .insert({
        doctor_id: input.doctorId,
        time_label: input.time.trim(),
        period: input.period,
        capacity: Math.max(1, input.capacity),
        booked_count: 0,
        status: 'AVAILABLE',
      })
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    return mapSlot(data);
  },

  /* ---------------- ADMIN OVERVIEW ---------------- */
  async getAdminOverview() {
    const supabase = getSupabaseClient();
    const [adminsRes, patientsRes, doctorsRes, appsRes] = await Promise.all([
      supabase.from('admins').select('id, full_name, email, state, city, created_at').order('created_at', { ascending: false }),
      supabase.from('patients').select('id, full_name, email, phone, state, city, age, gender, created_at').order('created_at', { ascending: false }),
      supabase.from('doctors').select('*').order('created_at', { ascending: false }),
      supabase.from('doctor_applications').select('*').order('submitted_at', { ascending: false }),
    ]);

    if (adminsRes.error) throw new Error(adminsRes.error.message);
    if (patientsRes.error) throw new Error(patientsRes.error.message);
    if (doctorsRes.error) throw new Error(doctorsRes.error.message);
    if (appsRes.error) throw new Error(appsRes.error.message);

    return {
      counts: {
        admins: (adminsRes.data || []).length,
        patients: (patientsRes.data || []).length,
        doctors: (doctorsRes.data || []).length,
        pendingApplications: (appsRes.data || []).filter((a) => a.status === 'PENDING').length,
      },
      admins: (adminsRes.data || []).map(mapAdmin),
      patients: (patientsRes.data || []).map(mapPatient),
      doctors: (doctorsRes.data || []).map((d) => mapDoctor(d)),
      applications: (appsRes.data || []).map(mapApplication),
    };
  },

  /* ---------------- BOOTSTRAP & QUEUE OPERATIONS ---------------- */
  async getBootstrapData() {
    const supabase = getSupabaseClient();
    const [docRes, slotRes, queueRes, entryRes, logRes] = await Promise.all([
      supabase.from('doctors').select('*').eq('is_active', true).order('created_at', { ascending: true }),
      supabase.from('availability_slots').select('*').order('created_at', { ascending: true }),
      supabase.from('queues').select('*'),
      supabase.from('queue_entries').select('*').order('joined_at', { ascending: true }),
      supabase.from('queue_event_logs').select('*').order('created_at', { ascending: false }).limit(50),
    ]);

    if (docRes.error) throw new Error(docRes.error.message);
    if (slotRes.error) throw new Error(slotRes.error.message);
    if (queueRes.error) throw new Error(queueRes.error.message);
    if (entryRes.error) throw new Error(entryRes.error.message);
    if (logRes.error) throw new Error(logRes.error.message);

    const slots = (slotRes.data || []).map(mapSlot);
    const queueByDoc = new Map<string, any>();
    const avgMinutesByDoc = new Map<string, number>();

    for (const q of queueRes.data || []) {
      queueByDoc.set(q.doctor_id, q);
    }
    for (const d of docRes.data || []) {
      avgMinutesByDoc.set(d.id, Number(d.avg_consultation_minutes ?? 10));
    }

    const doctors = (docRes.data || []).map((row) => mapDoctor(row, slots, queueByDoc.get(row.id)?.id));
    const entries = computeDerivedQueueEntries(entryRes.data || [], avgMinutesByDoc);
    const logs = (logRes.data || []).map(mapLog);

    const queueStates: Record<string, QueueStatus> = {};
    for (const q of queueRes.data || []) {
      queueStates[q.doctor_id] = q.status as QueueStatus;
    }

    return { doctors, slots, entries, logs, queueStates };
  },

  async resolveQueueByIdOrDoctor(queueIdOrDoctorId: string) {
    const supabase = getSupabaseClient();
    const { data: byQueue } = await supabase
      .from('queues')
      .select('*')
      .eq('id', queueIdOrDoctorId)
      .maybeSingle();
    if (byQueue) return byQueue;

    const { data: byDoc } = await supabase
      .from('queues')
      .select('*')
      .eq('doctor_id', queueIdOrDoctorId)
      .maybeSingle();
    if (byDoc) return byDoc;

    // Check if doctor exists and auto-provision queue
    const { data: doc } = await supabase
      .from('doctors')
      .select('id')
      .eq('id', queueIdOrDoctorId)
      .maybeSingle();
    if (!doc) return null;

    const queueId = await ensureDoctorQueueAndSlots(doc.id);
    const { data: created } = await supabase.from('queues').select('*').eq('id', queueId).single();
    return created;
  },

  async getQueueSnapshot(queueIdOrDoctorId: string, patientTokenOrId?: string): Promise<QueueSnapshot | null> {
    const supabase = getSupabaseClient();
    const queue = await this.resolveQueueByIdOrDoctor(queueIdOrDoctorId);
    if (!queue) return null;

    const [{ data: docRow }, { data: rawEntries }] = await Promise.all([
      supabase.from('doctors').select('*').eq('id', queue.doctor_id).single(),
      supabase.from('queue_entries').select('*').eq('queue_id', queue.id).order('joined_at', { ascending: true }),
    ]);

    if (!docRow) return null;
    const avgMinutes = Number(docRow.avg_consultation_minutes ?? 10);
    const avgMap = new Map([[docRow.id, avgMinutes]]);
    const entries = computeDerivedQueueEntries(rawEntries || [], avgMap);

    const currentServing = entries.find((e) => e.status === 'CALLED' || e.status === 'IN_PROGRESS') || null;
    const waitingEntries = entries.filter((e) => e.status === 'WAITING');

    let patientEntry: QueueSnapshot['patientEntry'];
    if (patientTokenOrId) {
      const target = entries.find(
        (e) => e.token === patientTokenOrId || e.id === patientTokenOrId || e.patientId === patientTokenOrId
      );
      if (target) {
        if (target.status === 'WAITING') {
          const idx = waitingEntries.findIndex((e) => e.id === target.id);
          const patientsAhead = Math.max(0, idx + (currentServing ? 1 : 0));
          const etaMinutes = patientsAhead * avgMinutes;
          const estimatedTime = formatClockTime(new Date(Date.now() + etaMinutes * 60000));
          patientEntry = {
            token: target.token,
            status: target.status,
            position: idx + 1,
            patientsAhead,
            etaMinutes,
            estimatedTime,
          };
        } else {
          patientEntry = {
            token: target.token,
            status: target.status,
            position: target.status === 'CALLED' || target.status === 'IN_PROGRESS' ? 0 : -1,
            patientsAhead: 0,
            etaMinutes: 0,
            estimatedTime: 'Now',
          };
        }
      }
    }

    return {
      queueId: queue.id,
      status: queue.status,
      version: queue.version,
      doctor: {
        id: docRow.id,
        name: docRow.full_name,
        specialization: docRow.specialization,
        avgConsultationMinutes: avgMinutes,
        roomNumber: docRow.room_number,
      },
      clinic: {
        id: docRow.id,
        name: buildClinicLabel(docRow),
        address: [docRow.city, docRow.state].filter(Boolean).join(', '),
      },
      currentServing,
      waitingCount: waitingEntries.length,
      entries,
      patientEntry,
    };
  },

  async createBooking(input: {
    slotId: string;
    doctorId: string;
    patientName: string;
    patientPhone: string;
    patientId?: string | null;
    patientAge?: number;
    patientGender?: 'Male' | 'Female' | 'Other';
    reason?: string;
  }) {
    const supabase = getSupabaseClient();

    const { data: slotRow, error: slotErr } = await supabase
      .from('availability_slots')
      .select('*')
      .eq('id', input.slotId)
      .eq('doctor_id', input.doctorId)
      .maybeSingle();

    if (slotErr) throw new Error(slotErr.message);
    if (!slotRow) return { success: false as const, error: 'Slot not found' };
    if (slotRow.status === 'FULL' || slotRow.booked_count >= slotRow.capacity) {
      return { success: false as const, error: 'Slot is completely full' };
    }

    const queueId = await ensureDoctorQueueAndSlots(input.doctorId);

    // Optimistic atomic slot increment: only succeeds if booked_count hasn't reached capacity
    const nextBooked = slotRow.booked_count + 1;
    const nextStatus =
      nextBooked >= slotRow.capacity
        ? 'FULL'
        : nextBooked >= slotRow.capacity - 1
          ? 'ALMOST_FULL'
          : 'AVAILABLE';

    const { data: updatedSlot, error: updateSlotErr } = await supabase
      .from('availability_slots')
      .update({ booked_count: nextBooked, status: nextStatus })
      .eq('id', slotRow.id)
      .eq('booked_count', slotRow.booked_count)
      .select('*')
      .maybeSingle();

    if (updateSlotErr) throw new Error(updateSlotErr.message);
    if (!updatedSlot) {
      return { success: false as const, error: 'Slot was just filled by another patient. Please pick another slot.' };
    }

    const { data: existingEntries, error: entriesErr } = await supabase
      .from('queue_entries')
      .select('token, position')
      .eq('doctor_id', input.doctorId);
    if (entriesErr) throw new Error(entriesErr.message);

    const usedTokens = new Set((existingEntries || []).map((e) => e.token));
    const highestNum = Math.max(
      0,
      ...(existingEntries || [])
        .map((e) => Number(String(e.token).replace(/^A-/, '')))
        .filter((n) => Number.isFinite(n))
    );
    let nextNum = highestNum + 1;
    let token = `A-${String(nextNum).padStart(3, '0')}`;
    while (usedTokens.has(token)) {
      nextNum += 1;
      token = `A-${String(nextNum).padStart(3, '0')}`;
    }

    const nextPosition =
      Math.max(0, ...(existingEntries || []).map((e) => Number(e.position || 0))) + 1;

    const { data: insertedEntry, error: insertErr } = await supabase
      .from('queue_entries')
      .insert({
        queue_id: queueId,
        doctor_id: input.doctorId,
        patient_id: input.patientId ?? null,
        slot_id: slotRow.id,
        slot_time: slotRow.time_label,
        token,
        patient_name: input.patientName.trim(),
        patient_phone: input.patientPhone.trim(),
        patient_age: input.patientAge ?? null,
        patient_gender: input.patientGender ?? null,
        reason: input.reason?.trim() || null,
        entry_type: 'BOOKED',
        position: nextPosition,
        priority: false,
        status: 'WAITING',
      })
      .select('*')
      .single();

    if (insertErr) throw new Error(insertErr.message);

    const { data: docRow } = await supabase
      .from('doctors')
      .select('full_name, avg_consultation_minutes')
      .eq('id', input.doctorId)
      .single();

    const { data: queueRow } = await supabase.from('queues').select('version').eq('id', queueId).single();
    await supabase
      .from('queues')
      .update({ version: (queueRow?.version ?? 1) + 1 })
      .eq('id', queueId);

    await insertLog({
      queueId,
      doctorId: input.doctorId,
      token,
      eventType: 'info',
      message: `Token ${token} booked by ${input.patientName.trim()} for ${docRow?.full_name || 'Doctor'}`,
    });

    const { data: docEntries } = await supabase
      .from('queue_entries')
      .select('*')
      .eq('doctor_id', input.doctorId)
      .order('joined_at', { ascending: true });

    const computed = computeDerivedQueueEntries(
      docEntries || [insertedEntry],
      new Map([[input.doctorId, Number(docRow?.avg_consultation_minutes ?? 10)]])
    );
    const entry = computed.find((e) => e.id === insertedEntry.id)!;

    return {
      success: true as const,
      booking: {
        id: entry.id,
        queueId,
        doctorId: input.doctorId,
        slotId: input.slotId,
        token,
        status: 'CONFIRMED',
        entry,
      },
    };
  },

  async addWalkIn(input: {
    queueIdOrDoctorId: string;
    patientName: string;
    patientPhone?: string;
    patientAge?: number;
    patientGender?: 'Male' | 'Female' | 'Other';
    reason?: string;
    priority?: boolean;
  }) {
    const supabase = getSupabaseClient();
    const queue = await this.resolveQueueByIdOrDoctor(input.queueIdOrDoctorId);
    if (!queue) return { success: false as const, error: 'Queue not found' };

    const { data: existingEntries, error: entriesErr } = await supabase
      .from('queue_entries')
      .select('*')
      .eq('doctor_id', queue.doctor_id)
      .order('position', { ascending: true });
    if (entriesErr) throw new Error(entriesErr.message);

    const usedTokens = new Set((existingEntries || []).map((e) => e.token));
    const highestWalkIn = Math.max(
      0,
      ...(existingEntries || [])
        .map((e) => Number(String(e.token).replace(/^W-/, '')))
        .filter((n) => Number.isFinite(n))
    );
    let nextNum = highestWalkIn + 1;
    let token = `W-${String(nextNum).padStart(3, '0')}`;
    while (usedTokens.has(token)) {
      nextNum += 1;
      token = `W-${String(nextNum).padStart(3, '0')}`;
    }

    const activeServing = (existingEntries || []).find(
      (e) => e.status === 'IN_PROGRESS' || e.status === 'CALLED'
    );
    const nextPosition = input.priority
      ? (activeServing ? Number(activeServing.position || 0) : 0)
      : Math.max(0, ...(existingEntries || []).map((e) => Number(e.position || 0))) + 1;

    const cleanName = input.patientName.trim();
    const displayName = cleanName.includes('(Walk-in)') ? cleanName : `${cleanName} (Walk-in)`;

    const { data: insertedEntry, error: insertErr } = await supabase
      .from('queue_entries')
      .insert({
        queue_id: queue.id,
        doctor_id: queue.doctor_id,
        slot_time: 'Walk-in Queue',
        token,
        patient_name: displayName,
        patient_phone: input.patientPhone?.trim() || '',
        patient_age: input.patientAge ?? null,
        patient_gender: input.patientGender ?? null,
        reason: input.reason?.trim() || 'Walk-in Consultation',
        entry_type: 'WALK_IN',
        position: nextPosition,
        priority: Boolean(input.priority),
        status: 'WAITING',
      })
      .select('*')
      .single();

    if (insertErr) throw new Error(insertErr.message);

    await supabase
      .from('queues')
      .update({ version: queue.version + 1 })
      .eq('id', queue.id);

    await insertLog({
      queueId: queue.id,
      doctorId: queue.doctor_id,
      token,
      eventType: 'walkin',
      message: `Walk-in token ${token} issued to ${cleanName}`,
    });

    const { data: docRow } = await supabase
      .from('doctors')
      .select('avg_consultation_minutes')
      .eq('id', queue.doctor_id)
      .single();
    const { data: docEntries } = await supabase
      .from('queue_entries')
      .select('*')
      .eq('doctor_id', queue.doctor_id)
      .order('joined_at', { ascending: true });

    const computed = computeDerivedQueueEntries(
      docEntries || [insertedEntry],
      new Map([[queue.doctor_id, Number(docRow?.avg_consultation_minutes ?? 10)]])
    );

    return {
      success: true as const,
      queueId: queue.id,
      entry: computed.find((e) => e.id === insertedEntry.id)!,
    };
  },

  async callNext(queueIdOrDoctorId: string) {
    const supabase = getSupabaseClient();
    const queue = await this.resolveQueueByIdOrDoctor(queueIdOrDoctorId);
    if (!queue) return { success: false as const, error: 'Queue not found' };
    if (queue.status === 'PAUSED') return { success: false as const, error: 'Queue is currently paused' };

    const [{ data: docRow }, { data: docEntries, error: entriesErr }] = await Promise.all([
      supabase.from('doctors').select('room_number, avg_consultation_minutes').eq('id', queue.doctor_id).single(),
      supabase
        .from('queue_entries')
        .select('*')
        .eq('queue_id', queue.id)
        .order('priority', { ascending: false })
        .order('position', { ascending: true })
        .order('joined_at', { ascending: true }),
    ]);

    if (entriesErr) throw new Error(entriesErr.message);

    const nowIso = new Date().toISOString();
    const current = (docEntries || []).find((e) => e.status === 'CALLED' || e.status === 'IN_PROGRESS');
    if (current) {
      await supabase
        .from('queue_entries')
        .update({ status: 'COMPLETED', completed_at: nowIso })
        .eq('id', current.id);
    }

    const nextEntry = (docEntries || []).find((e) => e.status === 'WAITING');
    if (!nextEntry) {
      await supabase.from('queues').update({ version: queue.version + 1 }).eq('id', queue.id);
      return { success: false as const, queueId: queue.id, error: 'No waiting patients in queue' };
    }

    const { data: updatedNext, error: callErr } = await supabase
      .from('queue_entries')
      .update({ status: 'CALLED', called_at: nowIso })
      .eq('id', nextEntry.id)
      .select('*')
      .single();

    if (callErr) throw new Error(callErr.message);

    await supabase.from('queues').update({ version: queue.version + 1 }).eq('id', queue.id);

    await insertLog({
      queueId: queue.id,
      doctorId: queue.doctor_id,
      token: updatedNext.token,
      eventType: 'call',
      message: `Token ${updatedNext.token} called into ${docRow?.room_number || 'Room 101'}`,
    });

    const computed = computeDerivedQueueEntries(
      [updatedNext],
      new Map([[queue.doctor_id, Number(docRow?.avg_consultation_minutes ?? 10)]])
    );

    return { success: true as const, queueId: queue.id, entry: computed[0] };
  },

  async startConsultation(queueIdOrDoctorId: string, entryId: string) {
    const supabase = getSupabaseClient();
    const queue = await this.resolveQueueByIdOrDoctor(queueIdOrDoctorId);
    if (!queue) return { success: false as const, error: 'Queue not found' };

    const { data: updated, error } = await supabase
      .from('queue_entries')
      .update({ status: 'IN_PROGRESS' })
      .eq('id', entryId)
      .eq('queue_id', queue.id)
      .select('id')
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!updated) return { success: false as const, error: 'Queue entry not found' };

    await supabase.from('queues').update({ version: queue.version + 1 }).eq('id', queue.id);
    return { success: true as const, queueId: queue.id };
  },

  async completeEntry(queueIdOrDoctorId: string, entryId?: string) {
    const supabase = getSupabaseClient();
    const queue = await this.resolveQueueByIdOrDoctor(queueIdOrDoctorId);
    if (!queue) return { success: false as const, error: 'Queue not found' };

    const nowIso = new Date().toISOString();
    let targetQuery = supabase
      .from('queue_entries')
      .update({ status: 'COMPLETED', completed_at: nowIso })
      .eq('queue_id', queue.id);

    if (entryId) {
      targetQuery = targetQuery.eq('id', entryId);
    } else {
      targetQuery = targetQuery.in('status', ['CALLED', 'IN_PROGRESS']);
    }

    const { data: updatedRows, error } = await targetQuery.select('*');
    if (error) throw new Error(error.message);

    if (updatedRows && updatedRows.length > 0) {
      for (const row of updatedRows) {
        await insertLog({
          queueId: queue.id,
          doctorId: queue.doctor_id,
          token: row.token,
          eventType: 'complete',
          message: `Consultation completed for Token ${row.token}`,
        });
      }
    }

    await supabase.from('queues').update({ version: queue.version + 1 }).eq('id', queue.id);
    return { success: true as const, queueId: queue.id, completedCount: updatedRows?.length ?? 0 };
  },

  async skipEntry(entryId: string, queueIdOrDoctorId?: string) {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('queue_entries')
      .update({ status: 'SKIPPED', completed_at: new Date().toISOString() })
      .eq('id', entryId);

    if (queueIdOrDoctorId) {
      const queue = await this.resolveQueueByIdOrDoctor(queueIdOrDoctorId);
      if (queue) query = query.eq('queue_id', queue.id);
    }

    const { data: updated, error } = await query.select('*').maybeSingle();
    if (error) throw new Error(error.message);
    if (!updated) return { success: false as const, error: 'Queue entry not found' };

    const { data: queue } = await supabase.from('queues').select('id, version').eq('id', updated.queue_id).single();
    if (queue) {
      await supabase.from('queues').update({ version: queue.version + 1 }).eq('id', queue.id);
    }

    await insertLog({
      queueId: updated.queue_id,
      doctorId: updated.doctor_id,
      token: updated.token,
      eventType: 'skip',
      message: `Token ${updated.token} skipped by doctor.`,
    });

    return { success: true as const, queueId: updated.queue_id, token: updated.token };
  },

  async togglePause(queueIdOrDoctorId: string, paused?: boolean, reason?: string) {
    const supabase = getSupabaseClient();
    const queue = await this.resolveQueueByIdOrDoctor(queueIdOrDoctorId);
    if (!queue) return { success: false as const, error: 'Queue not found' };

    const shouldPause = typeof paused === 'boolean' ? paused : queue.status === 'ACTIVE';
    const nextStatus: QueueStatus = shouldPause ? 'PAUSED' : 'ACTIVE';

    const { data: updated, error } = await supabase
      .from('queues')
      .update({
        status: nextStatus,
        paused_reason: shouldPause ? reason || 'Doctor momentarily away' : null,
        version: queue.version + 1,
      })
      .eq('id', queue.id)
      .select('*')
      .single();

    if (error) throw new Error(error.message);

    const { data: docRow } = await supabase
      .from('doctors')
      .select('full_name')
      .eq('id', queue.doctor_id)
      .single();

    const msg =
      nextStatus === 'PAUSED'
        ? `Queue temporarily paused by ${docRow?.full_name || 'Doctor'}. Consultations on hold.`
        : `Queue resumed by ${docRow?.full_name || 'Doctor'}. Consultations in progress.`;

    await insertLog({
      queueId: queue.id,
      doctorId: queue.doctor_id,
      eventType: 'pause',
      message: msg,
    });

    return { success: true as const, queueId: queue.id, status: nextStatus, queue: updated };
  },

  async listPatientTokens(patientId: string): Promise<QueueEntryRecord[]> {
    const supabase = getSupabaseClient();
    const [{ data: entries, error }, { data: docs }] = await Promise.all([
      supabase
        .from('queue_entries')
        .select('*')
        .eq('patient_id', patientId)
        .order('joined_at', { ascending: false }),
      supabase.from('doctors').select('id, avg_consultation_minutes'),
    ]);

    if (error) throw new Error(error.message);
    const avgMap = new Map<string, number>();
    for (const d of docs || []) avgMap.set(d.id, Number(d.avg_consultation_minutes ?? 10));

    return computeDerivedQueueEntries(entries || [], avgMap);
  },
};
