import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { createAppServer } from '../server.js';
import { selectBestMove } from '../controllers/aiController.js';
import { RoomManager } from '../rooms/roomManager.js';

async function runChessRuleTests() {
  console.log('1. Testing chess piece movements & illegal move prevention...');
  const chess = new Chess();

  const e4 = chess.move({ from: 'e2', to: 'e4' });
  assert.equal(e4.san, 'e4');
  assert.throws(() => chess.move({ from: 'e7', to: 'e4' }));

  chess.move('e5');
  const nf3 = chess.move({ from: 'g1', to: 'f3' });
  assert.equal(nf3.san, 'Nf3');
  chess.undo();

  chess.move('Bc4');
  chess.move('Nc6');
  chess.move('Qh5');
  chess.move('Nf6');
  const mateMove = chess.move('Qxf7#');
  assert.equal(mateMove.san, 'Qxf7#');
  assert.equal(chess.isCheck(), true);
  assert.equal(chess.isCheckmate(), true);

  console.log('2. Testing undo & reset...');
  chess.undo();
  assert.equal(chess.isCheckmate(), false);
  chess.reset();
  assert.equal(chess.history().length, 0);

  console.log('3. Testing castling, en passant, promotion, stalemate, and draw...');
  const castleGame = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.equal(castleGame.move({ from: 'e1', to: 'g1' }).san, 'O-O');
  assert.equal(castleGame.move({ from: 'e8', to: 'c8' }).san, 'O-O-O');

  const epGame = new Chess('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3');
  const epMove = epGame.move({ from: 'e5', to: 'd6' });
  assert.equal(epMove.flags.includes('e'), true);

  for (const promo of ['q', 'r', 'b', 'n']) {
    const promoGame = new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    const move = promoGame.move({ from: 'a7', to: 'a8', promotion: promo });
    assert.equal(move.promotion, promo);
  }

  const stalemateGame = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  assert.equal(stalemateGame.isStalemate(), true);
  assert.equal(stalemateGame.isDraw(), true);
}

async function runStockfishAiTests() {
  console.log('4. Testing Stockfish 19 AI across Easy, Medium, and Hard...');
  const mateFen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
  for (const difficulty of ['easy', 'medium', 'hard']) {
    const res = await selectBestMove(mateFen, difficulty);
    assert.ok(res && res.move);
    assert.equal(res.engine, 'stockfish-19');
    const verify = new Chess(mateFen);
    const played = verify.move(res.move);
    assert.ok(played);
    if (difficulty === 'hard') {
      assert.equal(verify.isCheckmate(), true, 'Hard Stockfish should find mate in 1');
    }
  }
}

async function runMultiplayerRoomManagerTests() {
  console.log('5. Testing authoritative RoomManager (create, join, moves, disconnect/reconnect, draw, resign)...');
  const rm = new RoomManager();
  const created = rm.createRoom({
    playerName: 'Abdul',
    preferredColor: 'w',
    timeControl: '300',
  });
  const roomId = created.room.roomId;
  const p1Token = created.playerToken;

  const p1Attach = rm.attachSocket({
    roomId,
    playerToken: p1Token,
    playerName: 'Abdul',
    socketId: 'sock-1',
  });
  assert.equal(p1Attach.ok, true);
  assert.equal(p1Attach.color, 'w');

  const p2Attach = rm.attachSocket({
    roomId,
    playerName: 'Friend',
    socketId: 'sock-2',
  });
  assert.equal(p2Attach.ok, true);
  assert.equal(p2Attach.color, 'b');
  const p2Token = p2Attach.playerToken;

  // Reject out-of-turn move from Black before White moves
  const wrongTurn = rm.makeMove({ roomId, playerToken: p2Token, from: 'e7', to: 'e5' });
  assert.equal(wrongTurn.ok, false);

  // Legal move by White
  const m1 = rm.makeMove({ roomId, playerToken: p1Token, from: 'e2', to: 'e4' });
  assert.equal(m1.ok, true);
  assert.equal(m1.move.san, 'e4');

  // Disconnect and reconnect Player 2
  rm.handleDisconnect('sock-2');
  assert.equal(created.room.players.b.connected, false);
  const p2Reconnect = rm.attachSocket({
    roomId,
    playerToken: p2Token,
    socketId: 'sock-2-new',
  });
  assert.equal(p2Reconnect.ok, true);
  assert.equal(p2Reconnect.reconnected, true);
  assert.equal(p2Reconnect.color, 'b');
  assert.equal(created.room.players.b.connected, true);

  // Draw offer & acceptance
  const offer = rm.offerDraw({ roomId, playerToken: p1Token });
  assert.equal(offer.ok, true);
  const accept = rm.respondDraw({ roomId, playerToken: p2Token, accept: true });
  assert.equal(accept.ok, true);
  assert.equal(created.room.status, 'finished');
  assert.equal(created.room.result.type, 'agreement');

  // Rematch vote from both players swaps colors and resets board
  const r1 = rm.requestRematch({ roomId, playerToken: p1Token });
  assert.equal(r1.restarted, false);
  const r2 = rm.requestRematch({ roomId, playerToken: p2Token });
  assert.equal(r2.restarted, true);
  assert.equal(created.room.chess.history().length, 0);
}

async function runHttpIntegrationTests() {
  console.log('6. Testing Express + Socket.IO server endpoints...');
  const { httpServer, closeAll } = createAppServer();
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));

  try {
    const { port } = httpServer.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');
    assert.equal(health.multiplayer, true);
    assert.equal(health.engine, 'stockfish-19');

    const cfg = await fetch(`${baseUrl}/api/config`).then((r) => r.json());
    assert.ok(cfg.publicBaseUrl.includes(`127.0.0.1:${port}`));

    const indexHtml = await fetch(`${baseUrl}/`).then((r) => r.text());
    assert.ok(indexHtml.includes('Grandmaster Chess'));
    assert.ok(indexHtml.includes('/socket.io/socket.io.js'));

    const sioClientRes = await fetch(`${baseUrl}/socket.io/socket.io.js`);
    assert.equal(sioClientRes.status, 200);

    const aiRes = await fetch(`${baseUrl}/api/ai/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: new Chess().fen(), difficulty: 'medium' }),
    });
    assert.equal(aiRes.status, 200);
    const aiData = await aiRes.json();
    assert.equal(aiData.engine, 'stockfish-19');
    assert.ok(aiData.move?.from && aiData.move?.to);
  } finally {
    await closeAll();
  }
}

async function main() {
  await runChessRuleTests();
  await runStockfishAiTests();
  await runMultiplayerRoomManagerTests();
  await runHttpIntegrationTests();
  console.log('ALL BACKEND & ENGINE TESTS PASSED!');
}

main().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
