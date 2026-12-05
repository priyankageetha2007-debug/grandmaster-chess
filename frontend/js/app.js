import { Chess } from '/vendor/chess.js';
import { ChessBoardUI, getPieceAssetPath } from './board.js';
import { ChessTimer } from './timer.js';
import { fetchAiMove } from './api.js';
import { soundFX } from './sound.js';
import { MultiplayerClient } from './multiplayer.js';

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const CAPTURE_ORDER = { q: 0, r: 1, b: 2, n: 3, p: 4 };

const state = {
  view: 'home', // 'home' | 'arena'
  mode: 'local', // 'online' | 'ai' | 'local'
  chess: new Chess(),
  humanColor: 'w',
  aiDifficulty: 'medium',
  flipped: false,
  gameStarted: false,
  timeoutWinner: null,
  isAiThinking: false,
  justMovedSquare: null,
  gameEpoch: 0,
  aiAbortController: null,
  publicBaseUrl: window.location.origin,

  // Online multiplayer snapshot
  onlineRoom: null,
  onlineColor: null,
  socketConnected: false,
  lastMoveCount: 0,
};

// DOM References
const dom = {
  html: document.documentElement,
  homeView: document.getElementById('home-view'),
  arenaView: document.getElementById('arena-view'),

  brandHomeBtn: document.getElementById('brand-home-btn'),
  navHomeBtn: document.getElementById('nav-home-btn'),
  navOnlineBtn: document.getElementById('nav-online-btn'),
  navAiBtn: document.getElementById('nav-ai-btn'),
  navLocalBtn: document.getElementById('nav-local-btn'),
  navInstructionsBtn: document.getElementById('nav-instructions-btn'),
  instructionsSection: document.getElementById('instructions-section'),

  networkStatusPill: document.getElementById('network-status-pill'),
  networkStatusText: document.getElementById('network-status-text'),

  settingsToggleBtn: document.getElementById('settings-toggle-btn'),
  settingsModal: document.getElementById('settings-modal'),
  closeSettingsBtn: document.getElementById('close-settings-btn'),
  settingsThemeSelect: document.getElementById('settings-theme-select'),
  settingsBoardThemeSelect: document.getElementById('settings-board-theme-select'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  themeIcon: document.getElementById('theme-icon'),
  legalHintsToggle: document.getElementById('legal-hints-toggle'),
  soundToggle: document.getElementById('sound-toggle'),

  // Home controls
  playerNameInput: document.getElementById('player-name-input'),
  onlineColorSelect: document.getElementById('online-color-select'),
  onlineTimeSelect: document.getElementById('online-time-select'),
  createRoomBtn: document.getElementById('create-room-btn'),
  joinRoomForm: document.getElementById('join-room-form'),
  joinRoomInput: document.getElementById('join-room-input'),
  joinRoomBtn: document.getElementById('join-room-btn'),
  homeRoomError: document.getElementById('home-room-error'),

  homeAiDifficulty: document.getElementById('home-ai-difficulty'),
  homeAiColor: document.getElementById('home-ai-color'),
  startAiBtn: document.getElementById('start-ai-btn'),
  homeLocalTime: document.getElementById('home-local-time'),
  startLocalBtn: document.getElementById('start-local-btn'),

  // Online room bar
  onlineRoomBar: document.getElementById('online-room-bar'),
  roomIdDisplay: document.getElementById('room-id-display'),
  socketStatusBadge: document.getElementById('socket-status-badge'),
  yourSeatBadge: document.getElementById('your-seat-badge'),
  inviteUrlInput: document.getElementById('invite-url-input'),
  copyInviteBtn: document.getElementById('copy-invite-btn'),
  shareInviteBtn: document.getElementById('share-invite-btn'),

  // Board & Players
  chessboard: document.getElementById('chessboard'),
  promotionOverlay: document.getElementById('promotion-overlay'),
  promotionChoices: document.getElementById('promotion-choices'),

  topCard: document.getElementById('player-top'),
  bottomCard: document.getElementById('player-bottom'),
  topConnDot: document.getElementById('top-conn-dot'),
  bottomConnDot: document.getElementById('bottom-conn-dot'),
  topName: document.getElementById('top-player-name'),
  bottomName: document.getElementById('bottom-player-name'),
  topBadge: document.getElementById('top-turn-badge'),
  bottomBadge: document.getElementById('bottom-turn-badge'),
  topCaptured: document.getElementById('top-captured'),
  bottomCaptured: document.getElementById('bottom-captured'),
  topClock: document.getElementById('top-clock'),
  bottomClock: document.getElementById('bottom-clock'),

  // Sidebar
  modePill: document.getElementById('mode-pill'),
  engineBadge: document.getElementById('engine-badge'),
  statusBanner: document.getElementById('game-status-banner'),
  statusHeadline: document.getElementById('status-headline'),
  statusSubtext: document.getElementById('status-subtext'),
  drawOfferBanner: document.getElementById('draw-offer-banner'),
  acceptDrawBtn: document.getElementById('accept-draw-btn'),
  declineDrawBtn: document.getElementById('decline-draw-btn'),

  offlineActions: document.getElementById('offline-actions'),
  onlineActions: document.getElementById('online-actions'),
  undoBtn: document.getElementById('undo-btn'),
  restartBtn: document.getElementById('restart-btn'),
  flipBoardBtn: document.getElementById('flip-board-btn'),
  backHomeBtn: document.getElementById('back-home-btn'),

  offerDrawBtn: document.getElementById('offer-draw-btn'),
  resignBtn: document.getElementById('resign-btn'),
  rematchBtn: document.getElementById('rematch-btn'),
  onlineFlipBtn: document.getElementById('online-flip-btn'),
  leaveRoomBtn: document.getElementById('leave-room-btn'),

  arenaConfigPanel: document.getElementById('arena-config-panel'),
  arenaAiDifficultyGroup: document.getElementById('arena-ai-difficulty-group'),
  arenaPlayerColorGroup: document.getElementById('arena-player-color-group'),
  arenaTimeGroup: document.getElementById('arena-time-group'),
  aiDifficultySelect: document.getElementById('ai-difficulty-select'),
  playerColorSelect: document.getElementById('player-color-select'),
  timeControlSelect: document.getElementById('time-control-select'),
  boardThemeSelect: document.getElementById('board-theme-select'),

  moveCountBadge: document.getElementById('move-count-badge'),
  copyPgnBtn: document.getElementById('copy-pgn-btn'),
  moveHistoryList: document.getElementById('move-history-list'),
};

const timer = new ChessTimer({
  onTick: (times, activeColor) => renderClocks(times, activeColor),
  onTimeout: (flaggedColor) => handleLocalTimeout(flaggedColor),
});

const boardUI = new ChessBoardUI({
  boardEl: dom.chessboard,
  promotionOverlayEl: dom.promotionOverlay,
  promotionChoicesEl: dom.promotionChoices,
  getLegalMovesForSquare: (sq) => state.chess.moves({ square: sq, verbose: true }),
  canInteractWithPiece: (piece) => canPlayerMovePiece(piece),
  onMoveAttempt: (from, to) => handleMoveAttempt(from, to),
});

const multiplayer = new MultiplayerClient({
  onRoomState: (roomState) => handleServerRoomState(roomState),
  onColorAssigned: (newColor) => {
    state.onlineColor = newColor;
    state.flipped = newColor === 'b';
    boardUI.setFlipped(state.flipped);
  },
  onConnectionChange: (connected, statusText) => {
    state.socketConnected = connected;
    if (dom.socketStatusBadge) {
      dom.socketStatusBadge.textContent = connected ? 'Connected' : 'Reconnecting...';
      dom.socketStatusBadge.className = `socket-badge ${statusText}`;
    }
  },
});

/* --------------------------------------------------------------------------
   Navigation & View Switching
   -------------------------------------------------------------------------- */

function switchView(view) {
  state.view = view;
  dom.homeView.classList.toggle('hidden', view !== 'home');
  dom.arenaView.classList.toggle('hidden', view !== 'arena');
  updateNavHighlight();
}

function updateNavHighlight() {
  dom.navHomeBtn.classList.toggle('active', state.view === 'home');
  dom.navOnlineBtn.classList.toggle('active', state.view === 'arena' && state.mode === 'online');
  dom.navAiBtn.classList.toggle('active', state.view === 'arena' && state.mode === 'ai');
  dom.navLocalBtn.classList.toggle('active', state.view === 'arena' && state.mode === 'local');
}

function getPlayerDisplayName() {
  const raw = dom.playerNameInput.value.trim();
  return raw || 'Player';
}

/* --------------------------------------------------------------------------
   Game Rules & Interaction Helpers
   -------------------------------------------------------------------------- */

function isGameFinished() {
  if (state.mode === 'online' && state.onlineRoom) {
    return state.onlineRoom.status === 'finished';
  }
  return state.chess.isGameOver() || state.timeoutWinner !== null;
}

function canPlayerMovePiece(piece) {
  if (!piece || isGameFinished() || state.isAiThinking) return false;
  if (piece.color !== state.chess.turn()) return false;

  if (state.mode === 'online') {
    if (!state.onlineRoom || state.onlineRoom.status !== 'active') return false;
    if (!state.onlineRoom.players.w || !state.onlineRoom.players.b) return false;
    return piece.color === state.onlineColor;
  }

  if (state.mode === 'ai') {
    return piece.color === state.humanColor;
  }

  return true; // local 2P
}

function findCheckSquare() {
  if (!state.chess.isCheck()) return null;
  const turn = state.chess.turn();
  const board = state.chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (cell && cell.type === 'k' && cell.color === turn) {
        return cell.square;
      }
    }
  }
  return null;
}

