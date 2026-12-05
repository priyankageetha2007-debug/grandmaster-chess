import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createAppServer } from '../server.js';

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || path.resolve(process.cwd(), 'screenshots');

async function clickSquare(page, square) {
  const selector = `#chessboard .square[data-square="${square}"]`;
  await page.waitForSelector(selector);
  await page.click(selector);
}

async function playMoves(page, pairs) {
  for (const [from, to] of pairs) {
    await clickSquare(page, from);
    await clickSquare(page, to);
  }
}

async function main() {
  if (!fs.existsSync(CHROME_PATH)) {
    throw new Error(`Google Chrome executable not found at ${CHROME_PATH}`);
  }
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  const { httpServer, closeAll } = createAppServer();
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const consoleErrors = [];
  const pageErrors = [];

  const attachListeners = (page, label) => {
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[${label}] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(`[${label}] ${err.message}`);
    });
  };

  try {
    const ctx1 = await browser.createBrowserContext();
    const page1 = await ctx1.newPage();
    await page1.setViewport({ width: 1366, height: 860 });
    attachListeners(page1, 'P1');

    // ======================================================================
    // TEST 1: Homepage, Navigation, Settings & Theme
    // ======================================================================
    console.log('TEST 1: Verifying Homepage, Navigation, Settings, and Theme...');
    await page1.goto(baseUrl, { waitUntil: 'networkidle0' });

    const homeChecks = await page1.evaluate(() => ({
      title: document.querySelector('.app-title')?.textContent?.trim(),
      createRoomBtn: Boolean(document.getElementById('create-room-btn')),
      joinRoomBtn: Boolean(document.getElementById('join-room-btn')),
      startAiBtn: Boolean(document.getElementById('start-ai-btn')),
      startLocalBtn: Boolean(document.getElementById('start-local-btn')),
      instructionsVisible: !document.getElementById('instructions-section').classList.contains('hidden'),
    }));

    assert.equal(homeChecks.title, 'Grandmaster Chess');
    assert.equal(homeChecks.createRoomBtn, true);
    assert.equal(homeChecks.joinRoomBtn, true);
    assert.equal(homeChecks.startAiBtn, true);
    assert.equal(homeChecks.startLocalBtn, true);
    assert.equal(homeChecks.instructionsVisible, true);

    // Toggle theme Light -> Dark and open/close Settings modal
    await page1.click('#theme-toggle-btn');
    const lightTheme = await page1.evaluate(() => document.documentElement.getAttribute('data-theme'));
    assert.equal(lightTheme, 'light');
    await page1.click('#theme-toggle-btn');
    const darkTheme = await page1.evaluate(() => document.documentElement.getAttribute('data-theme'));
    assert.equal(darkTheme, 'dark');

    await page1.click('#settings-toggle-btn');
    await page1.waitForSelector('#settings-modal:not(.hidden)');
    await page1.click('#close-settings-btn');
    await page1.waitForSelector('#settings-modal.hidden');

    await page1.screenshot({ path: path.join(SCREENSHOT_DIR, '01-homepage.png'), fullPage: false });

    // ======================================================================
    // TEST 2: Local Multiplayer & Checkmate / Undo / Restart
    // ======================================================================
    console.log('TEST 2: Verifying Local Two-Player Mode (Checkmate, Undo, Restart)...');
    await page1.click('#start-local-btn');
    await page1.waitForSelector('#arena-view:not(.hidden)');

    // Check legal move highlights when selecting e2
    await clickSquare(page1, 'e2');
    const legalDotsCount = await page1.$$eval('#chessboard .legal-dot', (els) => els.length);
    assert.equal(legalDotsCount, 2, 'e2 pawn should show 2 legal move dots (e3, e4)');
    await clickSquare(page1, 'e4');

    // Complete Scholar's Mate
    await playMoves(page1, [
      ['e7', 'e5'],
      ['f1', 'c4'],
      ['b8', 'c6'],
      ['d1', 'h5'],
      ['g8', 'f6'],
      ['h5', 'f7'],
    ]);

    const mateStatus = await page1.$eval('#status-headline', (el) => el.textContent.trim());
    assert.equal(mateStatus, 'Checkmate — White wins!');
    await page1.screenshot({ path: path.join(SCREENSHOT_DIR, '02-local-checkmate.png'), fullPage: false });

    // Test Undo & Restart
    await page1.click('#undo-btn');
    const afterUndoMoves = await page1.$eval('#move-count-badge', (el) => el.textContent.trim());
    assert.equal(afterUndoMoves, '6 moves');

    await page1.click('#restart-btn');
    const afterRestartMoves = await page1.$eval('#move-count-badge', (el) => el.textContent.trim());
    assert.equal(afterRestartMoves, '0 moves');

    // ======================================================================
    // TEST 5: Castling, En Passant, and Pawn Promotion in Browser UI
    // ======================================================================
    console.log('TEST 5: Verifying Castling, En Passant, and Pawn Promotion in Browser UI...');
    // Castling Kingside: 1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O
    await playMoves(page1, [
      ['e2', 'e4'],
      ['e7', 'e5'],
      ['g1', 'f3'],
      ['b8', 'c6'],
      ['f1', 'c4'],
      ['f8', 'c5'],
      ['e1', 'g1'],
    ]);
    let historyText = await page1.$eval('#move-history-list', (el) => el.textContent);
    assert.ok(historyText.includes('O-O'), 'Castling O-O should appear in Move History');

    // En Passant: 1. e4 a6 2. e5 d5 3. exd6
    await page1.click('#restart-btn');
    await playMoves(page1, [
      ['e2', 'e4'],
      ['a7', 'a6'],
      ['e4', 'e5'],
      ['d7', 'd5'],
      ['e5', 'd6'],
    ]);
    historyText = await page1.$eval('#move-history-list', (el) => el.textContent);
    assert.ok(historyText.includes('exd6'), 'En passant exd6 should appear in Move History');

    // Pawn Promotion: 1. a4 b5 2. axb5 a6 3. bxa6 Nc6 4. a7 Rb8 5. axb8=Q
    await page1.click('#restart-btn');
    await playMoves(page1, [
      ['a2', 'a4'],
      ['b7', 'b5'],
      ['a4', 'b5'],
      ['a7', 'a6'],
      ['b5', 'a6'],
      ['b8', 'c6'],
      ['a6', 'a7'],
      ['a8', 'b8'],
      ['a7', 'b8'],
    ]);
    await page1.waitForSelector('#promotion-overlay:not(.hidden)');
    await page1.click('#promotion-choices .promotion-choice-btn[data-piece="q"]');
    await page1.waitForSelector('#promotion-overlay.hidden');
    historyText = await page1.$eval('#move-history-list', (el) => el.textContent);
    assert.ok(historyText.includes('axb8=Q'), 'Pawn promotion axb8=Q should appear in Move History');

    // ======================================================================
    // TEST 3: AI Chess (Stockfish 19 across Easy, Medium, Hard)
    // ======================================================================
    console.log('TEST 3: Verifying Stockfish AI Mode (Easy, Medium, Hard)...');
    await page1.click('#back-home-btn');
    await page1.waitForSelector('#home-view:not(.hidden)');

    for (const diff of ['easy', 'medium', 'hard']) {
      await page1.select('#home-ai-difficulty', diff);
      await page1.select('#home-ai-color', 'w');
      await page1.click('#start-ai-btn');
      await page1.waitForSelector('#arena-view:not(.hidden)');

      await playMoves(page1, [['e2', 'e4']]);
      await page1.waitForFunction(
        () => document.getElementById('move-count-badge')?.textContent?.trim() === '2 moves',
        { timeout: 10000 }
      );

      if (diff === 'hard') {
        await page1.screenshot({ path: path.join(SCREENSHOT_DIR, '03-ai-stockfish.png'), fullPage: false });
      }
      await page1.click('#back-home-btn');
      await page1.waitForSelector('#home-view:not(.hidden)');
    }

    // ======================================================================
    // TEST 4: Online Multiplayer (2 Independent Browser Contexts)
    // ======================================================================
    console.log('TEST 4: Verifying Real-Time Online Multiplayer (2 Browser Sessions)...');
    await page1.type('#player-name-input', 'Abdul');
    await page1.select('#online-color-select', 'w');
    await page1.click('#create-room-btn');
    await page1.waitForSelector('#arena-view:not(.hidden)');
    await page1.waitForSelector('#online-room-bar:not(.hidden)');

    const roomId = await page1.$eval('#room-id-display', (el) => el.textContent.trim());
    const inviteUrl = await page1.$eval('#invite-url-input', (el) => el.value);
    assert.ok(roomId.length >= 6, 'Room ID should be generated');
    assert.ok(inviteUrl.includes(`room=${roomId}`), 'Invite URL should contain room parameter');

    // Second independent browser session (Player 2)
    const ctx2 = await browser.createBrowserContext();
    const page2 = await ctx2.newPage();
    await page2.setViewport({ width: 1366, height: 860 });
    attachListeners(page2, 'P2');

    await page2.goto(inviteUrl, { waitUntil: 'domcontentloaded' });
    try {
      await page2.waitForSelector('#arena-view:not(.hidden)', { timeout: 8000 });
    } catch (err) {
      const p2State = await page2.evaluate(() => ({
        href: window.location.href,
        errText: document.getElementById('home-room-error')?.textContent,
        homeHidden: document.getElementById('home-view')?.classList.contains('hidden'),
        arenaHidden: document.getElementById('arena-view')?.classList.contains('hidden'),
      }));
      console.error('DEBUG P2 STATE:', { inviteUrl, p2State, consoleErrors, pageErrors });
      throw err;
    }
    await page2.waitForFunction(
      () => document.getElementById('your-seat-badge')?.textContent?.includes('Black'),
      { timeout: 6000 }
    );

    // Wait until Player 1 sees opponent joined
    await page1.waitForFunction(
      () => document.getElementById('status-headline')?.textContent?.includes('Your turn'),
      { timeout: 6000 }
    );

    // Player 1 moves e2 -> e4
    await playMoves(page1, [['e2', 'e4']]);
    // Verify Player 2 receives e4 in real time
    await page2.waitForFunction(
      () => document.getElementById('move-count-badge')?.textContent?.trim() === '1 move',
      { timeout: 5000 }
    );

    // Player 2 moves e7 -> e5
    await playMoves(page2, [['e7', 'e5']]);
    // Verify Player 1 receives e5 in real time
    await page1.waitForFunction(
      () => document.getElementById('move-count-badge')?.textContent?.trim() === '2 moves',
      { timeout: 5000 }
    );

    await page1.screenshot({ path: path.join(SCREENSHOT_DIR, '04-online-multiplayer.png'), fullPage: false });

    // Disconnection & Reconnection test: reload Player 2 page
    await page2.reload({ waitUntil: 'networkidle0' });
    await page2.waitForFunction(
      () =>
        document.getElementById('your-seat-badge')?.textContent?.includes('Black') &&
        document.getElementById('move-count-badge')?.textContent?.trim() === '2 moves',
      { timeout: 6000 }
    );

    // Draw offer & acceptance
    await page1.click('#offer-draw-btn');
    await page2.waitForSelector('#draw-offer-banner:not(.hidden)');
    await page2.click('#accept-draw-btn');
    await page1.waitForFunction(
      () => document.getElementById('status-headline')?.textContent?.includes('Draw agreed'),
      { timeout: 5000 }
    );

    // Rematch & Resign
    await page1.click('#rematch-btn');
    await page2.click('#rematch-btn');
    await page1.waitForFunction(
      () => document.getElementById('move-count-badge')?.textContent?.trim() === '0 moves',
      { timeout: 5000 }
    );
    // After rematch, colors swapped so Player 2 is White and resigns
    await page2.click('#resign-btn');
    await page1.waitForFunction(
      () => document.getElementById('status-headline')?.textContent?.includes('resigned'),
      { timeout: 5000 }
    );

    // ======================================================================
    // TEST 6: Responsive Design (Desktop, Tablet, Mobile)
    // ======================================================================
    console.log('TEST 6: Verifying Responsive Layouts (Desktop, Tablet, Mobile)...');
    for (const vp of [
      { name: 'desktop', width: 1366, height: 860 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'mobile', width: 390, height: 844 },
    ]) {
      await page1.setViewport({ width: vp.width, height: vp.height });
      const overflow = await page1.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert.ok(
        overflow.scrollWidth <= overflow.innerWidth + 1,
        `${vp.name} viewport overflowed: ${overflow.scrollWidth} > ${overflow.innerWidth}`
      );
      if (vp.name === 'mobile') {
        await page1.screenshot({ path: path.join(SCREENSHOT_DIR, '05-mobile-responsive.png'), fullPage: false });
      }
    }

    await ctx2.close();
    await ctx1.close();

    assert.equal(consoleErrors.length, 0, `Console errors observed: ${consoleErrors.join(' | ')}`);
    assert.equal(pageErrors.length, 0, `Page errors observed: ${pageErrors.join(' | ')}`);

    console.log('ALL 6 E2E CHROME BROWSER TESTS PASSED WITH 0 CONSOLE ERRORS!');
  } finally {
    await browser.close();
    await closeAll();
  }
}

main().catch((err) => {
  console.error('E2E TEST FAILURE:', err);
  process.exit(1);
});
