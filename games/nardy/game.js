/* Nardy — интерфейс: меню, доска в стиле туркменского ковра, ввод, анимации, ход бота. */
'use strict';
const E = window.NardyEngine;
const $ = s => document.querySelector(s);

const store = {
  get(k, d) { try { const v = localStorage.getItem('nardy.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('nardy.' + k, JSON.stringify(v)); } catch (e) { /* без сохранения */ } },
  del(k) { try { localStorage.removeItem('nardy.' + k); } catch (e) { /* нет хранилища */ } },
};
const settings = Object.assign({ mode: 'long', vs: 'bot', level: 'medium', sound: true }, store.get('settings', {}));
const saveSettings = () => store.set('settings', settings);

const SPEED = /[?&]test\b/.test(location.search) && /[?&]fast\b/.test(location.search) ? 0.04 : 1;
const sleep = ms => new Promise(r => setTimeout(r, ms * SPEED));
const die = () => 1 + Math.floor(Math.random() * 6);

/* ================= геометрия доски (логические координаты, альбомная ориентация) ================= */
const LW = 1000, LH = 720, M = 26, TRAY = 84, BAR = 52;
const FX0 = M, FX1 = LW - M - TRAY - 10;
const PW = (FX1 - FX0 - BAR) / 12;
const PH = (LH - 2 * M) * 0.40;
const R = Math.min(PW * 0.45, 30);
const BARX = FX0 + 6 * PW + BAR / 2;
const TX0 = LW - M - TRAY, TX1 = LW - M, TXC = (TX0 + TX1) / 2;

const colX = c => FX0 + c * PW + PW / 2 + (c >= 6 ? BAR : 0);
const pointGeom = a => (a < 12 ? { x: colX(11 - a), base: LH - M, dir: -1 } : { x: colX(a - 12), base: M, dir: 1 });
function stackPos(a, i, n) {
  const g = pointGeom(a), maxExt = (LH - 2 * M) / 2 - 16;
  const sp = n <= 1 ? 0 : Math.min(2 * R, (maxExt - 2 * R) / (n - 1));
  return { x: g.x, y: g.base + g.dir * (R + 2 + i * sp) };
}
const barPos = (pl, i) => ({ x: BARX, y: LH / 2 + (pl === 0 ? -1 : 1) * (R + 10 + i * R * 1.1) });
const offPos = (pl, i) => ({ x: TXC, y: pl === 0 ? LH - M - 10 - i * 10.5 : M + 10 + i * 10.5 });

const INV = {};
for (const mode of ['long', 'short']) {
  INV[mode] = [[], []];
  for (let pl = 0; pl < 2; pl++) for (let p = 0; p < 24; p++) INV[mode][pl][E.absOf(mode, pl, p)] = p;
}

function hitTest(x, y) {
  if (x >= TX0 - 6 && x <= TX1 + 6 && y >= M && y <= LH - M) return 'off';
  if (Math.abs(x - BARX) <= BAR / 2) return 'bar';
  if (x < FX0 || x > FX1 || y < M - 10 || y > LH - M + 10) return null;
  let c;
  if (x < FX0 + 6 * PW) c = Math.floor((x - FX0) / PW);
  else c = 6 + Math.floor((x - FX0 - 6 * PW - BAR) / PW);
  c = Math.max(0, Math.min(11, c));
  return 'p' + (y < LH / 2 ? 12 + c : 11 - c);
}

/* ================= холст и вид ================= */
const cv = $('#cv'), ctx = cv.getContext('2d');
const view = { dpr: 1, sc: 1, ox: 0, oy: 0, portrait: false, cw: 0, ch: 0 };
let boardCache = null;

function resize() {
  const wrap = $('#board-wrap');
  const cw = wrap.clientWidth, ch = wrap.clientHeight;
  if (!cw || !ch) return;
  view.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  view.cw = cw; view.ch = ch;
  cv.width = Math.round(cw * view.dpr); cv.height = Math.round(ch * view.dpr);
  view.portrait = ch > cw * 1.05;
  const bw = view.portrait ? LH : LW, bh = view.portrait ? LW : LH;
  view.sc = Math.min(cw / bw, ch / bh);
  view.ox = (cw - bw * view.sc) / 2; view.oy = (ch - bh * view.sc) / 2;
  boardCache = document.createElement('canvas');
  const k = view.sc * view.dpr;
  boardCache.width = Math.ceil(LW * k); boardCache.height = Math.ceil(LH * k);
  const bc = boardCache.getContext('2d');
  bc.scale(k, k);
  drawStatic(bc);
  dirty = true;
}

function setView() {
  const { dpr: d, sc, ox, oy } = view;
  if (view.portrait) ctx.setTransform(0, sc * d, -sc * d, 0, (ox + LH * sc) * d, oy * d);
  else ctx.setTransform(sc * d, 0, 0, sc * d, ox * d, oy * d);
}
function toLogical(clientX, clientY) {
  const r = cv.getBoundingClientRect();
  const X = clientX - r.left, Y = clientY - r.top, { sc, ox, oy } = view;
  return view.portrait ? { x: (Y - oy) / sc, y: LH - (X - ox) / sc } : { x: (X - ox) / sc, y: (Y - oy) / sc };
}
// текст и кубики рисуем «прямо» даже при повёрнутой доске
function upright(x, y, fn) {
  ctx.save(); ctx.translate(x, y);
  if (view.portrait) ctx.rotate(-Math.PI / 2);
  fn(); ctx.restore();
}

/* ================= статичная доска ================= */
function lcg(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

function roundRect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

function drawGol(c, cx, cy, r) {
  const oct = (rr) => { c.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; c.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } c.closePath(); };
  const dia = (x, y, w, h) => { c.beginPath(); c.moveTo(x, y - h); c.lineTo(x + w, y); c.lineTo(x, y + h); c.lineTo(x - w, y); c.closePath(); };
  c.save();
  oct(r); c.fillStyle = 'rgba(40,8,10,.55)'; c.fill(); c.lineWidth = 3; c.strokeStyle = 'rgba(232,215,178,.35)'; c.stroke();
  oct(r * 0.78); c.lineWidth = 1.5; c.strokeStyle = 'rgba(232,194,74,.3)'; c.stroke();
  const cols = ['rgba(232,215,178,.42)', 'rgba(30,37,34,.65)', 'rgba(217,142,43,.45)', 'rgba(30,37,34,.65)'];
  for (let q = 0; q < 4; q++) {
    const ax = q % 2 ? 1 : -1, ay = q < 2 ? -1 : 1;
    c.fillStyle = cols[q];
    dia(cx + ax * r * 0.36, cy + ay * r * 0.36, r * 0.2, r * 0.2); c.fill();
  }
  dia(cx, cy, r * 0.3, r * 0.42); c.fillStyle = 'rgba(142,30,30,.85)'; c.fill();
  c.lineWidth = 2; c.strokeStyle = 'rgba(232,215,178,.45)'; c.stroke();
  dia(cx, cy, r * 0.12, r * 0.17); c.fillStyle = 'rgba(232,215,178,.55)'; c.fill();
  c.restore();
}

function drawStatic(c) {
  const rnd = lcg(7);
  // рама из ореха
  roundRect(c, 0, 0, LW, LH, 22);
  let g = c.createLinearGradient(0, 0, LW, LH);
  g.addColorStop(0, '#6B3E24'); g.addColorStop(0.5, '#4E2B18'); g.addColorStop(1, '#3A2012');
  c.fillStyle = g; c.fill();
  c.save(); c.clip();
  for (let i = 0; i < 70; i++) {
    c.strokeStyle = `rgba(${rnd() < 0.5 ? '255,220,170' : '0,0,0'},${0.03 + rnd() * 0.05})`;
    c.lineWidth = 1 + rnd() * 2;
    const y = rnd() * LH;
    c.beginPath(); c.moveTo(0, y);
    c.bezierCurveTo(LW * 0.3, y + (rnd() - 0.5) * 40, LW * 0.7, y + (rnd() - 0.5) * 40, LW, y + (rnd() - 0.5) * 30);
    c.stroke();
  }
  c.restore();
  // ковровая кайма
  const bx = 8, bw = M - 12;
  roundRect(c, bx, bx, LW - 2 * bx, LH - 2 * bx, 16); c.fillStyle = '#7A1A1A'; c.fill();
  roundRect(c, bx + bw, bx + bw, LW - 2 * (bx + bw), LH - 2 * (bx + bw), 8); c.fillStyle = '#3A2012'; c.fill();
  const motif = (x, y, k) => {
    c.beginPath(); c.moveTo(x, y - 5); c.lineTo(x + 5, y); c.lineTo(x, y + 5); c.lineTo(x - 5, y); c.closePath();
    c.fillStyle = k % 2 ? '#E8D7B2' : '#1E2522'; c.fill();
  };
  const my = bx + bw / 2;
  let k = 0;
  for (let x = 30; x < LW - 24; x += 18) { motif(x, my, k); motif(x, LH - my, k + 1); k++; }
  for (let y = 36; y < LH - 30; y += 18) { motif(my, y, k); motif(LW - my, y, k + 1); k++; }

  // игровое поле (две половины)
  const halves = [[FX0, FX0 + 6 * PW], [FX0 + 6 * PW + BAR, FX1]];
  for (const [x0, x1] of halves) {
    g = c.createRadialGradient((x0 + x1) / 2, LH / 2, 20, (x0 + x1) / 2, LH / 2, LH * 0.7);
    g.addColorStop(0, '#7A1A1E'); g.addColorStop(1, '#4A0E12');
    c.fillStyle = g; c.fillRect(x0, M, x1 - x0, LH - 2 * M);
    // тонкая сетка «ворса»
    c.strokeStyle = 'rgba(0,0,0,.06)'; c.lineWidth = 1;
    for (let x = x0 + 6; x < x1; x += 6) { c.beginPath(); c.moveTo(x, M); c.lineTo(x, LH - M); c.stroke(); }
    drawGol(c, (x0 + x1) / 2, LH / 2, Math.min((x1 - x0) * 0.2, 54));
  }
  // пункты-треугольники
  for (let a = 0; a < 24; a++) {
    const gm = pointGeom(a), col = a < 12 ? 11 - a : a - 12;
    const light = (col + (a < 12 ? 0 : 1)) % 2 === 0;
    c.beginPath();
    c.moveTo(gm.x - PW / 2 + 3, gm.base); c.lineTo(gm.x + PW / 2 - 3, gm.base); c.lineTo(gm.x, gm.base + gm.dir * PH); c.closePath();
    g = c.createLinearGradient(0, gm.base, 0, gm.base + gm.dir * PH);
    if (light) { g.addColorStop(0, '#F1E3C0'); g.addColorStop(1, '#D9C397'); }
    else { g.addColorStop(0, '#26312C'); g.addColorStop(1, '#141B18'); }
    c.fillStyle = g; c.fill();
    c.lineWidth = 1.2; c.strokeStyle = 'rgba(232,194,74,.45)'; c.stroke();
    // узор у основания
    const oy = gm.base + gm.dir * 16;
    c.beginPath(); c.moveTo(gm.x, oy - 6); c.lineTo(gm.x + 6, oy); c.lineTo(gm.x, oy + 6); c.lineTo(gm.x - 6, oy); c.closePath();
    c.fillStyle = light ? '#8E1E1E' : '#D98E2B'; c.fill();
    c.beginPath(); c.arc(gm.x, gm.base + gm.dir * 34, 2.2, 0, Math.PI * 2);
    c.fillStyle = light ? 'rgba(30,37,34,.6)' : 'rgba(232,215,178,.5)'; c.fill();
  }
  // бар
  g = c.createLinearGradient(BARX - BAR / 2, 0, BARX + BAR / 2, 0);
  g.addColorStop(0, '#3A2012'); g.addColorStop(0.5, '#5E361F'); g.addColorStop(1, '#3A2012');
  c.fillStyle = g; c.fillRect(BARX - BAR / 2, M - 6, BAR, LH - 2 * M + 12);
  for (const y of [LH * 0.22, LH * 0.78]) {
    c.beginPath(); c.arc(BARX, y, 6, 0, Math.PI * 2);
    const gb = c.createRadialGradient(BARX - 2, y - 2, 1, BARX, y, 6); gb.addColorStop(0, '#FBE7A1'); gb.addColorStop(1, '#9C7A2C');
    c.fillStyle = gb; c.fill();
  }
  // лоток для выброшенных шашек
  roundRect(c, TX0, M, TRAY, LH - 2 * M, 10); c.fillStyle = '#24130B'; c.fill();
  c.lineWidth = 2; c.strokeStyle = 'rgba(0,0,0,.5)'; c.stroke();
  c.strokeStyle = 'rgba(232,194,74,.25)'; c.beginPath(); c.moveTo(TX0 + 10, LH / 2); c.lineTo(TX1 - 10, LH / 2); c.stroke();
  // тень внутрь поля
  c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 4;
  c.strokeRect(FX0, M, FX1 - FX0, LH - 2 * M);
}

/* ================= шашки, кубики ================= */
function drawChecker(x, y, pl, glow) {
  ctx.save();
  ctx.beginPath(); ctx.ellipse(x + 2, y + 4, R, R * 0.96, 0, 0, Math.PI * 2); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fill();
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 22; }
  const g = ctx.createRadialGradient(x - R * 0.35, y - R * 0.4, R * 0.1, x, y, R);
  if (pl === 0) { g.addColorStop(0, '#FFFBEE'); g.addColorStop(0.7, '#EDE0C2'); g.addColorStop(1, '#C9B68C'); }
  else { g.addColorStop(0, '#6E554A'); g.addColorStop(0.7, '#33241E'); g.addColorStop(1, '#170F0C'); }
  ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2; ctx.strokeStyle = pl === 0 ? '#B8913E' : '#9A6440'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, R * 0.62, 0, Math.PI * 2);
  ctx.lineWidth = 1.5; ctx.strokeStyle = pl === 0 ? 'rgba(160,120,50,.55)' : 'rgba(210,150,100,.4)'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, R * 0.18, 0, Math.PI * 2); ctx.fillStyle = pl === 0 ? 'rgba(142,30,30,.5)' : 'rgba(217,142,43,.45)'; ctx.fill();
  ctx.restore();
}

