import express from 'express';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import cors from 'cors';
import { db } from './db.js';
import { QueueEngine } from './queueEngine.js';

const app = express();
const httpServer = createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

app.use(cors());
app.use(express.json());

// Broadcast queue changes to clients subscribed to this doctor's queue.
export const broadcastQueueUpdate = (queueId: string) => {
  const snapshot = QueueEngine.getQueueSnapshot(queueId);
  if (!snapshot) return;

  // Broadcast to all clients viewing this queue
  io.to(`queue:${queueId}`).emit('queue:updated', snapshot);

  // Check turn approaching alerts (e.g. patients with patientsAhead <= 1)
  snapshot.entries.forEach(entry => {
    if (entry.status === 'WAITING') {
      const patientSnapshot = QueueEngine.getQueueSnapshot(queueId, entry.token);
      if (patientSnapshot && patientSnapshot.patientEntry) {
        if (patientSnapshot.patientEntry.patientsAhead <= 1) {
          io.to(`patient:${entry.token}`).emit('queue:turn-approaching', {
            token: entry.token,
            patientsAhead: patientSnapshot.patientEntry.patientsAhead,
            etaMinutes: patientSnapshot.patientEntry.etaMinutes,
            message: patientSnapshot.patientEntry.patientsAhead === 0 
              ? 'Your turn is next! Please proceed to the consultation room.'
              : 'There is only 1 patient ahead of you. Please be near the waiting area.'
          });
        }
      }
    }
  });
};

/* ========================================================
   REST API Endpoints (/api/v1)
   ======================================================== */

// 1. Doctors list
app.get('/api/v1/doctors', (req, res) => {
  const doctors = Array.from(db.doctors.values());
  const clinics = Array.from(db.clinics.values());
  res.json({
    success: true,
    data: doctors.map(d => ({
      ...d,
      clinic: clinics.find(c => c.id === d.clinicId)
    }))
  });
});

// 2. Doctor Availability Slots & Remaining count
app.get('/api/v1/doctors/:doctorId/availability', (req, res) => {
  const { doctorId } = req.params;
  const doctor = db.doctors.get(doctorId);
  if (!doctor) {
    return res.status(404).json({ success: false, error: 'Doctor not found' });
  }

  const slots = Array.from(db.slots.values()).filter(s => s.doctorId === doctorId);
  const queue = Array.from(db.queues.values()).find(q => q.doctorId === doctorId);

  res.json({
    success: true,
    data: {
      doctor,
      queueId: queue?.id,
      slots: slots.map(s => ({
        ...s,
        remainingSlots: Math.max(0, s.capacity - s.bookedCount)
      }))
    }
  });
});

// 3. Create Booking (Atomic Reservation + Token Generation)
app.post('/api/v1/bookings', (req, res) => {
  const { slotId, doctorId, patientName, patientPhone, patientId } = req.body;

  if (!slotId || !doctorId || !patientName || !patientPhone) {
    return res.status(400).json({ success: false, error: 'Missing required booking fields' });
  }

  const result = QueueEngine.createBooking(slotId, doctorId, patientName, patientPhone, patientId);
  if (!result.success) {
    return res.status(400).json(result);
  }

  // Broadcast update to queue
  if (result.booking?.queueId) {
    broadcastQueueUpdate(result.booking.queueId);
  }

  res.status(201).json(result);
});

// 4. Get Queue Snapshot & ETA calculation for patient or staff
app.get('/api/v1/queues/:queueId', (req, res) => {
  const { queueId } = req.params;
  const token = req.query.token as string | undefined;

  const snapshot = QueueEngine.getQueueSnapshot(queueId, token);
  if (!snapshot) {
    return res.status(404).json({ success: false, error: 'Queue not found' });
  }

  res.json({ success: true, data: snapshot });
});

// 5. Call Next Patient
app.post('/api/v1/queues/:queueId/call-next', (req, res) => {
  const { queueId } = req.params;
  const result = QueueEngine.callNext(queueId);

  if (!result.success) {
    return res.status(400).json(result);
  }

  broadcastQueueUpdate(queueId);
  io.to(`queue:${queueId}`).emit('queue:patient-called', result.entry);

  res.json(result);
});

// 6. Complete Consultation
app.post('/api/v1/queues/:queueId/entries/:entryId/complete', (req, res) => {
  const { queueId, entryId } = req.params;
  const result = QueueEngine.complete(queueId, entryId);

  if (!result.success) {
    return res.status(400).json(result);
  }

  broadcastQueueUpdate(queueId);
  res.json(result);
});

// 7. Skip Patient (No-Show)
app.post('/api/v1/queues/:queueId/entries/:entryId/skip', (req, res) => {
  const { queueId, entryId } = req.params;
  const result = QueueEngine.skip(queueId, entryId);

  if (!result.success) {
    return res.status(400).json(result);
  }

  broadcastQueueUpdate(queueId);
  res.json(result);
});

// 8. Start Consultation (In-Progress)
app.post('/api/v1/queues/:queueId/entries/:entryId/start', (req, res) => {
  const { queueId, entryId } = req.params;
  const result = QueueEngine.startConsultation(queueId, entryId);

  if (!result.success) {
    return res.status(400).json(result);
  }

  broadcastQueueUpdate(queueId);
  res.json(result);
});

// 9. Pause / Resume Queue
app.post('/api/v1/queues/:queueId/pause', (req, res) => {
  const { queueId } = req.params;
  const { paused, reason } = req.body;
  const result = QueueEngine.togglePause(queueId, paused, reason);

  if (!result.success) {
    return res.status(400).json(result);
  }

  broadcastQueueUpdate(queueId);
  res.json(result);
});

// 10. Add Walk-in Patient (Receptionist)
app.post('/api/v1/queues/:queueId/walk-ins', (req, res) => {
  const { queueId } = req.params;
  const { patientName, patientPhone } = req.body;

  if (!patientName) {
    return res.status(400).json({ success: false, error: 'Patient name is required' });
  }

  const result = QueueEngine.addWalkIn(queueId, patientName, patientPhone);
  if (!result.success) {
    return res.status(400).json(result);
  }

  broadcastQueueUpdate(queueId);
  res.status(201).json(result);
});

/* ========================================================
   Socket.IO Gateway with scoped rooms (queue:<queueId>)
   ======================================================== */

io.on('connection', (socket) => {
  // Join a specific queue room
  socket.on('queue:join', ({ queueId, token }: { queueId: string; token?: string }) => {
    socket.join(`queue:${queueId}`);
    if (token) {
      socket.join(`patient:${token}`);
    }

    // Immediately send current snapshot for instant hydration on connect/reconnect
    const snapshot = QueueEngine.getQueueSnapshot(queueId, token);
    if (snapshot) {
      socket.emit('queue:snapshot', snapshot);
    }
  });

  socket.on('queue:leave', ({ queueId }: { queueId: string }) => {
    socket.leave(`queue:${queueId}`);
  });

  socket.on('disconnect', () => {
    // Socket disconnected
  });
});

const PORT = process.env.PORT || 5000;
httpServer.listen(PORT, () => {
  console.log(`MediQueue Backend API & Socket.IO server running on port ${PORT}`);
});
