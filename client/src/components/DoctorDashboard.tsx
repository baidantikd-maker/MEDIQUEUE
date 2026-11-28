import React, { useState } from 'react';
import { useQueueSocket } from '../hooks/useQueueSocket';
import { apiRequest } from '../lib/api';
import { BookingRequestsPanel } from './BookingRequestsPanel';
import { 
  Play, 
  Pause, 
  FastForward, 
  CheckCircle, 
  UserCheck, 
  Clock, 
  Users, 
  AlertCircle,
  Stethoscope
} from 'lucide-react';

export const DoctorDashboard: React.FC<{ queueId?: string }> = ({ queueId = 'queue-doc-1' }) => {
  const { snapshot, isConnected } = useQueueSocket(queueId);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentEntry = snapshot?.currentServing;
  const waitingEntries = snapshot?.entries.filter(e => e.status === 'WAITING') || [];
  const completedEntries = snapshot?.entries.filter(e => e.status === 'COMPLETED') || [];
  const isPaused = snapshot?.status === 'PAUSED';

  const handleCallNext = async () => {
    try {
      setActionLoading(true);
      setError(null);
      const data = await apiRequest<{ success: boolean; error?: string }>(`/api/v1/queues/${queueId}/call-next`, {
        method: 'POST'
      });
      if (!data.success) {
        setError(data.error ?? 'Failed to call next patient');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to call next patient');
    } finally {
      setActionLoading(false);
    }
  };

  const handleStartConsultation = async (entryId: string) => {
    try {
      setActionLoading(true);
      await apiRequest(`/api/v1/queues/${queueId}/entries/${entryId}/start`, {
        method: 'POST'
      });
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Failed to start consultation');
    } finally {
      setActionLoading(false);
    }
  };

  const handleComplete = async (entryId: string) => {
    try {
      setActionLoading(true);
      await apiRequest(`/api/v1/queues/${queueId}/entries/${entryId}/complete`, {
        method: 'POST'
      });
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Failed to complete consultation');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSkip = async (entryId: string) => {
    try {
      setActionLoading(true);
      await apiRequest(`/api/v1/queues/${queueId}/entries/${entryId}/skip`, {
        method: 'POST'
      });
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Failed to skip patient');
    } finally {
      setActionLoading(false);
    }
  };

  const handleTogglePause = async () => {
    try {
      setActionLoading(true);
      await apiRequest(`/api/v1/queues/${queueId}/pause`, {
        method: 'POST',
        body: JSON.stringify({ paused: !isPaused })
      });
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Failed to update queue status');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      <BookingRequestsPanel doctorId={snapshot?.doctor.id} />

      {/* Top Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-blue-100 flex items-center justify-center text-blue-700">
            <Stethoscope className="w-8 h-8" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-bold text-slate-900">{snapshot?.doctor.name ?? 'Clinic queue'}</h2>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${
                isPaused ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
              }`}>
                {isPaused ? 'Queue Paused' : 'Live Active'}
              </span>
            </div>
            <p className="text-slate-500 text-sm">
              {snapshot?.doctor.specialization} • {snapshot?.doctor.roomNumber} • {snapshot?.clinic.name}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <button
            onClick={handleTogglePause}
            disabled={actionLoading}
            className={`px-4 py-2.5 rounded-xl font-bold text-sm transition flex items-center gap-2 border ${
              isPaused
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-transparent'
                : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300'
            }`}
          >
            {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            <span>{isPaused ? 'Resume Queue' : 'Pause Queue'}</span>
          </button>

          <button
            onClick={handleCallNext}
            disabled={actionLoading || isPaused || waitingEntries.length === 0}
            className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold px-6 py-2.5 rounded-xl shadow-lg shadow-blue-500/20 transition flex items-center gap-2"
          >
            <FastForward className="w-5 h-5" />
            <span>Call Next Patient</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm flex items-center gap-2">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Active Serving Consultation Card */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-4">
              Current Patient in Cabin
            </h3>

            {currentEntry ? (
              <div className="bg-gradient-to-br from-slate-900 to-blue-950 text-white rounded-2xl p-6 relative overflow-hidden">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-xs uppercase tracking-widest text-emerald-400 font-bold">
                      {currentEntry.status === 'CALLED' ? 'CALLED - AWAITING ENTRY' : 'IN CONSULTATION'}
                    </span>
                    <h4 className="text-4xl font-extrabold font-mono mt-1">{currentEntry.token}</h4>
                    <p className="text-xl font-bold mt-2 text-white">{currentEntry.patientName}</p>
                    <p className="text-blue-300 text-sm">{currentEntry.patientPhone}</p>
                  </div>

                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-white/20 text-white uppercase">
                    {currentEntry.entryType}
                  </span>
                </div>

                <div className="mt-8 pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    {currentEntry.status === 'CALLED' && (
                      <button
                        onClick={() => handleStartConsultation(currentEntry.id)}
                        disabled={actionLoading}
                        className="bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm px-4 py-2 rounded-xl transition flex items-center gap-1.5"
                      >
                        <UserCheck className="w-4 h-4" /> Start Consultation
                      </button>
                    )}

                    <button
                      onClick={() => handleComplete(currentEntry.id)}
                      disabled={actionLoading}
                      className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm px-5 py-2 rounded-xl transition flex items-center gap-1.5 shadow-md"
                    >
                      <CheckCircle className="w-4 h-4" /> Mark Complete
                    </button>

                    <button
                      onClick={() => handleSkip(currentEntry.id)}
                      disabled={actionLoading}
                      className="bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-400/30 font-bold text-sm px-4 py-2 rounded-xl transition"
                    >
                      Skip / No-Show
                    </button>
                  </div>

                  <div className="text-xs text-blue-300">
                    Called: {currentEntry.calledAt ? new Date(currentEntry.calledAt).toLocaleTimeString() : 'Just now'}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
                <Users className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h4 className="font-bold text-slate-700 text-lg">No patient currently called</h4>
                <p className="text-slate-500 text-sm max-w-sm mx-auto mt-1">
                  Click "Call Next Patient" to summon the first patient waiting in queue.
                </p>
              </div>
            )}
          </div>

          {/* Waiting Queue Table */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                Waiting Queue ({waitingEntries.length})
              </h3>
              <span className="text-xs text-slate-500">
                Avg. consultation: {snapshot?.doctor.avgConsultationMinutes || 10} mins
              </span>
            </div>

            {waitingEntries.length === 0 ? (
              <p className="text-center py-8 text-slate-400 text-sm">All caught up! No waiting patients.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {waitingEntries.map((entry, idx) => {
                  const estWait = (idx + (currentEntry ? 1 : 0)) * (snapshot?.doctor.avgConsultationMinutes || 10);
                  return (
                    <div key={entry.id} className="py-3.5 flex items-center justify-between hover:bg-slate-50 px-2 rounded-xl transition">
                      <div className="flex items-center gap-3">
                        <span className="w-7 h-7 rounded-full bg-slate-100 font-bold text-xs text-slate-600 flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold font-mono text-slate-900">{entry.token}</span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              entry.entryType === 'WALK_IN' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'
                            }`}>
                              {entry.entryType}
                            </span>
                          </div>
                          <p className="text-sm text-slate-700 font-medium">{entry.patientName}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right text-xs">
                          <span className="text-slate-400 block">Est. Wait</span>
                          <span className="font-bold text-slate-700">{estWait} mins</span>
                        </div>
                        <button
                          onClick={() => handleSkip(entry.id)}
                          className="text-xs text-slate-400 hover:text-red-600 px-2 py-1 rounded transition"
                        >
                          Skip
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right 1 Col: Consultation Summary Stats */}
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-4">
              Today's Session Stats
            </h3>

            <div className="space-y-4">
              <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-xl">
                <span className="text-xs text-emerald-700 font-semibold block">Completed Consultations</span>
                <span className="text-3xl font-extrabold text-emerald-900">{completedEntries.length}</span>
              </div>

              <div className="p-4 bg-blue-50 border border-blue-100 rounded-xl">
                <span className="text-xs text-blue-700 font-semibold block">Waiting in Queue</span>
                <span className="text-3xl font-extrabold text-blue-900">{waitingEntries.length}</span>
              </div>

              <div className="p-4 bg-purple-50 border border-purple-100 rounded-xl">
                <span className="text-xs text-purple-700 font-semibold block">Average Duration</span>
                <span className="text-3xl font-extrabold text-purple-900">
                  {snapshot?.doctor.avgConsultationMinutes} <span className="text-sm font-normal">mins</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
