import React, { useState } from 'react';
import { useQueueSocket } from '../hooks/useQueueSocket';
import { UserPlus, Ticket, Users, Clock, CheckCircle2, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { BookingRequestsPanel } from './BookingRequestsPanel';

export const ReceptionistView: React.FC<{ queueId?: string }> = ({ queueId = 'queue-doc-1' }) => {
  const { snapshot } = useQueueSocket(queueId);

  const [patientName, setPatientName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastIssuedToken, setLastIssuedToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAddWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientName) return;

    try {
      setLoading(true);
      setError(null);
      const data = await apiRequest<{ success: boolean; entry: { token: string }; error?: string }>(`/api/v1/queues/${queueId}/walk-ins`, {
        method: 'POST',
        body: JSON.stringify({ patientName, patientPhone })
      });

      if (data.success) {
        setLastIssuedToken(data.entry.token);
        setPatientName('');
        setPatientPhone('');
      } else {
        setError(data.error ?? 'Failed to issue walk-in token');
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Failed to issue walk-in token');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      <BookingRequestsPanel doctorId={snapshot?.doctor.id} />

      {/* Front Desk Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase font-bold tracking-wider bg-purple-100 text-purple-800 px-3 py-1 rounded-full">
            Front Desk Coordination
          </span>
          <h2 className="text-2xl font-bold text-slate-900 mt-2">Clinic Queue & Walk-in Desk</h2>
          <p className="text-slate-500 text-sm mt-0.5">
            Issue walk-in tokens and monitor doctor queue progression in real time.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Walk-in Token Generator Form */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-6">
          <div>
            <h3 className="font-bold text-lg text-slate-900 flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-blue-600" />
              <span>Issue Walk-in Token</span>
            </h3>
            <p className="text-slate-500 text-xs mt-1">
              For walk-in patients arriving without an online booking slot.
            </p>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {lastIssuedToken && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-center">
              <span className="text-xs uppercase font-bold text-emerald-800">Token Generated Successfully</span>
              <div className="text-4xl font-extrabold font-mono text-emerald-900 mt-1">{lastIssuedToken}</div>
              <p className="text-xs text-emerald-700 mt-1">Patient placed at end of queue.</p>
            </div>
          )}

          <form onSubmit={handleAddWalkIn} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Patient Full Name</label>
              <input
                type="text"
                required
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="e.g. Ananya Sen"
                className="w-full px-4 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number (Optional)</label>
              <input
                type="text"
                value={patientPhone}
                onChange={(e) => setPatientPhone(e.target.value)}
                placeholder="+91 9800000000"
                className="w-full px-4 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 rounded-xl transition shadow-md flex items-center justify-center gap-2"
            >
              <Ticket className="w-4 h-4" />
              <span>{loading ? 'Issuing...' : 'Generate Walk-in Token'}</span>
            </button>
          </form>
        </div>

        {/* Live Active Queue List */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-bold text-lg text-slate-900">Dr. Debolina Sen's Active Queue</h3>
              <p className="text-slate-500 text-xs">Live synchronized list across all consultation tokens</p>
            </div>
            <span className="text-xs font-bold bg-slate-100 text-slate-700 px-3 py-1 rounded-full">
              {snapshot?.entries.length || 0} Total Entries
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase font-semibold">
                <tr>
                  <th className="py-3 px-4">Token</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Joined At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot?.entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900">{entry.token}</td>
                    <td className="py-3.5 px-4 font-medium text-slate-800">{entry.patientName}</td>
                    <td className="py-3.5 px-4">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        entry.entryType === 'WALK_IN' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'
                      }`}>
                        {entry.entryType}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full uppercase ${
                        entry.status === 'CALLED' || entry.status === 'IN_PROGRESS'
                          ? 'bg-emerald-100 text-emerald-800 font-extrabold animate-pulse'
                          : entry.status === 'COMPLETED'
                          ? 'bg-slate-100 text-slate-600'
                          : entry.status === 'SKIPPED'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-blue-50 text-blue-700'
                      }`}>
                        {entry.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-400">
                      {new Date(entry.joinedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
