import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from './auth.js';
import { list, missing, ok } from './http.js';
import { Quiz, User } from './models.js';

export function adminRoutes(arena) {
  const router = Router();
  router.use(requireRole('ADMIN'));
  router.get('/users', async (req, res) => ok(res, await list(User, {}, req.query, 'name email role active', ['name', 'email'])));
  router.get('/quizzes', async (req, res) => ok(res, await list(Quiz, {}, req.query, 'title subject visibility owner', ['title', 'subject'])));
  router.get('/metrics', (req, res) => ok(res, arena.metrics()));
  router.patch('/users/:id', async (req, res) => {
    const data = z.object({ active: z.boolean() }).parse(req.body);
    const user = await User.findOneAndUpdate({ _id: req.params.id, role: 'HOST' },
      { $set: data, $inc: { sessionVersion: 1 } }, { new: true }).select('name email role active');
    if (!user) throw missing('Host account not found');
    ok(res, user);
  });
  router.patch('/quizzes/:id', async (req, res) => {
    const data = z.object({ visibility: z.literal('private') }).parse(req.body);
    const quiz = await Quiz.findByIdAndUpdate(req.params.id, { $set: data }, { new: true }).select('title subject visibility');
    if (!quiz) throw missing('Quiz not found');
    ok(res, quiz);
  });
  return router;
}
