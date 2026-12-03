import { Router } from 'express';
import { requireRole } from './auth.js';
import { ApiError, list, missing, ok } from './http.js';
import { Game, Player } from './models.js';
import { rankPlayers } from './scoring.js';

export function analyze(game, players) {
  const ranked = rankPlayers(players);
  const questions = game.quiz.questions.map((question, index) => {
    const answers = ranked.flatMap(player => player.answers.filter(answer => answer.questionIndex === index));
    const correct = answers.filter(answer => answer.correct === true).length;
    const scored = question.type !== 'POLL';
    return {
      index, text: question.text, type: question.type, submitted: answers.length, correct,
      accuracy: scored && answers.length ? correct / answers.length : null,
      scored: scored && question.multiplier > 0,
      participation: ranked.length ? answers.length / ranked.length : 0,
    };
  });
  const hardest = questions.filter(question => question.scored && question.accuracy !== null)
    .sort((a, b) => a.accuracy - b.accuracy || a.index - b.index).slice(0, 3);
  const submitted = questions.reduce((sum, item) => sum + item.submitted, 0);
  return {
    title: game.quiz.title, pin: game.pin, endedAt: game.endedAt, reason: game.reason,
    summary: { players: ranked.length, questions: questions.length, submitted },
    questions, hardest,
    players: ranked.map(({ nickname, score, responseMs, answers }, index) => ({
      nickname, score, responseMs, rank: index + 1, answered: answers.length,
      correct: answers.filter(answer => answer.correct === true).length,
    })),
  };
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^\s*[=+\-@\t\r]/.test(text) && typeof value === 'string') text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export const reportRouter = Router();
reportRouter.use(requireRole('HOST'));
reportRouter.get('/reports', async (req, res) => {
  const filter = { host: req.user._id, active: false, endedAt: { $exists: true } };
  ok(res, await list(Game, filter, req.query, 'quiz.title pin endedAt reason', ['quiz.title']));
});
async function report(req) {
  const game = await Game.findOne({ _id: req.params.id, host: req.user._id }).lean();
  if (!game) throw missing('Report not found');
  if (game.active || !game.endedAt) throw new ApiError(409, 'REPORT_PENDING', 'The report will be ready when the game finishes');
  return analyze(game, await Player.find({ game: game._id }).lean());
}
reportRouter.get('/:id/report', async (req, res) => ok(res, await report(req)));
reportRouter.get('/:id/report.csv', async (req, res) => {
  const data = await report(req);
  const rows = [['Rank', 'Nickname', 'Score', 'Answered', 'Correct', 'Response ms'],
    ...data.players.map(row => [row.rank, row.nickname, row.score, row.answered, row.correct, Math.round(row.responseMs)])];
  res.attachment(`relay-${req.params.id}.csv`).type('text/csv').send(rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n');
});
