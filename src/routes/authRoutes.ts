import express from 'express';
import type { Request, Response } from 'express';
import admin from '../config/firebase.js';
import User from '../models/User.js';

const router = express.Router();

/**
 * @route POST /api/auth/sync
 * @desc  Sync Firebase user with MongoDB
 */
router.post('/sync', async (req: Request, res: Response): Promise<void> => {
  const { idToken } = req.body;

  if (!idToken) {
    res.status(400).json({ message: 'ID Token is required' });
    return;
  }

  try {
    // Verify Firebase ID Token
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    const { uid, email, name, picture } = decodedToken;

    if (!email) {
       res.status(400).json({ message: 'Email not found in token' });
       return;
    }

    // Find or create user in MongoDB
    let user = await User.findOne({ uid });

    if (user) {
      // Update last login
      user.lastLogin = new Date();
      await user.save();
    } else {
      // Create new user
      user = new User({
        uid,
        email,
        displayName: name,
        photoURL: picture,
      });
      await user.save();
    }

    res.status(200).json({
      message: 'User synced successfully',
      user: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
        usdBalance: user.usdBalance,
      }
    });
  } catch (error) {
    console.error('Error syncing user:', error);
    res.status(401).json({ message: 'Invalid or expired token', error });
  }
});

export default router;
