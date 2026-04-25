import express from 'express';
import type { Request, Response } from 'express';
import admin from '../config/firebase.js';
import { syncFirebaseUser } from '../services/userSyncService.js';

const router = express.Router();

const isMongoDuplicateError = (error: unknown): error is { code: number } =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  typeof (error as { code?: unknown }).code === 'number' &&
  (error as { code: number }).code === 11000;

const isFirebaseAuthError = (
  error: unknown
): error is { code: string; message: string } =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  typeof (error as { code?: unknown }).code === 'string' &&
  (error as { code: string }).code.startsWith('auth/');

/**
 * @route POST /api/auth/sync
 * @desc  Sync Firebase user with MongoDB
 */
router.post('/sync', async (req: Request, res: Response): Promise<void> => {
  const { idToken } = req.body;
  console.log('[auth/sync] request received');

  if (!idToken) {
    console.warn('[auth/sync] missing idToken in request body');
    res.status(400).json({ message: 'ID Token is required' });
    return;
  }

  try {
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    const { uid, email, name, picture } = decodedToken;

    if (!email) {
      console.warn('[auth/sync] decoded token missing email');
      res.status(400).json({ message: 'Email not found in token' });
      return;
    }

    const user = await syncFirebaseUser({
      uid,
      email,
      displayName: name,
      photoURL: picture,
    });

    console.log('[auth/sync] sync completed successfully for:', {
      uid: user.uid,
      email: user.email,
    });

    res.status(200).json({
      message: 'User synced successfully',
      user: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
        referredBy: user.referredBy ?? null,
        referralEarnings: user.referralEarnings ?? 0,
        referralCount: user.referralCount ?? 0,

        // Keep both fields
        usdBalance: user.usdBalance,
        plan: user.plan,
      },
    });
  } catch (error) {
    console.error('[auth/sync] Error syncing user:', error);

    if (isFirebaseAuthError(error)) {
      res.status(401).json({ message: 'Invalid or expired token' });
      return;
    }

    if (isMongoDuplicateError(error)) {
      res.status(409).json({
        message:
          'A conflicting user record already exists. Sign in again to refresh account mapping.',
      });
      return;
    }

    res.status(500).json({ message: 'Failed to sync user with backend' });
  }
});

export default router;
