/* Halyçy — интерфейс: поле-ковёр, управление, дуэль с ботом, сохранение. Движок — engine.js. */
'use strict';
const E = window.HalycyEngine;
const $ = s => document.querySelector(s);
const TEST = /[?&]test\b/.test(location.search);
const SPEED = TEST && /[?&]fast\b/.test(location.search) ? 0.04 : 1;
const W = E.W, H = E.H, HID = E.HIDDEN, VIS = H - HID;
const ANIM = 0.26;           // вспышка собранного ряда, с
const LOCK = 0.5, LOCK_RESETS = 15;
const DAS = 0.17, ARR = 0.05; // автоповтор сдвига, с
const SPEEDUP = 40;          // в дуэли скорость растёт каждые 40 с

// шерсть: основа, светлый и тёмный тон узора
const COLORS = [null,
  { b: '#2F8F8A', l: '#8ED8CB', d: '#164F4B' }, // I бирюза
  { b: '#2C4E8F', l: '#93B0E6', d: '#152950' }, // J индиго
  { b: '#D98E2B', l: '#F8CF86', d: '#7E4A10' }, // L шафран
  { b: '#E3B93E', l: '#FFF1B0', d: '#8C6C14' }, // O золото
  { b: '#4E8F3A', l: '#AEDD92', d: '#26501B' }, // S зелень
  { b: '#8E3A7A', l: '#DD95CB', d: '#511B45' }, // T слива
  { b: '#C2412D', l: '#F7A48E', d: '#6E1C11' }, // Z марена
  { b: '#5A4036', l: '#8F7365', d: '#2E201A' }, // мусор
];
const BOT_LV = {
  easy: { name: 'Лёгкий', act: 0.28, think: 0.3, opts: { noise: 25 } },
  medium: { name: 'Средний', act: 0.13, think: 0.15, opts: { noise: 10 } },
  hard: { name: 'Сильный', act: 0.05, think: 0.05, opts: { useHold: true, attack: true, lookahead: true } },
};

/* ================= настройки и статистика ================= */
function load(key, def) { try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? def : v; } catch (e) { return def; } }
function store(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* хранилище недоступно */ } }
const settings = Object.assign({ mode: 'marathon', speed: '1', level: 'medium', sound: true }, load('halycy.settings', {}));
const saveSettings = () => store('halycy.settings', settings);
const stats = Object.assign({ best: 0, bestLines: 0, games: 0, duel: {} }, load('halycy.stats', {}));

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
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol, freq, delay) {
  const a = ac(); if (!a) return;
  const len = Math.max(1, Math.floor(a.sampleRate * dur));
  const b = a.createBuffer(1, len, a.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = b;
  const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.9;
  const g = a.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination); src.start(a.currentTime + (delay || 0));
}
const buzz = ms => { if (navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* нет вибро */ } };
const snd = {
  move: () => tone(620, 560, 0.035, 0.05, 'triangle'),
  rotate: () => tone(780, 980, 0.05, 0.06, 'triangle'),
  lock: () => { tone(170, 80, 0.1, 0.18); noise(0.04, 0.12, 1400); },
  drop: () => { tone(200, 60, 0.14, 0.25); noise(0.07, 0.22, 900); buzz(12); },
  hold: () => tone(440, 660, 0.08, 0.07, 'sine'),
  clear: n => { const sc = [523, 587, 659, 784, 880, 1046]; for (let i = 0; i <= n; i++) tone(sc[i], sc[i], 0.22, 0.12, 'triangle', i * 0.07); buzz(n >= 4 ? [20, 40, 30] : 15); },
  garbage: () => { noise(0.25, 0.3, 220); tone(110, 55, 0.25, 0.2, 'sawtooth'); buzz(30); },
  send: () => tone(900, 1400, 0.12, 0.08, 'square'),
  over: () => [440, 370, 311, 262].forEach((f, i) => tone(f, f * 0.98, 0.3, 0.12, 'triangle', i * 0.16)),
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, f, 0.4, 0.13, 'triangle', i * 0.11)),
};

/* ================= состояние ================= */
const S = {
  g: null, bot: null, mode: 'marathon', phase: 'idle',
  fall: 0, lockT: 0, resets: 0, lowest: 0, soft: false,
  anim: null, elapsed: 0, timeLevel: 1, shake: 0, held: {}, floats: [],
};

function freshPlayer() { S.fall = 0; S.lockT = 0; S.resets = 0; S.lowest = S.g.cur ? S.g.cur.y : 0; }

function start(mode, savedG) {
  S.mode = mode;
  const seed = (Math.random() * 2 ** 31) >>> 0 || 7;
  const lvl = mode === 'duel' ? 1 : +settings.speed;
  S.g = savedG || E.create(seed, lvl);
  S.bot = null;
  if (mode === 'duel') {
    const L = BOT_LV[settings.level];
    S.bot = { g: E.create(seed, 1), L, lvl: settings.level, actions: null, plan: null, think: L.think, t: 0, fall: 0, lockT: 0, pause: 0,
      rnd: E.rng(seed ^ 0x9E3779B9) };
  }
  S.elapsed = savedG ? (load('halycy.save', {}).elapsed || 0) : 0;
  S.timeLevel = 1; S.anim = null; S.floats = []; S.held = {}; S.soft = false;
  freshPlayer();
  show('game');
  layout();
  S.phase = 'play';
  last = performance.now();
  updateHud(true);
  if (mode === 'duel') toast(`Дуэль: бот «${BOT_LV[settings.level].name.toLowerCase()}». Удачи!`, 1600);
}

