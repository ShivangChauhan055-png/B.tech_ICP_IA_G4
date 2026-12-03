import { Router } from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import { requireRole } from './auth.js';
import { ApiError, limit, ok } from './http.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
export const uploadRouter = Router();
uploadRouter.post('/image', requireRole('HOST'), limit(60_000, 12), upload.single('image'), async (req, res) => {
  const file = req.file;
  const signature = file?.buffer.subarray(0, 12).toString('hex') || '';
  const valid = (file?.mimetype === 'image/png' && signature.startsWith('89504e470d0a1a0a')) ||
    (file?.mimetype === 'image/jpeg' && signature.startsWith('ffd8ff')) ||
    (file?.mimetype === 'image/webp' && signature.startsWith('52494646') && signature.endsWith('57454250'));
  if (!valid) throw new ApiError(400, 'IMAGE_REQUIRED', 'Upload a PNG, JPEG or WebP image');
  const configuration = process.env.CLOUDINARY_URL;
  if (!configuration) throw new ApiError(503, 'IMAGES_UNCONFIGURED', 'Configure CLOUDINARY_URL on the server');
  const url = new URL(configuration);
  cloudinary.config({ cloud_name: url.hostname, api_key: decodeURIComponent(url.username),
    api_secret: decodeURIComponent(url.password), secure: true });
  const uploaded = await new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream({ folder: 'relay-quiz', resource_type: 'image', allowed_formats: ['jpg', 'png', 'webp'] },
      (error, result) => error ? reject(new ApiError(502, 'IMAGE_PROVIDER', 'The image provider could not store the file')) : resolve(result)).end(file.buffer);
  });
  ok(res, { url: uploaded.secure_url }, 201);
});
