const PIECE_VAL = { P:100, N:320, B:330, R:500, Q:900, K:20000,
                    p:100, n:320, b:330, r:500, q:900, k:20000 };

// Piece-square tables (from white's perspective, row 0 = rank 8)
const PST = {
  P: [
    [0,  0,  0,  0,  0,  0,  0,  0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [5,  5, 10, 25, 25, 10,  5,  5],
    [0,  0,  0, 20, 20,  0,  0,  0],
    [5, -5,-10,  0,  0,-10, -5,  5],
    [5, 10, 10,-20,-20, 10, 10,  5],
    [0,  0,  0,  0,  0,  0,  0,  0]
  ],
  N: [
    [-50,-40,-30,-30,-30,-30,-40,-50],
    [-40,-20,  0,  0,  0,  0,-20,-40],
    [-30,  0, 10, 15, 15, 10,  0,-30],
    [-30,  5, 15, 20, 20, 15,  5,-30],
    [-30,  0, 15, 20, 20, 15,  0,-30],
    [-30,  5, 10, 15, 15, 10,  5,-30],
    [-40,-20,  0,  5,  5,  0,-20,-40],
    [-50,-40,-30,-30,-30,-30,-40,-50]
  ],
  B: [
    [-20,-10,-10,-10,-10,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  5, 10, 10,  5,  0,-10],
    [-10,  5,  5, 10, 10,  5,  5,-10],
    [-10,  0, 10, 10, 10, 10,  0,-10],
    [-10, 10, 10, 10, 10, 10, 10,-10],
    [-10,  5,  0,  0,  0,  0,  5,-10],
    [-20,-10,-10,-10,-10,-10,-10,-20]
  ],
  R: [
    [0,  0,  0,  0,  0,  0,  0,  0],
    [5, 10, 10, 10, 10, 10, 10,  5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [0,  0,  0,  5,  5,  0,  0,  0]
  ],
  Q: [
    [-20,-10,-10, -5, -5,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  5,  5,  5,  5,  0,-10],
    [-5,  0,  5,  5,  5,  5,  0, -5],
    [0,  0,  5,  5,  5,  5,  0, -5],
    [-10,  5,  5,  5,  5,  5,  0,-10],
    [-10,  0,  5,  0,  0,  0,  0,-10],
    [-20,-10,-10, -5, -5,-10,-10,-20]
  ],
  K: [
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-20,-30,-30,-40,-40,-30,-30,-20],
    [-10,-20,-20,-20,-20,-20,-20,-10],
    [20, 20,  0,  0,  0,  0, 20, 20],
    [20, 30, 10,  0,  0, 10, 30, 20]
  ]
};

function evaluate(b) {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = b[r][c];
      if (!p) continue;
      const type  = p.toUpperCase();
      const white = p === p.toUpperCase();
      const pstRow = white ? r : 7 - r;
      const val = PIECE_VAL[type] + (PST[type]?.[pstRow]?.[c] ?? 0);
      score += white ? val : -val;
    }
  }
  return score;
}

function orderMoves(moves, b) {
  return moves.sort((a, b_) => {
    const aCapVal = b[a.tr][a.tc] ? (PIECE_VAL[b[a.tr][a.tc].toUpperCase()] || 0) : 0;
    const bCapVal = b[b_.tr][b_.tc] ? (PIECE_VAL[b[b_.tr][b_.tc].toUpperCase()] || 0) : 0;
    // Also boost check moves
    const aCheck = a.meta?.check ? 50 : 0;
    const bCheck = b_.meta?.check ? 50 : 0;
    return (bCapVal + bCheck) - (aCapVal + aCheck);
  });
}

function getAllMovesFlat(b, forWhite) {
  const flat = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = b[r][c];
      if (!p || (p === p.toUpperCase()) !== forWhite) continue;
      const moves = getMoves(b, r, c);
      moves.forEach(m => flat.push({ fr: r, fc: c, tr: m.row, tc: m.col, meta: m }));
    }
  }
  return flat;
}