function getLastMoveSquares() {
  if (state.mode === 'online' && state.onlineRoom) {
    return state.onlineRoom.lastMove;
  }
  const history = state.chess.history({ verbose: true });
  if (history.length === 0) return null;
  const last = history[history.length - 1];
  return { from: last.from, to: last.to };
}

async function handleMoveAttempt(from, to) {
  if (isGameFinished() || state.isAiThinking) return;

  const legalMoves = state.chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (legalMoves.length === 0) {
    renderBoardOnly();
    return;
  }

  let promotion;
  if (legalMoves.some((m) => m.promotion)) {
    const color = state.chess.turn();
    promotion = await boardUI.showPromotionDialog(color);
    if (!promotion) {
      renderBoardOnly();
      return;
    }
  }

  if (state.mode === 'online') {
    try {
      await multiplayer.sendMove({ from, to, promotion });
    } catch (err) {
      dom.statusSubtext.textContent = err.message;
      renderBoardOnly();
    }
    return;
  }

  executeLocalOrAiMove({ from, to, promotion });
}

function executeLocalOrAiMove(moveSpec) {
  let moveResult;
  try {
    moveResult = state.chess.move(moveSpec);
  } catch {
    renderBoardOnly();
    return false;
  }

  state.justMovedSquare = moveResult.to;
  if (!state.gameStarted) {
    state.gameStarted = true;
    timer.start(state.chess.turn());
  } else {
    timer.switchTurn(state.chess.turn(), moveResult.color);
  }

  playMoveAudio(moveResult);
  boardUI.clearSelection();

  if (isGameFinished()) {
    timer.stop();
  }

  renderAll();

  if (!isGameFinished() && state.mode === 'ai' && state.chess.turn() !== state.humanColor) {
    requestAiTurn();
  }

  return true;
}

