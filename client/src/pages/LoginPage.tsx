import React, { useState } from 'react';
import { ArrowLeft, HeartPulse, LockKeyhole, Mail, Phone, ShieldCheck, Stethoscope } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';

type LoginEntrance = 'PATIENT' | 'STAFF' | 'ADMIN';

interface LoginPageProps {
  entrance: LoginEntrance;
  onBack: () => void;
}

const entranceDetails: Record<LoginEntrance, { title: string; description: string }> = {
  PATIENT: { title: 'Patient sign in', description: 'Sign in with your phone number and a one-time code.' },
  STAFF: { title: 'Staff sign in', description: 'Doctors and receptionists sign in with their staff account.' },
  ADMIN: { title: 'Administrator sign in', description: 'Sign in to review and verify clinic and doctor registrations.' }
};

export const LoginPage: React.FC<LoginPageProps> = ({ entrance, onBack }) => {
  const { login } = useAuth();
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const details = entranceDetails[entrance];

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (entrance === 'PATIENT') {
        const result = await login({ role: 'PATIENT', phone, otp: otpSent ? otp : undefined });
        if (result.otpSent) {
          setOtpSent(true);
        }
      } else {
        await login({
          role: entrance === 'ADMIN' ? 'ADMIN' : 'STAFF',
          email,
          password
        });
      }
    } catch (loginError) {
      setError(loginError instanceof ApiError ? loginError.message : 'Sign in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-md">
        <button onClick={onBack} className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" /> All sign-in options
        </button>
        <section className="rounded-3xl border border-slate-200 bg-white p-7 shadow-lg sm:p-9">
          <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800">
            {entrance === 'PATIENT' ? <HeartPulse /> : entrance === 'ADMIN' ? <ShieldCheck /> : <Stethoscope />}
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">{details.title}</h1>
          <p className="mt-2 text-sm text-slate-500">{details.description}</p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            {entrance === 'PATIENT' ? (
              <>
                <label className="block text-sm font-semibold text-slate-700">
                  Phone number
                  <span className="relative mt-2 block">
                    <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="tel"
                      autoComplete="tel"
                      required
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                    />
                  </span>
                </label>
                {otpSent && (
                  <label className="block text-sm font-semibold text-slate-700">
                    One-time code
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      value={otp}
                      onChange={(event) => setOtp(event.target.value)}
                      placeholder="Enter the code"
                      className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                    />
                  </label>
                )}
              </>
            ) : (
              <>
                <label className="block text-sm font-semibold text-slate-700">
                  Email address
                  <span className="relative mt-2 block">
                    <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="name@clinic.com"
                      className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                    />
                  </span>
                </label>
                <label className="block text-sm font-semibold text-slate-700">
                  Password
                  <span className="relative mt-2 block">
                    <LockKeyhole className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                    />
                  </span>
                </label>
              </>
            )}

            {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-emerald-700 px-4 py-3 font-bold text-white transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
            >
              {submitting ? 'Please wait…' : entrance === 'PATIENT' ? (otpSent ? 'Verify and sign in' : 'Send one-time code') : 'Sign in'}
            </button>
            {entrance === 'PATIENT' && otpSent && (
              <button type="button" onClick={() => { setOtpSent(false); setOtp(''); }} className="w-full text-sm font-semibold text-slate-500 hover:text-slate-800">
                Use a different phone number
              </button>
            )}
          </form>
        </section>
      </div>
    </main>
  );
};
