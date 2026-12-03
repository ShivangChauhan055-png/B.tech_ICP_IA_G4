import { createHash, randomBytes, randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Game, Player } from '../models.js';
import { ApiError, missing } from '../http.js';
import { graceMs, rankPlayers, scoreAnswer } from '../scoring.js';
import { playerList, questionPayload, snapshot } from './payloads.js';
import { queuePersistence } from './persistence.js';

const answerSchema = z.object({
  questionIndex: z.number().int().nonnegative(),
  optionIds: z.array(z.string().max(80)).max(4).optional(),
  text: z.string().trim().min(1).max(120).optional(),
});
const hashToken = token => createHash('sha256').update(token).digest('hex');
const error = (code, message, status = 409) => new ApiError(status, code, message);
export const parseNickname = z.string().trim().min(2).max(15)
  .regex(/^[\p{L}\p{N} _-]+$/u, 'Use letters, numbers, spaces, underscores or hyphens')
  .refine(value => !/(?:fuck|shit|bitch|cunt)/i.test(value), 'Choose a different nickname');

export class Arena {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
  }

  get(pin) {
    const room = this.rooms.get(pin);
    if (!room) throw missing('No live game with that PIN');
    return room;
  }

  metrics() {
    const active = [...this.rooms.values()].filter(room => room.phase !== 'ENDED');
    return { liveGames: active.length, playersOnline: active.reduce((count, room) => count +
      [...room.players.values()].filter(player => !player.kicked && player.sockets.size).length, 0) };
  }

  async launch(host, quiz) {
    if (!quiz.questions.length) throw error('EMPTY_QUIZ', 'Add at least one question before launching');
    const copy = structuredClone({ title: quiz.title, questions: quiz.questions });
    for (let attempt = 0; attempt < 12; attempt++) {
      const pin = String(randomInt(100000, 1000000));
      if (this.rooms.has(pin)) continue;
      try {
        const game = await Game.create({ host, pin, quiz: copy });
        const room = new Room(this.io, game, copy);
        this.rooms.set(pin, room);
        room.onExpired = () => this.rooms.delete(pin);
        room.armHostTimeout();
        return { pin, gameId: room.id };
      } catch (cause) {
        if (cause.code !== 11000) throw cause;
      }
    }
    throw error('PIN_UNAVAILABLE', 'Could not reserve a PIN. Try again.', 503);
  }

  async join(pin, rawNickname) {
    const room = this.get(pin);
    if (room.phase !== 'LOBBY' || room.locked) throw error('LOBBY_CLOSED', 'The lobby is closed');
    if (room.players.size >= 300) throw error('ROOM_FULL', 'This game already has 300 players');
    const nickname = parseNickname.parse(rawNickname);
    room.checkNickname(nickname);
    const playerToken = randomBytes(32).toString('base64url');
    const player = {
      id: new mongoose.Types.ObjectId().toString(), nickname, tokenHash: hashToken(playerToken),
      joinedOrder: ++room.joined, score: 0, streak: 0, responseMs: 0, kicked: false, saved: false,
      sockets: new Set(), history: [],
    };
    room.players.set(player.id, player);
    room.tokens.set(player.tokenHash, player);
    room.pendingJoins++;
    try {
      await Player.create({ _id: player.id, game: room.id, nickname, tokenHash: player.tokenHash, joinedOrder: player.joinedOrder });
      player.saved = true;
    } catch (cause) {
      room.players.delete(player.id);
      room.tokens.delete(player.tokenHash);
      throw cause;
    } finally {
      room.pendingJoins--;
      room.notifyLobby();
    }
    return { pin, playerToken, nickname };
  }
}

class Room {
  phase = 'LOBBY';
  revision = 0;
  index = -1;
  joined = 0;
  pendingJoins = 0;
  locked = false;
  players = new Map();
  tokens = new Map();
  hosts = new Set();
  answers = new Map();
  pausedAt = null;
  pausedTime = 0;
  leaderboard = [];
  priorRanks = new Map();
  writeQueue = Promise.resolve();
  reportReady = false;

