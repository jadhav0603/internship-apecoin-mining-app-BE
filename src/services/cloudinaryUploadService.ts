import { v2 as cloudinary, type UploadApiOptions } from 'cloudinary';

export const CLOUDINARY_CLOUD_NAME =
  process.env.CLOUDINARY_CLOUD_NAME ?? 'ddiwclsnl';
export const CLOUDINARY_API_KEY =
  process.env.CLOUDINARY_API_KEY ?? '837272137546545';
export const CLOUDINARY_API_SECRET =
  process.env.CLOUDINARY_API_SECRET ?? '5yUgAGOkw7ktwMRZOThyVeVlUnA';

cloudinary.config({
  cloud_name: CLOUDINARY_CLOUD_NAME,
  api_key: CLOUDINARY_API_KEY,
  api_secret: CLOUDINARY_API_SECRET,
  secure: true,
});

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

const sanitizeFileName = (fileName: string) =>
  fileName
    .trim()
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'upload';

export const uploadImageBuffer = (
  buffer: Buffer,
  fileName: string,
  options: Pick<UploadApiOptions, 'folder' | 'transformation'>,
): Promise<string> =>
  new Promise((resolve, reject) => {
    const publicId = `${Date.now()}_${sanitizeFileName(fileName)}`;
    const uploadOptions: UploadApiOptions = {
      public_id: publicId,
      overwrite: true,
      resource_type: 'image',
    };

    if (options.folder) {
      uploadOptions.folder = options.folder;
    }

    if (options.transformation) {
      uploadOptions.transformation = options.transformation;
    }

    cloudinary.uploader
      .upload_stream(
        uploadOptions,
        (error, result) => {
          if (error || !result?.secure_url) {
            reject(error ?? new Error('Cloudinary upload failed.'));
            return;
          }

          resolve(result.secure_url);
        },
      )
      .end(buffer);
  });

export const createSignedUploadParams = (folder: string) => {
  const timestamp = Math.floor(Date.now() / 1000);
  const paramsToSign = {
    folder,
    timestamp,
  };

  const signature = cloudinary.utils.api_sign_request(
    paramsToSign,
    CLOUDINARY_API_SECRET,
  );

  return {
    cloudName: CLOUDINARY_CLOUD_NAME,
    apiKey: CLOUDINARY_API_KEY,
    folder,
    timestamp,
    signature,
  };
};
