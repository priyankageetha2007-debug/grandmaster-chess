import { createRequire } from 'node:module';
import { Chess, validateFen } from 'chess.js';

const require = createRequire(import.meta.url);
const loadStockfish = require('stockfish');

const DIFFICULTY_CONFIG = {
  easy: { skillLevel: 1, depth: 2, movetimeMs: 140 },
  medium: { skillLevel: 10, depth: 8, movetimeMs: 420 },
  hard: { skillLevel: 20, depth: 13, movetimeMs: 900 },
};

/**
 * Queued Stockfish 19 WASM engine wrapper so requests never collide on stdout listeners.
 */
class StockfishService {
  constructor() {
    this.engine = null;
    this.readyPromise = null;
    this.queue = Promise.resolve();
    this.activeListener = null;
  }

  _ensureEngine() {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise((resolve, reject) => {
      try {
        const originalFetch = globalThis.fetch;
        this.engine = loadStockfish('lite-single', (line) => {
          if (this.activeListener) {
            this.activeListener(line);
          }
        });
        if (originalFetch) {
          globalThis.fetch = originalFetch;
        }

        let resolved = false;
        let sentReady = false;
        const onInitLine = (line) => {
          if (typeof line !== 'string') return;
          if (!sentReady && line.includes('uciok')) {
            sentReady = true;
            this.engine.processCommand('isready');
            return;
          }
          if (line.includes('readyok') && !resolved) {
            resolved = true;
            this.activeListener = null;
            resolve(this.engine);
          }
        };

        this.activeListener = onInitLine;
        this.engine.processCommand('uci');

        setTimeout(() => {
          if (!resolved) {
            resolved = true;
            this.activeListener = null;
            reject(new Error('Stockfish initialization timed out'));
          }
        }, 5000);
      } catch (err) {
        reject(err);
      }
    }).catch((err) => {
      this.readyPromise = null;
      this.engine = null;
      throw err;
    });

    return this.readyPromise;
  }

  async getBestMove(fen, difficulty = 'medium') {
    const config = DIFFICULTY_CONFIG[difficulty] || DIFFICULTY_CONFIG.medium;

    const runSearch = async () => {
      const engine = await this._ensureEngine();

      return new Promise((resolve, reject) => {
        let settled = false;
        let lastScoreCp = null;
        let lastDepth = config.depth;

        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            this.activeListener = null;
            try {
              engine.processCommand('stop');
            } catch {
              // ignore
            }
            reject(new Error('Stockfish search timed out'));
          }
        }, config.movetimeMs + 3000);

        this.activeListener = (line) => {
          if (typeof line !== 'string') return;

          if (line.startsWith('info ')) {
            const depthMatch = line.match(/\bdepth (\d+)/);
            if (depthMatch) lastDepth = Number(depthMatch[1]);
            const cpMatch = line.match(/\bscore cp (-?\d+)/);
            if (cpMatch) lastScoreCp = Number(cpMatch[1]);
          }

          if (line.startsWith('bestmove ')) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            this.activeListener = null;

            const match = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/);
            if (!match) {
              reject(new Error(`Unexpected Stockfish response: ${line}`));
              return;
            }

            const uci = match[1];
            resolve({
              from: uci.slice(0, 2),
              to: uci.slice(2, 4),
              promotion: uci.length === 5 ? uci[4] : undefined,
              depth: lastDepth,
              scoreCp: lastScoreCp,
            });
          }
        };

        engine.processCommand(`setoption name Skill Level value ${config.skillLevel}`);
        engine.processCommand(`position fen ${fen}`);
        engine.processCommand(`go depth ${config.depth} movetime ${config.movetimeMs}`);
      });
    };

    const task = this.queue.then(runSearch, runSearch);
    this.queue = task.catch(() => {});
    return task;
  }

  terminate() {
    if (this.engine) {
      try {
        this.engine.terminate();
      } catch {
        // ignore
      }
      this.engine = null;
      this.readyPromise = null;
      this.activeListener = null;
    }
  }
}

