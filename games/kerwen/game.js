/* Kerwen — интерфейс: карта Шёлкового пути, рынок, караван-сарай, события в пути, летопись. */
'use strict';
const E = window.KerwenEngine, MAP = window.KerwenMap;
const $ = s => document.querySelector(s);
const TEST = /[?&]test\b/.test(location.search);
const SPEED = TEST && /[?&]fast\b/.test(location.search) ? 0.04 : 1;
const DAY_MS = 620;
const sleep = ms => new Promise(r => setTimeout(r, ms * SPEED));
const fmt = n => Math.round(n).toLocaleString('ru-RU');
const plural = E.plural;
const RIVAL_NAMES = { none: 'нет', easy: 'Лёгкий', medium: 'Средний', hard: 'Сильный' };

/* ================= хранилище ================= */
function load(key, def) { try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? def : v; } catch (e) { return def; } }
function store(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* недоступно */ } }
const settings = Object.assign({ rival: 'medium', sound: true }, load('kerwen.settings', {}));
const saveSettings = () => store('kerwen.settings', settings);
const stats = Object.assign({ games: 0, wins: {}, best: 0 }, load('kerwen.stats', {}));
const chron = load('kerwen.chron', {});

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
const snd = {
  coin: () => { tone(1320, 1320, 0.08, 0.07, 'triangle'); tone(1760, 1760, 0.12, 0.05, 'triangle', 0.05); },
  bell: () => [0, 0.35].forEach(d => { tone(660, 655, 0.6, 0.08, 'sine', d); tone(1320, 1310, 0.4, 0.03, 'sine', d); }),
  step: () => tone(140, 120, 0.06, 0.04, 'sine'),
  event: () => [392, 330].forEach((f, i) => tone(f, f, 0.25, 0.09, 'triangle', i * 0.12)),
  arrive: () => [523, 659, 784].forEach((f, i) => tone(f, f, 0.3, 0.08, 'triangle', i * 0.1)),
  bad: () => tone(200, 150, 0.15, 0.1, 'square'),
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, f, 0.4, 0.12, 'triangle', i * 0.11)),
  lose: () => [440, 370, 311, 262].forEach((f, i) => tone(f, f * 0.98, 0.3, 0.12, 'triangle', i * 0.16)),
};

/* ================= состояние ================= */
const S = { s: null, sel: null, token: 0, auto: true, inEvent: false, anim: { me: null, bot: null }, pulse: 0 };
function save() { if (S.s && !S.s.over) store('kerwen.save', S.s); }
function clearSave() { try { localStorage.removeItem('kerwen.save'); } catch (e) { /* ничего */ } }

/* ================= карта ================= */
const cv = $('#cv'), ctx = cv.getContext('2d');
const LNG0 = 51.7, LNG1 = 66.9, LAT0 = 35.1, LAT1 = 42.95, KX = Math.cos(38.9 * Math.PI / 180);
const MW = (LNG1 - LNG0) * KX, MH = LAT1 - LAT0;
const wx = lng => (lng - LNG0) * KX, wy = lat => LAT1 - lat;
// камера: центр (cx, cy) в мировых координатах и масштаб sc (px на градус)
const L = { cx: MW / 2, cy: MH / 2, sc: 30, tcx: MW / 2, tcy: MH / 2, tsc: 30, manual: false, overview: false };
let dpr = 1, bg = null;
const P = (lng, lat) => [L.w / 2 + (wx(lng) - L.cx) * L.sc, L.h / 2 + (wy(lat) - L.cy) * L.sc];

