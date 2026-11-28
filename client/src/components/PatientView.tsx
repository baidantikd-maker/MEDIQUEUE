import React, { useState, useEffect } from 'react';
import { DoctorProfile, AvailabilitySlot } from '../types';
import { Calendar, Clock, MapPin, User, ChevronRight, CheckCircle2, Ticket, AlertCircle } from 'lucide-react';

interface PatientViewProps {
  onBookingSuccess: (queueId: string, token: string) => void;
  onTrackExisting: (queueId: string, token: string) => void;
}

export const PatientView: React.FC<PatientViewProps> = ({ onBookingSuccess, onTrackExisting }) => {
  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [selectedDoctor, setSelectedDoctor] = useState<DoctorProfile | null>(null);
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot | null>(null);
  const [loading, setLoading] = useState(false);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [patientName, setPatientName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');

  // Track existing token
  const [existingQueueId, setExistingQueueId] = useState('');
  const [existingToken, setExistingToken] = useState('');

  useEffect(() => {
    fetchDoctors();
  }, []);

  const fetchDoctors = async () => {
    try {
      setLoading(true);
      const res = await fetch('http://localhost:5000/api/v1/doctors');
      const data = await res.json();
      if (data.success) {
        setDoctors(data.data);
      }
    } catch (err) {
      console.error(err);
      setError('Could not connect to MediQueue backend server.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectDoctor = async (doc: DoctorProfile) => {
    setSelectedDoctor(doc);
    setSelectedSlot(null);
    try {
      setLoading(true);
      const res = await fetch(`http://localhost:5000/api/v1/doctors/${doc.id}/availability`);
      const data = await res.json();
      if (data.success) {
        setSlots(data.data.slots);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleBookSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDoctor || !selectedSlot) return;

    try {
      setBookingLoading(true);
      setError(null);
      const res = await fetch('http://localhost:5000/api/v1/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slotId: selectedSlot.id,
          doctorId: selectedDoctor.id,
          patientName,
          patientPhone
        })
      });

      const data = await res.json();
      if (data.success) {
        onBookingSuccess(data.booking.queueId, data.booking.token);
      } else {
        setError(data.error || 'Failed to complete booking');
      }
    } catch (err) {
      setError('Booking failed. Please try again.');
    } finally {
      setBookingLoading(false);
    }
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* Existing token tracker bar */}
      <div className="bg-gradient-to-r from-blue-900 to-indigo-900 text-white rounded-2xl p-6 shadow-xl flex flex-col md:flex-row items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase tracking-wider font-bold bg-blue-500/30 text-blue-200 px-3 py-1 rounded-full border border-blue-400/30">
            Quick Live Tracker
          </span>
          <h2 className="text-xl font-bold mt-2">Already have a Token or Appointment?</h2>
          <p className="text-blue-200 text-sm mt-1">Jump straight to your live queue position and dynamic ETA.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <input
            type="text"
            value={existingQueueId}
            onChange={(e) => setExistingQueueId(e.target.value)}
            placeholder="Queue ID"
            className="bg-white/10 border border-white/20 rounded-xl px-4 py-2 text-white placeholder-blue-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
          />
          <input
            type="text"
            value={existingToken}
            onChange={(e) => setExistingToken(e.target.value)}
            placeholder="Token number"
            className="bg-white/10 border border-white/20 rounded-xl px-4 py-2 text-white placeholder-blue-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
          />
          <button
            onClick={() => onTrackExisting(existingQueueId.trim(), existingToken.trim())}
            disabled={!existingQueueId.trim() || !existingToken.trim()}
            className="bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-sm px-5 py-2.5 rounded-xl transition shadow-lg flex items-center gap-1.5"
          >
            <Ticket className="w-4 h-4" /> Track My Turn
          </button>
        </div>
      </div>

      {/* Main Booking Flow */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 md:p-8">
        <div className="border-b border-slate-100 pb-5 mb-6">
          <h3 className="text-2xl font-bold text-slate-800">Find a Doctor & Book Consultation</h3>
          <p className="text-slate-500 text-sm mt-1">
            Browse available doctors, review published slots, and request a digital queue token.
          </p>
        </div>

        {error && (
          <div className="mb-6 p-4 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl flex items-center gap-2">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Step 1: Select Doctor */}
        <div>
          <h4 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-3">1. Select Doctor</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {doctors.map((doc) => {
              const isSelected = selectedDoctor?.id === doc.id;
              return (
                <div
                  key={doc.id}
                  onClick={() => handleSelectDoctor(doc)}
                  className={`p-5 rounded-2xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/50 shadow-md ring-2 ring-blue-500/20'
                      : 'border-slate-200 hover:border-slate-300 hover:shadow-sm bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-700 mb-2">
                        {doc.specialization}
                      </span>
                      <h5 className="font-bold text-lg text-slate-900">{doc.name}</h5>
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-2">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        <span>{doc.clinicName} • {doc.roomNumber}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-emerald-600 font-medium mt-1">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Avg consultation: {doc.avgConsultationMinutes} mins</span>
                      </div>
                    </div>
                    {isSelected ? (
                      <CheckCircle2 className="w-6 h-6 text-blue-600" />
                    ) : (
                      <ChevronRight className="w-5 h-5 text-slate-300" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Step 2: Choose Slot & Remaining slots count */}
        {selectedDoctor && (
          <div className="mt-8 pt-6 border-t border-slate-100">
            <h4 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-3">
              2. Available Time Slots for {selectedDoctor.name}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {slots.map((slot) => {
                const isSelected = selectedSlot?.id === slot.id;
                const isFull = slot.remainingSlots <= 0;
                const start = new Date(slot.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const end = new Date(slot.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

                return (
                  <button
                    key={slot.id}
                    disabled={isFull}
                    onClick={() => setSelectedSlot(slot)}
                    type="button"
                    className={`p-4 rounded-xl border text-left transition-all ${
                      isFull
                        ? 'opacity-50 bg-slate-100 border-slate-200 cursor-not-allowed'
                        : isSelected
                        ? 'border-blue-600 bg-blue-600 text-white shadow-md'
                        : 'border-slate-200 hover:border-blue-400 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`text-sm font-bold ${isSelected ? 'text-white' : 'text-slate-800'}`}>
                        {start} - {end}
                      </span>
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                          isSelected
                            ? 'bg-blue-700 text-white'
                            : isFull
                            ? 'bg-red-100 text-red-700'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {isFull ? 'Full' : `${slot.remainingSlots} slots left`}
                      </span>
                    </div>
                    <div className={`text-xs mt-2 ${isSelected ? 'text-blue-100' : 'text-slate-500'}`}>
                      Capacity: {slot.capacity} patients
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 3: Patient Information & Instant Token Issuance */}
        {selectedSlot && (
          <form onSubmit={handleBookSlot} className="mt-8 pt-6 border-t border-slate-100">
            <h4 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-3">
              3. Patient Details & Confirmation
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Patient Full Name</label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    required
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                    placeholder="Your full name"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number (For Turn Alerts)</label>
                <input
                  type="text"
                  required
                  value={patientPhone}
                  onChange={(e) => setPatientPhone(e.target.value)}
                  className="w-full px-4 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  placeholder="Phone number"
                />
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end">
              <button
                type="submit"
                disabled={bookingLoading}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-6 py-3 rounded-xl shadow-lg shadow-blue-500/20 transition flex items-center gap-2"
              >
                {bookingLoading ? (
                  <span>Reserving Slot & Generating Token...</span>
                ) : (
                  <>
                    <Ticket className="w-5 h-5" />
                    <span>Confirm Booking & Get Digital Token</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
