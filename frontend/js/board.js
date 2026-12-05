const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

export function getPieceAssetPath(color, type) {
  return `/assets/pieces/${color}${type.toUpperCase()}.svg`;
}

/**
 * Custom interactive 8x8 Chessboard UI supporting click-to-move and pointer drag-and-drop.
 */
export class ChessBoardUI {
  constructor({
    boardEl,
    promotionOverlayEl,
    promotionChoicesEl,
    onMoveAttempt,
    getLegalMovesForSquare,
    canInteractWithPiece,
  }) {
    this.boardEl = boardEl;
    this.promotionOverlayEl = promotionOverlayEl;
    this.promotionChoicesEl = promotionChoicesEl;
    this.onMoveAttempt = onMoveAttempt;
    this.getLegalMovesForSquare = getLegalMovesForSquare;
    this.canInteractWithPiece = canInteractWithPiece;

    this.flipped = false;
    this.showLegalHints = true;
    this.selectedSquare = null;
    this.legalTargets = new Map(); // toSquare -> Move[]
    this.lastMove = null; // { from, to }
    this.checkSquare = null;
    this.justMovedSquare = null;

    this.squareElements = new Map();
    this._boardState = null;

    // Pointer drag state
    this._drag = null;

    this._initGrid();
    this._bindEvents();
  }

  _initGrid() {
    this.boardEl.innerHTML = '';
    this.squareElements.clear();

    for (let i = 0; i < 64; i++) {
      const sqEl = document.createElement('div');
      sqEl.className = 'square';
      sqEl.setAttribute('role', 'gridcell');
      this.boardEl.appendChild(sqEl);
    }
  }

  _getDisplaySquareName(rowIdx, colIdx) {
    const rank = this.flipped ? RANKS[7 - rowIdx] : RANKS[rowIdx];
    const file = this.flipped ? FILES[7 - colIdx] : FILES[colIdx];
    return `${file}${rank}`;
  }

  _bindEvents() {
    this.boardEl.addEventListener('pointerdown', (e) => this._handlePointerDown(e));
    window.addEventListener('pointermove', (e) => this._handlePointerMove(e));
    window.addEventListener('pointerup', (e) => this._handlePointerUp(e));
    window.addEventListener('pointercancel', () => this._cancelDrag());
  }

  _handlePointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;

    const sqEl = e.target.closest('.square');
    if (!sqEl || !sqEl.dataset.square) return;

    const square = sqEl.dataset.square;
    const piece = this._getPieceAt(square);
    const isLegalTarget = this.legalTargets.has(square);

    // If clicking an already-highlighted legal destination square, let click/up complete the move
    if (this.selectedSquare && isLegalTarget && square !== this.selectedSquare) {
      this._drag = {
        mode: 'click-target',
        targetSquare: square,
        startX: e.clientX,
        startY: e.clientY,
        pointerId: e.pointerId,
      };
      return;
    }

    // Check if the piece on this square belongs to a player allowed to move now
    if (piece && this.canInteractWithPiece(piece, square)) {
      const rect = sqEl.getBoundingClientRect();
      this._drag = {
        mode: 'pending-drag',
        fromSquare: square,
        piece,
        sqEl,
        startX: e.clientX,
        startY: e.clientY,
        size: rect.width * 0.88,
        active: false,
        ghostEl: null,
        pointerId: e.pointerId,
      };
      return;
    }