function label(x, y, text, pl) {
  upright(x, y, () => {
    ctx.font = '800 22px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = pl === 0 ? '#5A3A12' : '#F5E6C8'; ctx.fillText(text, 0, 1);
  });
}

const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
function drawDie(x, y, size, v, opts) {
  opts = opts || {};
  v = Math.min(6, Math.max(1, v | 0));
  upright(x, y, () => {
    ctx.rotate(opts.rot || 0);
    ctx.globalAlpha = opts.dim ? 0.35 : 1;
    ctx.fillStyle = 'rgba(0,0,0,.4)'; roundRect(ctx, -size / 2 + 3, -size / 2 + 5, size, size, size * 0.2); ctx.fill();
    const g = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
    g.addColorStop(0, '#FFFDF6'); g.addColorStop(1, '#E2D6BC');
    ctx.fillStyle = g; roundRect(ctx, -size / 2, -size / 2, size, size, size * 0.2); ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(90,60,20,.4)'; ctx.stroke();
    ctx.fillStyle = v === 1 ? '#B3261E' : '#1E1612';
    for (const [px, py] of PIPS[v]) { ctx.beginPath(); ctx.arc(px * size * 0.26, py * size * 0.26, size * (v === 1 ? 0.12 : 0.085), 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
  });
}

/* ================= звук ================= */
let AC = null;
function ac() {
  if (!settings.sound) return null;
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function noise(t, dur, vol, freq) {
  const len = Math.max(1, Math.floor(AC.sampleRate * dur));
  const b = AC.createBuffer(1, len, AC.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = AC.createBufferSource(); src.buffer = b;
  const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
  const g = AC.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(AC.destination); src.start(t);
}
function sndClick() {
  const a = ac(); if (!a) return;
  const t = a.currentTime, o = a.createOscillator(), g = a.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(240, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.08);
  g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.13);
  noise(t, 0.03, 0.18, 2600);
  if (navigator.vibrate) try { navigator.vibrate(8); } catch (e) { /* нет вибро */ }
}
function sndDice() {
  const a = ac(); if (!a) return;
  const t = a.currentTime;
  for (let i = 0; i < 7; i++) noise(t + i * 0.065 + Math.random() * 0.03, 0.035, 0.3 - i * 0.03, 1700 + Math.random() * 1600);
}
function sndWin() {
  const a = ac(); if (!a) return;
  const t = a.currentTime;
  [523, 659, 784, 1046].forEach((f, i) => {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.12); g.gain.exponentialRampToValueAtTime(0.18, t + i * 0.12 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.12 + 0.5);
    o.connect(g).connect(a.destination); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.55);
  });
}

/* ================= состояние партии ================= */
const G = {
  s: null, pl: 0, turn: null, phase: 'idle', busy: false,
  sel: null, targets: new Map(), sources: new Set(), hint: null,
  anims: [], rolling: null, rolloff: null, last: [], drag: null, down: null,
  names: ['Вы', 'Бот'], human: [true, false], token: 0,
};
let dirty = true;
const mode = () => G.s.mode;

function toast(text, ms) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), ms || 1800);
}

