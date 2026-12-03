export function questionPayload(room, host = false) {
  const question = room.question;
  if (!question) return undefined;
  const { type, text, image, options, timeLimit, accepted } = question;
  return {
    index: room.index, total: room.quiz.questions.length, type, text, image, timeLimit,
    releasedAt: room.releasedAt, deadlineAt: room.deadlineAt,
    options: options.map(({ id, text, isCorrect }) => ({ id, text, ...(host && { isCorrect }) })),
    ...(host && { accepted }),
  };
}

export function playerList(room) {
  return [...room.players.values()].filter(player => !player.kicked)
    .map(({ id, nickname, sockets }) => ({ id, nickname, connected: sockets.size > 0 }));
}

export function snapshot(room, player, host = false) {
  const activeQuestion = ['QUESTION', 'REVEAL', 'LEADERBOARD'].includes(room.phase);
  return {
    pin: room.pin, gameId: room.id, title: room.quiz.title, phase: room.phase,
    questionIndex: room.index, revision: room.revision, locked: room.locked,
    serverNow: Date.now(), deadlineAt: room.deadlineAt, pausedAt: room.pausedAt,
    paused: room.pausedAt !== null, reason: room.reason, reportReady: room.reportReady,
    ...(activeQuestion && { question: questionPayload(room, host) }),
    ...(room.phase === 'REVEAL' && { reveal: room.reveal }),
    ...(room.phase === 'LEADERBOARD' && { leaderboard: room.leaderboard }),
    ...(['PODIUM', 'ENDED'].includes(room.phase) && { podium: room.leaderboard.slice(0, 3) }),
    ...(host && {
      players: playerList(room), answerCount: room.answers.size,
      pendingJoins: room.pendingJoins,
    }),
    ...(player && {
      player: { nickname: player.nickname, score: player.score, streak: player.streak,
        answered: room.answers.has(player.id), result: player.result, final: player.final },
    }),
  };
}
