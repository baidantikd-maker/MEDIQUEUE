import React from 'react';
import { useQueue } from '../context/QueueContext';
import WebThreads from '../components/WebThreads';
import { Activity, ArrowRight, CalendarDays, Clock3, Stethoscope, Ticket, Users } from 'lucide-react';

export const LandingPage: React.FC = () => {
  const {
    doctors,
    slots,
    queueEntries,
    userActiveEntry,
    userBookedToken,
    goToDoctors,
    navigateWithAuth,
  } = useQueue();

  const availableSlots = slots.filter((slot) => slot.status === 'AVAILABLE').length;
  const activeQueueEntries = queueEntries.filter(
    (entry) => entry.status === 'WAITING' || entry.status === 'CALLED' || entry.status === 'IN_PROGRESS'
  ).length;
  const bookedEntry = userBookedToken && userActiveEntry?.token === userBookedToken
    ? userActiveEntry
    : null;

  return (
    <div className="min-h-screen bg-gradient-to-b from-charcoal-900 via-charcoal-950 to-charcoal-950 text-white">
      <section className="relative flex min-h-screen items-center overflow-hidden px-4 pb-16 pt-14 sm:px-6 lg:px-8 lg:pb-20">
        <div className="pointer-events-none absolute inset-0 opacity-30">
          <WebThreads colors={['#782F3B', '#C98A8F']} coreColor="#F4EFE6" threadCount={5} spread={0.2} />
        </div>
        <div className="relative mx-auto grid w-full max-w-7xl items-center gap-12 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-burgundy-600/50 bg-burgundy-800/35 px-3 py-1.5 text-xs font-semibold text-ivory-300">
              <Activity className="h-3.5 w-3.5" /> Clinic queue management
            </div>
            <h1 className="text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl lg:text-[3.4rem]">
              Care visits, with a clearer place in line.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-ivory-300 sm:text-lg">
              Find a clinic, book an available appointment, and follow your queue when your clinic publishes its schedule.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button onClick={goToDoctors} className="inline-flex items-center gap-2 rounded-xl bg-burgundy-700 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-burgundy-600">
                Find a doctor <ArrowRight className="h-4 w-4" />
              </button>
              <button onClick={() => navigateWithAuth('live-queue')} className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/15">
                <Activity className="h-4 w-4 text-burgundy-400" /> View live queue
              </button>
            </div>

            <div className="mt-10 grid max-w-xl grid-cols-3 gap-4 border-t border-white/10 pt-6">
              <div>
                <span className="block text-2xl font-black text-white sm:text-3xl">{doctors.length}</span>
                <span className="text-xs text-ivory-400">Doctor profiles</span>
              </div>
              <div>
                <span className="block text-2xl font-black text-white sm:text-3xl">{availableSlots}</span>
                <span className="text-xs text-ivory-400">Available slots</span>
              </div>
              <div>
                <span className="block text-2xl font-black text-white sm:text-3xl">{activeQueueEntries}</span>
                <span className="text-xs text-ivory-400">Active queue entries</span>
              </div>
            </div>
          </div>

          <div className="relative rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-2xl backdrop-blur-xl sm:p-8">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-ivory-400">Patient queue</p>
                <h2 className="mt-2 text-xl font-bold text-white">{bookedEntry ? 'Your active token' : 'Your visit, at a glance'}</h2>
              </div>
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-burgundy-800/50 text-burgundy-400">
                <Ticket className="h-5 w-5" />
              </span>
            </div>

            {bookedEntry ? (
              <div className="mt-7">
                <div className="flex items-end justify-between gap-4">
                  <p className="font-mono text-5xl font-black tracking-tight text-white">{bookedEntry.token}</p>
                  <p className="text-right text-sm text-ivory-300">Position<br /><strong className="text-2xl text-burgundy-400">{bookedEntry.position > 0 ? `#${bookedEntry.position}` : 'Now'}</strong></p>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-white/10 bg-black/15 p-4">
                    <Users className="mb-2 h-4 w-4 text-burgundy-400" />
                    <p className="text-xl font-bold text-white">{bookedEntry.patientsAhead}</p>
                    <p className="text-xs text-ivory-400">Patients ahead</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-black/15 p-4">
                    <Clock3 className="mb-2 h-4 w-4 text-burgundy-400" />
                    <p className="text-xl font-bold text-white">{bookedEntry.estimatedWaitMinutes} min</p>
                    <p className="text-xs text-ivory-400">Estimated wait</p>
                  </div>
                </div>
                <button onClick={() => navigateWithAuth('live-queue')} className="mt-5 w-full rounded-xl bg-burgundy-700 px-4 py-3 text-sm font-bold text-ivory transition-colors hover:bg-burgundy-600">
                  Track your queue
                </button>
              </div>
            ) : (
              <div className="mt-7 rounded-2xl border border-dashed border-white/15 bg-black/10 px-5 py-8 text-center">
                <p className="text-sm font-semibold text-white">No booked token yet</p>
                <p className="mt-2 text-xs leading-relaxed text-ivory-400">
                  After you book an appointment, your token and queue position will appear here.
                </p>
                <button onClick={goToDoctors} className="mt-5 inline-flex items-center gap-2 rounded-lg border border-white/15 px-4 py-2 text-xs font-semibold text-ivory transition-colors hover:bg-white/10">
                  Browse available doctors <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-burgundy-400">How it works</p>
          <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">A simpler visit from booking to check-in.</h2>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {[
            { icon: <Stethoscope className="h-5 w-5" />, title: 'Choose a doctor', text: 'Browse published doctor profiles and available appointment times.' },
            { icon: <CalendarDays className="h-5 w-5" />, title: 'Book a slot', text: 'Enter your details and receive a token for your appointment.' },
            { icon: <Activity className="h-5 w-5" />, title: 'Follow the queue', text: 'Check your position and estimated wait as the clinic updates its queue.' },
          ].map((step) => (
            <article key={step.title} className="rounded-2xl border-2 border-white/10 bg-white/[0.06] p-6 backdrop-blur-xl transition-all duration-200 hover:border-burgundy-500/70 hover:shadow-[0_0_14px_rgba(147,55,71,0.25)]">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-burgundy-800/45 text-burgundy-400">{step.icon}</span>
              <h3 className="mt-4 text-lg font-bold text-white">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ivory-300">{step.text}</p>
            </article>
          ))}
        </div>

        {doctors.length === 0 && (
          <div className="mt-8 flex flex-col items-start justify-between gap-5 rounded-3xl border-2 border-burgundy-600/60 bg-burgundy-800/45 p-6 transition-all duration-200 hover:border-burgundy-500/90 hover:shadow-[0_0_14px_rgba(200,138,143,0.2)] sm:flex-row sm:items-center sm:p-8">
            <div>
              <h3 className="text-lg font-bold text-white">No doctor profiles are available.</h3>
              <p className="mt-1 text-sm text-ivory-300">There are no clinic records connected to this app yet.</p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

export default LandingPage;