function show(id) {
  document.querySelectorAll('.scr').forEach(s => s.classList.toggle('on', s.id === id));
  if (id === 'game') requestAnimationFrame(resize);
}

function setupPlayers() {
  if (settings.vs === 'bot') { G.names = ['Вы', 'Бот']; G.human = [true, false]; }
  else { G.names = ['Белые', 'Чёрные']; G.human = [true, true]; }
  $('#nm0').textContent = G.names[0]; $('#nm1').textContent = G.names[1];
  $('#chip1').title = settings.vs === 'bot' ? 'Сложность: ' + { easy: 'лёгкий', medium: 'средний', hard: 'сильный' }[settings.level] : '';
}

function save() {
  if (!G.s || E.winner(G.s) >= 0) return;
  store.set('save', { mode: G.s.mode, vs: settings.vs, level: settings.level, pts: Array.from(G.s.pts),
    bar: G.s.bar, off: G.s.off, first: G.s.first, pl: G.pl });
}
function loadSave() {
  const d = store.get('save', null);
  if (!d || !Array.isArray(d.pts) || d.pts.length !== 24) return null;
  const s = E.newGame(d.mode === 'short' ? 'short' : 'long');
  s.pts = Int8Array.from(d.pts); s.bar = d.bar.slice(); s.off = d.off.slice(); s.first = d.first.slice();
  return { s, pl: d.pl ? 1 : 0, vs: d.vs, level: d.level };
}