/* ================= действия игрока ================= */
const grounded = g => E.collides(g.board, g.cur.t, g.cur.rot, g.cur.x, g.cur.y + 1);
const canAct = () => S.phase === 'play' && !S.anim && !S.g.over;

function afterShift() {
  if (grounded(S.g) && S.resets < LOCK_RESETS) { S.lockT = 0; S.resets++; }
}
function act(name) {
  if (!canAct()) return false;
  const g = S.g;
  let ok = false;
  switch (name) {
    case 'left': ok = E.move(g, -1, 0); if (ok) { snd.move(); afterShift(); } break;
    case 'right': ok = E.move(g, 1, 0); if (ok) { snd.move(); afterShift(); } break;
    case 'cw': ok = E.rotate(g, 1); if (ok) { snd.rotate(); afterShift(); } break;
    case 'ccw': ok = E.rotate(g, -1); if (ok) { snd.rotate(); afterShift(); } break;
    case 'down': ok = E.move(g, 0, 1); if (ok) { g.score += 1; onDescend(); S.fall = 0; } break;
    case 'hold': ok = E.hold(g); if (ok) { snd.hold(); freshPlayer(); } break;
    case 'drop': {
      S.shake = 0.14;
      S.gotGarbage = g.pending > 0;
      afterLock(E.hardDrop(g));
      ok = true;
      snd.drop();
      break;
    }
  }
  return ok;
}
function onDescend() {
  if (S.g.cur.y > S.lowest) { S.lowest = S.g.cur.y; S.resets = 0; S.lockT = 0; }
}

const CLEAR_NAMES = ['', '', 'Двойной ряд', 'Тройной ряд', 'Halyçy! Четыре ряда'];
function afterLock(out) {
  const g = S.g;
  if (out.n) {
    S.anim = { rows: out.rows, before: out.before, t: 0 };
    snd.clear(out.n);
    let msg = CLEAR_NAMES[out.n];
    if (g.combo >= 1) msg = (msg ? msg + ' · ' : '') + 'серия ×' + (g.combo + 1);
    if (out.n === 4 && g.b2b && out.attack >= 5) msg += ' · подряд!';
    if (msg) toast(msg, 1200);
    if (S.bot && out.attack) { S.bot.g.pending += out.attack; snd.send(); floatText(`+${out.attack} боту`, 'bot'); }
  } else {
    snd.lock();
    if (S.gotGarbage) { snd.garbage(); S.shake = 0.25; }
  }
  S.gotGarbage = false;
  freshPlayer();
  updateHud();
  if (g.over) return gameOver(false);
  if (S.mode === 'marathon') saveGame();
}

/* ================= бот ================= */
function botStep(dt) {
  const B = S.bot, g = B.g;
  if (g.over) return;
  if (B.pause > 0) { B.pause -= dt; return; }
  // сила тяжести действует и на бота: медленный бот может не успеть
  const interval = E.gravity(g.level);
  B.fall += dt;
  while (B.fall >= interval) { B.fall -= interval; if (!E.move(g, 0, 1)) { B.fall = 0; break; } }
  if (grounded(g)) { B.lockT += dt; if (B.lockT >= LOCK) return botLock(E.lock(g)); } else B.lockT = 0;
  if (!B.actions) {
    B.think -= dt;
    if (B.think > 0) return;
    const plan = E.botPlan(g, { ...B.L.opts, rnd: B.rnd });
    if (!plan) { g.over = true; return; }
    B.plan = plan;
    B.actions = [];
    if (plan.hold) B.actions.push('hold');
    if (plan.rot === 3) B.actions.push('ccw'); else for (let i = 0; i < plan.rot; i++) B.actions.push('cw');
    B.actions.push('shift', 'drop');
    B.t = B.L.act;
  }
  B.t -= dt;
  while (B.t <= 0 && B.actions && B.actions.length) {
    const a = B.actions.shift();
    if (a === 'hold') { E.hold(g); B.lockT = 0; }
    else if (a === 'cw' || a === 'ccw') E.rotate(g, a === 'cw' ? 1 : -1);
    else if (a === 'shift') {
      const dx = Math.sign(B.plan.x - g.cur.x);
      if (dx && E.move(g, dx, 0)) B.actions.unshift('shift');
    } else if (a === 'drop') return botLock(E.hardDrop(g));
    B.t += B.L.act;
  }
}
function botLock(out) {
  const B = S.bot;
  B.actions = null; B.think = B.L.think; B.fall = 0; B.lockT = 0;
  if (out.n) { B.pause = 0.2; B.flash = { rows: out.rows, t: 0.25 }; }
  if (out.attack) { S.g.pending += out.attack; floatText(`+${out.attack}`, 'me'); }
  if (B.g.over) gameOver(true);
}