  constructor(io, game, quiz) {
    this.io = io;
    this.id = String(game._id);
    this.pin = game.pin;
    this.host = String(game.host);
    this.quiz = quiz;
    this.roomKey = `game:${this.id}`;
    this.hostKey = `${this.roomKey}:hosts`;
    this.playersKey = `${this.roomKey}:players`;
  }

  playerKey(player) { return `${this.roomKey}:player:${player.id}`; }
  get question() { return this.quiz.questions[this.index]; }

  checkNickname(nickname, current) {
    if ([...this.players.values()].some(player => player !== current &&
      player.nickname.toLowerCase() === nickname.toLowerCase())) {
      throw error('NICKNAME_TAKEN', 'That nickname is already reserved in this game');
    }
  }

  identify(token) {
    const player = this.tokens.get(hashToken(token));
    if (!player?.saved || player.kicked) throw error('INVALID_PLAYER', 'This player session is no longer valid', 403);
    return player;
  }

  notifyLobby() {
    if (this.lobbyTimer) return;
    this.lobbyTimer = setTimeout(() => {
      this.lobbyTimer = null;
      this.io.to(this.hostKey).emit('lobby:players', { players: playerList(this), locked: this.locked, pendingJoins: this.pendingJoins });
    }, 500);
    this.lobbyTimer.unref();
  }

  notifyAnswers() {
    if (this.answerTimer) return;
    this.answerTimer = setTimeout(() => {
      this.answerTimer = null;
      this.io.to(this.hostKey).emit('answer:count', { count: this.answers.size, index: this.index });
    }, 250);
    this.answerTimer.unref();
  }

  attachHost(socket) {
    this.hosts.add(socket.id);
    clearTimeout(this.hostTimeout);
    if (this.pausedAt !== null) {
      const elapsed = Date.now() - this.pausedAt;
      this.pausedTime += elapsed;
      this.deadlineAt += elapsed;
      this.pausedAt = null;
      this.armQuestion();
      this.io.to(this.roomKey).emit('game:resumed', { paused: false, pausedAt: null, deadlineAt: this.deadlineAt, serverNow: Date.now() });
      this.maybeReveal();
    }
    return snapshot(this, null, true);
  }

  detachHost(socket) {
    this.hosts.delete(socket.id);
    if (this.hosts.size || this.phase === 'ENDED') return;
    if (this.phase === 'QUESTION' && this.pausedAt === null) {
      this.pausedAt = Date.now();
      clearTimeout(this.questionTimer);
      this.io.to(this.roomKey).emit('game:paused', { paused: true, pausedAt: this.pausedAt, serverNow: this.pausedAt });
    }
    this.armHostTimeout();
  }

  armHostTimeout() {
    clearTimeout(this.hostTimeout);
    this.hostTimeout = setTimeout(() => {
      if (!this.hosts.size && this.phase !== 'ENDED') this.finish('HOST_TIMEOUT');
    }, 60_000);
    this.hostTimeout.unref();
  }

  armQuestion() {
    clearTimeout(this.questionTimer);
    if (this.phase !== 'QUESTION' || this.pausedAt !== null) return;
    const revision = this.revision;
    this.questionTimer = setTimeout(() => {
      if (revision !== this.revision || this.pausedAt !== null) return;
      if (Date.now() <= this.deadlineAt + graceMs) return this.armQuestion();
      this.revealQuestion();
    }, Math.max(1, this.deadlineAt + graceMs + 1 - Date.now()));
    this.questionTimer.unref();
  }

  phaseEvent(name, payload) {
    const common = { phase: this.phase, revision: this.revision, questionIndex: this.index, serverNow: Date.now(), ...payload };
    this.io.to(this.roomKey).emit(name, common);
  }