function updateHud() {
  for (let pl = 0; pl < 2; pl++) {
    $('#chip' + pl).classList.toggle('active', G.phase !== 'over' && G.phase !== 'rolloff' && G.pl === pl);
    const off = G.s.off[pl], bar = G.s.bar[pl];
    $('#sub' + pl).textContent = `${E.pip(G.s, pl)} пипсов` + (off ? ` · ${off}/15` : '') + (bar ? ` · бар ${bar}` : '');
    $('#sub' + pl).title = `Осталось пройти ${E.pip(G.s, pl)} пунктов, выброшено ${off} из 15` + (bar ? `, на баре ${bar}` : '');
  }
  const main = $('#b-main'), undo = $('#b-undo'), hint = $('#g-hint');
  const human = G.human[G.pl];
  let text = '…', enabled = false, status = '';
  switch (G.phase) {
    case 'rolloff': status = 'Бросок на первый ход'; break;
    case 'await-roll': text = '🎲 Бросить кубики'; enabled = !G.busy; status = settings.vs === 'pvp' ? `Ходят ${G.names[G.pl].toLowerCase()}` : 'Ваш ход'; break;
    case 'rolling': text = 'Бросок…'; break;
    case 'moving':
      text = 'Ходы: ' + G.turn.dice.join(' · ');
      status = G.sel ? 'Выберите пункт — он подсвечен' : 'Нажмите на шашку';
      if (G.s.bar[G.pl] && mode() === 'short') status = 'Сначала введите шашку с бара';
      break;
    case 'confirm': text = 'Готово ✓'; enabled = true; status = 'Ход сделан'; break;
    case 'pass': text = 'Нет ходов'; status = 'Ход переходит сопернику'; break;
    case 'bot': text = 'Ход бота…'; status = 'Бот думает'; break;
    case 'over': text = 'Партия окончена'; break;
  }
  if (!human && G.phase !== 'over' && G.phase !== 'rolloff') { text = 'Ход бота…'; enabled = false; }
  main.textContent = text; main.disabled = !enabled;
  undo.disabled = !(human && G.turn && G.turn.undo.length && (G.phase === 'moving' || G.phase === 'confirm') && !G.busy);
  hint.disabled = !(human && G.phase === 'moving' && !G.busy);
  $('#status').textContent = status;
  dirty = true;
}

/* ---------- ход и анимации ---------- */
function topPos(pl, from) {
  if (from < 0) return barPos(pl, G.s.bar[pl] - 1);
  const a = E.absOf(mode(), pl, from), n = E.own(G.s, pl, from);
  return stackPos(a, n - 1, n);
}

async function animateMove(m, pl, fast) {
  const from = topPos(pl, m.from);
  const before = G.s;
  const after = E.applyMove(before, m, pl);
  const o = 1 - pl;
  const hit = after.bar[o] > before.bar[o];
  let to, hideKey;
  if (m.to >= 24) { to = offPos(pl, after.off[pl] - 1); hideKey = 'off' + pl; }
  else { const a = E.absOf(mode(), pl, m.to), n = E.own(after, pl, m.to); to = stackPos(a, n - 1, n); hideKey = 'p' + a; }
  const dur = (fast ? 200 : 280) * SPEED, t0 = performance.now();
  G.s = after;
  G.anims.push({ pl, from, to, hideKey, t0, dur });
  if (hit) {
    const a = E.absOf(mode(), pl, m.to);
    G.anims.push({ pl: o, from: stackPos(a, 0, 1), to: barPos(o, after.bar[o] - 1), hideKey: 'bar' + o, t0: t0 + dur * 0.6, dur });
  }
  dirty = true;
  await sleep(dur + (hit ? dur * 0.6 : 0) + 20);
  G.anims = G.anims.filter(x => performance.now() - x.t0 < x.dur);
  sndClick();
  updateHud();
}

