import crypto from 'node:crypto';
import { Chess } from 'chess.js';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours idle cleanup

function generateRoomId() {
  let code = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_CHARS[bytes[i] % ROOM_CODE_CHARS.length];
  }
  return code;
}

function generateToken() {
  return crypto.randomBytes(18).toString('hex');
}

function sanitizePlayerName(name, fallback) {
  if (typeof name !== 'string') return fallback;
  const trimmed = name.trim().replace(/\s+/g, ' ').slice(0, 24);
  return trimmed || fallback;
}

function parseTimeControl(value) {
  const raw = String(value ?? '600');
  if (raw === '0') {
    return { raw: '0', baseSeconds: 0, incrementSeconds: 0 };
  }
  const [basePart, incPart] = raw.split('+');
  const baseSeconds = Math.max(0, Math.min(3600, Number(basePart) || 600));
  const incrementSeconds = Math.max(0, Math.min(60, Number(incPart) || 0));
  return { raw, baseSeconds, incrementSeconds };
}

/**
 * Authoritative server-side manager for online multiplayer chess rooms.
 */
export class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.socketToRoom = new Map(); // socketId -> { roomId, color }
  }

  createRoom({ playerName, preferredColor = 'w', timeControl = '600', playerToken } = {}) {
    let roomId = generateRoomId();
    while (this.rooms.has(roomId)) {
      roomId = generateRoomId();
    }

    const tc = parseTimeControl(timeControl);
    const assignedColor =
      preferredColor === 'b'
        ? 'b'
        : preferredColor === 'random'
          ? Math.random() < 0.5
            ? 'w'
            : 'b'
          : 'w';

    const token = typeof playerToken === 'string' && playerToken.length >= 16
      ? playerToken
      : generateToken();

    const room = {
      roomId,
      chess: new Chess(),
      timeControl: tc,
      clocks: {
        w: tc.baseSeconds,
        b: tc.baseSeconds,
        lastTickAt: null,
      },
      players: {
        w: null,
        b: null,
      },
      status: 'waiting', // 'waiting' | 'active' | 'finished'
      result: null,
      drawOfferBy: null,
      rematchVotes: new Set(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    room.players[assignedColor] = {
      playerToken: token,
      socketId: null,
      name: sanitizePlayerName(playerName, assignedColor === 'w' ? 'Player 1' : 'Player 2'),
      connected: false,
      disconnectedAt: null,
    };

    this.rooms.set(roomId, room);
    return { room, color: assignedColor, playerToken: token };
  }

  getRoom(roomId) {
    if (typeof roomId !== 'string') return null;
    const normalized = roomId.trim().toUpperCase();
    return this.rooms.get(normalized) || null;
  }

  attachSocket({ roomId, playerToken, playerName, socketId }) {
    const room = this.getRoom(roomId);
    if (!room) {
      return { ok: false, error: 'Room not found. Check the Room ID or ask for a new link.' };
    }

    room.updatedAt = Date.now();

    // 1. Check if playerToken matches an existing seat (reconnection or page refresh)
    for (const color of ['w', 'b']) {
      const slot = room.players[color];
      if (slot && slot.playerToken === playerToken) {
        if (slot.socketId && slot.socketId !== socketId) {
          this.socketToRoom.delete(slot.socketId);
        }
        slot.socketId = socketId;
        slot.connected = true;
        slot.disconnectedAt = null;
        if (playerName) {
          slot.name = sanitizePlayerName(playerName, slot.name);
        }
        this.socketToRoom.set(socketId, { roomId: room.roomId, color });
        return {
          ok: true,
          reconnected: true,
          room,
          color,
          playerToken: slot.playerToken,
        };
      }
    }

    // 2. Assign to an empty seat if available
    const openColor = !room.players.w ? 'w' : !room.players.b ? 'b' : null;
    if (!openColor) {
      return { ok: false, error: 'This chess room already has 2 players.' };
    }

    const token = typeof playerToken === 'string' && playerToken.length >= 16
      ? playerToken
      : generateToken();

    room.players[openColor] = {
      playerToken: token,
      socketId,
      name: sanitizePlayerName(playerName, openColor === 'w' ? 'White Player' : 'Black Player'),
      connected: true,
      disconnectedAt: null,
    };

    this.socketToRoom.set(socketId, { roomId: room.roomId, color: openColor });

    if (room.players.w && room.players.b && room.status === 'waiting') {
      room.status = 'active';
      if (room.timeControl.baseSeconds > 0 && room.chess.history().length > 0) {
        room.clocks.lastTickAt = Date.now();
      }
    }

    return {
      ok: true,
      reconnected: false,
      room,
      color: openColor,
      playerToken: token,
    };
  }

  handleDisconnect(socketId) {
    const entry = this.socketToRoom.get(socketId);
    if (!entry) return null;
    this.socketToRoom.delete(socketId);

    const room = this.rooms.get(entry.roomId);
    if (!room) return null;

    const slot = room.players[entry.color];
    if (slot && slot.socketId === socketId) {
      slot.connected = false;
      slot.socketId = null;
      slot.disconnectedAt = Date.now();
      room.updatedAt = Date.now();
    }

    return { room, color: entry.color };
  }

  leaveRoom(socketId) {
    return this.handleDisconnect(socketId);
  }

  _syncActiveClock(room) {
    if (room.timeControl.baseSeconds <= 0) return false;
    if (room.status !== 'active' || !room.clocks.lastTickAt) return false;

    const now = Date.now();
    const elapsedSec = (now - room.clocks.lastTickAt) / 1000;
    const turn = room.chess.turn();
    room.clocks[turn] = Math.max(0, room.clocks[turn] - elapsedSec);
    room.clocks.lastTickAt = now;

    if (room.clocks[turn] <= 0) {
      const winner = turn === 'w' ? 'b' : 'w';
      room.status = 'finished';
      room.clocks.lastTickAt = null;
      room.result = {
        type: 'timeout',
        winner,
        reason: `${turn === 'w' ? 'White' : 'Black'} ran out of time`,
      };
      return true;
    }
    return false;
  }

  makeMove({ roomId, playerToken, from, to, promotion }) {
    const room = this.getRoom(roomId);
    if (!room) return { ok: false, error: 'Room not found.' };

    const playerColor = this._getColorForToken(room, playerToken);
    if (!playerColor) {
      return { ok: false, error: 'You are not a registered player in this room.' };
    }

    if (!room.players.w || !room.players.b) {
      return { ok: false, error: 'Waiting for opponent to join the room.' };
    }

    if (room.status === 'finished') {
      return { ok: false, error: 'Game has already finished.' };
    }

    if (room.chess.turn() !== playerColor) {
      return { ok: false, error: 'It is not your turn.' };
    }

    // Sync clock before evaluating move
    const timedOut = this._syncActiveClock(room);
    if (timedOut) {
      return { ok: false, error: 'Time expired.', timedOut: true, room };
    }

    let moveResult;
    try {
      moveResult = room.chess.move({ from, to, promotion });
    } catch {
      return { ok: false, error: 'Illegal chess move.' };
    }

    room.status = 'active';
    room.drawOfferBy = null;
    room.rematchVotes.clear();
    room.updatedAt = Date.now();

    // Update increment & start clock for next player
    if (room.timeControl.baseSeconds > 0) {
      room.clocks[playerColor] += room.timeControl.incrementSeconds;
      room.clocks.lastTickAt = Date.now();
    }

    this._evaluateGameOver(room);
    return { ok: true, move: moveResult, room };
  }

  resign({ roomId, playerToken }) {
    const room = this.getRoom(roomId);
    if (!room) return { ok: false, error: 'Room not found.' };

    const color = this._getColorForToken(room, playerToken);
    if (!color) return { ok: false, error: 'Unauthorized player.' };
    if (room.status === 'finished') return { ok: false, error: 'Game already finished.' };

    const winner = color === 'w' ? 'b' : 'w';
    room.status = 'finished';
    room.clocks.lastTickAt = null;
    room.drawOfferBy = null;
    room.updatedAt = Date.now();
    room.result = {
      type: 'resign',
      winner,
      reason: `${color === 'w' ? 'White' : 'Black'} resigned`,
    };

    return { ok: true, room };
  }

  offerDraw({ roomId, playerToken }) {
    const room = this.getRoom(roomId);
    if (!room) return { ok: false, error: 'Room not found.' };

    const color = this._getColorForToken(room, playerToken);
    if (!color) return { ok: false, error: 'Unauthorized player.' };
    if (room.status !== 'active') return { ok: false, error: 'Game is not active.' };
    if (!room.players.w || !room.players.b) {
      return { ok: false, error: 'Cannot offer draw before opponent joins.' };
    }

    room.drawOfferBy = color;
    room.updatedAt = Date.now();
    return { ok: true, color, room };
  }

  respondDraw({ roomId, playerToken, accept }) {
    const room = this.getRoom(roomId);
    if (!room) return { ok: false, error: 'Room not found.' };

    const color = this._getColorForToken(room, playerToken);
    if (!color) return { ok: false, error: 'Unauthorized player.' };
    if (!room.drawOfferBy || room.drawOfferBy === color) {
      return { ok: false, error: 'No pending draw offer from opponent.' };
    }

    room.drawOfferBy = null;
    room.updatedAt = Date.now();

    if (accept) {
      room.status = 'finished';
      room.clocks.lastTickAt = null;
      room.result = {
        type: 'agreement',
        winner: null,
        reason: 'Draw agreed by both players',
      };
    }

    return { ok: true, accepted: Boolean(accept), room };
  }

  requestRematch({ roomId, playerToken }) {
    const room = this.getRoom(roomId);
    if (!room) return { ok: false, error: 'Room not found.' };

    const color = this._getColorForToken(room, playerToken);
    if (!color) return { ok: false, error: 'Unauthorized player.' };
    if (room.status !== 'finished') {
      return { ok: false, error: 'Rematch is only available after the game ends.' };
    }

    room.rematchVotes.add(color);
    room.updatedAt = Date.now();

    let restarted = false;
    if (room.rematchVotes.has('w') && room.rematchVotes.has('b')) {
      // Swap colors fairly for rematch
      const prevW = room.players.w;
      const prevB = room.players.b;
      room.players.w = prevB;
      room.players.b = prevW;

      if (room.players.w?.socketId) {
        this.socketToRoom.set(room.players.w.socketId, { roomId: room.roomId, color: 'w' });
      }
      if (room.players.b?.socketId) {
        this.socketToRoom.set(room.players.b.socketId, { roomId: room.roomId, color: 'b' });
      }

      room.chess.reset();
      room.clocks = {
        w: room.timeControl.baseSeconds,
        b: room.timeControl.baseSeconds,
        lastTickAt: null,
      };
      room.status = 'active';
      room.result = null;
      room.drawOfferBy = null;
      room.rematchVotes.clear();
      restarted = true;
    }

    return { ok: true, restarted, room };
  }

  tickTimedRooms() {
    const expiredRooms = [];
    const now = Date.now();

    for (const room of this.rooms.values()) {
      if (room.status === 'active' && room.timeControl.baseSeconds > 0 && room.clocks.lastTickAt) {
        if (this._syncActiveClock(room)) {
          expiredRooms.push(room);
        }
      }
      if (now - room.updatedAt > ROOM_TTL_MS) {
        this.rooms.delete(room.roomId);
      }
    }

    return expiredRooms;
  }

  _getColorForToken(room, token) {
    if (!token) return null;
    if (room.players.w?.playerToken === token) return 'w';
    if (room.players.b?.playerToken === token) return 'b';
    return null;
  }

  _evaluateGameOver(room) {
    const chess = room.chess;
    if (!chess.isGameOver()) return;

    room.status = 'finished';
    room.clocks.lastTickAt = null;

    if (chess.isCheckmate()) {
      const winner = chess.turn() === 'w' ? 'b' : 'w';
      room.result = {
        type: 'checkmate',
        winner,
        reason: `Checkmate — ${winner === 'w' ? 'White' : 'Black'} wins!`,
      };
    } else if (chess.isStalemate()) {
      room.result = {
        type: 'stalemate',
        winner: null,
        reason: 'Draw by Stalemate',
      };
    } else if (chess.isInsufficientMaterial()) {
      room.result = {
        type: 'draw',
        winner: null,
        reason: 'Draw — Insufficient Material',
      };
    } else if (chess.isThreefoldRepetition()) {
      room.result = {
        type: 'draw',
        winner: null,
        reason: 'Draw by Threefold Repetition',
      };
    } else {
      room.result = {
        type: 'draw',
        winner: null,
        reason: 'Draw by 50-Move Rule',
      };
    }
  }

  serializeRoom(room) {
    const history = room.chess.history({ verbose: true });
    const lastMove = history.length
      ? { from: history[history.length - 1].from, to: history[history.length - 1].to }
      : null;

    // Calculate live clock snapshot without mutating state
    const clockSnapshot = { w: room.clocks.w, b: room.clocks.b };
    if (
      room.status === 'active' &&
      room.timeControl.baseSeconds > 0 &&
      room.clocks.lastTickAt
    ) {
      const turn = room.chess.turn();
      const elapsed = (Date.now() - room.clocks.lastTickAt) / 1000;
      clockSnapshot[turn] = Math.max(0, clockSnapshot[turn] - elapsed);
    }

    return {
      roomId: room.roomId,
      fen: room.chess.fen(),
      pgn: room.chess.pgn(),
      turn: room.chess.turn(),
      history: history.map((m) => ({
        from: m.from,
        to: m.to,
        san: m.san,
        color: m.color,
        captured: m.captured || null,
        promotion: m.promotion || null,
        flags: m.flags,
      })),
      lastMove,
      isCheck: room.chess.isCheck(),
      status: room.status,
      result: room.result,
      drawOfferBy: room.drawOfferBy,
      rematchVotes: Array.from(room.rematchVotes),
      timeControl: room.timeControl,
      clocks: clockSnapshot,
      players: {
        w: room.players.w
          ? {
              name: room.players.w.name,
              connected: room.players.w.connected,
              joined: true,
            }
          : null,
        b: room.players.b
          ? {
              name: room.players.b.name,
              connected: room.players.b.connected,
              joined: true,
            }
          : null,
      },
    };
  }
}