function playMoveAudio(move, isGameOver = false, isCheck = false) {
  if (isGameOver || state.chess.isGameOver()) {
    soundFX.playGameOver();
  } else if (isCheck || state.chess.isCheck()) {
    soundFX.playCheck();
  } else if (move?.promotion) {
    soundFX.playPromote();
  } else if (move?.flags?.includes('k') || move?.flags?.includes('q')) {
    soundFX.playCastle();
  } else if (move?.captured) {
    soundFX.playCapture();
  } else {
    soundFX.playMove();
  }
}

/* --------------------------------------------------------------------------
   AI Opponent Mode (Stockfish 19 via Express API)
   -------------------------------------------------------------------------- */

async function requestAiTurn() {
  if (isGameFinished() || state.mode !== 'ai') return;
  if (state.chess.turn() === state.humanColor) return;

  cancelPendingAi();
  const epoch = state.gameEpoch;
  const fen = state.chess.fen();
  const controller = new AbortController();
  state.aiAbortController = controller;
  state.isAiThinking = true;
  renderStatus();
  renderUndoButton();

  try {
    const [data] = await Promise.all([
      fetchAiMove(fen, state.aiDifficulty, controller.signal),
      new Promise((resolve) => setTimeout(resolve, 200)),
    ]);

    if (epoch !== state.gameEpoch || isGameFinished() || state.mode !== 'ai') return;

    state.isAiThinking = false;
    state.aiAbortController = null;
    if (data.engine) {
      dom.engineBadge.textContent = data.engine === 'stockfish-19' ? 'Stockfish 19' : 'AI Engine';
    }
    executeLocalOrAiMove(data.move);
  } catch (err) {
    if (err.name === 'AbortError' || epoch !== state.gameEpoch) return;
    state.isAiThinking = false;
    state.aiAbortController = null;
    dom.statusHeadline.textContent = 'AI Engine Unavailable';
    dom.statusSubtext.textContent = err.message || 'Could not reach Stockfish backend.';
    renderUndoButton();
  }
}

function cancelPendingAi() {
  if (state.aiAbortController) {
    state.aiAbortController.abort();
    state.aiAbortController = null;
  }
  state.isAiThinking = false;
}

function startAiMatch({ difficulty, colorChoice, timeControl }) {
  leaveOnlineIfActive();
  state.mode = 'ai';
  state.aiDifficulty = difficulty || dom.aiDifficultySelect.value;
  dom.aiDifficultySelect.value = state.aiDifficulty;
  dom.playerColorSelect.value = colorChoice || dom.playerColorSelect.value;
  dom.timeControlSelect.value = timeControl || dom.timeControlSelect.value;

  const chosen = dom.playerColorSelect.value;
  state.humanColor = chosen === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : chosen;
  state.flipped = state.humanColor === 'b';

  resetOfflineBoard({ autoStartClock: true });
  switchView('arena');
  configureArenaChrome();

  if (state.humanColor === 'b') {
    requestAiTurn();
  }
}

function startLocalMatch({ timeControl }) {
  leaveOnlineIfActive();
  state.mode = 'local';
  state.humanColor = 'w';
  state.flipped = false;
  if (timeControl !== undefined) {
    dom.timeControlSelect.value = timeControl;
  }

  resetOfflineBoard({ autoStartClock: false });
  switchView('arena');
  configureArenaChrome();
}

function resetOfflineBoard({ autoStartClock = false } = {}) {
  state.gameEpoch++;
  cancelPendingAi();
  boardUI.hidePromotionDialog();
  boardUI.clearSelection();

  state.chess.reset();
  state.timeoutWinner = null;
  state.justMovedSquare = null;
  state.gameStarted = autoStartClock;

  boardUI.setFlipped(state.flipped);
  timer.configure(dom.timeControlSelect.value);
  if (autoStartClock) {
    timer.start('w');
  }

  renderAll();
}

function handleUndo() {
  if (state.mode === 'online') return;
  const history = state.chess.history();
  if (history.length === 0) return;

  state.gameEpoch++;
  cancelPendingAi();
  boardUI.hidePromotionDialog();
  boardUI.clearSelection();
  state.timeoutWinner = null;
  state.justMovedSquare = null;

  if (state.mode === 'ai') {
    if (state.chess.turn() === state.humanColor && history.length >= 2) {
      state.chess.undo();
      state.chess.undo();
    } else if (state.chess.turn() !== state.humanColor) {
      state.chess.undo();
    } else {
      renderAll();
      return;
    }
  } else {
    state.chess.undo();
  }

  if (state.chess.history().length === 0) {
    state.gameStarted = false;
    timer.reset();
  } else if (state.gameStarted) {
    timer.switchTurn(state.chess.turn(), null);
  }

  renderAll();
}

function handleLocalTimeout(flaggedColor) {
  if (state.mode === 'online' || isGameFinished()) return;
  cancelPendingAi();
  boardUI.hidePromotionDialog();
  boardUI.clearSelection();
  state.timeoutWinner = flaggedColor === 'w' ? 'b' : 'w';
  soundFX.playGameOver();
  renderAll();
}

/* --------------------------------------------------------------------------
   Online Multiplayer Mode (Socket.IO)
   -------------------------------------------------------------------------- */

function buildInvitationUrl(roomId) {
  const base = (state.publicBaseUrl || window.location.origin).replace(/\/+$/, '');
  return `${base}/?room=${encodeURIComponent(roomId)}`;
}

function extractRoomId(rawInput) {
  const text = String(rawInput || '').trim();
  if (!text) return '';

  try {
    if (text.includes('http://') || text.includes('https://') || text.includes('?room=')) {
      const url = new URL(text.startsWith('http') ? text : `https://dummy.local/${text.replace(/^\/+/, '')}`);
      const qRoom = url.searchParams.get('room');
      if (qRoom) return qRoom.trim().toUpperCase();
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] === 'room' && parts[1]) return parts[1].trim().toUpperCase();
    }
  } catch {
    // fallback to raw code
  }

  const pathMatch = text.match(/room\/([A-Za-z0-9]+)/i);
  if (pathMatch) return pathMatch[1].toUpperCase();
  return text.toUpperCase();
}