  startQuestion() {
    this.index++;
    this.phase = 'QUESTION';
    this.revision++;
    this.locked = true;
    this.answers.clear();
    this.pausedAt = null;
    this.pausedTime = 0;
    this.releasedAt = Date.now();
    this.deadlineAt = this.releasedAt + this.question.timeLimit * 1000;
    const common = { phase: this.phase, revision: this.revision, questionIndex: this.index, serverNow: Date.now(), answerCount: 0 };
    for (const player of this.players.values()) player.result = undefined;
    this.io.to(this.hostKey).emit('question:show', { ...common, ...questionPayload(this, true) });
    this.io.to(this.playersKey).emit('question:show', { ...common, ...questionPayload(this) });
    queuePersistence(this, { phase: 'QUESTION', ...(this.index === 0 && { startedAt: new Date(this.releasedAt) }) });
    this.armQuestion();
  }

  submit(player, input, rtt) {
    const receivedAt = Date.now();
    const answer = answerSchema.parse(input);
    if (player.kicked) throw error('INVALID_PLAYER', 'You were removed from this game', 403);
    if (this.phase !== 'QUESTION' || answer.questionIndex !== this.index || receivedAt > this.deadlineAt + graceMs) {
      throw error('ANSWER_WINDOW_CLOSED', 'The answer window is closed');
    }
    if (this.pausedAt !== null) throw error('GAME_PAUSED', 'Waiting for the host to reconnect');
    if (this.answers.has(player.id)) throw error('ALREADY_ANSWERED', 'Your first answer was saved');
    const { type, options, timeLimit } = this.question;
    if (type === 'TYPE_ANSWER') {
      if (!answer.text || answer.optionIds) throw error('INVALID_ANSWER', 'Enter one text answer', 400);
    } else {
      const ids = answer.optionIds || [];
      if (answer.text || !ids.length || (type !== 'MULTI' && ids.length !== 1) ||
        new Set(ids).size !== ids.length || ids.some(id => !options.some(option => option.id === id))) {
        throw error('INVALID_ANSWER', 'Choose a valid answer', 400);
      }
    }
    answer.responseMs = Math.max(0, Math.min(timeLimit * 1000, receivedAt - this.releasedAt - this.pausedTime - rtt / 2));
    this.answers.set(player.id, answer);
    this.notifyAnswers();
    queueMicrotask(() => this.maybeReveal());
    return { accepted: true };
  }

  maybeReveal() {
    if (this.phase !== 'QUESTION' || this.pausedAt !== null) return;
    const eligible = [...this.players.values()].filter(player => !player.kicked && player.sockets.size);
    if (eligible.length && eligible.every(player => this.answers.has(player.id))) this.revealQuestion();
  }

  revealQuestion() {
    if (this.phase !== 'QUESTION') return;
    clearTimeout(this.questionTimer);
    this.phase = 'REVEAL';
    this.revision++;
    this.pausedAt = null;
    const question = this.question;
    const distribution = Object.fromEntries(question.options.map(option => [option.id, 0]));
    const eligible = [...this.players.values()].filter(player => !player.kicked && player.saved);
    for (const player of eligible) {
      const answer = this.answers.get(player.id);
      if (!answer) {
        if (question.type !== 'POLL') player.streak = 0;
        player.result = { correct: null, points: 0, streak: player.streak, missed: true };
        continue;
      }
      const result = scoreAnswer(question, answer, player.streak);
      player.score += result.points;
      player.streak = result.streak;
      player.responseMs += answer.responseMs;
      player.result = result;
      player.history.push({ ...answer, ...result });
      for (const id of answer.optionIds || []) distribution[id]++;
    }
    const ranked = rankPlayers(eligible);
    this.reveal = {
      correctIds: question.options.filter(option => option.isCorrect).map(option => option.id),
      accepted: question.accepted, distribution, submitted: ranked.filter(player => this.answers.has(player.id)).length,
      correctCount: ranked.filter(player => player.result.correct === true).length,
    };
    this.phaseEvent('question:reveal', this.reveal);
    ranked.forEach((player, index) => {
      player.result.rank = index + 1;
      this.io.to(this.playerKey(player)).emit('player:result', { ...player.result, score: player.score, questionIndex: this.index });
    });
    queuePersistence(this, { phase: 'REVEAL' }, true);
  }

