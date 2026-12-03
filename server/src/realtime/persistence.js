import { Game, Player } from '../models.js';

export function queuePersistence(room, fields, players = false) {
  // Capture the entire cumulative results so that a later phase can retry a failed batch.
  const operations = players ? [...room.players.values()].filter(player => player.saved).map(player => ({
    updateOne: {
      filter: { _id: player.id, game: room.id },
      update: { $set: {
        nickname: player.nickname, score: player.score, streak: player.streak,
        responseMs: player.responseMs, kicked: player.kicked, answers: structuredClone(player.history),
      } },
    },
  })) : [];
  room.writeQueue = room.writeQueue.then(async () => {
    if (operations.length) await Player.bulkWrite(operations, { ordered: false });
    await Game.updateOne({ _id: room.id }, { $set: fields });
    room.persistenceFailed = false;
  }).catch(error => {
    room.persistenceFailed = true;
    console.error('Game persistence failed', room.id, error.message);
  });
  return room.writeQueue;
}
