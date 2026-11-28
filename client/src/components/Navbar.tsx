import React from 'react';
import { useQueue, PageId } from '../context/QueueContext';
import { PeekDrawerSlider } from './PeekDrawerSlider';
import {
  Activity,
  Home,
  Stethoscope,
  Ticket,
  UserCheck,
  Users,
  ShieldCheck,
} from 'lucide-react';

export const Navbar: React.FC = () => {
  const {
    activePage,
    navigateTo,
    userActiveEntry,
    userBookedToken,
    goToDoctors,
    role,
    authStage,
    signOut,
  } = useQueue();

  const hasBookedPatientToken =
    role === 'PATIENT' &&
    authStage === 'signed-in' &&
    Boolean(userBookedToken) &&
    userActiveEntry?.token === userBookedToken;
  const isSignedIn = authStage === 'signed-in';
  const canSeePatientLinks = !isSignedIn || role === 'PATIENT';
  const canSeeDoctorLinks = !isSignedIn || role === 'DOCTOR';
  const canSeeAdminLink = !isSignedIn || role === 'ADMIN';

  const navLinks: { id: PageId; label: string; icon: React.ReactNode; badge?: string }[] = [
    { id: 'home', label: 'Home', icon: <Home className="h-4 w-4" /> },
    { id: 'doctors', label: 'Find Doctors', icon: <Stethoscope className="h-4 w-4" /> },
    {
      id: 'live-queue',
      label: 'Live Queue',
      icon: <Activity className="h-4 w-4 text-emerald-500 animate-pulse" />,
      badge: hasBookedPatientToken ? userActiveEntry?.token : undefined,
    },
    { id: 'my-tokens', label: 'My Tokens', icon: <Ticket className="h-4 w-4" /> },
    { id: 'doctor-dashboard', label: 'Doctor Room', icon: <UserCheck className="h-4 w-4" /> },
    { id: 'receptionist', label: 'Reception Hub', icon: <Users className="h-4 w-4" /> },
    { id: 'admin', label: 'Admin Portal', icon: <ShieldCheck className="h-4 w-4" /> },
  ];

  const quickLinks = isSignedIn
    ? navLinks.filter((item) => role === 'PATIENT'
      ? ['home', 'doctors', 'live-queue', 'my-tokens'].includes(item.id)
      : role === 'DOCTOR'
        ? ['home', 'doctor-dashboard', 'receptionist'].includes(item.id)
        : ['home', 'admin'].includes(item.id))
    : navLinks.slice(0, 5);

  const handleMenuNavigation = (href?: string) => {
    if (!href) return;

    if (href === 'sign-out') {
      signOut();
      return;
    }

    const page = href.replace(/^#/, '') as PageId;
    if (page === 'sign-in') {
      navigateTo('sign-in', {
        mode: 'sign-in',
        role: role === 'DOCTOR' ? 'DOCTOR' : 'PATIENT',
      });
      return;
    }
    if (page === 'doctors') {
      goToDoctors();
      return;
    }

    const isStaffPage = page === 'doctor-dashboard' || page === 'receptionist';
    const isSignedInDoctor = role === 'DOCTOR' && authStage === 'signed-in';
    if (isStaffPage && !isSignedInDoctor) {
      navigateTo('sign-in', { mode: 'sign-in', role: 'DOCTOR' });
      return;
    }

    navigateTo(page);
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 shadow-xs backdrop-blur-md">
        <div className="mx-auto w-full px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="group flex min-w-0 shrink-0 items-center gap-3 text-left"
              aria-label="MediQueue home"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-navy-900 to-navy-950 text-white shadow-md shadow-navy-950/20 transition-transform duration-200 group-hover:scale-105">
                <Activity className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5">
                  <span className="text-xl font-extrabold tracking-tight text-slate-900 transition-colors group-hover:text-slate-700">
                    Medi<span className="text-slate-700">Queue</span>
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-700">PWA</span>
                </span>
                <span className="hidden text-[11px] font-medium text-slate-500 sm:block">
                  Know your slot. Know your queue. Know your time.
                </span>
              </span>
            </button>

            <div className="ml-auto flex min-w-0 items-center justify-end gap-2 sm:gap-3">
              {hasBookedPatientToken && userActiveEntry && (
                <button
                  type="button"
                  onClick={() => navigateTo('live-queue')}
                  className="hidden items-center gap-2 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-md shadow-emerald-600/20 transition-all hover:scale-[1.02] hover:bg-emerald-700 lg:flex"
                  aria-label={`Open live queue for token ${userActiveEntry.token}`}
                >
                  <Ticket className="h-3.5 w-3.5" />
                  <span>Token {userActiveEntry.token}</span>
                  <span className="rounded bg-emerald-800/80 px-1.5 py-0.5 font-mono text-[10px]">
                    #{userActiveEntry.position > 0 ? userActiveEntry.position : 'Now'}
                  </span>
                </button>
              )}

              <div className="relative hidden h-16 w-[190px] shrink-0 md:block">
                <PeekDrawerSlider
                  style={{ width: '100%', height: '100%' }}
                  drawerBackground="#1B1A19"
                  peekTabBackground="#782F3B"
                  peekTabIconColor="#F4EFE6"
                  kickerTextColor="#C4B298"
                  primaryLinkColor="#F4EFE6"
                  socialIconColor="#F4EFE6"
                  socialHeading="MediQueue"
                  cTABackground="#782F3B"
                  cTATextColor="#F4EFE6"
                  toggleButtonBackground="#252422"
                  toggleButtonBorder="1px solid rgba(244, 239, 230, 0.16)"
                  toggleIconColor="#F4EFE6"
                  cTALabel="Book Slot"
                  cTALink="booking"
                  group1Title={role === 'DOCTOR' ? 'Doctor' : role === 'ADMIN' ? 'Admin' : 'Patient'}
                  group2Title={authStage === 'signed-in' ? 'Account' : 'Team & Admin'}
                  link1Label="Home"
                  link1URL="home"
                  link2Label={canSeePatientLinks ? 'Find Doctors' : ''}
                  link2URL={canSeePatientLinks ? 'doctors' : ''}
                  link3Label={canSeePatientLinks ? 'Live Queue' : ''}
                  link3URL={canSeePatientLinks ? 'live-queue' : ''}
                  link4Label={canSeePatientLinks ? 'My Tokens' : ''}
                  link4URL={canSeePatientLinks ? 'my-tokens' : ''}
                  link5Label={authStage === 'signed-in' ? 'Sign Out' : 'Sign In'}
                  link5URL={authStage === 'signed-in' ? 'sign-out' : 'sign-in'}
                  link6Label={canSeeDoctorLinks ? 'Doctor Room' : ''}
                  link6URL={canSeeDoctorLinks ? 'doctor-dashboard' : ''}
                  link7Label={canSeeDoctorLinks ? 'Reception Hub' : ''}
                  link7URL={canSeeDoctorLinks ? 'receptionist' : ''}
                  link8Label={canSeeAdminLink ? 'Admin Portal' : ''}
                  link8URL={canSeeAdminLink ? 'admin' : ''}
                  onLinkClick={(href) => handleMenuNavigation(href)}
                />
              </div>

              <div className="md:hidden">
                <PeekDrawerSlider
                  style={{ width: 88, height: 64 }}
                  showCTAPill={false}
                  drawerBackground="#1B1A19"
                  peekTabBackground="#782F3B"
                  peekTabIconColor="#F4EFE6"
                  kickerTextColor="#C4B298"
                  primaryLinkColor="#F4EFE6"
                  socialIconColor="#F4EFE6"
                  socialHeading="MediQueue"
                  cTABackground="#782F3B"
                  cTATextColor="#F4EFE6"
                  toggleButtonBackground="#252422"
                  toggleButtonBorder="1px solid rgba(244, 239, 230, 0.16)"
                  toggleIconColor="#F4EFE6"
                  cTALabel="Book Slot"
                  cTALink="booking"
                  group1Title={role === 'DOCTOR' ? 'Doctor' : role === 'ADMIN' ? 'Admin' : 'Patient'}
                  group2Title={authStage === 'signed-in' ? 'Account' : 'Team & Admin'}
                  link1Label="Home"
                  link1URL="home"
                  link2Label={canSeePatientLinks ? 'Find Doctors' : ''}
                  link2URL={canSeePatientLinks ? 'doctors' : ''}
                  link3Label={canSeePatientLinks ? 'Live Queue' : ''}
                  link3URL={canSeePatientLinks ? 'live-queue' : ''}
                  link4Label={canSeePatientLinks ? 'My Tokens' : ''}
                  link4URL={canSeePatientLinks ? 'my-tokens' : ''}
                  link5Label={authStage === 'signed-in' ? 'Sign Out' : 'Sign In'}
                  link5URL={authStage === 'signed-in' ? 'sign-out' : 'sign-in'}
                  link6Label={canSeeDoctorLinks ? 'Doctor Room' : ''}
                  link6URL={canSeeDoctorLinks ? 'doctor-dashboard' : ''}
                  link7Label={canSeeDoctorLinks ? 'Reception Hub' : ''}
                  link7URL={canSeeDoctorLinks ? 'receptionist' : ''}
                  link8Label={canSeeAdminLink ? 'Admin Portal' : ''}
                  link8URL={canSeeAdminLink ? 'admin' : ''}
                  onLinkClick={(href) => handleMenuNavigation(href)}
                />
              </div>
            </div>
          </div>
        </div>
      </header>

      <nav aria-label="Quick navigation" className="fixed bottom-0 left-0 right-0 z-50 flex items-center justify-around border-t border-slate-200 bg-white/95 px-2 py-1 shadow-lg backdrop-blur-lg md:hidden">
        {quickLinks.map((item) => {
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => (item.id === 'doctors' ? goToDoctors() : handleMenuNavigation(item.id))}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-col items-center rounded-lg px-2 py-1.5 text-[10px] font-medium transition-colors ${
                isActive ? 'font-bold text-emerald-600' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className="relative">
                {item.icon}
                {item.badge && <span className="absolute -right-2 -top-1 h-2 w-2 animate-ping rounded-full bg-emerald-500" />}
              </span>
              <span className="mt-1 leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