function showHomeRoomError(msg) {
  if (!msg) {
    dom.homeRoomError.textContent = '';
    dom.homeRoomError.classList.add('hidden');
    return;
  }
  dom.homeRoomError.textContent = msg;
  dom.homeRoomError.classList.remove('hidden');
}

async function createOnlineRoom() {
  showHomeRoomError('');
  dom.createRoomBtn.disabled = true;
  dom.createRoomBtn.textContent = 'Creating Room...';

  try {
    const res = await multiplayer.createRoom({
      playerName: getPlayerDisplayName(),
      preferredColor: dom.onlineColorSelect.value,
      timeControl: dom.onlineTimeSelect.value,
    });

    enterOnlineArena(res.roomId, res.color, res.state);
  } catch (err) {
    showHomeRoomError(err.message || 'Could not create private room.');
  } finally {
    dom.createRoomBtn.disabled = false;
    dom.createRoomBtn.textContent = 'Create Private Room';
  }
}

async function joinOnlineRoom(rawRoomId) {
  const roomId = extractRoomId(rawRoomId);
  if (!roomId) {
    showHomeRoomError('Please enter a valid Room ID or invitation link.');
    return;
  }

  showHomeRoomError('');
  dom.joinRoomBtn.disabled = true;

  try {
    const res = await multiplayer.joinRoom({
      roomId,
      playerName: getPlayerDisplayName(),
    });

    enterOnlineArena(res.roomId, res.color, res.state);
  } catch (err) {
    showHomeRoomError(err.message || 'Could not join room.');
    switchView('home');
  } finally {
    dom.joinRoomBtn.disabled = false;
  }
}

function enterOnlineArena(roomId, color, roomState) {
  cancelPendingAi();
  timer.stop();
  state.mode = 'online';
  state.onlineColor = color;
  state.flipped = color === 'b';
  state.lastMoveCount = roomState?.history?.length || 0;
  boardUI.setFlipped(state.flipped);

  // Sync browser URL cleanly so refresh reconnects automatically
  window.history.replaceState(null, '', `/?room=${encodeURIComponent(roomId)}`);

  dom.roomIdDisplay.textContent = roomId;
  dom.inviteUrlInput.value = buildInvitationUrl(roomId);
  dom.shareInviteBtn.classList.toggle('hidden', typeof navigator.share !== 'function');

  switchView('arena');
  configureArenaChrome();
  handleServerRoomState(roomState);
}

function leaveOnlineIfActive() {
  if (state.mode === 'online' || multiplayer.activeRoomId) {
    multiplayer.leaveRoom();
    state.onlineRoom = null;
    state.onlineColor = null;
    if (window.location.search.includes('room=') || window.location.pathname.startsWith('/room/')) {
      window.history.replaceState(null, '', '/');
    }
  }
  timer.stop();
}

function handleServerRoomState(roomState) {
  if (!roomState || state.mode !== 'online') return;

  const prevCount = state.lastMoveCount;
  const newCount = roomState.history?.length || 0;
  state.onlineRoom = roomState;

  // Rebuild local chess.js view cleanly from server PGN/FEN
  state.chess = new Chess();
  if (roomState.pgn) {
    try {
      state.chess.loadPgn(roomState.pgn);
    } catch {
      state.chess = new Chess(roomState.fen);
    }
  } else if (roomState.fen) {
    state.chess = new Chess(roomState.fen);
  }

  if (newCount > prevCount && roomState.history?.length) {
    const latest = roomState.history[roomState.history.length - 1];
    state.justMovedSquare = latest.to;
    playMoveAudio(latest, roomState.status === 'finished', roomState.isCheck);
  } else {
    state.justMovedSquare = null;
  }
  state.lastMoveCount = newCount;

  // Sync display clock to server snapshot
  timer.baseSeconds = roomState.timeControl?.baseSeconds || 0;
  timer.incrementSeconds = roomState.timeControl?.incrementSeconds || 0;
  timer.times = {
    w: roomState.clocks?.w ?? timer.baseSeconds,
    b: roomState.clocks?.b ?? timer.baseSeconds,
  };
  if (roomState.status === 'active' && newCount > 0 && !timer.isUnlimited()) {
    timer.start(roomState.turn);
  } else {
    timer.stop();
    timer.activeColor = roomState.turn;
  }

  state.gameStarted = roomState.status === 'active' && newCount > 0;
  dom.yourSeatBadge.textContent = `You: ${state.onlineColor === 'w' ? 'White' : 'Black'}`;

  renderAll();
}

/* --------------------------------------------------------------------------
   Arena Chrome & Rendering
   -------------------------------------------------------------------------- */

function configureArenaChrome() {
  const isOnline = state.mode === 'online';
  const isAi = state.mode === 'ai';

  dom.onlineRoomBar.classList.toggle('hidden', !isOnline);
  dom.offlineActions.classList.toggle('hidden', isOnline);
  dom.onlineActions.classList.toggle('hidden', !isOnline);

  dom.arenaAiDifficultyGroup.classList.toggle('hidden', !isAi);
  dom.arenaPlayerColorGroup.classList.toggle('hidden', !isAi);
  dom.arenaTimeGroup.classList.toggle('hidden', isOnline);

  dom.modePill.textContent =
    isOnline ? 'Online Multiplayer' : isAi ? 'Player vs Computer' : 'Local 2 Players';
  dom.engineBadge.textContent = isOnline
    ? 'Socket.IO Auth'
    : isAi
      ? 'Stockfish 19'
      : 'Offline Ready';

  updateNavHighlight();
}

