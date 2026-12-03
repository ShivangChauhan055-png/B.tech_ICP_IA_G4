import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { localRuntime } from './runtime.js';
import { emit, fixtures, fixtureQuestion, nextEvent, request, socketSession } from './helpers.js';

function textPdf() {
  const content = 'BT /F1 14 Tf 40 700 Td (Deadlock requires mutual exclusion, hold and wait, no preemption, and circular wait.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((entry, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${entry}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n';
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  return new Blob([pdf + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`], { type: 'application/pdf' });
}

test('real MongoDB and Socket.IO support a complete room and AI draft validation', { timeout: 45_000 }, async t => {
  const aiSources = [];
  const ai = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { messages } = JSON.parse(body);
    aiSources.push(JSON.parse(messages[1].content).source);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ questions: [fixtureQuestion()] }) } }] }));
  });
  ai.listen(0, '127.0.0.1');
  await once(ai, 'listening');
  t.after(() => ai.close());
  const runtime = await localRuntime({
    AI_BASE_URL: `http://127.0.0.1:${ai.address().port}/v1`, AI_API_KEY: 'fixture', AI_MODEL: 'fixture',
  });
  const base = runtime.address;
  const sockets = new Set();
  t.after(async () => { for (const socket of sockets) socket.disconnect(); await runtime.stop(); });

  const { token: initialToken, game, quiz, credentials } = await fixtures(base, [fixtureQuestion(), fixtureQuestion('What is the ready queue?')]);
  let token = initialToken;
  const { pin, gameId } = game;
  const other = await request(base, '/auth/register', { method: 'POST', body: {
    name: 'Other host', email: 'other@example.test', password: 'fixture-password',
  } });
  await assert.rejects(request(base, `/quizzes/${quiz._id}`, { token: other.token }), { status: 404 });
  await assert.rejects(request(base, '/admin/metrics', { token }), { status: 403 });
  assert.equal((await request(base, '/quizzes?search=operating', { token })).total, 1);
    let host = await socketSession(base, 'host', pin, token, sockets);
  await request(base, '/auth/logout', { token, method: 'POST' });
  assert.equal((await emit(host.socket, 'host:lock', { revision: 0, locked: true })).code, 'UNAUTHORIZED');
  host.socket.disconnect();
  const { token: restoredToken } = await request(base, '/auth/login', { method: 'POST', body: credentials });
  token = restoredToken;
  host = await socketSession(base, 'host', pin, token, sockets);
  assert.equal(host.snapshot.phase, 'LOBBY');

  async function join(nickname) {
    const entry = await request(base, `/games/${pin}/join`, { method: 'POST', body: { nickname } });
    return { ...await socketSession(base, 'player', pin, entry.playerToken, sockets), playerToken: entry.playerToken };
  }

  const kicked = await join('Removed');
  const kickedEvent = nextEvent(kicked.socket, 'player:kicked');
  assert.equal((await emit(host.socket, 'host:kick', { revision: 0, playerId: host.snapshot.players[0]?.id ||
    (await nextEvent(host.socket, 'lobby:players')).players.find(player => player.nickname === 'Removed').id })).ok, true);
  await kickedEvent;
  await assert.rejects(socketSession(base, 'player', pin, kicked.playerToken, sockets), { code: 'INVALID_PLAYER' });
  await assert.rejects(join('Removed'), { code: 'NICKNAME_TAKEN' });

  const [a, b, c] = await Promise.all([join('Aditya'), join('Meera'), join('Kunal')]);
  assert.equal((await emit(host.socket, 'host:lock', { revision: 0, locked: true })).ok, true);
  await assert.rejects(join('Uninvited'), { code: 'LOBBY_CLOSED' });
  const first = nextEvent(a.socket, 'question:show');
  assert.equal((await emit(host.socket, 'host:start', { revision: 0 })).ok, true);
  const question = await first;
  assert.equal(question.options.some(option => 'isCorrect' in option), false);
  assert.equal('accepted' in question, false);

  const paused = nextEvent(a.socket, 'game:paused');
  host.socket.disconnect();
  await paused;
  assert.equal((await emit(a.socket, 'answer:submit', { questionIndex: 0, optionIds: ['correct'] })).code, 'GAME_PAUSED');
  await delay(100);
  host = await socketSession(base, 'host', pin, token, sockets);
  assert.ok(host.snapshot.deadlineAt > question.deadlineAt);
  assert.equal(host.snapshot.question.options[0].isCorrect, true);

  const answer = { questionIndex: 0, optionIds: ['correct'] };
  assert.equal((await emit(a.socket, 'answer:submit', answer)).accepted, true);
  assert.equal((await emit(a.socket, 'answer:submit', answer)).code, 'ALREADY_ANSWERED');
  const fresh = await socketSession(base, 'player', pin, a.playerToken, sockets);
  assert.equal(fresh.snapshot.player.answered, true);
  assert.equal(fresh.snapshot.question.options.some(option => 'isCorrect' in option), false);

  const reveal = nextEvent(host.socket, 'question:reveal');
  const result = nextEvent(fresh.socket, 'player:result');
  await emit(b.socket, 'answer:submit', answer);
  await emit(c.socket, 'answer:submit', { questionIndex: 0, optionIds: ['wrong'] });
  assert.equal((await reveal).correctCount, 2);
  const score = await result;
  assert.ok(score.points > 0);
  const afterReveal = await socketSession(base, 'player', pin, a.playerToken, sockets);
  assert.equal(afterReveal.snapshot.player.score, score.score);

  const board = nextEvent(host.socket, 'leaderboard');
  assert.equal((await emit(host.socket, 'host:next', { revision: 2 })).ok, true);
  assert.equal((await board).leaderboard.length, 3);
  const second = nextEvent(host.socket, 'question:show');
  assert.equal((await emit(host.socket, 'host:next', { revision: 3 })).ok, true);
  const secondQuestion = await second;
  await delay(Math.max(0, secondQuestion.deadlineAt - Date.now() + 560));
  assert.equal((await emit(b.socket, 'answer:submit', { ...answer, questionIndex: 1 })).code, 'ANSWER_WINDOW_CLOSED');

  const ready = nextEvent(host.socket, 'game:report-ready');
  assert.equal((await emit(host.socket, 'host:next', { revision: 5 })).ok, true);
  assert.equal((await ready).reportReady, true);
  await request(base, `/quizzes/${quiz._id}`, { token, method: 'PATCH', body: { title: 'Edited after game' } });
  const report = await request(base, `/games/${gameId}/report`, { token });
  assert.equal(report.title, 'Operating systems');
  assert.equal(report.questions[0].accuracy, 2 / 3);
  assert.equal(report.players.length, 3);
  const reports = await request(base, '/games/reports?search=operating', { token });
  assert.equal(reports.total, 1);
  assert.equal(reports.items[0]._id, gameId);
  assert.equal((await request(base, '/games/reports', { token: other.token })).total, 0);
  const csv = await request(base, `/games/${gameId}/report.csv`, { token, raw: true });
  assert.match(await csv.text(), /"Aditya"/);
  await assert.rejects(request(base, `/games/${gameId}/report`, { token: other.token }), { status: 404 });
  assert.equal((await emit(host.socket, 'host:end', { revision: 6 })).ok, true);

  function generate() {
    const body = new FormData();
    body.set('count', '1'); body.set('types', 'MCQ'); body.set('difficulty', 'medium');
    return body;
  }
  const topic = generate();
  topic.set('topic', 'Operating-system deadlocks');
  const topicResult = await request(base, '/ai/generate', { token, method: 'POST', body: topic });
  assert.equal(topicResult.drafts.length, 1);
  const pdf = generate();
  pdf.set('pdf', textPdf(), 'deadlocks.pdf');
  const pdfResult = await request(base, '/ai/generate', { token, method: 'POST', body: pdf });
  assert.equal(pdfResult.drafts.length, 1);
  assert.match(aiSources[1], /circular wait/);
});
