import React from 'react';
import { useQueueSocket } from '../hooks/useQueueSocket';

export const WaitingRoomTVPage: React.FC<{ queueId: string }> = ({ queueId }) => {
  const { snapshot, isConnected } = useQueueSocket(queueId);
  const nextPatients = snapshot?.entries.filter((entry) => entry.status === 'WAITING').slice(0, 5) ?? [];

  return (
    <main className="min-h-[70vh] rounded-3xl bg-slate-950 p-8 text-white sm:p-12">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <div><p className="text-sm font-bold uppercase tracking-[0.2em] text-emerald-300">MediQueue · Staff display</p><h1 className="mt-2 text-3xl font-black">{snapshot?.doctor.name ?? 'Waiting room'}</h1><p className="mt-1 text-slate-400">{snapshot?.clinic.name} · {snapshot?.doctor.roomNumber}</p></div>
        <span className={`rounded-full px-4 py-2 text-sm font-bold ${isConnected ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-200'}`}>{isConnected ? 'Live' : 'Reconnecting'}</span>
      </header>
      <section className="grid gap-6 py-8 md:grid-cols-2">
        <div className="rounded-3xl border border-emerald-500/30 bg-emerald-950/40 p-8 text-center">
          <p className="text-sm font-bold uppercase tracking-widest text-emerald-300">Now serving</p>
          <p className="mt-4 font-mono text-7xl font-black">{snapshot?.currentServing?.token ?? '—'}</p>
          <p className="mt-4 text-slate-300">Please proceed when your token is called.</p>
        </div>
        <div className="rounded-3xl border border-slate-800 bg-slate-900 p-8">
          <div className="flex items-end justify-between"><h2 className="text-xl font-bold">Up next</h2><span className="text-sm text-slate-400">{snapshot?.waitingCount ?? 0} waiting</span></div>
          <ol className="mt-5 space-y-3">{nextPatients.length ? nextPatients.map((entry, index) => <li key={entry.id} className="flex items-center justify-between rounded-xl bg-slate-800 px-4 py-3"><span className="text-sm text-slate-400">{index + 1}</span><span className="font-mono text-2xl font-extrabold text-amber-300">{entry.token}</span><span className="text-xs text-slate-400">Please stay nearby</span></li>) : <li className="rounded-xl bg-slate-800 px-4 py-5 text-center text-slate-400">No patients waiting</li>}</ol>
        </div>
      </section>
      <p className="text-center text-xs text-slate-500">This display is available to signed-in, verified clinic staff. Patient names and contact details are hidden.</p>
    </main>
  );
};