function renderAll() {
  renderBoardOnly();
  renderPlayersAndClocks();
  renderStatus();
  renderMoveHistory();
  renderUndoButton();
  renderOnlineControls();
}

function renderBoardOnly() {
  boardUI.render({
    board: state.chess.board(),
    lastMove: getLastMoveSquares(),
    checkSquare: findCheckSquare(),
    justMovedSquare: state.justMovedSquare,
  });
}

function computeCapturedPieces() {
  const history = state.chess.history({ verbose: true });
  const capturedByWhite = [];
  const capturedByBlack = [];
  let whiteMaterial = 0;
  let blackMaterial = 0;

  for (const move of history) {
    if (move.captured) {
      if (move.color === 'w') {
        capturedByWhite.push({ color: 'b', type: move.captured });
        whiteMaterial += PIECE_VALUES[move.captured] || 0;
      } else {
        capturedByBlack.push({ color: 'w', type: move.captured });
        blackMaterial += PIECE_VALUES[move.captured] || 0;
      }
    }
  }

  const sortFn = (a, b) => CAPTURE_ORDER[a.type] - CAPTURE_ORDER[b.type];
  capturedByWhite.sort(sortFn);
  capturedByBlack.sort(sortFn);

  return {
    w: { pieces: capturedByWhite, diff: whiteMaterial - blackMaterial },
    b: { pieces: capturedByBlack, diff: blackMaterial - whiteMaterial },
  };
}

function renderCapturedTray(containerEl, capturedInfo) {
  containerEl.innerHTML = '';
  for (const item of capturedInfo.pieces) {
    const img = document.createElement('img');
    img.src = getPieceAssetPath(item.color, item.type);
    img.alt = item.type;
    img.className = 'captured-piece-icon';
    containerEl.appendChild(img);
  }
  if (capturedInfo.diff > 0) {
    const adv = document.createElement('span');
    adv.className = 'material-advantage';
    adv.textContent = `+${capturedInfo.diff}`;
    containerEl.appendChild(adv);
  }
}

function getPlayerInfo(color) {
  if (state.mode === 'online' && state.onlineRoom) {
    const slot = state.onlineRoom.players?.[color];
    const isYou = color === state.onlineColor;
    if (!slot) {
      return {
        label: `Waiting for ${color === 'w' ? 'White' : 'Black'}...`,
        showDot: true,
        connected: false,
      };
    }
    return {
      label: `${slot.name}${isYou ? ' (You)' : ''}`,
      showDot: true,
      connected: Boolean(slot.connected),
    };
  }

  if (state.mode === 'ai') {
    const diff = state.aiDifficulty.charAt(0).toUpperCase() + state.aiDifficulty.slice(1);
    return {
      label: color === state.humanColor ? `${getPlayerDisplayName()} (You)` : `Stockfish AI (${diff})`,
      showDot: false,
      connected: true,
    };
  }

  return {
    label: color === 'w' ? 'White (Player 1)' : 'Black (Player 2)',
    showDot: false,
    connected: true,
  };
}

function renderPlayersAndClocks() {
  const topColor = state.flipped ? 'w' : 'b';
  const bottomColor = state.flipped ? 'b' : 'w';
  const turn = state.chess.turn();
  const gameOver = isGameFinished();
  const captured = computeCapturedPieces();

  const topInfo = getPlayerInfo(topColor);
  const bottomInfo = getPlayerInfo(bottomColor);

  dom.topName.textContent = topInfo.label;
  dom.bottomName.textContent = bottomInfo.label;

  dom.topConnDot.classList.toggle('hidden', !topInfo.showDot);
  dom.bottomConnDot.classList.toggle('hidden', !bottomInfo.showDot);
  if (topInfo.showDot) {
    dom.topConnDot.className = `conn-dot ${topInfo.connected ? 'online' : 'offline'}`;
  }
  if (bottomInfo.showDot) {
    dom.bottomConnDot.className = `conn-dot ${bottomInfo.connected ? 'online' : 'offline'}`;
  }

  const topAvatarImg = dom.topCard.querySelector('.player-avatar img');
  const bottomAvatarImg = dom.bottomCard.querySelector('.player-avatar img');
  const topAvatarWrap = dom.topCard.querySelector('.player-avatar');
  const bottomAvatarWrap = dom.bottomCard.querySelector('.player-avatar');

  topAvatarImg.src = getPieceAssetPath(topColor, 'k');
  bottomAvatarImg.src = getPieceAssetPath(bottomColor, 'k');
  topAvatarWrap.className = `player-avatar player-avatar-${topColor === 'w' ? 'white' : 'black'}`;
  bottomAvatarWrap.className = `player-avatar player-avatar-${bottomColor === 'w' ? 'white' : 'black'}`;

  const waiting = state.mode === 'online' && state.onlineRoom?.status === 'waiting';
  const topActive = !gameOver && !waiting && turn === topColor;
  const bottomActive = !gameOver && !waiting && turn === bottomColor;

  dom.topCard.classList.toggle('active-turn', topActive);
  dom.bottomCard.classList.toggle('active-turn', bottomActive);
  dom.topBadge.classList.toggle('hidden', !topActive);
  dom.bottomBadge.classList.toggle('hidden', !bottomActive);

  renderCapturedTray(dom.topCaptured, captured[topColor]);
  renderCapturedTray(dom.bottomCaptured, captured[bottomColor]);

  renderClocks(timer.times, timer.activeColor);
}

