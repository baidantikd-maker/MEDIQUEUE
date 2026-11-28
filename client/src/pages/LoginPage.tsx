import React, { useState } from 'react';
import { ArrowLeft, HeartPulse, LockKeyhole, Mail, Phone, ShieldCheck, Stethoscope } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest } from '../lib/api';

type LoginEntrance = 'PATIENT' | 'STAFF' | 'ADMIN';

interface LoginPageProps {
  entrance: LoginEntrance;
  onBack: () => void;
}

const entranceDetails: Record<LoginEntrance, { title: string; description: string }> = {
  PATIENT: { title: 'Patient sign in', description: 'Sign in with your phone number and password.' },
  STAFF: { title: 'Staff sign in', description: 'Doctors and receptionists sign in with their staff account.' },
  ADMIN: { title: 'Administrator sign in', description: 'Sign in to review and verify clinic and doctor registrations.' }
};

export const LoginPage: React.FC<LoginPageProps> = ({ entrance, onBack }) => {
  const { login, registerPatient } = useAuth();
  const [phone, setPhone] = useState('');
  const [patientMode, setPatientMode] = useState<'sign-in' | 'register'>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [applicationSent, setApplicationSent] = useState(false);
  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [medicalRegistration, setMedicalRegistration] = useState('');
  const [clinicName, setClinicName] = useState('');
  const [clinicAddress, setClinicAddress] = useState('');
  const [clinicRegistration, setClinicRegistration] = useState('');
  const details = entranceDetails[entrance];

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (entrance === 'PATIENT') {
        if (patientMode === 'register') await registerPatient({ name, phone, password });
        else await login({ role: 'PATIENT', phone, password });
      } else if (entrance === 'STAFF' && isApplying) {
        await apiRequest('/api/v1/auth/staff/register', {
          method: 'POST',
          body: JSON.stringify({
            role: 'DOCTOR', name, email, phone, password, specialty,
            medicalRegNumber: medicalRegistration,
            clinic: { name: clinicName, address: clinicAddress, registrationNumber: clinicRegistration, type: 'CLINIC' }
          })
        });
        setApplicationSent(true);
        setIsApplying(false);
      } else {
        await login({
          role: entrance === 'ADMIN' ? 'ADMIN' : 'STAFF',
          email,
          password
        });
      }
    } catch (loginError) {
      setError(loginError instanceof ApiError ? loginError.message : 'Sign in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-md">
        <button onClick={onBack} className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" /> All sign-in options
        </button>
        <section className="rounded-3xl border border-slate-200 bg-white p-7 shadow-lg sm:p-9">
          <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800">
            {entrance === 'PATIENT' ? <HeartPulse /> : entrance === 'ADMIN' ? <ShieldCheck /> : <Stethoscope />}
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">{entrance === 'PATIENT' && patientMode === 'register' ? 'Create your patient account' : details.title}</h1>
          <p className="mt-2 text-sm text-slate-500">{isApplying ? 'Submit your doctor and clinic details for administrator verification.' : entrance === 'PATIENT' ? 'Sign in with the phone number and password for your account.' : details.description}</p>

          {applicationSent && <p role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Registration submitted. Sign in after an administrator verifies both the doctor profile and clinic.</p>}
          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            {entrance === 'PATIENT' ? (
              <>
                {patientMode === 'register' && <label className="block text-sm font-semibold text-slate-700">Full name<input required value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" /></label>}
                <label className="block text-sm font-semibold text-slate-700">
                  Phone number
                  <span className="relative mt-2 block">
                    <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="tel"
                      autoComplete="tel"
                      required
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                    />
                  </span>
                </label>
                <label className="block text-sm font-semibold text-slate-700">Password<input required minLength={patientMode === 'register' ? 8 : undefined} type="password" autoComplete={patientMode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200" /></label>
              </>
            ) : isApplying ? (
              <>
                <label className="block text-sm font-semibold text-slate-700">Full name<input required value={name} onChange={(event) => setName(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" /></label>
                <label className="block text-sm font-semibold text-slate-700">Email address<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" /></label>
                <label className="block text-sm font-semibold text-slate-700">Phone number<input required type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" /></label>
                <label className="block text-sm font-semibold text-slate-700">Specialty<input required value={specialty} onChange={(event) => setSpecialty(event.target.value)} placeholder="e.g. General Physician" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" /></label>
                <label className="block text-sm font-semibold text-slate-700">Medical registration number<input required value={medicalRegistration} onChange={(event) => setMedicalRegistration(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" /></label>
                <label className="block text-sm font-semibold text-slate-700">Clinic name<input required value={clinicName} onChange={(event) => setClinicName(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" /></label>
                <label className="block text-sm font-semibold text-slate-700">Clinic registration number<input required value={clinicRegistration} onChange={(event) => setClinicRegistration(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" /></label>
                <label className="block text-sm font-semibold text-slate-700">Clinic address<textarea required value={clinicAddress} onChange={(event) => setClinicAddress(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" /></label>
                <label className="block text-sm font-semibold text-slate-700">Create password<input required minLength={8} type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" /></label>
              </>
            ) : (
              <>
                <label className="block text-sm font-semibold text-slate-700">
                  Email address
                  <span className="relative mt-2 block">
                    <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="name@clinic.com"
                      className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                    />
                  </span>
                </label>
                <label className="block text-sm font-semibold text-slate-700">
                  Password
                  <span className="relative mt-2 block">
                    <LockKeyhole className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                    />
                  </span>
                </label>
              </>
            )}

            {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-emerald-700 px-4 py-3 font-bold text-white transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
            >
              {submitting ? 'Please wait…' : entrance === 'PATIENT' ? (patientMode === 'register' ? 'Create account' : 'Sign in') : isApplying ? 'Submit for verification' : 'Sign in'}
            </button>
          </form>
          {entrance === 'PATIENT' && <>
            <button type="button" onClick={() => { setPatientMode((mode) => mode === 'sign-in' ? 'register' : 'sign-in'); setError(null); }} className="mt-4 w-full text-sm font-semibold text-emerald-800 hover:underline">{patientMode === 'register' ? 'Already have an account? Sign in' : 'New to MediQueue? Create account'}</button>
            <p className="mt-3 text-center text-xs text-slate-500">Phone number is used as your account ID. It is not verified by SMS.</p>
          </>}
          {entrance === 'STAFF' && <button type="button" onClick={() => { setIsApplying((value) => !value); setApplicationSent(false); setError(null); }} className="mt-4 w-full text-sm font-semibold text-emerald-800 hover:underline">{isApplying ? 'Already registered? Sign in' : 'Apply as a doctor'}</button>}
          {entrance === 'STAFF' && <p className="mt-3 text-center text-xs text-slate-500">Receptionist access is created by a clinic administrator; self-registration is disabled.</p>}
        </section>
      </div>
    </main>
  );
};
