import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import { createApiRouter } from './routes/apiRoutes.js';
import { RoomManager } from './rooms/roomManager.js';
import { closeAiEngine } from './controllers/aiController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const frontendDir = path.join(projectRoot, 'frontend');
const chessJsEsmPath = path.join(projectRoot, 'node_modules', 'chess.js', 'dist', 'esm', 'chess.js');

function getAllowedOrigins() {
  const raw = process.env.ALLOWED_ORIGINS;
  if (!raw || raw.trim() === '*' || raw.trim() === '') {
    return '*';
  }
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function createAppServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const allowedOrigins = getAllowedOrigins();
  const roomManager = new RoomManager();

  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: allowedOrigins,
      methods: ['GET', 'POST', 'OPTIONS'],
      credentials: allowedOrigins !== '*',
    })
  );
  app.use(express.json({ limit: '256kb' }));

  // Serve chess.js ES module locally so the frontend needs no external CDN
  app.get('/vendor/chess.js', (_req, res, next) => {
    res.type('application/javascript');
    res.sendFile(chessJsEsmPath, (err) => {
      if (err) next(err);
    });
  });

  // Public runtime configuration (helps resolve shareable invitation URLs accurately)
  app.get('/api/config', (req, res) => {
    const configuredBase = process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL;
    const publicBaseUrl = configuredBase
      ? configuredBase.replace(/\/+$/, '')
      : `${req.protocol}://${req.get('host')}`;
    res.json({
      publicBaseUrl,
      socketPath: '/socket.io',
    });
  });

  app.use('/api', createApiRouter(roomManager));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(express.static(frontendDir));

  // Support clean shareable URLs like /room/ABC123 as well as /?room=ABC123
  app.get(['/room/:roomId', '*'], (_req, res, next) => {
    res.sendFile(path.join(frontendDir, 'index.html'), (err) => {
      if (err) next(err);
    });
  });

  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    console.error('[Server Error]', err);
    res.status(status).json({
      error: status === 500 ? 'Internal server error.' : err.message,
    });
  });

  // Socket.IO Real-Time Multiplayer Server
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: allowedOrigins,
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
    pingInterval: 20000,
    pingTimeout: 25000,
  });

  function emitRoomState(room) {
    io.to(room.roomId).emit('room:state', roomManager.serializeRoom(room));
  }

  io.on('connection', (socket) => {
    socket.on('room:create', (payload = {}, ack) => {
      try {
        const { room, color, playerToken } = roomManager.createRoom(payload);
        const attach = roomManager.attachSocket({
          roomId: room.roomId,
          playerToken,
          playerName: payload.playerName,
          socketId: socket.id,
        });

        socket.join(room.roomId);
        const serialized = roomManager.serializeRoom(room);
        emitRoomState(room);

        if (typeof ack === 'function') {
          ack({
            ok: true,
            roomId: room.roomId,
            color: attach.color || color,
            playerToken,
            state: serialized,
          });
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: err.message || 'Could not create room.' });
        }
      }
    });

    socket.on('room:join', (payload = {}, ack) => {
      try {
        const { roomId, playerName, playerToken } = payload;
        const result = roomManager.attachSocket({
          roomId,
          playerToken,
          playerName,
          socketId: socket.id,
        });

        if (!result.ok) {
          if (typeof ack === 'function') ack(result);
          return;
        }

        socket.join(result.room.roomId);
        const serialized = roomManager.serializeRoom(result.room);
        emitRoomState(result.room);

        if (typeof ack === 'function') {
          ack({
            ok: true,
            reconnected: result.reconnected,
            roomId: result.room.roomId,
            color: result.color,
            playerToken: result.playerToken,
            state: serialized,
          });
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: err.message || 'Could not join room.' });
        }
      }
    });

    socket.on('game:move', (payload = {}, ack) => {
      const result = roomManager.makeMove(payload);
      if (!result.ok) {
        if (result.timedOut && result.room) {
          emitRoomState(result.room);
        }
        if (typeof ack === 'function') ack({ ok: false, error: result.error });
        return;
      }

      emitRoomState(result.room);
      if (typeof ack === 'function') ack({ ok: true, move: result.move });
    });

    socket.on('game:resign', (payload = {}, ack) => {
      const result = roomManager.resign(payload);
      if (!result.ok) {
        if (typeof ack === 'function') ack(result);
        return;
      }
      emitRoomState(result.room);
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('game:draw:offer', (payload = {}, ack) => {
      const result = roomManager.offerDraw(payload);
      if (!result.ok) {
        if (typeof ack === 'function') ack(result);
        return;
      }
      emitRoomState(result.room);
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('game:draw:respond', (payload = {}, ack) => {
      const result = roomManager.respondDraw(payload);
      if (!result.ok) {
        if (typeof ack === 'function') ack(result);
        return;
      }
      emitRoomState(result.room);
      if (typeof ack === 'function') ack({ ok: true, accepted: result.accepted });
    });

    socket.on('game:rematch', (payload = {}, ack) => {
      const result = roomManager.requestRematch(payload);
      if (!result.ok) {
        if (typeof ack === 'function') ack(result);
        return;
      }

      // If colors swapped on rematch, inform each connected socket of its new color
      if (result.restarted) {
        for (const color of ['w', 'b']) {
          const slot = result.room.players[color];
          if (slot?.socketId) {
            io.to(slot.socketId).emit('room:color_assigned', { color });
          }
        }
      }

      emitRoomState(result.room);
      if (typeof ack === 'function') ack({ ok: true, restarted: result.restarted });
    });

    socket.on('room:leave', () => {
      const left = roomManager.leaveRoom(socket.id);
      if (left?.room) {
        socket.leave(left.room.roomId);
        emitRoomState(left.room);
      }
    });

    socket.on('disconnect', () => {
      const disconnected = roomManager.handleDisconnect(socket.id);
      if (disconnected?.room) {
        emitRoomState(disconnected.room);
      }
    });
  });

  // Periodic server clock & room TTL check
  const clockInterval = setInterval(() => {
    const expiredRooms = roomManager.tickTimedRooms();
    for (const room of expiredRooms) {
      emitRoomState(room);
    }
  }, 1000);

  const closeAll = async () => {
    clearInterval(clockInterval);
    closeAiEngine();
    await new Promise((resolve) => io.close(() => resolve()));
    if (httpServer.listening) {
      await new Promise((resolve) => httpServer.close(() => resolve()));
    }
  };

  return { app, httpServer, io, roomManager, closeAll };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  const PORT = Number(process.env.PORT) || 3000;
  const { httpServer, closeAll } = createAppServer();

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Grandmaster Chess server running on port ${PORT} (http://localhost:${PORT})`);
  });

  const shutdown = async () => {
    await closeAll();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