function renderClocks(times, activeColor) {
  const topColor = state.flipped ? 'w' : 'b';
  const bottomColor = state.flipped ? 'b' : 'w';
  const unlimited = timer.isUnlimited();
  const finished = isGameFinished();

  const updateClockEl = (el, color) => {
    const val = times[color];
    el.textContent = ChessTimer.formatTime(val, unlimited);
    const isActive = !finished && state.gameStarted && activeColor === color && !unlimited;
    el.classList.toggle('active', isActive);
    el.classList.toggle('low-time', !unlimited && val > 0 && val <= 20 && !finished);
  };

  updateClockEl(dom.topClock, topColor);
  updateClockEl(dom.bottomClock, bottomColor);
}

function renderStatus() {
  const chess = state.chess;
  const turnName = chess.turn() === 'w' ? 'White' : 'Black';

  dom.statusBanner.className = 'status-banner';

  if (state.mode === 'online' && state.onlineRoom) {
    const room = state.onlineRoom;
    const oppColor = state.onlineColor === 'w' ? 'b' : 'w';
    const oppSlot = room.players?.[oppColor];

    if (room.status === 'finished' && room.result) {
      dom.statusBanner.classList.add(room.result.winner ? 'status-gameover' : 'status-draw');
      dom.statusHeadline.textContent = room.result.reason;
      dom.statusSubtext.textContent = 'Click Rematch to swap sides and play again.';
      return;
    }

    if (!room.players?.w || !room.players?.b) {
      dom.statusBanner.classList.add('status-normal');
      dom.statusHeadline.textContent = 'Waiting for friend to join...';
      dom.statusSubtext.textContent = 'Copy and share the invitation link above.';
      return;
    }

    if (oppSlot && !oppSlot.connected) {
      dom.statusBanner.classList.add('status-check');
      dom.statusHeadline.textContent = 'Opponent disconnected';
      dom.statusSubtext.textContent = 'Waiting for your friend to reconnect...';
      return;
    }

    const yourTurn = chess.turn() === state.onlineColor;
    if (chess.isCheck()) {
      dom.statusBanner.classList.add('status-check');
      dom.statusHeadline.textContent = `Check! ${yourTurn ? 'Your turn' : "Opponent's turn"}`;
      dom.statusSubtext.textContent = `${turnName} king is under direct attack.`;
      return;
    }

    dom.statusBanner.classList.add('status-normal');
    dom.statusHeadline.textContent = yourTurn ? `Your turn (${turnName})` : `Opponent's turn (${turnName})`;
    dom.statusSubtext.textContent = yourTurn
      ? 'Drag and drop or click a piece to move.'
      : 'Waiting for opponent move...';
    return;
  }

  if (state.timeoutWinner) {
    const winnerName = state.timeoutWinner === 'w' ? 'White' : 'Black';
    dom.statusBanner.classList.add('status-gameover');
    dom.statusHeadline.textContent = `Time Out — ${winnerName} wins!`;
    dom.statusSubtext.textContent = 'Press Restart to play again.';
    return;
  }

  if (chess.isCheckmate()) {
    const winnerName = chess.turn() === 'w' ? 'Black' : 'White';
    dom.statusBanner.classList.add('status-gameover');
    dom.statusHeadline.textContent = `Checkmate — ${winnerName} wins!`;
    dom.statusSubtext.textContent = 'Press Restart for a rematch.';
    return;
  }

  if (chess.isStalemate()) {
    dom.statusBanner.classList.add('status-draw');
    dom.statusHeadline.textContent = 'Draw by Stalemate';
    dom.statusSubtext.textContent = `${turnName} has no legal moves and is not in check.`;
    return;
  }

  if (chess.isInsufficientMaterial()) {
    dom.statusBanner.classList.add('status-draw');
    dom.statusHeadline.textContent = 'Draw — Insufficient Material';
    dom.statusSubtext.textContent = 'Neither side can force checkmate.';
    return;
  }

  if (chess.isThreefoldRepetition()) {
    dom.statusBanner.classList.add('status-draw');
    dom.statusHeadline.textContent = 'Draw by Threefold Repetition';
    dom.statusSubtext.textContent = 'Same position occurred three times.';
    return;
  }

  if (chess.isDraw()) {
    dom.statusBanner.classList.add('status-draw');
    dom.statusHeadline.textContent = 'Game Drawn (50-Move Rule)';
    dom.statusSubtext.textContent = 'Fifty moves elapsed without pawn move or capture.';
    return;
  }

  if (state.isAiThinking) {
    dom.statusBanner.classList.add('status-normal');
    dom.statusHeadline.textContent = 'Stockfish AI is thinking...';
    dom.statusSubtext.textContent = `Calculating best move (${state.aiDifficulty} difficulty).`;
    return;
  }

  if (chess.isCheck()) {
    dom.statusBanner.classList.add('status-check');
    dom.statusHeadline.textContent = `Check! ${turnName} to move`;
    dom.statusSubtext.textContent = `${turnName} king is under direct attack.`;
    return;
  }

  dom.statusBanner.classList.add('status-normal');
  dom.statusHeadline.textContent = `${turnName} to move`;
  dom.statusSubtext.textContent = 'Drag and drop or click a piece to move.';
}

function renderOnlineControls() {
  if (state.mode !== 'online' || !state.onlineRoom) {
    dom.drawOfferBanner.classList.add('hidden');
    return;
  }

  const room = state.onlineRoom;
  const finished = room.status === 'finished';
  const active = room.status === 'active' && room.players?.w && room.players?.b;

  const incomingDraw =
    !finished && room.drawOfferBy && room.drawOfferBy !== state.onlineColor;
  dom.drawOfferBanner.classList.toggle('hidden', !incomingDraw);

  dom.offerDrawBtn.disabled = !active || room.drawOfferBy === state.onlineColor;
  dom.offerDrawBtn.textContent =
    room.drawOfferBy === state.onlineColor ? 'Draw Offered...' : 'Offer Draw';

  dom.resignBtn.disabled = !active;
  dom.rematchBtn.classList.toggle('hidden', !finished);

  if (finished) {
    const voted = room.rematchVotes?.includes(state.onlineColor);
    dom.rematchBtn.disabled = voted;
    dom.rematchBtn.textContent = voted ? 'Waiting for Opponent...' : 'Rematch';
  }
}