function applyMove(b, mv) {
  const nb = deepCopy(b);
  const p  = nb[mv.fr][mv.fc];
  if (!p) return nb;

  if (mv.meta?.castling) {
    const rank = (p === p.toUpperCase()) ? 7 : 0;
    nb[rank][4] = null;
    if (mv.meta.castling === 'K') {
      nb[rank][6] = p === 'K' ? 'K' : 'k';
      nb[rank][5] = p === 'K' ? 'R' : 'r';
      nb[rank][7] = null;
    } else {
      nb[rank][2] = p === 'K' ? 'K' : 'k';
      nb[rank][3] = p === 'K' ? 'R' : 'r';
      nb[rank][0] = null;
    }
  } else {
    nb[mv.tr][mv.tc] = p;
    nb[mv.fr][mv.fc] = null;
    // Auto-promote to queen for search
    if (p === 'P' && mv.tr === 0) nb[mv.tr][mv.tc] = 'Q';
    if (p === 'p' && mv.tr === 7) nb[mv.tr][mv.tc] = 'q';
  }
  return nb;
}

const ENGINE_DEPTH = 3; // depth 3 = looks 3 half-moves deep (fast enough for browser)

function minimax(b, depth, alpha, beta, maximizing) {
  if (depth === 0) return { score: evaluate(b), move: null };

  const moves = orderMoves(getAllMovesFlat(b, maximizing), b);

  if (moves.length === 0) {
    // Checkmate or stalemate
    if (isInCheck(b, maximizing)) return { score: maximizing ? -99999 : 99999, move: null };
    return { score: 0, move: null }; // stalemate
  }

  let best = null;

  if (maximizing) {
    let maxScore = -Infinity;
    for (const mv of moves) {
      const nb     = applyMove(b, mv);
      const result = minimax(nb, depth - 1, alpha, beta, false);
      if (result.score > maxScore) {
        maxScore = result.score;
        best     = mv;
      }
      alpha = Math.max(alpha, maxScore);
      if (beta <= alpha) break; // β cut-off
    }
    return { score: maxScore, move: best };
  } else {
    let minScore = Infinity;
    for (const mv of moves) {
      const nb     = applyMove(b, mv);
      const result = minimax(nb, depth - 1, alpha, beta, true);
      if (result.score < minScore) {
        minScore = result.score;
        best     = mv;
      }
      beta = Math.min(beta, minScore);
      if (beta <= alpha) break; // α cut-off
    }
    return { score: minScore, move: best };
  }
}

function classifyMove(b, mv, forWhite, scoreBefore, scoreAfter) {
  const p       = b[mv.fr][mv.fc];
  const target  = b[mv.tr][mv.tc];
  const isCapture = !!target;
  const delta   = forWhite ? (scoreAfter - scoreBefore) : (scoreBefore - scoreAfter);

  // Is the piece moving into danger?
  const nb = applyMove(b, mv);
  const landingAttacked = isAttacked(nb, mv.tr, mv.tc, !forWhite);
  const pieceVal = PIECE_VAL[p.toUpperCase()] || 0;
  const captureVal = target ? (PIECE_VAL[target.toUpperCase()] || 0) : 0;

  if (mv.meta?.checkmate) return { label: 'Checkmate!', emoji: '♟', color: '#ff3030', isBrilliant: true };
  if (mv.meta?.check)     return { label: 'Check',      emoji: '⚠',  color: '#ff9020', isBrilliant: false };

  if (isCapture && landingAttacked) {
    if (captureVal >= pieceVal) {
      return { label: 'Brilliant!', emoji: '★', color: '#00e5ff', isBrilliant: true };
    } else {
      return { label: 'Sacrifice',  emoji: '⚡', color: '#ffd700', isBrilliant: false };
    }
  }

  if (delta > 200) return { label: 'Excellent',  emoji: '✦', color: '#64ff64', isBrilliant: false };
  if (delta > 50)  return { label: 'Good',        emoji: '●', color: '#96d696', isBrilliant: false };
  if (delta < -50) return { label: 'Risky',       emoji: '▲', color: '#ff8040', isBrilliant: false };
  return               { label: 'Normal',          emoji: '→', color: '#aaaaaa', isBrilliant: false };
}