/* ================= игровой цикл ================= */
let last = 0;
function frame(now) {
  const real = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (S.phase === 'play') step(real);
  draw(real);
  requestAnimationFrame(frame);
}
function step(real) {
  const dt = real / SPEED;
  S.elapsed += dt;
  if (S.mode === 'duel') {
    const tl = 1 + Math.floor(S.elapsed / SPEEDUP);
    if (tl > S.timeLevel) {
      S.timeLevel = tl;
      for (const g of [S.g, S.bot.g]) { g.startLevel = Math.max(g.startLevel, tl); g.level = Math.max(g.level, tl); }
      toast('Скорость растёт: уровень ' + tl, 1100);
      updateHud();
    }
  }
  // автоповтор сдвига
  for (const dir of ['left', 'right']) {
    const h = S.held[dir];
    if (!h) continue;
    h.t += real;
    while (h.t >= h.next && canAct()) { if (!act(dir)) break; h.next += ARR; }
  }
  playerStep(dt);
  if (S.phase === 'play' && S.bot) botStep(dt);
  for (const f of S.floats) f.t += real;
  S.floats = S.floats.filter(f => f.t < 1.2);
}
function playerStep(dt) {
  if (S.anim) { S.anim.t += dt; if (S.anim.t < ANIM) return; S.anim = null; }
  const g = S.g;
  if (g.over) return;
  const grav = E.gravity(g.level), interval = S.soft ? Math.min(grav, 0.035) : grav;
  S.fall += dt;
  while (S.fall >= interval) {
    S.fall -= interval;
    if (E.move(g, 0, 1)) { if (S.soft) g.score += 1; onDescend(); } else { S.fall = 0; break; }
  }
  if (grounded(g)) {
    S.lockT += dt;
    if (S.lockT >= LOCK) { S.gotGarbage = g.pending > 0; afterLock(E.lock(g)); }
  } else S.lockT = 0;
  if (S.soft) updateHud();
}

/* ================= отрисовка ================= */
const cv = $('#cv'), ctx = cv.getContext('2d');
const L = {}; // раскладка в CSS-пикселях
let dpr = 1, bg = null, sprites = {}, dirty = true;

function layout() {
  const r = $('#board-wrap').getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
  // боковые панели сужаются на узком экране, чтобы поле было как можно крупнее
  const fit = (sd, gp) => Math.max(6, Math.floor(Math.min(r.width / (10 + 2 * sd + 2 * gp + 0.4), r.height / (VIS + 0.9))));
  let side = 4.4, gap = 0.55;
  if (fit(3.3, 0.35) > fit(side, gap)) { side = 3.3; gap = 0.35; }
  const cell = fit(side, gap);
  Object.assign(L, { w: r.width, h: r.height, cell, side: side * cell });
  L.bx = Math.round((r.width - 10 * cell) / 2);
  L.by = Math.round((r.height - VIS * cell) / 2);
  L.lx = L.bx - gap * cell - L.side; L.rx = L.bx + 10 * cell + gap * cell;
  L.hold = { x: L.lx, y: L.by + cell * 0.7, w: L.side, h: cell * 3 };
  L.carpet = { x: L.lx + cell * 0.2, y: L.hold.y + L.hold.h + cell * 1.1, w: L.side - cell * 0.4 };
  L.carpet.h = L.by + VIS * cell - L.carpet.y;
  L.next = { x: L.rx, y: L.by + cell * 0.7, w: L.side, h: cell * 7.4 };
  L.ps = Math.min(cell * 0.78, L.side / 4.8); // размер клетки в превью
  L.mini = { c: Math.max(2, Math.floor((L.side - cell * 0.4) / 10)), y: L.next.y + L.next.h + cell * 1.1 };
  L.mini.x = L.rx + (L.side - L.mini.c * 10) / 2;
  if (L.mini.y + L.mini.c * VIS > L.by + VIS * cell + cell * 0.4) L.mini.c = Math.max(2, Math.floor((L.by + VIS * cell - L.mini.y) / VIS));
  sprites = {};
  buildBg();
  dirty = true;
}

function sprite(id, s, ghost) {
  const key = id + ':' + s + (ghost ? 'g' : '');
  if (sprites[key]) return sprites[key];
  const px = Math.max(1, Math.round(s * dpr));
  const c = document.createElement('canvas'); c.width = c.height = px;
  const x = c.getContext('2d'), col = COLORS[id];
  if (ghost) {
    x.strokeStyle = col.l; x.globalAlpha = 0.55; x.lineWidth = Math.max(1, px * 0.08);
    x.strokeRect(px * 0.1, px * 0.1, px * 0.8, px * 0.8);
    x.globalAlpha = 0.18; x.fillStyle = col.b; x.fillRect(px * 0.1, px * 0.1, px * 0.8, px * 0.8);
  } else {
    const gr = x.createLinearGradient(0, 0, px, px);
    gr.addColorStop(0, col.l); gr.addColorStop(0.18, col.b); gr.addColorStop(1, col.d);
    x.fillStyle = gr; x.fillRect(0, 0, px, px);
    x.fillStyle = col.b; x.fillRect(px * 0.08, px * 0.08, px * 0.84, px * 0.84);
    const m = px / 2;
    if (px >= 9) {
      // ромб-гёль с крючками и тёмная сердцевина
      x.fillStyle = col.l;
      x.beginPath(); x.moveTo(m, px * 0.16); x.lineTo(px * 0.84, m); x.lineTo(m, px * 0.84); x.lineTo(px * 0.16, m); x.closePath(); x.fill();
      x.fillStyle = col.d;
      x.beginPath(); x.moveTo(m, px * 0.32); x.lineTo(px * 0.68, m); x.lineTo(m, px * 0.68); x.lineTo(px * 0.32, m); x.closePath(); x.fill();
      x.fillStyle = col.l; const k = px * 0.07;
      x.fillRect(m - k / 2, m - k / 2, k, k);
      x.fillStyle = col.d; const q = Math.max(1, px * 0.06);
      for (const [cx, cy] of [[0.12, 0.12], [0.88, 0.12], [0.12, 0.88], [0.88, 0.88]]) x.fillRect(px * cx - q / 2, px * cy - q / 2, q, q);
    } else {
      x.fillStyle = col.l; x.fillRect(m - px * 0.18, m - px * 0.18, px * 0.36, px * 0.36);
    }
    x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = Math.max(1, px * 0.04); x.strokeRect(0.5, 0.5, px - 1, px - 1);
  }
  sprites[key] = c;
  return c;
}
const cellAt = (c, id, x, y, s, ghost) => c.drawImage(sprite(id, s, ghost), x, y, s, s);

