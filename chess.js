const UNICODE = {
  K:'♔', Q:'♕', R:'♖', B:'♗', N:'♘', P:'♙',
  k:'♚', q:'♛', r:'♜', b:'♝', n:'♞', p:'♟'
};

const PIECE_TYPE_MAP = {
  K:'king', Q:'queen', R:'rook', B:'bishop', N:'knight', P:'pawn',
  k:'king', q:'queen', r:'rook', b:'bishop', n:'knight', p:'pawn'
};

const isWhite = p => p && p === p.toUpperCase();
const isBlack = p => p && p === p.toLowerCase();
const enemy   = (p, q) => p && q && isWhite(p) !== isWhite(q);
const deepCopy = b => b.map(r => [...r]);

const DEFAULT_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

let board      = [];
let selected   = null;   // { row, col }
let highlights = [];     // [{ row, col, capture, check, checkmate }]
let flipped    = false;
let history    = [];     // undo stack
let future     = [];     // redo stack
let moveLog    = [];

// Castling rights: { wK, wQ, bK, bQ }
let castling   = { wK: true, wQ: true, bK: true, bQ: true };
// Last move for en passant (not implemented but reserved)
let lastMove   = null;

// Turn tracking — used only for castling logic (no forced turn order)
let whiteTurnNext = true;

const settings = { animate: true, dots: true, coords: true };

function fenToBoard(fen) {
  const parts = fen.trim().split(' ');
  const rows  = parts[0].split('/');
  if (rows.length !== 8) throw new Error('Invalid FEN: need 8 rows.');
  const b = rows.map((r, ri) => {
    const row = [];
    for (const ch of r) {
      if (/\d/.test(ch)) for (let i = 0; i < +ch; i++) row.push(null);
      else { if (!UNICODE[ch]) throw new Error(`Unknown piece: ${ch}`); row.push(ch); }
    }
    if (row.length !== 8) throw new Error(`Row ${ri} bad length.`);
    return row;
  });

  // Parse castling rights from FEN if present
  if (parts[2]) {
    const cr = parts[2];
    castling = {
      wK: cr.includes('K'),
      wQ: cr.includes('Q'),
      bK: cr.includes('k'),
      bQ: cr.includes('q'),
    };
  } else {
    castling = { wK: true, wQ: true, bK: true, bQ: true };
  }

  // Parse active color
  whiteTurnNext = !parts[1] || parts[1] === 'w';

  return b;
}

// Returns [{ row, col, capture }]
function getRawMoves(b, row, col) {
  const p = b[row][col];
  if (!p) return [];
  const type  = PIECE_TYPE_MAP[p];
  const white = isWhite(p);
  const moves = [];

  const push = (r, c) => {
    if (r < 0 || r > 7 || c < 0 || c > 7) return false;
    const t = b[r][c];
    if (!t) { moves.push({ row: r, col: c, capture: false }); return true; }
    if (enemy(p, t)) { moves.push({ row: r, col: c, capture: true }); }
    return false;
  };

  const slide = (dr, dc) => { for (let i = 1; i < 8; i++) if (!push(row+dr*i, col+dc*i)) break; };

  switch (type) {
    case 'rook':
      slide(1,0); slide(-1,0); slide(0,1); slide(0,-1); break;
    case 'bishop':
      slide(1,1); slide(1,-1); slide(-1,1); slide(-1,-1); break;
    case 'queen':
      slide(1,0); slide(-1,0); slide(0,1); slide(0,-1);
      slide(1,1); slide(1,-1); slide(-1,1); slide(-1,-1); break;
    case 'king':
      [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]
        .forEach(([dr,dc]) => push(row+dr, col+dc));
      break;
    case 'knight':
      [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]
        .forEach(([dr,dc]) => push(row+dr, col+dc));
      break;
    case 'pawn': {
      const dir = white ? -1 : 1;
      const startRow = white ? 6 : 1;
      const r1 = row + dir;
      if (r1 >= 0 && r1 <= 7 && !b[r1][col]) {
        moves.push({ row: r1, col, capture: false });
        if (row === startRow && !b[r1+dir]?.[col])
          moves.push({ row: r1+dir, col, capture: false });
      }
      for (const dc of [-1, 1]) {
        const c = col + dc;
        if (c >= 0 && c <= 7 && r1 >= 0 && r1 <= 7) {
          const t = b[r1][c];
          if (t && enemy(p, t)) moves.push({ row: r1, col: c, capture: true });
        }
      }
      break;
    }
  }
  return moves;
}

