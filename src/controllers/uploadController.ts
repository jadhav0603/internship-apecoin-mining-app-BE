import type { RequestHandler } from 'express';
import multer from 'multer';
import User from '../models/User.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  uploadImageBuffer,
} from '../services/cloudinaryUploadService.js';

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
      return;
    }

    cb(new Error('Only JPEG, PNG, WebP and GIF images are allowed.'));
  },
});

export const updateProfileImage: RequestHandler = async (req, res) => {
  try {
    const email = req.user?.email ? req.user.email.trim().toLowerCase() : null;

    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const file = req.file;
    if (!file) {
      return res.status(400).json({ message: 'No image file provided.' });
    }

    const imageUrl = await uploadImageBuffer(file.buffer, file.originalname, {
      folder: 'apecoin/avatars',
      transformation: [
        { width: 400, height: 400, crop: 'fill', gravity: 'face' },
        { quality: 'auto:good', fetch_format: 'auto' },
      ],
    });

    const updatedUser = await User.findOneAndUpdate(
      { email },
      {
        $set: {
          imageUrl,
          photoURL: imageUrl,
          updatedAt: new Date(),
        },
      },
      { new: true, returnDocument: 'after' },
    ).select('-__v');

    if (!updatedUser) {
      return res.status(404).json({ message: 'User not found.' });
    }

    return res.status(200).json({
      success: true,
      message: 'Profile image updated successfully.',
      imageUrl,
      user: updatedUser,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Server error during image upload.';
    console.error('[uploadController] updateProfileImage error:', error);
    return res.status(500).json({ message });
  }
};
