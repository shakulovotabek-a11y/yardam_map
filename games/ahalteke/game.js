/* Ahalteke — интерфейс: меню, карьера, отрисовка ипподрома и коней, управление, звук. */
'use strict';
const E = window.AhaltekeEngine;
const $ = s => document.querySelector(s);
const TEST = /[?&]test\b/.test(location.search);
const FAST = TEST && /[?&]fast\b/.test(location.search);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ================= хранилище ================= */
function load(key, def) { try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? def : v; } catch (e) { return def; } }
function store(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* недоступно */ } }
const settings = Object.assign({ horse: 'altyn', D: '1600', level: 'medium', sound: true }, load('ahalteke.settings', {}));
const saveSettings = () => store('ahalteke.settings', settings);
const stats = Object.assign({ races: 0, wins: 0, best: {} }, load('ahalteke.stats', {}));
let career = load('ahalteke.career', null);
const saveCareer = () => store('ahalteke.career', career);

/* ================= звук ================= */
let AC = null, noiseBuf = null, crowd = null;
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
function noise() {
  const a = ac(); if (!a) return null;
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}
function thump(vol, delay) {
  const a = ac(); if (!a) return;
  const t = a.currentTime + (delay || 0), src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = noise(); f.type = 'lowpass'; f.frequency.value = 380;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  src.connect(f).connect(g).connect(a.destination); src.start(t, Math.random()); src.stop(t + 0.09);
  tone(95, 60, 0.07, vol * 0.5, 'sine', delay);
}
function crowdStart() {
  const a = ac(); if (!a || crowd) return;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = noise(); src.loop = true; f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.6;
  g.gain.value = 0.0001; src.connect(f).connect(g).connect(a.destination); src.start();
  crowd = { src, g };
}
function crowdLevel(v) { if (crowd && AC) crowd.g.gain.setTargetAtTime(Math.max(0.0001, v), AC.currentTime, 0.25); }
function crowdStop() { if (crowd) { try { crowd.src.stop(); } catch (e) { /* уже */ } crowd = null; } }
const snd = {
  beep: hi => tone(hi ? 1320 : 880, hi ? 1320 : 880, hi ? 0.5 : 0.18, 0.12, 'square'),
  bell: () => [0, 0.12, 0.24].forEach(d => tone(1568, 1560, 0.25, 0.08, 'triangle', d)),
  whip: () => { const a = ac(); if (!a) return; tone(2400, 500, 0.06, 0.08, 'sawtooth'); },
  bump: () => tone(160, 110, 0.1, 0.08, 'square'),
  click: () => tone(700, 700, 0.04, 0.05, 'triangle'),
  coin: () => { tone(1320, 1320, 0.08, 0.07, 'triangle'); tone(1760, 1760, 0.12, 0.05, 'triangle', 0.05); },
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, f, 0.4, 0.12, 'triangle', i * 0.11)),
  lose: () => [440, 392, 349].forEach((f, i) => tone(f, f, 0.3, 0.1, 'triangle', i * 0.15)),
};

/* ================= кони: масть и рисунок ================= */
const COATS = {
  golden: { base: '#C9963A', hi: '#F6D683', lo: '#8A5E1E', mane: '#A47528', legs: null },
  black: { base: '#24201F', hi: '#646474', lo: '#0E0C0C', mane: '#0E0C0C', legs: null },
  cremello: { base: '#E5D6B5', hi: '#FFF8EA', lo: '#B9A684', mane: '#F4ECD9', legs: null },
  bay: { base: '#8B4A22', hi: '#CF8B52', lo: '#552B12', mane: '#17100D', legs: '#1E1511' },
  gray: { base: '#A8AAAE', hi: '#EDEFF1', lo: '#6C6F74', mane: '#DADBDD', legs: '#8A8C90' },
  chestnut: { base: '#A4532A', hi: '#E1935C', lo: '#6A3013', mane: '#8A3E1A', legs: null },
  buckskin: { base: '#C9A262', hi: '#F1D9A2', lo: '#8C6A33', mane: '#17100D', legs: '#1E1511' },
};
const SILKS = [
  { a: '#1F8A4C', b: '#FFFFFF' }, { a: '#C2412D', b: '#F2D04A' }, { a: '#2C5DA8', b: '#FFFFFF' },
  { a: '#F2C230', b: '#20180F' }, { a: '#7A3E9D', b: '#F7E7FF' }, { a: '#E07A1F', b: '#1D1D1D' },
];