// Is square (kr, kc) attacked by any enemy of `byWhite`?
function isAttacked(b, kr, kc, byWhite) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = b[r][c];
      if (!p) continue;
      if (isWhite(p) !== byWhite) continue;
      const moves = getRawMoves(b, r, c);
      if (moves.some(m => m.row === kr && m.col === kc)) return true;
    }
  }
  return false;
}

// Find king position for a given color
function findKing(b, forWhite) {
  const k = forWhite ? 'K' : 'k';
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++)
      if (b[r][c] === k) return { row: r, col: c };
  return null;
}

// Is the given color currently in check?
function isInCheck(b, forWhite) {
  const king = findKing(b, forWhite);
  if (!king) return false;
  return isAttacked(b, king.row, king.col, !forWhite);
}

// Simulate a move and check if it leaves own king in check
function moveLeavesKingInCheck(b, fr, fc, tr, tc, forWhite) {
  const nb = deepCopy(b);
  nb[tr][tc] = nb[fr][fc];
  nb[fr][fc] = null;
  return isInCheck(nb, forWhite);
}

function getCastlingMoves(b, row, col, white) {
  const moves = [];
  const piece = b[row][col];
  if (!piece || PIECE_TYPE_MAP[piece] !== 'king') return moves;

  const backRank = white ? 7 : 0;
  if (row !== backRank || col !== 4) return moves;

  // Can't castle while in check
  if (isInCheck(b, white)) return moves;

  // Kingside
  const ksRight = white ? castling.wK : castling.bK;
  if (ksRight) {
    const f = b[backRank][5], g = b[backRank][6], r = b[backRank][7];
    if (!f && !g && (white ? r === 'R' : r === 'r')) {
      // King must not pass through or land on attacked square
      if (!isAttacked(b, backRank, 5, !white) && !isAttacked(b, backRank, 6, !white)) {
        moves.push({ row: backRank, col: 6, capture: false, castling: 'K' });
      }
    }
  }

  // Queenside
  const qsRight = white ? castling.wQ : castling.bQ;
  if (qsRight) {
    const d = b[backRank][3], c_ = b[backRank][2], c2 = b[backRank][1], r = b[backRank][0];
    if (!d && !c_ && !c2 && (white ? r === 'R' : r === 'r')) {
      if (!isAttacked(b, backRank, 3, !white) && !isAttacked(b, backRank, 2, !white)) {
        moves.push({ row: backRank, col: 2, capture: false, castling: 'Q' });
      }
    }
  }

  return moves;
}

// Also annotates each move with { check, checkmate } flags
function getMoves(b, row, col) {
  const p = b[row][col];
  if (!p) return [];
  const white = isWhite(p);

  const raw = getRawMoves(b, row, col);

  // Add castling
  raw.push(...getCastlingMoves(b, row, col, white));

  // Filter: remove moves that leave own king in check
  const legal = raw.filter(m => {
    if (m.castling) return true; // castling safety already checked above
    return !moveLeavesKingInCheck(b, row, col, m.row, m.col, white);
  });

  // Annotate each legal move: does it give check or checkmate?
  return legal.map(m => {
    const nb = deepCopy(b);

    if (m.castling) {
      // Simulate castling
      const rank = white ? 7 : 0;
      nb[rank][4] = null;
      if (m.castling === 'K') {
        nb[rank][6] = white ? 'K' : 'k';
        nb[rank][5] = white ? 'R' : 'r';
        nb[rank][7] = null;
      } else {
        nb[rank][2] = white ? 'K' : 'k';
        nb[rank][3] = white ? 'R' : 'r';
        nb[rank][0] = null;
      }
    } else {
      nb[m.row][m.col] = nb[row][col];
      nb[row][col] = null;
      // Auto-promote for simulation (queen)
      if (nb[m.row][m.col] === 'P' && m.row === 0) nb[m.row][m.col] = 'Q';
      if (nb[m.row][m.col] === 'p' && m.row === 7) nb[m.row][m.col] = 'q';
    }

    const oppInCheck = isInCheck(nb, !white);
    let oppCheckmate = false;
    if (oppInCheck) {
      oppCheckmate = getAllLegalMoves(nb, !white).length === 0;
    }

    return { ...m, check: oppInCheck, checkmate: oppCheckmate };
  });
}

