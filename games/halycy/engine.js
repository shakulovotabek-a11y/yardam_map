/* Halyçy — движок падающих фигур и бот. Без зависимостей, работает офлайн.
 * Поле 10×22 (две верхние строки скрыты), 7 фигур, «мешок» из семи, вращение с отскоками от стен,
 * удержание фигуры, мусорные строки для дуэли. Бот оценивает каждую постановку по признакам поля.
 */
(function (root) {
  'use strict';

  const W = 10, H = 22, HIDDEN = 2;
  const TYPES = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'];
  const BASE = {
    I: [[0, 1], [1, 1], [2, 1], [3, 1]], J: [[0, 0], [0, 1], [1, 1], [2, 1]], L: [[2, 0], [0, 1], [1, 1], [2, 1]],
    O: [[1, 0], [2, 0], [1, 1], [2, 1]], S: [[1, 0], [2, 0], [0, 1], [1, 1]], T: [[1, 0], [0, 1], [1, 1], [2, 1]],
    Z: [[0, 0], [1, 0], [1, 1], [2, 1]],
  };
  const CELLS = {};
  for (const t of TYPES) {
    const n = t === 'I' ? 4 : 3;
    CELLS[t] = [BASE[t]];
    for (let r = 1; r < 4; r++) CELLS[t].push(t === 'O' ? BASE[t] : CELLS[t][r - 1].map(([x, y]) => [n - 1 - y, x]));
  }
  // таблицы отскоков (y вниз): ключ «из→в»
  const K = (arr) => arr.map(([x, y]) => [x, -y]);
  const KICKS = {
    std: {
      '01': K([[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]]), '10': K([[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]]),
      '12': K([[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]]), '21': K([[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]]),
      '23': K([[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]]), '32': K([[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]]),
      '30': K([[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]]), '03': K([[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]]),
    },
    I: {
      '01': K([[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]]), '10': K([[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]]),
      '12': K([[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]]), '21': K([[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]]),
      '23': K([[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]]), '32': K([[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]]),
      '30': K([[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]]), '03': K([[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]]),
    },
  };

  function mix(a) { let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; return mix(a); }; }
  // состояние генератора лежит в g.rs — партию можно сохранить в JSON и продолжить
  function rand(g) { g.rs = (g.rs + 0x6D2B79F5) >>> 0; return mix(g.rs); }

  function create(seed, startLevel) {
    const g = { board: new Uint8Array(W * H), rs: (seed || 1) >>> 0, bag: [], queue: [], cur: null, hold: null, holdUsed: false,
      score: 0, lines: 0, level: startLevel || 1, startLevel: startLevel || 1, combo: -1, b2b: false, over: false,
      pending: 0, pieces: 0, cleared: [] };
    refill(g);
    spawn(g);
    return g;
  }

  function refill(g) {
    while (g.queue.length < 6) {
      if (!g.bag.length) {
        g.bag = TYPES.slice();
        for (let i = g.bag.length - 1; i > 0; i--) { const j = Math.floor(rand(g) * (i + 1)); [g.bag[i], g.bag[j]] = [g.bag[j], g.bag[i]]; }
      }
      g.queue.push(g.bag.pop());
    }
  }

  function collides(board, t, rot, x, y) {
    for (const [dx, dy] of CELLS[t][rot]) {
      const cx = x + dx, cy = y + dy;
      if (cx < 0 || cx >= W || cy >= H) return true;
      if (cy >= 0 && board[cy * W + cx]) return true;
    }
    return false;
  }

  function spawn(g, t) {
    if (!t) { t = g.queue.shift(); refill(g); }
    g.cur = { t, rot: 0, x: 3, y: 0 };
    if (collides(g.board, t, 0, 3, 0)) { g.over = true; return false; }
    // сразу опускаем на строку, если можно (фигура появляется у кромки видимой части)
    if (!collides(g.board, t, 0, 3, 1)) g.cur.y = 1;
    return true;
  }

  function move(g, dx, dy) {
    const c = g.cur;
    if (g.over || collides(g.board, c.t, c.rot, c.x + dx, c.y + dy)) return false;
    c.x += dx; c.y += dy;
    return true;
  }

  function rotate(g, dir) {
    const c = g.cur;
    if (g.over || c.t === 'O') return false;
    const to = (c.rot + dir + 4) % 4;
    const kicks = (c.t === 'I' ? KICKS.I : KICKS.std)['' + c.rot + to];
    for (const [kx, ky] of kicks) {
      if (!collides(g.board, c.t, to, c.x + kx, c.y + ky)) { c.rot = to; c.x += kx; c.y += ky; return true; }
    }
    return false;
  }

  function dropDistance(g) {
    const c = g.cur;
    let d = 0;
    while (!collides(g.board, c.t, c.rot, c.x, c.y + d + 1)) d++;
    return d;
  }

  function hold(g) {
    if (g.holdUsed || g.over) return false;
    const t = g.cur.t;
    if (g.hold) { const h = g.hold; g.hold = t; spawn(g, h); }
    else { g.hold = t; spawn(g); }
    g.holdUsed = true;
    return true;
  }

  const gravity = level => Math.pow(Math.max(0.05, 0.8 - (Math.min(level, 20) - 1) * 0.007), Math.min(level, 20) - 1);
  const ATTACK = [0, 0, 1, 2, 4];
  const LINE_SCORE = [0, 100, 300, 500, 800];

  function clearRows(board) {
    const rows = [];
    for (let y = 0; y < H; y++) {
      let full = true;
      for (let x = 0; x < W; x++) if (!board[y * W + x]) { full = false; break; }
      if (full) rows.push(y);
    }
    if (!rows.length) return rows;
    let dst = H - 1;
    for (let y = H - 1; y >= 0; y--) {
      if (rows.includes(y)) continue;
      if (dst !== y) board.copyWithin(dst * W, y * W, y * W + W);
      dst--;
    }
    for (let y = dst; y >= 0; y--) board.fill(0, y * W, y * W + W);
    return rows;
  }

  // Фиксирует текущую фигуру. Возвращает, что произошло: для анимации, очков и атаки в дуэли.
  function lock(g) {
    const c = g.cur, id = TYPES.indexOf(c.t) + 1;
    let above = true;
    for (const [dx, dy] of CELLS[c.t][c.rot]) {
      const cy = c.y + dy;
      g.board[cy * W + c.x + dx] = id;
      if (cy >= HIDDEN) above = false;
    }
    const before = g.board.slice();
    const rows = clearRows(g.board);
    const n = rows.length;
    const rowData = rows.map(y => Array.from(before.subarray(y * W, y * W + W)));
    let attack = 0;
    if (n) {
      const b2b = n === 4 && g.b2b;
      g.combo++;
      g.score += LINE_SCORE[n] * g.level * (b2b ? 1.5 : 1) + (g.combo > 0 ? 50 * g.combo * g.level : 0);
      g.b2b = n === 4;
      g.lines += n;
      g.level = Math.max(g.startLevel, 1 + Math.floor(g.lines / 10));
      attack = ATTACK[n] + (b2b ? 1 : 0) + (g.combo >= 2 ? Math.floor(g.combo / 2) : 0);
      // атака сначала гасит свой входящий мусор
      const cancel = Math.min(attack, g.pending);
      g.pending -= cancel; attack -= cancel;
      g.cleared.push(...rowData);
      if (g.cleared.length > 60) g.cleared.splice(0, g.cleared.length - 60);
    } else {
      g.combo = -1;
      // упавшая фигура уже вписана в поле — её не надо сдвигать вместе с мусором
      if (g.pending) { g.cur = null; addGarbage(g, g.pending); g.pending = 0; }
    }
    g.pieces++;
    g.holdUsed = false;
    if (above) g.over = true;
    else spawn(g);
    return { rows, n, attack, before, rowData };
  }

  function hardDrop(g) {
    const d = dropDistance(g);
    g.cur.y += d;
    g.score += 2 * d;
    return lock(g);
  }

  function addGarbage(g, k) {
    if (k <= 0) return;
    for (let y = 0; y < k; y++) for (let x = 0; x < W; x++) if (g.board[y * W + x]) g.over = true;
    g.board.copyWithin(0, k * W);
    const hole = Math.floor(rand(g) * W);
    for (let y = H - k; y < H; y++) for (let x = 0; x < W; x++) g.board[y * W + x] = x === hole ? 0 : 8;
    if (g.cur && collides(g.board, g.cur.t, g.cur.rot, g.cur.x, g.cur.y)) {
      if (!collides(g.board, g.cur.t, g.cur.rot, g.cur.x, g.cur.y - k)) g.cur.y -= k; else g.over = true;
    }
  }

  // ---------- бот ----------
  // Признаки поля и веса — классическая линейная оценка для этого жанра.
  const WTS = { land: -4.5, rows: 3.42, rowT: -3.22, colT: -9.35, holes: -7.9, wells: -3.39 };

  function features(board, landY, n) {
    let rowT = 0, colT = 0, holes = 0, wells = 0;
    for (let y = HIDDEN; y < H; y++) {
      let prev = 1;
      for (let x = 0; x < W; x++) { const f = board[y * W + x] ? 1 : 0; if (f !== prev) rowT++; prev = f; }
      if (!prev) rowT++;
    }
    for (let x = 0; x < W; x++) {
      let prev = 0, seenBlock = false;
      for (let y = HIDDEN; y < H; y++) {
        const f = board[y * W + x] ? 1 : 0;
        if (f !== prev) colT++;
        prev = f;
        if (f) seenBlock = true; else if (seenBlock) holes++;
      }
      if (!prev) colT++;
      let depth = 0;
      for (let y = HIDDEN; y < H; y++) {
        const filled = board[y * W + x];
        const l = x === 0 || board[y * W + x - 1], r = x === W - 1 || board[y * W + x + 1];
        if (!filled && l && r) { depth++; wells += depth; }
        else if (filled) break;
        else depth = 0;
      }
    }
    const land = H - landY;
    return WTS.land * land + WTS.rows * n + WTS.rowT * rowT + WTS.colT * colT + WTS.holes * holes + WTS.wells * wells;
  }

  function placements(board, t) {
    const out = [], seen = new Set();
    for (let rot = 0; rot < 4; rot++) {
      const cells = CELLS[t][rot];
      const key = cells.map(([x, y]) => x + ',' + y).sort().join(';');
      if (seen.has(key)) continue;
      seen.add(key);
      for (let x = -2; x < W; x++) {
        if (collides(board, t, rot, x, 0)) continue;
        let y = 0;
        while (!collides(board, t, rot, x, y + 1)) y++;
        const b = board.slice(), id = TYPES.indexOf(t) + 1;
        let sy = 0;
        for (const [dx, dy] of cells) { b[(y + dy) * W + x + dx] = id; sy += y + dy; }
        const n = clearRows(b).length;
        out.push({ t, rot, x, y, board: b, score: features(b, sy / 4, n), n });
      }
    }
    return out;
  }

  // Лучшая постановка текущей фигуры (и при useHold — фигуры из удержания/следующей).
  function botPlan(g, opts) {
    opts = opts || {};
    const noise = opts.noise || 0, rnd = opts.rnd || Math.random;
    const cands = placements(g.board, g.cur.t).map(p => ({ ...p, hold: false }));
    if (opts.useHold && !g.holdUsed) {
      const ht = g.hold || g.queue[0];
      if (ht !== g.cur.t) cands.push(...placements(g.board, ht).map(p => ({ ...p, hold: true })));
    }
    if (!cands.length) return null;
    // в дуэли сильный бот чуть больше ценит сразу несколько рядов (атака)
    for (const c of cands) { c.v = c.score + (opts.attack ? [0, 0, 1.5, 4, 9][c.n] : 0) + (noise ? (rnd() - 0.5) * noise : 0); }
    if (opts.lookahead) {
      cands.sort((a, b) => b.v - a.v);
      for (const c of cands.slice(0, 6)) {
        const next = c.hold ? (g.hold ? g.queue[0] : g.queue[1]) : g.queue[0];
        let best = -Infinity;
        for (const p of placements(c.board, next)) if (p.score > best) best = p.score;
        c.v = c.v * 0.4 + (best === -Infinity ? -1e4 : best) * 0.6;
      }
      cands.splice(6);
    }
    let best = cands[0];
    for (const c of cands) if (c.v > best.v) best = c;
    return { hold: best.hold, rot: best.rot, x: best.x };
  }

  function serialize(g) { return JSON.stringify({ ...g, board: Array.from(g.board), cleared: g.cleared }); }
  function deserialize(str) { const o = JSON.parse(str); o.board = Uint8Array.from(o.board); return o; }

  const api = { W, H, HIDDEN, TYPES, CELLS, create, collides, move, rotate, dropDistance, hold, hardDrop, lock, addGarbage, gravity, botPlan, rng, serialize, deserialize };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HalycyEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
