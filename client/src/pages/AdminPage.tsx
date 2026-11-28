import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueue } from '../context/QueueContext';
import {
  createLocalAdmin,
  endLocalAdminSession,
  fetchAdminOverview,
  fetchDoctorApplications,
  getLocalAdminSession,
  signInLocalAdmin,
  updateDoctorApplicationStatus,
  type AdminOverviewData,
  type DoctorApplication,
} from '../data/doctorApplications';
import { IndiaLocationFields } from '../components/IndiaLocationFields';
import { Check, Clock3, LogOut, ShieldCheck, Stethoscope, UserRound, Users, X } from 'lucide-react';

export const AdminPage: React.FC = () => {
  const { navigateTo, showToast, setRole, setAuthStage, signOut, refreshData } = useQueue();
  const [isSignedIn, setIsSignedIn] = useState(Boolean(getLocalAdminSession()));
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [locationState, setLocationState] = useState('');
  const [locationCity, setLocationCity] = useState('');
  const [applications, setApplications] = useState<DoctorApplication[]>([]);
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [filter, setFilter] = useState<'PENDING' | 'REVIEWED'>('PENDING');
  const [loading, setLoading] = useState(false);

  const loadAdminData = useCallback(async () => {
    if (!getLocalAdminSession()) return;
    try {
      const [apps, ov] = await Promise.all([
        fetchDoctorApplications(),
        fetchAdminOverview(),
      ]);
      setApplications(apps);
      setOverview(ov);
    } catch (err) {
      showToast('Admin sync', err instanceof Error ? err.message : 'Could not load Supabase admin data.', 'warning');
    }
  }, [showToast]);

  useEffect(() => {
    if (isSignedIn) {
      loadAdminData();
    }
  }, [isSignedIn, loadAdminData]);

  const visibleApplications = useMemo(
    () => applications.filter((application) => filter === 'PENDING'
      ? application.status === 'PENDING'
      : application.status !== 'PENDING'),
    [applications, filter]
  );

  const handleAuth = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!locationState || !locationCity) {
      showToast('Choose your location', 'Select a state and city from the suggestions before continuing.', 'warning');
      return;
    }
    setLoading(true);
    try {
      const result = mode === 'sign-up'
        ? await createLocalAdmin(fullName.trim(), email.trim(), password, locationState, locationCity)
        : await signInLocalAdmin(email.trim(), password, locationState, locationCity);
      if (!result.ok) {
        showToast('Admin access', result.message, 'warning');
        return;
      }
      setIsSignedIn(true);
      setAuthStage('signed-in');
      setRole('ADMIN');
      await loadAdminData();
      showToast('Admin access', result.message, 'success');
    } finally {
      setLoading(false);
    }
  };

  const reviewApplication = async (application: DoctorApplication, status: 'APPROVED' | 'REJECTED') => {
    try {
      const updated = await updateDoctorApplicationStatus(application.id, status);
      setApplications(updated);
      await Promise.all([loadAdminData(), refreshData()]);
      showToast(
        `Application ${status.toLowerCase()}`,
        `${application.fullName}'s application was ${status.toLowerCase()}.`,
        status === 'APPROVED' ? 'success' : 'info'
      );
    } catch (err) {
      showToast('Review failed', err instanceof Error ? err.message : 'Could not update application.', 'warning');
    }
  };

  if (!isSignedIn) {
    return (
      <main className="min-h-[calc(100vh-8rem)] bg-slate-50 px-4 py-12 sm:px-6">
        <section className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-xl sm:p-9">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700"><ShieldCheck className="h-6 w-6" /></div>
          <p className="mt-5 text-xs font-bold uppercase tracking-widest text-emerald-700">Admin portal</p>
          <h1 className="mt-2 text-2xl font-extrabold text-slate-900">{mode === 'sign-in' ? 'Admin sign in' : 'Create admin account'}</h1>
          <p className="mt-2 text-sm text-slate-500">Review doctor registration details and manage approval requests.</p>
          <form onSubmit={handleAuth} className="mt-7 space-y-4">
            {mode === 'sign-up' && <label className="block text-sm font-semibold text-slate-700">Full name<input required value={fullName} onChange={(event) => setFullName(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-3 font-normal" autoComplete="name" /></label>}
            <IndiaLocationFields state={locationState} city={locationCity} onChange={(nextState, nextCity) => { setLocationState(nextState); setLocationCity(nextCity); }} />
            <label className="block text-sm font-semibold text-slate-700">Email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-3 font-normal" autoComplete="email" /></label>
            <label className="block text-sm font-semibold text-slate-700">Password<input required minLength={8} type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-3 font-normal" autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'} /></label>
            <button disabled={loading} className="w-full rounded-xl bg-emerald-700 px-4 py-3 font-bold text-white hover:bg-emerald-800 disabled:opacity-60">
              {loading ? 'Authenticating...' : mode === 'sign-in' ? 'Sign in' : 'Create admin account'}
            </button>
          </form>
          <button onClick={() => setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in')} className="mt-4 w-full text-sm font-semibold text-emerald-800 hover:underline">{mode === 'sign-in' ? 'Need an admin account? Sign up' : 'Already an admin? Sign in'}</button>
          <button onClick={() => navigateTo('home')} className="mt-3 w-full text-sm text-slate-500 hover:text-slate-800">Back to MediQueue</button>
          <p className="mt-6 rounded-xl bg-emerald-50 p-3 text-xs leading-relaxed text-emerald-900">Admin accounts, patient profiles, and doctor applications are persisted securely in Supabase.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div><p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Admin portal</p><h1 className="mt-1 text-3xl font-extrabold text-slate-900">Doctor applications</h1><p className="mt-2 text-sm text-slate-500">Review registration details before granting doctor access.</p></div>
          <button onClick={() => { endLocalAdminSession(); setIsSignedIn(false); signOut(); }} className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"><LogOut className="h-4 w-4" /> Sign out</button>
        </header>

        {overview && (
          <section className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold uppercase text-slate-400">
                <span>Admins</span>
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-black text-slate-900">{overview.counts.admins}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold uppercase text-slate-400">
                <span>Patients</span>
                <Users className="h-4 w-4 text-blue-600" />
              </div>
              <p className="mt-2 text-2xl font-black text-slate-900">{overview.counts.patients}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold uppercase text-slate-400">
                <span>Doctors</span>
                <Stethoscope className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-black text-slate-900">{overview.counts.doctors}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold uppercase text-slate-400">
                <span>Pending</span>
                <Clock3 className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 text-2xl font-black text-slate-900">{overview.counts.pendingApplications}</p>
            </div>
          </section>
        )}

        <div className="mt-8 flex gap-2 border-b border-slate-200">
          {(['PENDING', 'REVIEWED'] as const).map((item) => <button key={item} onClick={() => setFilter(item)} className={`border-b-2 px-4 py-3 text-sm font-bold ${filter === item ? 'border-emerald-600 text-emerald-800' : 'border-transparent text-slate-500'}`}>{item === 'PENDING' ? `Pending (${applications.filter((application) => application.status === 'PENDING').length})` : 'Reviewed'}</button>)}
        </div>
        <section className="mt-6 space-y-4">
          {visibleApplications.length === 0 && <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center"><Clock3 className="mx-auto h-8 w-8 text-slate-400" /><h2 className="mt-3 font-bold text-slate-800">{filter === 'PENDING' ? 'No doctor applications to review' : 'No reviewed applications yet'}</h2><p className="mt-1 text-sm text-slate-500">New doctor sign-ups will appear here.</p></div>}
          {visibleApplications.map((application) => <article key={application.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
              <div className="flex items-start gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><UserRound className="h-5 w-5" /></span><div><div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-bold text-slate-900">{application.fullName}</h2><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide ${application.status === 'APPROVED' ? 'bg-emerald-100 text-emerald-800' : application.status === 'REJECTED' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>{application.status}</span></div><p className="mt-1 text-sm text-slate-500">Submitted {new Date(application.submittedAt).toLocaleString()}</p></div></div>
              {application.status === 'PENDING' && <div className="flex gap-2"><button onClick={() => reviewApplication(application, 'REJECTED')} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50"><X className="h-4 w-4" /> Reject</button><button onClick={() => reviewApplication(application, 'APPROVED')} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800"><Check className="h-4 w-4" /> Approve</button></div>}
            </div>
            <dl className="mt-5 grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-3"><div><dt className="text-xs font-semibold uppercase text-slate-400">Medical registration</dt><dd className="mt-1 font-semibold text-slate-800">{application.registrationNumber}</dd></div><div><dt className="text-xs font-semibold uppercase text-slate-400">Specialization</dt><dd className="mt-1 font-semibold text-slate-800">{application.specialization || 'General Medicine'}</dd></div><div><dt className="text-xs font-semibold uppercase text-slate-400">Email and phone</dt><dd className="mt-1 font-semibold text-slate-800">{application.email}<br />{application.phone}</dd></div><div><dt className="text-xs font-semibold uppercase text-slate-400">Location</dt><dd className="mt-1 font-semibold text-slate-800">{application.city}, {application.state}</dd></div><div><dt className="text-xs font-semibold uppercase text-slate-400">Practice</dt><dd className="mt-1 font-semibold capitalize text-slate-800">{application.practiceType}</dd></div>{application.hospitalName && <div><dt className="text-xs font-semibold uppercase text-slate-400">Hospital</dt><dd className="mt-1 font-semibold text-slate-800">{application.hospitalName}</dd></div>}{application.clinicName && <div><dt className="text-xs font-semibold uppercase text-slate-400">Clinic</dt><dd className="mt-1 font-semibold text-slate-800">{application.clinicName}</dd></div>}</dl>
            <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-900">Review the registration information and verify the doctor's credentials with the relevant medical authority before approving.</p>
          </article>)}
        </section>
      </div>
    </main>
  );
};