// Get all legal moves for a color (used for checkmate detection)
function getAllLegalMoves(b, forWhite) {
  const all = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = b[r][c];
      if (!p || isWhite(p) !== forWhite) continue;
      const raw = getRawMoves(b, r, c);
      raw.push(...getCastlingMoves(b, r, c, forWhite));
      const legal = raw.filter(m => {
        if (m.castling) return true;
        return !moveLeavesKingInCheck(b, r, c, m.row, m.col, forWhite);
      });
      all.push(...legal);
    }
  }
  return all;
}

// For every piece that has at least one legal capture move, record it.
// attackerCaptures: { "fr,fc": [{ row, col }] }   — attacker → their capture targets
// targetSquares:   Set of "tr,tc"                  — squares that can be eaten
function getCaptureInfo(b) {
  const attackerCaptures = {};
  const targetSquares    = new Set();

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = b[r][c];
      if (!p) continue;
      const moves    = getMoves(b, r, c);
      const captures = moves.filter(m => m.capture);
      if (captures.length) {
        attackerCaptures[`${r},${c}`] = captures;
        captures.forEach(m => targetSquares.add(`${m.row},${m.col}`));
      }
    }
  }
  return { attackerCaptures, targetSquares };
}

function calcSquareSize() {
  const mobile = window.innerWidth <= 640;
  const navH   = 50;
  const padH   = mobile ? 20 : 28;
  const padW   = mobile ? 20 : 28;
  let maxW, maxH;
  if (mobile) {
    maxW = window.innerWidth - padW;
    maxH = window.innerHeight - navH - padH - 220;
  } else {
    maxW = window.innerWidth - 220 - padW;
    maxH = window.innerHeight - navH - padH;
  }
  const size = Math.floor(Math.min(maxW, maxH) / 8);
  return Math.max(36, Math.min(size, 90));
}

function applySqSize() {
  document.documentElement.style.setProperty('--sq', calcSquareSize() + 'px');
}

const sqId = (r, c) => `sq-${r}-${c}`;
const colLabel = c => String.fromCharCode(97 + c);

