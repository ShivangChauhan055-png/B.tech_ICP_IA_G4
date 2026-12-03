import { Server } from 'socket.io';
import { z } from 'zod';
import { authenticate } from '../auth.js';
import { allowedOrigins } from '../config.js';
import { Arena } from './engine.js';
import { snapshot } from './payloads.js';

const pin = z.string().regex(/^\d{6}$/);
const connectHost = z.object({ pin });
const connectPlayer = z.object({ pin, playerToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const control = z.object({
  revision: z.number().int().nonnegative(), locked: z.boolean().optional(),
  playerId: z.string().max(64).optional(), nickname: z.string().max(40).optional(),
});

const fail = (code, message) => Object.assign(new Error(message), { code });
export function permittedOrigin(origin, host) {
  if (!origin || allowedOrigins.includes(origin)) return true;
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return ['http:', 'https:'].includes(parsed.protocol) && parsed.host === host;
  } catch {
    return false;
  }
}

export function realtime(server) {
  const io = new Server(server, {
    cors: { origin: (origin, cb) => cb(null, permittedOrigin(origin)) },
    allowRequest: (req, cb) => cb(null, permittedOrigin(req.headers.origin, req.headers.host)),
    maxHttpBufferSize: 16_384,
  });
  const arena = new Arena(io);
  io.on('connection', socket => {
    let room;
    let player;
    let hostSession;
    let connecting = false;
    let rtt = 0;
    let eventCount = 0;
    let resetEventsAt = Date.now() + 1000;

    function listen(event, handler, answer = false) {
      socket.on(event, async (data, ack) => {
        if (typeof ack !== 'function') return;
        try {
          if (Date.now() >= resetEventsAt) {
            resetEventsAt = Date.now() + 1000;
            eventCount = 0;
          }
          if (++eventCount > 36) throw fail('RATE_LIMIT', 'Too many events');
          const value = await handler(data);
          ack({ ok: true, ...value });
        } catch (error) {
          const code = error.code || (error instanceof z.ZodError ? 'VALIDATION' : 'SERVER_ERROR');
          if (code === 'SERVER_ERROR') console.error(error);
          ack({ ok: false, ...(answer && { accepted: false }), code,
            message: error instanceof z.ZodError ? error.issues[0].message :
              (code === 'SERVER_ERROR' ? 'Unexpected server error' : error.message) });
        }
      });
    }

    async function connect(data, host) {
      if (room || connecting) throw fail('ALREADY_CONNECTED', 'Reconnect the socket to change rooms');
      connecting = true;
      try {
        const target = arena.get(data.pin);
        if (host) {
          const user = await authenticate(socket.handshake.auth?.token);
          if (user.role !== 'HOST' || String(user._id) !== target.host) {
            throw fail('FORBIDDEN', 'You do not own this game');
          }
          hostSession = user;
        } else {
          player = target.identify(data.playerToken);
        }
        if (!socket.connected) return;
        room = target;
        socket.join(room.roomKey);
        socket.join(host ? room.hostKey : room.playersKey);
        if (host) return { snapshot: room.attachHost(socket) };
        socket.join(room.playerKey(player));
        player.sockets.add(socket.id);
        room.notifyLobby();
        return { snapshot: snapshot(room, player) };
      } finally {
        connecting = false;
      }
    }

    listen('host:connect', data => connect(connectHost.parse(data), true));
    listen('player:connect', data => connect(connectPlayer.parse(data), false));
    for (const action of ['start', 'next', 'skip', 'end', 'kick', 'lock', 'rename']) {
      listen(`host:${action}`, async data => {
        if (!room || !hostSession) throw fail('FORBIDDEN', 'Connect as the host first');
        await authenticate(socket.handshake.auth?.token);
        if (!socket.connected) throw fail('DISCONNECTED', 'Host disconnected');
        return room.control(action, control.parse(data));
      });
    }
    listen('answer:submit', data => {
      if (!room || !player) throw fail('FORBIDDEN', 'Join as a player first');
      return room.submit(player, data, rtt);
    }, true);

    const ping = () => {
      if (!player || !socket.connected) return;
      const start = performance.now();
      socket.timeout(1000).emit('latency:probe', error => {
        if (error) return;
        const sample = Math.min(500, performance.now() - start);
        rtt = rtt ? Math.min(rtt * 1.2, sample) : sample;
      });
    };
    const timer = setInterval(ping, 2500);
    timer.unref();
    socket.on('disconnect', () => {
      clearInterval(timer);
      if (room && hostSession) room.detachHost(socket);
      if (room && player) {
        player.sockets.delete(socket.id);
        room.notifyLobby();
        room.maybeReveal();
      }
    });
  });
  return { io, arena };
}