  buildLeaderboard() {
    const ranked = rankPlayers([...this.players.values()].filter(player => player.saved));
    const ranks = new Map();
    const podium = ranked.slice(0, 5).map(({ id, nickname, score }, index) => ({
      id, nickname, score, rank: index + 1, delta: this.priorRanks.has(id) ? this.priorRanks.get(id) - index - 1 : 0,
    }));
    ranked.forEach(({ id }, index) => ranks.set(id, index + 1));
    this.priorRanks = ranks;
    this.leaderboard = podium;
    return ranked;
  }

  showPodium(reason = 'COMPLETED') {
    clearTimeout(this.questionTimer);
    this.phase = 'PODIUM';
    this.reason = reason;
    this.revision++;
    this.buildLeaderboard().forEach((player, index) => {
      player.final = { rank: index + 1, score: player.score };
      this.io.to(this.playerKey(player)).emit('player:final', player.final);
    });
    this.phaseEvent('game:podium', { podium: this.leaderboard.slice(0, 3), reason });
    this.persistFinal();
  }

  async persistFinal() {
    this.endedAt ||= new Date();
    await queuePersistence(this, { phase: this.phase, endedAt: this.endedAt, active: false, reason: this.reason }, true);
    this.reportReady = !this.persistenceFailed;
    this.io.to(this.hostKey).emit('game:report-ready', { reportReady: this.reportReady, gameId: this.id });
    if (this.persistenceFailed && !this.retryTimer) {
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        this.persistFinal();
      }, 5000);
      this.retryTimer.unref();
    }
  }

  finish(reason) {
    if (this.phase === 'ENDED') return;
    if (this.phase === 'QUESTION') this.revealQuestion();
    if (this.phase !== 'PODIUM') this.showPodium(reason);
    this.phase = 'ENDED';
    this.revision++;
    clearTimeout(this.hostTimeout);
    this.phaseEvent('game:ended', { podium: this.leaderboard.slice(0, 3), reason: this.reason });
    this.persistFinal();
    setTimeout(() => this.onExpired(), 30 * 60_000).unref();
  }

  control(command, input) {
    if (input.revision !== this.revision) throw error('STALE_PHASE', 'The game already advanced');
    const target = typeof input.playerId === 'string' ? this.players.get(input.playerId) : undefined;
    if (command === 'start' && this.phase === 'LOBBY') {
      if (this.pendingJoins) throw error('JOIN_IN_PROGRESS', 'Wait for players to finish joining');
      if (![...this.players.values()].some(player => !player.kicked && player.saved)) {
        throw error('NO_PLAYERS', 'At least one player must join');
      }
      this.startQuestion();
    } else if (command === 'skip' && this.phase === 'QUESTION') {
      this.revealQuestion();
    } else if (command === 'next' && this.phase === 'REVEAL') {
      if (this.index === this.quiz.questions.length - 1) this.showPodium();
      else {
        this.phase = 'LEADERBOARD';
        this.revision++;
        this.buildLeaderboard();
        this.phaseEvent('leaderboard', { leaderboard: this.leaderboard });
      }
    } else if (command === 'next' && this.phase === 'LEADERBOARD') {
      this.startQuestion();
    } else if (command === 'end' && this.phase !== 'ENDED') {
      this.finish(this.phase === 'PODIUM' ? this.reason : 'HOST_ENDED');
    } else if (command === 'lock' && this.phase === 'LOBBY' && typeof input.locked === 'boolean') {
      this.locked = input.locked;
      this.notifyLobby();
    } else if (['kick', 'rename'].includes(command) && this.phase === 'LOBBY' && target?.saved && !target.kicked) {
      if (command === 'kick') {
        target.kicked = true;
        this.io.to(this.playerKey(target)).emit('player:kicked');
        this.io.in(this.playerKey(target)).disconnectSockets(true);
      } else {
        const nickname = parseNickname.parse(input.nickname);
        this.checkNickname(nickname, target);
        target.nickname = nickname;
        this.io.to(this.playerKey(target)).emit('player:renamed', { nickname });
      }
      queuePersistence(this, { phase: this.phase }, true);
      this.notifyLobby();
    } else {
      throw error('INVALID_PHASE', 'That control is unavailable in the current phase');
    }
    return { revision: this.revision };
  }
}