function band(c, x, y, w, h, s) {
  // орнаментальная кайма: ряд ромбов на марене
  c.fillStyle = '#7E1D1F'; c.fillRect(x, y, w, h);
  const horiz = w > h, n = Math.max(1, Math.round((horiz ? w : h) / s));
  const step = (horiz ? w : h) / n;
  for (let i = 0; i < n; i++) {
    const cx = horiz ? x + step * (i + 0.5) : x + w / 2, cy = horiz ? y + h / 2 : y + step * (i + 0.5);
    const r = Math.min(step, horiz ? h : w) * 0.42;
    c.fillStyle = i % 2 ? '#E3B93E' : '#F5EEDF';
    c.beginPath(); c.moveTo(cx, cy - r); c.lineTo(cx + r, cy); c.lineTo(cx, cy + r); c.lineTo(cx - r, cy); c.closePath(); c.fill();
    c.fillStyle = '#2E0B0D'; const q = r * 0.4;
    c.beginPath(); c.moveTo(cx, cy - q); c.lineTo(cx + q, cy); c.lineTo(cx, cy + q); c.lineTo(cx - q, cy); c.closePath(); c.fill();
  }
}

function buildBg() {
  bg = document.createElement('canvas'); bg.width = cv.width; bg.height = cv.height;
  const c = bg.getContext('2d'); c.scale(dpr, dpr);
  const { cell, bx, by } = L, bw = 10 * cell, bh = VIS * cell, f = Math.max(5, Math.round(cell * 0.38));
  // кайма вокруг поля
  band(c, bx - f, by - f, bw + 2 * f, f, f); band(c, bx - f, by + bh, bw + 2 * f, f, f);
  band(c, bx - f, by, f, bh, f); band(c, bx + bw, by, f, bh, f);
  // поле — тёмная марена с решёткой ромбов
  c.fillStyle = '#2A0A0D'; c.fillRect(bx, by, bw, bh);
  c.strokeStyle = 'rgba(232,194,74,.07)'; c.lineWidth = 1;
  for (let y = 0; y < VIS; y++) for (let x = 0; x < 10; x++) {
    const cx = bx + (x + 0.5) * cell, cy = by + (y + 0.5) * cell, r = cell * 0.3;
    c.beginPath(); c.moveTo(cx, cy - r); c.lineTo(cx + r, cy); c.lineTo(cx, cy + r); c.lineTo(cx - r, cy); c.closePath(); c.stroke();
  }
  c.strokeStyle = 'rgba(255,236,200,.04)';
  for (let x = 1; x < 10; x++) { c.beginPath(); c.moveTo(bx + x * cell + 0.5, by); c.lineTo(bx + x * cell + 0.5, by + bh); c.stroke(); }
  // подписи и окошки панелей
  const label = (t, x, y, w) => {
    c.fillStyle = '#BFAE93'; c.font = `800 ${Math.max(9, Math.round(cell * 0.42))}px system-ui,sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(t, x + w / 2, y - cell * 0.18);
  };
  const box = r => { c.fillStyle = 'rgba(255,236,200,.06)'; roundRect(c, r.x, r.y, r.w, r.h, cell * 0.3); c.fill(); };
  box(L.hold); label('ЗАПАС', L.hold.x, L.hold.y, L.hold.w);
  box(L.next); label('ДАЛЕЕ', L.next.x, L.next.y, L.next.w);
  if (L.carpet.h > cell * 2) label('КОВЁР', L.lx, L.carpet.y, L.side);
}
function roundRect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

function drawPiece(c, t, cx, cy, s, dim) {
  const cells = E.CELLS[t][0];
  let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
  for (const [x, y] of cells) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const ox = cx - (x1 - x0 + 1) * s / 2, oy = cy - (y1 - y0 + 1) * s / 2;
  if (dim) c.globalAlpha = 0.35;
  for (const [x, y] of cells) cellAt(c, E.TYPES.indexOf(t) + 1, ox + (x - x0) * s, oy + (y - y0) * s, s);
  c.globalAlpha = 1;
}

function drawCarpetStrip(c, rows, r) {
  const px = r.w / 10, fit = Math.floor((r.h - px) / px);
  if (fit < 1) return;
  c.fillStyle = 'rgba(255,236,200,.05)'; c.fillRect(r.x, r.y, r.w, r.h);
  const show = rows.slice(-fit);
  // ковёр растёт снизу вверх: новые ряды — сверху
  const base = r.y + r.h - px * 0.5;
  show.forEach((row, i) => {
    const y = base - (show.length - i) * px;
    row.forEach((id, x) => cellAt(c, id || 8, r.x + x * px, y, px));
  });
  // бахрома
  c.strokeStyle = 'rgba(245,238,223,.55)'; c.lineWidth = 1;
  for (let x = 0; x < 10; x++) { c.beginPath(); c.moveTo(r.x + (x + 0.5) * px, base); c.lineTo(r.x + (x + 0.5) * px, base + px * 0.45); c.stroke(); }
  if (!rows.length) {
    const lines = ['ряды', 'вплетутся', 'сюда'];
    let fs = Math.max(8, Math.round(L.cell * 0.36));
    c.font = `600 ${fs}px system-ui,sans-serif`;
    const widest = Math.max(...lines.map(t => c.measureText(t).width));
    if (widest > r.w * 0.92) { fs = Math.max(7, Math.floor(fs * r.w * 0.92 / widest)); c.font = `600 ${fs}px system-ui,sans-serif`; }
    c.fillStyle = 'rgba(191,174,147,.6)'; c.textAlign = 'center'; c.textBaseline = 'middle';
    lines.forEach((t, i) => c.fillText(t, r.x + r.w / 2, base - px * 3 + i * fs * 1.3));
  }
}

function drawBoard(c, g, x0, y0, s, opt) {
  opt = opt || {};
  const board = opt.anim ? opt.anim.before : g.board;
  for (let y = HID; y < H; y++) for (let x = 0; x < W; x++) {
    const id = board[y * W + x];
    if (id) cellAt(c, id, x0 + x * s, y0 + (y - HID) * s, s);
  }
  if (opt.anim) {
    const k = Math.min(1, opt.anim.t / ANIM);
    c.fillStyle = `rgba(255,248,225,${0.85 * (1 - k * 0.6)})`;
    for (const y of opt.anim.rows) {
      const shrink = k * W * s / 2;
      c.fillRect(x0 + shrink, y0 + (y - HID) * s, W * s - 2 * shrink, s);
    }
    return;
  }
  if (g.over || !g.cur) return;
  const cur = g.cur, id = E.TYPES.indexOf(cur.t) + 1, cells = E.CELLS[cur.t][cur.rot];
  if (opt.ghost) {
    const d = E.dropDistance(g);
    if (d > 0) for (const [dx, dy] of cells) { const yy = cur.y + dy + d; if (yy >= HID) cellAt(c, id, x0 + (cur.x + dx) * s, y0 + (yy - HID) * s, s, true); }
  }
  c.save(); c.beginPath(); c.rect(x0, y0, W * s, VIS * s); c.clip();
  for (const [dx, dy] of cells) {
    const yy = cur.y + dy;
    if (yy >= HID - 1) cellAt(c, id, x0 + (cur.x + dx) * s, y0 + (yy - HID) * s, s);
  }
  c.restore();
}

function meter(c, x, y, w, h, n, s) {
  if (!n) return;
  const hh = Math.min(h, n * s);
  c.fillStyle = '#FF5A3C'; c.fillRect(x, y + h - hh, w, hh);
  c.fillStyle = 'rgba(255,255,255,.5)';
  for (let i = 1; i < n && i * s < h; i++) c.fillRect(x, y + h - i * s, w, 1);
}

function floatText(t, who) { S.floats.push({ t: 0, text: t, who }); }

function draw(real) {
  if (S.phase !== 'play' && !dirty) return;
  dirty = false;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (!S.g || !bg) return;
  let sx = 0, sy = 0;
  if (S.shake > 0) { S.shake = Math.max(0, S.shake - real); sy = Math.sin(S.shake * 90) * S.shake * L.cell * 0.5; }
  ctx.setTransform(dpr, 0, 0, dpr, sx * dpr, sy * dpr);
  ctx.drawImage(bg, 0, 0, L.w, L.h);
  const { cell, bx, by } = L, g = S.g;
  drawBoard(ctx, g, bx, by, cell, { ghost: true, anim: S.anim });
  meter(ctx, bx - Math.max(5, Math.round(cell * 0.38)) + 1, by, Math.max(3, Math.round(cell * 0.38)) - 2, VIS * cell, g.pending, cell);
  // запас и очередь
  if (g.hold) drawPiece(ctx, g.hold, L.hold.x + L.hold.w / 2, L.hold.y + L.hold.h / 2, L.ps, g.holdUsed);
  for (let i = 0; i < 3; i++) drawPiece(ctx, g.queue[i], L.next.x + L.next.w / 2, L.next.y + cell * (1.35 + i * 2.35), L.ps * (i ? 0.8 : 1));
  drawCarpetStrip(ctx, g.cleared, L.carpet);
  // поле бота
  if (S.bot) {
    const m = L.mini, B = S.bot, mw = m.c * W, mh = m.c * VIS;
    ctx.fillStyle = '#BFAE93'; ctx.font = `800 ${Math.max(9, Math.round(cell * 0.42))}px system-ui,sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(`БОТ · ${B.g.lines}`, L.rx + L.side / 2, m.y - cell * 0.18);
    ctx.fillStyle = '#7E1D1F'; ctx.fillRect(m.x - 3, m.y - 3, mw + 6, mh + 6);
    ctx.fillStyle = '#2A0A0D'; ctx.fillRect(m.x, m.y, mw, mh);
    drawBoard(ctx, B.g, m.x, m.y, m.c, {});
    if (B.flash && B.flash.t > 0) {
      B.flash.t -= real;
      ctx.fillStyle = 'rgba(255,248,225,.6)';
      for (const y of B.flash.rows) ctx.fillRect(m.x, m.y + (y - HID) * m.c, mw, m.c);
    }
    meter(ctx, m.x - 3, m.y, 3, mh, B.g.pending, m.c);
    if (B.g.over) {
      ctx.fillStyle = 'rgba(20,6,6,.7)'; ctx.fillRect(m.x, m.y, mw, mh);
    }
  }
  // всплывающие подписи атаки
  for (const f of S.floats) {
    const k = f.t / 1.2;
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = f.who === 'bot' ? '#E3B93E' : '#FF7A5C';
    ctx.font = `900 ${Math.round(cell * 0.7)}px system-ui,sans-serif`; ctx.textAlign = 'center';
    const x = f.who === 'bot' && S.bot ? L.mini.x + L.mini.c * 5 : bx + 5 * cell;
    const y = (f.who === 'bot' && S.bot ? L.mini.y + L.mini.c * 6 : by + 6 * cell) - k * cell * 2;
    ctx.fillText(f.text, x, y);
    ctx.globalAlpha = 1;
  }
}

