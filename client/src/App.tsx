import React, { useState } from 'react';
import { LogOut, ShieldCheck, Stethoscope } from 'lucide-react';
import { PatientView } from './components/PatientView';
import { QueueTracker } from './components/QueueTracker';
import { DoctorDashboard } from './components/DoctorDashboard';
import { ReceptionistView } from './components/ReceptionistView';
import { AuthProvider, useAuth } from './context/AuthContext';
import type { AuthUser } from './context/AuthContext';
import type { AuthRole } from './context/AuthContext';
import { LoginPage } from './pages/LoginPage';
import { AdminPage } from './pages/AdminPage';
import { WaitingRoomTVPage } from './pages/WaitingRoomTVPage';

type LoginEntrance = 'PATIENT' | 'STAFF' | 'ADMIN';

const LandingPage: React.FC<{ onSelect: (entrance: LoginEntrance) => void }> = ({ onSelect }) => (
  <main className="min-h-screen bg-slate-950 px-4 py-16 text-white">
    <div className="mx-auto max-w-5xl">
      <div className="mx-auto max-w-2xl text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500 text-white">
          <Stethoscope className="h-8 w-8" />
        </div>
        <p className="mt-6 text-sm font-bold uppercase tracking-[0.25em] text-emerald-300">MediQueue</p>
        <h1 className="mt-3 text-4xl font-black tracking-tight sm:text-5xl">Know your place. Know your time.</h1>
        <p className="mt-5 text-lg leading-relaxed text-slate-300">
          Book a consultation and follow your live queue, or sign in to manage clinic appointments.
        </p>
      </div>

      <div className="mx-auto mt-12 grid max-w-4xl gap-4 md:grid-cols-3">
        {([
          { role: 'PATIENT' as const, label: 'Patient', description: 'Book an appointment and track your token.' },
          { role: 'STAFF' as const, label: 'Doctor or receptionist', description: 'Manage requests and the live clinic queue.' },
          { role: 'ADMIN' as const, label: 'Administrator', description: 'Review clinic and doctor verification.' }
        ]).map((option) => (
          <button
            key={option.role}
            onClick={() => onSelect(option.role)}
            className="rounded-2xl border border-white/10 bg-white/5 p-6 text-left transition hover:border-emerald-400/60 hover:bg-white/10"
          >
            <h2 className="text-lg font-bold">{option.label}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">{option.description}</p>
            <span className="mt-6 inline-block text-sm font-bold text-emerald-300">Continue →</span>
          </button>
        ))}
      </div>
    </div>
  </main>
);

const AuthenticatedHeader: React.FC<{ role: AuthRole; onLogout: () => void }> = ({ role, onLogout }) => (
  <header className="border-b border-slate-200 bg-white">
    <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
          <Stethoscope className="h-5 w-5" />
        </div>
        <div>
          <p className="font-extrabold text-slate-900">MediQueue</p>
          <p className="text-xs font-semibold text-slate-500">{role.replace('_', ' ')}</p>
        </div>
      </div>
      <button onClick={onLogout} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
        <LogOut className="h-4 w-4" /> Sign out
      </button>
    </div>
  </header>
);

const PatientPortal: React.FC = () => {
  const { user } = useAuth();
  const [trackedToken, setTrackedToken] = useState<{ queueId: string; token: string } | null>(null);

  if (trackedToken) {
    return (
      <QueueTracker
        queueId={trackedToken.queueId}
        token={trackedToken.token}
        onBack={() => setTrackedToken(null)}
      />
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <PatientView
        patientName={user?.name}
        patientPhone={user?.phone ?? undefined}
        patientId={user?.id}
        onBookingSuccess={(queueId, token) => setTrackedToken({ queueId, token })}
        onTrackExisting={(queueId, token) => setTrackedToken({ queueId, token })}
      />
    </div>
  );
};

const SharedStaffDashboard: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [displayMode, setDisplayMode] = useState(false);
  return (
    <div className="min-h-[calc(100vh-73px)] bg-slate-50">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 p-4 text-emerald-950">
          <div className="flex items-center gap-3"><ShieldCheck className="h-5 w-5 shrink-0" /><p className="text-sm"><strong>Verified staff workspace.</strong> Queue actions are authorized against your clinic account.</p></div>
          {user.queueId && <button onClick={() => setDisplayMode((current) => !current)} className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm font-bold text-emerald-900">{displayMode ? 'Back to queue controls' : 'Open waiting room display'}</button>}
        </div>
        {user.queueId
          ? displayMode
            ? <WaitingRoomTVPage queueId={user.queueId} />
            : user.role === 'DOCTOR'
              ? <DoctorDashboard queueId={user.queueId} />
              : <ReceptionistView queueId={user.queueId} />
          : <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">No queue is configured for this staff account yet.</p>}
      </div>
    </div>
  );
};

const PendingVerification: React.FC = () => {
  const { user, logout } = useAuth();
  const isRejected = user?.verificationStatus === 'REJECTED';
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <section className="max-w-lg rounded-3xl border border-amber-200 bg-white p-8 text-center shadow-lg">
        <ShieldCheck className="mx-auto h-12 w-12 text-amber-600" />
        <h1 className="mt-5 text-2xl font-extrabold text-slate-900">
          {isRejected ? 'Verification was not approved' : 'Waiting for verification'}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          {user?.name},{' '}
          {isRejected
            ? 'your staff account or facility was not approved. Please contact the clinic administrator.'
            : 'your staff account is pending admin verification. Queue tools will be available once your account and facility are approved.'}
        </p>
        <button onClick={logout} className="mt-6 rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white hover:bg-slate-800">
          Sign out
        </button>
      </section>
    </div>
  );
};

const AppContent: React.FC = () => {
  const { user, isLoading, sessionError, logout } = useAuth();
  const [entrance, setEntrance] = useState<LoginEntrance | null>(null);

  if (isLoading) {
    return <div className="flex min-h-screen items-center justify-center text-sm font-semibold text-slate-600">Restoring your MediQueue session…</div>;
  }

  if (sessionError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <section className="max-w-md rounded-2xl border border-amber-200 bg-white p-7 text-center shadow-sm">
          <h1 className="text-xl font-extrabold text-slate-900">Session check unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">{sessionError}</p>
          <button onClick={() => window.location.reload()} className="mt-5 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white">
            Retry
          </button>
          <button onClick={logout} className="ml-3 text-sm font-semibold text-slate-600 hover:text-slate-900">
            Sign out
          </button>
        </section>
      </main>
    );
  }

  if (!user) {
    return entrance
      ? <LoginPage entrance={entrance} onBack={() => setEntrance(null)} />
      : <LandingPage onSelect={setEntrance} />;
  }

  if ((user.role === 'DOCTOR' || user.role === 'RECEPTIONIST') && user.verificationStatus !== 'VERIFIED') {
    return <PendingVerification />;
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <AuthenticatedHeader role={user.role} onLogout={logout} />
      {user.role === 'PATIENT' && <PatientPortal />}
      {(user.role === 'DOCTOR' || user.role === 'RECEPTIONIST') && <SharedStaffDashboard user={user} />}
      {user.role === 'ADMIN' && <AdminPage />}
    </div>
  );
};

export function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;