// Returns array of recommended lines:
// Each line: { moves: [{fr,fc,tr,tc,label,color,emoji,isBrilliant}], opponent: {fr,fc,tr,tc} }
function getRecommendations(b, forWhite, topN = 3) {
  const allMoves = getAllMovesFlat(b, forWhite);
  if (allMoves.length === 0) return [];

  const scoreBefore = evaluate(b);

  // Score all top-level moves
  const scored = allMoves.map(mv => {
    const nb         = applyMove(b, mv);
    const result     = minimax(nb, ENGINE_DEPTH - 1, -Infinity, Infinity, !forWhite);
    const scoreAfter = result.score;
    const opponentMv = result.move; // what opponent would play back
    return { mv, scoreAfter, opponentMv };
  });

  // Sort: best for forWhite
  scored.sort((a, b_) => forWhite
    ? b_.scoreAfter - a.scoreAfter
    : a.scoreAfter - b_.scoreAfter
  );

  // Take top N unique source squares to avoid showing 5 pawn moves
  const seen = new Set();
  const top  = [];
  for (const entry of scored) {
    const key = `${entry.mv.fr},${entry.mv.fc}`;
    if (!seen.has(key)) {
      seen.add(key);
      top.push(entry);
    }
    if (top.length >= topN) break;
  }

  return top.map((entry, i) => {
    const { mv, scoreAfter, opponentMv } = entry;
    const afterBoard = applyMove(b, mv);
    const classification = classifyMove(b, mv, forWhite, scoreBefore, scoreAfter);

    // Opponent best response
    let oppLine = null;
    if (opponentMv) {
      oppLine = opponentMv;
    }

    return {
      rank:       i + 1,
      mv,
      classification,
      scoreAfter,
      oppMove:    oppLine,
      afterBoard,
    };
  });
}

let arrowSVG = null;
let activeRecommendations = null;

function getSquareCenter(row, col) {
  const cb  = document.getElementById('chessboard');
  const sq  = document.getElementById(`sq-${row}-${col}`);
  if (!sq || !cb) return { x: 0, y: 0 };
  const cbRect = cb.getBoundingClientRect();
  const sqRect = sq.getBoundingClientRect();
  return {
    x: sqRect.left - cbRect.left + sqRect.width  / 2,
    y: sqRect.top  - cbRect.top  + sqRect.height / 2,
  };
}

function createArrowSVG() {
  // Remove old
  const old = document.getElementById('arrow-svg-layer');
  if (old) old.remove();

  const cb  = document.getElementById('chessboard');
  if (!cb) return null;
  const rect = cb.getBoundingClientRect();

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'arrow-svg-layer';
  svg.setAttribute('width',  rect.width);
  svg.setAttribute('height', rect.height);
  svg.style.cssText = `
    position:absolute; top:0; left:0;
    pointer-events:none; z-index:50;
    width:100%; height:100%;
  `;

  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  const COLORS = ['#64ff64','#00e5ff','#ff9020','#ff3030','#ffd700','#aaaaaa','#ff6699','#96d696'];
  COLORS.forEach(color => {
    const markerId = `arrowhead-${color.replace('#','')}`;
    const marker   = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
    marker.setAttribute('id',          markerId);
    marker.setAttribute('markerWidth', '8');
    marker.setAttribute('markerHeight','6');
    marker.setAttribute('refX',        '7');
    marker.setAttribute('refY',        '3');
    marker.setAttribute('orient',      'auto');
    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    poly.setAttribute('points', '0 0, 8 3, 0 6');
    poly.setAttribute('fill', color);
    marker.appendChild(poly);
    defs.appendChild(marker);
  });
  svg.appendChild(defs);

  const container = document.getElementById('board-container');
  if (container) container.appendChild(svg);

  return svg;
}

