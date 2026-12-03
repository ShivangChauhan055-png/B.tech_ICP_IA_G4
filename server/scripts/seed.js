import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { required } from '../src/config.js';
import { Game, Player, Quiz, User } from '../src/models.js';
import { quizSchema } from '../src/quizzes.js';

const fixtures = [
  ['Deadlocks and Recovery', 'Operating Systems', 'Which condition involves a cycle of processes waiting on each other?', 'Circular wait', 'Time slicing'],
  ['CPU Scheduling', 'Operating Systems', 'Which policy gives each process a fixed time slice?', 'Round robin', 'First come first served'],
  ['Memory Management', 'Operating Systems', 'What maps a virtual page to a physical frame?', 'Page table', 'Run queue'],
  ['Database Keys', 'Databases', 'Which key uniquely identifies a table row?', 'Primary key', 'Foreign key'],
  ['Internet Foundations', 'Networking', 'Which transport protocol offers reliable ordered delivery?', 'TCP', 'UDP'],
  ['JavaScript Essentials', 'Programming', 'Which method transforms every array element and returns a new array?', 'map', 'push'],
];

function password(name) {
  const value = required(name);
  if (value.length < 12 || Buffer.byteLength(value) > 72) throw new Error(`Set ${name} to 12–72 password bytes`);
  return value;
}
const hostPassword = password('SEED_HOST_PASSWORD');
const adminPassword = password('SEED_ADMIN_PASSWORD');

async function account(email, name, role, secret) {
  const hash = await bcrypt.hash(secret, 12);
  const user = await User.findOneAndUpdate({ email, role },
    { $setOnInsert: { email, name, role, passwordHash: hash } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  return user;
}

await mongoose.connect(required('MONGODB_URI'));
try {
  await Promise.all([Game.init(), Player.init(), Quiz.init(), User.init()]);
  const hosts = [
    await account(process.env.SEED_HOST_EMAIL || 'host1@relay.example', 'Demo Host', 'HOST', hostPassword),
    await account(process.env.SEED_SECOND_HOST_EMAIL || 'host2@relay.example', 'Second Host', 'HOST', hostPassword),
  ];
  await account(process.env.SEED_ADMIN_EMAIL || 'admin@relay.example', 'Demo Administrator', 'ADMIN', adminPassword);
  for (const [index, [title, subject, text, correct, wrong]] of fixtures.entries()) {
    const host = hosts[index % hosts.length];
    const quizData = quizSchema.parse({ title, subject, visibility: index < 3 ? 'public' : 'private',
      questions: [{ type: 'MCQ', text, options: [{ text: correct, isCorrect: true }, { text: wrong }] }],
    });
    const quiz = await Quiz.findOneAndUpdate({ owner: host._id, title }, { $setOnInsert: { ...quizData, owner: host._id } },
      { upsert: true, new: true });
    if (index >= 3) continue;
    const game = await Game.findOneAndUpdate({ host: host._id, pin: `90000${index}`, reason: 'SEEDED' }, {
      $setOnInsert: { quiz: { title, questions: quiz.toObject().questions }, active: false, phase: 'ENDED', endedAt: new Date() },
    }, { upsert: true, new: true });
    for (const [order, nickname] of ['Aditya', 'Meera', 'Kunal'].entries()) {
      const responseMs = [4200, 12000, 2100][order];
      const score = [895, 700, 0][order];
      const correct = order < 2;
      await Player.findOneAndUpdate({ game: game._id, nickname }, { $setOnInsert: {
        joinedOrder: order, responseMs, score, streak: Number(correct), tokenHash: randomBytes(32).toString('hex'),
        answers: [{ questionIndex: 0, correct, points: score, responseMs }],
      } }, { upsert: true });
    }
  }
  console.log('Seeded two demo hosts, one administrator, six quizzes and three finished games.');
} finally {
  await mongoose.disconnect();
}
