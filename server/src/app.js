import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { z } from 'zod';
import { authRouter, requireRole } from './auth.js';
import { ownQuiz, quizRouter, libraryRouter } from './quizzes.js';
import { handleError, limit, missing, ok } from './http.js';
import { permittedOrigin } from './realtime/socket.js';
import { reportRouter } from './reports.js';
import { aiRouter } from './ai.js';
import { uploadRouter } from './uploads.js';
import { adminRoutes } from './admin.js';

const pin = z.string().regex(/^\d{6}$/, 'Enter a six-digit game PIN');
const quizId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid quiz ID');

export function appFor(arena) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: { directives: {
    imgSrc: ["'self'", 'data:', 'https:', 'http:'],
    upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
  } } }));
  app.use(cors((req, cb) => cb(null, { origin: permittedOrigin(req.headers.origin, req.headers.host) })));
  app.use(express.json({ limit: '300kb' }));
  const api = express.Router();
  api.use(limit(60_000, 1200));
  api.get('/health', (req, res) => ok(res, { status: 'ready' }));
  api.use('/auth', authRouter);
  api.use('/quizzes', quizRouter);
  api.use('/library', libraryRouter);
  api.use('/ai', aiRouter);
  api.use('/uploads', uploadRouter);
  api.use('/admin', adminRoutes(arena));
  api.post('/games', requireRole('HOST'), async (req, res) => {
    const quiz = await ownQuiz(req.user, quizId.parse(req.body?.quizId));
    ok(res, await arena.launch(req.user._id, quiz.toObject()), 201);
  });
  api.post('/games/:pin/join', limit(60_000, 420), async (req, res) => {
    ok(res, await arena.join(pin.parse(req.params.pin), req.body?.nickname), 201);
  });
  api.use('/games', reportRouter);
  api.use((req, res, next) => next(missing('API endpoint not found')));
  app.use('/api/v1', api);

  const dist = fileURLToPath(new URL('../../client/dist/', import.meta.url));
  if (existsSync(dist + 'index.html')) {
    app.use(express.static(dist));
    app.get(/.*/, (req, res) => res.sendFile(dist + 'index.html'));
  }
  app.use(handleError);
  return app;
}
