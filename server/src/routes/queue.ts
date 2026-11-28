import { Router } from 'express';
import { SupabaseStore } from '../repositories/supabaseStore.js';
import { AuthenticatedRequest, optionalAuth, requireAuth } from '../lib/auth.js';

export function createQueueRouter(broadcastQueueUpdate: (queueId: string, calledEntry?: any) => Promise<void> | void) {
  const router = Router();

  // Full bootstrap state for frontend QueueContext
  router.get('/bootstrap', async (_req, res, next) => {
    try {
      const data = await SupabaseStore.getBootstrapData();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  // Doctors list
  router.get('/doctors', async (_req, res, next) => {
    try {
      const doctors = await SupabaseStore.listDoctors();
      res.json({
        success: true,
        data: doctors.map((d) => ({
          ...d,
          clinicName: d.clinic,
          clinic: {
            id: d.id,
            name: d.clinic,
            address: [d.city, d.state].filter(Boolean).join(', '),
            phone: d.phone,
          },
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Doctor availability slots & queueId
  router.get('/doctors/:doctorId/availability', async (req, res, next) => {
    try {
      const availability = await SupabaseStore.getDoctorAvailability(req.params.doctorId);
      if (!availability) {
        return res.status(404).json({ success: false, error: 'Doctor not found' });
      }
      res.json({ success: true, data: availability });
    } catch (err) {
      next(err);
    }
  });

  // Update doctor average consultation time (recalculates ETAs)
  router.patch('/doctors/:doctorId/avg-time', async (req, res, next) => {
    try {
      const minutes = Number(req.body?.minutes);
      if (!Number.isFinite(minutes) || minutes < 1) {
        return res.status(400).json({ success: false, error: 'Valid minutes value is required.' });
      }
      const doctor = await SupabaseStore.updateDoctorAvgTime(req.params.doctorId, minutes);
      if (!doctor) {
        return res.status(404).json({ success: false, error: 'Doctor not found' });
      }
      if (doctor.queueId) {
        await broadcastQueueUpdate(doctor.queueId);
      }
      res.json({ success: true, data: doctor });
    } catch (err) {
      next(err);
    }
  });

  // Create new availability slot for a doctor
  router.post('/doctors/:doctorId/slots', async (req, res, next) => {
    try {
      const { time, period, capacity = 10 } = req.body ?? {};
      if (!time || !['Morning', 'Afternoon', 'Evening'].includes(period)) {
        return res.status(400).json({ success: false, error: 'Time and valid period are required.' });
      }
      const slot = await SupabaseStore.createSlot({
        doctorId: req.params.doctorId,
        time,
        period,
        capacity: Number(capacity) || 10,
      });
      res.status(201).json({ success: true, data: slot });
    } catch (err) {
      next(err);
    }
  });

  // Create booking (atomic slot reservation + token generation)
  router.post('/bookings', optionalAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { slotId, doctorId, patientName, patientPhone, patientId, patientAge, patientGender, reason } = req.body ?? {};
      if (!slotId || !doctorId || !patientName?.trim() || !patientPhone?.trim()) {
        return res.status(400).json({ success: false, error: 'Missing required booking fields' });
      }

      const resolvedPatientId =
        patientId || (req.user?.role === 'PATIENT' ? req.user.sub : null);

      const result = await SupabaseStore.createBooking({
        slotId,
        doctorId,
        patientName,
        patientPhone,
        patientId: resolvedPatientId,
        patientAge,
        patientGender,
        reason,
      });

      if (!result.success) {
        return res.status(400).json(result);
      }

      await broadcastQueueUpdate(result.booking.queueId);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // Authenticated patient's tokens
  router.get('/patients/me/tokens', requireAuth(['PATIENT']), async (req: AuthenticatedRequest, res, next) => {
    try {
      const tokens = await SupabaseStore.listPatientTokens(req.user!.sub);
      res.json({ success: true, data: tokens });
    } catch (err) {
      next(err);
    }
  });

  // Get queue snapshot by queueId or doctorId
  router.get('/queues/:queueId', async (req, res, next) => {
    try {
      const token = req.query.token as string | undefined;
      const snapshot = await SupabaseStore.getQueueSnapshot(req.params.queueId, token);
      if (!snapshot) {
        return res.status(404).json({ success: false, error: 'Queue not found' });
      }
      res.json({ success: true, data: snapshot });
    } catch (err) {
      next(err);
    }
  });

  // Call next patient
  router.post('/queues/:queueId/call-next', async (req, res, next) => {
    try {
      const result = await SupabaseStore.callNext(req.params.queueId);
      if (!result.success) {
        if (result.queueId) await broadcastQueueUpdate(result.queueId);
        return res.status(400).json(result);
      }

      await broadcastQueueUpdate(result.queueId, result.entry);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Complete currently active consultation for a queue/doctor
  router.post('/queues/:queueId/complete-current', async (req, res, next) => {
    try {
      const result = await SupabaseStore.completeEntry(req.params.queueId);
      if (!result.success) {
        return res.status(400).json(result);
      }
      await broadcastQueueUpdate(result.queueId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Start consultation
  router.post('/queues/:queueId/entries/:entryId/start', async (req, res, next) => {
    try {
      const result = await SupabaseStore.startConsultation(req.params.queueId, req.params.entryId);
      if (!result.success) {
        return res.status(400).json(result);
      }
      await broadcastQueueUpdate(result.queueId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Complete consultation for specific entry
  router.post('/queues/:queueId/entries/:entryId/complete', async (req, res, next) => {
    try {
      const result = await SupabaseStore.completeEntry(req.params.queueId, req.params.entryId);
      if (!result.success) {
        return res.status(400).json(result);
      }
      await broadcastQueueUpdate(result.queueId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Skip patient
  router.post('/queues/:queueId/entries/:entryId/skip', async (req, res, next) => {
    try {
      const result = await SupabaseStore.skipEntry(req.params.entryId, req.params.queueId);
      if (!result.success) {
        return res.status(400).json(result);
      }
      await broadcastQueueUpdate(result.queueId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Skip entry directly by entryId
  router.post('/entries/:entryId/skip', async (req, res, next) => {
    try {
      const result = await SupabaseStore.skipEntry(req.params.entryId);
      if (!result.success) {
        return res.status(400).json(result);
      }
      await broadcastQueueUpdate(result.queueId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Pause / Resume queue
  router.post('/queues/:queueId/pause', async (req, res, next) => {
    try {
      const { paused, reason } = req.body ?? {};
      const result = await SupabaseStore.togglePause(req.params.queueId, paused, reason);
      if (!result.success) {
        return res.status(400).json(result);
      }
      await broadcastQueueUpdate(result.queueId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Add walk-in patient
  router.post('/queues/:queueId/walk-ins', async (req, res, next) => {
    try {
      const { patientName, patientPhone, patientAge, patientGender, reason, priority } = req.body ?? {};
      if (!patientName?.trim()) {
        return res.status(400).json({ success: false, error: 'Patient name is required' });
      }
      const result = await SupabaseStore.addWalkIn({
        queueIdOrDoctorId: req.params.queueId,
        patientName,
        patientPhone,
        patientAge,
        patientGender,
        reason,
        priority,
      });
      if (!result.success) {
        return res.status(400).json(result);
      }
      await broadcastQueueUpdate(result.queueId);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
