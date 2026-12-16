/* Гёль — интерфейс: доска-ковёр, анимация событий движка, уровни «Ковры», дуэль с ботом. */
'use strict';
const E = window.GolEngine, LEVELS = window.GolLevels.LEVELS;
const $ = s => document.querySelector(s);
const TEST = /[?&]test\b/.test(location.search);
const SPEED = TEST && /[?&]fast\b/.test(location.search) ? 0.04 : 1;
const N = E.N;
const BONUS = 120;          // очков за каждый оставшийся ход
const DUEL_TURNS = 10;
const sleep = ms => new Promise(r => setTimeout(r, ms * SPEED));

const COLORS = [
  { b: '#C2412D', l: '#F7A48E', d: '#6A1A10', name: 'красных' },
  { b: '#E3B93E', l: '#FFF1B0', d: '#77560C', name: 'золотых' },
  { b: '#2F8F8A', l: '#8ED8CB', d: '#123F3C', name: 'бирюзовых' },
  { b: '#3B5BA9', l: '#A9BDF0', d: '#172859', name: 'синих' },
  { b: '#4E8F3A', l: '#B0DE94', d: '#214516', name: 'зелёных' },
  { b: '#8E3A7A', l: '#E4A4D4', d: '#46133D', name: 'сливовых' },
];
const BOT_NAMES = { easy: 'Лёгкий', medium: 'Средний', hard: 'Сильный' };

/* ================= хранилище ================= */
function load(key, def) { try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? def : v; } catch (e) { return def; } }
function store(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* недоступно */ } }
const settings = Object.assign({ mode: 'levels', level: 'medium', sound: true }, load('gol.settings', {}));
const saveSettings = () => store('gol.settings', settings);
const progress = Object.assign({ stars: {}, best: {} }, load('gol.progress', {}));
const duelStats = load('gol.duel', {});

/* ================= звук ================= */
let AC = null;
function ac() {
  if (!settings.sound) return null;
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(f1, f2, dur, vol, type, delay) {
  const a = ac(); if (!a) return;
  const t = a.currentTime + (delay || 0), o = a.createOscillator(), g = a.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(f1, t);
  if (f2 !== f1) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
const buzz = ms => { if (navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* нет */ } };
const PENTA = [523, 587, 659, 784, 880, 1046, 1175, 1318];
const snd = {
  swap: () => tone(500, 640, 0.07, 0.07, 'triangle'),
  bad: () => { tone(180, 140, 0.16, 0.12, 'square'); buzz(25); },
  pop: chain => { const f = PENTA[Math.min(PENTA.length - 1, chain - 1)]; tone(f, f * 1.5, 0.12, 0.12, 'triangle'); tone(f * 2, f * 2, 0.08, 0.04, 'sine', 0.03); },
  special: () => [784, 1046, 1318].forEach((f, i) => tone(f, f, 0.18, 0.08, 'sine', i * 0.05)),
  blast: () => { tone(220, 60, 0.3, 0.2, 'sawtooth'); buzz(30); },
  land: () => tone(150, 110, 0.05, 0.05, 'sine'),
  tick: () => tone(1046, 1046, 0.05, 0.05, 'triangle'),
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, f, 0.4, 0.13, 'triangle', i * 0.11)),
  lose: () => [440, 370, 311, 262].forEach((f, i) => tone(f, f * 0.98, 0.3, 0.12, 'triangle', i * 0.16)),
};

