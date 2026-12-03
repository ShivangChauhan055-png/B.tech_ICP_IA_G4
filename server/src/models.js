import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const timestamps = { timestamps: true };
const objectId = Schema.Types.ObjectId;

export const User = model('User', new Schema({
  email: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['HOST', 'ADMIN'], default: 'HOST' },
  active: { type: Boolean, default: true },
  sessionVersion: { type: Number, default: 0 },
}, timestamps));

export const Quiz = model('Quiz', new Schema({
  owner: { type: objectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true },
  subject: String,
  cover: String,
  visibility: { type: String, enum: ['private', 'public'], default: 'private' },
  questions: { type: [Schema.Types.Mixed], default: [] },
}, timestamps));

const gameSchema = new Schema({
  host: { type: objectId, ref: 'User', required: true, index: true },
  pin: { type: String, required: true },
  quiz: { type: Schema.Types.Mixed, required: true },
  phase: { type: String, default: 'LOBBY' },
  active: { type: Boolean, default: true },
  startedAt: Date,
  endedAt: Date,
  reason: String,
}, timestamps);
gameSchema.index({ pin: 1 }, { unique: true, partialFilterExpression: { active: true } });
export const Game = model('Game', gameSchema);

const playerSchema = new Schema({
  game: { type: objectId, ref: 'Game', required: true },
  nickname: { type: String, required: true },
  tokenHash: { type: String, required: true, select: false },
  joinedOrder: Number,
  score: { type: Number, default: 0 },
  streak: { type: Number, default: 0 },
  responseMs: { type: Number, default: 0 },
  kicked: { type: Boolean, default: false },
  answers: { type: [Schema.Types.Mixed], default: [] },
}, timestamps);
playerSchema.index({ game: 1, score: -1 });
export const Player = model('Player', playerSchema);

export const AiJob = model('AiJob', new Schema({
  host: { type: objectId, ref: 'User', required: true, index: true },
  source: { type: String, enum: ['topic', 'pdf'], required: true },
  status: { type: String, enum: ['pending', 'complete', 'failed'], default: 'pending' },
  drafts: [Schema.Types.Mixed],
  error: String,
}, timestamps));