const stockfishService = new StockfishService();

export function closeAiEngine() {
  stockfishService.terminate();
}

/* --------------------------------------------------------------------------
   Lightweight Minimax Fallback (used only if Stockfish WASM errors/times out)
   -------------------------------------------------------------------------- */

const PIECE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

function fallbackBestMove(fen) {
  const chess = new Chess(fen);
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return null;

  let best = moves[0];
  let bestScore = -Infinity;
  const turn = chess.turn();

  for (const m of moves) {
    chess.move(m);
    let score = 0;
    if (chess.isCheckmate()) {
      score = 100000;
    } else {
      const board = chess.board();
      for (const row of board) {
        for (const piece of row) {
          if (!piece) continue;
          const val = PIECE_VALUES[piece.type] || 0;
          score += piece.color === turn ? val : -val;
        }
      }
    }
    chess.undo();
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }

  return {
    move: {
      from: best.from,
      to: best.to,
      promotion: best.promotion || undefined,
      san: best.san,
    },
    engine: 'minimax-fallback',
    difficulty: 'fallback',
    depth: 1,
    timeMs: 0,
  };
}

/**
 * Select the best AI move for a FEN using Stockfish 19 and validate legality with chess.js.
 */
export async function selectBestMove(fen, difficulty = 'medium') {
  const normalizedDifficulty = ['easy', 'medium', 'hard'].includes(difficulty)
    ? difficulty
    : 'medium';

  const chess = new Chess(fen);
  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) {
    return null;
  }

  const startedAt = Date.now();

  try {
    const sfResult = await stockfishService.getBestMove(fen, normalizedDifficulty);
    const verified = chess.move({
      from: sfResult.from,
      to: sfResult.to,
      promotion: sfResult.promotion,
    });

    return {
      move: {
        from: verified.from,
        to: verified.to,
        promotion: verified.promotion || undefined,
        san: verified.san,
      },
      engine: 'stockfish-19',
      difficulty: normalizedDifficulty,
      depth: sfResult.depth,
      evaluation: sfResult.scoreCp,
      timeMs: Date.now() - startedAt,
    };
  } catch (err) {
    console.warn('[Stockfish Fallback]', err.message);
    return fallbackBestMove(fen);
  }
}

export async function getAiMoveHandler(req, res, next) {
  try {
    const { fen, difficulty = 'medium' } = req.body ?? {};

    if (!fen || typeof fen !== 'string') {
      return res.status(400).json({
        error: 'Invalid request: "fen" string is required.',
      });
    }

    const validation = validateFen(fen);
    if (!validation.ok) {
      return res.status(400).json({
        error: `Invalid FEN string: ${validation.error}`,
      });
    }

    const result = await selectBestMove(fen, difficulty);
    if (!result) {
      return res.status(400).json({
        error: 'No legal moves available for the current board position.',
      });
    }

    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

export function validateGameHandler(req, res) {
  try {
    const { fen, pgn } = req.body ?? {};

    if (fen) {
      const check = validateFen(fen);
      if (!check.ok) {
        return res.status(400).json({ valid: false, error: check.error });
      }
      const chess = new Chess(fen);
      return res.json({
        valid: true,
        turn: chess.turn(),
        isCheck: chess.isCheck(),
        isCheckmate: chess.isCheckmate(),
        isStalemate: chess.isStalemate(),
        isDraw: chess.isDraw(),
        isGameOver: chess.isGameOver(),
      });
    }

    if (pgn) {
      const chess = new Chess();
      chess.loadPgn(pgn);
      return res.json({
        valid: true,
        fen: chess.fen(),
        moves: chess.history(),
        isGameOver: chess.isGameOver(),
      });
    }

    return res.status(400).json({
      valid: false,
      error: 'Provide either "fen" or "pgn" to validate.',
    });
  } catch (err) {
    return res.status(400).json({
      valid: false,
      error: err.message || 'Invalid chess data.',
    });
  }
}
