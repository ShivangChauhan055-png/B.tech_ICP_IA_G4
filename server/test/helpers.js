import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { io } from 'socket.io-client';

export async function request(base, path, { method = 'GET', body, token, raw = false } = {}) {
  const multipart = body instanceof FormData;
  const response = await fetch(base + '/api/v1' + path, {
    method, signal: AbortSignal.timeout(15_000),
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body !== undefined && !multipart && { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
  });
  if (raw) return response;
  const result = await response.json();
  if (!response.ok || !result.success) {
    throw Object.assign(new Error(result.error?.message || response.statusText), { ...result.error, status: response.status });
  }
  return result.data;
}

export const fixtureQuestion = (text = 'Which process is ready to run?') => ({
  type: 'MCQ', text, timeLimit: 5, multiplier: 1,
  options: [{ id: 'correct', text: 'A runnable process', isCorrect: true }, { id: 'wrong', text: 'A terminated process' }],
});
export const fixtures = (base, questions) => createFixture(base, questions);

async function createFixture(base, questions) {
  const email = `test-${randomBytes(6).toString('hex')}@example.test`;
  const body = { name: 'Fixture Host', email, password: randomBytes(16).toString('hex') };
  const { token } = await request(base, '/auth/register', { method: 'POST', body });
  const quiz = await request(base, '/quizzes', { token, method: 'POST', body: { title: 'Operating systems', questions } });
  const game = await request(base, '/games', { token, method: 'POST', body: { quizId: quiz._id } });
  return { token, quiz, game, credentials: body };
}

export function nextEvent(socket, name, timeout = 10_000) {
  return once(socket, name, { signal: AbortSignal.timeout(timeout) }).then(([data]) => data);
}
export const emit = (socket, name, data) => socket.timeout(10_000).emitWithAck(name, data);

export async function socketSession(base, role, pin, token, sockets) {
  const socket = io(base, {
    transports: ['websocket'], forceNew: true, reconnection: false,
    auth: role === 'host' ? { token } : {},
  });
  sockets.add(socket);
  socket.on('latency:probe', ack => ack());
  await Promise.race([
    nextEvent(socket, 'connect'),
    nextEvent(socket, 'connect_error').then(error => { throw error; }),
  ]);
  const ack = await emit(socket, role + ':connect', role === 'host' ? { pin } : { pin, playerToken: token });
  if (!ack.ok) throw Object.assign(new Error(ack.message), ack);
  return { socket, snapshot: ack.snapshot };
}
