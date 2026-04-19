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

  socket.on('disconnect', () => {
    console.log('[socket.io] client disconnected:', socket.id);
  });
});

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/user', userRoutes);
app.use('/api/rewards', rewardRoutes);
app.use('/api/mining', miningRoutes);

app.get('/health', (_req, res) => {
  res.status(200).send('API is healthy');
});

// ─── MongoDB Change Stream (watch Mining collection) ─────────────────────────
const watchMiningCollection = () => {
  try {
    const Mining = mongoose.connection.collection('minings');

    // Change stream picks up any insert/update/replace in the collection
    const changeStream = Mining.watch([], { fullDocument: 'updateLookup' });

    changeStream.on('change', (change: any) => {
      const doc = change.fullDocument;
      if (!doc?.email) return;

      // Emit to the room for that user's email
      io.to(`mining:${doc.email}`).emit('mining_update', doc);
      console.log(`[changeStream] emitted mining_update to mining:${doc.email}`);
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