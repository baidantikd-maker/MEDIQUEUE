-- ============================================================================
-- MediQueue Supabase PostgreSQL Schema
-- Run this script in your Supabase Dashboard -> SQL Editor
-- Stores Admins, Patients, Doctor Applications, Approved Doctors,
-- Availability Slots, Queues, Queue Entries (Booked & Walk-In), and Event Logs.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper trigger function for updated_at columns
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. Admins Table
CREATE TABLE IF NOT EXISTS public.admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_admins_updated_at ON public.admins;
CREATE TRIGGER trg_admins_updated_at
  BEFORE UPDATE ON public.admins
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Patients Table
CREATE TABLE IF NOT EXISTS public.patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  age INTEGER,
  gender TEXT CHECK (gender IN ('Male', 'Female', 'Other')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_patients_updated_at ON public.patients;
CREATE TRIGGER trg_patients_updated_at
  BEFORE UPDATE ON public.patients
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Doctor Registration Applications Table
CREATE TABLE IF NOT EXISTS public.doctor_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  registration_number TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  practice_type TEXT NOT NULL CHECK (practice_type IN ('hospital', 'clinic', 'both')),
  hospital_name TEXT NOT NULL DEFAULT '',
  clinic_name TEXT NOT NULL DEFAULT '',
  specialization TEXT NOT NULL DEFAULT 'General Medicine',
  department TEXT NOT NULL DEFAULT 'General OPD',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by_admin_id UUID REFERENCES public.admins(id) ON DELETE SET NULL
);

-- 4. Approved Doctors Table
CREATE TABLE IF NOT EXISTS public.doctors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID UNIQUE REFERENCES public.doctor_applications(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  registration_number TEXT NOT NULL,
  practice_type TEXT NOT NULL CHECK (practice_type IN ('hospital', 'clinic', 'both')),
  hospital_name TEXT NOT NULL DEFAULT '',
  clinic_name TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT 'Consultant Physician',
  specialization TEXT NOT NULL DEFAULT 'General Medicine',
  department TEXT NOT NULL DEFAULT 'General OPD',
  room_number TEXT NOT NULL DEFAULT 'Room 101',
  rating NUMERIC(2,1) NOT NULL DEFAULT 4.9,
  reviews_count INTEGER NOT NULL DEFAULT 0,
  experience_years INTEGER NOT NULL DEFAULT 5,
  avatar TEXT NOT NULL DEFAULT 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?auto=format&fit=crop&w=400&q=80',
  avg_consultation_minutes INTEGER NOT NULL DEFAULT 10,
  available_days TEXT[] NOT NULL DEFAULT ARRAY['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  about TEXT NOT NULL DEFAULT 'Verified specialist practicing on MediQueue.',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_doctors_updated_at ON public.doctors;
CREATE TRIGGER trg_doctors_updated_at
  BEFORE UPDATE ON public.doctors
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Doctor Availability Slots Table
CREATE TABLE IF NOT EXISTS public.availability_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL REFERENCES public.doctors(id) ON DELETE CASCADE,
  time_label TEXT NOT NULL,
  period TEXT NOT NULL CHECK (period IN ('Morning', 'Afternoon', 'Evening')),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  capacity INTEGER NOT NULL DEFAULT 10,
  booked_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'ALMOST_FULL', 'FULL', 'CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Doctor Live Queues Table
CREATE TABLE IF NOT EXISTS public.queues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL UNIQUE REFERENCES public.doctors(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'CLOSED')),
  version INTEGER NOT NULL DEFAULT 1,
  paused_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_queues_updated_at ON public.queues;
CREATE TRIGGER trg_queues_updated_at
  BEFORE UPDATE ON public.queues
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. Queue Entries (Booked Appointments & Walk-ins)
CREATE TABLE IF NOT EXISTS public.queue_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id UUID NOT NULL REFERENCES public.queues(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES public.doctors(id) ON DELETE CASCADE,
  patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
  slot_id UUID REFERENCES public.availability_slots(id) ON DELETE SET NULL,
  slot_time TEXT NOT NULL DEFAULT 'Walk-in Queue',
  token TEXT NOT NULL,
  patient_name TEXT NOT NULL,
  patient_phone TEXT NOT NULL DEFAULT '',
  patient_age INTEGER,
  patient_gender TEXT CHECK (patient_gender IN ('Male', 'Female', 'Other')),
  reason TEXT,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('BOOKED', 'WALK_IN')),
  position INTEGER NOT NULL DEFAULT 1,
  priority BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING', 'CALLED', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED', 'CANCELLED')),
  notes TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  called_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

-- 8. Queue Event Logs Table
CREATE TABLE IF NOT EXISTS public.queue_event_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id UUID REFERENCES public.queues(id) ON DELETE CASCADE,
  doctor_id UUID REFERENCES public.doctors(id) ON DELETE CASCADE,
  token TEXT,
  event_type TEXT NOT NULL CHECK (event_type IN ('info', 'call', 'complete', 'skip', 'walkin', 'pause')),
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast lookups
CREATE INDEX IF NOT EXISTS idx_admins_email ON public.admins (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_patients_email ON public.patients (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_doctor_apps_status ON public.doctor_applications (status);
CREATE INDEX IF NOT EXISTS idx_doctors_email ON public.doctors (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_slots_doctor ON public.availability_slots (doctor_id);
CREATE INDEX IF NOT EXISTS idx_queue_entries_doctor ON public.queue_entries (doctor_id, joined_at);
CREATE INDEX IF NOT EXISTS idx_queue_entries_patient ON public.queue_entries (patient_id);
CREATE INDEX IF NOT EXISTS idx_queue_logs_created ON public.queue_event_logs (created_at DESC);

-- Enable Row Level Security (backend uses SUPABASE_SERVICE_ROLE_KEY to bypass RLS safely)
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.availability_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queue_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queue_event_logs ENABLE ROW LEVEL SECURITY;
