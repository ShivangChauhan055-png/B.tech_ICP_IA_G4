export const graceMs = 500;
export const normalizeAnswer = value => value.trim().toLowerCase().replace(/\s+/g, ' ');

export function scoreAnswer(question, answer, streak) {
  if (question.type === 'POLL') return { correct: null, points: 0, streak };
  const expected = question.options.filter(option => option.isCorrect).map(option => option.id);
  let credit;
  if (question.type === 'TYPE_ANSWER') {
    credit = Number(question.accepted.some(value => normalizeAnswer(value) === normalizeAnswer(answer.text)));
  } else if (question.type === 'MULTI') {
    const hits = answer.optionIds.filter(id => expected.includes(id)).length;
    credit = Math.max(0, (2 * hits - answer.optionIds.length) / expected.length);
  } else {
    credit = Number(expected.includes(answer.optionIds[0]));
  }
  const correct = credit === 1;
  const nextStreak = correct ? streak + 1 : 0;
  const bonus = correct ? Math.min(100 * (nextStreak - 1), 500) : 0;
  const fraction = 1 - answer.responseMs / (2 * question.timeLimit * 1000);
  const points = question.multiplier ? Math.round(1000 * question.multiplier * fraction * credit) + bonus : 0;
  return { correct, points, streak: nextStreak };
}

export function rankPlayers(players) {
  return [...players].filter(player => !player.kicked).sort((a, b) =>
    b.score - a.score || a.responseMs - b.responseMs || a.joinedOrder - b.joinedOrder);
}
