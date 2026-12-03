import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { required } from './config.js';
import { User } from './models.js';
import { ApiError, limit, ok } from './http.js';

const email = z.string().trim().email().max(254).transform(value => value.toLowerCase());
const password = z.string().min(8).refine(value => Buffer.byteLength(value) <= 72, 'Use at most 72 password bytes');
const credentials = z.object({ email, password });
const registration = credentials.extend({ name: z.string().trim().min(2).max(60) });
const invalid = () => new ApiError(401, 'UNAUTHORIZED', 'Sign in to continue');
const publicUser = user => ({ id: String(user._id), name: user.name, email: user.email, role: user.role });

function session(user) {
  return {
    token: jwt.sign({ v: user.sessionVersion }, required('JWT_SECRET'), {
      subject: String(user._id), expiresIn: '12h', algorithm: 'HS256',
    }),
    user: publicUser(user),
  };
}

export async function authenticate(token) {
  let claims;
  try {
    claims = jwt.verify(token, required('JWT_SECRET'), { algorithms: ['HS256'] });
  } catch {
    throw invalid();
  }
  const user = await User.findById(claims.sub);
  if (!user?.active || claims.v !== user.sessionVersion) throw invalid();
  return user;
}

export function requireRole(role) {
  return async (req, res, next) => {
    const token = req.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    req.user = await authenticate(token);
    if (role && req.user.role !== role) throw new ApiError(403, 'FORBIDDEN', 'This account does not have access');
    next();
  };
}

export const authRouter = Router();
const authLimit = limit(60_000, 20);
authRouter.post('/register', authLimit, async (req, res) => {
  const data = registration.parse(req.body);
  const passwordHash = await bcrypt.hash(data.password, 12);
  const user = await User.create({ name: data.name, email: data.email, passwordHash });
  ok(res, session(user), 201);
});
authRouter.post('/login', authLimit, async (req, res) => {
  const data = credentials.parse(req.body);
  const user = await User.findOne({ email: data.email }).select('+passwordHash');
  if (!user?.active || !await bcrypt.compare(data.password, user.passwordHash)) {
    throw new ApiError(401, 'INVALID_LOGIN', 'Email or password is incorrect');
  }
  ok(res, session(user));
});
authRouter.get('/me', requireRole(), (req, res) => ok(res, publicUser(req.user)));
authRouter.post('/logout', requireRole(), async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $inc: { sessionVersion: 1 } });
  ok(res, {});
});
