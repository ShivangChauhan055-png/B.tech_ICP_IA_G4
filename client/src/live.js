import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { apiOrigin } from './api.js';
import { useSession } from './session.jsx';

const withClock = (state, payload) => ({
  ...state, ...payload,
  offset: typeof payload.serverNow === 'number' ? payload.serverNow - Date.now() : state.offset,
});

export function useGame(pin, role, playerToken) {
  const { sessionToken, expireSession } = useSession();
  const hostToken = role === 'host' ? sessionToken : null;
  const socketRef = useRef(null);
  const [game, setGame] = useState(null);
  const [connection, setConnection] = useState('connecting');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!pin || (role === 'player' && !playerToken)) return;
    setGame(null);
    setError('');
    setConnection('connecting');
    const socket = io(apiOrigin, { auth: role === 'host' ? { token: hostToken } : {}, transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.on('connect', async () => {
      try {
        const payload = role === 'host' ? { pin } : { pin, playerToken };
        const result = await socket.timeout(6500).emitWithAck(`${role}:connect`, payload);
        if (!result.ok) {
          if (hostToken && result.code === 'UNAUTHORIZED') expireSession(hostToken);
          setError(result.message);
          setConnection('failed');
          socket.disconnect();
          return;
        }
        setGame(withClock({}, result.snapshot));
        setError('');
        setConnection('ready');
      } catch {
        if (!socket.active) return;
        setError('The room did not respond. Reconnecting…');
        socket.disconnect().connect();
      }
    });
    socket.on('disconnect', () => setConnection(prior => prior === 'failed' ? prior : 'reconnecting'));
    socket.on('connect_error', () => setConnection('reconnecting'));
    socket.on('latency:probe', acknowledge => acknowledge());
    const change = (event, transform) => socket.on(event, payload => setGame(state => state && transform(state, payload)));
    change('lobby:players', (state, payload) => ({ ...state, ...payload }));
    change('answer:count', (state, { index, count }) => index === state.questionIndex ? { ...state, answerCount: count } : state);
    change('question:show', (state, { index, total, type, text, image, options, timeLimit, accepted, releasedAt, ...phase }) =>
      withClock(state, { ...phase, question: { index, total, type, text, image, options, timeLimit, accepted, releasedAt },
        paused: false, pausedAt: null, reveal: null,
        player: state.player && { ...state.player, answered: false, result: undefined },
      }));
    change('question:reveal', (state, { correctIds, accepted, distribution, submitted, correctCount, ...phase }) =>
      withClock(state, { ...phase, paused: false, reveal: { correctIds, accepted, distribution, submitted, correctCount } }));
    for (const event of ['game:paused', 'game:resumed', 'leaderboard', 'game:podium', 'game:ended', 'game:report-ready']) {
      change(event, withClock);
    }
    change('player:result', (state, { score, streak, questionIndex, ...result }) => questionIndex === state.questionIndex ?
      { ...state, player: { ...state.player, score, streak, result } } : state);
    change('player:final', (state, final) => ({ ...state, player: { ...state.player, final } }));
    change('player:renamed', (state, { nickname }) => ({ ...state, player: { ...state.player, nickname } }));
    socket.on('player:kicked', () => {
      localStorage.removeItem(`relay-player-${pin}`);
      setError('The host removed you from this game.');
      setConnection('failed');
      socket.disconnect();
    });
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [pin, role, playerToken, hostToken, expireSession]);

  async function send(event, payload) {
    if (!socketRef.current?.connected || connection !== 'ready') throw new Error('Reconnect before trying again.');
    let result;
    try { result = await socketRef.current.timeout(5000).emitWithAck(event, payload); }
    catch { throw new Error('No confirmation yet. Check your connection and try again.'); }
    if (!result.ok) {
      if (hostToken && result.code === 'UNAUTHORIZED') expireSession(hostToken);
      throw Object.assign(new Error(result.message), { code: result.code });
    }
    return result;
  }
  return { game, connection, error, send };
}