// Рисует коня в профиль (смотрит вправо). (x, y) — земля под конём, s — пикселей на метр.
function drawHorse(c, x, y, s, o) {
  const P = COATS[o.coat] || COATS.golden;
  const g = clamp(o.gait == null ? 1 : o.gait, 0, 1);
  const ph = o.phase || 0;
  const w = TAU * ph;
  const bob = -g * 0.07 * Math.max(0, Math.sin(w + 0.6)) + 0.02 * g;
  const pitch = g * 0.045 * Math.sin(w + 2.2);
  c.save();
  c.translate(x, y); c.scale(s, s);
  // тень
  c.fillStyle = 'rgba(40,25,10,.22)';
  c.beginPath(); c.ellipse(0.05, 0.02, 1.15, 0.11, 0, 0, TAU); c.fill();
  c.translate(0, bob);
  c.rotate(pitch);
  c.lineCap = 'round'; c.lineJoin = 'round';
  // ноги: [плечо/бедро x, y, сдвиг фазы, передняя?]
  const legCol = P.legs || P.base;
  const leg = (hx, hy, off, fore, far) => {
    const a = w + off * TAU;
    const sw = Math.sin(a);
    const a1 = g * (fore ? 0.62 : 0.5) * sw + (fore ? 0.05 : -0.08);
    const lift = Math.max(0, Math.cos(a));
    const bend = g * lift * (fore ? 1.5 : 1.0);
    const a2 = fore ? a1 - bend : a1 + bend * 0.9 - 0.15 * g;
    const L1 = fore ? 0.5 : 0.52, L2 = 0.55;
    const kx = hx + Math.sin(a1) * L1, ky = hy + Math.cos(a1) * L1;
    const fx = kx + Math.sin(a2) * L2, fy = ky + Math.cos(a2) * L2;
    c.fillStyle = far ? shade(P.base, -0.28) : P.base;
    taper(c, hx, hy - 0.12, kx, ky, fore ? 0.13 : 0.17, 0.055);
    c.fillStyle = far ? shade(legCol, -0.32) : (P.legs || shade(P.base, -0.06));
    taper(c, kx, ky, fx, fy, 0.05, 0.035);
    c.fillStyle = '#2B2520';
    c.beginPath(); c.ellipse(fx + 0.02, fy + 0.02, 0.06, 0.045, a2, 0, TAU); c.fill();
  };
  // дальние ноги — темнее
  leg(0.52, -1.08, 0.36, true, true);
  leg(-0.58, -1.12, 0.08, false, true);
  // хвост
  const tw = Math.sin(w * 0.5 + 1) * 0.08 * g + (o.wind || 0);
  c.fillStyle = P.mane;
  c.beginPath();
  c.moveTo(-0.8, -1.42);
  c.quadraticCurveTo(-1.25 - g * 0.15, -1.38 + tw, -1.55 - g * 0.2, -0.95 + tw * 2 - g * 0.15);
  c.quadraticCurveTo(-1.2, -1.05 + tw, -0.78, -1.28);
  c.closePath(); c.fill();
  // тело
  const grad = c.createLinearGradient(0, -1.6, 0, -0.95);
  grad.addColorStop(0, P.hi); grad.addColorStop(0.42, P.base); grad.addColorStop(1, P.lo);
  c.fillStyle = grad;
  c.beginPath();
  c.moveTo(0.84, -1.22);
  c.bezierCurveTo(0.86, -1.0, 0.5, -0.98, 0.1, -1.0);
  c.bezierCurveTo(-0.3, -1.0, -0.6, -0.98, -0.78, -1.12);
  c.bezierCurveTo(-0.92, -1.25, -0.88, -1.48, -0.66, -1.52);
  c.bezierCurveTo(-0.4, -1.55, -0.2, -1.43, 0.05, -1.44);
  c.bezierCurveTo(0.25, -1.45, 0.35, -1.56, 0.45, -1.56);
  c.closePath(); c.fill();
  // шея и голова
  const nx = g * 0.12;
  c.beginPath();
  c.moveTo(0.36, -1.55);
  c.quadraticCurveTo(0.85 + nx * 0.5, -1.75, 1.22 + nx, -2.02 + nx * 0.6);
  c.lineTo(1.36 + nx, -1.94 + nx * 0.6);
  c.quadraticCurveTo(1.12 + nx, -1.62, 0.88, -1.12);
  c.closePath(); c.fill();
  const hx = 1.22 + nx, hy = -2.02 + nx * 0.6;
  c.save(); c.translate(hx, hy); c.rotate(0.12 * g + Math.sin(w) * 0.04 * g);
  c.fillStyle = P.base;
  c.beginPath();
  c.moveTo(0, 0); c.lineTo(0.16, -0.02);
  c.quadraticCurveTo(0.35, 0.08, 0.5, 0.3);
  c.quadraticCurveTo(0.52, 0.4, 0.43, 0.41);
  c.quadraticCurveTo(0.25, 0.32, 0.12, 0.26);
  c.quadraticCurveTo(-0.02, 0.2, -0.04, 0.1);
  c.closePath(); c.fill();
  c.fillStyle = shade(P.base, -0.25);
  c.beginPath(); c.moveTo(0.02, -0.02); c.lineTo(0.0, -0.15); c.lineTo(0.09, -0.02); c.closePath(); c.fill();
  c.fillStyle = '#16110D'; c.beginPath(); c.arc(0.19, 0.08, 0.028, 0, TAU); c.fill();
  c.restore();
  // грива
  c.strokeStyle = P.mane; c.lineWidth = 0.05;
  for (let i = 0; i < 7; i++) {
    const f = i / 6, mx = 0.42 + (hx - 0.42) * f, my = -1.58 + (hy + 0.02 + 1.58) * f - 0.02;
    const fl = Math.sin(w * 0.5 + i) * 0.05 * g;
    c.beginPath(); c.moveTo(mx, my); c.quadraticCurveTo(mx - 0.1, my - 0.03 + fl, mx - 0.2 - g * 0.06, my + 0.04 + fl); c.stroke();
  }
  // металлический блеск ахалтекинца
  c.globalAlpha = 0.32; c.fillStyle = '#FFFFFF';
  c.beginPath(); c.ellipse(-0.05, -1.4, 0.55, 0.05, -0.02, 0, TAU); c.fill();
  c.beginPath(); c.ellipse(0.72, -1.55, 0.18, 0.035, -0.7, 0, TAU); c.fill();
  c.globalAlpha = 1;
  // ближние ноги
  leg(0.6, -1.06, 0.46, true, false);
  leg(-0.5, -1.1, 0.0, false, false);
  // попона с номером и жокей
  if (o.silks) {
    const S = o.silks;
    c.fillStyle = '#FBF8F2';
    rr(c, -0.36, -1.5, 0.44, 0.3, 0.05); c.fill();
    if (o.num) {
      c.save(); c.scale(0.01, 0.01);
      c.fillStyle = '#1A1A1A'; c.font = '800 23px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(o.num), -14, -134);
      c.restore();
    }
    const crouch = o.urge ? 0.05 : 0;
    // нога жокея
    c.strokeStyle = '#F3F0EA'; c.lineWidth = 0.1;
    c.beginPath(); c.moveTo(0.02, -1.78 + crouch); c.lineTo(0.36, -1.66 + crouch); c.lineTo(0.22, -1.42); c.stroke();
    c.fillStyle = '#1A1512'; c.beginPath(); c.ellipse(0.24, -1.4, 0.08, 0.04, 0, 0, TAU); c.fill();
    // корпус
    c.strokeStyle = S.a; c.lineWidth = 0.2;
    c.beginPath(); c.moveTo(0.02, -1.8 + crouch); c.lineTo(0.5, -1.96 + crouch * 1.5); c.stroke();
    c.strokeStyle = S.b; c.lineWidth = 0.06;
    c.beginPath(); c.moveTo(0.18, -1.86 + crouch); c.lineTo(0.36, -1.92 + crouch * 1.3); c.stroke();
    // голова и шлем
    const jx = 0.66, jy = -2.02 + crouch * 1.5;
    c.fillStyle = '#C99A72'; c.beginPath(); c.arc(jx, jy + 0.02, 0.09, 0, TAU); c.fill();
    c.fillStyle = S.a; c.beginPath(); c.arc(jx, jy - 0.01, 0.1, Math.PI, 0); c.fill();
    c.fillRect(jx, jy - 0.02, 0.15, 0.03);
    c.fillStyle = S.b; c.fillRect(jx - 0.02, jy - 0.1, 0.04, 0.09);
    // руки к поводу; при посыле — работа рук, при плети — замах
    const pump = o.urge ? Math.sin(w * 2) * 0.06 : 0;
    c.strokeStyle = S.a; c.lineWidth = 0.08;
    c.beginPath(); c.moveTo(0.46, -1.94 + crouch); c.lineTo(0.72 + pump, -1.78); c.lineTo(0.98 + pump, -1.74); c.stroke();
    c.strokeStyle = 'rgba(40,25,15,.8)'; c.lineWidth = 0.02;
    c.beginPath(); c.moveTo(0.98 + pump, -1.74); c.lineTo(hx + 0.4, hy + 0.36); c.stroke();
    if (o.whipT > 0) {
      const k = Math.sin(o.whipT * 9);
      c.strokeStyle = S.a; c.lineWidth = 0.08;
      c.beginPath(); c.moveTo(0.4, -1.92 + crouch); c.lineTo(0.18, -2.18 - k * 0.06); c.stroke();
      c.strokeStyle = '#2A1C10'; c.lineWidth = 0.025;
      c.beginPath(); c.moveTo(0.18, -2.18 - k * 0.06); c.lineTo(-0.3 + k * 0.15, -1.95 - k * 0.25); c.stroke();
    }
  }
  c.restore();
}
// сегмент ноги: трапеция от толщины w1 к w2
function taper(c, x1, y1, x2, y2, w1, w2) {
  const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  c.beginPath();
  c.moveTo(x1 + nx * w1, y1 + ny * w1); c.lineTo(x2 + nx * w2, y2 + ny * w2);
  c.arc(x2, y2, w2, Math.atan2(ny, nx), Math.atan2(ny, nx) + Math.PI);
  c.lineTo(x1 - nx * w1, y1 - ny * w1);
  c.arc(x1, y1, w1, Math.atan2(-ny, -nx), Math.atan2(-ny, -nx) + Math.PI);
  c.closePath(); c.fill();
}
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = v => Math.round(clamp(k < 0 ? v * (1 + k) : v + (255 - v) * k, 0, 255));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

