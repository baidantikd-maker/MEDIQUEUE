import express from 'express';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { db } from './db.js';
import { QueueEngine } from './queueEngine.js';

const cwd = process.cwd();
[
  resolve(cwd, '.env'),
  resolve(cwd, '.env.local'),
  resolve(cwd, 'server', '.env'),
  resolve(cwd, '..', '.env'),
  resolve(cwd, '..', '.env.local')
].forEach((path) => dotenv.config({ path }));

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
   AI Chat Assistant (provider key stays server-side)
   ======================================================== */

type ChatMessage = { role: 'user' | 'assistant'; content: string };

const CHAT_SYSTEM_PROMPT = `You are the MediQueue assistant, a friendly guide for a real-time clinic queue app.
Help users with: finding doctors, checking remaining slots, booking appointments, understanding digital tokens, tracking live queue position and ETA, and using the doctor/receptionist/admin dashboards.
Keep answers short (under 120 words), clear and practical. Use simple bullet points when helpful.
Do not diagnose, prescribe, or give medical advice. For health concerns, advise consulting a qualified doctor; for emergencies, tell them to contact local emergency services immediately.
You do not have access to live queue data, so point users to the Live Queue page for current status.`;

const chatRequests = new Map<string, { count: number; resetAt: number }>();

app.post('/api/v1/chat', async (req, res) => {
  const configuredProvider = (process.env.LLM_PROVIDER || process.env.AI_PROVIDER || '').toLowerCase();
  const anthropicKey = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY || process.env.anthropic_API_KEY;
  const groqKey = process.env.GROQ_API_KEY || process.env.GROQ_AI_API_KEY || process.env.groq_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY || process.env.gemini_API_KEY;
  const openAiKey = process.env.OPENAI_API_KEY || process.env.OPEN_API_KEY;
  const allKeys = [anthropicKey, groqKey, geminiKey, openAiKey];
  const mislabeledAnthropicKey = allKeys.find((key) => key?.startsWith('sk-ant-'));
  const mislabeledGroqKey = allKeys.find((key) => key?.startsWith('gsk_'));
  const mislabeledOpenAiKey = allKeys.find((key) => key?.startsWith('sk-') && !key.startsWith('sk-ant-'));

  let provider: 'claude' | 'groq' | 'gemini' | 'openai';
  if (['claude', 'anthropic', 'groq', 'gemini', 'google', 'openai'].includes(configuredProvider)) {
    provider = configuredProvider === 'google'
      ? 'gemini'
      : configuredProvider === 'anthropic'
        ? 'claude'
        : configuredProvider as 'claude' | 'groq' | 'gemini' | 'openai';
  } else if (anthropicKey || mislabeledAnthropicKey) {
    provider = 'claude';
  } else if (groqKey || mislabeledGroqKey) {
    provider = 'groq';
  } else if (openAiKey || mislabeledOpenAiKey) {
    provider = 'openai';
  } else if (geminiKey) {
    provider = 'gemini';
  } else {
    provider = 'openai';
  }

  const apiKey = provider === 'claude'
    ? anthropicKey || mislabeledAnthropicKey
    : provider === 'groq'
      ? groqKey || mislabeledGroqKey
      : provider === 'gemini'
        ? geminiKey
        : openAiKey || mislabeledOpenAiKey;

  if (!apiKey) {
    return res.status(503).json({
      success: false,
      error: 'AI chat is not configured yet. Ask the administrator to set ANTHROPIC_API_KEY, GROQ_API_KEY, GEMINI_API_KEY or OPENAI_API_KEY on the server.'
    });
  }

  const incoming = req.body?.messages;
  if (!Array.isArray(incoming) || incoming.length === 0 || incoming.length > 20) {
    return res.status(400).json({ success: false, error: 'Invalid chat history.' });
  }

  const messages: ChatMessage[] = [];
  for (const item of incoming) {
    if (
      !item ||
      (item.role !== 'user' && item.role !== 'assistant') ||
      typeof item.content !== 'string' ||
      item.content.trim().length === 0 ||
      item.content.length > 4000
    ) {
      return res.status(400).json({ success: false, error: 'Invalid chat message.' });
    }
    messages.push({ role: item.role, content: item.content.trim().slice(0, 4000) });
  }

  const clientId = req.ip || 'unknown';
  const now = Date.now();
  let bucket = chatRequests.get(clientId);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + 60_000 };
    chatRequests.set(clientId, bucket);
  }
  if (bucket.count >= 20) {
    return res.status(429).json({ success: false, error: 'Too many messages. Please wait a minute and try again.' });
  }
  bucket.count += 1;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 40_000);
  let errorMessage = 'The AI service is unavailable right now. Please try again.';

  try {
    let reply: string | undefined;

    if (provider === 'claude') {
      const model = process.env.CLAUDE_MODEL || process.env.ANTHROPIC_MODEL || process.env.LLM_MODEL || 'claude-sonnet-5-5';
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': process.env.ANTHROPIC_API_VERSION || '2023-06-01'
        },
        body: JSON.stringify({
          model,
          system: CHAT_SYSTEM_PROMPT,
          messages,
          max_tokens: 300,
          temperature: 0.4
        }),
        signal: controller.signal
      });

      const payload = await response.json() as {
        content?: { type?: string; text?: string }[];
        error?: { message?: string };
      };

      if (!response.ok) {
        console.error('Claude chat request failed:', response.status, payload.error?.message);
        if (response.status === 401 || response.status === 403) {
          errorMessage = 'The Claude API key is invalid. Check it in the Anthropic console.';
        } else if (response.status === 404) {
          errorMessage = 'The Claude model is unavailable. Ask the administrator to check CLAUDE_MODEL.';
        } else if (response.status === 429) {
          errorMessage = 'Claude rate limit reached. Please wait a minute and try again.';
        } else if (response.status === 529) {
          errorMessage = 'Claude is busy right now. Please try again in a moment.';
        }
        throw new Error(errorMessage);
      }

      reply = payload.content
        ?.filter((part) => part.type === 'text')
        .map((part) => part.text || '')
        .join('')
        .trim();
    } else if (provider === 'gemini') {
      const model = process.env.GEMINI_MODEL || process.env.LLM_MODEL || 'gemini-3.7-flash';
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: CHAT_SYSTEM_PROMPT }] },
            contents: messages.map((message) => ({
              role: message.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: message.content }]
            })),
            generationConfig: { temperature: 0.4, maxOutputTokens: 300 }
          }),
          signal: controller.signal
        }
      );

      const payload = await response.json() as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
        error?: { message?: string };
      };

      if (!response.ok) {
        console.error('Gemini chat request failed:', response.status, payload.error?.message);
        if (response.status === 401 || response.status === 403) {
          errorMessage = 'The Gemini API key is invalid or not allowed. Check it in Google AI Studio.';
        } else if (response.status === 404) {
          errorMessage = 'The Gemini model is unavailable. Ask the administrator to check GEMINI_MODEL.';
        } else if (response.status === 429) {
          errorMessage = 'Gemini rate limit reached. Please wait a minute and try again.';
        } else if (response.status === 503) {
          errorMessage = 'Gemini is busy right now. Please try again in a moment.';
        }
        throw new Error(errorMessage);
      }

      reply = payload.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim();
    } else {
      const isGroq = provider === 'groq';
      const endpoint = isGroq
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
      const model = isGroq
        ? process.env.GROQ_MODEL || process.env.LLM_MODEL || 'openai/gpt-oss-20b'
        : process.env.OPENAI_MODEL || 'gpt-4o-mini';

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: CHAT_SYSTEM_PROMPT }, ...messages],
          temperature: 0.4,
          max_completion_tokens: 300
        }),
        signal: controller.signal
      });

      const payload = await response.json() as {
        choices?: { message?: { content?: string } }[];
        error?: { message?: string };
      };

      if (!response.ok) {
        console.error(`${isGroq ? 'Groq' : 'OpenAI'} chat request failed:`, response.status, payload.error?.message);
        if (isGroq) {
          if (response.status === 401 || response.status === 403) {
            errorMessage = 'The Groq API key is invalid. Check it in the Groq console.';
          } else if (response.status === 429) {
            errorMessage = 'Groq rate limit reached. Please wait a minute and try again.';
          } else if (response.status === 400) {
            errorMessage = 'Groq rejected the request. Ask the administrator to check GROQ_MODEL.';
          } else if (response.status === 503) {
            errorMessage = 'Groq is busy right now. Please try again in a moment.';
          }
        } else if (response.status === 429) {
          errorMessage = 'The OpenAI account has no credits left or is rate-limited. Ask the administrator to check billing.';
        } else if (response.status === 401 || response.status === 403) {
          errorMessage = 'The OpenAI API key is invalid. Check it in the OpenAI dashboard.';
        }
        throw new Error(errorMessage);
      }

      reply = payload.choices?.[0]?.message?.content?.trim();
    }

    if (!reply) {
      return res.status(502).json({ success: false, error: 'The AI returned an empty response. Please try again.' });
    }

    res.json({ success: true, data: { reply } });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'AbortError';
    console.error('AI chat error:', timedOut ? 'request timed out' : error instanceof Error ? error.message : 'unknown error');
    res.status(502).json({
      success: false,
      error: timedOut ? 'The AI took too long to respond. Please try again.' : errorMessage
    });
  } finally {
    clearTimeout(timeout);
  }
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
