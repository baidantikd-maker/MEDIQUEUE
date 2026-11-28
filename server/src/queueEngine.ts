import { db } from './db.js';
import { Queue, QueueEntry, QueueSnapshot, EntryStatus } from './types.js';

export class QueueEngine {
  /**
   * Calculate baseline ETA according to MediQueue PRD/TRD:
   * ETA = Patients Ahead × Average Consultation Duration
   */
  static calculateETA(patientsAhead: number, avgConsultationMinutes: number): { etaMinutes: number; estimatedTime: string } {
    const etaMinutes = Math.max(0, patientsAhead * avgConsultationMinutes);
    const estimatedDate = new Date(Date.now() + etaMinutes * 60000);
    const estimatedTime = estimatedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return { etaMinutes, estimatedTime };
  }

  /**
   * Recalculate positions and generate live queue snapshot
   */
  static getQueueSnapshot(queueId: string, patientTokenOrId?: string): QueueSnapshot | null {
    const queue = db.queues.get(queueId);
    if (!queue) return null;

    const doctor = db.doctors.get(queue.doctorId);
    const clinic = doctor ? db.clinics.get(doctor.clinicId) : null;
    if (!doctor || !clinic) return null;

    // Find currently active consultation
    const currentServing = queue.entries.find(e => e.status === 'CALLED' || e.status === 'IN_PROGRESS') || null;

    // Ordered waiting entries
    const waitingEntries = queue.entries.filter(e => e.status === 'WAITING');

    let patientEntryInfo: QueueSnapshot['patientEntry'] = undefined;

    if (patientTokenOrId) {
      const targetEntry = queue.entries.find(e => e.token === patientTokenOrId || e.id === patientTokenOrId || e.patientId === patientTokenOrId);
      if (targetEntry) {
        if (targetEntry.status === 'WAITING') {
          // Calculate patients ahead
          const indexInWaiting = waitingEntries.findIndex(e => e.id === targetEntry.id);
          // If another patient is currently being served, they are ahead of waiting patients
          const activeAhead = currentServing ? 1 : 0;
          const patientsAhead = Math.max(0, indexInWaiting + activeAhead);
          const { etaMinutes, estimatedTime } = this.calculateETA(patientsAhead, doctor.avgConsultationMinutes);

          patientEntryInfo = {
            token: targetEntry.token,
            status: targetEntry.status,
            position: indexInWaiting + 1,
            patientsAhead,
            etaMinutes,
            estimatedTime
          };
        } else {
          // Already called or in-progress
          patientEntryInfo = {
            token: targetEntry.token,
            status: targetEntry.status,
            position: targetEntry.status === 'CALLED' || targetEntry.status === 'IN_PROGRESS' ? 0 : -1,
            patientsAhead: 0,
            etaMinutes: 0,
            estimatedTime: 'Now'
          };
        }
      }
    }

    return {
      queueId: queue.id,
      status: queue.status,
      version: queue.version,
      doctor: {
        id: doctor.id,
        name: doctor.name,
        specialization: doctor.specialization,
        avgConsultationMinutes: doctor.avgConsultationMinutes,
        roomNumber: doctor.roomNumber
      },
      clinic: {
        id: clinic.id,
        name: clinic.name,
        address: clinic.address
      },
      currentServing,
      waitingCount: waitingEntries.length,
      entries: queue.entries,
      patientEntry: patientEntryInfo
    };
  }

  /**
   * Call next patient
   */
  static callNext(queueId: string): { success: boolean; entry?: QueueEntry; error?: string } {
    const queue = db.queues.get(queueId);
    if (!queue) return { success: false, error: 'Queue not found' };
    if (queue.status === 'PAUSED') return { success: false, error: 'Queue is currently paused' };

    // If there is an existing CALLED or IN_PROGRESS patient, automatically complete them or verify
    const current = queue.entries.find(e => e.status === 'CALLED' || e.status === 'IN_PROGRESS');
    if (current) {
      current.status = 'COMPLETED';
      current.completedAt = new Date().toISOString();
    }

    // Pick first WAITING patient
    const nextEntry = queue.entries.find(e => e.status === 'WAITING');
    if (!nextEntry) {
      queue.currentEntryId = undefined;
      queue.version++;
      queue.updatedAt = new Date().toISOString();
      return { success: false, error: 'No waiting patients in queue' };
    }

    nextEntry.status = 'CALLED';
    nextEntry.calledAt = new Date().toISOString();
    queue.currentEntryId = nextEntry.id;
    queue.version++;
    queue.updatedAt = new Date().toISOString();

    return { success: true, entry: nextEntry };
  }

  /**
   * Start consultation (transition from CALLED to IN_PROGRESS)
   */
  static startConsultation(queueId: string, entryId: string): { success: boolean; error?: string } {
    const queue = db.queues.get(queueId);
    if (!queue) return { success: false, error: 'Queue not found' };
    const entry = queue.entries.find(e => e.id === entryId);
    if (!entry) return { success: false, error: 'Queue entry not found' };

    entry.status = 'IN_PROGRESS';
    queue.version++;
    queue.updatedAt = new Date().toISOString();
    return { success: true };
  }