/* ================= меню ================= */
function show(id) {
  for (const x of document.querySelectorAll('.scr')) x.classList.toggle('on', x.id === 'scr-' + id);
  if (id === 'title') refreshTitle();
  if (id === 'quick') buildQuick();
  if (id === 'career') buildCareer();
}
function toast(text, ms) {
  const t = $('#toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), ms || 1800);
}
function openModal(id) { $('#' + id).classList.add('on'); const b = $('#' + id + ' .btn.primary'); if (b) b.focus({ preventScroll: true }); }
function closeModal(id) { $('#' + id).classList.remove('on'); }
const pct = (v, a, b) => Math.round(clamp((v - a) / (b - a), 0.08, 1) * 100) + '%';

function horseCards(box, selected, onPick, up) {
  box.innerHTML = '';
  for (const h of E.HORSES) {
    const b = document.createElement('button');
    b.className = 'horse'; b.setAttribute('aria-pressed', String(h.id === selected));
    const u = up || { speed: 0, stamina: 0, accel: 0 };
    b.innerHTML = `<canvas width="300" height="156" aria-hidden="true"></canvas><b>${h.name}</b><small>${h.note}</small>
      <div class="st"><span>Скорость</span><i style="--w:${pct(h.speed * (1 + 0.006 * u.speed), 61.6, 64.6)}"></i>
      <span>Выносл.</span><i style="--w:${pct(h.stamina * (1 + 0.05 * u.stamina), 0.7, 1.4)}"></i>
      <span>Разгон</span><i style="--w:${pct(h.accel * (1 + 0.08 * u.accel), 0.6, 1.6)}"></i></div>`;
    const cvs = b.querySelector('canvas'), c = cvs.getContext('2d');
    drawHorse(c, 128, 146, 54, { coat: h.coat, gait: 0.55, phase: 0.15 });
    b.onclick = () => { ac(); snd.click(); onPick(h.id); };
    box.appendChild(b);
  }
}
const segSyncs = [];
function segInit(id, key, onChange) {
  const el = $(id);
  const sync = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === settings[key])));
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; settings[key] = b.dataset.v; saveSettings(); sync(); if (onChange) onChange(); });
  sync(); segSyncs.push(sync);
}
function refreshTitle() {
  $('#b-sound').textContent = 'Звук: ' + (settings.sound ? 'вкл' : 'выкл');
  const parts = [];
  if (stats.races) parts.push(`Забегов: ${stats.races}, побед: ${stats.wins}`);
  const best = Object.entries(stats.best).map(([d, t]) => `${d} м — ${E.fmtTime(t)}`);
  if (best.length) parts.push('Рекорды: ' + best.join(', '));
  if (career && career.horse) { const won = Object.values(career.medals || {}).filter(p => p === 1).length; parts.push(`Карьера: ${won} из ${E.CUPS.length} кубков`); }
  $('#stats').innerHTML = parts.map(x => `<div>${x}</div>`).join('');
  $('#b-career').textContent = career && career.horse ? 'Карьера — продолжить' : 'Карьера';
}
const LEVEL_HINT = { easy: 'Жокеи часто ошибаются со временем рывка.', medium: 'Жокеи держат ровный ход и рвутся к финишу вовремя.', hard: 'Сильные кони, точный расчёт сил, обгоны и плеть на финише.', pro: 'Лучшие кони ипподрома. Без тренировок их не обойти.' };
function buildQuick() {
  horseCards($('#q-horses'), settings.horse, id => { settings.horse = id; saveSettings(); buildQuick(); });
  segSyncs.forEach(f => f());
  const b = stats.best[settings.D];
  $('#q-best').textContent = LEVEL_HINT[settings.level] + (b ? ` Ваш рекорд на ${settings.D} м: ${E.fmtTime(b)}.` : '');
}
function newCareer(horse) { career = { horse, money: 0, up: { speed: 0, stamina: 0, accel: 0 }, medals: {}, sel: 0 }; saveCareer(); }
let pickHorse = 'altyn';
function buildCareer() {
  const has = career && career.horse;
  $('#c-pick').hidden = !!has; $('#c-main').hidden = !has;
  $('#c-money').textContent = has ? `${career.money} 💰` : '';
  if (!has) {
    $('#c-title').textContent = 'Новая карьера';
    horseCards($('#c-horses'), pickHorse, id => { pickHorse = id; buildCareer(); });
    return;
  }
  const H = E.HORSES.find(h => h.id === career.horse);
  $('#c-title').textContent = H.name;
  const UPS = [['speed', 'Скорость', 'Резвые галопы по утрам'], ['stamina', 'Выносливость', 'Долгие проездки по пескам'], ['accel', 'Разгон', 'Старты из боксов']];
  const box = $('#c-ups'); box.innerHTML = '';
  for (const [k, name, sub] of UPS) {
    const lvl = career.up[k], cost = E.upgradeCost(lvl), max = lvl >= E.MAX_UP;
    const row = document.createElement('div'); row.className = 'up';
    row.innerHTML = `<div class="nm">${name}<small>${sub}</small><div class="pips">${[...Array(E.MAX_UP)].map((_, i) => `<span class="${i < lvl ? 'on' : ''}"></span>`).join('')}</div></div>
      <button class="btn gold" ${max || career.money < cost ? 'disabled' : ''}>${max ? 'Максимум' : cost + ' 💰'}</button>`;
    row.querySelector('button').onclick = () => {
      if (career.money < cost || max) return;
      career.money -= cost; career.up[k]++; saveCareer(); snd.coin(); toast(`${name}: уровень ${career.up[k]}`); buildCareer();
    };
    box.appendChild(row);
  }
  const cups = $('#c-cups'); cups.innerHTML = '';
  const open = cupsOpen();
  if (career.sel >= open) career.sel = open - 1;
  E.CUPS.forEach((cp, i) => {
    const b = document.createElement('button');
    b.className = 'cup'; b.disabled = i >= open; b.setAttribute('aria-pressed', String(i === career.sel));
    const m = career.medals[cp.id];
    b.innerHTML = `<span class="medal">${m === 1 ? '🥇' : m === 2 ? '🥈' : m === 3 ? '🥉' : i >= open ? '🔒' : '🏁'}</span>
      <span class="nm">${cp.name}<small>${cp.D} м · ${{ easy: 'лёгкие', medium: 'средние', hard: 'сильные', pro: 'мастера' }[cp.level]} соперники${m ? ` · лучшее место ${m}` : ''}</small></span><span class="pz">${cp.prize} 💰</span>`;
    b.onclick = () => { career.sel = i; saveCareer(); buildCareer(); };
    cups.appendChild(b);
  });
  $('#c-go').textContent = 'На старт: ' + E.CUPS[career.sel].name;
  const selBtn = cups.children[career.sel];
  if (selBtn && selBtn.scrollIntoView) selBtn.scrollIntoView({ block: 'center' });
}
function cupsOpen() { let n = 1; for (const cp of E.CUPS) { const m = career.medals[cp.id]; if (m && m <= 3) n++; else break; } return Math.min(n, E.CUPS.length); }

