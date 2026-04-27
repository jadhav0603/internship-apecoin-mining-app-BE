import express from 'express';
import admin from '../config/firebase.js';
import authMiddleware from '../middleware/authMiddleware.js';
import User from '../models/User.js';
import Mining from '../models/Mining.js';
import DailyReward from '../models/DailyReward.js';
import ReferralReward from '../models/ReferralReward.js';
import Withdraw from '../models/Withdraw.js';
import Ticket from '../models/Ticket.js';
import UserReward from '../models/UserReward.js';
import { syncFirebaseUser } from '../services/userSyncService.js';
import { getWalletBalanceSummary } from '../services/walletService.js';
import { upload, updateProfileImage } from '../controllers/uploadController.js';

const router = express.Router();
const normalizeEmail = (email: string) => email.trim().toLowerCase();
const userProjection =
  'uid email displayName name photoURL imageUrl plan lastLogin createdAt referredBy referralEarnings referralCount wallet accountType status usdBalance';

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
      const walletSummary = await getWalletBalanceSummary(user.email);
      return res.json({
        ...user,
        ...walletSummary,
      });
    }

    const syncedUser = await syncFirebaseUser({
      uid,
      email,
      displayName: req.user?.name,
      photoURL: req.user?.picture,
    });

    const walletSummary = await getWalletBalanceSummary(syncedUser.email);

    res.json({
      uid: syncedUser.uid,
      email: syncedUser.email,
      displayName: syncedUser.displayName,
      name: syncedUser.name,
      photoURL: syncedUser.photoURL,
      imageUrl: syncedUser.imageUrl,
      plan: syncedUser.plan,
      referredBy: syncedUser.referredBy ?? null,
      referralEarnings: syncedUser.referralEarnings ?? 0,
      referralCount: syncedUser.referralCount ?? 0,
      lastLogin: syncedUser.lastLogin,
      createdAt: syncedUser.createdAt,
      wallet: syncedUser.wallet,
      accountType: syncedUser.accountType,
      status: syncedUser.status,
      usdBalance: syncedUser.usdBalance ?? 0,
      ...walletSummary,
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

// PUT /api/users/update-profile-image
// Multer middleware runs first (parses multipart), then auth, then controller
router.put(
  '/update-profile-image',
  authMiddleware,
  upload.single('image'),
  updateProfileImage
);

router.put('/update-profile', authMiddleware, async (req, res) => {
  try {
    const uid = req.user?.uid;
    const { name } = req.body;

    if (!uid) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const updateData: any = {};
    if (name !== undefined) {
      updateData.name = name;
      updateData.displayName = name; // Sync both for consistency
    }

    const user = await User.findOneAndUpdate(
      { uid },
      { $set: updateData },
      { new: true, runValidators: true }
    ).select(userProjection);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    console.error('[userRoutes] update-profile error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.delete('/me', authMiddleware, async (req, res) => {
  try {
    const uid = req.user?.uid;
    const email = req.user?.email ? normalizeEmail(req.user.email) : null;

    if (!uid || !email) {
      return res.status(400).json({ message: 'Authenticated user details are required' });
    }

    await Promise.all([
      User.deleteOne({ uid }),
      Mining.deleteOne({ email }),
      DailyReward.deleteMany({ email }),
      ReferralReward.deleteMany({
        $or: [{ referrer: email }, { invitee: email }],
      }),
      Withdraw.deleteMany({
        $or: [{ userId: uid }, { email }],
      }),
      Ticket.deleteMany({ userId: uid }),
      UserReward.deleteOne({ userId: uid }),
    ]);

    try {
      await admin.auth().deleteUser(uid);
    } catch (firebaseError: any) {
      if (firebaseError?.code !== 'auth/user-not-found') {
        throw firebaseError;
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Account deleted successfully',
    });
  } catch (error) {
    console.error('[userRoutes] delete-account error:', error);
    return res.status(500).json({ message: 'Server error while deleting account' });
  }
});

export default router;
