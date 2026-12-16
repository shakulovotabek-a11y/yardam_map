/* Ahalteke — скачки на ахалтекинцах: физика забега, выносливость, дорожки и повороты, жокеи-боты.
 * Овальный ипподром 1600 м: поворот 400 м, прямая 400 м, поворот 400 м, финишная прямая 400 м.
 * Дорожка 0 — у внутренней бровки (на поворотах путь короче), 5 — внешняя.
 * Модуль без зависимостей, работает в браузере и в node (для прогонов).
 */
(function (root) {
  'use strict';

  const TRACK = { lap: 1600, R: 400 / Math.PI, laneW: 1.7, lanes: 6 };
  const DT = 1 / 60;

  // Кони. Скорость — км/ч на пределе; выносливость и разгон — множители.
  const HORSES = [
    { id: 'altyn', name: 'Altyn Ýyldyz', coat: 'golden', speed: 63, stamina: 1.0, accel: 1.0, note: 'золотистая, ровная во всём' },
    { id: 'garayel', name: 'Gara Ýel', coat: 'black', speed: 63.8, stamina: 0.86, accel: 1.0, note: 'вороной, самый быстрый, но быстро устаёт' },
    { id: 'akbulut', name: 'Ak Bulut', coat: 'cremello', speed: 62.5, stamina: 1.22, accel: 0.9, note: 'изабелловый, неутомимый на длинных дистанциях' },
    { id: 'yyldyrym', name: 'Ýyldyrym', coat: 'bay', speed: 63, stamina: 0.94, accel: 1.3, note: 'гнедой, лучший старт и рывок' },
    { id: 'gyrlacyn', name: 'Gyr Laçyn', coat: 'gray', speed: 63.2, stamina: 1.02, accel: 1.05, note: 'серый, сильный, но капризный на старте', startRisk: 0.25 },
  ];
  const RIVAL_NAMES = ['Çapar', 'Bürgüt', 'Şemal', 'Sähra', 'Gaplaň', 'Tumar', 'Merjen', 'Ýüpek', 'Gülşirin', 'Batyr', 'Dagdan', 'Ylham'];
  const COATS = ['golden', 'black', 'cremello', 'bay', 'gray', 'chestnut', 'buckskin'];

  const LEVELS = {
    easy: { stat: 0.962, noise: 0.35, smart: 0.2, whips: 0.4 },
    medium: { stat: 0.985, noise: 0.15, smart: 0.6, whips: 0.8 },
    hard: { stat: 0.998, noise: 0.05, smart: 1, whips: 1 },
    pro: { stat: 1.014, noise: 0.02, smart: 1, whips: 1 },
  };
  const STYLES = ['front', 'stalk', 'close'];

  function mix(a) { let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  function rand(r) { r.rs = (r.rs + 0x6D2B79F5) >>> 0; return mix(r.rs); }

  // ---------- геометрия ----------
  const startPos = D => (TRACK.lap - (D % TRACK.lap)) % TRACK.lap;
  const trackPos = (r, dist) => (startPos(r.D) + dist) % TRACK.lap;
  const isCurve = p => p < 400 || (p >= 800 && p < 1200);
  const laneFactor = lane => TRACK.R / (TRACK.R + lane * TRACK.laneW);

  // ---------- создание забега ----------
  // opts: { D, seed, level, horse (id), upgrades {speed,stamina,accel}, field (кол-во), playerLane }
  function create(opts) {
    const r = { v: 1, rs: (opts.seed >>> 0) || 1, D: opts.D || 1600, t: 0, phase: 'gate', count: 3, level: opts.level || 'medium', horses: [], finishOrder: [], events: [], done: false };
    const n = opts.field || 6;
    const L = LEVELS[r.level];
    const lanes = [...Array(TRACK.lanes).keys()].slice(0, n);
    // жеребьёвка дорожек
    for (let i = lanes.length - 1; i > 0; i--) { const j = Math.floor(rand(r) * (i + 1)); [lanes[i], lanes[j]] = [lanes[j], lanes[i]]; }
    const pick = HORSES.find(h => h.id === opts.horse) || HORSES[0];
    const up = opts.upgrades || { speed: 0, stamina: 0, accel: 0 };
    r.horses.push(makeHorse(r, 0, pick.name, pick.coat, {
      speed: pick.speed * (1 + 0.006 * up.speed), stamina: pick.stamina * (1 + 0.05 * up.stamina), accel: pick.accel * (1 + 0.08 * up.accel), startRisk: pick.startRisk || 0,
    }, lanes[0], true));
    const names = RIVAL_NAMES.slice();
    for (let i = 1; i < n; i++) {
      const name = names.splice(Math.floor(rand(r) * names.length), 1)[0];
      const coat = COATS[Math.floor(rand(r) * COATS.length)];
      const base = HORSES[Math.floor(rand(r) * HORSES.length)];
      const k = L.stat * (1 + (opts.boost || 0)) * (0.985 + rand(r) * 0.03);
      const h = makeHorse(r, i, name, coat, { speed: 63 * k + (base.speed - 63) * 0.5, stamina: base.stamina * (0.96 + rand(r) * 0.08) * k, accel: (0.9 + rand(r) * 0.3), startRisk: 0 }, lanes[i], false);
      h.style = STYLES[i % 3];
      h.kickBias = (rand(r) - 0.5) * 2 * L.noise;
      r.horses.push(h);
    }
    return r;
  }
  function makeHorse(r, id, name, coat, st, lane, player) {
    return {
      id, name, coat, player, num: id + 1,
      vmax: st.speed / 3.6, stam: st.stamina, acc: 3.1 * st.accel, startRisk: st.startRisk,
      dist: 0, lane, target: lane, v: 0, sta: 1, effort: 0.65, urge: false, whips: 3, whipT: 0,
      finished: false, time: 0, place: 0, phase: 0, blocked: 0, drafting: 0, react: 0, style: 'stalk', kickBias: 0, decideT: 0,
    };
  }

  // ---------- управление игроком ----------
  function setUrge(r, on) { r.horses[0].urge = !!on; }
  function laneShift(r, h, d) {
    const to = Math.max(0, Math.min(TRACK.lanes - 1, Math.round(h.target) + d));
    if (to === h.target) return false;
    h.target = to; return true;
  }
  function whip(r, h) {
    if (h.finished || r.phase !== 'race' || h.whips <= 0 || h.whipT > 0.4) return false;
    h.whips--; h.whipT = 2.4; h.sta = Math.max(0, h.sta - 0.03);
    return true;
  }
  // нажатие в момент старта даёт прыжок вперёд
  function startTap(r) {
    const h = r.horses[0];
    if (r.phase === 'gate' && r.count < 0.5 && r.count > 0) { h.react = -1; return 'early'; }
    if (r.phase === 'race' && r.t < 0.35 && h.react === 0) { h.react = 1; h.v += 2.2; return 'good'; }
    return null;
  }

  // запас сил в метрах полного хода: на длинных дистанциях его не хватает на долгий рывок,
  // а быстрому коню каждый метр обходится дороже
  const VREF = 63 / 3.6;
  function budget(r, h) { return h.stam * (250 + 0.3 * r.D) / Math.pow(h.vmax / VREF, 4); }

  // ---------- шаг симуляции ----------
  function step(r, dt) {
    dt = dt || DT;
    if (r.done) return;
    if (r.phase === 'gate') {
      r.count -= dt;
      if (r.count <= 0) {
        r.phase = 'race'; r.t = 0;
        for (const h of r.horses) if (!h.player) h.react = 0;
        const p = r.horses[0];
        if (p.react === -1) { p.v = 0; p.delay = 0.45; r.events.push({ t: 0, k: 'early' }); }
        if (p.startRisk && rand(r) < p.startRisk && p.react !== 1) { p.delay = (p.delay || 0) + 0.5; r.events.push({ t: 0, k: 'balk' }); }
        for (const h of r.horses) if (!h.player) h.delay = 0.08 + rand(r) * 0.3;
      }
      return;
    }
    r.t += dt;
    const hs = r.horses;
    for (const h of hs) if (!h.finished) decide(r, h, dt);
    for (const h of hs) {
      if (h.finished) { h.v *= 0.985; h.dist += h.v * dt; h.phase += h.v * dt / 7; continue; }
      if (h.delay > 0) { h.delay -= dt; continue; }
      const e = h.player ? (h.urge ? 1 : 0.65) : h.effort;
      let fat = 1;
      if (h.sta < 0.15) fat = 0.78 + 0.22 * (h.sta / 0.15);
      let vT = h.vmax * (0.75 + 0.25 * e) * fat * (h.whipT > 0 ? 1.06 : 1);
      // помеха впереди на той же дорожке
      h.blocked = 0; h.drafting = 0;
      for (const o of hs) {
        if (o === h) continue;
        const gap = o.dist - h.dist;
        if (gap <= 0 || Math.abs(o.lane - h.lane) > 0.7) continue;
        if (gap < 2.9) { vT = Math.min(vT, o.v + (gap - 2.4) * 2); h.blocked = 1; }
        if (gap < 7) h.drafting = 1;
      }
      const a = vT > h.v ? h.acc * (1 - Math.min(0.75, h.v / (h.vmax * 1.15))) + 0.4 : 2.5;
      h.v += Math.max(-a * dt, Math.min(a * dt, vT - h.v));
      if (h.v < 0) h.v = 0;
      // расход сил: резко растёт у предела скорости; за лидером легче
      const ratio = Math.min(1.1, h.v / h.vmax);
      let drain = Math.pow(ratio, 12) * h.v / budget(r, h);
      if (h.drafting) drain *= 0.78;
      h.sta = Math.max(0, h.sta - drain * dt);
      if (h.whipT > 0) h.whipT -= dt;
      // смена дорожки: нельзя врезаться в соседа
      if (h.lane !== h.target) {
        const dir = Math.sign(h.target - h.lane);
        const next = h.lane + dir * Math.min(Math.abs(h.target - h.lane), 1.1 * dt);
        let free = true;
        for (const o of hs) {
          if (o === h || o.finished) continue;
          if (Math.abs(o.dist - h.dist) < 2.7 && Math.abs(o.lane - next) < 0.8 && Math.sign(o.lane - h.lane) === dir) { free = false; break; }
        }
        if (free) h.lane = next; else if (h.player) { h.target = Math.round(h.lane); h.bump = 0.3; }
        else h.target = Math.round(h.lane);
      }
      if (h.bump > 0) h.bump -= dt;
      const p = trackPos(r, h.dist);
      const k = isCurve(p) ? laneFactor(h.lane) : 1;
      h.dist += h.v * dt * k;
      h.phase += h.v * dt / 7;
      if (h.dist >= r.D) {
        // точное время пересечения линии
        const over = (h.dist - r.D) / Math.max(0.1, h.v * k);
        h.finished = true; h.time = r.t - over; r.finishOrder.push(h.id); h.place = r.finishOrder.length;
        r.events.push({ t: r.t, k: 'finish', id: h.id, place: h.place });
      }
    }
    // текущие места
    const order = hs.slice().sort((a, b) => (a.finished && b.finished ? a.place - b.place : a.finished ? -1 : b.finished ? 1 : b.dist - a.dist));
    order.forEach((h, i) => { h.pos = i + 1; });
    if (hs[0].finished && !r.playerDone) { r.playerDone = true; r.playerT = r.t; }
    // забег окончен, когда финишировали все (или через 12 с после игрока)
    if (hs.every(h => h.finished) || (r.playerDone && r.t - r.playerT > 12)) {
      for (const h of order) if (!h.finished) { h.finished = true; h.place = r.finishOrder.push(h.id); h.time = r.t + (r.D - h.dist) / Math.max(5, h.v); }
      r.done = true;
    }
  }

  // ---------- жокей-бот ----------
  function decide(r, h, dt) {
    if (h.player) return;
    h.decideT -= dt;
    if (h.decideT > 0) return;
    h.decideT = 0.25;
    const L = LEVELS[r.level];
    const rem = r.D - h.dist;
    const B = budget(r, h);                            // метров полного хода на полном запасе
    const needUrge = rem / B;                          // запас, чтобы гнать до конца
    const needCruise = rem * 0.34 / B;                 // запас, чтобы дойти ровным ходом
    const want = (1 + h.kickBias) * 1.02;
    let e;
    if (h.sta >= needUrge * want) e = 1;               // финишный рывок
    else if (h.style === 'front' && h.dist < r.D * 0.55) e = 0.74;
    else if (h.style === 'close' && h.dist < r.D * 0.6) e = 0.6;
    else e = 0.66;
    if (h.sta < needCruise * 1.03) e = Math.min(e, 0.5);
    h.effort = e;
    // плеть на финише
    if (e === 1 && h.whips > 0 && rand(r) < L.whips) {
      const marks = [260, 160, 70];
      if (rem < marks[3 - h.whips] && h.whipT <= 0) whip(r, h);
    }
    // выбор дорожки
    if (rand(r) > L.smart + 0.15) return;
    const lane = Math.round(h.lane);
    const ahead = r.horses.find(o => o !== h && !o.finished && Math.abs(o.lane - h.lane) < 0.7 && o.dist > h.dist && o.dist - h.dist < 5);
    const sideFree = d => {
      const l = lane + d;
      if (l < 0 || l >= TRACK.lanes) return false;
      return !r.horses.some(o => o !== h && Math.abs(o.lane - l) < 0.8 && Math.abs(o.dist - h.dist) < 4.5);
    };
    if (ahead && (e > 0.7 || ahead.v < h.v - 0.3)) {
      if (sideFree(1)) h.target = lane + 1; else if (sideFree(-1)) h.target = lane - 1;
    } else if (lane > 0 && sideFree(-1)) {
      // к бровке — короче на поворотах, но не подрезать того, кто сзади
      const behind = r.horses.some(o => o !== h && Math.abs(o.lane - (lane - 1)) < 0.8 && o.dist < h.dist && h.dist - o.dist < 4);
      if (!behind) h.target = lane - 1;
    }
  }

  // ---------- подсказки для интерфейса ----------
  // сколько ещё метров конь способен гнать в полную силу
  function urgeRange(r, h) { return h.sta * budget(r, h) * (h.drafting ? 1.25 : 1); }
  function standings(r) { return r.horses.slice().sort((a, b) => a.pos - b.pos); }
  const fmtTime = t => { const m = Math.floor(t / 60), s = t - m * 60; return (m ? m + ':' + (s < 10 ? '0' : '') : '') + s.toFixed(2); };

  // ---------- карьера ----------
  const CUPS = [
    { id: 'c1', name: 'Кубок Ахала', D: 1000, level: 'easy', prize: 100 },
    { id: 'c2', name: 'Приз Копетдага', D: 1200, level: 'easy', prize: 140 },
    { id: 'c3', name: 'Кубок Мургаба', D: 1400, level: 'medium', prize: 180 },
    { id: 'c4', name: 'Приз Каракумов', D: 1600, level: 'medium', prize: 220, boost: 0.003 },
    { id: 'c5', name: 'Кубок Амударьи', D: 1600, level: 'hard', prize: 270, boost: 0.004 },
    { id: 'c6', name: 'Приз Каспия', D: 2000, level: 'hard', prize: 320, boost: 0.009 },
    { id: 'c7', name: 'Весенний кубок', D: 2000, level: 'pro', prize: 380, boost: 0.008 },
    { id: 'c8', name: 'Большой приз', D: 2400, level: 'pro', prize: 500, boost: 0.013 },
  ];
  const PRIZE_SHARE = [1, 0.6, 0.4, 0.2, 0.1, 0.1];
  const upgradeCost = lvl => 80 + lvl * 70;
  const MAX_UP = 5;

  const api = { budget, TRACK, DT, HORSES, LEVELS, CUPS, PRIZE_SHARE, MAX_UP, upgradeCost, create, step, setUrge, laneShift, whip, startTap, trackPos, isCurve, startPos, urgeRange, standings, fmtTime, laneFactor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AhaltekeEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
