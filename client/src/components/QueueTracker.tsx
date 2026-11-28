import React from 'react';
import { useQueueSocket } from '../hooks/useQueueSocket';
import { Clock, Users, ArrowLeft, AlertTriangle, Bell, CheckCircle, RefreshCw, MapPin } from 'lucide-react';

interface QueueTrackerProps {
  queueId: string;
  token: string;
  onBack: () => void;
}

export const QueueTracker: React.FC<QueueTrackerProps> = ({ queueId, token, onBack }) => {
  const { snapshot, isConnected, turnAlert, dismissTurnAlert } = useQueueSocket(queueId, token);

  const patientEntry = snapshot?.patientEntry;
  const isCalledOrServing = patientEntry?.status === 'CALLED' || patientEntry?.status === 'IN_PROGRESS';
  const isCompleted = patientEntry?.status === 'COMPLETED';
  const isSkipped = patientEntry?.status === 'SKIPPED';
  const isPaused = snapshot?.status === 'PAUSED';

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Top Navigation */}
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900 bg-white px-4 py-2 rounded-xl border border-slate-200 shadow-sm transition"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Booking
        </button>
        <div className="flex items-center gap-2">
          <span
            className={`w-2.5 h-2.5 rounded-full ${isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`}
          />
          <span className="text-xs font-semibold text-slate-500">
            {isConnected ? 'Real-time Live Sync (<100ms)' : 'Reconnecting...'}
          </span>
        </div>
      </div>

      {/* Turn Alert Banner */}
      {turnAlert && (
        <div className="bg-gradient-to-r from-amber-500 to-orange-500 text-white p-5 rounded-2xl shadow-xl flex items-start justify-between gap-4 animate-bounce">
          <div className="flex items-start gap-3">
            <Bell className="w-6 h-6 flex-shrink-0 mt-0.5 text-yellow-200" />
            <div>
              <h4 className="font-extrabold text-lg">Turn Approaching Alert!</h4>
              <p className="text-white/90 text-sm mt-0.5">{turnAlert.message}</p>
            </div>
          </div>
          <button
            onClick={dismissTurnAlert}
            className="text-white/80 hover:text-white text-xs bg-black/20 hover:bg-black/30 px-3 py-1.5 rounded-lg"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Paused Banner */}
      {isPaused && (
        <div className="bg-amber-50 border border-amber-300 p-4 rounded-xl flex items-center gap-3 text-amber-900">
          <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0" />
          <div>
            <span className="font-bold">Queue Paused by Doctor: </span>
            <span className="text-sm">The doctor is briefly attending to an urgent matter. Waiting times will pause accordingly.</span>
          </div>
        </div>
      )}

      {/* Main Digital Token Card */}
      <div className="bg-gradient-to-br from-blue-950 via-slate-900 to-blue-900 text-white rounded-3xl p-8 shadow-2xl relative overflow-hidden">
        {/* Background decorative glow */}
        <div className="absolute -right-16 -top-16 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-white/10 pb-6">
          <div>
            <span className="text-xs uppercase tracking-widest text-blue-400 font-bold">
              Digital Consultation Token
            </span>
            <h1 className="text-5xl font-extrabold tracking-tight mt-1 text-white font-mono">{token}</h1>
          </div>

          <div className="text-right">
            <span
              className={`inline-block px-3.5 py-1.5 rounded-full text-xs font-extrabold tracking-wide uppercase ${
                isCalledOrServing
                  ? 'bg-emerald-500 text-white animate-pulse'
                  : isCompleted
                  ? 'bg-slate-700 text-slate-300'
                  : isSkipped
                  ? 'bg-red-500 text-white'
                  : 'bg-blue-600 text-white'
              }`}
            >
              {patientEntry?.status || 'WAITING'}
            </span>
            <p className="text-xs text-blue-300 mt-2">
              Queue Version #{snapshot?.version || 1}
            </p>
          </div>
        </div>

        {/* Doctor & Clinic Details */}
        <div className="py-5 grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-white/10 text-sm">
          <div>
            <span className="text-blue-300 text-xs">Consulting Doctor</span>
            <p className="font-bold text-white text-base">{snapshot?.doctor.name}</p>
            <p className="text-blue-200 text-xs">{snapshot?.doctor.specialization}</p>
          </div>
          <div>
            <span className="text-blue-300 text-xs">Location & Room</span>
            <p className="font-bold text-white text-base">{snapshot?.doctor.roomNumber}</p>
            <div className="flex items-center gap-1 text-blue-200 text-xs mt-0.5">
              <MapPin className="w-3.5 h-3.5" />
              <span>{snapshot?.clinic.name}</span>
            </div>
          </div>
        </div>

        {/* 3 Key Metrics: Position, Patients Ahead, ETA */}
        <div className="pt-6 grid grid-cols-3 gap-3 text-center">
          <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
            <div className="flex justify-center text-blue-400 mb-1">
              <Users className="w-5 h-5" />
            </div>
            <span className="text-xs text-blue-300 uppercase font-semibold">Patients Ahead</span>
            <div className="text-3xl font-extrabold text-white mt-1">
              {patientEntry?.patientsAhead ?? '-'}
            </div>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
            <div className="flex justify-center text-blue-400 mb-1">
              <Clock className="w-5 h-5" />
            </div>
            <span className="text-xs text-blue-300 uppercase font-semibold">Estimated Wait</span>
            <div className="text-3xl font-extrabold text-amber-400 mt-1">
              {isCalledOrServing ? '0' : patientEntry?.etaMinutes ?? '-'}
              <span className="text-xs font-normal text-amber-200 ml-1">mins</span>
            </div>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
            <div className="flex justify-center text-blue-400 mb-1">
              <RefreshCw className="w-5 h-5" />
            </div>
            <span className="text-xs text-blue-300 uppercase font-semibold">Est. Call Time</span>
            <div className="text-2xl font-extrabold text-emerald-400 mt-1">
              {isCalledOrServing ? 'NOW' : patientEntry?.estimatedTime ?? '-'}
            </div>
          </div>
        </div>
      </div>

      {/* Currently Calling Status Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-4">
          Live Clinic Waiting Room Overview
        </h3>

        <div className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-200/80 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 font-bold">
              ✓
            </div>
            <div>
              <span className="text-xs text-slate-500 uppercase font-semibold">Currently In Consultation</span>
              <p className="font-extrabold text-slate-900 text-lg">
                {snapshot?.currentServing ? (
                  <>Token: <span className="text-blue-600 font-mono">{snapshot.currentServing.token}</span> ({snapshot.currentServing.patientName})</>
                ) : (
                  <span className="text-slate-400 italic">Doctor ready for next patient</span>
                )}
              </p>
            </div>
          </div>

          <div className="text-right">
            <span className="text-xs text-slate-500 block">Total Waiting</span>
            <span className="font-bold text-slate-800 text-lg">{snapshot?.waitingCount || 0} patients</span>
          </div>
        </div>

        {/* Dynamic Formula Explanation Box */}
        <div className="p-4 bg-blue-50/70 border border-blue-100 rounded-xl text-xs text-blue-900 space-y-1">
          <span className="font-bold text-blue-800">Dynamic Wait Time Formula (from PRD/TRD):</span>
          <p className="font-mono text-slate-700">
            ETA = {patientEntry?.patientsAhead || 0} patients ahead × {snapshot?.doctor.avgConsultationMinutes || 10} mins avg duration = {patientEntry?.etaMinutes || 0} mins
          </p>
          <p className="text-slate-500 text-[11px]">
            *Updates in real time under 100ms when previous patients complete or are skipped.
          </p>
        </div>
      </div>
    </div>
  );
};