/* ================= ковёр в итогах ================= */
function renderCarpet(canvas, rows) {
  if (!rows.length) { canvas.hidden = true; return; }
  canvas.hidden = false;
  const n = Math.min(rows.length, 36), px = 11, cols = 20, f = 10, fr = 9;
  const w = cols * px + 2 * f, h = n * px + 2 * f + 2 * fr, d = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = w * d; canvas.height = h * d; canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  const c = canvas.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0);
  const saved = dpr; dpr = d; sprites = {};
  c.clearRect(0, 0, w, h);
  // бахрома сверху и снизу
  c.strokeStyle = '#E9DFCB'; c.lineWidth = 1.2;
  for (let x = f; x <= w - f; x += 4) {
    c.beginPath(); c.moveTo(x, 0); c.lineTo(x, fr); c.stroke();
    c.beginPath(); c.moveTo(x, h - fr); c.lineTo(x, h); c.stroke();
  }
  band(c, 0, fr, w, f, f); band(c, 0, h - fr - f, w, f, f);
  band(c, 0, fr + f, f, n * px, f); band(c, w - f, fr + f, f, n * px, f);
  const show = rows.slice(-n);
  // каждый ряд зеркалится — так случайные ряды складываются в симметричный узор, как на настоящем ковре
  show.forEach((row, i) => {
    const y = fr + f + (n - 1 - i) * px;
    for (let x = 0; x < 10; x++) {
      const id = row[x] || 8;
      cellAt(c, id, f + x * px, y, px);
      cellAt(c, id, f + (cols - 1 - x) * px, y, px);
    }
  });
  dpr = saved;
  sprites = {};
}

