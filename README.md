# grandmaster-chess
# Grandmaster Chess — Online Multiplayer, Stockfish AI & Local Chess

A complete, production-ready full-stack Chess Game Web Application built with **HTML5, CSS3, JavaScript, Node.js, Express.js, Socket.IO, chess.js, and Stockfish 19 WASM**.

## Features

- **Home Page**: Logo & title, display name, Play with Friend (Create Private Room / Join Room), Play with Computer, Play Locally (2 Players), Game Instructions, Settings modal, and Light/Dark theme toggle.
- **Online Multiplayer (Socket.IO)**:
  - Create private rooms with unique Room IDs and shareable invitation URLs (`/?room=<ID>` or `/room/<ID>`).
  - Authoritative server-side move validation with `chess.js`.
  - Real-time board, move history, and clock synchronization across laptops & phones.
  - Connection status indicators, token-based disconnection/reconnection recovery, draw offer/acceptance, resignation, and rematch with color swap.
- **Play with Computer (Stockfish 19)**:
  - Server-side Stockfish 19 WASM engine (`lite-single`) with **Easy**, **Medium**, and **Hard** difficulties.
  - Play as White, Black, or Random with thinking indicator and restart/undo support.
- **Local Two-Player Mode**:
  - Pass-and-play on one device; works offline once loaded in the browser.
- **Complete Chess Rules & UI**:
  - Castling, En Passant, Pawn Promotion picker, Check/Checkmate/Stalemate/Insufficient Material/Threefold Repetition/50-Move Draw, Legal Move dots & capture rings, Last Move highlight, Captured Pieces & Material Advantage, Dual Clocks, Move History + PGN copy, and Desktop/Tablet/Mobile responsive layouts.

## Project Structure

```text
chess-game/
├── backend/
│   ├── controllers/
│   │   └── aiController.js      # Stockfish 19 WASM engine + fallback
│   ├── rooms/
│   │   └── roomManager.js       # Authoritative Socket.IO room & clock state
│   ├── routes/
│   │   └── apiRoutes.js         # /api/health, /api/ai/move, /api/game/validate, /api/rooms/:id
│   ├── tests/
│   │   ├── run-tests.js         # Unit + Stockfish + RoomManager + HTTP tests
│   │   └── e2e-browser.js       # 6-part Chrome E2E test suite (Puppeteer)
│   └── server.js                # Express + Socket.IO production server
├── frontend/
│   ├── assets/pieces/           # 12 custom Staunton SVG pieces
│   ├── css/styles.css           # Light/Dark themes & responsive dashboard CSS
│   ├── js/
│   │   ├── api.js               # Stockfish AI API client
│   │   ├── app.js               # Main controller (Home, Online, AI, Local)
│   │   ├── board.js             # Custom pointer drag-and-drop & click chessboard
│   │   ├── multiplayer.js       # Socket.IO client + session token reconnection
│   │   ├── sound.js             # Web Audio API sound effects
│   │   └── timer.js             # Dual-player chess clock manager
│   └── index.html
├── .env.example
├── .gitignore
├── package.json
├── render.yaml
└── README.md
```

## Running Locally

```bash
cd chess-game
npm install
npm start
```

Open **http://localhost:3000** in your browser.

For development auto-reload:

```bash
npm run dev
```

## Running Tests

```bash
npm test
npm run test:e2e
```

## Public Deployment (GitHub + Render)

1. Push this `chess-game` repository to GitHub.
2. Sign in to [Render](https://render.com) -> **New +** -> **Blueprint** (uses `render.yaml`) or **Web Service**.
3. Connect your GitHub repo (`Build Command: npm install`, `Start Command: npm start`).
4. Render provides a permanent HTTPS URL (with WebSockets enabled automatically) and sets `PORT` and `RENDER_EXTERNAL_URL`. Invitation links automatically use your live HTTPS domain.
