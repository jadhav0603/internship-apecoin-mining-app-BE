import { v2 as cloudinary } from 'cloudinary';
import type { RequestHandler } from 'express';
import multer from 'multer';
import User from '../models/User.js';

// ─── Cloudinary Configuration ─────────────────────────────────────────────────
cloudinary.config({
  cloud_name: 'dvamyyoox',
  api_key: '547974546551722',
  api_secret: process.env.CLOUDINARY_API_SECRET ?? '-e8hkAv1GEIOJwlKpNe661TsWDg',
  secure: true,
});

// ─── Multer: in-memory storage (no disk writes) ───────────────────────────────
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB max
  },
  fileFilter: (_req, file, cb) => {
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG, PNG, WebP and GIF images are allowed.'));
    }
  },
});

/** Upload buffer to Cloudinary, returns secure URL */
const uploadToCloudinary = (
  buffer: Buffer,
  fileName: string
): Promise<string> =>
  new Promise((resolve, reject) => {
    const publicId = `apecoin/avatars/${Date.now()}_${fileName.replace(/\s+/g, '_')}`;

    cloudinary.uploader
      .upload_stream(
        {
          public_id: publicId,
          overwrite: true,
          resource_type: 'image',
          transformation: [
            // Resize + crop to a square for consistent avatars
            { width: 400, height: 400, crop: 'fill', gravity: 'face' },
            // Compress quality
            { quality: 'auto:good', fetch_format: 'auto' },
          ],
        },
        (error, result) => {
          if (error || !result) {
            reject(error ?? new Error('Cloudinary upload failed'));
            return;
          }
          resolve(result.secure_url);
        }
      )
      .end(buffer);
  });

/**
 * PUT /api/users/update-profile-image
 * Accepts multipart/form-data with field name "image"
 * Auth required (authMiddleware must be applied at route level)
 */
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

    // Upload to Cloudinary
    const imageUrl = await uploadToCloudinary(file.buffer, file.originalname);

    // Update user document — set both imageUrl and photoURL for backwards compat
    const updatedUser = await User.findOneAndUpdate(
      { email },
      {
        $set: {
          imageUrl,
          photoURL: imageUrl,
          updatedAt: new Date(),
        },
      },
      { new: true, returnDocument: 'after' }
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
