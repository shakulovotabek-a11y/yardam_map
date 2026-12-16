/* Гёль — движок «три в ряд» и бот. Без зависимостей, работает офлайн.
 * Доска 8×8, значения клеток: -1 пусто, иначе цвет (0..5) | особая фишка << 3.
 * Ход возвращает список событий (обмен, сбор, падение, перемешивание) — их проигрывает анимация.
 */
(function (root) {
  'use strict';

  const N = 8;
  const NONE = 0, ROW = 1, COL = 2, BOMB = 3, STAR = 4;
  const STAR_V = 7 | (STAR << 3);
  const col = v => v & 7, sp = v => v >> 3;
  const mk = (c, s) => c | (s << 3);

  function mix(a) { let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; return mix(a); }; }
  function rand(s) { s.rs = (s.rs + 0x6D2B79F5) >>> 0; return mix(s.rs); }

  function create(opts) {
    opts = opts || {};
    const s = { b: new Int8Array(N * N), weave: new Uint8Array(N * N), colors: opts.colors || 6, rs: (opts.seed >>> 0) || 1,
      score: 0, collected: [0, 0, 0, 0, 0, 0, 0, 0], woven: 0 };
    if (opts.weave) opts.weave.forEach(i => { s.weave[i] = 1; });
    fill(s);
    return s;
  }
  function clone(s) {
    return { b: s.b.slice(), weave: s.weave.slice(), colors: s.colors, rs: s.rs, score: s.score, collected: s.collected.slice(), woven: s.woven };
  }
  const plain = (b, i) => b[i] >= 0 && sp(b[i]) !== STAR;
  const same = (b, i, c) => b[i] >= 0 && sp(b[i]) !== STAR && col(b[i]) === c;

  function fill(s) {
    for (let tries = 0; tries < 200; tries++) {
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = y * N + x;
        let c;
        do c = Math.floor(rand(s) * s.colors);
        while ((x >= 2 && col(s.b[i - 1]) === c && col(s.b[i - 2]) === c) || (y >= 2 && col(s.b[i - N]) === c && col(s.b[i - 2 * N]) === c));
        s.b[i] = c;
      }
      if (hasMove(s)) return;
    }
  }

  // ---------- поиск совпадений ----------
  function findGroups(b) {
    const runs = [];
    for (let y = 0; y < N; y++) {
      let x = 0;
      while (x < N) {
        const i = y * N + x;
        if (!plain(b, i)) { x++; continue; }
        const c = col(b[i]);
        let e = x + 1;
        while (e < N && same(b, y * N + e, c)) e++;
        if (e - x >= 3) { const cells = []; for (let k = x; k < e; k++) cells.push(y * N + k); runs.push({ cells, dir: 'h' }); }
        x = e;
      }
    }
    for (let x = 0; x < N; x++) {
      let y = 0;
      while (y < N) {
        const i = y * N + x;
        if (!plain(b, i)) { y++; continue; }
        const c = col(b[i]);
        let e = y + 1;
        while (e < N && same(b, e * N + x, c)) e++;
        if (e - y >= 3) { const cells = []; for (let k = y; k < e; k++) cells.push(k * N + x); runs.push({ cells, dir: 'v' }); }
        y = e;
      }
    }
    // серии, у которых есть общая клетка, — одна группа (уголки и буква Т)
    const parent = runs.map((_, k) => k);
    const find = k => (parent[k] === k ? k : (parent[k] = find(parent[k])));
    const owner = new Map();
    runs.forEach((r, k) => r.cells.forEach(i => { if (owner.has(i)) parent[find(k)] = find(owner.get(i)); else owner.set(i, k); }));
    const groups = new Map();
    runs.forEach((r, k) => { const root = find(k); if (!groups.has(root)) groups.set(root, []); groups.get(root).push(r); });
    return [...groups.values()].map(rs => {
      const cells = new Set(); rs.forEach(r => r.cells.forEach(i => cells.add(i)));
      return { runs: rs, cells, color: col(b[rs[0].cells[0]]) };
    });
  }

  // какая особая фишка рождается из группы и где
  function specialOf(g, prefer) {
    let maxLen = 0, h = false, v = false, longest = null;
    for (const r of g.runs) { if (r.cells.length > maxLen) { maxLen = r.cells.length; longest = r; } if (r.dir === 'h') h = true; else v = true; }
    let kind = NONE;
    if (maxLen >= 5) kind = STAR;
    else if (h && v) kind = BOMB;
    else if (maxLen === 4) kind = longest.dir === 'h' ? ROW : COL;
    if (!kind) return null;
    let at = prefer.find(i => g.cells.has(i));
    if (at === undefined) {
      if (h && v) { // пересечение серий
        const hs = new Set(); g.runs.filter(r => r.dir === 'h').forEach(r => r.cells.forEach(i => hs.add(i)));
        at = g.runs.filter(r => r.dir === 'v').flatMap(r => r.cells).find(i => hs.has(i));
      }
      if (at === undefined) at = longest.cells[longest.cells.length >> 1];
    }
    return { i: at, v: kind === STAR ? STAR_V : mk(g.color, kind) };
  }

  // ---------- сбор клеток с цепными взрывами ----------
  function mostCommon(b) {
    const cnt = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < N * N; i++) if (plain(b, i)) cnt[col(b[i])]++;
    let best = 0; for (let c = 1; c < 8; c++) if (cnt[c] > cnt[best]) best = c;
    return best;
  }
  function effectCells(b, i, v) {
    const x = i % N, y = (i / N) | 0, out = [];
    const k = sp(v);
    if (k === ROW) for (let xx = 0; xx < N; xx++) out.push(y * N + xx);
    else if (k === COL) for (let yy = 0; yy < N; yy++) out.push(yy * N + x);
    else if (k === BOMB) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && xx < N && yy >= 0 && yy < N) out.push(yy * N + xx); }
    else if (k === STAR) { const c = mostCommon(b); for (let j = 0; j < N * N; j++) if (same(b, j, c)) out.push(j); }
    return out;
  }
  function clearCells(s, start, made, chain, res) {
    const b = s.b, done = new Set(), effects = [], queue = [...start];
    while (queue.length) {
      const i = queue.pop();
      if (done.has(i) || b[i] < 0) continue;
      done.add(i);
      const v = b[i];
      if (sp(v)) { effects.push({ i, kind: sp(v), v }); for (const j of effectCells(b, i, v)) if (!done.has(j)) queue.push(j); }
    }
    const cells = [...done];
    for (const i of cells) {
      const v = b[i];
      if (sp(v) !== STAR && col(v) < 6) { s.collected[col(v)]++; res.byColor[col(v)]++; }
      if (s.weave[i]) { s.weave[i] = 0; s.woven++; res.woven++; }
      b[i] = -1;
    }
    for (const m of made) b[m.i] = m.v;
    const gain = cells.length * 10 * chain + made.length * 40 + effects.length * 20;
    s.score += gain; res.gain += gain; res.cleared += cells.length;
    return { t: 'clear', cells, made, effects, chain, gain };
  }

  // ---------- падение и досыпание ----------
  function gravity(s) {
    const b = s.b, moves = [], spawns = [];
    for (let x = 0; x < N; x++) {
      let w = N - 1;
      for (let y = N - 1; y >= 0; y--) {
        const i = y * N + x;
        if (b[i] >= 0) { if (w !== y) { b[w * N + x] = b[i]; b[i] = -1; moves.push([i, w * N + x]); } w--; }
      }
      const k = w + 1;
      for (let y = w; y >= 0; y--) { const v = Math.floor(rand(s) * s.colors); b[y * N + x] = v; spawns.push([y * N + x, v, k]); }
    }
    return { t: 'fall', moves, spawns };
  }

  // ---------- ходы ----------
  const adjacent = (a, c) => a >= 0 && c >= 0 && a < N * N && c < N * N &&
    ((Math.abs(a - c) === 1 && ((a / N) | 0) === ((c / N) | 0)) || Math.abs(a - c) === N);

  function lineAt(b, i) {
    if (!plain(b, i)) return false;
    const c = col(b[i]), x = i % N, y = (i / N) | 0;
    let l = x, r = x, u = y, d = y;
    while (l > 0 && same(b, y * N + l - 1, c)) l--;
    while (r < N - 1 && same(b, y * N + r + 1, c)) r++;
    if (r - l >= 2) return true;
    while (u > 0 && same(b, (u - 1) * N + x, c)) u--;
    while (d < N - 1 && same(b, (d + 1) * N + x, c)) d++;
    return d - u >= 2;
  }
  function validSwap(b, a, c) {
    if (!adjacent(a, c) || b[a] < 0 || b[c] < 0) return false;
    if (sp(b[a]) === STAR || sp(b[c]) === STAR) return true;
    if (sp(b[a]) && sp(b[c])) return true;
    const t = b[a]; b[a] = b[c]; b[c] = t;
    const ok = lineAt(b, a) || lineAt(b, c);
    b[c] = b[a]; b[a] = t;
    return ok;
  }
  function validMoves(s) {
    const out = [];
    for (let i = 0; i < N * N; i++) {
      if ((i % N) < N - 1 && validSwap(s.b, i, i + 1)) out.push([i, i + 1]);
      if (i + N < N * N && validSwap(s.b, i, i + N)) out.push([i, i + N]);
    }
    return out;
  }
  function hasMove(s) {
    for (let i = 0; i < N * N; i++) {
      if ((i % N) < N - 1 && validSwap(s.b, i, i + 1)) return true;
      if (i + N < N * N && validSwap(s.b, i, i + N)) return true;
    }
    return false;
  }

  function shuffle(s) {
    const vals = Array.from(s.b);
    for (let tries = 0; tries < 300; tries++) {
      for (let i = vals.length - 1; i > 0; i--) { const j = Math.floor(rand(s) * (i + 1)); [vals[i], vals[j]] = [vals[j], vals[i]]; }
      s.b.set(vals);
      if (!findGroups(s.b).length && hasMove(s)) return;
    }
    fill(s);
  }

  // Ход: обмен клеток a и c. Возвращает { ok, events, gain, extra, byColor, woven, cleared, chain }.
  function applyMove(s, a, c) {
    const res = { ok: false, events: [], gain: 0, extra: false, byColor: [0, 0, 0, 0, 0, 0, 0, 0], woven: 0, cleared: 0, chain: 0, made: 0 };
    if (!validSwap(s.b, a, c)) { res.events.push({ t: 'swap', a, b: c, ok: false }); return res; }
    res.ok = true;
    const b = s.b, va = b[a], vc = b[c];
    b[a] = vc; b[c] = va;
    res.events.push({ t: 'swap', a, b: c, ok: true });
    let chain = 1;
    if (sp(va) === STAR || sp(vc) === STAR) {
      let cells;
      if (sp(va) === STAR && sp(vc) === STAR) cells = Array.from({ length: N * N }, (_, i) => i);
      else {
        const starAt = sp(va) === STAR ? c : a, other = sp(va) === STAR ? vc : va, k = col(other);
        cells = []; for (let i = 0; i < N * N; i++) if (same(b, i, k)) cells.push(i);
        b[starAt] = 7; // звезда растворяется: становится «пустым» цветом 7, который не считается в сборе
        cells.push(starAt);
      }
      res.events.push(clearCells(s, cells, [], chain, res));
      res.events[res.events.length - 1].star = true;
    } else if (sp(va) && sp(vc)) {
      // две особые фишки: усиленный взрыв в точке c
      const x = c % N, y = (c / N) | 0, ka = sp(va), kc = sp(vc), cells = [];
      const lines = (ka === BOMB) + (kc === BOMB);
      const r = lines === 2 ? 2 : lines === 1 ? 1 : 0;
      if (lines === 2) { for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && xx < N && yy >= 0 && yy < N) cells.push(yy * N + xx); } }
      else for (let d = -r; d <= r; d++) {
        for (let k = 0; k < N; k++) { if (y + d >= 0 && y + d < N) cells.push((y + d) * N + k); if (x + d >= 0 && x + d < N) cells.push(k * N + x + d); }
      }
      b[a] = col(b[a]); b[c] = col(b[c]); // сами фишки не взрываются ещё раз
      const ev = clearCells(s, cells, [], chain, res);
      ev.effects.push({ i: c, kind: 'combo', v: va }, { i: a, kind: 'combo', v: vc });
      res.events.push(ev);
    } else {
      const groups = findGroups(b);
      const made = groups.map(g => specialOf(g, [c, a])).filter(Boolean);
      res.made += made.length;
      if (made.length) res.extra = true;
      const cells = []; groups.forEach(g => g.cells.forEach(i => cells.push(i)));
      res.events.push(clearCells(s, cells, made, chain, res));
    }
    // каскады до устойчивого состояния
    for (;;) {
      res.events.push(gravity(s));
      const groups = findGroups(s.b);
      if (!groups.length) break;
      chain++;
      const made = groups.map(g => specialOf(g, [])).filter(Boolean);
      res.made += made.length;
      const cells = []; groups.forEach(g => g.cells.forEach(i => cells.push(i)));
      res.events.push(clearCells(s, cells, made, chain, res));
    }
    res.chain = chain;
    if (!hasMove(s)) { shuffle(s); res.events.push({ t: 'shuffle', b: Array.from(s.b) }); }
    return res;
  }

  // ---------- бот ----------
  // Быстрая оценка без каскадов: сколько клеток соберёт ход прямо сейчас.
  function quickGain(s, a, c, w) {
    const b = s.b, va = b[a], vc = b[c];
    if (sp(va) === STAR || sp(vc) === STAR) return 160;
    if (sp(va) && sp(vc)) return 200;
    b[a] = vc; b[c] = va;
    const groups = findGroups(b);
    b[a] = va; b[c] = vc;
    let v = 0;
    for (const g of groups) {
      v += g.cells.size * 10 + (specialOf(g, [c, a]) ? 60 : 0);
      if (w) { if (w.colors) v += (w.colors[g.color] || 0) * g.cells.size; if (w.weave) for (const i of g.cells) if (s.weave[i]) v += w.weave; }
    }
    return v;
  }
  function bestQuick(s) {
    let best = 0;
    for (const [a, c] of validMoves(s)) best = Math.max(best, quickGain(s, a, c));
    return best;
  }
  function value(r, w) {
    let v = r.gain + (r.extra ? 50 : 0);
    if (w) {
      if (w.colors) for (let k = 0; k < 8; k++) v += (w.colors[k] || 0) * r.byColor[k];
      if (w.weave) v += w.weave * r.woven;
    }
    return v;
  }
  // level: easy | medium | hard. opts: { rnd, weights, duel }.
  // Бот не знает, что упадёт сверху: досыпание моделируется случайными узорами, а не настоящим генератором игры.
  function botChoose(s, level, opts) {
    opts = opts || {};
    const rnd = opts.rnd || Math.random, w = opts.weights;
    const moves = validMoves(s);
    if (!moves.length) return null;
    if (level === 'easy' && rnd() < 0.4) return moves[Math.floor(rnd() * moves.length)];
    const samples = level === 'hard' ? 3 : 1;
    let best = null, bestV = -Infinity;
    for (const m of moves) {
      let tot = 0;
      for (let k = 0; k < samples; k++) {
        const c = clone(s);
        c.rs = (rnd() * 4294967296) >>> 0;
        const r = applyMove(c, m[0], m[1]);
        let v = value(r, w);
        if (level === 'hard') {
          if (opts.duel) v += (r.extra ? 0.5 : -0.6) * bestQuick(c);
          else v += 0.3 * bestQuick(c);
        }
        tot += v;
      }
      let v = tot / samples;
      if (level === 'easy') v *= 0.5 + rnd();
      else if (level === 'medium') v += (rnd() - 0.5) * 30;
      if (v > bestV) { bestV = v; best = m; }
    }
    return best;
  }

  const api = { N, NONE, ROW, COL, BOMB, STAR, col, sp, create, clone, applyMove, validMoves, hasMove, findGroups, botChoose, rng, adjacent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GolEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