function renderBoard() {
  const cb = document.getElementById('chessboard');
  cb.innerHTML = '';
  cb.classList.toggle('hide-coords', !settings.coords);

  // Compute ambient capture info (always visible, no piece selected)
  const captureInfo = getCaptureInfo(board);

  for (let vr = 0; vr < 8; vr++) {
    for (let vc = 0; vc < 8; vc++) {
      const row = flipped ? 7 - vr : vr;
      const col = flipped ? 7 - vc : vc;
      const piece = board[row][col];

      const sq = document.createElement('div');
      sq.className = `square ${(row + col) % 2 === 0 ? 'light' : 'dark'}`;
      sq.id = sqId(row, col);
      sq.dataset.row = row;
      sq.dataset.col = col;

      const hlBg = document.createElement('div');
      hlBg.className = 'hl-bg';
      sq.appendChild(hlBg);

      const hlMark = document.createElement('div');
      hlMark.className = 'hl-marker';
      sq.appendChild(hlMark);

      const threatGlow = document.createElement('div');
      threatGlow.className = 'threat-glow';
      sq.appendChild(threatGlow);

      if (settings.coords) {
        if (flipped ? vr === 0 : vr === 7) {
          const cf = document.createElement('span');
          cf.className = 'coord coord-file';
          cf.textContent = colLabel(col);
          sq.appendChild(cf);
        }
        if (flipped ? vc === 7 : vc === 0) {
          const cr = document.createElement('span');
          cr.className = 'coord coord-rank';
          cr.textContent = 8 - row;
          sq.appendChild(cr);
        }
      }

      if (piece) {
        const wrap = document.createElement('div');
        wrap.className = 'piece-wrap';

        const glyph = document.createElement('span');
        glyph.className = 'piece-glyph';
        glyph.textContent = UNICODE[piece];
        wrap.appendChild(glyph);

        if (settings.dots) {
          const dotEl = document.createElement('span');
          dotEl.className = `piece-dot dot-${PIECE_TYPE_MAP[piece]}`;
          wrap.appendChild(dotEl);
        }

        sq.appendChild(wrap);
      }

      sq.addEventListener('click', () => onSquareClick(row, col));
      cb.appendChild(sq);
    }
  }

  refreshHighlights();       // clears + re-applies selection highlights
  refreshSelection();
  applyAmbientHighlights(captureInfo); // applied AFTER so not wiped
  updateCheckStatus();
  if (typeof onBoardRendered === 'function') onBoardRendered();
}

// Apply ambient highlights: capture arrows + king-in-check glow (always visible)
function applyAmbientHighlights(captureInfo) {
  const { attackerCaptures, targetSquares } = captureInfo;

  // 1. Mark attacker pieces — show a small capture-indicator on the piece square
  for (const key in attackerCaptures) {
    const [r, c] = key.split(',').map(Number);
    const p  = board[r][c];
    const sq = document.getElementById(sqId(r, c));
    if (!sq || !p) continue;
    // Add dot-ring on the square itself to show it's an attacker
    sq.classList.add('ambient-attacker');
    sq.dataset.ambientType = PIECE_TYPE_MAP[p];
  }

  // 2. Mark target squares — the pieces that CAN be captured
  for (const key of targetSquares) {
    const [r, c] = key.split(',').map(Number);
    const sq = document.getElementById(sqId(r, c));
    if (!sq) continue;
    sq.classList.add('ambient-target');
  }

  // 3. King in check → red pulse
  const whiteKing = findKing(board, true);
  const blackKing = findKing(board, false);
  if (whiteKing && isInCheck(board, true))
    document.getElementById(sqId(whiteKing.row, whiteKing.col))?.classList.add('sq-check');
  if (blackKing && isInCheck(board, false))
    document.getElementById(sqId(blackKing.row, blackKing.col))?.classList.add('sq-check');
}

function refreshSelection() {
  document.querySelectorAll('.square.selected').forEach(s => s.classList.remove('selected'));
  if (selected) {
    document.getElementById(sqId(selected.row, selected.col))?.classList.add('selected');
  }
}

function refreshHighlights() {
  document.querySelectorAll('.square').forEach(sq => {
    sq.classList.remove('hl-move', 'hl-capture', 'hl-check', 'hl-checkmate', 'hl-castle');
    sq.classList.remove('ambient-attacker', 'ambient-target');
    delete sq.dataset.hl;
    delete sq.dataset.ambientType;
  });

  if (!selected || !highlights.length) return;

  const piece = board[selected.row][selected.col];
  const type  = piece ? PIECE_TYPE_MAP[piece] : null;

  highlights.forEach(m => {
    const sq = document.getElementById(sqId(m.row, m.col));
    if (!sq) return;
    sq.classList.add('hl-move');
    if (m.capture)   sq.classList.add('hl-capture');
    if (m.castling)  sq.classList.add('hl-castle');
    if (m.checkmate) sq.classList.add('hl-checkmate');
    else if (m.check) sq.classList.add('hl-check');
    if (type) sq.dataset.hl = type;
  });
}

