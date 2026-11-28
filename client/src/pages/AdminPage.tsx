import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';

interface RegistrationData {
  clinics: Array<{ id: string; name: string; type: string; registrationNumber: string; address: string; createdAt: string }>;
  doctors: Array<{ id: string; name: string; email: string | null; phone: string | null; specialty: string; medicalRegNumber: string; clinic: { id: string; name: string; verificationStatus: string }; createdAt: string }>;
}

export const AdminPage: React.FC = () => {
  const [data, setData] = useState<RegistrationData>({ clinics: [], doctors: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [workingId, setWorkingId] = useState('');

  const refresh = useCallback(async () => {
    setError('');
    try {
      const response = await apiRequest<{ success: boolean; data: RegistrationData }>('/api/v1/admin/registrations');
      setData(response.data);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not load registrations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const review = async (kind: 'clinics' | 'doctors', id: string, action: 'approve' | 'reject', schedule?: { date: string; startTime: string; endTime: string; capacity: number }) => {
    setWorkingId(id);
    setError('');
    try {
      await apiRequest(`/api/v1/admin/${kind}/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ action, ...(schedule ? { schedule } : {}) })
      });
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : `Could not ${action} this registration.`);
    } finally {
      setWorkingId('');
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <header className="mb-8">
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Admin portal</p>
        <h1 className="mt-2 text-3xl font-extrabold text-slate-900">Clinic and doctor verification</h1>
        <p className="mt-2 text-sm text-slate-600">Approvals are saved to the database and control which clinics and doctors appear to patients.</p>
      </header>
      {error && <p role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      {loading ? <p className="text-sm text-slate-500">Loading registrations…</p> : (
        <div className="space-y-8">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-xl font-bold text-slate-900">Clinics awaiting review <span className="text-sm text-slate-500">({data.clinics.length})</span></h2>
            {data.clinics.length === 0 ? <p className="mt-4 text-sm text-slate-500">No clinic registrations need review.</p> : <div className="mt-4 divide-y divide-slate-100">
              {data.clinics.map((clinic) => <article key={clinic.id} className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center">
                <div><h3 className="font-bold text-slate-900">{clinic.name}</h3><p className="text-sm text-slate-600">{clinic.type} · Registration {clinic.registrationNumber}</p><p className="text-sm text-slate-500">{clinic.address}</p></div>
                <ReviewButtons id={clinic.id} workingId={workingId} onReview={(action) => void review('clinics', clinic.id, action)} />
              </article>)}
            </div>}
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-xl font-bold text-slate-900">Doctors awaiting review <span className="text-sm text-slate-500">({data.doctors.length})</span></h2>
            {data.doctors.length === 0 ? <p className="mt-4 text-sm text-slate-500">No doctor registrations need review.</p> : <div className="mt-4 divide-y divide-slate-100">
              {data.doctors.map((doctor) => <article key={doctor.id} className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center">
                <div><h3 className="font-bold text-slate-900">{doctor.name} · {doctor.specialty}</h3><p className="text-sm text-slate-600">Medical registration {doctor.medicalRegNumber} · {doctor.email ?? doctor.phone ?? 'No contact details'}</p><p className="text-sm text-slate-500">Clinic: {doctor.clinic.name} ({doctor.clinic.verificationStatus})</p></div>
                {doctor.clinic.verificationStatus === 'VERIFIED'
                  ? <DoctorReviewButtons id={doctor.id} workingId={workingId} onReview={(action, schedule) => void review('doctors', doctor.id, action, schedule)} />
                  : <span className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">Verify clinic first</span>}
              </article>)}
            </div>}
          </section>
        </div>
      )}
    </main>
  );
};

const ReviewButtons: React.FC<{ id: string; workingId: string; onReview: (action: 'approve' | 'reject') => void }> = ({ id, workingId, onReview }) => (
  <div className="flex gap-2">
    <button disabled={workingId === id} onClick={() => onReview('reject')} className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700 disabled:opacity-50">Reject</button>
    <button disabled={workingId === id} onClick={() => onReview('approve')} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Approve</button>
  </div>
);

const DoctorReviewButtons: React.FC<{
  id: string;
  workingId: string;
  onReview: (action: 'approve' | 'reject', schedule?: { date: string; startTime: string; endTime: string; capacity: number }) => void;
}> = ({ id, workingId, onReview }) => {
  const [tomorrow] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  });
  const [date, setDate] = useState(tomorrow);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [capacity, setCapacity] = useState(20);
  return (
    <div className="flex flex-col gap-2 sm:items-end">
      <div className="flex flex-wrap gap-2">
        <label className="text-xs text-slate-500">First slot date<input type="date" min={tomorrow} value={date} onChange={(event) => setDate(event.target.value)} className="ml-2 rounded-lg border border-slate-200 p-2 text-slate-800" /></label>
        <label className="text-xs text-slate-500">From<input type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} className="ml-2 rounded-lg border border-slate-200 p-2 text-slate-800" /></label>
        <label className="text-xs text-slate-500">To<input type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} className="ml-2 rounded-lg border border-slate-200 p-2 text-slate-800" /></label>
        <label className="text-xs text-slate-500">Capacity<input type="number" min={1} max={200} value={capacity} onChange={(event) => setCapacity(Number(event.target.value))} className="ml-2 w-20 rounded-lg border border-slate-200 p-2 text-slate-800" /></label>
      </div>
      <div className="flex gap-2"><button disabled={workingId === id} onClick={() => onReview('reject')} className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700 disabled:opacity-50">Reject</button><button disabled={workingId === id || !date || !capacity} onClick={() => onReview('approve', { date, startTime, endTime, capacity })} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Approve and publish schedule</button></div>
    </div>
  );
};
