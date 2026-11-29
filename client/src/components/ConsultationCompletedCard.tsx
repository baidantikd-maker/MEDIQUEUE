import React from 'react';
import { CheckCircle } from 'lucide-react';
import { QueueEntry } from '../types/queue';

interface ConsultationCompletedCardProps {
  entry: QueueEntry;
}

export const ConsultationCompletedCard: React.FC<ConsultationCompletedCardProps> = ({ entry }) => {
  if (entry.status !== 'COMPLETED') return null;

  return (
    <section
      aria-live="polite"
      className="mx-auto w-full max-w-2xl rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-6 text-center shadow-sm"
    >
      <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
        <CheckCircle className="h-8 w-8" />
      </div>
      <h2 className="text-xl font-extrabold text-emerald-950">Congratulations, {entry.patientName}!</h2>
      <p className="mt-2 text-sm text-emerald-900">
        Your consultation is complete. Thank you for visiting us.
      </p>
      <p className="mt-2 text-xs font-semibold text-emerald-700">Token {entry.token} · Consultation completed</p>
    </section>
  );
};