function renderMoveHistory() {
  const history = state.chess.history();
  dom.moveCountBadge.textContent = `${history.length} ${history.length === 1 ? 'move' : 'moves'}`;

  if (history.length === 0) {
    dom.moveHistoryList.innerHTML =
      '<div class="empty-history">No moves played yet. White opens the game.</div>';
    return;
  }

  const fragment = document.createDocumentFragment();
  for (let i = 0; i < history.length; i += 2) {
    const row = document.createElement('div');
    row.className = 'move-row';

    const numEl = document.createElement('span');
    numEl.className = 'move-num';
    numEl.textContent = `${Math.floor(i / 2) + 1}.`;

    const whiteEl = document.createElement('span');
    whiteEl.className = `move-san ${i === history.length - 1 ? 'latest' : ''}`;
    whiteEl.textContent = history[i];

    const blackEl = document.createElement('span');
    blackEl.className = `move-san ${i + 1 === history.length - 1 ? 'latest' : ''}`;
    blackEl.textContent = history[i + 1] || '';

    row.appendChild(numEl);
    row.appendChild(whiteEl);
    row.appendChild(blackEl);
    fragment.appendChild(row);
  }

  dom.moveHistoryList.innerHTML = '';
  dom.moveHistoryList.appendChild(fragment);
  dom.moveHistoryList.scrollTop = dom.moveHistoryList.scrollHeight;
}

function renderUndoButton() {
  const len = state.chess.history().length;
  if (state.mode === 'online' || state.isAiThinking) {
    dom.undoBtn.disabled = true;
    return;
  }
  if (state.mode === 'ai') {
    const minHistory = state.humanColor === 'w' ? 1 : 2;
    dom.undoBtn.disabled = len < minHistory;
  } else {
    dom.undoBtn.disabled = len === 0;
  }
}

/* --------------------------------------------------------------------------
   Theme, Network Status & Preferences
   -------------------------------------------------------------------------- */

function applyUiTheme(theme) {
  const resolved = theme === 'light' ? 'light' : 'dark';
  dom.html.setAttribute('data-theme', resolved);
  dom.themeIcon.innerHTML = resolved === 'dark' ? '&#9788;' : '&#9790;';
  dom.settingsThemeSelect.value = resolved;
  try {
    localStorage.setItem('chess_ui_theme', resolved);
  } catch {
    // ignore
  }
}

function applyBoardTheme(theme) {
  const resolved = ['wood', 'emerald', 'slate'].includes(theme) ? theme : 'wood';
  dom.html.setAttribute('data-board-theme', resolved);
  dom.boardThemeSelect.value = resolved;
  dom.settingsBoardThemeSelect.value = resolved;
  try {
    localStorage.setItem('chess_board_theme', resolved);
  } catch {
    // ignore
  }
}

function updateBrowserNetworkPill() {
  const online = navigator.onLine !== false;
  dom.networkStatusPill.className = `network-pill ${online ? 'online' : 'offline'}`;
  dom.networkStatusText.textContent = online ? 'Online' : 'Offline';
}

function loadPreferences() {
  try {
    const savedUi = localStorage.getItem('chess_ui_theme');
    if (savedUi) applyUiTheme(savedUi);
    const savedBoard = localStorage.getItem('chess_board_theme');
    if (savedBoard) applyBoardTheme(savedBoard);
    const savedName = localStorage.getItem('chess_player_name');
    if (savedName) dom.playerNameInput.value = savedName;
  } catch {
    // ignore
  }
}

/* --------------------------------------------------------------------------
   Event Listeners & Boot
   -------------------------------------------------------------------------- */