function removeDie(dice, d) { const i = dice.indexOf(d); return dice.slice(0, i).concat(dice.slice(i + 1)); }

function legalNow() { return E.legalNext(G.s, G.pl, G.turn.dice, G.turn.memo); }

function refreshSources() {
  G.sources = new Set();
  if (G.phase !== 'moving') return;
  for (const m of legalNow()) G.sources.add(m.from < 0 ? 'bar' : 'p' + E.absOf(mode(), G.pl, m.from));
}

function computeTargets(srcKey) {
  const pl = G.pl, from = srcKey === 'bar' ? -1 : INV[mode()][pl][+srcKey.slice(1)];
  const res = new Map(), q = [{ s: G.s, dice: G.turn.dice, pos: from, moves: [] }];
  while (q.length) {
    const n = q.shift();
    for (const m of E.legalNext(n.s, pl, n.dice, G.turn.memo)) {
      if (m.from !== n.pos) continue;
      const moves = n.moves.concat([m]);
      const k = m.to >= 24 ? 'off' : 'p' + E.absOf(mode(), pl, m.to);
      if (!res.has(k)) res.set(k, moves);
      if (m.to < 24) q.push({ s: E.applyMove(n.s, m, pl), dice: removeDie(n.dice, m.d), pos: m.to, moves });
    }
  }
  return res;
}

function select(key) {
  G.sel = key; G.targets = key ? computeTargets(key) : new Map(); G.hint = null;
  updateHud();
}

async function playHuman(moves) {
  const token = G.token;
  G.busy = true; G.sel = null; G.targets = new Map(); G.hint = null; G.last = [];
  for (const m of moves) {
    if (token !== G.token) return;
    G.turn.undo.push({ s: G.s, dice: G.turn.dice });
    G.turn.dice = removeDie(G.turn.dice, m.d);
    await animateMove(m, G.pl);
  }
  if (token !== G.token) return;
  G.busy = false;
  if (E.winner(G.s) >= 0) { finishTurn(); return; }
  G.phase = legalNow().length ? 'moving' : 'confirm';
  refreshSources();
  updateHud();
}

function undo() {
  if (!G.turn || !G.turn.undo.length || G.busy) return;
  const u = G.turn.undo.pop();
  G.s = u.s; G.turn.dice = u.dice; G.sel = null; G.targets = new Map(); G.hint = null;
  G.phase = 'moving'; refreshSources(); updateHud();
}

async function rollDice(pl) {
  const token = G.token;
  G.phase = 'rolling'; updateHud();
  sndDice();
  G.rolling = { t0: performance.now(), faces: [die(), die()] };
  await sleep(650);
  if (token !== G.token) return null;
  const d1 = die(), d2 = die();
  G.rolling = null;
  const pre = G.s;
  const t = E.startTurn(G.s, pl, d1, d2);
  G.s = t.state;
  G.turn = { dice: t.dice.slice(), rolled: t.dice.slice(), memo: new Map(), undo: [], start: pre };
  dirty = true;
  return t;
}

async function humanRoll() {
  if (G.phase !== 'await-roll' || G.busy) return;
  ac();
  const t = await rollDice(G.pl);
  if (!t) return;
  if (!legalNow().length) {
    G.phase = 'pass'; updateHud();
    toast('Нет возможных ходов — ход переходит');
    const token = G.token;
    await sleep(1400);
    if (token === G.token && G.phase === 'pass') finishTurn();
    return;
  }
  G.phase = 'moving'; refreshSources(); updateHud();
}

async function botTurn() {
  const token = G.token;
  G.phase = 'bot'; updateHud();
  await sleep(450);
  if (token !== G.token) return;
  const t = await rollDice(G.pl);
  if (!t) return;
  G.phase = 'bot'; updateHud();
  await sleep(250);
  const seq = E.botChoose(G.s, G.pl, G.turn.dice, settings.level);
  if (!seq.length) { toast('У бота нет ходов'); await sleep(1100); }
  const marks = [];
  for (const m of seq) {
    if (token !== G.token) return;
    marks.push(m.from < 0 ? 'bar' : 'p' + E.absOf(mode(), G.pl, m.from), m.to >= 24 ? 'off' : 'p' + E.absOf(mode(), G.pl, m.to));
    G.turn.dice = removeDie(G.turn.dice, m.d);
    await animateMove(m, G.pl);
    await sleep(260);
  }
  if (token !== G.token) return;
  G.last = marks;
  await sleep(300);
  finishTurn();
}

function finishTurn() {
  G.s = E.endTurn(G.s, G.pl);
  G.turn = null; G.sel = null; G.targets = new Map(); G.sources = new Set(); G.hint = null;
  const w = E.winner(G.s);
  if (w >= 0) { gameOver(w); return; }
  beginTurn(1 - G.pl);
}

function beginTurn(pl) {
  G.pl = pl; G.turn = null;
  save();
  if (G.human[pl]) { G.phase = 'await-roll'; updateHud(); }
  else botTurn();
}

