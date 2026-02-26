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

const DEFAULT_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

let board     = [];
let selected  = null;   // { row, col }
let highlights = [];    // [{ row, col, capture }]
let flipped   = false;
let history   = [];     // undo stack  (board snapshots)
let future    = [];     // redo stack
let moveLog   = [];     // human-readable

const settings = { animate: true, dots: true, coords: true };

// ── FEN ───────────────────────────────────────────────────────────────────────
function fenToBoard(fen) {
  const part = fen.trim().split(' ')[0];
  const rows = part.split('/');
  if (rows.length !== 8) throw new Error('Invalid FEN: need 8 rows.');
  return rows.map((r, ri) => {
    const row = [];
    for (const ch of r) {
      if (/\d/.test(ch)) for (let i = 0; i < +ch; i++) row.push(null);
      else { if (!UNICODE[ch]) throw new Error(`Unknown piece: ${ch}`); row.push(ch); }
    }
    if (row.length !== 8) throw new Error(`Row ${ri} bad length.`);
    return row;
  });
}

function getMoves(b, row, col) {
  const p = b[row][col];
  if (!p) return [];
  const type  = PIECE_TYPE_MAP[p];
  const white = isWhite(p);
  const moves = [];

  // Returns true if we can continue sliding
  const push = (r, c) => {
    if (r < 0 || r > 7 || c < 0 || c > 7) return false;
    const t = b[r][c];
    if (!t) { moves.push({ row: r, col: c, capture: false }); return true; }
    if (enemy(p, t)) { moves.push({ row: r, col: c, capture: true }); }
    return false; // blocked
  };

  const slide = (dr, dc) => { for (let i = 1; i < 8; i++) if (!push(row+dr*i, col+dc*i)) break; };

  switch (type) {
    case 'rook':
      slide(1,0); slide(-1,0); slide(0,1); slide(0,-1);
      break;
    case 'bishop':
      slide(1,1); slide(1,-1); slide(-1,1); slide(-1,-1);
      break;
    case 'queen':
      slide(1,0); slide(-1,0); slide(0,1); slide(0,-1);
      slide(1,1); slide(1,-1); slide(-1,1); slide(-1,-1);
      break;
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

function calcSquareSize() {
  // Available width for board: total width minus side panel (220px+padding) on desktop
  // On mobile: full width minus padding
  const mobile = window.innerWidth <= 640;
  const navH   = 50;
  const padH   = mobile ? 20 : 28;
  const padW   = mobile ? 20 : 28;

  let maxW, maxH;
  if (mobile) {
    maxW = window.innerWidth - padW;
    maxH = window.innerHeight - navH - padH - 220; // leave room for side panel
  } else {
    maxW = window.innerWidth - 220 - padW;
    maxH = window.innerHeight - navH - padH;
  }

  const size = Math.floor(Math.min(maxW, maxH) / 8);
  return Math.max(36, Math.min(size, 90));
}

function applySqSize() {
  const sz = calcSquareSize();
  document.documentElement.style.setProperty('--sq', sz + 'px');
}

function sqId(r, c) { return `sq-${r}-${c}`; }
const colLabel = c => String.fromCharCode(97 + c);

function renderBoard() {
  const cb = document.getElementById('chessboard');
  cb.innerHTML = '';
  cb.classList.toggle('hide-coords', !settings.coords);

  for (let vr = 0; vr < 8; vr++) {
    for (let vc = 0; vc < 8; vc++) {
      const row = flipped ? 7 - vr : vr;
      const col = flipped ? 7 - vc : vc;

      const sq = document.createElement('div');
      sq.className = `square ${(row + col) % 2 === 0 ? 'light' : 'dark'}`;
      sq.id = sqId(row, col);
      sq.dataset.row = row;
      sq.dataset.col = col;

      // Highlight background
      const hlBg = document.createElement('div');
      hlBg.className = 'hl-bg';
      sq.appendChild(hlBg);

      // Highlight marker (dot / ring) 
      // z-index 8, below piece z-index 10
      const hlMark = document.createElement('div');
      hlMark.className = 'hl-marker';
      sq.appendChild(hlMark);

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

      const piece = board[row][col];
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

  refreshHighlights();
  refreshSelection();
}

function refreshSelection() {
  document.querySelectorAll('.square.selected').forEach(s => s.classList.remove('selected'));
  if (selected) {
    document.getElementById(sqId(selected.row, selected.col))?.classList.add('selected');
  }
}

function refreshHighlights() {
  // Clear
  document.querySelectorAll('.square').forEach(sq => {
    sq.classList.remove('hl-move', 'hl-capture');
    delete sq.dataset.hl;
  });

  if (!selected || !highlights.length) return;

  const piece = board[selected.row][selected.col];
  const type  = piece ? PIECE_TYPE_MAP[piece] : null;

  highlights.forEach(({ row, col, capture }) => {
    const sq = document.getElementById(sqId(row, col));
    if (!sq) return;
    sq.classList.add('hl-move');
    if (capture) sq.classList.add('hl-capture');
    if (type) sq.dataset.hl = type;
  });
}

function onSquareClick(row, col) {
  if (selected) {
    const mv = highlights.find(h => h.row === row && h.col === col);
    if (mv) { doMove(selected.row, selected.col, row, col); return; }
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
}

function doMove(fr, fc, tr, tc) {
  const piece = board[fr][fc];
  const isPromo = (piece === 'P' && tr === 0) || (piece === 'p' && tr === 7);

  if (isPromo) {
    // Show promotion picker; actual board mutation happens after user picks
    showPromoPicker(isWhite(piece), (promoPiece) => {
      commitMove(fr, fc, tr, tc, promoPiece);
    });
  } else {
    commitMove(fr, fc, tr, tc, null);
  }
}

function commitMove(fr, fc, tr, tc, promoPiece) {
  history.push(deepCopy(board));
  future = [];

  const piece    = board[fr][fc];
  const captured = board[tr][tc];
  const finalPiece = promoPiece || piece;

  const promoSuffix = promoPiece ? `=${UNICODE[promoPiece]}` : '';
  moveLog.push({
    moveName: `${UNICODE[piece]} ${colLabel(fc)}${8-fr} → ${colLabel(tc)}${8-tr}${promoSuffix}`,
    captured
  });
  updateMoveHistory();

  board[tr][tc] = finalPiece;
  board[fr][fc] = null;

  selected   = null;
  highlights = [];
  updateSelectedInfo(null, null);

  renderBoard();

  if (settings.animate) {
    const glyph = document.getElementById(sqId(tr, tc))?.querySelector('.piece-glyph');
    if (glyph) {
      glyph.classList.remove('just-moved');
      void glyph.offsetWidth;
      glyph.classList.add('just-moved');
      glyph.addEventListener('animationend', () => glyph.classList.remove('just-moved'), { once: true });
    }
  }

  updateUndoRedo();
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

function undo() {
  if (!history.length) return;
  future.push(deepCopy(board));
  board = history.pop();
  moveLog.pop();
  selected = null; highlights = [];
  updateSelectedInfo(null, null);
  renderBoard();
  updateMoveHistory();
  updateUndoRedo();
}

function redo() {
  if (!future.length) return;
  history.push(deepCopy(board));
  board = future.pop();
  moveLog.push({ moveName: '(redo)', captured: null });
  selected = null; highlights = [];
  updateSelectedInfo(null, null);
  renderBoard();
  updateMoveHistory();
  updateUndoRedo();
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
  el.innerHTML = `
    <div class="sel-piece-name">${UNICODE[piece]} ${color} ${type[0].toUpperCase()+type.slice(1)}</div>
    <div class="sel-square">${sqName}</div>
    <div class="sel-moves">${n} valid move${n !== 1 ? 's' : ''}</div>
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
  let whiteTurn = true;

  for (const tok of tokens) {
    b = applyPGNMove(b, tok, whiteTurn);
    whiteTurn = !whiteTurn;
  }
  return b;
}

function applyPGNMove(b, san, white) {
  // Castling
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

  // Strip check/mate/promotion annotations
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

  const dest = s.slice(-2);
  const toCol = dest.charCodeAt(0) - 97;
  const toRow = 8 - parseInt(dest[1]);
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
      const moves = getMoves(b, r, c);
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

const deepCopy = b => b.map(r => [...r]);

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
