import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import userStatusMiddleware from '../middleware/userStatusMiddleware.js';
import User from '../models/User.js';
import Mining from '../models/Mining.js';
import { syncFirebaseUser } from '../services/userSyncService.js';
import { getWalletBalanceSummary } from '../services/walletService.js';
import { upload, updateProfileImage } from '../controllers/uploadController.js';
import { buildTermsState, CURRENT_TERMS_VERSION } from '../utils/terms.js';
import {
  registerUserPushToken,
  unregisterUserPushToken,
} from '../services/pushTokenService.js';

const router = express.Router();
const normalizeEmail = (email: string) => email.trim().toLowerCase();
const userProjection =
  'uid email displayName name photoURL imageUrl plan lastLogin createdAt referredBy referralEarnings referralCount wallet accountType status usdBalance acceptedTerms termsAccepted termsAcceptedAt termsVersion';

const handleDeleteAccount = async (req: express.Request, res: express.Response) => {
  try {
    const uid = typeof req.user?.uid === 'string' ? req.user.uid : null;
    const email = req.user?.email ? normalizeEmail(req.user.email) : null;

    if (!uid && !email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    let user = uid ? await User.findOne({ uid }) : null;

    if (!user && email) {
      user = await User.findOne({ email });
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'User not found',
      });
    }

    if (user.status === 'deleted') {
      return res.status(409).json({
        success: false,
        code: 'ACCOUNT_ALREADY_DELETED',
        message: 'Account is already deleted',
      });
    }

    const deletedAt = new Date();

    user.status = 'deleted';
    user.deletedDate = deletedAt;

    const miningEmail = normalizeEmail(user.email);
    const miningRecords = await Mining.find({
      email: miningEmail,
      isActive: true,
    });

    for (const mining of miningRecords) {
      mining.status = 'withdrawn';
      mining.isActive = false;
      mining.lastUpdated = deletedAt;
      if ('miningEndTime' in (mining as unknown as Record<string, unknown>)) {
        (mining as unknown as { miningEndTime?: Date }).miningEndTime = deletedAt;
      }

      const currentHistory =
        mining.multiplierHistory?.[mining.multiplierHistory.length - 1] || null;

      if (currentHistory && !currentHistory.endTime) {
        currentHistory.endTime = deletedAt;
        currentHistory.duration = Math.max(
          0,
          Math.floor(
            (new Date(currentHistory.endTime).getTime() -
              new Date(currentHistory.startTime).getTime()) /
              1000
          )
        );
      }

      await mining.save();
    }

    await user.save();

    return res.status(200).json({
      success: true,
      code: 'ACCOUNT_DELETED',
      message: 'Account deleted successfully',
    });
  } catch (error) {
    console.error('[deleteAccount] failed:', error);
    return res.status(500).json({ message: 'Server error while deleting account' });
  }
};

const handleReactivateAccount = async (req: express.Request, res: express.Response) => {
  try {
    const uid = typeof req.user?.uid === 'string' ? req.user.uid : null;
    const requestEmail =
      typeof req.body?.email === 'string' && req.body.email.trim().length > 0
        ? normalizeEmail(req.body.email)
        : null;
    const email = requestEmail ?? (req.user?.email ? normalizeEmail(req.user.email) : null);

    if (!uid && !email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    let user = uid ? await User.findOne({ uid }) : null;

    if (!user && email) {
      user = await User.findOne({ email });
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'User not found',
      });
    }

    if (user.status === 'banned') {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_BANNED',
        message: 'This account has been banned.',
        email: user.email,
        reason: user.bannedReason ?? null,
      });
    }

    if (user.status !== 'deleted') {
      return res.status(200).json({
        success: true,
        code: 'ACCOUNT_ACTIVE',
        message: 'Account is already active',
        user: {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          photoURL: user.photoURL,
          plan: user.plan,
          referredBy: user.referredBy ?? null,
          referralEarnings: user.referralEarnings ?? 0,
          referralCount: user.referralCount ?? 0,
          status: user.status,
          ...buildTermsState(user),
        },
      });
    }

    user.status = 'active';
    user.deletedDate = null;
    await user.save();

    return res.status(200).json({
      success: true,
      code: 'ACCOUNT_REACTIVATED',
      message: 'Account reactivated successfully',
      user: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
        plan: user.plan,
        referredBy: user.referredBy ?? null,
        referralEarnings: user.referralEarnings ?? 0,
        referralCount: user.referralCount ?? 0,
        status: user.status,
        ...buildTermsState(user),
      },
    });
  } catch (error) {
    console.error('[reactivateAccount] failed:', error);
    return res.status(500).json({ message: 'Server error while reactivating account' });
  }
};

router.get('/me', authMiddleware, userStatusMiddleware, async (req, res) => {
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
        ...buildTermsState(user),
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
      ...buildTermsState(syncedUser),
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

    res.json({
      ...user.toObject(),
      ...buildTermsState(user),
    });
  } catch (error) {
    console.error('[userRoutes] update-profile error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

const acceptTermsHandler = async (req: express.Request, res: express.Response) => {
  try {
    const uid = req.user?.uid;

    if (!uid) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const acceptedAt = new Date();
    const user = await User.findOneAndUpdate(
      { uid },
      {
        $set: {
          acceptedTerms: true,
          termsAccepted: true,
          termsAcceptedAt: acceptedAt,
          termsVersion: CURRENT_TERMS_VERSION,
        },
      },
      { new: true, runValidators: true }
    ).select(userProjection);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({
      ...user.toObject(),
      ...buildTermsState(user),
      success: true,
    });
  } catch (error) {
    console.error('[userRoutes] accept terms error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

router.patch('/accept-terms', authMiddleware, acceptTermsHandler);
router.put('/terms/accept', authMiddleware, acceptTermsHandler);
router.put('/push-token', authMiddleware, async (req, res) => {
  try {
    const uid = req.user?.uid;
    const email = req.user?.email;
    const token =
      typeof req.body?.token === 'string' ? req.body.token.trim() : '';

    if (!uid || !email) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }

    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'FCM token is required.',
      });
    }

    const user = await registerUserPushToken({ uid, email, token });
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'FCM token registered successfully.',
    });
  } catch (error) {
    console.error('[userRoutes] register push token error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while registering the FCM token.',
    });
  }
});

router.delete('/push-token', authMiddleware, async (req, res) => {
  try {
    const uid = req.user?.uid;
    const email = req.user?.email;
    const token =
      typeof req.body?.token === 'string' ? req.body.token.trim() : '';

    if (!uid || !email) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }

    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'FCM token is required.',
      });
    }

    await unregisterUserPushToken({ uid, email, token });

    return res.status(200).json({
      success: true,
      message: 'FCM token removed successfully.',
    });
  } catch (error) {
    console.error('[userRoutes] unregister push token error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while removing the FCM token.',
    });
  }
});

router.post('/account/reactivate', handleReactivateAccount);
router.post('/account/recover', handleReactivateAccount);
router.delete('/account', authMiddleware, handleDeleteAccount);
router.delete('/me', authMiddleware, handleDeleteAccount);

export default router;