async function rolloff() {
  const token = G.token;
  G.phase = 'rolloff'; updateHud();
  let a, b;
  do {
    sndDice();
    G.rolloff = { t0: performance.now(), a: 0, b: 0 };
    await sleep(700);
    if (token !== G.token) return;
    a = die(); b = die();
    G.rolloff = { a, b };
    dirty = true;
    if (a === b) { toast(`${a} и ${b} — ничья, ещё раз`, 1100); await sleep(1200); }
  } while (a === b);
  const first = a > b ? 0 : 1;
  toast(`${G.names[0]}: ${a} · ${G.names[1]}: ${b} — первыми ${first === 0 && settings.vs === 'bot' ? 'ходите вы' : 'ходят ' + G.names[first].toLowerCase()}`, 1900);
  await sleep(1500);
  if (token !== G.token) return;
  G.rolloff = null;
  beginTurn(first);
}

function gameOver(w) {
  G.phase = 'over'; store.del('save'); updateHud();
  const pts = E.winPoints(G.s, w), mars = pts === 2;
  let title, icon, p;
  if (settings.vs === 'bot') {
    const st = store.get('stats', {}), k = G.s.mode + '.' + settings.level;
    st[k] = st[k] || { w: 0, l: 0 };
    if (w === 0) st[k].w++; else st[k].l++;
    store.set('stats', st);
    title = w === 0 ? 'Победа!' : 'Бот победил';
    icon = w === 0 ? '🏆' : '🎲';
    p = (mars ? (w === 0 ? 'Марс — двойная победа! ' : 'Марс — у вас не выброшено ни одной шашки. ') : '') + `Счёт против этого бота: ${st[k].w} : ${st[k].l}`;
  } else {
    title = `Победили ${G.names[w].toLowerCase()}`; icon = '🏆';
    p = mars ? 'Марс — двойная победа!' : 'Отличная партия';
  }
  if (w === 0 || settings.vs === 'pvp') sndWin();
  setTimeout(() => {
    $('#mr-icon').textContent = icon; $('#mr-t').textContent = title; $('#mr-p').textContent = p;
    $('#m-result').classList.add('on');
  }, 700);
}

function newMatch() {
  G.token++;
  setupPlayers();
  G.s = E.newGame(settings.mode);
  G.turn = null; G.sel = null; G.targets = new Map(); G.sources = new Set(); G.last = []; G.anims = []; G.busy = false; G.hint = null;
  store.del('save');
  show('game');
  rolloff();
}

function resumeMatch() {
  const d = loadSave();
  if (!d) { newMatch(); return; }
  G.token++;
  settings.vs = d.vs === 'pvp' ? 'pvp' : 'bot';
  if (['easy', 'medium', 'hard'].includes(d.level)) settings.level = d.level;
  settings.mode = d.s.mode; saveSettings();
  setupPlayers();
  G.s = d.s; G.turn = null; G.sel = null; G.targets = new Map(); G.last = []; G.anims = []; G.busy = false; G.hint = null;
  show('game');
  beginTurn(d.pl);
}

function hint() {
  if (G.phase !== 'moving' || G.busy || !G.human[G.pl]) return;
  const seq = E.botChoose(G.s, G.pl, G.turn.dice, 'hard');
  if (!seq.length) return;
  const m = seq[0];
  const src = m.from < 0 ? 'bar' : 'p' + E.absOf(mode(), G.pl, m.from);
  select(src);
  G.hint = m.to >= 24 ? 'off' : 'p' + E.absOf(mode(), G.pl, m.to);
  toast('Подсказка: подсвечен лучший ход', 1400);
  dirty = true;
}

/* ================= отрисовка кадра ================= */
function hiddenCount(key) { let n = 0; const now = performance.now(); for (const a of G.anims) if (a.hideKey === key && now - a.t0 < a.dur) n++; return n; }