function updateCheckStatus() {
  const el = document.getElementById('check-status');
  if (!el) return;

  const wCheck = isInCheck(board, true);
  const bCheck = isInCheck(board, false);
  const wMate  = wCheck && getAllLegalMoves(board, true).length  === 0;
  const bMate  = bCheck && getAllLegalMoves(board, false).length === 0;
  const wStale = !wCheck && getAllLegalMoves(board, true).length  === 0;
  const bStale = !bCheck && getAllLegalMoves(board, false).length === 0;

  if (wMate)        { el.textContent = '♟ Checkmate — Black wins!'; el.className = 'status-bar status-mate'; }
  else if (bMate)   { el.textContent = '♙ Checkmate — White wins!'; el.className = 'status-bar status-mate'; }
  else if (wStale || bStale) { el.textContent = '½ Stalemate — Draw!'; el.className = 'status-bar status-stale'; }
  else if (wCheck)  { el.textContent = '⚠ White King in Check!';  el.className = 'status-bar status-check'; }
  else if (bCheck)  { el.textContent = '⚠ Black King in Check!';  el.className = 'status-bar status-check'; }
  else              { el.textContent = '';                          el.className = 'status-bar'; }
}

function onSquareClick(row, col) {
  if (selected) {
    const mv = highlights.find(h => h.row === row && h.col === col);
    if (mv) { doMove(selected.row, selected.col, row, col, mv); return; }
  }

  const piece = board[row][col];
  if (piece) {
    selected   = { row, col };
    highlights = getMoves(board, row, col);
    updateSelectedInfo(row, col);
  } else {
    selected   = null;
    highlights = [];
    updateSelectedInfo(null, null);
  }
  refreshHighlights();
  refreshSelection();
  applyAmbientHighlights(getCaptureInfo(board)); // keep ambient visible when selecting
}

function doMove(fr, fc, tr, tc, mvMeta) {
  const piece = board[fr][fc];
  const isPromo = (piece === 'P' && tr === 0) || (piece === 'p' && tr === 7);

  if (isPromo) {
    showPromoPicker(isWhite(piece), promoPiece => commitMove(fr, fc, tr, tc, mvMeta, promoPiece));
  } else {
    commitMove(fr, fc, tr, tc, mvMeta, null);
  }
}

function commitMove(fr, fc, tr, tc, mvMeta, promoPiece) {
  history.push({ board: deepCopy(board), castling: { ...castling }, whiteTurnNext });
  future = [];

  const piece = board[fr][fc];
  const white = isWhite(piece);

  // Update castling rights
  if (piece === 'K') { castling.wK = false; castling.wQ = false; }
  if (piece === 'k') { castling.bK = false; castling.bQ = false; }
  if (piece === 'R') {
    if (fr === 7 && fc === 0) castling.wQ = false;
    if (fr === 7 && fc === 7) castling.wK = false;
  }
  if (piece === 'r') {
    if (fr === 0 && fc === 0) castling.bQ = false;
    if (fr === 0 && fc === 7) castling.bK = false;
  }

  // Execute move on board
  if (mvMeta?.castling) {
    const rank = white ? 7 : 0;
    board[rank][4] = null;
    if (mvMeta.castling === 'K') {
      board[rank][6] = white ? 'K' : 'k';
      board[rank][5] = white ? 'R' : 'r';
      board[rank][7] = null;
    } else {
      board[rank][2] = white ? 'K' : 'k';
      board[rank][3] = white ? 'R' : 'r';
      board[rank][0] = null;
    }
  } else {
    board[tr][tc] = promoPiece || piece;
    board[fr][fc] = null;
  }

  whiteTurnNext = !white;
  lastMove = { fr, fc, tr, tc };

  // Build move notation
  let notation = '';
  if (mvMeta?.castling === 'K') notation = 'O-O';
  else if (mvMeta?.castling === 'Q') notation = 'O-O-O';
  else {
    const promoSuffix = promoPiece ? `=${UNICODE[promoPiece]}` : '';
    notation = `${UNICODE[piece]} ${colLabel(fc)}${8-fr}→${colLabel(tc)}${8-tr}${promoSuffix}`;
  }
  if (mvMeta?.checkmate) notation += ' #';
  else if (mvMeta?.check) notation += ' +';

  moveLog.push({ moveName: notation });
  updateMoveHistory();

  selected   = null;
  highlights = [];
  updateSelectedInfo(null, null);

  renderBoard();

  // Animate
  if (settings.animate) {
    const targetSq = mvMeta?.castling === 'K'
      ? sqId(white?7:0, 6)
      : mvMeta?.castling === 'Q'
        ? sqId(white?7:0, 2)
        : sqId(tr, tc);
    const glyph = document.getElementById(targetSq)?.querySelector('.piece-glyph');
    if (glyph) {
      glyph.classList.remove('just-moved');
      void glyph.offsetWidth;
      glyph.classList.add('just-moved');
      glyph.addEventListener('animationend', () => glyph.classList.remove('just-moved'), { once: true });
    }
  }

  updateUndoRedo();
  if (typeof clearArrows === 'function') clearArrows();
}