/* ================= рисунки гёлей ================= */
function poly(x, pts) { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); }
const ngon = (n, r, rot) => Array.from({ length: n }, (_, k) => { const a = rot + k * 2 * Math.PI / n; return [Math.cos(a) * r, Math.sin(a) * r]; });
function rrect(x, a, b, w, h, r) {
  x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r);
  x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
}
const CREAM = '#F7F0DE';
function golShape(x, k, s, c) {
  x.save(); x.translate(s / 2, s / 2);
  if (k === 0) { // восьмиугольный гёль
    x.fillStyle = CREAM; poly(x, ngon(8, s * 0.36, Math.PI / 8)); x.fill();
    x.fillStyle = c.b; poly(x, ngon(8, s * 0.27, Math.PI / 8)); x.fill();
    x.fillStyle = c.d; poly(x, ngon(4, s * 0.2, 0)); x.fill();
    x.fillStyle = CREAM; poly(x, ngon(4, s * 0.08, 0)); x.fill();
  } else if (k === 1) { // восьмиконечная звезда
    x.fillStyle = c.d; poly(x, ngon(4, s * 0.36, 0)); x.fill(); poly(x, ngon(4, s * 0.36, Math.PI / 4)); x.fill();
    x.fillStyle = CREAM; poly(x, ngon(4, s * 0.17, Math.PI / 4)); x.fill();
    x.fillStyle = c.b; poly(x, ngon(4, s * 0.08, Math.PI / 4)); x.fill();
  } else if (k === 2) { // ромб с бараньими рогами
    x.fillStyle = CREAM; poly(x, ngon(4, s * 0.28, 0)); x.fill();
    x.fillStyle = c.d; poly(x, ngon(4, s * 0.15, 0)); x.fill();
    x.strokeStyle = CREAM; x.lineWidth = s * 0.065; x.lineCap = 'round';
    for (let q = 0; q < 4; q++) {
      x.save(); x.rotate(q * Math.PI / 2);
      x.beginPath(); x.moveTo(0, -s * 0.28); x.lineTo(0, -s * 0.38); x.lineTo(s * 0.09, -s * 0.38); x.lineTo(s * 0.09, -s * 0.31); x.stroke();
      x.restore();
    }
  } else if (k === 3) { // четырёхлистник
    x.fillStyle = CREAM;
    for (let q = 0; q < 4; q++) { const a = q * Math.PI / 2; x.beginPath(); x.arc(Math.cos(a) * s * 0.16, Math.sin(a) * s * 0.16, s * 0.14, 0, 7); x.fill(); }
    x.fillStyle = c.d; x.beginPath(); x.arc(0, 0, s * 0.12, 0, 7); x.fill();
    x.fillStyle = CREAM; x.beginPath(); x.arc(0, 0, s * 0.045, 0, 7); x.fill();
  } else if (k === 4) { // древо
    x.fillStyle = CREAM;
    for (let q = 0; q < 3; q++) { const y = -s * 0.32 + q * s * 0.15, w = s * (0.13 + q * 0.07); poly(x, [[0, y], [w, y + s * 0.17], [-w, y + s * 0.17]]); x.fill(); }
    x.fillRect(-s * 0.04, s * 0.15, s * 0.08, s * 0.17);
    x.fillStyle = c.d; poly(x, ngon(4, s * 0.05, 0)); x.translate(0, -s * 0.05); x.fill();
  } else { // цветок
    x.fillStyle = CREAM;
    for (let q = 0; q < 6; q++) { x.save(); x.rotate(q * Math.PI / 3); x.beginPath(); x.ellipse(0, -s * 0.2, s * 0.085, s * 0.15, 0, 0, 7); x.fill(); x.restore(); }
    x.fillStyle = c.d; x.beginPath(); x.arc(0, 0, s * 0.11, 0, 7); x.fill();
  }
  x.restore();
}
let dpr = 1;
const spriteCache = {};
function sprite(v, s) {
  const key = v + ':' + s + ':' + dpr;
  if (spriteCache[key]) return spriteCache[key];
  const px = Math.max(2, Math.round(s * dpr));
  const cnv = document.createElement('canvas'); cnv.width = cnv.height = px;
  const x = cnv.getContext('2d');
  const k = E.sp(v), color = E.col(v);
  const inset = px * 0.05, r = px * 0.2;
  if (k === E.STAR) {
    const g = x.createRadialGradient(px / 2, px / 2, px * 0.05, px / 2, px / 2, px * 0.6);
    g.addColorStop(0, '#3A3352'); g.addColorStop(1, '#14111F');
    x.fillStyle = g; rrect(x, inset, inset, px - 2 * inset, px - 2 * inset, r); x.fill();
    x.save(); x.translate(px / 2, px / 2);
    for (let q = 0; q < 6; q++) {
      x.fillStyle = COLORS[q].b; x.save(); x.rotate(q * Math.PI / 3);
      poly(x, [[0, -px * 0.4], [px * 0.11, -px * 0.1], [-px * 0.11, -px * 0.1]]); x.fill(); x.restore();
    }
    x.fillStyle = CREAM; poly(x, ngon(8, px * 0.13, Math.PI / 8)); x.fill();
    x.restore();
    x.strokeStyle = '#FFE08A'; x.lineWidth = px * 0.05; rrect(x, inset, inset, px - 2 * inset, px - 2 * inset, r); x.stroke();
  } else {
    const c = COLORS[color];
    const g = x.createLinearGradient(0, 0, px * 0.4, px);
    g.addColorStop(0, c.l); g.addColorStop(0.22, c.b); g.addColorStop(1, c.d);
    x.fillStyle = g; rrect(x, inset, inset, px - 2 * inset, px - 2 * inset, r); x.fill();
    x.strokeStyle = 'rgba(255,245,220,.28)'; x.lineWidth = Math.max(1, px * 0.025);
    rrect(x, inset + px * 0.06, inset + px * 0.06, px - 2 * inset - px * 0.12, px - 2 * inset - px * 0.12, r * 0.7); x.stroke();
    if (k === E.ROW || k === E.COL) { // нить: золотые полосы со стрелками
      x.save();
      if (k === E.COL) { x.translate(px / 2, px / 2); x.rotate(Math.PI / 2); x.translate(-px / 2, -px / 2); }
      x.fillStyle = '#FFE08A';
      for (const yy of [0.17, 0.79]) x.fillRect(inset, px * yy, px - 2 * inset, px * 0.05);
      x.fillStyle = CREAM;
      poly(x, [[px * 0.08, px * 0.5], [px * 0.2, px * 0.4], [px * 0.2, px * 0.6]]); x.fill();
      poly(x, [[px * 0.92, px * 0.5], [px * 0.8, px * 0.4], [px * 0.8, px * 0.6]]); x.fill();
      x.restore();
    }
    golShape(x, color, px, c);
    if (k === E.BOMB) { // узел: золотая рамка с узелками
      x.strokeStyle = '#FFE08A'; x.lineWidth = px * 0.07;
      rrect(x, inset + px * 0.03, inset + px * 0.03, px - 2 * inset - px * 0.06, px - 2 * inset - px * 0.06, r); x.stroke();
      x.fillStyle = '#FFE08A';
      for (const [a, b] of [[0.14, 0.14], [0.86, 0.14], [0.14, 0.86], [0.86, 0.86]]) { x.beginPath(); x.arc(px * a, px * b, px * 0.06, 0, 7); x.fill(); }
    }
  }
  spriteCache[key] = cnv;
  return cnv;
}

