import assert from 'node:assert/strict';
import test from 'node:test';
import { rankPlayers, scoreAnswer } from '../src/scoring.js';
import { fixtureQuestion } from './helpers.js';

test('matches the brief’s speed and streak arithmetic', () => {
  const question = { ...fixtureQuestion(), timeLimit: 20 };
  assert.equal(scoreAnswer(question, { optionIds: ['correct'], responseMs: 4200 }, 0).points, 895);
  assert.equal(scoreAnswer(question, { optionIds: ['correct'], responseMs: 12000 }, 0).points, 700);
  assert.equal(scoreAnswer(question, { optionIds: ['correct'], responseMs: 4200 }, 1).points, 995);
  assert.deepEqual(scoreAnswer(question, { optionIds: ['wrong'], responseMs: 2100 }, 4), { correct: false, points: 0, streak: 0 });
  assert.deepEqual(scoreAnswer({ ...question, type: 'POLL' }, {}, 4), { correct: null, points: 0, streak: 4 });
  assert.deepEqual(scoreAnswer({ ...question, multiplier: 0 }, { optionIds: ['correct'], responseMs: 4200 }, 1), { correct: true, points: 0, streak: 2 });
});

test('normalizes typed answers and uses response time then join order to break ties', () => {
  const question = { ...fixtureQuestion(), type: 'TYPE_ANSWER', options: [], accepted: ['circular wait'] };
  assert.equal(scoreAnswer(question, { text: ' Circular   WAIT ', responseMs: 200 }, 0).correct, true);
  assert.deepEqual(rankPlayers([
    { name: 'a', score: 20, responseMs: 30, joinedOrder: 1 },
    { name: 'b', score: 20, responseMs: 5, joinedOrder: 3 },
    { name: 'c', score: 20, responseMs: 5, joinedOrder: 2 },
    { name: 'd', score: 30, responseMs: 50, joinedOrder: 5 },
    { name: 'e', score: 35, responseMs: 2, joinedOrder: 4, kicked: true },
  ]).map(player => player.name), ['d', 'c', 'b', 'a']);
});