function undo() {
  if (!history.length) return;
  future.push({ board: deepCopy(board), castling: { ...castling }, whiteTurnNext });
  const snap = history.pop();
  board = snap.board;
  castling = snap.castling;
  whiteTurnNext = snap.whiteTurnNext;
  moveLog.pop();
  selected = null; highlights = [];
  updateSelectedInfo(null, null);
  renderBoard(); updateMoveHistory(); updateUndoRedo();
}

function redo() {
  if (!future.length) return;
  history.push({ board: deepCopy(board), castling: { ...castling }, whiteTurnNext });
  const snap = future.pop();
  board = snap.board;
  castling = snap.castling;
  whiteTurnNext = snap.whiteTurnNext;
  moveLog.push({ moveName: '(redo)' });
  selected = null; highlights = [];
  updateSelectedInfo(null, null);
  renderBoard(); updateMoveHistory(); updateUndoRedo();
}

function updateUndoRedo() {
  document.getElementById('btn-undo').disabled = !history.length;
  document.getElementById('btn-redo').disabled = !future.length;
}

function updateSelectedInfo(row, col) {
  const el = document.getElementById('selected-info');
  if (row === null) {
    el.innerHTML = '<span class="no-select">Click a piece to see its moves</span>';
    return;
  }
  const piece = board[row][col];
  if (!piece) { el.innerHTML = '<span class="no-select">Click a piece to see its moves</span>'; return; }
  const color = isWhite(piece) ? 'White' : 'Black';
  const type  = PIECE_TYPE_MAP[piece];
  const sqName = `${colLabel(col)}${8-row}`;
  const n = highlights.length;

  // Castling info
  const hasCastle = highlights.some(h => h.castling);
  const hasCheck  = highlights.some(h => h.check && !h.checkmate);
  const hasMate   = highlights.some(h => h.checkmate);

  let extra = '';
  if (hasMate)   extra += '<span class="tag tag-mate">Checkmate move!</span>';
  else if (hasCheck) extra += '<span class="tag tag-check">Gives check</span>';
  if (hasCastle) extra += '<span class="tag tag-castle">Can castle</span>';

  el.innerHTML = `
    <div class="sel-piece-name">${UNICODE[piece]} ${color} ${type[0].toUpperCase()+type.slice(1)}</div>
    <div class="sel-square">${sqName}</div>
    <div class="sel-moves">${n} legal move${n !== 1 ? 's' : ''}</div>
    <div class="sel-tags">${extra}</div>
  `;
}

function updateMoveHistory() {
  const el = document.getElementById('move-history');
  if (!moveLog.length) { el.textContent = '—'; return; }
  el.innerHTML = moveLog.map((m, i) =>
    `<div class="history-entry"><span class="history-num">${i+1}.</span><span>${m.moveName}</span></div>`
  ).join('');
  el.scrollTop = el.scrollHeight;
}