function bindEvents() {
  // Navigation
  dom.brandHomeBtn.addEventListener('click', () => {
    leaveOnlineIfActive();
    switchView('home');
  });
  dom.navHomeBtn.addEventListener('click', () => {
    leaveOnlineIfActive();
    switchView('home');
  });
  dom.navOnlineBtn.addEventListener('click', () => {
    if (state.mode === 'online' && state.onlineRoom) {
      switchView('arena');
    } else {
      leaveOnlineIfActive();
      switchView('home');
      dom.joinRoomInput.focus();
    }
  });
  dom.navAiBtn.addEventListener('click', () => {
    startAiMatch({
      difficulty: dom.homeAiDifficulty.value,
      colorChoice: dom.homeAiColor.value,
      timeControl: dom.timeControlSelect.value,
    });
  });
  dom.navLocalBtn.addEventListener('click', () => {
    startLocalMatch({ timeControl: dom.homeLocalTime.value });
  });
  dom.navInstructionsBtn.addEventListener('click', () => {
    leaveOnlineIfActive();
    switchView('home');
    dom.instructionsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Home page actions
  dom.playerNameInput.addEventListener('input', () => {
    try {
      localStorage.setItem('chess_player_name', dom.playerNameInput.value);
    } catch {
      // ignore
    }
  });

  dom.createRoomBtn.addEventListener('click', createOnlineRoom);
  dom.joinRoomForm.addEventListener('submit', (e) => {
    e.preventDefault();
    joinOnlineRoom(dom.joinRoomInput.value);
  });

  dom.startAiBtn.addEventListener('click', () => {
    startAiMatch({
      difficulty: dom.homeAiDifficulty.value,
      colorChoice: dom.homeAiColor.value,
      timeControl: dom.timeControlSelect.value,
    });
  });

  dom.startLocalBtn.addEventListener('click', () => {
    startLocalMatch({ timeControl: dom.homeLocalTime.value });
  });

  // Online Arena Controls
  dom.copyInviteBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(dom.inviteUrlInput.value);
      dom.copyInviteBtn.textContent = 'Copied!';
      setTimeout(() => {
        dom.copyInviteBtn.textContent = 'Copy Invite Link';
      }, 1600);
    } catch {
      dom.inviteUrlInput.select();
    }
  });

  dom.shareInviteBtn.addEventListener('click', async () => {
    if (typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: 'Join my Chess Match',
        text: 'Play chess with me on Grandmaster Chess!',
        url: dom.inviteUrlInput.value,
      });
    } catch {
      // user cancelled share
    }
  });

  dom.offerDrawBtn.addEventListener('click', () => multiplayer.offerDraw().catch(() => {}));
  dom.acceptDrawBtn.addEventListener('click', () => multiplayer.respondDraw(true).catch(() => {}));
  dom.declineDrawBtn.addEventListener('click', () => multiplayer.respondDraw(false).catch(() => {}));
  dom.resignBtn.addEventListener('click', () => multiplayer.resign().catch(() => {}));
  dom.rematchBtn.addEventListener('click', () => multiplayer.requestRematch().catch(() => {}));

  dom.leaveRoomBtn.addEventListener('click', () => {
    leaveOnlineIfActive();
    switchView('home');
  });

  // Offline / AI Arena Controls
  dom.undoBtn.addEventListener('click', handleUndo);
  dom.restartBtn.addEventListener('click', () => {
    if (state.mode === 'ai') {
      startAiMatch({
        difficulty: dom.aiDifficultySelect.value,
        colorChoice: dom.playerColorSelect.value,
        timeControl: dom.timeControlSelect.value,
      });
    } else {
      resetOfflineBoard({ autoStartClock: false });
    }
  });

  const flipFn = () => {
    state.flipped = !state.flipped;
    boardUI.setFlipped(state.flipped);
    renderBoardOnly();
    renderPlayersAndClocks();
  };
  dom.flipBoardBtn.addEventListener('click', flipFn);
  dom.onlineFlipBtn.addEventListener('click', flipFn);

  dom.backHomeBtn.addEventListener('click', () => {
    cancelPendingAi();
    timer.stop();
    switchView('home');
  });

  // Arena quick config dropdowns
  dom.aiDifficultySelect.addEventListener('change', (e) => {
    state.aiDifficulty = e.target.value;
    dom.homeAiDifficulty.value = e.target.value;
    renderPlayersAndClocks();
  });

  dom.playerColorSelect.addEventListener('change', (e) => {
    dom.homeAiColor.value = e.target.value;
    if (state.mode === 'ai') {
      startAiMatch({
        difficulty: dom.aiDifficultySelect.value,
        colorChoice: e.target.value,
        timeControl: dom.timeControlSelect.value,
      });
    }
  });

  dom.timeControlSelect.addEventListener('change', () => {
    if (state.mode !== 'online') {
      resetOfflineBoard({ autoStartClock: false });
    }
  });

  dom.boardThemeSelect.addEventListener('change', (e) => applyBoardTheme(e.target.value));
  dom.settingsBoardThemeSelect.addEventListener('change', (e) => applyBoardTheme(e.target.value));
  dom.settingsThemeSelect.addEventListener('change', (e) => applyUiTheme(e.target.value));

  dom.themeToggleBtn.addEventListener('click', () => {
    const current = dom.html.getAttribute('data-theme');
    applyUiTheme(current === 'dark' ? 'light' : 'dark');
  });

  // Settings modal
  dom.settingsToggleBtn.addEventListener('click', () => {
    dom.settingsModal.classList.remove('hidden');
    dom.settingsToggleBtn.setAttribute('aria-expanded', 'true');
  });

  const closeModal = () => {
    dom.settingsModal.classList.add('hidden');
    dom.settingsToggleBtn.setAttribute('aria-expanded', 'false');
  };

  dom.closeSettingsBtn.addEventListener('click', closeModal);
  dom.settingsModal.addEventListener('click', (e) => {
    if (e.target === dom.settingsModal) closeModal();
  });

  dom.legalHintsToggle.addEventListener('change', (e) => {
    boardUI.setShowLegalHints(e.target.checked);
    renderBoardOnly();
  });

  dom.soundToggle.addEventListener('change', (e) => {
    soundFX.setEnabled(e.target.checked);
  });

  dom.copyPgnBtn.addEventListener('click', async () => {
    const pgn = state.chess.pgn() || '*';
    try {
      await navigator.clipboard.writeText(pgn);
      dom.copyPgnBtn.textContent = 'Copied!';
      setTimeout(() => {
        dom.copyPgnBtn.textContent = 'Copy PGN';
      }, 1400);
    } catch {
      dom.copyPgnBtn.textContent = 'PGN ready';
    }
  });

  window.addEventListener('online', updateBrowserNetworkPill);
  window.addEventListener('offline', updateBrowserNetworkPill);
}

async function fetchPublicConfig() {
  try {
    const res = await fetch('/api/config');
    if (res.ok) {
      const cfg = await res.json();
      if (cfg.publicBaseUrl) {
        state.publicBaseUrl = cfg.publicBaseUrl;
      }
    }
  } catch {
    state.publicBaseUrl = window.location.origin;
  }
}

function getDeepLinkRoomId() {
  const params = new URLSearchParams(window.location.search);
  const queryRoom = params.get('room');
  if (queryRoom) return queryRoom.trim().toUpperCase();

  const match = window.location.pathname.match(/^\/room\/([A-Za-z0-9]+)$/i);
  return match ? match[1].toUpperCase() : null;
}

async function init() {
  loadPreferences();
  updateBrowserNetworkPill();
  bindEvents();
  await fetchPublicConfig();

  const deepRoomId = getDeepLinkRoomId();
  if (deepRoomId) {
    await joinOnlineRoom(deepRoomId);
  } else {
    switchView('home');
  }
}

init();
