import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import { syncFirebaseUser } from '../services/userSyncService.js';

const router = express.Router();

router.get('/me', authMiddleware, async (req, res) => {
  try {
    const uid = req.user?.uid;
    const email = req.user?.email;

    if (!uid || !email) {
      return res.status(400).json({ message: 'Authenticated user email is required' });
    }

    const user = await syncFirebaseUser({
      uid,
      email,
      displayName: req.user?.name,
      photoURL: req.user?.picture,
    });

    res.json(user);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