function buildLegend() {
  const types = ['pawn','rook','knight','bishop','queen','king'];
  document.getElementById('piece-legend').innerHTML = types.map(t =>
    `<div class="legend-item">
      <div class="legend-dot" style="background:var(--dot-${t})"></div>
      <span>${t[0].toUpperCase()+t.slice(1)}</span>
    </div>`
  ).join('');
}

function showPromoPicker(forWhite, callback) {
  const choices = forWhite
    ? [['Q','♕'],['R','♖'],['B','♗'],['N','♘']]
    : [['q','♛'],['r','♜'],['b','♝'],['n','♞']];

  const container = document.getElementById('promo-choices');
  document.getElementById('promo-title').textContent =
    (forWhite ? 'White' : 'Black') + ' Pawn Promotion';

  container.innerHTML = '';
  choices.forEach(([char, glyph]) => {
    const btn = document.createElement('button');
    btn.className = 'promo-btn';
    btn.innerHTML = `<span class="promo-glyph">${glyph}</span><span class="promo-label">${PIECE_TYPE_MAP[char][0].toUpperCase()+PIECE_TYPE_MAP[char].slice(1)}</span>`;
    btn.addEventListener('click', () => {
      closeModal('modal-promo');
      callback(char);
    });
    container.appendChild(btn);
  });

  openModal('modal-promo');
}

function loadPGN(pgn) {
  let cleaned = pgn
    .replace(/\{[^}]*\}/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\d+\.\.\./g, '')
    .replace(/\d+\./g, '')
    .replace(/[!?]/g, '')
    .replace(/1-0|0-1|1\/2-1\/2|\*/g, '')
    .replace(/\s+/g, ' ').trim();

  const tokens = cleaned.split(' ').filter(Boolean);
  let b = fenToBoard(DEFAULT_FEN);
  let wt = true;

  for (const tok of tokens) {
    b = applyPGNMove(b, tok, wt);
    wt = !wt;
  }
  return b;
}

function applyPGNMove(b, san, white) {
  if (san === 'O-O' || san === '0-0') {
    const r = white ? 7 : 0;
    b[r][4]=null; b[r][7]=null;
    b[r][6]=white?'K':'k'; b[r][5]=white?'R':'r';
    return b;
  }
  if (san === 'O-O-O' || san === '0-0-0') {
    const r = white ? 7 : 0;
    b[r][4]=null; b[r][0]=null;
    b[r][2]=white?'K':'k'; b[r][3]=white?'R':'r';
    return b;
  }

  let s = san.replace(/[+#]/g, '');
  let promChar = null;
  const promMatch = s.match(/=([QRNB])/i);
  if (promMatch) {
    promChar = white ? promMatch[1].toUpperCase() : promMatch[1].toLowerCase();
    s = s.replace(/=[QRNB]/i, '');
  }
  s = s.replace('x', '');

  const pieceLetters = { R:'rook', N:'knight', B:'bishop', Q:'queen', K:'king' };
  let pType = 'pawn';
  if (/^[RNBQK]/.test(s)) { pType = pieceLetters[s[0]]; s = s.slice(1); }

  const dest   = s.slice(-2);
  const toCol  = dest.charCodeAt(0) - 97;
  const toRow  = 8 - parseInt(dest[1]);
  const disambig = s.slice(0, -2);

  const charMap = {
    rook: white?'R':'r', knight: white?'N':'n', bishop: white?'B':'b',
    queen: white?'Q':'q', king: white?'K':'k', pawn: white?'P':'p'
  };
  const target = charMap[pType];

  let found = null;
  outer: for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (b[r][c] !== target) continue;
      const moves = getRawMoves(b, r, c);
      if (!moves.some(m => m.row === toRow && m.col === toCol)) continue;
      if (disambig) {
        if (/[a-h]/.test(disambig) && colLabel(c) !== disambig.match(/[a-h]/)[0]) continue;
        if (/[1-8]/.test(disambig) && (8-r) !== +disambig.match(/[1-8]/)[0]) continue;
      }
      found = { r, c };
      break outer;
    }
  }
  if (!found) throw new Error(`No piece for "${san}"`);

  b[toRow][toCol] = promChar || b[found.r][found.c];
  b[found.r][found.c] = null;
  return b;
}

