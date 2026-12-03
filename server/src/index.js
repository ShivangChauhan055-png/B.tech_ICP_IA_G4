import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { appFor } from './app.js';
import { port, required } from './config.js';
import { Game, Player, Quiz, User } from './models.js';
import { realtime } from './realtime/socket.js';

if (required('JWT_SECRET').length < 32) throw new Error('Use at least 32 characters for JWT_SECRET');
await mongoose.connect(required('MONGODB_URI'), { serverSelectionTimeoutMS: 6000, maxPoolSize: 100 });
await Promise.all([Game.init(), Player.init(), Quiz.init(), User.init()]);
await Game.updateMany({ active: true }, { $set: { active: false, phase: 'ENDED', endedAt: new Date(), reason: 'SERVER_RESTART' } });

const server = createServer((req, res) => app(req, res));
const { arena, io } = realtime(server);
const app = appFor(arena);
server.listen(port, '0.0.0.0', () => console.log(`Relay API listening on port ${server.address().port}`));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => io.close(async () => {
    await mongoose.disconnect();
    process.exit(0);
  }));
}
