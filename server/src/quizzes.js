import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { Quiz } from './models.js';
import { requireRole } from './auth.js';
import { list, missing, ok } from './http.js';

export const types = ['MCQ', 'MULTI', 'TRUE_FALSE', 'TYPE_ANSWER', 'POLL'];
const webImage = z.string().max(2048).refine(value => {
  if (!value) return true;
  try { return ['https:', 'http:'].includes(new URL(value).protocol); }
  catch { return false; }
}, 'Use an HTTP or HTTPS image URL').default('');
const id = z.string().regex(/^[\w-]{1,80}$/).default(randomUUID);
const option = z.object({ id, text: z.string().trim().min(1).max(120), isCorrect: z.boolean().default(false) });

export const questionSchema = z.object({
  id, type: z.enum(types), text: z.string().trim().min(1, 'Enter a question').max(300), image: webImage,
  timeLimit: z.number().int().min(5).max(120).default(20),
  multiplier: z.union([z.literal(0), z.literal(1), z.literal(2)]).default(1),
  options: z.array(option).max(4).default([]),
  accepted: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
}).superRefine((question, context) => {
  const { type, options, accepted } = question;
  const issue = (field, message) => context.addIssue({ code: 'custom', path: [field], message });
  if (type === 'TYPE_ANSWER') {
    if (!accepted.length) issue('accepted', 'Enter an accepted answer');
    if (options.length) issue('options', 'Typed questions do not use options');
    return;
  }
  if (new Set(options.map(item => item.id)).size !== options.length) issue('options', 'Option IDs must be unique');
  if (options.length < 2) issue('options', 'Use at least two options');
  const correct = options.filter(item => item.isCorrect).length;
  if (type === 'POLL' && correct) issue('options', 'A poll has no correct answer');
  if (['MCQ', 'TRUE_FALSE'].includes(type) && correct !== 1) issue('options', 'Choose exactly one correct answer');
  if (type === 'MULTI' && correct < 2) issue('options', 'Choose at least two correct answers');
  if (type === 'TRUE_FALSE' && (options.length !== 2 ||
    new Set(options.map(item => item.text.toLowerCase())).size !== 2 ||
    options.some(item => !['true', 'false'].includes(item.text.toLowerCase())))) {
    issue('options', 'Use True and False as the two options');
  }
}).transform(question => question.type === 'POLL' ? { ...question, multiplier: 0 } : question);

export const quizSchema = z.object({
  title: z.string().trim().min(1, 'Enter a quiz title').max(100),
  subject: z.string().trim().max(80).default(''), cover: webImage,
  visibility: z.enum(['private', 'public']).default('private'),
  questions: z.array(questionSchema).max(50).default([]),
}).refine(value => new Set(value.questions.map(question => question.id)).size === value.questions.length,
  { path: ['questions'], message: 'Question IDs must be unique' });

const fields = 'title subject cover visibility questions createdAt updatedAt';
export async function ownQuiz(user, id) {
  const quiz = await Quiz.findOne({ _id: id, owner: user._id });
  if (!quiz) throw missing('Quiz not found');
  return quiz;
}

async function duplicate(req, res, filter) {
  const quiz = await Quiz.findOne({ _id: req.params.id, ...filter }).select(fields).lean();
  if (!quiz) throw missing('Quiz not found');
  const data = quizSchema.parse({ ...quiz, title: `Copy of ${quiz.title}`.slice(0, 100), visibility: 'private' });
  ok(res, await Quiz.create({ ...data, owner: req.user._id }), 201);
}

export const quizRouter = Router();
quizRouter.use(requireRole('HOST'));
quizRouter.get('/', async (req, res) => ok(res, await list(Quiz, { owner: req.user._id }, req.query, fields, ['title', 'subject'])));
quizRouter.post('/', async (req, res) => ok(res, await Quiz.create({ ...quizSchema.parse(req.body), owner: req.user._id }), 201));
quizRouter.get('/:id', async (req, res) => ok(res, await ownQuiz(req.user, req.params.id)));
quizRouter.patch('/:id', async (req, res) => {
  const quiz = await ownQuiz(req.user, req.params.id);
  quiz.set(quizSchema.parse({ ...quiz.toObject(), ...req.body }));
  ok(res, await quiz.save());
});
quizRouter.delete('/:id', async (req, res) => {
  const quiz = await ownQuiz(req.user, req.params.id);
  await quiz.deleteOne();
  ok(res, {});
});
quizRouter.post('/:id/duplicate', (req, res) => duplicate(req, res, { owner: req.user._id }));

export const libraryRouter = Router();
libraryRouter.get('/', async (req, res) => {
  const subject = typeof req.query.subject === 'string' ? req.query.subject.trim().slice(0, 80) : '';
  const rows = await list(Quiz, { visibility: 'public', ...(subject && { subject }) }, req.query, fields, ['title', 'subject']);
  rows.items = rows.items.map(quiz => ({ ...quiz, questions: quiz.questions.map(question => ({
    id: question.id, text: question.text, type: question.type, options: question.options.map(({ id, text }) => ({ id, text })),
  })) }));
  ok(res, rows);
});
libraryRouter.post('/:id/copy', requireRole('HOST'), (req, res) => duplicate(req, res, { visibility: 'public' }));