/* ================= состояние ================= */
const S = {
  mode: 'levels', level: null, s: null, T: [], busy: false, token: 0, paused: false,
  movesLeft: 0, sel: null, hint: null, idle: 0, drag: null,
  duel: null, startScore: 0, over: false,
};
const tweens = [], parts = [], floats = [], flashes = [];

/* ================= анимация ================= */
const EASE = { out: k => 1 - (1 - k) ** 3, in: k => k * k, back: k => { const c = 1.7; return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2; }, lin: k => k };
function tween(o, to, ms, ease) {
  return new Promise(res => {
    const from = {}; for (const k in to) from[k] = o[k];
    tweens.push({ o, from, to, t0: performance.now(), ms: Math.max(1, ms * SPEED), ease: EASE[ease || 'out'], res });
  });
}
function stepTweens(now) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i], k = Math.min(1, (now - tw.t0) / tw.ms), e = tw.ease(k);
    for (const p in tw.to) tw.o[p] = tw.from[p] + (tw.to[p] - tw.from[p]) * e;
    if (k >= 1) { tweens.splice(i, 1); tw.res(); }
  }
}
const tile = (v, i, extra) => Object.assign({ v, x: i % N, y: (i / N) | 0, sc: 1, a: 1 }, extra || {});

async function playEvents(events, tok) {
  for (const e of events) {
    if (tok !== S.token) return;
    if (e.t === 'swap') {
      const A = S.T[e.a], B = S.T[e.b];
      snd.swap();
      await Promise.all([tween(A, { x: B.x, y: B.y }, 150), tween(B, { x: A.x, y: A.y }, 150)]);
      if (e.ok) { S.T[e.a] = B; S.T[e.b] = A; }
      else {
        snd.bad();
        await Promise.all([tween(A, { x: e.a % N, y: (e.a / N) | 0 }, 150), tween(B, { x: e.b % N, y: (e.b / N) | 0 }, 150)]);
      }
    } else if (e.t === 'clear') {
      if (e.effects.length || e.star) { (e.star || e.effects.some(f => f.kind === E.STAR) ? snd.special : snd.blast)(); }
      snd.pop(e.chain);
      for (const f of e.effects) flashes.push({ kind: f.kind, i: f.i, t: 0, v: f.v });
      let cx = 0, cy = 0;
      const outs = [];
      for (const i of e.cells) {
        const t = S.T[i]; if (!t) continue;
        cx += t.x; cy += t.y;
        burst(t);
        outs.push(tween(t, { sc: 0, a: 0 }, 190, 'in'));
      }
      cx /= e.cells.length; cy /= e.cells.length;
      floats.push({ x: cx + 0.5, y: cy + 0.5, text: '+' + e.gain, t: 0, big: e.chain > 1 || e.gain >= 150 });
      if (e.chain >= 3) toast(e.chain >= 5 ? `Цепочка ×${e.chain}! Великолепно` : `Цепочка ×${e.chain}`, 900);
      await Promise.all(outs);
      for (const i of e.cells) S.T[i] = null;
      const ins = [];
      for (const m of e.made) { const t = tile(m.v, m.i, { sc: 0 }); S.T[m.i] = t; ins.push(tween(t, { sc: 1 }, 220, 'back')); }
      if (e.made.length) snd.special();
      onScore(e);
      await Promise.all(ins);
    } else if (e.t === 'fall') {
      const T2 = S.T.slice();
      for (const [f] of e.moves) T2[f] = null;
      for (const [f, t] of e.moves) T2[t] = S.T[f];
      for (const [t, v, k] of e.spawns) T2[t] = tile(v, t, { y: ((t / N) | 0) - k });
      S.T = T2;
      const falls = [];
      S.T.forEach((t, i) => {
        if (!t) return;
        const ty = (i / N) | 0, d = ty - t.y;
        if (d > 0.001) falls.push(tween(t, { y: ty }, 80 + 70 * Math.sqrt(d), 'in'));
      });
      if (falls.length) { await Promise.all(falls); snd.land(); }
    } else if (e.t === 'shuffle') {
      toast('Ходов нет — перемешиваем узоры', 1200);
      await Promise.all(S.T.map(t => t && tween(t, { a: 0, sc: 0.6 }, 220)));
      S.T = e.b.map((v, i) => tile(v, i, { a: 0, sc: 0.6 }));
      await Promise.all(S.T.map(t => tween(t, { a: 1, sc: 1 }, 260, 'back')));
    }
  }
}
function burst(t) {
  const c = E.sp(t.v) === E.STAR ? '#FFE08A' : COLORS[E.col(t.v)].l;
  for (let k = 0; k < 5; k++) {
    const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 3;
    parts.push({ x: t.x + 0.5, y: t.y + 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2, life: 0.5 + Math.random() * 0.3, t: 0, c });
  }
}

