import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import connectDB from './config/db.js';
import mongoose from 'mongoose';

import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import rewardRoutes from './routes/rewards.js';
import miningRoutes from './routes/miningRoutes.js';
import referralRoutes from './routes/referralRoutes.js';
import leaderboardRoutes from './routes/leaderboardRoutes.js';
import ticketRoutes from './routes/ticketRoutes.js';
import transactionRoutes from './routes/transactionRoutes.js';
import withdrawRoutes from './routes/withdrawRoutes.js';
import { ensureGlobalSettings } from './services/ensureGlobalSettings.js';
import { buildLeaderboardSnapshot } from './controllers/leaderboardController.js';

dotenv.config();

const app = express();
const httpServer = http.createServer(app);

// ─── Socket.IO setup ──────────────────────────────────────────────────────────
export const io = new SocketIOServer(httpServer, {
  cors: {
    origin: '*', // tighten in production
    methods: ['GET', 'POST'],
  },
});

io.on('connection', (socket) => {
  console.log('[socket.io] client connected:', socket.id);

  // Client sends its email so we can put it in a room
  socket.on('join_mining_room', (email: string) => {
    if (email) {
      socket.join(`mining:${email}`);
      console.log(`[socket.io] ${socket.id} joined room mining:${email}`);
    }
  });

  // Client joins the shared leaderboard room to receive live updates
  socket.on('join_leaderboard', () => {
    socket.join('leaderboard');
    console.log(`[socket.io] ${socket.id} joined leaderboard room`);
  });

  socket.on('disconnect', () => {
    console.log('[socket.io] client disconnected:', socket.id);
  });
});

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use((req, _res, next) => {
  const bodyKeys =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? Object.keys(req.body as Record<string, unknown>)
      : [];

  console.log(
    `[http] ${req.method} ${req.originalUrl} | mongoReadyState=${mongoose.connection.readyState} | authHeader=${Boolean(
      req.headers.authorization
    )} | bodyKeys=${bodyKeys.join(',') || 'none'}`
  );
  next();
});

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/user', userRoutes);
app.use('/api/users', userRoutes); // alias for /api/users/update-profile-image
app.use('/api/rewards', rewardRoutes);
app.use('/api/mining', miningRoutes);
app.use('/api/referral', referralRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/withdraw', withdrawRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/tickets', ticketRoutes);

app.get('/health', (_req, res) => {
  res.status(200).send('API is healthy');
});

app.use((req, res) => {
  console.warn(`[http] route not found: ${req.method} ${req.originalUrl}`);
  res.status(404).json({ message: 'Route not found' });
});

// ─── MongoDB Change Stream (watch Mining collection) ─────────────────────────
const watchMiningCollection = () => {
  try {
    const Mining = mongoose.connection.collection('minings');

    const changeStream = Mining.watch([], { fullDocument: 'updateLookup' });

    changeStream.on('change', async (change: any) => {
      const doc = change.fullDocument;
      if (!doc?.email) return;

      // Emit mining update to that user's room
      io.to(`mining:${doc.email}`).emit('mining_update', doc);
      // console.log(`[changeStream] emitted mining_update to mining:${doc.email}`);

      // Also broadcast leaderboard update to anyone watching the leaderboard
      try {
        const snapshot = await buildLeaderboardSnapshot(20);
        io.to('leaderboard').emit('leaderboard_update', snapshot);
      } catch (err) {
        console.error('[changeStream] failed to build leaderboard snapshot:', err);
      }
    });

    changeStream.on('error', (err) => {
      console.error('[changeStream] error:', err);
    });

    console.log('[changeStream] watching minings collection...');
  } catch (err) {
    console.error('[changeStream] failed to start watch:', err);
  }
};

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = Number(process.env.PORT) || 5000;

const startServer = async () => {
  try {
    await connectDB();
    await ensureGlobalSettings();

    // Start watching AFTER DB is connected
    watchMiningCollection();

    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error('[startup] Backend failed to start:', error);
    process.exit(1);
  }
};

void startServer();