/* ================= конец игры, сохранение ================= */
function saveGame() {
  if (S.mode !== 'marathon' || !S.g || S.g.over) return;
  try { localStorage.setItem('halycy.save', JSON.stringify({ g: E.serialize(S.g), elapsed: S.elapsed })); } catch (e) { /* нет места */ }
}
function clearSave() { try { localStorage.removeItem('halycy.save'); } catch (e) { /* ничего */ } }
function hasSave() { try { return !!localStorage.getItem('halycy.save'); } catch (e) { return false; } }

function gameOver(playerWon) {
  if (S.phase === 'over') return;
  S.phase = 'over'; S.held = {}; S.soft = false;
  const g = S.g;
  stats.games++;
  let icon, title, text;
  if (S.mode === 'duel') {
    const rec = stats.duel[S.bot.lvl] || (stats.duel[S.bot.lvl] = { w: 0, l: 0 });
    if (playerWon) rec.w++; else rec.l++;
    icon = playerWon ? '🏆' : '🧶';
    title = playerWon ? 'Победа!' : 'Бот победил';
    text = `Ваши ряды: ${g.lines} · бот: ${S.bot.g.lines}. Счёт с ботом «${BOT_LV[S.bot.lvl].name.toLowerCase()}» — ${rec.w}:${rec.l}`;
    (playerWon ? snd.win : snd.over)();
  } else {
    const record = g.score > stats.best;
    if (record) stats.best = g.score;
    stats.bestLines = Math.max(stats.bestLines, g.lines);
    icon = record && g.score > 0 ? '🏆' : '🧶';
    title = record && g.score > 0 ? 'Новый рекорд!' : 'Ковёр соткан';
    text = `${fmt(g.score)} очков · ${g.lines} ${plural(g.lines, 'ряд', 'ряда', 'рядов')} · уровень ${g.level}` + (record ? '' : ` · рекорд ${fmt(stats.best)}`);
    clearSave();
    (record ? snd.win : snd.over)();
  }
  store('halycy.stats', stats);
  dirty = true;
  setTimeout(() => {
    $('#mr-icon').textContent = icon; $('#mr-t').textContent = title; $('#mr-p').textContent = text;
    renderCarpet($('#mr-carpet'), g.cleared);
    openModal('m-result');
  }, 700 * SPEED);
}
const fmt = n => Math.round(n).toLocaleString('ru-RU');
function plural(n, a, b, c) { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? b : c; }

