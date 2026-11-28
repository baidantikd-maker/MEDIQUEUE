import React, { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { AlertCircle, Calendar, CheckCircle2, Clock, MapPin, Ticket } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, API_BASE_URL } from '../lib/api';
import type { AvailabilitySlot, DoctorProfile } from '../types';

const concerns = ['Fever/Cold', 'Skin', 'Tooth pain', "Child's health", 'Other'] as const;
type Concern = (typeof concerns)[number];
type BookingMode = 'HOSPITAL' | 'DOCTOR';

interface ClinicOption {
  id: string;
  name: string;
  type: string;
  address: string;
}

interface BookingResult {
  id: string;
  queueId: string;
  token: string | null;
  status: 'REQUESTED' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  rejectionReason?: string;
  doctorName: string;
  clinicName: string;
  concern: string;
  specialty: string;
  etaMinutes?: number;
  slotStartsAt: string;
}

interface BookingApiResponse {
  success: boolean;
  booking?: BookingResult;
  error?: string;
}

interface PatientViewProps {
  patientId?: string;
  patientName?: string;
  patientPhone?: string;
  onBookingSuccess: (queueId: string, token: string) => void;
  onTrackExisting: (queueId: string, token: string) => void;
}

export const PatientView: React.FC<PatientViewProps> = ({
  patientName,
  patientPhone,
  onBookingSuccess,
  onTrackExisting
}) => {
  const { token: authToken } = useAuth();
  const [concern, setConcern] = useState<Concern>('Fever/Cold');
  const [mode, setMode] = useState<BookingMode>('HOSPITAL');
  const [clinics, setClinics] = useState<ClinicOption[]>([]);
  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [selectedClinicId, setSelectedClinicId] = useState('');
  const [selectedDoctor, setSelectedDoctor] = useState<DoctorProfile | null>(null);
  const [doctorSearch, setDoctorSearch] = useState('');
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot | null>(null);
  const [booking, setBooking] = useState<BookingResult | null>(null);
  const [bookingHistory, setBookingHistory] = useState<BookingResult[]>([]);
  const [existingQueueId, setExistingQueueId] = useState('');
  const [existingToken, setExistingToken] = useState('');
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [cancellingHistoryId, setCancellingHistoryId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authToken) return;
    void apiRequest<{ success: boolean; data: BookingResult[] }>('/api/v1/bookings/mine')
      .then((response) => setBookingHistory(response.data))
      .catch((requestError) => setError(requestError instanceof Error ? requestError.message : 'Could not load your bookings.'));
    const socket = io(API_BASE_URL || undefined, {
      auth: { token: authToken },
      transports: ['websocket', 'polling']
    });
    const onBookingUpdated = (updated: BookingResult) => {
      setBooking((current) => current?.id === updated.id ? updated : current);
      setBookingHistory((current) => current.map((item) => item.id === updated.id ? updated : item));
    };
    socket.on('booking:updated', onBookingUpdated);
    return () => {
      socket.off('booking:updated', onBookingUpdated);
      socket.disconnect();
    };
  }, [authToken]);

  useEffect(() => {
    setSelectedClinicId('');
    setSelectedDoctor(null);
    setSelectedSlot(null);
    setSlots([]);
    setBooking(null);
    setError(null);
    const specialtyByConcern: Record<Concern, string> = {
      'Fever/Cold': 'General physician',
      Skin: 'Dermatologist',
      'Tooth pain': 'Dentist',
      "Child's health": 'Pediatrician',
      Other: 'General physician'
    };
    const specialty = encodeURIComponent(specialtyByConcern[concern]);

    void (async () => {
      setLoadingOptions(true);
      try {
        const [clinicResponse, doctorResponse] = await Promise.all([
          apiRequest<{ success: boolean; data: ClinicOption[] }>(`/api/v1/clinics?specialty=${specialty}`),
          apiRequest<{ success: boolean; data: DoctorProfile[] }>(`/api/v1/doctors?specialty=${specialty}`)
        ]);
        setClinics(clinicResponse.data);
        setDoctors(doctorResponse.data);
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : 'Could not load verified clinics and doctors.');
      } finally {
        setLoadingOptions(false);
      }
    })();
  }, [concern]);

  const visibleDoctors = doctors.filter((doctor) =>
    doctor.name.toLowerCase().includes(doctorSearch.trim().toLowerCase())
  );

  const selectDoctor = async (doctorId: string) => {
    const doctor = doctors.find((candidate) => candidate.id === doctorId) ?? null;
    setSelectedDoctor(doctor);
    setSelectedSlot(null);
    setSlots([]);
    if (!doctor) return;
    try {
      setLoadingOptions(true);
      const response = await apiRequest<{ success: boolean; data: { slots: AvailabilitySlot[] } }>(
        `/api/v1/doctors/${doctor.id}/availability`
      );
      setSlots(response.data.slots.filter((slot) => slot.status !== 'CANCELLED'));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not load appointment times.');
    } finally {
      setLoadingOptions(false);
    }
  };

  const submitBooking = async (event: React.FormEvent) => {
    event.preventDefault();
    if (mode === 'HOSPITAL' && !selectedClinicId) {
      setError('Choose a clinic or hospital first.');
      return;
    }
    if (mode === 'DOCTOR' && (!selectedDoctor || !selectedSlot)) {
      setError('Choose a doctor and an available time slot first.');
      return;
    }

    try {
      setBookingLoading(true);
      setError(null);
      const response = await apiRequest<BookingApiResponse>('/api/v1/bookings', {
        method: 'POST',
        body: JSON.stringify({
          concern,
          mode,
          ...(mode === 'HOSPITAL'
            ? { clinicId: selectedClinicId }
            : { doctorId: selectedDoctor?.id, slotId: selectedSlot?.id }),
          patientName,
          patientPhone
        })
      });
      if (!response.success || !response.booking) {
        setError(response.error ?? 'Could not create the booking.');
        return;
      }
      setBooking(response.booking);
      setBookingHistory((current) => [response.booking!, ...current.filter((item) => item.id !== response.booking!.id)]);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Booking failed. Please try again.');
    } finally {
      setBookingLoading(false);
    }
  };

  const cancelBooking = async () => {
    if (!booking) return;
    try {
      setBookingLoading(true);
      setError(null);
      const response = await apiRequest<BookingApiResponse>(`/api/v1/bookings/${booking.id}/cancel`, {
        method: 'POST'
      });
      if (!response.success || !response.booking) {
        setError(response.error ?? 'Could not cancel this booking.');
        return;
      }
      setBooking(response.booking);
      setBookingHistory((current) => current.map((item) => item.id === response.booking!.id ? response.booking! : item));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not cancel this booking.');
    } finally {
      setBookingLoading(false);
    }
  };

  const cancelSavedBooking = async (bookingId: string) => {
    setCancellingHistoryId(bookingId);
    try {
      const response = await apiRequest<BookingApiResponse>(`/api/v1/bookings/${bookingId}/cancel`, { method: 'POST' });
      if (!response.success || !response.booking) throw new Error(response.error ?? 'Could not cancel this booking.');
      setBookingHistory((current) => current.map((item) => item.id === bookingId ? response.booking! : item));
      setError(null);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not cancel this booking.');
    } finally {
      setCancellingHistoryId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="rounded-2xl bg-gradient-to-r from-blue-950 to-indigo-900 p-6 text-white shadow-xl">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-blue-200">Live queue tracker</p>
            <h2 className="mt-1 text-xl font-bold">Already have a token?</h2>
            <p className="mt-1 text-sm text-blue-200">Enter your queue ID and token, or open one of your saved appointments below.</p>
          </div>
          <div className="flex gap-2">
            <input
              aria-label="Queue ID"
              value={existingQueueId}
              onChange={(event) => setExistingQueueId(event.target.value)}
              placeholder="Queue ID"
              className="min-w-0 w-28 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-sm text-white placeholder-blue-200"
            />
            <input
              aria-label="Existing token"
              value={existingToken}
              onChange={(event) => setExistingToken(event.target.value)}
              placeholder="Token (e.g. A-004)"
              className="min-w-0 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-sm text-white placeholder-blue-200"
            />
            <button
              disabled={!existingQueueId.trim() || !existingToken.trim()}
              onClick={() => onTrackExisting(existingQueueId.trim(), existingToken.trim())}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold disabled:opacity-50"
            >
              <Ticket className="h-4 w-4" /> Track
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">My appointments and tokens</h2>
        <p className="mt-1 text-sm text-slate-500">Your saved bookings are loaded from your account.</p>
        {bookingHistory.length === 0 ? <p className="mt-4 text-sm text-slate-500">No bookings yet.</p> : <div className="mt-4 divide-y divide-slate-100">
            {bookingHistory.map((item) => <article key={item.id} className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
            <div><h3 className="font-semibold text-slate-900">{item.doctorName} · {item.clinicName}</h3><p className="text-sm text-slate-600">{item.concern} → {item.specialty}</p><p className="text-xs text-slate-500">{new Date(item.slotStartsAt).toLocaleString()} · {item.status}{item.token ? ` · ${item.token}` : ''}</p></div>
              <div className="flex gap-2">
                {(item.status === 'REQUESTED' || item.status === 'ACCEPTED') && <button type="button" disabled={cancellingHistoryId === item.id} onClick={() => void cancelSavedBooking(item.id)} className="rounded-xl border border-rose-200 px-4 py-2 text-sm font-bold text-rose-700 disabled:opacity-50">{cancellingHistoryId === item.id ? 'Cancelling…' : 'Cancel'}</button>}
                {item.status === 'ACCEPTED' && item.token && item.queueId && <button type="button" onClick={() => onTrackExisting(item.queueId, item.token!)} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white">Track token</button>}
              </div>
          </article>)}
        </div>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-extrabold text-slate-900">Book an appointment</h1>
        <p className="mt-1 text-sm text-slate-500">Tell us what you want checked so we can route you to the right specialty. This is not a diagnosis.</p>

        {error && (
          <div role="alert" className="mt-5 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" /> {error}
          </div>
        )}

        <form onSubmit={submitBooking} className="mt-6 space-y-6">
          <div>
            <label htmlFor="concern" className="mb-2 block text-sm font-semibold text-slate-700">What would you like checked?</label>
            <select
              id="concern"
              value={concern}
              onChange={(event) => setConcern(event.target.value as Concern)}
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm"
            >
              {concerns.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-slate-700">Choose how to book</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {([
                ['HOSPITAL', 'Book via hospital', 'Choose a verified facility; MediQueue assigns an available doctor.'],
                ['DOCTOR', 'Book a doctor', 'Find a verified doctor by name and choose a time.']
              ] as const).map(([value, title, description]) => (
                <label key={value} className={`cursor-pointer rounded-xl border p-4 ${mode === value ? 'border-blue-600 bg-blue-50' : 'border-slate-200'}`}>
                  <input
                    type="radio"
                    name="bookingMode"
                    value={value}
                    checked={mode === value}
                    onChange={() => {
                      setMode(value);
                      setSelectedClinicId('');
                      setSelectedDoctor(null);
                      setSelectedSlot(null);
                      setBooking(null);
                    }}
                    className="sr-only"
                  />
                  <span className="font-bold text-slate-900">{title}</span>
                  <span className="mt-1 block text-xs text-slate-500">{description}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {mode === 'HOSPITAL' ? (
            <div>
              <label htmlFor="clinic" className="mb-2 block text-sm font-semibold text-slate-700">Verified clinic or hospital</label>
              <select
                id="clinic"
                required
                value={selectedClinicId}
                onChange={(event) => setSelectedClinicId(event.target.value)}
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm"
              >
                <option value="">Choose a facility</option>
                {clinics.map((clinic) => (
                  <option key={clinic.id} value={clinic.id}>{clinic.name} — {clinic.type} · {clinic.address}</option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label htmlFor="doctorSearch" className="mb-2 block text-sm font-semibold text-slate-700">Search verified doctors by name</label>
                <input
                  id="doctorSearch"
                  value={doctorSearch}
                  onChange={(event) => setDoctorSearch(event.target.value)}
                  placeholder="Type a doctor's name"
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm"
                />
                <select
                  aria-label="Choose doctor"
                  value={selectedDoctor?.id ?? ''}
                  onChange={(event) => void selectDoctor(event.target.value)}
                  className="mt-3 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm"
                >
                  <option value="">Choose a doctor</option>
                  {visibleDoctors.map((doctor) => (
                    <option key={doctor.id} value={doctor.id}>{doctor.name} — {doctor.clinicName}</option>
                  ))}
                </select>
              </div>
              {selectedDoctor && (
                <div>
                  <p className="mb-2 text-sm font-semibold text-slate-700">Available appointments for {selectedDoctor.name}</p>
                  {slots.length === 0 && !loadingOptions && <p className="text-sm text-slate-500">No upcoming slots are available.</p>}
                  <div className="grid gap-2 sm:grid-cols-2">
                    {slots.map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        disabled={slot.remainingSlots === 0}
                        onClick={() => setSelectedSlot(slot)}
                        className={`rounded-xl border p-3 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50 ${selectedSlot?.id === slot.id ? 'border-blue-600 bg-blue-50' : 'border-slate-200'}`}
                      >
                        <span className="flex items-center gap-2 font-semibold">
                          <Calendar className="h-4 w-4 text-blue-600" />
                          {new Date(slot.startsAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                        </span>
                        <span className="mt-1 block text-xs text-slate-500">{slot.remainingSlots} slots remaining</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={bookingLoading || loadingOptions}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-3 font-bold text-white shadow-md hover:bg-blue-700 disabled:opacity-50"
          >
            <Ticket className="h-5 w-5" />
            {bookingLoading ? 'Booking…' : 'Request appointment'}
          </button>
        </form>

        {booking && (
          <div className={`mt-6 rounded-2xl border p-5 ${booking.status === 'REJECTED' ? 'border-red-200 bg-red-50' : 'border-emerald-200 bg-emerald-50'}`} aria-live="polite">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <div className="min-w-0 flex-1">
                <h2 className="font-bold text-slate-900">
                  {booking.status === 'REQUESTED' ? 'Request sent to the clinic' :
                    booking.status === 'ACCEPTED' ? 'Appointment accepted' :
                      booking.status === 'REJECTED' ? 'Request not accepted' : 'Booking cancelled'}
                </h2>
                <p className="mt-1 text-sm text-slate-700">{booking.doctorName} · {booking.clinicName}</p>
                <p className="mt-1 text-xs text-slate-600">{booking.concern} → {booking.specialty}</p>
                {booking.rejectionReason && <p className="mt-2 text-sm text-red-700">{booking.rejectionReason}</p>}
                {booking.status === 'ACCEPTED' && (
                  <>
                    <p className="mt-3 flex items-center gap-2 text-sm font-bold text-emerald-900">
                      <Ticket className="h-4 w-4" /> Token {booking.token}
                    </p>
                    {typeof booking.etaMinutes === 'number' && (
                      <p className="mt-1 flex items-center gap-2 text-sm text-slate-700">
                        <Clock className="h-4 w-4" /> Estimated wait: {booking.etaMinutes} minutes
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => booking.token && onBookingSuccess(booking.queueId, booking.token)}
                      className="mt-4 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white"
                    >
                      Follow live token
                    </button>
                  </>
                )}
                {booking.status === 'REQUESTED' && <p className="mt-2 text-sm text-slate-600">You’ll receive an update here when the doctor or receptionist responds.</p>}
                {booking.status === 'ACCEPTED' && <p className="mt-2 flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3 w-3" /> Appointment: {new Date(booking.slotStartsAt).toLocaleString()}</p>}
                {(booking.status === 'REQUESTED' || booking.status === 'ACCEPTED') && (
                  <button
                    type="button"
                    disabled={bookingLoading}
                    onClick={() => void cancelBooking()}
                    className="mt-4 rounded-xl border border-red-300 px-4 py-2 text-sm font-bold text-red-700 disabled:opacity-50"
                  >
                    {bookingLoading ? 'Cancelling…' : 'Cancel booking'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      <p className="text-center text-xs text-slate-400">Signed in as {patientName || 'patient'} · {patientPhone || 'phone verified'}</p>
    </div>
  );
};