function drawArrow(svg, fr, fc, tr, tc, color, label, rank, opacity = 1, isOpp = false) {
  const from = getSquareCenter(fr, fc);
  const to   = getSquareCenter(tr, tc);
  if (!from || !to) return;

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.sqrt(dx*dx + dy*dy);
  if (len < 1) return;

  const markerId = `arrowhead-${color.replace('#','')}`;
  const strokeW  = isOpp ? 4 : 6;
  
  const shrink = 18 / len;
  const tx = to.x - dx * shrink;
  const ty = to.y - dy * shrink;

  // Small offset for opponent arrow to not overlap exactly
  const perpX = isOpp ? (-dy / len) * 6 : 0;
  const perpY = isOpp ? ( dx / len) * 6 : 0;

  const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line.setAttribute('x1', from.x + perpX);
  line.setAttribute('y1', from.y + perpY);
  line.setAttribute('x2', tx + perpX);
  line.setAttribute('y2', ty + perpY);
  line.setAttribute('stroke',       color);
  line.setAttribute('stroke-width', strokeW);
  line.setAttribute('stroke-linecap', 'round');
  line.setAttribute('opacity',      opacity);
  line.setAttribute('marker-end',   `url(#${markerId})`);

  if (isOpp) {
    line.setAttribute('stroke-dasharray', '8,4');
  }

  svg.appendChild(line);

  // Badge circle with rank number + classification label
  if (!isOpp) {
    const midX = (from.x + tx) / 2 + perpX;
    const midY = (from.y + ty) / 2 + perpY;

    // Badge bg
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', midX);
    circle.setAttribute('cy', midY);
    circle.setAttribute('r',  14);
    circle.setAttribute('fill',   '#1a1a22');
    circle.setAttribute('stroke', color);
    circle.setAttribute('stroke-width', 2);
    circle.setAttribute('opacity', opacity);
    svg.appendChild(circle);

    // Rank number
    const rankText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    rankText.setAttribute('x', midX);
    rankText.setAttribute('y', midY - 2);
    rankText.setAttribute('text-anchor',   'middle');
    rankText.setAttribute('dominant-baseline', 'middle');
    rankText.setAttribute('font-size',  '11');
    rankText.setAttribute('font-weight','700');
    rankText.setAttribute('font-family','JetBrains Mono, monospace');
    rankText.setAttribute('fill',   color);
    rankText.setAttribute('opacity', opacity);
    rankText.textContent = rank;
    svg.appendChild(rankText);

    // Label below badge
    const labelText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    labelText.setAttribute('x', midX);
    labelText.setAttribute('y', midY + 22);
    labelText.setAttribute('text-anchor', 'middle');
    labelText.setAttribute('font-size',  '9');
    labelText.setAttribute('font-weight','600');
    labelText.setAttribute('font-family','JetBrains Mono, monospace');
    labelText.setAttribute('fill',   color);
    labelText.setAttribute('opacity', opacity * 0.9);
    labelText.textContent = label;
    svg.appendChild(labelText);
  } else {
    // Opponent arrow: just a small "?" badge
    const midX = (from.x + tx) / 2 + perpX;
    const midY = (from.y + ty) / 2 + perpY;
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', midX);
    circle.setAttribute('cy', midY);
    circle.setAttribute('r', 10);
    circle.setAttribute('fill', '#1a1a22');
    circle.setAttribute('stroke', color);
    circle.setAttribute('stroke-width', 1.5);
    circle.setAttribute('opacity', opacity * 0.8);
    svg.appendChild(circle);

    const qmark = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    qmark.setAttribute('x', midX);
    qmark.setAttribute('y', midY);
    qmark.setAttribute('text-anchor', 'middle');
    qmark.setAttribute('dominant-baseline', 'middle');
    qmark.setAttribute('font-size', '11');
    qmark.setAttribute('font-weight', '700');
    qmark.setAttribute('fill', color);
    qmark.setAttribute('opacity', opacity * 0.8);
    qmark.textContent = '?';
    svg.appendChild(qmark);
  }
}

function clearArrows() {
  const svg = document.getElementById('arrow-svg-layer');
  if (svg) svg.remove();
  activeRecommendations = null;
  document.getElementById('rec-panel')?.classList.remove('visible');
}

function renderRecommendations(recs, forWhite) {
  clearArrows();
  if (!recs || recs.length === 0) return;

  activeRecommendations = { recs, forWhite };
  const svg = createArrowSVG();
  if (!svg) return;

  const RANK_OPACITY = [1, 0.72, 0.50];

  recs.forEach((rec, i) => {
    const { mv, classification, oppMove } = rec;
    const opacity = RANK_OPACITY[i] ?? 0.4;

    // Main recommendation arrow
    drawArrow(svg, mv.fr, mv.fc, mv.tr, mv.tc,
      classification.color, classification.label, rec.rank, opacity, false);

    // Opponent response arrow (dashed, lighter)
    if (oppMove) {
      const oppColor = forWhite ? '#ff6699' : '#6699ff';
      drawArrow(svg, oppMove.fr, oppMove.fc, oppMove.tr, oppMove.tc,
        oppColor, '?', '?', opacity * 0.65, true);
    }
  });

  // Update recommendation panel
  updateRecPanel(recs, forWhite);
}