function draw(now) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#170D0A'; ctx.fillRect(0, 0, cv.width, cv.height);
  if (!G.s || !boardCache) return;
  setView();
  ctx.drawImage(boardCache, 0, 0, LW, LH);
  const s = G.s, md = s.mode;
  const pulse = 0.5 + 0.5 * Math.sin(now / 220);

  // следы последнего хода соперника
  for (const k of G.last) {
    if (k[0] !== 'p') continue;
    const gm = pointGeom(+k.slice(1));
    ctx.beginPath(); ctx.arc(gm.x, gm.base + gm.dir * 6, 5, 0, Math.PI * 2); ctx.fillStyle = 'rgba(232,194,74,.85)'; ctx.fill();
  }

  // шашки на пунктах
  for (let a = 0; a < 24; a++) {
    const v = s.pts[a]; if (!v) continue;
    const pl = v > 0 ? 0 : 1, n = Math.abs(v) - hiddenCount('p' + a);
    const key = 'p' + a;
    for (let i = 0; i < n; i++) {
      const p = stackPos(a, i, n), top = i === n - 1;
      let glow = null;
      if (top && G.sel === key) glow = 'rgba(232,194,74,1)';
      else if (top && !G.sel && G.sources.has(key) && !G.busy) glow = `rgba(232,194,74,${0.35 + 0.4 * pulse})`;
      drawChecker(p.x, p.y, pl, glow);
    }
    if (n > 5) { const p = stackPos(a, n - 1, n); label(p.x, p.y, String(n), pl); }
  }
  // бар
  for (let pl = 0; pl < 2; pl++) {
    const n = s.bar[pl] - hiddenCount('bar' + pl);
    for (let i = 0; i < n; i++) {
      const p = barPos(pl, i), top = i === n - 1;
      let glow = null;
      if (top && pl === G.pl && G.sel === 'bar') glow = 'rgba(232,194,74,1)';
      else if (top && pl === G.pl && !G.sel && G.sources.has('bar')) glow = `rgba(232,194,74,${0.35 + 0.4 * pulse})`;
      drawChecker(p.x, p.y, pl, glow);
    }
  }
  // выброшенные
  for (let pl = 0; pl < 2; pl++) {
    const n = s.off[pl] - hiddenCount('off' + pl);
    for (let i = 0; i < n; i++) {
      const p = offPos(pl, i);
      ctx.fillStyle = pl === 0 ? '#EDE0C2' : '#33241E';
      roundRect(ctx, p.x - TRAY / 2 + 10, p.y - 4.5, TRAY - 20, 9, 3); ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = pl === 0 ? '#B8913E' : '#9A6440'; ctx.stroke();
    }
  }
  // цели хода
  for (const [k] of G.targets) {
    const isHint = G.hint === k;
    const col = isHint ? `rgba(232,194,74,${0.55 + 0.45 * pulse})` : `rgba(76,195,138,${0.45 + 0.4 * pulse})`;
    if (k === 'off') {
      ctx.fillStyle = isHint ? 'rgba(232,194,74,.25)' : 'rgba(76,195,138,.22)';
      roundRect(ctx, TX0 + 3, G.pl === 0 ? LH / 2 + 4 : M + 3, TRAY - 6, LH / 2 - M - 7, 8); ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.stroke();
      continue;
    }
    const a = +k.slice(1), v = s.pts[a], n = Math.abs(v);
    const own = (v > 0 && G.pl === 0) || (v < 0 && G.pl === 1);
    const p = stackPos(a, own ? n : 0, own ? n + 1 : 1);
    ctx.beginPath(); ctx.arc(p.x, p.y, R * 0.92, 0, Math.PI * 2);
    ctx.fillStyle = isHint ? 'rgba(232,194,74,.28)' : 'rgba(76,195,138,.25)'; ctx.fill();
    ctx.lineWidth = 3.5; ctx.strokeStyle = col; ctx.stroke();
  }
  // летящие шашки
  for (const a of G.anims) {
    const t = Math.max(0, Math.min(1, (now - a.t0) / a.dur));
    if (now < a.t0) continue;
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const x = a.from.x + (a.to.x - a.from.x) * e, y = a.from.y + (a.to.y - a.from.y) * e;
    const lift = Math.sin(Math.PI * t) * 26;
    drawChecker(x - lift * 0.3, y - lift * 0.4, a.pl, 'rgba(0,0,0,.4)');
  }
  // перетаскиваемая шашка
  if (G.drag && G.sel) drawChecker(G.drag.x, G.drag.y, G.pl, 'rgba(232,194,74,.9)');

  // кубики
  const rx = (colX(6) + colX(11)) / 2, lx = (colX(0) + colX(5)) / 2;
  const dcx = G.pl === 0 ? rx : lx;
  if (G.rolloff) {
    const ro = G.rolloff;
    const spin = ro.t0 !== undefined;
    drawDie(lx, LH / 2, 58, spin ? 1 + Math.floor(now / 70) % 6 : ro.a, { rot: spin ? Math.sin(now / 60) * 0.5 : 0 });
    drawDie(rx, LH / 2, 58, spin ? 1 + Math.floor(now / 80 + 3) % 6 : ro.b, { rot: spin ? Math.cos(now / 55) * 0.5 : 0 });
    upright(lx, LH / 2 + 52, () => { ctx.font = '700 18px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#F5EEDF'; ctx.fillText(G.names[0], 0, 0); });
    upright(rx, LH / 2 + 52, () => { ctx.font = '700 18px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#F5EEDF'; ctx.fillText(G.names[1], 0, 0); });
  } else if (G.rolling) {
    const k = Math.max(0, now - G.rolling.t0);
    drawDie(dcx - 34, LH / 2 + Math.sin(k / 50) * 6, 56, 1 + Math.floor(k / 60) % 6, { rot: k / 90 });
    drawDie(dcx + 34, LH / 2 + Math.cos(k / 45) * 6, 56, 1 + Math.floor(k / 75 + 2) % 6, { rot: -k / 80 });
  } else if (G.turn) {
    const rolled = G.turn.rolled, left = G.turn.dice.slice();
    const size = rolled.length > 2 ? 44 : 56, gap = size + 12;
    const x0 = dcx - (rolled.length - 1) * gap / 2;
    rolled.forEach((v, i) => {
      // кубик тусклый, если этот номинал уже сыгран (с конца — сыгранные тускнеют справа)
      const used = left.indexOf(v) < 0;
      if (!used) left.splice(left.indexOf(v), 1);
      drawDie(x0 + i * gap, LH / 2, size, v, { dim: used });
    });
  }
}

function frame(now) {
  const active = dirty || G.anims.length || G.rolling || (G.rolloff && G.rolloff.t0 !== undefined) || G.drag
    || G.targets.size || (G.sources.size && !G.sel);
  if (active && $('#game').classList.contains('on')) { draw(now); dirty = false; }
  requestAnimationFrame(frame);
}