function showError(msg) {
  document.getElementById('error-msg').textContent = msg;
  openModal('modal-error');
}

function openModal(id)  { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

document.addEventListener('DOMContentLoaded', () => {
  applySqSize();
  board = fenToBoard(DEFAULT_FEN);
  renderBoard();
  buildLegend();
  updateMoveHistory();
  updateUndoRedo();

  window.addEventListener('resize', () => { applySqSize(); renderBoard(); });

  document.querySelectorAll('[data-modal]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.modal));
  });
  document.querySelectorAll('.modal-overlay').forEach(ov => {
    ov.addEventListener('click', e => { if (e.target === ov) closeModal(ov.id); });
  });

  document.getElementById('btn-fen').addEventListener('click',      () => openModal('modal-fen'));
  document.getElementById('btn-pgn').addEventListener('click',      () => openModal('modal-pgn'));
  document.getElementById('btn-settings').addEventListener('click', () => openModal('modal-settings'));

  document.getElementById('btn-reset').addEventListener('click', () => {
    if (!confirm('Reset board to starting position?')) return;
    board = fenToBoard(DEFAULT_FEN);
    history = []; future = []; moveLog = [];
    selected = null; highlights = [];
    renderBoard(); updateMoveHistory(); updateUndoRedo(); updateSelectedInfo(null, null);
  });

  document.getElementById('btn-fen-ok').addEventListener('click', () => {
    const fen = document.getElementById('fen-input').value.trim();
    if (!fen) return;
    try {
      board = fenToBoard(fen);
      history = []; future = []; moveLog = [];
      selected = null; highlights = [];
      renderBoard(); updateMoveHistory(); updateUndoRedo(); updateSelectedInfo(null, null);
      closeModal('modal-fen');
    } catch(e) { showError(e.message); }
  });

  document.getElementById('btn-pgn-ok').addEventListener('click', () => {
    const pgn = document.getElementById('pgn-input').value.trim();
    if (!pgn) return;
    try {
      board = loadPGN(pgn);
      history = []; future = []; moveLog = [];
      selected = null; highlights = [];
      renderBoard(); updateMoveHistory(); updateUndoRedo(); updateSelectedInfo(null, null);
      closeModal('modal-pgn');
    } catch(e) { showError('PGN error: ' + e.message); }
  });

  document.getElementById('btn-undo').addEventListener('click', undo);
  document.getElementById('btn-redo').addEventListener('click', redo);
  document.getElementById('btn-flip').addEventListener('click', () => { flipped = !flipped; renderBoard(); });

  document.getElementById('setting-animate').addEventListener('change', e => { settings.animate = e.target.checked; });
  document.getElementById('setting-dots').addEventListener('change', e => { settings.dots = e.target.checked; renderBoard(); });
  document.getElementById('setting-coords').addEventListener('change', e => { settings.coords = e.target.checked; renderBoard(); });

  // Recommendation buttons
  document.getElementById('btn-rec-white')?.addEventListener('click', () => {
    if (typeof runRecommendation === 'function') runRecommendation(true);
  });
  document.getElementById('btn-rec-black')?.addEventListener('click', () => {
    if (typeof runRecommendation === 'function') runRecommendation(false);
  });

  document.addEventListener('keydown', e => {
    const tag = e.target.tagName;
    if (tag === 'TEXTAREA' || tag === 'INPUT') return;
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'y') { e.preventDefault(); redo(); }
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-overlay.open').forEach(m => m.classList.remove('open'));
      selected = null; highlights = [];
      refreshHighlights(); refreshSelection(); updateSelectedInfo(null, null);
    }
    if (e.key === 'f' || e.key === 'F') { flipped = !flipped; renderBoard(); }
  });
});
