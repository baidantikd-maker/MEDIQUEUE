import express, { Request, Response, NextFunction } from 'express';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import cors from 'cors';
import { env } from './config/env.js';
import { SupabaseNotConfiguredError } from './lib/supabase.js';
import { SupabaseStore } from './repositories/supabaseStore.js';
import { authRouter } from './routes/auth.js';
import { createAdminRouter } from './routes/admin.js';
import { createQueueRouter } from './routes/queue.js';
import { chatRouter } from './routes/chat.js';

const app = express();
const httpServer = createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: env.FRONTEND_ORIGIN ? [env.FRONTEND_ORIGIN, 'http://localhost:5173'] : '*',
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
  },
});

app.use(cors());
app.use(express.json());

export const broadcastQueueUpdate = async (queueId: string, calledEntry?: any) => {
  try {
    const snapshot = await SupabaseStore.getQueueSnapshot(queueId);
    if (snapshot) {
      io.to(`queue:${queueId}`).emit('queue:updated', snapshot);

      if (calledEntry) {
        io.to(`queue:${queueId}`).emit('queue:patient-called', calledEntry);
      }

      for (const entry of snapshot.entries) {
        if (entry.status === 'WAITING') {
          const patientSnapshot = await SupabaseStore.getQueueSnapshot(queueId, entry.token);
          if (patientSnapshot?.patientEntry && patientSnapshot.patientEntry.patientsAhead <= 1) {
            io.to(`patient:${entry.token}`).emit('queue:turn-approaching', {
              token: entry.token,
              patientsAhead: patientSnapshot.patientEntry.patientsAhead,
              etaMinutes: patientSnapshot.patientEntry.etaMinutes,
              message:
                patientSnapshot.patientEntry.patientsAhead === 0
                  ? 'Your turn is next! Please proceed to the consultation room.'
                  : 'There is only 1 patient ahead of you. Please be near the waiting area.',
            });
          }
        }
      }
    }

    // Also broadcast global bootstrap refresh for multi-doctor views (WaitingRoomTV, Reception, etc.)
    const bootstrap = await SupabaseStore.getBootstrapData();
    io.emit('queue:bootstrap', bootstrap);
  } catch (err) {
    console.error('Broadcast error:', err);
  }
};

const broadcastBootstrap = async () => {
  try {
    const bootstrap = await SupabaseStore.getBootstrapData();
    io.emit('queue:bootstrap', bootstrap);
  } catch (err) {
    console.error('Bootstrap broadcast error:', err);
  }
};

// Health check
app.get('/api/v1/health', (_req, res) => {
  res.json({
    success: true,
    status: 'ok',
    supabaseConfigured: env.isSupabaseConfigured,
  });
});

// API Routes
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/admin', createAdminRouter(() => void broadcastBootstrap()));
app.use('/api/v1', chatRouter);
app.use('/api/v1', createQueueRouter(broadcastQueueUpdate));

// Global error handler
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof SupabaseNotConfiguredError) {
    return res.status(err.statusCode).json({ success: false, error: err.message });
  }
  const message = err instanceof Error ? err.message : 'Internal server error';
  console.error('[API Error]', err);
  res.status(500).json({ success: false, error: message });
});

// Socket.IO Gateway
io.on('connection', (socket) => {
  socket.on('queue:join', async ({ queueId, token }: { queueId: string; token?: string }) => {
    socket.join(`queue:${queueId}`);
    if (token) {
      socket.join(`patient:${token}`);
    }

    try {
      if (env.isSupabaseConfigured) {
        const snapshot = await SupabaseStore.getQueueSnapshot(queueId, token);
        if (snapshot) {
          socket.emit('queue:snapshot', snapshot);
        }
      }
    } catch (err) {
      console.error('Socket snapshot error:', err);
    }
  });

  socket.on('queue:leave', ({ queueId }: { queueId: string }) => {
    socket.leave(`queue:${queueId}`);
  });
});

httpServer.listen(env.PORT, () => {
  console.log(`MediQueue Backend API & Socket.IO server running on port ${env.PORT}`);
  if (!env.isSupabaseConfigured) {
    console.warn(
      '[MediQueue] Supabase credentials are not configured yet. Update MEDIQUEUE/server/.env with SUPABASE_URL & SUPABASE_SECRET_KEY and run MEDIQUEUE/server/supabase/schema.sql.'
    );
  } else {
    console.log('[MediQueue] Supabase database client initialized.');
  }
});
