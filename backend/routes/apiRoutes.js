import { Router } from 'express';
import { getAiMoveHandler, validateGameHandler } from '../controllers/aiController.js';

export function createApiRouter(roomManager) {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'grandmaster-chess-online',
      multiplayer: true,
      engine: 'stockfish-19',
      activeRooms: roomManager ? roomManager.rooms.size : 0,
      timestamp: new Date().toISOString(),
    });
  });

  router.post('/ai/move', getAiMoveHandler);
  router.post('/game/validate', validateGameHandler);

  router.get('/rooms/:roomId', (req, res) => {
    const room = roomManager.getRoom(req.params.roomId);
    if (!room) {
      return res.status(404).json({ ok: false, error: 'Room not found.' });
    }
    return res.json({
      ok: true,
      room: roomManager.serializeRoom(room),
    });
  });

  return router;
}
