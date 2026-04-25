import admin from '../config/firebase.js';
import type { NextFunction, Request, Response } from 'express';

const authMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = req.headers.authorization?.split('Bearer ')[1];

    if (!token) {
      console.warn(`[auth] Missing bearer token for ${req.method} ${req.originalUrl}`);
      return res.status(401).json({ message: 'No token provided' });
    }

    const decoded = await admin.auth().verifyIdToken(token);
    req.user = decoded;
    console.log(
      `[auth] verified token for ${decoded.email ?? 'unknown-email'} (${decoded.uid}) on ${req.method} ${req.originalUrl}`
    );

    next();
  } catch (error) {
    console.error(`[auth] verification failed for ${req.method} ${req.originalUrl}:`, error);
    return res.status(401).json({ message: 'Unauthorized' });
  }
};

export default authMiddleware;
