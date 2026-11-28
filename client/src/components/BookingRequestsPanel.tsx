import React, { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { AlertCircle, Check, Clock, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, API_BASE_URL } from '../lib/api';

interface BookingRequest {
  id: string;
  patientName: string;
  patientPhone?: string | null;
  concern?: string | null;
  specialty?: string | null;
  slotStartsAt?: string;
  createdAt: string;
}

export const BookingRequestsPanel: React.FC<{ doctorId?: string }> = ({ doctorId }) => {
  const { token } = useAuth();
  const [requests, setRequests] = useState<BookingRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshRequests = useCallback(async () => {
    if (!doctorId) {
      setRequests([]);
      return;
    }
    try {
      const response = await apiRequest<{ success: boolean; data: BookingRequest[] }>(
        `/api/v1/requests?doctorId=${encodeURIComponent(doctorId)}`
      );
      setRequests(response.data);
      setError(null);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not load booking requests.');
    }
  }, [doctorId]);

  useEffect(() => {
    if (!doctorId || !token) return;
    setLoading(true);
    void refreshRequests().finally(() => setLoading(false));
    const socket = io(API_BASE_URL || undefined, {
      auth: { token },
      transports: ['websocket', 'polling']
    });
    const onRequestUpdate = () => { void refreshRequests(); };
    socket.on('request:new', onRequestUpdate);
    socket.on('request:updated', onRequestUpdate);
    return () => {
      socket.off('request:new', onRequestUpdate);
      socket.off('request:updated', onRequestUpdate);
      socket.disconnect();
    };
  }, [doctorId, token, refreshRequests]);

  const respond = async (id: string, action: 'accept' | 'reject') => {
    try {
      setActiveRequestId(id);
      setError(null);
      await apiRequest(`/api/v1/requests/${id}/${action}`, {
        method: 'POST',
        ...(action === 'reject' ? { body: JSON.stringify({}) } : {})
      });
      await refreshRequests();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : `Could not ${action} this request.`);
    } finally {
      setActiveRequestId(null);
    }
  };

  if (!doctorId) return null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Appointment requests</h2>
          <p className="text-sm text-slate-500">Review patient requests and assign a token by accepting.</p>
        </div>
        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">{requests.length} pending</span>
      </div>

      {error && (
        <div role="alert" className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      {loading && requests.length === 0 ? (
        <p className="text-sm text-slate-500">Loading requests…</p>
      ) : requests.length === 0 ? (
        <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No pending requests.</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {requests.map((request) => (
            <article key={request.id} className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center">
              <div>
                <h3 className="font-bold text-slate-900">{request.patientName}</h3>
                <p className="mt-1 text-sm text-slate-600">{request.concern} → {request.specialty}</p>
                <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                  <Clock className="h-3.5 w-3.5" />
                  {request.slotStartsAt ? new Date(request.slotStartsAt).toLocaleString() : 'Slot time unavailable'}
                  {request.patientPhone ? ` · ${request.patientPhone}` : ''}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={activeRequestId === request.id}
                  onClick={() => void respond(request.id, 'accept')}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                >
                  <Check className="h-4 w-4" /> Accept
                </button>
                <button
                  type="button"
                  disabled={activeRequestId === request.id}
                  onClick={() => void respond(request.id, 'reject')}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-sm font-bold text-red-700 disabled:opacity-50"
                >
                  <X className="h-4 w-4" /> Reject
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