/* ================= HUD, экраны ================= */
let hudCache = '';
function updateHud(force) {
  const g = S.g; if (!g) return;
  const key = g.score + '|' + g.lines + '|' + g.level;
  if (!force && key === hudCache) return;
  hudCache = key;
  $('#h-score').textContent = fmt(g.score);
  $('#h-lines').textContent = g.lines;
  $('#h-level').textContent = g.level;
}
function show(id) {
  for (const s of document.querySelectorAll('.scr')) s.classList.toggle('on', s.id === (id === 'game' ? 'game' : 'scr-' + id));
  if (id === 'title') refreshTitle();
}
function openModal(id) { $('#' + id).classList.add('on'); const b = $('#' + id + ' .btn.primary'); if (b) b.focus({ preventScroll: true }); }
function closeModals() { for (const m of document.querySelectorAll('.modal')) m.classList.remove('on'); }
function toast(text, ms) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), (ms || 1600) * Math.max(SPEED, 0.3));
}

function pause() {
  if (S.phase !== 'play') return;
  S.phase = 'pause'; S.held = {}; S.soft = false;
  saveGame();
  $('#mp-p').textContent = S.mode === 'marathon' ? 'Игра сохранена' : 'Бот тоже ждёт';
  openModal('m-pause');
}
function resume() {
  closeModals();
  if (S.phase === 'pause') { S.phase = 'play'; last = performance.now(); }
}

const segSyncs = [];
function segInit(id, keyName, onChange) {
  const el = $(id);
  const sync = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === settings[keyName])));
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    settings[keyName] = b.dataset.v; saveSettings(); sync(); if (onChange) onChange();
  });
  sync(); segSyncs.push(sync);
}
function refreshTitle() {
  segSyncs.forEach(f => f());
  const duel = settings.mode === 'duel';
  $('#f-level').hidden = !duel; $('#f-speed').hidden = duel;
  $('#mode-hint').textContent = duel
    ? 'Одинаковые узоры у вас и у бота. Собранные ряды летят сопернику мусором.'
    : 'Играйте сколько угодно — скорость растёт каждые 10 рядов.';
  const resumable = !duel && hasSave();
  $('#b-resume').hidden = !resumable;
  $('#b-new').textContent = resumable ? 'Новая игра' : 'Начать';
  $('#b-new').classList.toggle('primary', !resumable);
  $('#b-sound').textContent = 'Звук: ' + (settings.sound ? 'вкл' : 'выкл');
  const parts = [];
  if (stats.best) parts.push(`Рекорд: ${fmt(stats.best)} · лучший ковёр — ${stats.bestLines} ${plural(stats.bestLines, 'ряд', 'ряда', 'рядов')}`);
  const d = Object.entries(stats.duel).filter(([, r]) => r.w + r.l).map(([k, r]) => `${BOT_LV[k].name.toLowerCase()} ${r.w}:${r.l}`);
  if (d.length) parts.push('Дуэли: ' + d.join(' · '));
  $('#stats').innerHTML = parts.map(p => `<div>${p}</div>`).join('');
}

/* ================= ввод ================= */
function press(name) {
  if (name === 'left' || name === 'right') {
    delete S.held[name === 'left' ? 'right' : 'left'];
    act(name);
    S.held[name] = { t: 0, next: DAS };
  } else if (name === 'down') { S.soft = true; act('down'); }
  else act(name);
}
function release(name) {
  if (name === 'left' || name === 'right') delete S.held[name];
  if (name === 'down') S.soft = false;
}

const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down', ArrowUp: 'cw', KeyX: 'cw', KeyZ: 'ccw', ControlLeft: 'ccw',
  Space: 'drop', KeyC: 'hold', ShiftLeft: 'hold', ShiftRight: 'hold' };
document.addEventListener('keydown', e => {
  if (!$('#game').classList.contains('on')) return;
  if (e.code === 'Escape' || e.code === 'KeyP') { if (S.phase === 'play') pause(); else if (S.phase === 'pause') resume(); e.preventDefault(); return; }
  const a = KEYS[e.code];
  if (!a || S.phase !== 'play') return;
  e.preventDefault();
  if (e.repeat) return;
  press(a);
});
document.addEventListener('keyup', e => { const a = KEYS[e.code]; if (a) release(a); });

// экранные кнопки
for (const [id, name] of [['k-left', 'left'], ['k-right', 'right'], ['k-cw', 'cw'], ['k-ccw', 'ccw'], ['k-drop', 'drop'], ['k-hold', 'hold']]) {
  const b = $('#' + id);
  b.addEventListener('pointerdown', e => { e.preventDefault(); ac(); b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch (er) { /* ок */ } press(name); });
  const up = () => { b.classList.remove('on'); release(name); };
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
  b.addEventListener('click', e => { if (e.detail === 0) { press(name); release(name); } }); // клавиатура/читалка экрана
}