/* ================= отрисовка ================= */
const cv = $('#cv'), ctx = cv.getContext('2d');
const L = {};
let bg = null;
function layout() {
  const r = $('#board-wrap').getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
  const size = Math.min(r.width - 16, r.height - 8);
  const cell = Math.max(10, Math.floor(size / (N + 0.8)));
  Object.assign(L, { w: r.width, h: r.height, cell, f: Math.max(6, Math.round(cell * 0.36)) });
  L.bx = Math.round((r.width - N * cell) / 2); L.by = Math.round((r.height - N * cell) / 2);
  buildBg();
}
function band(c, x, y, w, h, s) {
  c.fillStyle = '#7E1D1F'; c.fillRect(x, y, w, h);
  const horiz = w > h, n = Math.max(1, Math.round((horiz ? w : h) / s)), step = (horiz ? w : h) / n;
  for (let i = 0; i < n; i++) {
    const cx = horiz ? x + step * (i + 0.5) : x + w / 2, cy = horiz ? y + h / 2 : y + step * (i + 0.5);
    const r = Math.min(step, horiz ? h : w) * 0.42;
    c.fillStyle = i % 2 ? '#2F8F8A' : '#F5EEDF';
    c.beginPath(); c.moveTo(cx, cy - r); c.lineTo(cx + r, cy); c.lineTo(cx, cy + r); c.lineTo(cx - r, cy); c.closePath(); c.fill();
  }
}
function buildBg() {
  bg = document.createElement('canvas'); bg.width = cv.width; bg.height = cv.height;
  const c = bg.getContext('2d'); c.scale(dpr, dpr);
  const { cell, bx, by, f } = L, sz = N * cell;
  band(c, bx - f, by - f, sz + 2 * f, f, f); band(c, bx - f, by + sz, sz + 2 * f, f, f);
  band(c, bx - f, by, f, sz, f); band(c, bx + sz, by, f, sz, f);
}
function drawCells() {
  const { cell, bx, by } = L, w = S.s ? S.s.weave : null;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, px = bx + x * cell, py = by + y * cell;
    if (w && w[i]) {
      // несотканная клетка: светлая основа с нитями (узор на ней рисуется меньше, чтобы основа была видна)
      ctx.fillStyle = '#C9B384'; ctx.fillRect(px, py, cell, cell);
      ctx.strokeStyle = 'rgba(90,70,40,.55)'; ctx.lineWidth = 1;
      for (let k = 1; k < 5; k++) { ctx.beginPath(); ctx.moveTo(px + k * cell / 5 + 0.5, py); ctx.lineTo(px + k * cell / 5 + 0.5, py + cell); ctx.stroke(); }
    } else {
      ctx.fillStyle = (x + y) % 2 ? '#2A0B0E' : '#33100F'; ctx.fillRect(px, py, cell, cell);
      ctx.fillStyle = 'rgba(227,185,62,.07)';
      const cx = px + cell / 2, cy = py + cell / 2, r = cell * 0.18;
      ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath(); ctx.fill();
    }
  }
}
let lastT = 0;
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000)); lastT = now;
  stepTweens(now);
  if (S.s && !S.busy && !S.over && !S.paused && humanTurn()) {
    S.idle += dt;
    if (S.idle > 7 && !S.hint) showHint(false);
  }
  draw(dt, now);
  requestAnimationFrame(frame);
}
function draw(dt, now) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  if (!S.s || !bg) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.drawImage(bg, 0, 0, L.w, L.h);
  drawCells();
  const { cell, bx, by } = L;
  ctx.save(); ctx.beginPath(); ctx.rect(bx, by, N * cell, N * cell); ctx.clip();
  // подсказка и выбор
  const pulse = 0.5 + 0.5 * Math.sin(now / 180);
  if (S.hint) for (const i of S.hint) { ctx.fillStyle = `rgba(255,224,138,${0.18 + 0.25 * pulse})`; ctx.fillRect(bx + (i % N) * cell, by + ((i / N) | 0) * cell, cell, cell); }
  for (const t of S.T) {
    if (!t || t.a <= 0.01) continue;
    const ix = Math.round(t.x), iy = Math.round(t.y);
    const unwoven = S.s.weave && iy >= 0 && iy < N && S.s.weave[iy * N + ix];
    const s = cell * t.sc * (unwoven ? 0.8 : 1), px = bx + t.x * cell + (cell - s) / 2, py = by + t.y * cell + (cell - s) / 2;
    ctx.globalAlpha = Math.max(0, Math.min(1, t.a));
    ctx.drawImage(sprite(t.v, cell), px, py, s, s);
  }
  ctx.globalAlpha = 1;
  if (S.sel != null) {
    const x = bx + (S.sel % N) * cell, y = by + ((S.sel / N) | 0) * cell;
    ctx.strokeStyle = '#FFF4D0'; ctx.lineWidth = 3; rrect(ctx, x + 2, y + 2, cell - 4, cell - 4, cell * 0.2); ctx.stroke();
  }
  // лучи особых фишек
  for (let k = flashes.length - 1; k >= 0; k--) {
    const f = flashes[k]; f.t += dt / SPEED;
    const a = Math.max(0, 1 - f.t / 0.35); if (a <= 0) { flashes.splice(k, 1); continue; }
    const x = f.i % N, y = (f.i / N) | 0;
    ctx.fillStyle = `rgba(255,240,190,${0.7 * a})`;
    if (f.kind === E.ROW || f.kind === 'combo') ctx.fillRect(bx, by + y * cell + cell * 0.3, N * cell, cell * 0.4);
    if (f.kind === E.COL || f.kind === 'combo') ctx.fillRect(bx + x * cell + cell * 0.3, by, cell * 0.4, N * cell);
    if (f.kind === E.BOMB) { ctx.beginPath(); ctx.arc(bx + (x + 0.5) * cell, by + (y + 0.5) * cell, cell * (0.6 + f.t * 4), 0, 7); ctx.fill(); }
    if (f.kind === E.STAR) { ctx.fillStyle = `rgba(255,240,190,${0.25 * a})`; ctx.fillRect(bx, by, N * cell, N * cell); }
  }
  ctx.restore();
  // искры
  for (let k = parts.length - 1; k >= 0; k--) {
    const p = parts[k]; p.t += dt;
    if (p.t > p.life) { parts.splice(k, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 9 * dt;
    ctx.globalAlpha = 1 - p.t / p.life; ctx.fillStyle = p.c;
    const px = bx + p.x * cell, py = by + p.y * cell, r = cell * 0.07;
    ctx.beginPath(); ctx.moveTo(px, py - r); ctx.lineTo(px + r, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r, py); ctx.closePath(); ctx.fill();
  }
  // всплывающие очки
  for (let k = floats.length - 1; k >= 0; k--) {
    const f = floats[k]; f.t += dt;
    if (f.t > 0.9) { floats.splice(k, 1); continue; }
    ctx.globalAlpha = 1 - f.t / 0.9;
    ctx.font = `900 ${Math.round(cell * (f.big ? 0.62 : 0.46))}px system-ui,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(20,8,6,.8)';
    const px = bx + f.x * cell, py = by + (f.y - f.t * 0.8) * cell;
    ctx.strokeText(f.text, px, py); ctx.fillStyle = f.big ? '#FFE08A' : CREAM; ctx.fillText(f.text, px, py);
  }
  ctx.globalAlpha = 1;
}

/* ================= HUD ================= */
function iconCanvas(drawFn) {
  const c = document.createElement('canvas'); c.width = c.height = 52;
  drawFn(c.getContext('2d'), 52); return c;
}
function goalProgress(g) {
  const s = S.s;
  if (g.t === 'score') return [s.score, g.n];
  if (g.t === 'collect') return [s.collected[g.c], g.n];
  return [s.woven, S.level.weaveCells.length];
}
const goalsDone = () => S.level.goals.every(g => { const [a, b] = goalProgress(g); return a >= b; });
function buildGoals() {
  const box = $('#goals'); box.innerHTML = '';
  S.level.goals.forEach((g, k) => {
    const el = document.createElement('div'); el.className = 'goal'; el.id = 'goal' + k;
    const ic = iconCanvas((x, s) => {
      if (g.t === 'collect') { const saved = dpr; dpr = 1; x.drawImage(sprite(g.c, s), 0, 0); dpr = saved; }
      else if (g.t === 'weave') {
        x.fillStyle = '#5B4E38'; rrect(x, 3, 3, s - 6, s - 6, 8); x.fill();
        x.strokeStyle = 'rgba(245,230,190,.6)'; x.lineWidth = 2;
        for (let q = 1; q < 5; q++) { x.beginPath(); x.moveTo(3 + q * (s - 6) / 5, 5); x.lineTo(3 + q * (s - 6) / 5, s - 5); x.stroke(); }
      } else {
        x.fillStyle = '#E3B93E'; x.translate(s / 2, s / 2); poly(x, ngon(8, s * 0.44, Math.PI / 8)); x.fill();
        x.fillStyle = '#77560C'; poly(x, ngon(4, s * 0.22, 0)); x.fill();
      }
    });
    el.appendChild(ic);
    const t = document.createElement('div'); t.className = 'gt';
    t.innerHTML = `<b></b><span>${g.t === 'score' ? 'очки' : g.t === 'collect' ? COLORS[g.c].name : 'соткать'}</span>`;
    el.appendChild(t); box.appendChild(el);
  });
}
function updateHud() {
  if (S.mode === 'levels') {
    $('#h-moves-n').textContent = S.movesLeft;
    $('#h-moves-l').textContent = plural(S.movesLeft, 'ход', 'хода', 'ходов');
    S.level.goals.forEach((g, k) => {
      const [a, b] = goalProgress(g), el = $('#goal' + k);
      el.querySelector('b').textContent = g.t === 'score' ? `${fmt(Math.min(a, b))}/${fmt(b)}` : `${Math.min(a, b)}/${b}`;
      el.classList.toggle('ok', a >= b);
    });
    $('#scoreline').textContent = `Ковёр ${S.level.id} · очки ${fmt(S.s.score)}`;
  } else {
    const D = S.duel;
    for (const p of [0, 1]) {
      $('#ps' + p).textContent = fmt(D.score[p]);
      $('#pt' + p).textContent = D.left[p];
      $('#pl' + p).classList.toggle('active', !S.over && D.turn === p);
    }
    $('#scoreline').textContent = `Дуэль с ботом «${BOT_NAMES[D.lvl].toLowerCase()}»`;
  }
}
function onScore() { updateHud(); }
const fmt = n => Math.round(n).toLocaleString('ru-RU');
function plural(n, a, b, c) { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? b : c; }
function status(t) { $('#status').textContent = t || ''; }

/* ================= партии ================= */
function newBoard(opts) {
  S.token++;
  S.s = E.create(Object.assign({ seed: (Math.random() * 2 ** 31) >>> 0 || 3 }, opts));
  S.T = Array.from(S.s.b, (v, i) => tile(v, i, { y: ((i / N) | 0) - N - 1 }));
  S.busy = true; S.over = false; S.sel = null; S.hint = null; S.idle = 0; S.paused = false;
  tweens.length = 0; parts.length = 0; floats.length = 0; flashes.length = 0;
  show('game'); layout();
  const tok = S.token;
  // узоры ссыпаются сверху при старте
  Promise.all(S.T.map((t, i) => tween(t, { y: (i / N) | 0 }, 380 + (N - ((i / N) | 0)) * 25 + (i % N) * 12, 'out'))).then(() => {
    if (tok !== S.token) return;
    S.busy = false;
    if (S.mode === 'duel') nextTurn();
  });
}
function startLevel(id) {
  S.mode = 'levels'; S.level = LEVELS[id - 1]; S.duel = null;
  S.movesLeft = S.level.moves;
  $('#goals').hidden = false; $('#h-moves').hidden = false; $('#duelbar').hidden = true; $('#b-hint').hidden = false;
  buildGoals();
  newBoard({ colors: S.level.colors, weave: S.level.weaveCells });
  updateHud();
  const g = S.level.goals.map(goalText).join(' и ');
  status(`Цель: ${g} за ${S.level.moves} ${plural(S.level.moves, 'ход', 'хода', 'ходов')}`);
}
function goalText(g) {
  if (g.t === 'score') return `набрать ${fmt(g.n)} очков`;
  if (g.t === 'collect') return `собрать ${g.n} ${COLORS[g.c].name}`;
  return 'соткать светлые клетки';
}
function startDuel() {
  S.mode = 'duel'; S.level = null;
  S.duel = { lvl: settings.level, score: [0, 0], left: [DUEL_TURNS, DUEL_TURNS], turn: 0, rnd: Math.random };
  $('#goals').hidden = true; $('#h-moves').hidden = true; $('#duelbar').hidden = false;
  $('#pn1').innerHTML = `Бот · <i id="pt1">${DUEL_TURNS}</i> ход.`;
  newBoard({ colors: 6 });
  updateHud();
  status('Вы ходите первым');
}
const humanTurn = () => S.mode === 'levels' || (S.duel && S.duel.turn === 0);

async function doMove(a, b) {
  if (S.busy || S.over || S.paused) return;
  const tok = S.token;
  S.busy = true; S.sel = null; S.hint = null; S.idle = 0;
  const res = E.applyMove(S.s, a, b);
  await playEvents(res.events, tok);
  if (tok !== S.token) return;
  S.busy = false;
  if (!res.ok) return;
  if (S.mode === 'levels') {
    S.movesLeft--;
    updateHud();
    if (goalsDone()) return levelWon(tok);
    if (S.movesLeft <= 0) return levelLost();
    if (res.extra) status('Особый узор! Соберите его, чтобы он сработал');
    else status('');
  } else {
    const D = S.duel, who = D.turn;
    D.score[who] += res.gain;
    if (res.extra && D.left[who] > 0) { toast(who === 0 ? 'Особый узор — ещё ход!' : 'Бот собрал особый узор — ходит ещё раз', 1100); }
    else { D.left[who]--; D.turn = D.left[1 - who] > 0 ? 1 - who : who; }
    updateHud();
    nextTurn();
  }
}
async function nextTurn() {
  const D = S.duel;
  if (D.left[0] <= 0 && D.left[1] <= 0) return duelOver();
  updateHud();
  if (D.turn === 0) { status('Ваш ход'); return; }
  status('Бот думает…');
  const tok = S.token;
  S.busy = true;
  await sleep(650);
  while (S.paused && tok === S.token) await sleep(100);
  if (tok !== S.token) return;
  const m = E.botChoose(S.s, D.lvl, { rnd: D.rnd, duel: true });
  S.hint = m; // показать, что выбрал бот
  await sleep(380);
  if (tok !== S.token) return;
  S.hint = null; S.busy = false;
  await doMove(m[0], m[1]);
}

async function levelWon(tok) {
  S.over = true; S.busy = true;
  status('Ковёр соткан! Оставшиеся ходы — в бонус');
  let bonus = 0;
  while (S.movesLeft > 0) {
    await sleep(110);
    if (tok !== S.token) return;
    S.movesLeft--; S.s.score += BONUS; bonus += BONUS;
    snd.tick(); updateHud();
  }
  const lv = S.level, sc = S.s.score;
  const stars = 1 + (sc >= lv.stars[0]) + (sc >= lv.stars[1]);
  const prevStars = progress.stars[lv.id] || 0;
  progress.stars[lv.id] = Math.max(prevStars, stars);
  progress.best[lv.id] = Math.max(progress.best[lv.id] || 0, sc);
  store('gol.progress', progress);
  snd.win();
  await sleep(500);
  if (tok !== S.token) return;
  result({ icon: '🏆', title: 'Ковёр готов!', stars,
    text: `${fmt(sc)} очков` + (bonus ? ` (бонус за ходы ${fmt(bonus)})` : '') + (stars < 3 ? ` · для ${stars + 1}★ нужно ${fmt(lv.stars[stars - 1])}` : ''),
    next: lv.id < LEVELS.length });
}
async function levelLost() {
  S.over = true;
  const left = S.level.goals.map(g => { const [a, b] = goalProgress(g); return a < b ? goalLeftText(g, b - a) : null; }).filter(Boolean).join(', ');
  snd.lose();
  await sleep(500);
  result({ icon: '🧶', title: 'Не хватило ходов', text: `Осталось: ${left}. Попробуйте ещё раз — узоры будут другими.`, next: false });
}
function goalLeftText(g, n) {
  if (g.t === 'score') return `${fmt(n)} очков`;
  if (g.t === 'collect') return `${n} ${COLORS[g.c].name}`;
  return `${n} ${plural(n, 'клетка', 'клетки', 'клеток')} соткать`;
}
async function duelOver() {
  S.over = true; S.busy = true;
  const D = S.duel, [me, bot] = D.score;
  const rec = duelStats[D.lvl] || (duelStats[D.lvl] = { w: 0, l: 0, d: 0 });
  let icon, title;
  if (me > bot) { rec.w++; icon = '🏆'; title = 'Победа!'; snd.win(); }
  else if (me < bot) { rec.l++; icon = '🧶'; title = 'Бот победил'; snd.lose(); }
  else { rec.d++; icon = '🤝'; title = 'Ничья'; snd.win(); }
  store('gol.duel', duelStats);
  updateHud(); status('');
  await sleep(600);
  result({ icon, title, text: `Вы ${fmt(me)} : ${fmt(bot)} бот. Счёт с ботом «${BOT_NAMES[D.lvl].toLowerCase()}» — ${rec.w}:${rec.l}` + (rec.d ? ` (ничьих ${rec.d})` : ''), next: false });
}
function result(o) {
  $('#mr-icon').textContent = o.icon; $('#mr-t').textContent = o.title; $('#mr-p').textContent = o.text;
  const st = $('#mr-stars');
  st.hidden = !o.stars;
  if (o.stars) st.innerHTML = '<b>' + '★'.repeat(o.stars) + '</b>' + '★'.repeat(3 - o.stars);
  $('#mr-next').hidden = !o.next;
  $('#mr-again').classList.toggle('primary', !o.next);
  openModal('m-result');
}

/* ================= подсказка ================= */
function hintWeights() {
  if (S.mode !== 'levels') return undefined;
  const w = { colors: {}, weave: 0 };
  S.level.goals.forEach(g => {
    const [a, b] = goalProgress(g), rest = b - a;
    if (rest > 0) { if (g.t === 'collect') w.colors[g.c] = 25 + 200 / rest; if (g.t === 'weave') w.weave = 40 + 400 / rest; }
  });
  return w;
}
function showHint(byButton) {
  if (S.busy || S.over || !humanTurn()) return;
  const m = E.botChoose(S.s, byButton ? 'hard' : 'medium', { weights: hintWeights(), duel: S.mode === 'duel' });
  if (m) S.hint = m;
}

/* ================= ввод ================= */
function cellAt(e) {
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left - L.bx, y = e.clientY - r.top - L.by;
  if (x < 0 || y < 0 || x >= N * L.cell || y >= N * L.cell) return -1;
  return ((y / L.cell) | 0) * N + ((x / L.cell) | 0);
}
function canInput() { return S.s && !S.busy && !S.over && !S.paused && humanTurn(); }
cv.addEventListener('pointerdown', e => {
  ac();
  if (!canInput()) return;
  const i = cellAt(e); if (i < 0) return;
  S.drag = { i, x: e.clientX, y: e.clientY, id: e.pointerId };
  try { cv.setPointerCapture(e.pointerId); } catch (er) { /* ок */ }
});
cv.addEventListener('pointermove', e => {
  const d = S.drag; if (!d || e.pointerId !== d.id) return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < L.cell * 0.35) return;
  S.drag = null;
  const x = d.i % N, y = (d.i / N) | 0;
  let j;
  if (Math.abs(dx) > Math.abs(dy)) j = dx > 0 ? (x < N - 1 ? d.i + 1 : -1) : (x > 0 ? d.i - 1 : -1);
  else j = dy > 0 ? (y < N - 1 ? d.i + N : -1) : (y > 0 ? d.i - N : -1);
  if (j >= 0 && canInput()) doMove(d.i, j);
});
cv.addEventListener('pointerup', e => {
  const d = S.drag; if (!d || e.pointerId !== d.id) return;
  S.drag = null;
  if (!canInput()) return;
  const i = d.i;
  if (S.sel != null && E.adjacent(S.sel, i)) { const a = S.sel; S.sel = null; doMove(a, i); }
  else S.sel = S.sel === i ? null : i;
});
cv.addEventListener('pointercancel', () => { S.drag = null; });

/* ================= экраны ================= */
function show(id) {
  for (const s of document.querySelectorAll('.scr')) s.classList.toggle('on', s.id === (id === 'game' ? 'game' : 'scr-' + id));
  if (id === 'title') refreshTitle();
  if (id === 'levels') buildLevels();
}
function openModal(id) { $('#' + id).classList.add('on'); const b = $('#' + id + ' .btn.primary:not([hidden])'); if (b) b.focus({ preventScroll: true }); }
function closeModals() { for (const m of document.querySelectorAll('.modal')) m.classList.remove('on'); }
function toast(text, ms) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), (ms || 1500) * Math.max(SPEED, 0.3));
}
const totalStars = () => Object.values(progress.stars).reduce((a, b) => a + b, 0);
function buildLevels() {
  const box = $('#levels'); box.innerHTML = '';
  $('#l-total').textContent = `★ ${totalStars()} / ${LEVELS.length * 3}`;
  let nextSet = false;
  LEVELS.forEach(lv => {
    const st = progress.stars[lv.id] || 0;
    const open = lv.id === 1 || (progress.stars[lv.id - 1] || 0) > 0;
    const b = document.createElement('button');
    b.className = 'lv' + (st ? ' done' : '');
    if (open && !st && !nextSet) { b.classList.add('next'); nextSet = true; }
    b.disabled = !open;
    const kind = lv.goals.some(g => g.t === 'weave') ? '🧶' : lv.goals.some(g => g.t === 'collect') ? '◆' : '★';
    b.innerHTML = `<span class="kind">${kind}</span>${lv.id}<span class="st"><b>${'★'.repeat(st)}</b>${'★'.repeat(3 - st)}</span>`;
    b.setAttribute('aria-label', `Ковёр ${lv.id}` + (open ? `, звёзд ${st}` : ', закрыт'));
    b.onclick = () => { ac(); startLevel(lv.id); };
    box.appendChild(b);
  });
}
const segSyncs = [];
function segInit(id, key, onChange) {
  const el = $(id);
  const sync = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === settings[key])));
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; settings[key] = b.dataset.v; saveSettings(); sync(); if (onChange) onChange(); });
  sync(); segSyncs.push(sync);
}
function refreshTitle() {
  segSyncs.forEach(f => f());
  $('#f-level').hidden = settings.mode !== 'duel';
  $('#b-play').textContent = settings.mode === 'duel' ? 'Начать дуэль' : 'Выбрать ковёр';
  $('#b-sound').textContent = 'Звук: ' + (settings.sound ? 'вкл' : 'выкл');
  const parts2 = [];
  const ts = totalStars(); if (ts) parts2.push(`Ковры: ★ ${ts} из ${LEVELS.length * 3}`);
  const d = Object.entries(duelStats).filter(([, r]) => r.w + r.l + r.d).map(([k, r]) => `${BOT_NAMES[k].toLowerCase()} ${r.w}:${r.l}`);
  if (d.length) parts2.push('Дуэли: ' + d.join(' · '));
  $('#stats').innerHTML = parts2.map(p => `<div>${p}</div>`).join('');
}
function drawLogo() {
  const c = $('#logo'), x = c.getContext('2d'), saved = dpr;
  dpr = 1;
  x.drawImage(sprite(0, 120), 36, 36, 120, 120);
  x.globalAlpha = 0.9;
  x.drawImage(sprite(1, 56), 4, 4, 56, 56); x.drawImage(sprite(2, 56), 132, 4, 56, 56);
  x.drawImage(sprite(3, 56), 4, 132, 56, 56); x.drawImage(sprite(5, 56), 132, 132, 56, 56);
  dpr = saved;
}

function pause() {
  if (!S.s || S.over) return;
  S.paused = true;
  $('#mp-p').textContent = S.mode === 'levels' ? `Ковёр ${S.level.id}` : 'Бот тоже ждёт';
  openModal('m-pause');
}
function resume() { closeModals(); S.paused = false; }
function restart() { closeModals(); if (S.mode === 'levels') startLevel(S.level.id); else startDuel(); }
function toMenu(screen) { closeModals(); S.token++; S.s = null; S.busy = false; show(screen); }

const inHost = window.parent !== window || !!window.YardamHost;
if (inHost) $('#b-exit').hidden = false;
function exitToApp() {
  try { if (window.YardamHost && window.YardamHost.postMessage) window.YardamHost.postMessage('exit'); } catch (e) { /* нет канала */ }
  try { window.parent.postMessage({ source: 'yardam-game', game: 'gol', type: 'exit' }, '*'); } catch (e) { /* нет родителя */ }
}
segInit('#o-mode', 'mode', refreshTitle);
segInit('#o-level', 'level');
$('#b-play').onclick = () => { ac(); if (settings.mode === 'duel') startDuel(); else show('levels'); };
$('#b-rules').onclick = () => show('rules');
$('#r-back').onclick = () => show('title');
$('#l-back').onclick = () => show('title');
$('#b-sound').onclick = () => { settings.sound = !settings.sound; saveSettings(); refreshTitle(); if (settings.sound) snd.tick(); };
$('#b-exit').onclick = exitToApp;
$('#g-menu').onclick = pause;
$('#b-hint').onclick = () => { ac(); showHint(true); if (!S.hint && !S.busy) toast('Подождите, пока узоры упадут', 900); };
$('#mp-resume').onclick = resume;
$('#mp-restart').onclick = restart;
$('#mp-menu').onclick = () => toMenu(S.mode === 'levels' ? 'levels' : 'title');
$('#mr-again').onclick = restart;
$('#mr-next').onclick = () => { closeModals(); startLevel(S.level.id + 1); };
$('#mr-menu').onclick = () => toMenu(S.mode === 'levels' ? 'levels' : 'title');
window.addEventListener('resize', () => { if (S.s) layout(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && S.s && !S.over && !S.paused) pause(); });

drawLogo();
refreshTitle();
requestAnimationFrame(t => { lastT = t; frame(t); });

/* ================= хуки для автотестов ================= */
if (TEST) {
  window.__gol = {
    S, E, LEVELS, settings, progress, startLevel, startDuel, doMove, L,
    // ход автопилота за игрока (бот с целями уровня)
    async auto(level) {
      if (!canInput()) return false;
      const m = E.botChoose(S.s, level || 'medium', { weights: hintWeights(), duel: S.mode === 'duel' });
      if (!m) return false;
      await doMove(m[0], m[1]);
      return true;
    },
    synced() { return S.T.every((t, i) => t && t.v === S.s.b[i] && Math.abs(t.x - i % N) < 1e-6 && Math.abs(t.y - ((i / N) | 0)) < 1e-6); },
  };
}
