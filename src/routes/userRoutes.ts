import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import User from '../models/User.js';
import { syncFirebaseUser } from '../services/userSyncService.js';

const router = express.Router();
const normalizeEmail = (email: string) => email.trim().toLowerCase();
const userProjection = 'uid email displayName photoURL plan lastLogin createdAt';

router.get('/me', authMiddleware, async (req, res) => {
  try {
    const uid = req.user?.uid;
    const email = req.user?.email;

    if (!uid || !email) {
      return res.status(400).json({ message: 'Authenticated user email is required' });
    }

    let user = await User.findOne({ uid }).select(userProjection).lean();

    if (!user) {
      user = await User.findOne({ email: normalizeEmail(email) })
        .select(userProjection)
        .lean();
    }

    if (user) {
      return res.json(user);
    }

    const syncedUser = await syncFirebaseUser({
      uid,
      email,
      displayName: req.user?.name,
      photoURL: req.user?.picture,
    });

    res.json({
      uid: syncedUser.uid,
      email: syncedUser.email,
      displayName: syncedUser.displayName,
      photoURL: syncedUser.photoURL,
      plan: syncedUser.plan,
      lastLogin: syncedUser.lastLogin,
      createdAt: syncedUser.createdAt,
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
