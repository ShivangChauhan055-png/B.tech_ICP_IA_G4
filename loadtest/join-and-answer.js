import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { emit, fixtureQuestion, fixtures, nextEvent, request, socketSession } from '../server/test/helpers.js';
import { localRuntime } from '../server/test/runtime.js';

const count = Number(process.env.LOAD_PLAYERS || 300);
if (!Number.isInteger(count) || count < 1 || count > 300) throw new Error('LOAD_PLAYERS must be an integer from 1 to 300');
let runtime;
const sockets = new Set();
const started = new Date();
const errors = [];
const sorted = values => values.filter(Number.isFinite).sort((a, b) => a - b);
const percentile = (values, p) => values.length ? Math.round(values[Math.ceil(values.length * p) - 1]) : null;

try {
  runtime = process.env.LOAD_BASE_URL ? null : await localRuntime();
  const base = (process.env.LOAD_BASE_URL || runtime.address).replace(/\/$/, '');
  const { token, game } = await fixtures(base, [fixtureQuestion()]);
  const { pin, gameId } = game;
  const host = await socketSession(base, 'host', pin, token, sockets);
  const joinStarted = performance.now();
  const players = await Promise.all(Array.from({ length: count }, async (_, index) => {
    const start = performance.now();
    try {
      const entry = await request(base, `/games/${pin}/join`, { method: 'POST', body: { nickname: `Runner ${index + 1}` } });
      const { socket } = await socketSession(base, 'player', pin, entry.playerToken, sockets);
      return { socket, joinMs: performance.now() - start };
    } catch (error) {
      errors.push({ player: index + 1, operation: 'join', code: error.code || error.message });
      return null;
    }
  }));
  const joinTotalMs = Math.round(performance.now() - joinStarted);
  const joined = players.filter(Boolean);
  assert.ok(joined.length, 'No player joined');
  const shown = nextEvent(host.socket, 'question:show');
  assert.equal((await emit(host.socket, 'host:start', { revision: 0 })).ok, true);
  const question = await shown;

  // Answer together near the end of the official five-second window.
  await delay(Math.max(0, question.deadlineAt - Date.now() - 250));
  const revealed = nextEvent(host.socket, 'question:reveal');
  const ackTimes = await Promise.all(joined.map(async ({ socket }, index) => {
    const start = performance.now();
    try {
      const result = await emit(socket, 'answer:submit', { questionIndex: 0, optionIds: ['correct'] });
      if (!result.accepted) throw Object.assign(new Error(result.message), result);
      return performance.now() - start;
    } catch (error) {
      errors.push({ player: index + 1, operation: 'answer', code: error.code || error.message });
      return null;
    }
  }));
  const reveal = await revealed;
  const ready = nextEvent(host.socket, 'game:report-ready');
  assert.equal((await emit(host.socket, 'host:next', { revision: reveal.revision })).ok, true);
  assert.equal((await ready).reportReady, true);
  const report = await request(base, `/games/${gameId}/report`, { token });
  const ack = sorted(ackTimes);
  const join = sorted(joined.map(player => player.joinMs));
  const results = {
    startedAt: started.toISOString(), target: runtime ? 'Windows loopback / ephemeral MongoDB' : 'configured URL',
    playersRequested: count, playersJoined: joined.length, answersAccepted: ack.length,
    answersPersisted: report.summary.submitted, joinTotalMs,
    joinP95Ms: percentile(join, 0.95), answerAckP95Ms: percentile(ack, 0.95),
    errors: errors.length, examples: errors.slice(0, 5),
    passed: joined.length === count && report.summary.submitted === count && errors.length === 0 &&
      joinTotalMs < 2000 && percentile(ack, 0.95) < 200,
  };
  console.log(JSON.stringify(results, null, 2));
  if (!results.passed) process.exitCode = 1;
} finally {
  for (const socket of sockets) socket.disconnect();
  await runtime?.stop();
}