function layout() {
  const r = $('#map-wrap').getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
  L.w = r.width; L.h = r.height;
  L.fit = Math.min((L.w - 16) / MW, (L.h - 16) / MH);
  L.max = L.fit * 3.2;
  if (!L.inited) { L.inited = true; aimCamera(true); }
  else { if (!L.manual) aimCamera(false); clampCam(false); buildBg(); }
}
function follow() {
  L.overview = false; aimCamera(false);
  $('#b-zoom').textContent = '⤢'; $('#b-zoom').setAttribute('aria-label', 'Вся карта');
}
if (window.ResizeObserver) new ResizeObserver(() => { if (S.s) layout(); }).observe($('#map-wrap'));
// куда смотреть: город и его соседи, путь в дороге, или вся карта
function aimCamera(snap) {
  if (!S.s || !L.w) return;
  let ids;
  const me = S.s.me;
  if (L.overview) ids = null;
  else if (me.travel) ids = [me.travel.from, me.travel.to];
  else ids = [me.city, ...E.neighbors(me.city)];
  if (!ids) { L.tsc = L.fit; L.tcx = MW / 2; L.tcy = MH / 2; }
  else {
    const xs = ids.map(id => wx(E.C[id].lng)), ys = ids.map(id => wy(E.C[id].lat));
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const padX = 70, padTop = 46, padBot = S.s.bot ? 70 : 46;
    L.tsc = Math.max(L.fit, Math.min(L.max, (L.w - 2 * padX) / Math.max(0.5, x1 - x0), (L.h - padTop - padBot) / Math.max(0.5, y1 - y0)));
    L.tcx = (x0 + x1) / 2; L.tcy = (y0 + y1) / 2 + (padBot - padTop) / 2 / L.tsc;
  }
  L.manual = false;
  clampCam(true);
  if (snap) { L.cx = L.tcx; L.cy = L.tcy; L.sc = L.tsc; buildBg(); }
}
function clampCam(target) {
  const k = target ? 't' : '';
  const sc = L[k + 'sc'], hw = L.w / 2 / sc, hh = L.h / 2 / sc;
  const fx = (v, half, size) => (half * 2 >= size ? size / 2 : Math.min(size - half, Math.max(half, v)));
  L[k + 'cx'] = fx(L[k + 'cx'], hw, MW); L[k + 'cy'] = fx(L[k + 'cy'], hh, MH);
}
function pip(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function path(c, pts) { c.beginPath(); pts.forEach(([lng, lat], i) => { const [x, y] = P(lng, lat); i ? c.lineTo(x, y) : c.moveTo(x, y); }); }
function buildBg() {
  const sc = L.sc, bd = Math.min(dpr, 2);
  const M = Math.ceil(Math.max(60, (L.w - MW * sc) / 2 + 60, (L.h - MH * sc) / 2 + 60));
  bg = document.createElement('canvas');
  bg.width = Math.ceil((MW * sc + 2 * M) * bd); bg.height = Math.ceil((MH * sc + 2 * M) * bd);
  bg.sc = sc; bg.M = M; bg.cssW = MW * sc + 2 * M; bg.cssH = MH * sc + 2 * M;
  const c = bg.getContext('2d'); c.scale(bd, bd);
  const saved = { cx: L.cx, cy: L.cy, w: L.w, h: L.h };
  // временно рисуем в координатах фона
  L.w = bg.cssW; L.h = bg.cssH; L.cx = MW / 2; L.cy = MH / 2;
  try { paintBg(c); } finally { Object.assign(L, saved); }
}
function paintBg(c) {
  // пергамент — соседние земли
  c.fillStyle = '#E4D5B3'; c.fillRect(0, 0, L.w, L.h);
  // Каспий
  const coast = MAP.coast;
  const sea = [[LNG0 - 30, 70], [coast[0][0], 70], ...coast, [53.9, 36.85], [LNG0 - 30, 36.6]];
  path(c, sea); c.closePath();
  c.fillStyle = '#A9CBCB'; c.fill();
  c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = 1;
  for (let k = 0; k < 14; k++) {
    const lat = 37.4 + k * 0.33, lng = 52.1 + (k % 3) * 0.25;
    const [x, y] = P(lng, lat);
    if (pip([lng + 0.15, lat], sea)) { c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 5, y - 3, x + 10, y); c.quadraticCurveTo(x + 15, y + 3, x + 20, y); c.stroke(); }
  }
  // велаяты
  const regs = Object.values(MAP.regions);
  for (const ring of regs) { path(c, ring); c.closePath(); c.fillStyle = '#E8C98C'; c.fill(); }
  c.setLineDash([3, 3]); c.strokeStyle = 'rgba(122,82,48,.35)'; c.lineWidth = 1;
  for (const ring of regs) { path(c, ring); c.closePath(); c.stroke(); }
  c.setLineDash([]);
  // барханы Каракумов
  const rnd = E.rng(7);
  c.strokeStyle = 'rgba(160,110,50,.42)'; c.lineWidth = 1.2;
  for (let k = 0; k < 420; k++) {
    const lng = 55 + rnd() * 9.5, lat = 37.9 + rnd() * 3.9;
    if (!regs.some(r => pip([lng, lat], r))) continue;
    if (E.CITIES.some(ct => Math.hypot((ct.lng - lng) * KX, ct.lat - lat) < 0.45)) continue;
    const [x, y] = P(lng, lat), w = 4 + rnd() * 4;
    c.beginPath(); c.arc(x, y + w * 0.6, w, Math.PI * 1.15, Math.PI * 1.85); c.stroke();
  }
  // Копетдаг
  const kd = MAP.kopetdag;
  for (let i = 0; i < kd.length - 1; i++) {
    for (let k = 0; k < 3; k++) {
      const f = k / 3, lng = kd[i][0] + (kd[i + 1][0] - kd[i][0]) * f, lat = kd[i][1] + (kd[i + 1][1] - kd[i][1]) * f - 0.12;
      const [x, y] = P(lng, lat), h = 7 + (k % 2) * 3;
      c.fillStyle = '#A98A62'; c.beginPath(); c.moveTo(x - h * 0.8, y + h * 0.4); c.lineTo(x, y - h * 0.6); c.lineTo(x + h * 0.8, y + h * 0.4); c.closePath(); c.fill();
      c.fillStyle = '#F3EAD6'; c.beginPath(); c.moveTo(x - h * 0.22, y - h * 0.3); c.lineTo(x, y - h * 0.6); c.lineTo(x + h * 0.22, y - h * 0.3); c.closePath(); c.fill();
    }
  }
  // реки и Узбой
  c.strokeStyle = '#5E9FB0'; c.lineCap = 'round'; c.lineJoin = 'round';
  for (const [k, pts] of Object.entries(MAP.rivers)) { c.lineWidth = k === 'amu' ? 3 : 2; path(c, pts); c.stroke(); }
  c.setLineDash([2, 4]); c.lineWidth = 1.6; path(c, MAP.uzboy); c.stroke(); c.setLineDash([]);
  // подписи
  const label = (t, lng, lat, size, color, rot) => {
    const [x, y] = P(lng, lat);
    c.save(); c.translate(x, y); if (rot) c.rotate(rot);
    c.font = `italic 700 ${size}px Georgia,serif`; c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(t, 0, 0); c.restore();
  };
  const s = Math.max(10, Math.min(22, L.sc * 0.3));
  label('К А Р А К У М Ы', 59.6, 39.75, s * 1.15, 'rgba(122,82,48,.45)');
  label('Каспийское море', 52.4, 40.6, s * 0.85, 'rgba(40,90,100,.65)', -Math.PI / 2);
  label('Копетдаг', 57.4, 37.55, s * 0.75, 'rgba(110,80,50,.7)', -0.2);
  label('Амударья', 62.6, 40.35, s * 0.7, 'rgba(40,100,120,.75)', -0.95);
  label('Узбой', 55.2, 40.55, s * 0.62, 'rgba(40,100,120,.6)', 0.7);
}
let bgTimer = 0;
function ensureBg() {
  if (!bg) return buildBg();
  if (Math.abs(L.sc / bg.sc - 1) > 0.02) { clearTimeout(bgTimer); bgTimer = setTimeout(buildBg, 120); }
}