/* ================= забег ================= */
const cv = $('#cv'), ctx = cv.getContext('2d');
const V = {};
const R = { r: null, mode: null, cup: null, paused: false, cam: 0, dust: [], lastPhase: 0, msgs: {}, leader: -1, endT: 0, shown: false, raf: 0 };
let dpr = 1;
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  V.W = w; V.H = h;
  const land = w > h;
  V.horizon = h * (land ? 0.3 : 0.34);
  V.y0 = h * (land ? 0.44 : 0.47);
  V.y1 = h * (land ? 0.9 : 0.74);
  V.ppm = clamp(Math.min(w / (land ? 26 : 15), (V.y1 - V.y0) / 3.2), 14, 46);
  V.px = w * (land ? 0.4 : 0.42);
}
const laneY = l => V.y0 + (l + 0.5) / 6 * (V.y1 - V.y0);
const laneS = l => 0.78 + 0.22 * (l / 5);
const sx = (dist, l) => V.px + (dist - R.cam) * V.ppm * laneS(l);
function hash(n) { n = Math.imul(n ^ 0x9E3779B9, 0x85EBCA6B); n ^= n >>> 13; n = Math.imul(n, 0xC2B2AE35); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }

const SKY = [
  ['#F7C98B', '#F3E2C2', '#BFD6DE'],  // утро
  ['#7FB6D8', '#BFDCEA', '#E8F1F2'],  // день
  ['#E59A5C', '#F1C48C', '#F6E2C0'],  // вечер
];
function drawScene() {
  const r = R.r, c = ctx, W = V.W, H = V.H;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sky = SKY[R.sky || 0];
  let g = c.createLinearGradient(0, 0, 0, V.horizon);
  g.addColorStop(0, sky[0]); g.addColorStop(0.7, sky[1]); g.addColorStop(1, sky[2]);
  c.fillStyle = g; c.fillRect(0, 0, W, V.horizon + 1);
  // солнце
  c.fillStyle = 'rgba(255,244,214,.8)'; c.beginPath(); c.arc(W * 0.78, V.horizon * 0.38, Math.min(W, H) * 0.05, 0, TAU); c.fill();
  // горы Копетдага (дальний план)
  const m0 = R.cam * V.ppm * 0.03;
  for (const [k, col, amp, base] of [[0.004, '#A9A3B5', 0.55, 0.72], [0.007, '#8F8AA0', 0.4, 0.88]]) {
    c.fillStyle = col; c.beginPath(); c.moveTo(0, V.horizon);
    for (let x = 0; x <= W + 8; x += 8) {
      const X = x + m0 * (k === 0.004 ? 0.6 : 1);
      const hgt = (Math.sin(X * k) * 0.5 + Math.sin(X * k * 2.3 + 1.7) * 0.3 + Math.sin(X * k * 5.1 + 0.4) * 0.12 + 1) * amp;
      c.lineTo(x, V.horizon * base - hgt * V.horizon * 0.28 + V.horizon * 0.12);
    }
    c.lineTo(W, V.horizon); c.closePath(); c.fill();
  }
  // поле внутри овала
  g = c.createLinearGradient(0, V.horizon, 0, V.y0);
  g.addColorStop(0, '#9FB46A'); g.addColorStop(1, '#6E9A45');
  c.fillStyle = g; c.fillRect(0, V.horizon, W, V.y0 - V.horizon);
  // деревья в поле (параллакс)
  const pt = 0.35, step = 13;
  const d0 = R.cam - (V.px / (V.ppm * pt)) - step, d1 = R.cam + (W - V.px) / (V.ppm * pt) + step;
  for (let i = Math.floor(d0 / step); i <= d1 / step; i++) {
    const hsh = hash(i + 77);
    if (hsh < 0.3) continue;
    const x = V.px + (i * step + hsh * 9 - R.cam) * V.ppm * pt;
    const y = V.horizon + (V.y0 - V.horizon) * (0.25 + hash(i * 3) * 0.3);
    const hh = V.ppm * (2.2 + hash(i * 5) * 1.5) * 0.7;
    c.fillStyle = '#5C4630'; c.fillRect(x - 1.5, y - hh * 0.3, 3, hh * 0.3);
    c.fillStyle = hsh > 0.7 ? '#4F7D3A' : '#3F6B34';
    c.beginPath(); c.ellipse(x, y - hh * 0.62, hh * (hsh > 0.7 ? 0.18 : 0.32), hh * 0.45, 0, 0, TAU); c.fill();
  }
  // трибуна-павильон с орнаментом у финиша (в поле)
  const fin = r.D;
  {
    const x = V.px + (fin - 25 - R.cam) * V.ppm * 0.6, y = V.horizon + (V.y0 - V.horizon) * 0.62, w = V.ppm * 14, h = V.ppm * 3.2;
    if (x + w > 0 && x - w < W) {
      c.fillStyle = '#F4EEDF'; c.fillRect(x - w / 2, y - h, w, h);
      c.fillStyle = '#1F8A4C'; c.fillRect(x - w / 2 - 4, y - h - V.ppm * 0.6, w + 8, V.ppm * 0.6);
      c.fillStyle = '#C2412D';
      for (let k = 0; k < 9; k++) { const cx = x - w / 2 + (k + 0.5) * w / 9; c.beginPath(); c.moveTo(cx, y - h * 0.75); c.lineTo(cx + w / 36, y - h * 0.55); c.lineTo(cx, y - h * 0.35); c.lineTo(cx - w / 36, y - h * 0.55); c.closePath(); c.fill(); }
      c.fillStyle = 'rgba(40,30,20,.25)'; c.fillRect(x - w / 2, y - h * 0.25, w, h * 0.25);
    }
  }
  // дорожка
  const sandTop = V.y0 - V.ppm * 0.4, sandBot = V.y1 + V.ppm * 0.6;
  g = c.createLinearGradient(0, sandTop, 0, sandBot);
  g.addColorStop(0, '#C9A06A'); g.addColorStop(1, '#D9B47C');
  c.fillStyle = g; c.fillRect(0, sandTop, W, sandBot - sandTop);
  // следы копыт
  c.fillStyle = 'rgba(120,80,40,.18)';
  for (let l = 0; l < 6; l += 0.5) {
    const s = laneS(l), y = laneY(l) + V.ppm * 0.25 * s, stp = 2.3;
    const a0 = R.cam - V.px / (V.ppm * s) - stp, a1 = R.cam + (W - V.px) / (V.ppm * s) + stp;
    for (let i = Math.floor(a0 / stp); i <= a1 / stp; i++) {
      const hs = hash(i * 13 + l * 1000);
      if (hs < 0.5) continue;
      c.fillRect(sx(i * stp + hs, l), y + (hs - 0.5) * V.ppm * 0.5 * s, V.ppm * 0.22 * s, 2);
    }
  }
  // финишная линия
  for (let l = -0.5; l < 6; l += 0.25) {
    const x = sx(fin, l), y = laneY(l) - (V.y1 - V.y0) / 12;
    c.fillStyle = (Math.round(l * 4) % 2) ? '#FFFFFF' : '#222';
    c.fillRect(x - 2, y, 4 * laneS(l), (V.y1 - V.y0) / 24 + 1);
  }
  // внутренняя бровка со столбиками и отметками дистанции
  railRow(V.y0 - V.ppm * 0.35, laneS(-0.6), 0.9, false);
  // столб финиша на бровке
  pole(sx(fin, -0.6), V.y0 - V.ppm * 0.35, laneS(-0.6), 'ФИНИШ', true);
  for (let m = 200; m < r.D; m += 200) {
    if (m > 1000) break;
    pole(sx(fin - m, -0.6), V.y0 - V.ppm * 0.35, laneS(-0.6), String(m), false);
  }
}
function railRow(y, s, hpx, near) {
  const c = ctx, W = V.W, k = V.ppm * s, stp = 3;
  const h = hpx * k;
  c.strokeStyle = '#FFFFFF'; c.lineWidth = Math.max(2, k * 0.12);
  c.beginPath(); c.moveTo(0, y - h); c.lineTo(W, y - h); c.stroke();
  c.fillStyle = near ? '#F2F2F2' : '#FFFFFF';
  const a0 = R.cam - V.px / k - stp, a1 = R.cam + (W - V.px) / k + stp;
  for (let i = Math.floor(a0 / stp); i <= a1 / stp; i++) {
    const x = V.px + (i * stp - R.cam) * k;
    c.fillRect(x - Math.max(1, k * 0.05), y - h, Math.max(2, k * 0.1), h);
  }
}
function pole(x, y, s, label, fin) {
  if (x < -60 || x > V.W + 60) return;
  const c = ctx, k = V.ppm * s, h = k * (fin ? 3.4 : 2.4);
  c.fillStyle = fin ? '#C2412D' : '#FFFFFF';
  c.fillRect(x - k * 0.07, y - h, k * 0.14, h);
  if (!fin) { c.fillStyle = '#C2412D'; for (let i = 0; i < 4; i++) c.fillRect(x - k * 0.07, y - h + i * h / 4, k * 0.14, h / 8); }
  c.fillStyle = fin ? '#FFFFFF' : '#1F8A4C';
  c.beginPath(); c.arc(x, y - h, k * (fin ? 0.45 : 0.32), 0, TAU); c.fill();
  c.strokeStyle = fin ? '#C2412D' : '#FFFFFF'; c.lineWidth = 2; c.stroke();
  c.fillStyle = fin ? '#C2412D' : '#FFFFFF';
  c.font = `900 ${Math.max(9, k * (fin ? 0.26 : 0.28))}px system-ui,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(label, x, y - h + 1);
}
function drawForeground() {
  const c = ctx, W = V.W, H = V.H;
  // внешняя бровка
  railRow(V.y1 + V.ppm * 0.75, laneS(6.2) * 1.05, 1.0, true);
  // газон и зрители у ограды
  const y = V.y1 + V.ppm * 0.78;
  const g = c.createLinearGradient(0, y, 0, H);
  g.addColorStop(0, '#6E9A45'); g.addColorStop(1, '#4E7533');
  c.fillStyle = g; c.fillRect(0, y, W, H - y);
  const k = V.ppm * 1.1, stp = 1.1;
  const a0 = R.cam - V.px / (k * 1.15) - 2, a1 = R.cam + (W - V.px) / (k * 1.15) + 2;
  for (let i = Math.floor(a0 / stp); i <= a1 / stp; i++) {
    const hs = hash(i * 7 + 3);
    if (hs < 0.25) continue;
    const x = V.px + (i * stp - R.cam) * k * 1.15, yy = y + k * (0.9 + hash(i) * 0.5);
    c.fillStyle = ['#2C5DA8', '#C2412D', '#F2C230', '#1F8A4C', '#F4EEDF', '#7A3E9D'][Math.floor(hash(i * 11) * 6)];
    c.fillRect(x - k * 0.18, yy - k * 0.55, k * 0.36, k * 0.6);
    c.fillStyle = '#C99A72'; c.beginPath(); c.arc(x, yy - k * 0.7, k * 0.15, 0, TAU); c.fill();
    if (hs > 0.93) { c.fillStyle = '#1F8A4C'; c.fillRect(x + k * 0.1, yy - k * 1.6, k * 0.5, k * 0.32); c.fillStyle = '#5C4630'; c.fillRect(x + k * 0.08, yy - k * 1.6, 2, k * 1.0); }
  }
}
function drawHorses(now) {
  const r = R.r, c = ctx;
  const hs = r.horses.slice().sort((a, b) => a.lane - b.lane);
  for (const h of hs) {
    const s = laneS(h.lane), x = sx(h.dist, h.lane), y = laneY(h.lane) + V.ppm * 0.35 * s;
    if (x < -V.ppm * 3 || x > V.W + V.ppm * 3) continue;
    drawHorse(c, x, y, V.ppm * s, { coat: h.coat, gait: clamp(h.v / 12, 0, 1), phase: h.phase, silks: SILKS[h.id], num: h.num, urge: h.player ? h.urge && !h.finished : h.effort > 0.95 && !h.finished, whipT: h.whipT });
    if (h.player) {
      c.fillStyle = '#FFFFFF'; c.strokeStyle = '#1F8A4C'; c.lineWidth = 2;
      const ty = y - V.ppm * s * 2.55;
      c.beginPath(); c.moveTo(x + V.ppm * s * 0.6, ty + 9); c.lineTo(x + V.ppm * s * 0.6 - 7, ty); c.lineTo(x + V.ppm * s * 0.6 + 7, ty); c.closePath(); c.fill(); c.stroke();
    }
  }
  // пыль
  for (const p of R.dust) {
    c.globalAlpha = clamp(p.life, 0, 1) * 0.35; c.fillStyle = '#E8CF9F';
    c.beginPath(); c.arc(sx(p.d, p.l), laneY(p.l) + V.ppm * 0.3 * laneS(p.l) - p.z, p.r, 0, TAU); c.fill();
  }
  c.globalAlpha = 1;
  // кони вне экрана впереди
  const me = r.horses[0];
  for (const h of r.horses) {
    if (h === me) continue;
    const x = sx(h.dist, h.lane);
    if (x <= V.W - 6) continue;
    const y = laneY(h.lane), gap = Math.round(h.dist - me.dist);
    c.fillStyle = SILKS[h.id].a; rr(c, V.W - 54, y - 11, 50, 22, 8); c.fill();
    c.fillStyle = '#FFF'; c.font = '800 12px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(`${h.num} ▸${gap}м`, V.W - 29, y);
  }
}
function drawMinimap() {
  const r = R.r, c = ctx, land = V.W > V.H;
  const w = 104, h = 58, x = V.W - w - 12, y = land ? 62 : 156;
  c.fillStyle = 'rgba(25,17,10,.62)'; rr(c, x - 6, y - 6, w + 12, h + 12, 12); c.fill();
  const cx = x + w / 2, cy = y + h / 2, rx = 18;
  const st = w - 2 * rx - 4;
  // овал: прямые сверху (дальняя) и снизу (финишная)
  c.strokeStyle = '#D9B47C'; c.lineWidth = 6;
  const path = () => { c.beginPath(); c.moveTo(cx - st / 2, cy - rx); c.lineTo(cx + st / 2, cy - rx); c.arc(cx + st / 2, cy, rx, -Math.PI / 2, Math.PI / 2); c.lineTo(cx - st / 2, cy + rx); c.arc(cx - st / 2, cy, rx, Math.PI / 2, Math.PI * 1.5); };
  path(); c.stroke();
  // точка на овале по позиции трассы (против часовой стрелки: финиш внизу справа)
  const at = p => {
    p = ((p % 1600) + 1600) % 1600;
    if (p < 400) { const a = Math.PI / 2 - p / 400 * Math.PI; return [cx + st / 2 + Math.cos(a) * rx, cy + Math.sin(a) * rx]; }
    if (p < 800) { const f = (p - 400) / 400; return [cx + st / 2 - f * st, cy - rx]; }
    if (p < 1200) { const a = -Math.PI / 2 - (p - 800) / 400 * Math.PI; return [cx - st / 2 + Math.cos(a) * rx, cy + Math.sin(a) * rx]; }
    const f = (p - 1200) / 400; return [cx - st / 2 + f * st, cy + rx];
  };
  const [fx, fy] = at(0);
  c.fillStyle = '#FFF'; c.fillRect(fx - 1, fy - 5, 2, 10);
  for (const hh of r.horses.slice().reverse()) {
    const [px, py] = at(E.trackPos(r, Math.min(hh.dist, r.D)));
    c.fillStyle = SILKS[hh.id].a; c.strokeStyle = hh.player ? '#FFF' : 'rgba(0,0,0,.4)'; c.lineWidth = hh.player ? 2 : 1;
    c.beginPath(); c.arc(px, py, hh.player ? 4.5 : 3.5, 0, TAU); c.fill(); c.stroke();
  }
}

/* ---------- HUD и комментарии ---------- */
function say(text, key, ms) {
  if (key) { if (R.msgs[key]) return; R.msgs[key] = true; }
  const el = $('#comment'); el.textContent = text; el.classList.add('on');
  clearTimeout(say.h); say.h = setTimeout(() => el.classList.remove('on'), ms || 2200);
}
function hud() {
  const r = R.r, me = r.horses[0];
  const rem = Math.max(0, Math.ceil(r.D - me.dist));
  $('#h-pos').textContent = `${me.pos || '-'}/${r.horses.length}`;
  $('#h-rem').textContent = me.finished ? '🏁' : rem;
  $('#h-spd').textContent = Math.round(me.v * 3.6);
  $('#sta-i').style.width = Math.round(me.sta * 100) + '%';
  const range = Math.round(E.urgeRange(r, me));
  const can = range >= rem && !me.finished;
  $('#sta-a').textContent = `Силы ${Math.round(me.sta * 100)}%`;
  $('#sta-b').textContent = me.finished ? '' : can ? 'Хватит до финиша — гоните!' : `рывок на ${range} м`;
  $('#sta-l').classList.toggle('go', can);
  $('#whips').textContent = '●'.repeat(me.whips) + '○'.repeat(3 - me.whips);
  $('#b-whip').disabled = me.whips <= 0 || me.finished;
  $('#b-urge').classList.toggle('on', me.urge);
}
function commentary() {
  const r = R.r, me = r.horses[0];
  if (r.phase !== 'race') return;
  const rem = r.D - me.dist;
  const lead = r.horses.reduce((a, h) => (h.dist > a.dist ? h : a), r.horses[0]);
  if (!me.finished) {
    if (lead.id !== R.leader && r.t > 4) { R.leader = lead.id; say(lead.player ? 'Вы вышли в лидеры!' : `Впереди — ${lead.name}`); }
    if (me.blocked && me.urge) { R.blockT = (R.blockT || 0) + 1; if (R.blockT > 40) { say('Впереди конь — обходите ▲ ▼', null, 1600); R.blockT = -120; } } else if (R.blockT > 0) R.blockT = 0;
    if (me.drafting && r.t > 6) say('За чужим конём легче — силы тратятся медленнее', 'draft', 2600);
    if (E.isCurve(E.trackPos(r, me.dist)) && r.t > 3) say('Поворот: у бровки (▲) путь короче', 'curve', 2400);
    if (rem < 400 && rem > 380 && !E.isCurve(E.trackPos(r, me.dist))) say('Финишная прямая!', 'straight');
    if (E.urgeRange(r, me) >= rem && rem > 30) say('Сил хватит до финиша — гоните!', 'go');
    if (me.sta < 0.12) say('Конь выдыхается!', 'tired');
  }
}

/* ---------- цикл ---------- */
let lastT = 0, acc = 0;
function frame(now) {
  R.raf = requestAnimationFrame(frame);
  const r = R.r; if (!r) return;
  let dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  if (R.paused) dt = 0;
  acc += dt * (FAST ? 8 : 1);
  let n = 0;
  while (acc >= E.DT && n < 80) {
    const prevCount = r.count;
    E.step(r);
    if (r.phase === 'gate') countdown(prevCount, r.count);
    else if (!R.started) { R.started = true; $('#count').textContent = 'Старт!'; snd.bell(); crowdStart(); setTimeout(() => { $('#count').hidden = true; }, 600); }
    acc -= E.DT; n++;
  }
  // камера
  const me = r.horses[0];
  const lead = me.urge ? 1.2 : 0;
  R.cam += (me.dist + lead - R.cam) * Math.min(1, dt * 6) || 0;
  if (r.phase === 'gate') R.cam = me.dist;
  // пыль
  for (const h of r.horses) if (h.v > 6 && Math.random() < dt * 22) R.dust.push({ d: h.dist - 0.6, l: h.lane, z: 0, r: 2 + Math.random() * 3, life: 1, vz: 6 + Math.random() * 8 });
  for (const p of R.dust) { p.life -= dt * 1.6; p.z += p.vz * dt; p.r += dt * 6; }
  R.dust = R.dust.filter(p => p.life > 0);
  // стук копыт игрока
  if (r.phase === 'race' && me.v > 3) {
    const k = Math.floor(me.phase);
    if (k !== R.lastPhase) {
      R.lastPhase = k;
      const stride = 7 / me.v, vol = clamp(me.v / 17, 0.2, 1) * 0.13;
      [0, 0.09, 0.27, 0.36].forEach(f => thump(vol, f * stride));
    }
  }
  const rem = r.D - me.dist;
  crowdLevel(r.phase === 'race' ? (rem < 450 ? 0.02 + 0.06 * (1 - Math.max(0, rem) / 450) : 0.012) : 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  drawScene(); drawHorses(now); drawForeground(); drawMinimap();
  hud(); commentary();
  if (r.done && !R.shown) {
    if (!R.endT) R.endT = now;
    if (now - R.endT > (FAST ? 200 : 1600)) { R.shown = true; finish(); }
  }
  if (me.finished && !R.finSaid) { R.finSaid = true; say(me.place === 1 ? 'Победа!' : `Финиш: ${me.place}-е место`, null, 3000); (me.place === 1 ? snd.win : snd.lose)(); }
}
function countdown(prev, now) {
  const el = $('#count');
  el.hidden = false;
  const n = Math.ceil(now);
  if (n !== Math.ceil(prev) && n > 0) { el.textContent = n; snd.beep(false); }
}

function startRace(mode, cupIdx) {
  ac();
  const seed = (Math.random() * 2 ** 31) >>> 0 || 7;
  let opts;
  if (mode === 'career') {
    const cp = E.CUPS[cupIdx];
    opts = { D: cp.D, level: cp.level, boost: cp.boost || 0, horse: career.horse, upgrades: career.up, seed };
    R.cup = cupIdx; R.sky = cupIdx % 3;
  } else {
    opts = { D: +settings.D, level: settings.level, horse: settings.horse, seed };
    R.cup = null; R.sky = (+settings.D / 800) % 3 | 0;
  }
  R.mode = mode; R.opts = opts;
  R.r = E.create(opts);
  Object.assign(R, { paused: false, cam: 0, dust: [], lastPhase: 0, msgs: {}, leader: -1, endT: 0, shown: false, started: false, finSaid: false, blockT: 0 });
  show('race'); resize();
  $('#count').hidden = false; $('#count').textContent = '3';
  $('#comment').classList.remove('on');
  snd.beep(false);
  const me = R.r.horses[0];
  setTimeout(() => say(`Дорожка ${me.lane + 1}. Нажмите «Гнать» точно по сигналу старта`, null, 2600), 100);
  lastT = performance.now(); acc = 0;
  if (!R.raf) R.raf = requestAnimationFrame(frame);
}
function stopRace() { R.r = null; crowdStop(); setUrge(false); }

function finish() {
  const r = R.r, me = r.horses[0];
  crowdStop();
  stats.races++; if (me.place === 1) stats.wins++;
  if (R.mode === 'quick') { const b = stats.best[r.D]; if (!b || me.time < b) stats.best[r.D] = me.time; }
  store('ahalteke.stats', stats);
  const rows = E.standings(r).sort((a, b) => a.place - b.place);
  const t1 = rows[0].time;
  $('#mr-table').innerHTML = rows.map(h => `<tr class="${h.player ? 'me' : ''}"><td>${h.place}</td><td><span class="dot" style="background:${SILKS[h.id].a}"></span>${h.name}${h.player ? ' (вы)' : ''}</td><td class="t">${h.place === 1 ? E.fmtTime(h.time) : '+' + (h.time - t1).toFixed(2)}</td></tr>`).join('');
  let title, text = '', icon = ['🏆', '🥈', '🥉'][me.place - 1] || '🐎';
  if (R.mode === 'career') {
    const cp = E.CUPS[R.cup];
    const prize = Math.round(cp.prize * E.PRIZE_SHARE[me.place - 1]);
    career.money += prize;
    const prev = career.medals[cp.id];
    if (!prev || me.place < prev) career.medals[cp.id] = me.place;
    const opened = me.place <= 3 && R.cup + 1 < E.CUPS.length && (!prev || prev > 3);
    if (me.place <= 3 && R.cup + 1 < E.CUPS.length) career.sel = R.cup + 1;
    saveCareer();
    title = me.place === 1 ? `${cp.name}: победа!` : `${cp.name}: ${me.place}-е место`;
    text = `Призовые: ${prize} 💰.` + (opened ? ` Открыт следующий кубок: ${E.CUPS[R.cup + 1].name}.` : me.place > 3 ? ' Чтобы открыть следующий кубок, нужно место в тройке.' : '');
    if (me.place === 1 && R.cup === E.CUPS.length - 1) { title = 'Большой приз — ваш!'; text = 'Вы выиграли главный кубок ипподрома. ' + text; }
    $('#mr-next').textContent = 'К кубкам';
  } else {
    title = me.place === 1 ? 'Победа!' : `${me.place}-е место`;
    text = `Время: ${E.fmtTime(me.time)}.` + (stats.best[r.D] === me.time ? ' Новый рекорд!' : '');
    $('#mr-next').textContent = 'В меню';
  }
  $('#mr-icon').textContent = icon; $('#mr-t').textContent = title; $('#mr-p').textContent = text;
  openModal('m-result');
}

/* ---------- управление ---------- */
function setUrge(on) {
  if (!R.r) return;
  const me = R.r.horses[0];
  if (on && !me.urge) {
    const res = E.startTap(R.r);
    if (res === 'good') { say('Отличный старт!', null, 1400); }
    else if (res === 'early') { say('Фальстарт — конь замешкался', null, 1800); snd.bump(); }
  }
  E.setUrge(R.r, !!on && R.r.phase === 'race');
}
function lane(d) {
  if (!R.r || R.r.phase !== 'race') return;
  const me = R.r.horses[0];
  const before = me.target;
  if (E.laneShift(R.r, me, d)) snd.click();
  else if (before === me.target) snd.bump();
}
function whipNow() { if (R.r && E.whip(R.r, R.r.horses[0])) { snd.whip(); hud(); } }

const urgeBtn = $('#b-urge');
urgeBtn.addEventListener('pointerdown', e => { e.preventDefault(); urgeBtn.setPointerCapture(e.pointerId); setUrge(true); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => urgeBtn.addEventListener(t, () => setUrge(false)));
$('#b-up').addEventListener('pointerdown', e => { e.preventDefault(); lane(-1); });
$('#b-down').addEventListener('pointerdown', e => { e.preventDefault(); lane(1); });
$('#b-whip').addEventListener('pointerdown', e => { e.preventDefault(); whipNow(); });
// свайп по экрану — смена дорожки
let sw = null;
cv.addEventListener('pointerdown', e => { sw = { x: e.clientX, y: e.clientY, t: performance.now() }; });
cv.addEventListener('pointerup', e => {
  if (!sw) return;
  const dy = e.clientY - sw.y, dx = e.clientX - sw.x;
  if (Math.abs(dy) > 28 && Math.abs(dy) > Math.abs(dx) && performance.now() - sw.t < 600) lane(dy < 0 ? -1 : 1);
  sw = null;
});
const keys = {};
window.addEventListener('keydown', e => {
  if (!$('#scr-race').classList.contains('on') || $('.modal.on')) return;
  if (keys[e.code]) return; keys[e.code] = true;
  if (e.code === 'Space' || e.code === 'ArrowRight') { e.preventDefault(); setUrge(true); }
  else if (e.code === 'ArrowUp') { e.preventDefault(); lane(-1); }
  else if (e.code === 'ArrowDown') { e.preventDefault(); lane(1); }
  else if (e.code === 'KeyX' || e.code === 'ShiftLeft') whipNow();
  else if (e.code === 'Escape' || e.code === 'KeyP') pause();
});
window.addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'Space' || e.code === 'ArrowRight') setUrge(false); });
function pause() { if (!R.r || R.r.done) return; R.paused = true; setUrge(false); crowdLevel(0); openModal('m-pause'); }
$('#g-pause').onclick = pause;
$('#mp-resume').onclick = () => { closeModal('m-pause'); R.paused = false; lastT = performance.now(); };
$('#mp-restart').onclick = () => { closeModal('m-pause'); crowdStop(); startRace(R.mode, R.cup); };
$('#mp-menu').onclick = () => { closeModal('m-pause'); const m = R.mode; stopRace(); show(m === 'career' ? 'career' : 'quick'); };
$('#mr-next').onclick = () => { closeModal('m-result'); const m = R.mode; stopRace(); show(m === 'career' ? 'career' : 'title'); };
$('#mr-again').onclick = () => { closeModal('m-result'); startRace(R.mode, R.cup); };
document.addEventListener('visibilitychange', () => { if (document.hidden && R.r && !R.r.done && !R.paused) pause(); });
window.addEventListener('resize', () => { if (R.r) resize(); });

/* ---------- меню: кнопки ---------- */
const inHost = window.parent !== window || !!window.YardamHost;
if (inHost) $('#b-exit').hidden = false;
function exitToApp() {
  try { if (window.YardamHost && window.YardamHost.postMessage) window.YardamHost.postMessage('exit'); } catch (e) { /* нет канала */ }
  try { window.parent.postMessage({ source: 'yardam-game', game: 'ahalteke', type: 'exit' }, '*'); } catch (e) { /* нет родителя */ }
}
segInit('#o-dist', 'D', buildQuick);
segInit('#o-level', 'level', buildQuick);
$('#b-career').onclick = () => { ac(); show('career'); };
$('#b-quick').onclick = () => { ac(); show('quick'); };
$('#b-rules').onclick = () => show('rules');
$('#r-back').onclick = () => show('title');
$('#q-back').onclick = () => show('title');
$('#c-back').onclick = () => show('title');
$('#b-sound').onclick = () => { settings.sound = !settings.sound; saveSettings(); refreshTitle(); if (settings.sound) snd.coin(); };
$('#b-exit').onclick = exitToApp;
$('#q-go').onclick = () => startRace('quick');
$('#c-start').onclick = () => { newCareer(pickHorse); buildCareer(); };
$('#c-go').onclick = () => startRace('career', career.sel);
$('#c-reset').onclick = () => {
  if (!$('#c-reset').dataset.sure) { $('#c-reset').dataset.sure = '1'; $('#c-reset').textContent = 'Точно? Нажмите ещё раз'; setTimeout(() => { delete $('#c-reset').dataset.sure; $('#c-reset').textContent = 'Начать карьеру заново'; }, 2500); return; }
  career = null; store('ahalteke.career', null); buildCareer();
};

// логотип: скачущий конь
const logo = $('#logo-cv'), lctx = logo.getContext('2d');
function logoFrame(t) {
  if (!$('#scr-title').classList.contains('on')) { requestAnimationFrame(logoFrame); return; }
  lctx.clearRect(0, 0, logo.width, logo.height);
  drawHorse(lctx, 170, 222, 92, { coat: 'golden', gait: 1, phase: t / 420, silks: SILKS[0], num: 1, urge: true });
  requestAnimationFrame(logoFrame);
}
requestAnimationFrame(logoFrame);
refreshTitle();

/* ---------- хуки для автотестов ---------- */
if (TEST) window.__ahal = { R, E, settings, startRace, setUrge, lane, whipNow, get career() { return career; }, set career(v) { career = v; saveCareer(); } };
