import { rateLimit } from 'express-rate-limit';
import { ZodError } from 'zod';

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    Object.assign(this, { status, code });
  }
}

export const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
export const missing = (message = 'Resource not found') => new ApiError(404, 'NOT_FOUND', message);

export function handleError(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof ZodError) {
    return res.status(400).json({ success: false, error: {
      code: 'VALIDATION', message: error.issues[0]?.message || 'Invalid request',
      details: error.issues.map(({ path, message }) => ({ path, message })),
    } });
  }
  if (error.name === 'CastError') error = missing();
  if (error.code === 11000) error = new ApiError(409, 'CONFLICT', 'This value is already in use');
  if (error.code === 'LIMIT_FILE_SIZE') error = new ApiError(413, 'FILE_TOO_LARGE', 'The file exceeds the upload limit');
  if (error.name === 'MulterError') error = new ApiError(400, 'INVALID_UPLOAD', 'Send one file in the expected field');
  const status = error.status || 500;
  if (status >= 500 && !(error instanceof ApiError)) console.error(error);
  return res.status(status).json({ success: false, error: {
    code: error instanceof ApiError ? error.code : 'REQUEST_FAILED',
    message: status >= 500 && !(error instanceof ApiError) ? 'Something went wrong on the server' : error.message,
  } });
}

export const limit = (windowMs, max) => rateLimit({
  windowMs, limit: max, standardHeaders: 'draft-7', legacyHeaders: false,
  handler: (req, res, next) => next(new ApiError(429, 'RATE_LIMIT', 'Too many requests. Try again shortly.')),
});

export async function list(model, filter, query, fields, searchFields = []) {
  const page = Math.min(10000, Math.max(1, Number.parseInt(query.page) || 1));
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit) || 20));
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 80) : '';
  if (search && searchFields.length) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter = { ...filter, $or: searchFields.map(field => ({ [field]: { $regex: escaped, $options: 'i' } })) };
  }
  const sort = { oldest: 'createdAt _id', title: 'title _id' }[query.sort] || '-updatedAt -_id';
  const [items, total] = await Promise.all([
    model.find(filter).select(fields).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    model.countDocuments(filter),
  ]);
  return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
}