  /**
   * Mark consultation complete
   */
  static complete(queueId: string, entryId: string): { success: boolean; error?: string } {
    const queue = db.queues.get(queueId);
    if (!queue) return { success: false, error: 'Queue not found' };

    const entry = queue.entries.find(e => e.id === entryId);
    if (!entry) return { success: false, error: 'Queue entry not found' };

    entry.status = 'COMPLETED';
    entry.completedAt = new Date().toISOString();
    if (queue.currentEntryId === entryId) {
      queue.currentEntryId = undefined;
    }
    queue.version++;
    queue.updatedAt = new Date().toISOString();

    return { success: true };
  }

  /**
   * Skip / No-show patient
   */
  static skip(queueId: string, entryId: string): { success: boolean; error?: string } {
    const queue = db.queues.get(queueId);
    if (!queue) return { success: false, error: 'Queue not found' };

    const entry = queue.entries.find(e => e.id === entryId);
    if (!entry) return { success: false, error: 'Queue entry not found' };

    entry.status = 'SKIPPED';
    if (queue.currentEntryId === entryId) {
      queue.currentEntryId = undefined;
    }
    queue.version++;
    queue.updatedAt = new Date().toISOString();

    return { success: true };
  }

  /**
   * Pause or Resume queue
   */
  static togglePause(queueId: string, paused: boolean, reason?: string): { success: boolean; queue?: Queue; error?: string } {
    const queue = db.queues.get(queueId);
    if (!queue) return { success: false, error: 'Queue not found' };

    queue.status = paused ? 'PAUSED' : 'ACTIVE';
    queue.pausedReason = paused ? (reason || 'Doctor momentarily away') : undefined;
    queue.version++;
    queue.updatedAt = new Date().toISOString();

    return { success: true, queue };
  }

  /**
   * Add Walk-in token
   */
  static addWalkIn(queueId: string, patientName: string, patientPhone?: string): { success: boolean; entry?: QueueEntry; error?: string } {
    const queue = db.queues.get(queueId);
    if (!queue) return { success: false, error: 'Queue not found' };

    // Generate Walk-in token
    const walkInCount = queue.entries.filter(e => e.entryType === 'WALK_IN').length + 1;
    const token = `W-${String(walkInCount).padStart(3, '0')}`;
    const nextPosition = queue.entries.length + 1;

    const newEntry: QueueEntry = {
      id: `qe-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      queueId: queue.id,
      patientName,
      patientPhone: patientPhone || '',
      token,
      entryType: 'WALK_IN',
      position: nextPosition,
      status: 'WAITING',
      joinedAt: new Date().toISOString()
    };

    queue.entries.push(newEntry);
    queue.version++;
    queue.updatedAt = new Date().toISOString();

    return { success: true, entry: newEntry };
  }

  /**
   * Atomic slot reservation and booked queue entry creation
   */
  static createBooking(slotId: string, doctorId: string, patientName: string, patientPhone: string, patientId?: string): { success: boolean; booking?: any; error?: string } {
    const slot = db.slots.get(slotId);
    if (!slot) return { success: false, error: 'Slot not found' };
    if (slot.status === 'FULL' || slot.bookedCount >= slot.capacity) {
      return { success: false, error: 'Slot is completely full' };
    }

    const queue = Array.from(db.queues.values()).find(q => q.doctorId === doctorId);
    if (!queue) return { success: false, error: 'Active queue not found for this doctor' };

    // Atomic increment
    slot.bookedCount++;
    if (slot.bookedCount >= slot.capacity) {
      slot.status = 'FULL';
    }

    // Generate Booked token
    const bookedCount = queue.entries.filter(e => e.entryType === 'BOOKED').length + 1;
    const token = `A-${String(bookedCount).padStart(3, '0')}`;
    const bookingId = `book-${Date.now()}`;

    const newEntry: QueueEntry = {
      id: `qe-${Date.now()}`,
      queueId: queue.id,
      patientId: patientId || `pat-${Date.now()}`,
      patientName,
      patientPhone,
      bookingId,
      token,
      entryType: 'BOOKED',
      position: queue.entries.length + 1,
      status: 'WAITING',
      joinedAt: new Date().toISOString()
    };

    queue.entries.push(newEntry);
    queue.version++;
    queue.updatedAt = new Date().toISOString();

    const booking = {
      id: bookingId,
      patientId: newEntry.patientId,
      patientName,
      patientPhone,
      doctorId,
      slotId,
      token,
      status: 'CONFIRMED',
      createdAt: new Date().toISOString(),
      queueId: queue.id,
      entry: newEntry
    };

    db.bookings.set(bookingId, booking as any);

    return { success: true, booking };
  }
}
