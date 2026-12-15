/* Нарды: правила (длинные и короткие) и бот. Без зависимостей, работает офлайн.
 *
 * Позиция хранится в абсолютных пунктах 0..23 (знак: + белые, − чёрные).
 * Для ходов каждый игрок видит свой «путь» 0..23: 0 — старт (голова), 18..23 — дом, 24 — выброс.
 * Раскладка абсолютных пунктов на доске: нижний ряд справа налево 0..11, верхний слева направо 12..23.
 *   Длинные: оба идут против часовой; голова белых — пункт 23 (верх справа), чёрных — 11 (низ слева).
 *   Короткие: белые идут 23→0 (дом внизу справа), чёрные 0→23 (дом вверху справа); можно бить блоты.
 */
(function (root) {
  'use strict';

  const TABLES = {};
  for (const mode of ['long', 'short']) {
    const t = [[], []];
    for (let p = 0; p < 24; p++) {
      t[0][p] = 23 - p;
      t[1][p] = mode === 'long' ? (35 - p) % 24 : p;
    }
    TABLES[mode] = t;
  }
  const absOf = (mode, pl, p) => TABLES[mode][pl][p];

  function newGame(mode) {
    const s = { mode, pts: new Int8Array(24), bar: [0, 0], off: [0, 0], headUsed: 0, headLimit: 1, first: [true, true] };
    const T = TABLES[mode];
    if (mode === 'long') { s.pts[T[0][0]] = 15; s.pts[T[1][0]] = -15; }
    else for (const [p, n] of [[0, 2], [11, 5], [16, 3], [18, 5]]) { s.pts[T[0][p]] += n; s.pts[T[1][p]] -= n; }
    return s;
  }

  function clone(s) {
    return { mode: s.mode, pts: s.pts.slice(), bar: s.bar.slice(), off: s.off.slice(),
      headUsed: s.headUsed, headLimit: s.headLimit, first: s.first.slice() };
  }

  function own(s, pl, p) { const v = s.pts[TABLES[s.mode][pl][p]]; return pl === 0 ? (v > 0 ? v : 0) : (v < 0 ? -v : 0); }
  function oppCountAbs(s, pl, a) { const v = s.pts[a]; return pl === 0 ? (v < 0 ? -v : 0) : (v > 0 ? v : 0); }

  function canLand(s, pl, t) {
    const n = oppCountAbs(s, pl, TABLES[s.mode][pl][t]);
    return s.mode === 'long' ? n === 0 : n <= 1;
  }

  // Длинные: нельзя строить «забор» из 6 пунктов подряд, если впереди него нет ни одной шашки соперника.
  function illegalBlock(s, pl) {
    const o = 1 - pl, T = TABLES.long[o];
    const mine = j => { const v = s.pts[T[j]]; return pl === 0 ? v > 0 : v < 0; };
    let j = 0;
    while (j < 24) {
      if (!mine(j)) { j++; continue; }
      let k = j;
      while (k < 24 && mine(k)) k++;
      if (k - j >= 6) {
        let ahead = false;
        for (let q = k; q < 24; q++) if (own(s, o, q) > 0) { ahead = true; break; }
        if (!ahead) return true;
      }
      j = k;
    }
    return false;
  }

  function applyMove(s, m, pl) {
    const n = clone(s), T = TABLES[s.mode][pl], sign = pl ? -1 : 1;
    if (m.from < 0) n.bar[pl]--;
    else { n.pts[T[m.from]] -= sign; if (s.mode === 'long' && m.from === 0) n.headUsed++; }
    if (m.to >= 24) n.off[pl]++;
    else {
      const a = T[m.to];
      if (n.pts[a] === -sign) { n.pts[a] = 0; n.bar[1 - pl]++; }
      n.pts[a] += sign;
    }
    return n;
  }

  function singleMoves(s, pl, d) {
    const res = [];
    if (s.mode === 'short' && s.bar[pl] > 0) {
      if (canLand(s, pl, d - 1)) res.push({ from: -1, to: d - 1, d });
      return res;
    }
    let home = s.bar[pl] === 0, lowest = -1;
    for (let p = 0; p < 24; p++) if (own(s, pl, p) > 0) { if (lowest < 0) lowest = p; if (p < 18) home = false; }
    for (let p = 0; p < 24; p++) {
      if (own(s, pl, p) === 0) continue;
      if (s.mode === 'long' && p === 0 && s.headUsed >= s.headLimit) continue;
      const t = p + d;
      if (t < 24) { if (canLand(s, pl, t)) res.push({ from: p, to: t, d }); }
      else if (home && (t === 24 || p === lowest)) res.push({ from: p, to: 24, d });
    }
    if (s.mode === 'long') return res.filter(m => m.to === 24 || !illegalBlock(applyMove(s, m, pl), pl));
    return res;
  }

  function key(s, pl, dice) {
    let k = '';
    for (let i = 0; i < 24; i++) k += String.fromCharCode(s.pts[i] + 80);
    return k + s.bar[0] + ',' + s.bar[1] + ',' + s.off[0] + ',' + s.off[1] + ',' + s.headUsed + ',' + pl + '|' + dice.join('');
  }

  const without = (dice, i) => dice.slice(0, i).concat(dice.slice(i + 1));

  function maxPlay(s, pl, dice, memo) {
    if (!dice.length) return 0;
    const k = key(s, pl, dice);
    const c = memo.get(k);
    if (c !== undefined) return c;
    let best = 0;
    const tried = new Set();
    for (let i = 0; i < dice.length && best < dice.length; i++) {
      const d = dice[i];
      if (tried.has(d)) continue;
      tried.add(d);
      for (const m of singleMoves(s, pl, d)) {
        const r = 1 + maxPlay(applyMove(s, m, pl), pl, without(dice, i), memo);
        if (r > best) { best = r; if (best === dice.length) break; }
      }
    }
    memo.set(k, best);
    return best;
  }

  // Ходы, которые сейчас можно сделать, с учётом правил: сыграть максимум кубиков,
  // а если удаётся сыграть только один из двух разных — обязательно больший.
  function legalNext(s, pl, dice, memo) {
    memo = memo || new Map();
    const M = maxPlay(s, pl, dice, memo);
    if (!M) return [];
    let out = [];
    const tried = new Set();
    for (let i = 0; i < dice.length; i++) {
      const d = dice[i];
      if (tried.has(d)) continue;
      tried.add(d);
      for (const m of singleMoves(s, pl, d))
        if (1 + maxPlay(applyMove(s, m, pl), pl, without(dice, i), memo) === M) out.push(m);
    }
    if (M === 1 && dice.length === 2 && dice[0] !== dice[1]) {
      const hi = Math.max(dice[0], dice[1]);
      if (out.some(m => m.d === hi)) out = out.filter(m => m.d === hi);
    }
    return out;
  }

  function startTurn(s, pl, d1, d2) {
    const n = clone(s);
    n.headUsed = 0;
    n.headLimit = (s.mode === 'long' && s.first[pl] && d1 === d2 && (d1 === 6 || d1 === 4 || d1 === 3)) ? 2 : 1;
    const dice = d1 === d2 ? [d1, d1, d1, d1] : [Math.max(d1, d2), Math.min(d1, d2)];
    return { state: n, dice };
  }

  function endTurn(s, pl) { const n = clone(s); n.first[pl] = false; n.headUsed = 0; return n; }

  function pip(s, pl) {
    let t = s.bar[pl] * 25;
    for (let p = 0; p < 24; p++) t += own(s, pl, p) * (24 - p);
    return t;
  }

  function winner(s) { return s.off[0] === 15 ? 0 : s.off[1] === 15 ? 1 : -1; }

  // Очки за победу: 1 — обычная, 2 — марс (у проигравшего не выброшено ни одной шашки).
  function winPoints(s, w) { return s.off[1 - w] === 0 ? 2 : 1; }

  function allSequences(s, pl, dice) {
    const memo = new Map(), out = new Map(), seen = new Set();
    (function rec(st, dc, moves) {
      const k = key(st, pl, dc);
      if (seen.has(k)) return;
      seen.add(k);
      const nx = legalNext(st, pl, dc, memo);
      if (!nx.length) {
        const fk = key(st, pl, []);
        if (!out.has(fk)) out.set(fk, { moves, state: st });
        return;
      }
      for (const m of nx) rec(applyMove(st, m, pl), without(dc, dc.indexOf(m.d)), moves.concat([m]));
    })(s, dice, []);
    return [...out.values()];
  }

  // ---------- оценка позиции (с точки зрения pl, после его хода) ----------
  const SHOTS = [0, 11, 12, 14, 15, 15, 17, 6, 6, 5, 3, 2, 3, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0, 0, 1];

  function contactShort(s) {
    // белые идут вниз по абсолютным пунктам, чёрные вверх: контакт есть, пока чёрная шашка ниже белой
    let wMax = s.bar[0] ? 24 : -1, bMin = s.bar[1] ? -1 : 24;
    for (let a = 0; a < 24; a++) { if (s.pts[a] > 0 && a > wMax) wMax = a; if (s.pts[a] < 0 && a < bMin) bMin = a; }
    return bMin < wMax;
  }

  function structureShort(s, pl) {
    let sc = 0, run = 0;
    for (let p = 0; p < 24; p++) {
      const n = own(s, pl, p);
      if (n >= 2) {
        sc += p >= 18 ? 3.5 : p <= 5 ? 2.0 : p >= 12 ? 2.2 : 1.5;
        run++;
        if (run >= 2) sc += run * 1.2;
      } else run = 0;
      if (n > 4) sc -= (n - 4) * 0.6;
    }
    return sc;
  }

  function blotRisk(s, pl) {
    const o = 1 - pl;
    let risk = 0;
    for (let p = 0; p < 24; p++) {
      if (own(s, pl, p) !== 1) continue;
      const op = 23 - p;             // этот же пункт на пути соперника
      const dist = new Set();
      if (s.bar[o] > 0) dist.add(op + 1);
      for (let q = 0; q < op; q++) if (own(s, o, q) > 0) dist.add(op - q);
      let hits = 0;
      for (const d of dist) if (d < SHOTS.length) hits += SHOTS[d];
      if (hits) risk += Math.min(36, hits) / 36 * (p + 1 + 10) * 0.55;
    }
    return risk;
  }

  function evalShort(s, pl) {
    const o = 1 - pl;
    const race = pip(s, o) - pip(s, pl);
    if (!contactShort(s)) return race + (s.off[pl] - s.off[o]) * 1.5;
    return race * 0.6 + (s.off[pl] - s.off[o]) * 2 - s.bar[pl] * 6 + s.bar[o] * 6
      + structureShort(s, pl) - structureShort(s, o) * 0.9 - blotRisk(s, pl);
  }

  function blockLong(s, pl) {
    // наши пункты, перед которыми стоят шашки соперника (они мешают ему идти)
    const o = 1 - pl, T = TABLES.long[o];
    let back = 24;
    for (let q = 0; q < 24; q++) if (own(s, o, q) > 0) { back = q; break; }
    let sc = 0, run = 0;
    for (let j = 0; j < 24; j++) {
      const v = s.pts[T[j]];
      const mine = pl === 0 ? v > 0 : v < 0;
      if (mine && j > back) {
        run++;
        const w = j <= 12 ? 1.3 : 1;
        sc += (1 + run * 1.4) * w;
      } else run = 0;
    }
    return sc;
  }

  function spreadLong(s, pl) {
    let sc = -own(s, pl, 0) * 0.3;
    for (let p = 1; p < 24; p++) {
      const n = own(s, pl, p);
      if (!n) continue;
      if (p < 18) sc += 0.9;
      if (n > 3) sc -= (n - 3) * 0.7;
    }
    return sc;
  }

  function evalLong(s, pl) {
    const o = 1 - pl;
    return (pip(s, o) - pip(s, pl)) * 0.8 + (s.off[pl] - s.off[o]) * 1.5
      + blockLong(s, pl) - blockLong(s, o) + spreadLong(s, pl) - spreadLong(s, o) * 0.5;
  }

  const evaluate = (s, pl) => (s.off[pl] === 15 ? 1e6 : s.mode === 'long' ? evalLong(s, pl) : evalShort(s, pl));

  const ROLLS = [];
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= a; b++) ROLLS.push([a, b, a === b ? 1 : 2]);

  // Бот: перебирает все допустимые варианты хода целиком и выбирает лучший.
  // easy — с большим шумом, medium — лучший по оценке, hard — ещё и ответ соперника на каждый бросок.
  function botChoose(s, pl, dice, level, rnd) {
    rnd = rnd || Math.random;
    const seqs = allSequences(s, pl, dice);
    if (!seqs.length) return [];
    const done = q => endTurn(q.state, pl);
    let scored = seqs.map(q => ({ q, v: evaluate(done(q), pl) }));
    if (level === 'easy') {
      if (rnd() < 0.3) return seqs[Math.floor(rnd() * seqs.length)].moves;
      scored.forEach(x => { x.v += (rnd() - 0.5) * 40; });
    } else if (level === 'medium') {
      scored.forEach(x => { x.v += (rnd() - 0.5) * 3; });
    } else if (level === 'hard' && scored.length > 1) {
      scored.sort((a, b) => b.v - a.v);
      const top = scored.slice(0, 4);
      const o = 1 - pl;
      for (const x of top) {
        const base = done(x.q);
        if (base.off[pl] === 15) { x.v = 1e6; continue; }
        let sum = 0, wsum = 0;
        for (const [a, b, w] of ROLLS) {
          const t = startTurn(base, o, a, b);
          const replies = allSequences(t.state, o, t.dice);
          let best = -Infinity;
          for (const r of replies) { const v = evaluate(endTurn(r.state, o), o); if (v > best) best = v; }
          if (best === -Infinity) best = evaluate(t.state, o);
          sum += -best * w; wsum += w;
        }
        x.v = sum / wsum;
      }
      scored = top;
    }
    let bestX = scored[0];
    for (const x of scored) if (x.v > bestX.v) bestX = x;
    return bestX.q.moves;
  }

  const api = { TABLES, absOf, newGame, clone, own, applyMove, singleMoves, legalNext, startTurn, endTurn,
    pip, winner, winPoints, allSequences, evaluate, botChoose };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NardyEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
