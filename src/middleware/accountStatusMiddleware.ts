import type { NextFunction, Request, Response } from 'express';
import User from '../models/User.js';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const accountStatusMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const uid = req.user?.uid;
    const email = req.user?.email ? normalizeEmail(req.user.email) : undefined;

    if (!uid && !email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const filter: Record<string, unknown> = uid && email
      ? { $or: [{ uid }, { email }] }
      : uid
        ? { uid }
        : { email: email as string };

    const user = await User.findOne(filter)
      .select('status bannedReason deleteReason')
      .lean();

    if (!user) {
      return next();
    }

    if (user.status === 'banned') {
      return res.status(403).json({
        code: 'ACCOUNT_BANNED',
        message: 'This account has been banned.',
        reason: user.bannedReason ?? null,
      });
    }

    if (user.status === 'deleted') {
      return res.status(403).json({
        code: 'ACCOUNT_DELETED',
        message: 'This account has been deleted.',
        reason: user.deleteReason ?? null,
      });
    }

    return next();
  } catch (error) {
    return res.status(500).json({ message: 'Server error' });
  }
};

export default accountStatusMiddleware;