/* ================= ввод на доске ================= */
cv.addEventListener('pointerdown', e => {
  ac();
  const p = toLogical(e.clientX, e.clientY), k = hitTest(p.x, p.y);
  G.down = { x: p.x, y: p.y, k, wasSel: G.sel, moved: false };
  if (G.phase === 'await-roll' && G.human[G.pl]) return;
  if (G.phase !== 'moving' || G.busy || !G.human[G.pl]) return;
  // подсвеченная цель важнее выделения: касание по своему пункту-цели делает ход, а не выбирает его
  if (k && G.sources.has(k) && G.sel !== k && !(G.sel && G.targets.has(k))) select(k);
  try { cv.setPointerCapture(e.pointerId); } catch (err) { /* без захвата */ }
});
cv.addEventListener('pointermove', e => {
  if (!G.down || !G.sel || G.phase !== 'moving') return;
  const p = toLogical(e.clientX, e.clientY);
  if (!G.down.moved && Math.hypot(p.x - G.down.x, p.y - G.down.y) > 12 && G.down.k === G.sel) G.down.moved = true;
  if (G.down.moved) { G.drag = p; dirty = true; }
});
cv.addEventListener('pointerup', e => {
  const d = G.down; G.down = null;
  if (!d) return;
  const p = toLogical(e.clientX, e.clientY), k = hitTest(p.x, p.y);
  const wasDrag = !!G.drag; G.drag = null; dirty = true;
  if (G.phase === 'await-roll' && G.human[G.pl] && !G.busy) { humanRoll(); return; }
  if (G.phase !== 'moving' || G.busy || !G.human[G.pl]) return;
  if (G.sel && G.targets.has(k)) { playHuman(G.targets.get(k)); return; }
  if (wasDrag) return;
  if (k && G.sources.has(k)) { if (d.wasSel === k) select(null); return; }
  select(null);
});
cv.addEventListener('pointercancel', () => { G.down = null; G.drag = null; dirty = true; });

/* ================= кнопки ================= */
const inHost = window.parent !== window || !!window.YardamHost;
if (inHost) $('#b-exit').hidden = false;
function exitToApp() {
  try { if (window.YardamHost && window.YardamHost.postMessage) window.YardamHost.postMessage('exit'); } catch (e) { /* нет канала */ }
  try { window.parent.postMessage({ source: 'yardam-game', game: 'nardy', type: 'exit' }, '*'); } catch (e) { /* нет родителя */ }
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
  $('#f-level').style.display = settings.vs === 'bot' ? '' : 'none';
  $('#mode-hint').textContent = settings.mode === 'long'
    ? 'Все шашки на голове, бить нельзя — популярный вариант в Туркменистане'
    : 'Классическая расстановка, блоты можно бить';
  $('#b-sound').textContent = 'Звук: ' + (settings.sound ? 'вкл' : 'выкл');
  const sv = loadSave();
  $('#b-resume').hidden = !sv;
  $('#b-new').classList.toggle('primary', !sv);
  const st = store.get('stats', {}), k = settings.mode + '.' + settings.level, r = st[k];
  $('#stats').textContent = settings.vs === 'bot' && r ? `Против этого бота: ${r.w} побед, ${r.l} поражений` : '';
}
segInit('#o-mode', 'mode', refreshTitle);
segInit('#o-vs', 'vs', refreshTitle);
segInit('#o-level', 'level', refreshTitle);
refreshTitle();

$('#b-new').onclick = newMatch;
$('#b-resume').onclick = resumeMatch;
$('#b-rules').onclick = () => show('scr-rules');
$('#r-back').onclick = () => show('scr-title');
$('#b-sound').onclick = () => { settings.sound = !settings.sound; saveSettings(); refreshTitle(); };
$('#b-exit').onclick = exitToApp;

$('#b-main').onclick = () => {
  if (G.phase === 'await-roll') humanRoll();
  else if (G.phase === 'confirm' && G.human[G.pl] && !G.busy) finishTurn();
};
$('#b-undo').onclick = undo;
$('#g-hint').onclick = hint;
$('#g-menu').onclick = () => { save(); $('#m-pause').classList.add('on'); };
$('#mp-resume').onclick = () => $('#m-pause').classList.remove('on');
$('#mp-new').onclick = () => { $('#m-pause').classList.remove('on'); newMatch(); };
$('#mp-menu').onclick = () => {
  $('#m-pause').classList.remove('on');
  // незавершённый ход не сохраняем: партия продолжится с броска текущего игрока
  G.token++; G.busy = false; G.rolling = null; G.rolloff = null;
  if (G.turn) G.s = G.turn.start;
  G.turn = null; G.anims = []; G.sel = null; G.targets = new Map(); G.sources = new Set();
  if (G.phase !== 'over' && G.phase !== 'rolloff') save();
  refreshTitle(); show('scr-title');
};
$('#mr-again').onclick = () => { $('#m-result').classList.remove('on'); newMatch(); };
$('#mr-menu').onclick = () => { $('#m-result').classList.remove('on'); refreshTitle(); show('scr-title'); };

document.addEventListener('keydown', e => {
  if (!$('#game').classList.contains('on')) return;
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); $('#b-main').click(); }
  else if ((e.key === 'z' || e.key === 'Backspace') && !$('#b-undo').disabled) undo();
  else if (e.key === 'Escape') select(null);
});

window.addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe($('#board-wrap'));
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
requestAnimationFrame(frame);

if (/[?&]test\b/.test(location.search)) {
  const toClient = (x, y) => {
    const r = cv.getBoundingClientRect(), { sc, ox, oy } = view;
    return view.portrait ? { x: r.left + ox + (LH - y) * sc, y: r.top + oy + x * sc } : { x: r.left + ox + x * sc, y: r.top + oy + y * sc };
  };
  window.__nardy = { G, E, settings, newMatch, humanRoll, finishTurn, playHuman, computeTargets, select, undo, stackPos, toClient, INV, offPos };
}