// жесты на поле
let touch = null;
function local(e) { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
cv.addEventListener('pointerdown', e => {
  if (S.phase !== 'play') return;
  ac();
  const p = local(e), hb = L.hold;
  touch = { id: e.pointerId, x0: p.x, y0: p.y, t0: performance.now(), cols: 0, rows: 0, moved: false, hist: [[p.y, performance.now()]],
    onHold: p.x >= hb.x && p.x <= hb.x + hb.w && p.y >= hb.y - L.cell && p.y <= hb.y + hb.h };
  try { cv.setPointerCapture(e.pointerId); } catch (er) { /* ок */ }
});
cv.addEventListener('pointermove', e => {
  if (!touch || e.pointerId !== touch.id) return;
  const p = local(e), dx = p.x - touch.x0, dy = p.y - touch.y0, now = performance.now();
  touch.hist.push([p.y, now]); if (touch.hist.length > 8) touch.hist.shift();
  if (Math.abs(dx) > 10 || Math.abs(dy) > 10) touch.moved = true;
  const step = L.cell * 0.9;
  const want = Math.trunc(dx / step);
  while (touch.cols < want) { if (!act('right')) { touch.cols = want; break; } touch.cols++; }
  while (touch.cols > want) { if (!act('left')) { touch.cols = want; break; } touch.cols--; }
  if (dy > Math.abs(dx)) {
    const rows = Math.trunc(dy / L.cell);
    while (touch.rows < rows) { act('down'); touch.rows++; }
  }
});
function endTouch(e) {
  if (!touch || e.pointerId !== touch.id) return;
  const p = local(e), now = performance.now(), dx = p.x - touch.x0, dy = p.y - touch.y0;
  // скорость за последние ~150 мс: резкий взмах — сброс, медленное ведение — просто ускорение
  const old = touch.hist.find(h => now - h[1] < 150) || touch.hist[0];
  const v = (p.y - old[0]) / Math.max(1, now - old[1]);
  if (TEST) window.__lastFlick = { v, dy, dx };
  if (!touch.moved && now - touch.t0 < 350) act(touch.onHold ? 'hold' : 'cw');
  else if (dy > L.cell * 1.5 && dy > Math.abs(dx) * 1.3 && v > 0.55) act('drop');
  touch = null;
}
cv.addEventListener('pointerup', endTouch);
cv.addEventListener('pointercancel', () => { touch = null; });

/* ================= кнопки меню ================= */
const inHost = window.parent !== window || !!window.YardamHost;
if (inHost) $('#b-exit').hidden = false;
function exitToApp() {
  try { if (window.YardamHost && window.YardamHost.postMessage) window.YardamHost.postMessage('exit'); } catch (e) { /* нет канала */ }
  try { window.parent.postMessage({ source: 'yardam-game', game: 'halycy', type: 'exit' }, '*'); } catch (e) { /* нет родителя */ }
}
segInit('#o-mode', 'mode', refreshTitle);
segInit('#o-speed', 'speed');
segInit('#o-level', 'level');
$('#b-new').onclick = () => { ac(); clearSave(); start(settings.mode); };
$('#b-resume').onclick = () => {
  ac();
  try { start('marathon', E.deserialize(load('halycy.save', {}).g)); } catch (e) { clearSave(); start('marathon'); }
};
$('#b-rules').onclick = () => show('rules');
$('#r-back').onclick = () => show('title');
$('#b-sound').onclick = () => { settings.sound = !settings.sound; saveSettings(); refreshTitle(); if (settings.sound) snd.hold(); };
$('#b-exit').onclick = exitToApp;
$('#g-menu').onclick = pause;
$('#mp-resume').onclick = resume;
$('#mp-new').onclick = () => { closeModals(); if (S.mode === 'marathon') clearSave(); start(S.mode); };
$('#mp-menu').onclick = () => { closeModals(); saveGame(); S.phase = 'idle'; show('title'); };
$('#mr-again').onclick = () => { closeModals(); start(S.mode); };
$('#mr-menu').onclick = () => { closeModals(); S.phase = 'idle'; show('title'); };

window.addEventListener('resize', () => { if (S.g) layout(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (S.phase === 'play') pause(); else saveGame(); } });

refreshTitle();
requestAnimationFrame(t => { last = t; frame(t); });

/* ================= хуки для автотестов ================= */
if (TEST) {
  window.__halycy = {
    S, E, settings, start, act, press, release, L, layout,
    // ход «автопилота» за игрока: лучшая постановка от бота + мгновенный сброс
    auto(noise) {
      if (!canAct()) return false;
      const p = E.botPlan(S.g, { noise: noise || 0 });
      if (!p) return false;
      if (p.hold) act('hold');
      if (p.rot === 3) act('ccw'); else for (let i = 0; i < p.rot; i++) act('cw');
      for (let i = 0; i < 12 && S.g.cur.x !== p.x; i++) if (!act(S.g.cur.x < p.x ? 'right' : 'left')) break;
      return act('drop');
    },
  };
}