    // Clicking an empty or non-movable square clears selection
    if (this.selectedSquare) {
      this.clearSelection();
      this.render(this._lastRenderOptions);
    }
  }

  _handlePointerMove(e) {
    if (!this._drag || this._drag.mode !== 'pending-drag') return;
    if (e.pointerId !== this._drag.pointerId) return;

    const dx = e.clientX - this._drag.startX;
    const dy = e.clientY - this._drag.startY;
    const distance = Math.hypot(dx, dy);

    if (!this._drag.active && distance >= 6) {
      this._drag.active = true;
      // Select the dragged piece immediately so legal targets appear
      this.selectSquare(this._drag.fromSquare);
      this.render(this._lastRenderOptions);

      const originEl = this.squareElements.get(this._drag.fromSquare);
      if (originEl) originEl.classList.add('dragging-origin');

      const ghost = document.createElement('img');
      ghost.src = getPieceAssetPath(this._drag.piece.color, this._drag.piece.type);
      ghost.alt = '';
      ghost.className = 'drag-ghost';
      ghost.style.width = `${this._drag.size}px`;
      ghost.style.height = `${this._drag.size}px`;
      ghost.style.left = `${e.clientX}px`;
      ghost.style.top = `${e.clientY}px`;
      document.body.appendChild(ghost);
      this._drag.ghostEl = ghost;
    }

    if (this._drag.active && this._drag.ghostEl) {
      this._drag.ghostEl.style.left = `${e.clientX}px`;
      this._drag.ghostEl.style.top = `${e.clientY}px`;
    }
  }

  _handlePointerUp(e) {
    if (!this._drag) return;
    if (e.pointerId !== this._drag.pointerId) return;

    const drag = this._drag;
    this._cleanupDragGhost(drag);
    this._drag = null;

    if (drag.mode === 'click-target') {
      const from = this.selectedSquare;
      const to = drag.targetSquare;
      this.clearSelection();
      this.onMoveAttempt(from, to);
      return;
    }

    if (drag.mode === 'pending-drag') {
      if (!drag.active) {
        // Short tap/click on a movable piece -> toggle selection
        if (this.selectedSquare === drag.fromSquare) {
          this.clearSelection();
        } else {
          this.selectSquare(drag.fromSquare);
        }
        this.render(this._lastRenderOptions);
        return;
      }

      // Dropped after dragging: find square underneath pointer
      const dropEl = document.elementFromPoint(e.clientX, e.clientY)?.closest('.square');
      const toSquare = dropEl?.dataset?.square;

      if (toSquare && toSquare !== drag.fromSquare && this.legalTargets.has(toSquare)) {
        this.clearSelection();
        this.onMoveAttempt(drag.fromSquare, toSquare);
      } else {
        // Snap back cleanly, keep square selected if dropped back on origin or invalid square
        this.render(this._lastRenderOptions);
      }
    }
  }

  _cancelDrag() {
    if (!this._drag) return;
    this._cleanupDragGhost(this._drag);
    this._drag = null;
    this.render(this._lastRenderOptions);
  }

  _cleanupDragGhost(drag) {
    if (drag.ghostEl && drag.ghostEl.parentNode) {
      drag.ghostEl.parentNode.removeChild(drag.ghostEl);
    }
    const originEl = drag.fromSquare ? this.squareElements.get(drag.fromSquare) : null;
    if (originEl) originEl.classList.remove('dragging-origin');
  }

  _getPieceAt(square) {
    if (!this._boardState) return null;
    const fileIdx = FILES.indexOf(square[0]);
    const rankIdx = RANKS.indexOf(square[1]);
    if (fileIdx < 0 || rankIdx < 0) return null;
    return this._boardState[rankIdx][fileIdx];
  }

  selectSquare(square) {
    this.selectedSquare = square;
    this.legalTargets.clear();
    const moves = this.getLegalMovesForSquare(square) || [];
    for (const move of moves) {
      if (!this.legalTargets.has(move.to)) {
        this.legalTargets.set(move.to, []);
      }
      this.legalTargets.get(move.to).push(move);
    }
  }

  clearSelection() {
    this.selectedSquare = null;
    this.legalTargets.clear();
  }

  setFlipped(flipped) {
    this.flipped = Boolean(flipped);
  }

  setShowLegalHints(show) {
    this.showLegalHints = Boolean(show);
  }

  render(options) {
    if (!options) return;
    this._lastRenderOptions = options;
    const {
      board,
      lastMove = null,
      checkSquare = null,
      justMovedSquare = null,
    } = options;

    this._boardState = board;
    this.lastMove = lastMove;
    this.checkSquare = checkSquare;
    this.justMovedSquare = justMovedSquare;

    const children = this.boardEl.children;
    this.squareElements.clear();

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const sqEl = children[row * 8 + col];
        const squareName = this._getDisplaySquareName(row, col);
        const fileIdx = FILES.indexOf(squareName[0]);
        const rankIdx = RANKS.indexOf(squareName[1]);
        const isLight = (fileIdx + rankIdx) % 2 === 0;
        const piece = board[rankIdx][fileIdx];

        sqEl.dataset.square = squareName;
        sqEl.className = `square ${isLight ? 'light' : 'dark'}`;
        sqEl.setAttribute('aria-label', `${squareName}${piece ? ` ${piece.color === 'w' ? 'White' : 'Black'} ${piece.type}` : ''}`);
        sqEl.innerHTML = '';

        if (lastMove && (lastMove.from === squareName || lastMove.to === squareName)) {
          sqEl.classList.add('last-move');
        }
        if (this.selectedSquare === squareName) {
          sqEl.classList.add('selected');
        }
        if (checkSquare === squareName) {
          sqEl.classList.add('in-check');
        }
        if (piece && this.canInteractWithPiece(piece, squareName)) {
          sqEl.classList.add('draggable');
        }

        // Edge coordinates
        if (col === 0) {
          const rankLabel = document.createElement('span');
          rankLabel.className = 'coord-rank';
          rankLabel.textContent = squareName[1];
          sqEl.appendChild(rankLabel);
        }
        if (row === 7) {
          const fileLabel = document.createElement('span');
          fileLabel.className = 'coord-file';
          fileLabel.textContent = squareName[0];
          sqEl.appendChild(fileLabel);
        }

        // Piece SVG
        if (piece) {
          const img = document.createElement('img');
          img.src = getPieceAssetPath(piece.color, piece.type);
          img.alt = `${piece.color === 'w' ? 'White' : 'Black'} ${piece.type}`;
          img.className = 'piece';
          if (justMovedSquare === squareName) {
            img.classList.add('just-moved');
          }
          img.draggable = false;
          sqEl.appendChild(img);
        }

        // Legal move hint indicators
        if (this.showLegalHints && this.legalTargets.has(squareName)) {
          const targetMoves = this.legalTargets.get(squareName);
          const isCapture = Boolean(piece) || targetMoves.some((m) => m.flags.includes('e'));
          const hint = document.createElement('span');
          hint.className = isCapture ? 'legal-capture-ring' : 'legal-dot';
          sqEl.appendChild(hint);
        }

        this.squareElements.set(squareName, sqEl);
      }
    }
  }

  showPromotionDialog(color) {
    const pieces = [
      { type: 'q', label: 'Queen' },
      { type: 'r', label: 'Rook' },
      { type: 'b', label: 'Bishop' },
      { type: 'n', label: 'Knight' },
    ];

    this.promotionChoicesEl.innerHTML = '';
    this.promotionOverlayEl.classList.remove('hidden');

    return new Promise((resolve) => {
      const cleanup = () => {
        this.promotionOverlayEl.classList.add('hidden');
        this.promotionChoicesEl.innerHTML = '';
        this.promotionOverlayEl.removeEventListener('click', onBackdropClick);
      };

      const onBackdropClick = (e) => {
        if (e.target === this.promotionOverlayEl) {
          cleanup();
          resolve(null);
        }
      };

      this.promotionOverlayEl.addEventListener('click', onBackdropClick);

      for (const item of pieces) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'promotion-choice-btn';
        btn.dataset.piece = item.type;

        const img = document.createElement('img');
        img.src = getPieceAssetPath(color, item.type);
        img.alt = item.label;

        const label = document.createElement('span');
        label.textContent = item.label;

        btn.appendChild(img);
        btn.appendChild(label);

        btn.addEventListener('click', () => {
          cleanup();
          resolve(item.type);
        });

        this.promotionChoicesEl.appendChild(btn);
      }
    });
  }

  hidePromotionDialog() {
    this.promotionOverlayEl.classList.add('hidden');
    this.promotionChoicesEl.innerHTML = '';
  }
}