const LABEL = { nisa: 'b', abiverd: 'b', tejen: 't', serakhs: 'b', merv: 'r', amul: 'r', zemm: 'b', gurganj: 't', dehistan: 'b', balkan: 'r' };
function cityXY(id) { const c = E.C[id]; return P(c.lng, c.lat); }
function caravanXY(cv0, which) {
  if (!cv0) return null;
  const t = cv0.travel, off = which === 'me' ? [-12, -14] : [13, -14];
  if (!t) { const [x, y] = cityXY(cv0.city); return [x + off[0], y + off[1]]; }
  const a = S.anim[which];
  const target = t.done / t.days;
  const p = a && a.key === t.from + t.to ? a.p : target;
  const [x1, y1] = cityXY(t.from), [x2, y2] = cityXY(t.to);
  return [x1 + (x2 - x1) * p + off[0] * 0.4, y1 + (y2 - y1) * p - 12];
}
let lastT = 0;
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000)); lastT = now;
  S.pulse += dt;
  for (const w of ['me', 'bot']) {
    const c = S.s && (w === 'me' ? S.s.me : S.s.bot), t = c && c.travel;
    if (!t) { S.anim[w] = null; continue; }
    const key = t.from + t.to, target = t.done / t.days;
    if (!S.anim[w] || S.anim[w].key !== key) S.anim[w] = { key, p: Math.max(0, target - 0.0001) };
    const a = S.anim[w]; a.p += (target - a.p) * Math.min(1, dt * 5 / Math.max(SPEED, 0.2));
  }
  if (!L.manual && !drag.active) {
    const k = Math.min(1, dt * 4 / Math.max(SPEED, 0.25));
    L.cx += (L.tcx - L.cx) * k; L.cy += (L.tcy - L.cy) * k; L.sc += (L.tsc - L.sc) * k;
  }
  if (S.s && L.w) ensureBg();
  draw();
  requestAnimationFrame(frame);
}
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  if (!S.s || !bg) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#E4D5B3'; ctx.fillRect(0, 0, L.w, L.h);
  const f = L.sc / bg.sc, x0 = L.w / 2 - L.cx * L.sc, y0 = L.h / 2 - L.cy * L.sc;
  ctx.drawImage(bg, x0 - bg.M * f, y0 - bg.M * f, bg.cssW * f, bg.cssH * f);
  const s = S.s, me = s.me, here = me.travel ? null : me.city;
  const nb = here ? E.neighbors(here) : [];
  // дороги
  const drawn = new Set();
  for (const [a, b] of E.ROUTES) {
    const r = E.route(a, b), key = a + b;
    if (drawn.has(key)) continue; drawn.add(key);
    const [x1, y1] = cityXY(a), [x2, y2] = cityXY(b);
    const active = (here && ((a === here && b === S.sel) || (b === here && a === S.sel))) ||
      (me.travel && ((me.travel.from === a && me.travel.to === b) || (me.travel.from === b && me.travel.to === a)));
    const reach = here && (a === here || b === here);
    ctx.setLineDash(active ? [] : [6, 5]);
    ctx.strokeStyle = active ? '#C2412D' : reach ? 'rgba(122,62,30,.85)' : 'rgba(122,82,48,.45)';
    ctx.lineWidth = active ? 3.5 : reach ? 2.2 : 1.5;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.setLineDash([]);
    if (reach || active) {
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, t = `${r.days} дн.`;
      ctx.font = '800 11px system-ui,sans-serif';
      const w = ctx.measureText(t).width + 10;
      ctx.fillStyle = active ? '#C2412D' : 'rgba(243,231,203,.95)';
      rr(ctx, mx - w / 2, my - 9, w, 18, 9); ctx.fill();
      ctx.fillStyle = active ? '#FFF6E8' : '#5A3A20'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(t, mx, my + 0.5);
    }
  }
  // города
  for (const c of E.CITIES) {
    const [x, y] = cityXY(c.id), visited = s.visited[c.id], isHere = c.id === here, canGo = nb.includes(c.id);
    if (canGo) {
      const k = 0.5 + 0.5 * Math.sin(S.pulse * 4);
      ctx.strokeStyle = `rgba(194,65,45,${0.35 + 0.4 * k})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 11 + k * 3, 0, 7); ctx.stroke();
    }
    ctx.fillStyle = isHere ? '#E3B93E' : visited ? '#C2412D' : '#9A8466';
    ctx.strokeStyle = '#3A2616'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4, rr2 = isHere ? 9 : 7; const px = x + Math.cos(a) * rr2, py = y + Math.sin(a) * rr2; k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    const an = LABEL[c.id] || 'b';
    let lx = x, ly = y + 11;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    if (an === 't') { ly = y - 11; ctx.textBaseline = 'bottom'; }
    else if (an === 'r') { lx = x + 12; ly = y; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; }
    else if (an === 'l') { lx = x - 12; ly = y; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; }
    ctx.font = `${isHere || S.sel === c.id ? 900 : 700} ${L.sc > 50 ? 13 : 11}px system-ui,sans-serif`;
    ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(243,231,203,.95)'; ctx.strokeText(c.name, lx, ly);
    ctx.fillStyle = '#2E1C0E'; ctx.fillText(c.name, lx, ly);
  }
  // караваны
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const drawCaravan = (pos, emoji, flag) => {
    if (!pos) return;
    const [x, y] = pos;
    ctx.fillStyle = 'rgba(40,20,10,.25)'; ctx.beginPath(); ctx.ellipse(x, y + 11, 10, 3, 0, 0, 7); ctx.fill();
    ctx.font = '22px system-ui,"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; ctx.fillText(emoji, x, y);
    ctx.fillStyle = flag; ctx.fillRect(x + 7, y - 17, 2, 12); ctx.beginPath(); ctx.moveTo(x + 9, y - 17); ctx.lineTo(x + 17, y - 14); ctx.lineTo(x + 9, y - 11); ctx.closePath(); ctx.fill();
  };
  if (s.bot) drawCaravan(caravanXY(s.bot, 'bot'), '🐫', '#B23A26');
  drawCaravan(caravanXY(me, 'me'), '🐪', '#3E7D3A');
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

/* ================= HUD и панель ================= */
const goodsList = ids => ids.map(id => E.G[id].name.toLowerCase()).join(', ');
function updateHud() {
  const s = S.s, goal = E.RULES.goal;
  $('#h-day').textContent = `${Math.min(s.day, E.RULES.limit)}/${E.RULES.limit}`;
  $('#h-gold').textContent = fmt(s.me.gold);
  const me = E.capital(s.me);
  $('#bar-me i').style.width = Math.min(100, me / goal * 100) + '%';
  $('#bm-t').textContent = `Вы: ${fmt(me)} / ${fmt(goal)}`;
  $('#bar-bot').hidden = !s.bot;
  if (s.bot) {
    const b = E.capital(s.bot);
    $('#bar-bot i').style.width = Math.min(100, b / goal * 100) + '%';
    $('#bb-t').textContent = `Соперник: ${fmt(b)}`;
  }
  const tk = $('#ticker');
  tk.hidden = !s.bot || !s.news.length;
  if (s.news.length) { const n = s.news[s.news.length - 1]; tk.textContent = `День ${n.day}: ${n.text}`; }
}
function renderPanel() {
  const s = S.s, me = s.me, p = $('#panel');
  updateHud();
  if (s.over) { p.innerHTML = ''; return; }
  const chips = [];
  const cap = `${E.cargoUsed(me)}/${E.capacity(me)}`;
  if (me.travel) {
    const t = me.travel, r = E.route(t.from, t.to);
    p.innerHTML = `<h3>${E.C[t.from].name} → ${E.C[t.to].name}</h3>
      <div class="sub">День пути ${Math.min(t.done + 1, t.days)} из ${t.days} · ${E.TERRAIN[r.terrain].name}</div>
      <div class="prog"><i style="width:${t.done / t.days * 100}%"></i></div>
      <div class="chips"><span class="chip ${me.prov < E.dailyUse(me, t.terrain) * (t.days - t.done) ? 'warn' : ''}">Припасы ${me.prov} (−${E.dailyUse(me, t.terrain)}/день)</span>
      <span class="chip">🐪 ${me.camels}</span><span class="chip">🛡 ${me.guards}</span><span class="chip">Груз ${cap}</span></div>
      <div class="row"><button class="btn" id="p-auto">${S.auto ? '⏸ Привал' : '▶ В путь'}</button></div>`;
    $('#p-auto').onclick = () => { S.auto = !S.auto; renderPanel(); };
    return;
  }
  const c = E.C[me.city];
  chips.push(`<span class="chip">🐪 ${me.camels}</span>`, `<span class="chip">🛡 ${me.guards}</span>`, `<span class="chip">Груз ${cap}</span>`, `<span class="chip">Припасы ${me.prov}/${E.provMax(me)}</span>`);
  if (S.sel) {
    const r = E.route(me.city, S.sel), d = E.C[S.sel], need = E.provNeed(me, S.sel), lack = Math.max(0, need - me.prov);
    const room = E.provMax(me) - me.prov;
    p.innerHTML = `<h3>→ ${d.name}</h3>
      <div class="sub">${r.days} ${plural(r.days, 'день', 'дня', 'дней')} · ${E.TERRAIN[r.terrain].name} · ${r.km} км</div>
      <div class="chips"><span class="chip ${lack ? 'warn' : 'ok'}">Припасов нужно ~${need}, есть ${me.prov}</span>
      <span class="chip">Там дёшево: ${goodsList(d.make)}</span><span class="chip">Там дорого: ${goodsList(d.want)}</span></div>
      <div class="row">
        ${lack ? `<button class="btn" id="p-prov">Докупить ${Math.min(lack, room)} (${Math.min(lack, room) * E.RULES.provPrice} т.)</button>` : ''}
        <button class="btn primary" id="p-go">Отправиться</button>
        <button class="btn" id="p-cancel" style="flex:0 0 auto">✕</button>
      </div>`;
    if (lack) $('#p-prov').onclick = () => { const n = E.buyProv(s, me, lack); if (n) snd.coin(); else toast('Не хватает денег или места'); save(); renderPanel(); };
    $('#p-go').onclick = go;
    $('#p-cancel').onclick = () => { S.sel = null; renderPanel(); };
    return;
  }
  p.innerHTML = `<h3>${c.name}</h3>
    <div class="sub">Дёшево: ${goodsList(c.make)} · дорого: ${goodsList(c.want)}</div>
    <div class="chips">${chips.join('')}</div>
    <div class="row">
      <button class="btn primary" id="p-market">Рынок</button>
      <button class="btn" id="p-caravan">Караван-сарай</button>
      <button class="btn" id="p-rest" style="flex:0 0 auto" aria-label="Отдохнуть день">⏳ День</button>
    </div>
    <div class="sub" style="margin:8px 0 0">Нажмите на соседний город на карте, чтобы выбрать путь</div>`;
  $('#p-market').onclick = openMarket;
  $('#p-caravan').onclick = openCaravan;
  $('#p-rest').onclick = rest;
}

/* ================= рынок ================= */
function bestKnown(gid) {
  const s = S.s; let hi = null, lo = null;
  for (const [cid, rec] of Object.entries(s.seen)) {
    if (cid === s.me.city) continue;
    const pr = rec.p[gid];
    if (!hi || pr.sell > hi.p) hi = { cid, p: pr.sell, day: rec.day };
    if (!lo || pr.buy < lo.p) lo = { cid, p: pr.buy, day: rec.day };
  }
  return { hi, lo };
}
function renderMarket() {
  const s = S.s, me = s.me, here = me.city, pr = E.prices(s, here);
  $('#mk-t').textContent = 'Рынок · ' + E.C[here].name;
  const body = $('#mk-body'); body.innerHTML = '';
  const room = E.capacity(me) - E.cargoUsed(me);
  for (const g of E.GOODS) {
    const p = pr[g.id], k = me.cargo[g.id], bk = bestKnown(g.id);
    const tag = p.tag < 1 ? '<span class="tag cheap">дёшево</span>' : p.tag > 1 ? '<span class="tag dear">дорого</span>' : '';
    const hint = bk.hi ? `Продать: ${E.C[bk.hi.cid].name} ${bk.hi.p} (д. ${bk.hi.day})` : 'Другие цены узнаете в пути';
    const row = document.createElement('div'); row.className = 'good';
    row.innerHTML = `<div class="nm">${g.icon} ${g.name}${tag}</div><div class="hint">${hint}</div>
      <div class="pr">купить <b>${p.buy}</b> · продать <b>${p.sell}</b></div>
      <div class="qty">
        <button data-a="sell" aria-label="Продать 1 ${g.name}" ${k ? '' : 'disabled'}>−</button>
        <span class="n">${k}</span>
        <button data-a="buy" aria-label="Купить 1 ${g.name}" ${room > 0 && me.gold >= p.buy ? '' : 'disabled'}>+</button>
        <button class="wide" data-a="${k ? 'all' : 'max'}">${k ? 'всё' : 'макс'}</button>
      </div>`;
    row.querySelectorAll('button').forEach(b => holdButton(b, () => {
      const a = b.dataset.a;
      let n = 0;
      if (a === 'buy') n = E.buy(s, me, g.id, 1);
      else if (a === 'sell') n = E.sell(s, me, g.id, 1);
      else if (a === 'max') n = E.buy(s, me, g.id, E.maxBuy(s, me, g.id));
      else if (a === 'all') n = E.sell(s, me, g.id, me.cargo[g.id]);
      if (n) snd.coin(); else snd.bad();
      afterAction();
      if ($('#sh-market').classList.contains('on')) renderMarket();
      return n > 0 && (a === 'buy' || a === 'sell');
    }));
    body.appendChild(row);
  }
  $('#mk-cargo').textContent = `${E.cargoUsed(me)}/${E.capacity(me)}`;
  $('#mk-gold').textContent = fmt(me.gold);
}
// кнопка с автоповтором при удержании (строки перерисовываются, поэтому стоп ловим на документе)
let holdStop = null;
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { if (holdStop) holdStop(); }));
function holdButton(b, fn) {
  b.addEventListener('pointerdown', e => {
    e.preventDefault(); ac();
    if (b.disabled) return;
    if (holdStop) holdStop();
    const label = b.getAttribute('aria-label');
    if (!fn() || !label) return;
    let rep = null;
    const timer = setTimeout(() => {
      rep = setInterval(() => { const el = document.querySelector(`[aria-label="${label}"]`); if (!el || el.disabled || !fn()) holdStop(); }, 90);
    }, 380);
    holdStop = () => { clearTimeout(timer); clearInterval(rep); holdStop = null; };
  });
  b.addEventListener('click', e => { if (e.detail === 0) fn(); });
}
function openMarket() { $('#toast').classList.remove('on'); renderMarket(); $('#sh-market').classList.add('on'); }

/* ================= караван-сарай ================= */
function renderCaravan() {
  const s = S.s, me = s.me, R = E.RULES;
  const body = $('#cs-body');
  const row = (nm, small, btns) => `<div class="cv-row"><div class="nm">${nm}<small>${small}</small></div><div class="qty">${btns}</div></div>`;
  body.innerHTML =
    row(`🐪 Верблюды: ${me.camels}`, `везут ${E.capacity(me)} ед. груза · купить ${R.camelBuy}, продать ${R.camelSell}`,
      `<button data-a="camel-" aria-label="Продать верблюда" ${me.camels > 1 ? '' : 'disabled'}>−</button><button data-a="camel+" aria-label="Купить верблюда" ${me.gold >= R.camelBuy && me.camels < R.maxCamels ? '' : 'disabled'}>+</button>`) +
    row(`🛡 Охрана: ${me.guards}`, `нанять ${R.guardHire}, жалованье ${R.guardPay} в день каждому`,
      `<button data-a="guard-" aria-label="Отпустить охранника" ${me.guards ? '' : 'disabled'}>−</button><button data-a="guard+" aria-label="Нанять охранника" ${me.gold >= R.guardHire && me.guards < R.maxGuards ? '' : 'disabled'}>+</button>`) +
    row(`🥖 Припасы: ${me.prov}/${E.provMax(me)}`, `вода и еда, ${R.provPrice} тилла за единицу`,
      `<button class="wide" data-a="prov5" aria-label="Купить 5 припасов">+5</button><button class="wide" data-a="provfull" aria-label="Купить припасы до полного">до полного</button>`);
  body.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    ac();
    const a = b.dataset.a;
    let ok = false;
    if (a === 'camel+') ok = E.buyCamel(s, me);
    else if (a === 'camel-') { ok = E.sellCamel(s, me); if (!ok) toast('Сначала продайте часть груза — верблюду нечего оставить'); }
    else if (a === 'guard+') ok = E.hireGuard(s, me);
    else if (a === 'guard-') ok = E.dismissGuard(s, me);
    else if (a === 'prov5') ok = E.buyProv(s, me, 5) > 0;
    else if (a === 'provfull') ok = E.buyProv(s, me, 999) > 0;
    if (ok) snd.coin(); else snd.bad();
    afterAction(); renderCaravan();
  }));
  $('#cs-info').textContent = `Расход: ${E.dailyUse(me)}/день, в пустыне ${E.dailyUse(me, 'desert')}`;
  $('#cs-gold').textContent = fmt(me.gold);
}
function openCaravan() { $('#toast').classList.remove('on'); renderCaravan(); $('#sh-caravan').classList.add('on'); }
function closeSheets() { document.querySelectorAll('.sheet').forEach(x => x.classList.remove('on')); }
function afterAction() { save(); renderPanel(); if (S.s.over) finish(); }

/* ================= путь ================= */
function selectCity(id) {
  const s = S.s, me = s.me;
  if (me.travel || s.over) return;
  if (id === me.city) { S.sel = null; renderPanel(); return; }
  if (!E.route(me.city, id)) {
    const c = E.C[id];
    toast(`${c.name}: прямой дороги нет. Дёшево — ${goodsList(c.make)}, дорого — ${goodsList(c.want)}`, 2600);
    return;
  }
  S.sel = id; renderPanel();
}
function go() {
  const s = S.s, me = s.me, to = S.sel;
  if (!to) return;
  const need = E.provNeed(me, to);
  if (me.prov < need * 0.6 && !go.warned) { go.warned = true; toast('Припасов мало — в пути могут пасть верблюды. Нажмите ещё раз, чтобы идти всё равно', 2600); return; }
  go.warned = false;
  if (!E.depart(s, me, to)) return;
  S.sel = null; S.auto = true;
  snd.bell(); save(); renderPanel(); follow();
  travel();
}
async function travel() {
  const tok = ++S.token;
  while (S.s && S.s.me.travel && !S.s.over && tok === S.token) {
    await sleep(DAY_MS);
    if (tok !== S.token || !S.s) return;
    if (!S.auto || S.paused) continue;
    const r = E.step(S.s);
    snd.step();
    save(); renderPanel();
    if (r.notes && r.notes.length) toast(r.notes.join('. '), 2200);
    if (S.s.over) return finish();
    if (r.event) await eventDialog(r.event);
    if (tok !== S.token) return;
    if (r.arrived) { await arrive(r.arrived, r.first); return; }
  }
}
async function rest() {
  const r = E.step(S.s);
  if (r.notes && r.notes.length) toast(r.notes.join('. '), 2200);
  else toast('Караван отдыхает день. Цены на рынке успокаиваются.', 1400);
  save(); renderPanel();
  if (S.s.over) finish();
}
const EV_ICONS = { bandits: '🗡', storm: '🌪', oasis: '🌴', dry: '🕳', nomads: '⛺', guide: '🧭', lame: '🐪', merchant: '💰' };
function eventDialog(e) {
  return new Promise(resolve => {
    snd.event();
    $('#me-icon').textContent = EV_ICONS[e.kind] || '🏜';
    $('#me-t').textContent = e.title; $('#me-p').textContent = e.text;
    const box = $('#me-opts'); box.innerHTML = '';
    e.options.forEach((label, k) => {
      const b = document.createElement('button'); b.className = 'btn' + (k === 0 ? ' primary' : ''); b.textContent = label;
      b.onclick = () => {
        const out = E.choose(S.s, k);
        save(); renderPanel();
        $('#me-p').textContent = out;
        box.innerHTML = '';
        const nb = document.createElement('button'); nb.className = 'btn primary'; nb.textContent = 'Дальше';
        nb.onclick = () => { closeModal('m-event'); if (S.s.over) finish(); resolve(); };
        box.appendChild(nb); nb.focus({ preventScroll: true });
      };
      box.appendChild(b);
    });
    openModal('m-event');
  });
}
async function arrive(id, first) {
  snd.arrive();
  renderPanel(); follow();
  if (first) {
    chron[id] = true; store('kerwen.chron', chron);
    await new Promise(resolve => {
      $('#me-icon').textContent = '📜';
      $('#me-t').textContent = 'Летопись: ' + E.C[id].name;
      $('#me-p').textContent = E.C[id].fact;
      const box = $('#me-opts'); box.innerHTML = '';
      const b = document.createElement('button'); b.className = 'btn primary'; b.textContent = 'На рынок';
      b.onclick = () => { closeModal('m-event'); resolve(); openMarket(); };
      const b2 = document.createElement('button'); b2.className = 'btn'; b2.textContent = 'Закрыть';
      b2.onclick = () => { closeModal('m-event'); resolve(); };
      box.append(b, b2);
      openModal('m-event');
    });
  } else toast(`Караван прибыл в город ${E.C[id].name}`, 1400);
}

/* ================= конец ================= */
function finish() {
  const s = S.s, o = s.over; if (!o || finish.done === s) return;
  finish.done = s;
  S.token++;
  closeSheets();
  const me = E.capital(s.me), bot = s.bot ? E.capital(s.bot) : 0;
  stats.games++;
  if (o.win) { stats.wins[s.rival] = (stats.wins[s.rival] || 0) + 1; if (!stats.best || s.day < stats.best) stats.best = s.day; }
  store('kerwen.stats', stats); clearSave();
  let icon = o.win ? '🏆' : '🐪', title, text;
  if (o.reason === 'goal') { title = 'Вы — главный купец Шёлкового пути!'; text = `Капитал ${fmt(me)} тилла собран за ${s.day} ${plural(s.day, 'день', 'дня', 'дней')}.` + (s.bot ? ` У соперника — ${fmt(bot)}.` : ''); }
  else if (o.reason === 'rival') { title = 'Соперник опередил вас'; text = `Купец-соперник первым собрал ${fmt(E.RULES.goal)} тилла. Ваш капитал — ${fmt(me)}.`; }
  else if (o.reason === 'ruin') { icon = '🏜'; title = 'Караван разорён'; text = 'Не осталось ни верблюдов, ни денег, чтобы продолжить путь.'; }
  else { title = o.win ? 'Победа по итогам 150 дней!' : (s.bot ? 'Соперник богаче' : 'Время вышло'); text = `Ваш капитал — ${fmt(me)}` + (s.bot ? `, у соперника — ${fmt(bot)}.` : ` из ${fmt(E.RULES.goal)}.`); }
  (o.win ? snd.win : snd.lose)();
  setTimeout(() => {
    $('#mx-icon').textContent = icon; $('#mx-t').textContent = title; $('#mx-p').textContent = text;
    openModal('m-end');
  }, 500 * SPEED);
  renderPanel();
}

/* ================= экраны ================= */
function show(id) {
  for (const x of document.querySelectorAll('.scr')) x.classList.toggle('on', x.id === (id === 'game' ? 'game' : 'scr-' + id));
  if (id === 'title') refreshTitle();
  if (id === 'chron') buildChron();
}
function openModal(id) { $('#' + id).classList.add('on'); const b = $('#' + id + ' .btn.primary'); if (b) b.focus({ preventScroll: true }); }
function closeModal(id) { $('#' + id).classList.remove('on'); }
function toast(text, ms) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), (ms || 1600) * Math.max(SPEED, 0.3));
}
function buildChron() {
  const box = $('#chron');
  const n = E.CITIES.filter(c => chron[c.id]).length;
  box.innerHTML = `<p style="color:var(--muted)">Открыто записей: ${n} из ${E.CITIES.length}. Новые записи появляются, когда караван впервые приходит в город.</p>` +
    E.CITIES.map(c => chron[c.id] ? `<div class="chron-item"><h4>📜 ${c.name}</h4><p>${c.fact}</p></div>` : `<div class="chron-item locked"><h4>🔒 ${c.name}</h4><p>Приведите караван в этот город, чтобы открыть запись.</p></div>`).join('');
}
let chronBack = 'title';
const segSyncs = [];
function segInit(id, key, onChange) {
  const el = $(id);
  const sync = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === settings[key])));
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; settings[key] = b.dataset.v; saveSettings(); sync(); if (onChange) onChange(); });
  sync(); segSyncs.push(sync);
}
function refreshTitle() {
  segSyncs.forEach(f => f());
  const hints = { none: 'Спокойная торговля: успейте собрать 10 000 тилла за 150 дней.', easy: 'Соперник торгует наугад и редко покупает верблюдов.', medium: 'Соперник знает цены и выбирает выгодные сделки.', hard: 'Соперник считает на два перехода вперёд, нанимает охрану и большой караван.' };
  $('#rival-hint').textContent = hints[settings.rival];
  const saved = load('kerwen.save', null);
  $('#b-resume').hidden = !saved;
  $('#b-new').textContent = saved ? 'Новый караван' : 'В путь';
  $('#b-new').classList.toggle('primary', !saved);
  $('#b-sound').textContent = 'Звук: ' + (settings.sound ? 'вкл' : 'выкл');
  const parts = [];
  const w = Object.entries(stats.wins).filter(([, n]) => n).map(([k, n]) => `${RIVAL_NAMES[k].toLowerCase()} — ${n}`);
  if (w.length) parts.push('Победы: ' + w.join(', '));
  if (stats.best) parts.push(`Быстрее всего: ${stats.best} ${plural(stats.best, 'день', 'дня', 'дней')}`);
  const n = E.CITIES.filter(c => chron[c.id]).length;
  if (n) parts.push(`Летопись: ${n} из ${E.CITIES.length}`);
  $('#stats').innerHTML = parts.map(x => `<div>${x}</div>`).join('');
}
function start(saved) {
  S.s = saved || E.create({ seed: (Math.random() * 2 ** 31) >>> 0 || 5, rival: settings.rival });
  S.sel = null; S.auto = true; S.paused = false; finish.done = null;
  if (!saved) { chron.merv = chron.merv || false; }
  L.inited = false; L.overview = false; show('game'); renderPanel(); layout();
  if (!saved && !chron.merv) { chron.merv = true; store('kerwen.chron', chron); }
  save();
  if (S.s.pending) eventDialog(S.s.pending).then(() => { if (S.s && S.s.me.travel) travel(); });
  else if (S.s.me.travel) travel();
  else if (!saved) toast('Ваш караван в Мерве. Загляните на рынок и выберите путь на карте', 2600);
}

/* ================= ввод на карте ================= */
const drag = { active: false, pts: new Map(), moved: 0, start: null };
function cityAt(x, y) {
  let best = null, bd = 30;
  for (const c of E.CITIES) { const [cx, cy] = cityXY(c.id), d = Math.hypot(cx - x, cy - y); if (d < bd) { bd = d; best = c.id; } }
  return best;
}
cv.addEventListener('pointerdown', e => {
  ac();
  if (!S.s) return;
  cv.setPointerCapture(e.pointerId);
  const r = cv.getBoundingClientRect();
  drag.pts.set(e.pointerId, [e.clientX - r.left, e.clientY - r.top]);
  if (drag.pts.size === 1) { drag.moved = 0; drag.start = [e.clientX - r.left, e.clientY - r.top]; }
  drag.active = true;
  drag.prev = snapshot();
});
function snapshot() {
  const pts = [...drag.pts.values()];
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const d = pts.length > 1 ? Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) : 0;
  return { mx, my, d, n: pts.length };
}
cv.addEventListener('pointermove', e => {
  if (!drag.pts.has(e.pointerId)) return;
  const r = cv.getBoundingClientRect();
  drag.pts.set(e.pointerId, [e.clientX - r.left, e.clientY - r.top]);
  const now = snapshot(), pr = drag.prev;
  if (now.n !== pr.n) { drag.prev = now; return; }
  drag.moved += Math.hypot(now.mx - pr.mx, now.my - pr.my) + Math.abs(now.d - pr.d);
  if (drag.moved < 8) return;
  L.manual = true; L.overview = false;
  // точка под пальцами остаётся на месте
  const wx0 = L.cx + (pr.mx - L.w / 2) / L.sc, wy0 = L.cy + (pr.my - L.h / 2) / L.sc;
  if (now.n > 1 && pr.d > 0) L.sc = Math.max(L.fit, Math.min(L.max, L.sc * now.d / pr.d));
  L.cx = wx0 - (now.mx - L.w / 2) / L.sc; L.cy = wy0 - (now.my - L.h / 2) / L.sc;
  clampCam(false);
  drag.prev = now;
});
function endPointer(e) {
  if (!drag.pts.has(e.pointerId)) return;
  drag.pts.delete(e.pointerId);
  if (drag.pts.size) { drag.prev = snapshot(); return; }
  drag.active = false;
  if (drag.moved < 8 && e.type === 'pointerup' && drag.start) {
    const id = cityAt(drag.start[0], drag.start[1]);
    if (id) selectCity(id);
  }
}
['pointerup', 'pointercancel'].forEach(t => cv.addEventListener(t, endPointer));
cv.addEventListener('wheel', e => {
  e.preventDefault(); if (!S.s) return;
  const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  const wx0 = L.cx + (mx - L.w / 2) / L.sc, wy0 = L.cy + (my - L.h / 2) / L.sc;
  L.manual = true; L.overview = false;
  L.sc = Math.max(L.fit, Math.min(L.max, L.sc * Math.exp(-e.deltaY * 0.002)));
  L.cx = wx0 - (mx - L.w / 2) / L.sc; L.cy = wy0 - (my - L.h / 2) / L.sc; clampCam(false);
}, { passive: false });
$('#b-zoom').onclick = () => {
  L.overview = !(L.overview && !L.manual) ; aimCamera(false);
  $('#b-zoom').textContent = L.overview ? '◎' : '⤢';
  $('#b-zoom').setAttribute('aria-label', L.overview ? 'К каравану' : 'Вся карта');
};

const inHost = window.parent !== window || !!window.YardamHost;
if (inHost) $('#b-exit').hidden = false;
function exitToApp() {
  try { if (window.YardamHost && window.YardamHost.postMessage) window.YardamHost.postMessage('exit'); } catch (e) { /* нет канала */ }
  try { window.parent.postMessage({ source: 'yardam-game', game: 'kerwen', type: 'exit' }, '*'); } catch (e) { /* нет родителя */ }
}
segInit('#o-rival', 'rival', refreshTitle);
$('#b-new').onclick = () => { ac(); clearSave(); start(); };
$('#b-resume').onclick = () => { ac(); const sv = load('kerwen.save', null); if (sv) start(sv); else start(); };
$('#b-rules').onclick = () => show('rules');
$('#r-back').onclick = () => show('title');
$('#b-chron').onclick = () => { chronBack = 'title'; show('chron'); };
$('#c-back').onclick = () => { if (chronBack === 'game') { show('game'); layout(); S.paused = false; } else show('title'); };
$('#b-sound').onclick = () => { settings.sound = !settings.sound; saveSettings(); refreshTitle(); if (settings.sound) snd.coin(); };
$('#b-exit').onclick = exitToApp;
$('#g-menu').onclick = () => { S.paused = true; openModal('m-menu'); };
$('#mm-resume').onclick = () => { closeModal('m-menu'); S.paused = false; };
$('#mm-chron').onclick = () => { closeModal('m-menu'); chronBack = 'game'; show('chron'); };
$('#mm-menu').onclick = () => { closeModal('m-menu'); save(); S.token++; S.s = null; S.paused = false; show('title'); };
$('#mk-close').onclick = closeSheets;
$('#cs-close').onclick = closeSheets;
document.querySelectorAll('.sheet').forEach(sh => sh.addEventListener('click', e => { if (e.target === sh) closeSheets(); }));
$('#mx-again').onclick = () => { closeModal('m-end'); start(); };
$('#mx-menu').onclick = () => { closeModal('m-end'); S.s = null; show('title'); };
window.addEventListener('resize', () => { if (S.s) layout(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

refreshTitle();
requestAnimationFrame(t => { lastT = t; frame(t); });

/* ================= хуки для автотестов ================= */
if (TEST) {
  window.__kerwen = {
    S, E, settings, start, selectCity, go, openMarket, openCaravan, closeSheets, renderPanel, cityXY,
    // ход «автопилота»: торговля и выбор пути как у среднего бота
    autoCity() {
      const s = S.s, me = s.me; if (me.travel || s.over) return false;
      const n = s.news.length; E.botInCity(s, me, E.BOT.medium); s.news.length = Math.min(s.news.length, n);
      const to = me.travel && me.travel.to; me.travel = null;
      if (to) { S.sel = to; go.warned = true; go(); }
      renderPanel(); return !!to;
    },
  };
}
