import React, { useEffect, useState } from 'react';
import { useQueue } from '../context/QueueContext';
import { Role } from '../types/queue';
import { createDoctorApplication, signInDoctorAccount } from '../data/doctorApplications';
import { apiRequest, setAuthToken } from '../lib/api';
import { IndiaLocationFields } from '../components/IndiaLocationFields';
import {
  Activity,
  ArrowRight,
  Building2,
  ChevronLeft,
  HeartPulse,
  Hospital,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserRound,
} from 'lucide-react';

type AuthMode = 'sign-in' | 'sign-up';
type PracticeType = 'hospital' | 'clinic' | 'both';

export const SignInPage: React.FC = () => {
  const {
    role: signedInRole,
    authStage,
    setRole,
    setCurrentUser,
    setSelectedDoctorId,
    refreshData,
    navigateTo,
    showToast,
    navigationMeta,
    setAuthStage,
  } = useQueue();
  const [mode, setMode] = useState<AuthMode>(
    navigationMeta?.mode === 'sign-up' ? 'sign-up' : 'sign-in'
  );
  const [role, setSelectedRole] = useState<Role>(
    navigationMeta?.role === 'DOCTOR' ? 'DOCTOR' : 'PATIENT'
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [practiceType, setPracticeType] = useState<PracticeType | null>(null);
  const [hospitalName, setHospitalName] = useState('');
  const [clinicName, setClinicName] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [locationState, setLocationState] = useState('');
  const [locationCity, setLocationCity] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setMode(navigationMeta?.mode === 'sign-up' ? 'sign-up' : 'sign-in');
  }, [navigationMeta]);

  useEffect(() => {
    if (navigationMeta?.role === 'DOCTOR' || navigationMeta?.role === 'PATIENT') {
      setSelectedRole(navigationMeta.role);
    }
  }, [navigationMeta]);

  const practiceOptions: { id: PracticeType; label: string; description: string; icon: React.ReactNode }[] = [
    {
      id: 'hospital',
      label: 'Hospital (Govt/Private)',
      description: 'Government or private hospital',
      icon: <Hospital className="w-4 h-4" />,
    },
    {
      id: 'clinic',
      label: 'Private Clinic',
      description: 'Your own private clinic / chamber',
      icon: <Building2 className="w-4 h-4" />,
    },
    {
      id: 'both',
      label: 'Both',
      description: 'Hospital and private clinic',
      icon: <Activity className="w-4 h-4" />,
    },
  ];

  const specializationOptions = [
    'General Medicine',
    'Cardiology',
    'Orthopaedics',
    'Neurology',
    'Dermatology',
    'Paediatrics',
    'Gynaecology',
    'ENT',
    'Ophthalmology',
    'Psychiatry',
    'Dentistry',
    'Pulmonology',
    'Gastroenterology',
    'Nephrology',
    'Oncology',
    'Endocrinology',
  ];

  const roles: { id: Role; label: string; description: string; icon: React.ReactNode }[] = [
    {
      id: 'PATIENT',
      label: 'Patient',
      description: 'Book slots and track your turn',
      icon: <UserRound className="w-5 h-5" />,
    },
    {
      id: 'DOCTOR',
      label: 'Doctor',
      description: 'Run your consultation queue',
      icon: <Stethoscope className="w-5 h-5" />,
    },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locationState || !locationCity) {
      showToast('Choose your location', 'Select a state and city from the suggestions before continuing.', 'warning');
      return;
    }
    if (mode === 'sign-up' && role === 'DOCTOR' && !practiceType) {
      showToast(
        'Practise selection required',
        'Please select your practise: Hospital (Govt/Private), Private Clinic, or Both.',
        'warning'
      );
      return;
    }
    if (mode === 'sign-up' && role === 'DOCTOR' && !specialization) {
      showToast(
        'Specialization required',
        'Please select your medical specialization or branch.',
        'warning'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'sign-up') {
        if (role === 'PATIENT') {
          const res = await apiRequest<{ success: boolean; token: string; user: any; message: string }>(
            '/api/v1/auth/patient/signup',
            {
              method: 'POST',
              body: JSON.stringify({
                fullName: fullName.trim(),
                email: email.trim(),
                phone: phone.trim(),
                password,
                state: locationState,
                city: locationCity,
              }),
            }
          );
          setAuthToken(res.token);
          setCurrentUser({ ...res.user, role: 'PATIENT' });
          try {
            localStorage.setItem('mediqueue_patient_location_v1', JSON.stringify({ state: locationState, city: locationCity }));
          } catch {
            // Keep the current sign-in flow if storage is unavailable.
          }
          setAuthStage('signed-in');
          setRole('PATIENT');
          await refreshData();
          showToast('Account created', res.message || 'You can now find doctors and reserve a slot.', 'success');
          navigateTo('doctors');
          return;
        }

        const result = await createDoctorApplication({
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          state: locationState,
          city: locationCity,
          registrationNumber: registrationNumber.trim(),
          practiceType: practiceType!,
          hospitalName: hospitalName.trim(),
          clinicName: clinicName.trim(),
          specialization,
          department: specialization,
        }, password);
        if (!result.ok) {
          showToast('Doctor application', result.message, 'warning');
          return;
        }
        setAuthStage('registered');
        showToast('Application submitted', result.message, 'success');
        navigateTo('sign-in', { mode: 'sign-in', role: 'DOCTOR' });
        return;
      }

      if (role === 'DOCTOR') {
        const result = await signInDoctorAccount(email.trim(), password, locationState, locationCity);
        if (!result.ok) {
          showToast('Doctor sign-in', result.message, 'warning');
          return;
        }
        setCurrentUser({ ...result.user, role: 'DOCTOR', doctorId: result.doctorId });
        if (result.doctorId) {
          setSelectedDoctorId(result.doctorId);
        }
        setAuthStage('signed-in');
        setRole('DOCTOR');
        await refreshData();
        showToast('Signed in successfully', result.message, 'success');
        navigateTo('doctor-dashboard');
        return;
      }

      const res = await apiRequest<{ success: boolean; token: string; user: any; message: string }>(
        '/api/v1/auth/patient/signin',
        {
          method: 'POST',
          body: JSON.stringify({
            email: email.trim(),
            password,
            state: locationState,
            city: locationCity,
          }),
        }
      );
      setAuthToken(res.token);
      setCurrentUser({ ...res.user, role: 'PATIENT' });
      try {
        localStorage.setItem('mediqueue_patient_location_v1', JSON.stringify({ state: locationState, city: locationCity }));
      } catch {
        // Keep the current sign-in flow if storage is unavailable.
      }
      setAuthStage('signed-in');
      setRole('PATIENT');
      await refreshData();
      showToast('Signed in successfully', 'You can now find doctors and reserve a slot.', 'success');
      navigateTo('doctors');
    } catch (err) {
      showToast(
        mode === 'sign-up' ? 'Sign-up failed' : 'Sign-in failed',
        err instanceof Error ? err.message : 'Please check your details and try again.',
        'warning'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 min-h-screen flex items-center">
      <div className="w-full grid md:grid-cols-[0.95fr_1.05fr] rounded-3xl overflow-hidden border border-slate-200 bg-white shadow-xl shadow-slate-200/60">
        <div className="relative overflow-hidden bg-gradient-to-br from-emerald-900 via-slate-900 to-slate-950 text-white p-8 sm:p-10 flex flex-col justify-between">
          <div className="absolute -top-16 -right-12 w-64 h-64 rounded-full bg-emerald-500/20 blur-3xl pointer-events-none" />
          <div className="absolute -bottom-20 -left-10 w-56 h-56 rounded-full bg-teal-400/10 blur-3xl pointer-events-none" />

          <div className="relative">
            <button
              onClick={() => navigateTo('home')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 hover:text-emerald-200 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              Back to home
            </button>

            <div className="mt-10 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              One clinic. One live queue.
            </div>

            <h1 className="mt-5 text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">
              Welcome to <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-white to-slate-200">
                MediQueue
              </span>
            </h1>
            <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed max-w-sm">
              Sign in to reserve a consultation slot, follow your digital token, or manage your clinic queue in real time.
            </p>

            <div className="mt-8 space-y-3">
              {[
                { icon: <HeartPulse className="w-4 h-4" />, text: 'Instant digital tokens' },
                { icon: <Activity className="w-4 h-4" />, text: 'Live position and wait-time updates' },
                { icon: <ShieldCheck className="w-4 h-4" />, text: 'Tools for patients, doctors and front desk' },
              ].map((item) => (
                <div key={item.text} className="flex items-center gap-3 text-sm text-slate-200">
                  <span className="w-8 h-8 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center text-emerald-300">
                    {item.icon}
                  </span>
                  {item.text}
                </div>
              ))}
            </div>
          </div>

          <p className="relative mt-10 text-[11px] text-slate-400">
            Patient access · Clinic queue management
          </p>
        </div>

        <div className="p-7 sm:p-10">
          <div className="flex items-center gap-2 p-1 rounded-xl bg-slate-100">
            {([
              { id: 'sign-in' as const, label: 'Sign In' },
              { id: 'sign-up' as const, label: 'Sign Up' },
            ]).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`flex-1 py-2.5 rounded-lg text-sm font-bold transition-all ${
                  mode === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <h2 className="mt-7 text-2xl font-extrabold tracking-tight text-slate-900">
            {mode === 'sign-in' ? 'Sign in to your account' : 'Create your account'}
          </h2>
          <p className="mt-1.5 text-xs text-slate-500">
            {mode === 'sign-in'
              ? 'Choose how you want to continue.'
              : 'Tell us how you will use MediQueue.'}
          </p>

          <div className="mt-6">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2.5">
              Continue as
            </p>
            <div className="grid grid-cols-2 gap-3">
              {roles.filter((option) => authStage !== 'signed-in' || option.id === signedInRole).map((option) => {
                const isSelected = role === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={authStage === 'signed-in'}
                    onClick={() => setSelectedRole(option.id)}
                    className={`rounded-2xl border p-4 text-left transition-all ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/80 ring-2 ring-emerald-500/25'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <span className={`inline-flex items-center justify-center w-9 h-9 rounded-xl mb-2.5 ${
                      isSelected
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}>
                      {option.icon}
                    </span>
                    <span className="block text-sm font-bold text-slate-900">{option.label}</span>
                    <span className="block text-[11px] text-slate-500 mt-0.5 leading-snug">
                      {option.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <IndiaLocationFields state={locationState} city={locationCity} onChange={(nextState, nextCity) => { setLocationState(nextState); setLocationCity(nextCity); }} />
            {mode === 'sign-up' && (
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <UserRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>
            )}

            {mode === 'sign-up' && role === 'DOCTOR' && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 sm:p-4">
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    Practise <span className="text-emerald-600 font-bold">*</span>
                  </h3>
                  <span className="text-[11px] text-slate-400 font-medium">Select an option</span>
                </div>

                <div className="mb-3.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                    Specialization / Branch <span className="text-emerald-600">*</span>
                  </label>
                  <select
                    name="specialization"
                    required
                    value={specialization}
                    onChange={(e) => setSpecialization(e.target.value)}
                    className="w-full px-4 py-3 bg-white border-2 border-emerald-200 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="">Select your medical specialization</option>
                    {specializationOptions.map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5" role="radiogroup" aria-label="Practise">
                  {practiceOptions.map((option) => {
                    const isSelected = practiceType === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => setPracticeType(option.id)}
                        className={`rounded-xl border p-3 text-left transition-all relative ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50/90 ring-2 ring-emerald-500/25 shadow-sm'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-lg transition-colors ${
                              isSelected
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {option.icon}
                          </span>
                          <span
                            className={`inline-flex items-center justify-center w-4 h-4 rounded-full border-2 transition-colors ${
                              isSelected
                                ? 'border-emerald-600 bg-emerald-600'
                                : 'border-slate-300'
                            }`}
                          >
                            {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </span>
                        </div>
                        <span className="block text-xs font-bold text-slate-900 leading-tight">
                          {option.label}
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-1 leading-snug">
                          {option.description}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                    Registration No. <span className="text-emerald-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={registrationNumber}
                    onChange={(e) => setRegistrationNumber(e.target.value)}
                    placeholder="e.g. MED/2019/12345"
                    className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {(practiceType === 'hospital' || practiceType === 'both') && (
                  <div className="mt-3.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                      Hospital Name <span className="text-emerald-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={hospitalName}
                      onChange={(e) => setHospitalName(e.target.value)}
                      placeholder="Hospital or organization name"
                      className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                )}

                {(practiceType === 'clinic' || practiceType === 'both') && (
                  <div className="mt-3.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                      Clinic Name <span className="text-emerald-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={clinicName}
                      onChange={(e) => setClinicName(e.target.value)}
                      placeholder="Clinic name"
                      className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            {mode === 'sign-up' && (
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                  Phone Number
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Phone number"
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={4}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold shadow-md shadow-emerald-600/20 transition-all flex items-center justify-center gap-2"
            >
              {submitting ? 'Please wait...' : mode === 'sign-in' ? 'Sign In' : 'Create Account'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-5 flex items-center gap-3 text-[11px] text-slate-400">
            <span className="h-px bg-slate-200 flex-1" />
            OR
            <span className="h-px bg-slate-200 flex-1" />
          </div>

          <button
            onClick={() => navigateTo('home')}
            className="mt-5 w-full py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold border border-slate-200 transition-colors"
          >
            Explore MediQueue without signing in
          </button>
          <button
            onClick={() => navigateTo('admin')}
            className="mt-3 w-full py-2 text-xs font-semibold text-slate-500 transition-colors hover:text-emerald-700"
          >
            Admin portal
          </button>
        </div>
      </div>
    </div>
  );
};