function updateRecPanel(recs, forWhite) {
  const panel = document.getElementById('rec-panel');
  if (!panel) return;

  const side = forWhite ? '♙ White' : '♟ Black';
  panel.innerHTML = `
    <div class="rec-header">
      <span class="rec-title">Best Moves for ${side}</span>
      <button class="rec-close" onclick="clearArrows()">✕</button>
    </div>
    ${recs.map(rec => {
      const { mv, classification, scoreAfter, oppMove } = rec;
      const piece = board[mv.fr][mv.fc];
      const pName = piece ? (PIECE_TYPE_MAP[piece][0].toUpperCase() + PIECE_TYPE_MAP[piece].slice(1)) : '?';
      const from  = `${colLabel(mv.fc)}${8-mv.fr}`;
      const to    = `${colLabel(mv.tc)}${8-mv.tr}`;
      const oppP  = oppMove ? board[oppMove.fr]?.[oppMove.fc] : null;
      const oppFrom = oppMove ? `${colLabel(oppMove.fc)}${8-oppMove.fr}` : '';
      const oppTo   = oppMove ? `${colLabel(oppMove.tc)}${8-oppMove.tr}` : '';

      return `
        <div class="rec-item ${rec.rank === 1 ? 'rec-best' : ''}" style="border-color:${classification.color}22">
          <div class="rec-rank" style="background:${classification.color};color:#0f0f13">${rec.rank}</div>
          <div class="rec-info">
            <div class="rec-move">
              <span class="rec-piece">${piece ? UNICODE[piece] : ''}</span>
              <span class="rec-coords">${from} → ${to}</span>
              <span class="rec-badge ${classification.isBrilliant ? 'badge-brilliant' : ''}" style="background:${classification.color}22;color:${classification.color}">
                ${classification.emoji} ${classification.label}
              </span>
            </div>
            ${oppMove ? `
            <div class="rec-opp">
              <span style="color:#888">Opp likely:</span>
              ${oppP ? UNICODE[oppP] : ''} ${oppFrom} → ${oppTo}
            </div>` : ''}
          </div>
        </div>
      `;
    }).join('')}
  `;
  panel.classList.add('visible');
}

// ── TRIGGER BUTTON HANDLERS ────────────────────────────────────────────────────
function runRecommendation(forWhite) {
  const btn = document.getElementById(forWhite ? 'btn-rec-white' : 'btn-rec-black');
  if (btn) {
    btn.textContent = '⏳ Calculating...';
    btn.disabled = true;
  }

  // Defer to next frame so UI updates
  setTimeout(() => {
    try {
      const recs = getRecommendations(board, forWhite, 3);
      renderRecommendations(recs, forWhite);
    } catch(e) {
      console.error('Engine error:', e);
    } finally {
      if (btn) {
        btn.textContent = forWhite ? '♙ Best for White' : '♟ Best for Black';
        btn.disabled = false;
      }
    }
  }, 30);
}

// Re-render arrows on board resize / flip
function refreshArrows() {
  if (!activeRecommendations) return;
  const { recs, forWhite } = activeRecommendations;
  // Recreate SVG (positions may have changed)
  const svg = createArrowSVG();
  if (!svg) return;
  const RANK_OPACITY = [1, 0.72, 0.50];
  recs.forEach((rec, i) => {
    const { mv, classification, oppMove } = rec;
    const opacity = RANK_OPACITY[i] ?? 0.4;
    drawArrow(svg, mv.fr, mv.fc, mv.tr, mv.tc,
      classification.color, classification.label, rec.rank, opacity, false);
    if (oppMove) {
      const oppColor = forWhite ? '#ff6699' : '#6699ff';
      drawArrow(svg, oppMove.fr, oppMove.fc, oppMove.tr, oppMove.tc,
        oppColor, '?', '?', opacity * 0.65, true);
    }
  });
}

// Call this from chess.js after renderBoard
function onBoardRendered() {
  // slight delay to let DOM settle
  setTimeout(refreshArrows, 20);
}
