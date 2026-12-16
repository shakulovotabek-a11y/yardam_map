/*
 * Ýaryş 3D — офлайн 3D-гонки для приложения Yardam.
 * Никаких внешних ресурсов: машины, трассы и окружение строятся процедурно,
 * поэтому пакет игры — это index.html + game.js + three.min.js.
 *
 * Физика — «велосипедная» модель автомобиля: углы увода шин, упрощённая
 * формула Пасейки (пик сцепления и срыв в занос), перенос веса при разгоне и
 * торможении, круг трения (газ в повороте у заднеприводных уводит зад),
 * руль, чувствительный к скорости. Бот ездит на той же физике.
 */
(() => {
'use strict';
const T = window.THREE;
const $ = s => document.querySelector(s);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
const G = 9.81;

/* ---------------- хранилище (может быть недоступно) ---------------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('yarysh3d.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('yarysh3d.' + k, JSON.stringify(v)); } catch (e) { /* без сохранения */ } }
};

/* ---------------- шум и случайность ---------------- */
function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
function hash2(x, y) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v) * 2 - 1;
}
const fbm = (x, y) => noise(x, y) * 0.6 + noise(x * 2.1 + 5.2, y * 2.1 + 1.3) * 0.28 + noise(x * 4.3 + 9.1, y * 4.3 + 7.7) * 0.12;

/* ================================================================
 *  МАШИНЫ
 * ================================================================ */
const CARS = [
  { id: 'ahal', name: 'Ахал GT', tag: 'Спорт-купе', body: 'coupe',
    desc: 'Сбалансированное купе. Прощает ошибки — лучший выбор для начала.',
    color: 0x1E7A4F, accent: 0xE8C24A, rim: 0xD8D8D2,
    mass: 1250, power: 150e3, fmax: 9500, cd: 0.75, crr: 14, mu: 1.05, drive: 'rwd', steer: 0.6, offroad: 0.62, df: .35 },
  { id: 'yyldyrym', name: 'Ак Ылдырым', tag: 'Гиперкар', body: 'hyper',
    desc: '«Белая молния»: самая высокая максималка, но на выходе из поворота газ нужно дозировать.',
    color: 0xF1F1EC, accent: 0xC9A227, rim: 0x2A2A2A,
    mass: 1300, power: 260e3, fmax: 11000, cd: 0.62, crr: 14, mu: 0.98, drive: 'rwd', steer: 0.55, offroad: 0.5, df: 1.0 },
  { id: 'darwaza', name: 'Дарваза V8', tag: 'Маслкар', body: 'muscle',
    desc: 'Тяжёлый V8 на 300 л.с.: мощно тянет на скорости, а ручник легко бросает его в красивый занос.',
    color: 0xD9481F, accent: 0x1B1B1B, rim: 0xBFBFBF,
    mass: 1550, power: 230e3, fmax: 13500, cd: 0.95, crr: 16, mu: 0.9, drive: 'rwd', steer: 0.58, offroad: 0.55, df: .2 },
  { id: 'raptor', name: 'Каракум Раптор', tag: 'Раллийный багги', body: 'buggy',
    desc: 'Полный привод и длинные ходы подвески — по песку и гравию почти не теряет скорость.',
    color: 0xD8B25A, accent: 0x2C2C2C, rim: 0x3A3A3A,
    mass: 1150, power: 160e3, fmax: 10500, cd: 1.05, crr: 16, mu: 1.0, drive: 'awd', steer: 0.62, offroad: 0.94, df: .1 },
  { id: 'merv', name: 'Мерв E', tag: 'Электро-родстер', body: 'roadster',
    desc: 'Лёгкий полноприводный электрородстер: мгновенный момент и лучшая управляемость в шпильках.',
    color: 0x2F6FD6, accent: 0x7FE6FF, rim: 0xEDEDED,
    mass: 950, power: 120e3, fmax: 9800, cd: 0.7, crr: 12, mu: 1.12, drive: 'awd', steer: 0.66, offroad: 0.6, electric: true, df: .4 },
];
CARS.forEach(c => {
  c.top = Math.pow(c.power / c.cd, 1 / 3);           // м/с, где мощность = сопротивление воздуха
  let v = 0, t = 0, a = 0;
  while (v < 27.78 && t < 20) {                       // тот же трекшн-контроль и перенос веса, что в гонке
    const Nd = c.drive === 'awd' ? c.mass * G : c.mass * (G * 1.2 / 2.6 + a * .45 / 2.6);
    const F = Math.min(c.fmax, c.mu * Nd * .95, c.power / Math.max(v, 1)) - c.cd * v * v - c.crr * v;
    a = F / c.mass; v += a * 0.01; t += 0.01;
  }
  c.acc = t;                                          // 0–100 км/ч, с
});

const BODIES = {
  coupe:    { L: 4.4, W: 1.9, r: 0.34, axF: 1.35, axR: -1.35,
              body: [[-2.2, .32], [2.2, .32], [2.25, .58], [2.0, .78], [.9, .92], [-1.7, .98], [-2.22, .9]],
              cab: [[.95, .9], [.15, 1.32], [-.95, 1.35], [-1.75, .97]], cabW: .8 },
  hyper:    { L: 4.6, W: 2.0, r: 0.36, axF: 1.45, axR: -1.4,
              body: [[-2.3, .3], [2.3, .3], [2.38, .46], [1.3, .74], [-1.7, .9], [-2.32, .84]],
              cab: [[1.25, .72], [.35, 1.1], [-.75, 1.12], [-1.6, .88]], cabW: .72, wing: true },
  muscle:   { L: 4.8, W: 2.0, r: 0.38, axF: 1.5, axR: -1.45,
              body: [[-2.4, .38], [2.4, .38], [2.45, .82], [.55, .95], [-2.42, 1.0]],
              cab: [[.5, .93], [-.15, 1.42], [-1.25, 1.42], [-1.95, .99]], cabW: .82, scoop: true },
  buggy:    { L: 3.9, W: 2.0, r: 0.47, axF: 1.3, axR: -1.3,
              body: [[-1.85, .6], [1.9, .6], [1.98, .86], [1.25, 1.0], [-1.85, 1.05]], cage: true },
  roadster: { L: 4.0, W: 1.82, r: 0.33, axF: 1.3, axR: -1.3,
              body: [[-2.0, .3], [2.0, .3], [2.06, .52], [.7, .76], [-.3, .82], [-2.0, .8]], open: true },
};

function extrudeProfile(pts, width, bevel) {
  const sh = new T.Shape();
  pts.forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1]));
  const g = new T.ExtrudeGeometry(sh, { depth: width, bevelEnabled: !!bevel, bevelThickness: bevel || 0,
    bevelSize: bevel || 0, bevelSegments: 2, steps: 1, curveSegments: 1 });
  g.rotateY(-Math.PI / 2);          // профиль: x — вперёд → +z; глубина — ширина по x
  g.translate(width / 2, 0, 0);
  return g;
}

function buildCarMesh(spec) {
  const B = BODIES[spec.body];
  const root = new T.Group(), body = new T.Group();
  root.add(body);
  const paint = new T.MeshPhongMaterial({ color: spec.color, shininess: 90, specular: 0x666666 });
  const accent = new T.MeshPhongMaterial({ color: spec.accent, shininess: 60 });
  const glass = new T.MeshPhongMaterial({ color: 0x12202A, shininess: 120, specular: 0xAAAAAA });
  const dark = new T.MeshLambertMaterial({ color: 0x1A1A1A });
  const mesh = (g, m) => { const o = new T.Mesh(g, m); o.castShadow = true; body.add(o); return o; };

  mesh(extrudeProfile(B.body, B.W - 0.1, 0.05), paint);
  if (B.cab) {
    mesh(extrudeProfile(B.cab, B.W * B.cabW, 0.03), glass);
    const c = B.cab;
    mesh(extrudeProfile([c[1], c[2], [c[2][0] + .06, c[2][1] - .09], [c[1][0] - .06, c[1][1] - .09]], B.W * B.cabW + .04), paint);
  }
  const box = (w, h, d, x, y, z, m) => { const o = mesh(new T.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; };
  if (B.wing) {
    box(.08, .3, .08, .6, 1.02, -2.0, dark); box(.08, .3, .08, -.6, 1.02, -2.0, dark);
    box(B.W - .1, .05, .42, 0, 1.18, -2.05, accent);
  }
  if (B.scoop) {
    box(.7, .14, .9, 0, .98, 1.3, accent);
    box(.22, .02, 1.75, .28, .965, 1.45, accent); box(.22, .02, 1.75, -.28, .965, 1.45, accent);
  }
  if (B.cage) {
    const tube = new T.CylinderGeometry(.045, .045, 1, 6);
    const bar = (a, b) => {
      const o = mesh(tube, accent), va = new T.Vector3(...a), vb = new T.Vector3(...b);
      o.position.copy(va).add(vb).multiplyScalar(.5);
      o.scale.y = va.distanceTo(vb);
      o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    };
    const x = .78, yT = 1.75;
    [[x, 1.0, .8, x, yT, .1], [-x, 1.0, .8, -x, yT, .1], [x, 1.02, -1.3, x, yT, -.8], [-x, 1.02, -1.3, -x, yT, -.8],
     [x, yT, .1, -x, yT, .1], [x, yT, -.8, -x, yT, -.8], [x, yT, .1, x, yT, -.8], [-x, yT, .1, -x, yT, -.8],
     [x, yT, .1, -x, yT, -.8]].forEach(p => bar(p.slice(0, 3), p.slice(3)));
    const helmet = mesh(new T.SphereGeometry(.24, 12, 8), new T.MeshPhongMaterial({ color: 0xF4F4F4, shininess: 80 }));
    helmet.position.set(0, 1.38, -.45);
    for (let i = 0; i < 4; i++) box(.22, .14, .1, -.36 + i * .24, yT + .1, .12, new T.MeshBasicMaterial({ color: 0xFFF6D0 }));
    const spare = mesh(new T.CylinderGeometry(.42, .42, .26, 14), dark);
    spare.rotation.x = Math.PI / 2; spare.position.set(0, 1.1, -1.95);
  }
  if (B.open) {
    const ws = box(B.W * .78, .34, .04, 0, .96, .55, glass); ws.rotation.x = -.5;
    box(.08, .32, .08, .42, 1.0, -.45, dark); box(.08, .32, .08, -.42, 1.0, -.45, dark);
    const helmet = mesh(new T.SphereGeometry(.21, 12, 8), new T.MeshPhongMaterial({ color: 0x1A1F2E, shininess: 90 }));
    helmet.position.set(.38, 1.06, -.15);
    const glow = new T.MeshBasicMaterial({ color: spec.accent });
    box(.03, .05, 3.2, B.W / 2 - .02, .45, 0, glow); box(.03, .05, 3.2, -B.W / 2 + .02, .45, 0, glow);
  }
  // фары и стопы
  const head = new T.MeshBasicMaterial({ color: 0xFFF8DC }), tail = new T.MeshBasicMaterial({ color: 0xE0281E });
  const fy = B.body[2][1] - .1, ry = B.body[B.body.length - 1][1] - .16;
  box(.36, .1, .06, B.W * .3, fy, B.L / 2 + .03, head); box(.36, .1, .06, -B.W * .3, fy, B.L / 2 + .03, head);
  box(.4, .09, .06, B.W * .3, ry, -B.L / 2 - .02, tail); box(.4, .09, .06, -B.W * .3, ry, -B.L / 2 - .02, tail);
  // контактная тень
  const blob = new T.Mesh(new T.PlaneGeometry(B.W + .3, B.L + .3),
    new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .32, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = .03; root.add(blob);
  // колёса
  const tireG = new T.CylinderGeometry(B.r, B.r, .32, 18); tireG.rotateZ(Math.PI / 2);
  const rimG = new T.CylinderGeometry(B.r * .62, B.r * .62, .34, 10); rimG.rotateZ(Math.PI / 2);
  const spokeG = new T.BoxGeometry(.35, B.r * 1.15, .09);
  const rimM = new T.MeshPhongMaterial({ color: spec.rim, shininess: 70 });
  const wheels = [];
  [[1, B.axF], [-1, B.axF], [1, B.axR], [-1, B.axR]].forEach(([sx, z], i) => {
    const pivot = new T.Group(); pivot.position.set(sx * (B.W / 2 - .1), B.r, z);
    const w = new T.Group();
    const t = new T.Mesh(tireG, dark); t.castShadow = true; w.add(t);
    w.add(new T.Mesh(rimG, rimM));
    const sp = new T.Mesh(spokeG, rimM); w.add(sp);
    const sp2 = sp.clone(); sp2.rotation.x = Math.PI / 2; w.add(sp2);
    pivot.add(w); root.add(pivot);
    wheels.push({ pivot, w, front: i < 2 });
  });
  root.userData = { body, wheels, B };
  return root;
}

/* ================================================================
 *  ЛОКАЦИИ И ТРАССЫ
 * ================================================================ */
const LOCS = [
  { id: 'karakum', name: 'Каракумы', kind: 'Пустыня',
    desc: 'Быстрые дуги среди барханов, вдали горит кратер «Врата ада». Песок за обочиной вязкий.',
    pts: [[0, 0], [260, -30], [430, 50], [470, 210], [370, 330], [210, 290], [110, 380], [-70, 420], [-230, 330], [-300, 170], [-210, 60], [-120, -30]],
    half: 9, barrier: 15, post: [0xD8452F, 0xF2EEE6],
    elev: u => 3 * Math.sin(TAU * 2 * u) + 1.5 * Math.sin(TAU * 5 * u + 1),
    sky: [0x4F92D6, 0xF1D7A2], fog: [160, 760], sun: [0xFFF0D0, 1.15, -0.5, 0.75, 0.35], hemi: [0xFFF4DC, 0xC8A06A, 0.75],
    road: 0xB8B2A8, art: ['#E9C987', '#C9944D'] },
  { id: 'kopetdag', name: 'Копетдаг', kind: 'Горы',
    desc: 'Серпантин в ущелье: шпильки, подъёмы и спуски с перепадом 70 м. Отбойники у самой дороги.',
    pts: [[0, 0], [180, -30], [300, 40], [260, 150], [120, 170], [70, 260], [200, 330], [340, 300], [420, 420], [260, 520], [60, 500], [-120, 420], [-160, 270], [-50, 215], [-40, 165], [-200, 100], [-160, -20]],
    half: 7, barrier: 3.2, post: [0xE8E8E8, 0x222222],
    elev: u => 26 * Math.sin(TAU * u) + 9 * Math.sin(TAU * 3 * u + .7),
    sky: [0x3E7CC8, 0xC9DCEB], fog: [140, 820], sun: [0xFFFFFF, 1.1, .45, .8, .3], hemi: [0xDDEBFF, 0x6B6048, .7],
    road: 0x9E9E9E, art: ['#9CB7D3', '#6E6656'] },
  { id: 'forest', name: 'Арчовый лес', kind: 'Лес',
    desc: 'Узкая техничная дорога в лесах Сюнт-Хасардага. Туман и деревья у самой обочины.',
    pts: [[0, 0], [200, 0], [300, 80], [260, 200], [340, 300], [240, 400], [100, 360], [0, 440], [-140, 400], [-160, 270], [-50, 225], [-50, 170], [-160, 100], [-120, 0]],
    half: 6.5, barrier: 9, post: [0x6B4A2E, 0xC9B28A],
    elev: u => 6 * Math.sin(TAU * 2 * u + .5) + 3 * Math.sin(TAU * 5 * u),
    sky: [0x7E9DB2, 0xBACBC4], fog: [40, 330], sun: [0xFFF6E0, .85, .3, .9, -.2], hemi: [0xD8E8DA, 0x3E5A34, .85],
    road: 0x8F918C, art: ['#6F9A6A', '#2F4F2C'] },
  { id: 'awaza', name: 'Аваза', kind: 'Побережье',
    desc: 'Закат над Каспием: длинная прямая вдоль моря, пальмы и быстрые связки у отелей.',
    pts: [[0, 0], [500, 0], [620, 80], [600, 200], [450, 230], [350, 170], [200, 220], [60, 180], [-60, 240], [-160, 170], [-130, 60]],
    half: 9, barrier: 14, post: [0x2F6FD6, 0xF2F2F2],
    elev: u => 3 + 1.5 * Math.sin(TAU * 3 * u),
    sky: [0x3B4F8C, 0xF4A766], fog: [180, 900], sun: [0xFFC48A, 1.1, -.25, .32, -.9], hemi: [0xFFD6B0, 0x50607A, .8],
    road: 0xA6A4A6, art: ['#F4A766', '#3B4F8C'] },
];

function sampleCurve(loc) {
  const c = new T.CatmullRomCurve3(loc.pts.map(p => new T.Vector3(p[0], 0, p[1])), true, 'centripetal');
  const len = c.getLength(), N = Math.round(len / 2);
  return { len, N, pts: c.getSpacedPoints(N).slice(0, N) };
}

function buildTrack(loc) {
  const { len, N, pts: raw } = sampleCurve(loc);
  const ds = len / N, P = [];
  for (let i = 0; i < N; i++) {
    const a = raw[(i - 1 + N) % N], b = raw[(i + 1) % N];
    let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz); tx /= l; tz /= l;
    P.push({ x: raw[i].x, z: raw[i].z, y: loc.elev(i / N), s: i * ds, tx, tz, nx: tz, nz: -tx, k: 0 });
  }
  // кривизна (+ влево); левый поворот даёт отрицательное векторное произведение касательных
  for (let i = 0; i < N; i++) {
    const a = P[(i - 3 + N) % N], b = P[(i + 3) % N];
    P[i].k = -(a.tx * b.tz - a.tz * b.tx) / (6 * ds);
  }
  const smoothArr = (arr, w) => arr.map((_, i) => { let s = 0; for (let k = -w; k <= w; k++) s += arr[(i + k + N) % N]; return s / (2 * w + 1); });
  const k = P.map(p => p.k);
  const kSm = smoothArr(k, 4);
  // идеальная траектория: к внутренней кромке в апексе
  const line = smoothArr(smoothArr(k, 18).map(v => clamp(v * 1100, -1, 1) * loc.half * .55), 10);
  const kLine = smoothArr(kSm.map(v => v * .82), 3);
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  P.forEach(p => { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); });
  return { pts: P, N, ds, len, half: loc.half, barrier: loc.barrier, kSm, line, kLine, bounds: { minX, maxX, minZ, maxZ } };
}

// ближайшая точка трассы: окно поиска вокруг подсказки (или полный проход)
function nearest(tr, x, z, hint) {
  const P = tr.pts, N = tr.N;
  let best = Infinity, bi = 0;
  if (hint == null) {
    for (let i = 0; i < N; i += 4) { const dx = P[i].x - x, dz = P[i].z - z, d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } }
    hint = bi; best = Infinity;
  }
  for (let k = -24; k <= 24; k++) {
    const i = (hint + k + N) % N, dx = P[i].x - x, dz = P[i].z - z, d = dx * dx + dz * dz;
    if (d < best) { best = d; bi = i; }
  }
  const p = P[bi], dx = x - p.x, dz = z - p.z;
  const along = dx * p.tx + dz * p.tz, lat = dx * p.nx + dz * p.nz;
  const q = P[(bi + (along >= 0 ? 1 : N - 1)) % N];
  const y = lerp(p.y, q.y, clamp(Math.abs(along) / tr.ds, 0, 1));
  let s = p.s + along; if (s < 0) s += tr.len; if (s >= tr.len) s -= tr.len;
  return { i: bi, s, lat, d: Math.abs(lat), y };
}

/* ---------------- мир: рельеф, дорога, окружение ---------------- */
function terrainFn(loc, tr) {
  const H = tr.half;
  switch (loc.id) {
    case 'karakum': return (x, z, d, ry) => {
      const w = smooth(H + 5, H + 40, d);
      const dunes = 5 * Math.sin(x * .018 + Math.sin(z * .011) * 2.2) * Math.cos(z * .014) + 4 * fbm(x * .01, z * .01) + 2;
      return lerp(ry - .2, dunes + ry * .4, w);
    };
    case 'kopetdag': return (x, z, d, ry) => {
      const w = smooth(H + 5, H + 30, d);
      const wall = (d - H - 5) * .55 * (.7 + .5 * fbm(x * .006, z * .006)) + 22 * Math.max(0, fbm(x * .004 + 3, z * .004));
      return ry - .2 + w * wall;
    };
    case 'forest': return (x, z, d, ry) => {
      const w = smooth(H + 5, H + 30, d);
      return ry - .2 + w * (7 * fbm(x * .008, z * .008) + 2);
    };
    default: return (x, z, d, ry) => {           // Аваза: море на юге (z < −30)
      const w = smooth(H + 5, H + 30, d);
      const base = z > -15 ? 2.6 + (z + 15) * .015 + 1.2 * fbm(x * .01, z * .01) : 2.6 + (z + 15) * .14;
      return lerp(ry - .2, base, w);
    };
  }
}

function terrainColor(loc, h, slope, d, H, x, z) {
  const n = noise(x * .05, z * .05) * .5 + .5;
  const c = new T.Color();
  switch (loc.id) {
    case 'karakum':
      c.setRGB(lerp(.82, .9, n), lerp(.66, .74, n), lerp(.43, .5, n));
      if (d < H + 6) c.multiplyScalar(.9);
      break;
    case 'kopetdag': {
      const rock = new T.Color(lerp(.45, .55, n), lerp(.41, .48, n), lerp(.35, .4, n));
      const grass = new T.Color(lerp(.4, .48, n), lerp(.48, .56, n), lerp(.27, .32, n));
      c.copy(grass).lerp(rock, smooth(.35, .75, slope));
      if (h > 62 + n * 12) c.setRGB(.93, .94, .96);
      break;
    }
    case 'forest':
      c.setRGB(lerp(.22, .3, n), lerp(.36, .44, n), lerp(.18, .22, n));
      if (d < H + 5) c.setRGB(.42, .36, .26);
      break;
    default:
      if (h < 3.4 && z < -4) c.setRGB(lerp(.86, .92, n), lerp(.76, .82, n), lerp(.58, .64, n));
      else c.setRGB(lerp(.42, .5, n), lerp(.55, .62, n), lerp(.3, .35, n));
      if (h < 0) c.setRGB(.55, .55, .45);
  }
  return c;
}

function buildHeightmap(loc, tr) {
  const b = tr.bounds, M = 360, step = 6;
  const x0 = b.minX - M, z0 = b.minZ - M;
  const nx = Math.ceil((b.maxX - b.minX + 2 * M) / step) + 1, nz = Math.ceil((b.maxZ - b.minZ + 2 * M) / step) + 1;
  const h = new Float32Array(nx * nz), dist = new Float32Array(nx * nz);
  const f = terrainFn(loc, tr), P = tr.pts, N = tr.N, farY = loc.id === 'awaza' ? -6 : loc.id === 'kopetdag' ? 40 : 1;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * step, z = z0 + j * step;
    let best = Infinity, bi = 0;
    for (let k = 0; k < N; k += 8) { const dx = P[k].x - x, dz = P[k].z - z, d = dx * dx + dz * dz; if (d < best) { best = d; bi = k; } }
    const nr = nearest(tr, x, z, bi);
    let y = f(x, z, nr.d, nr.y);
    const edge = Math.min(i, j, nx - 1 - i, nz - 1 - j) * step;
    y = lerp(farY, y, smooth(0, 90, edge));
    h[j * nx + i] = y; dist[j * nx + i] = nr.d;
  }
  return { x0, z0, step, nx, nz, h, dist, farY };
}
function hmSample(hm, x, z) {
  const fx = clamp((x - hm.x0) / hm.step, 0, hm.nx - 1.001), fz = clamp((z - hm.z0) / hm.step, 0, hm.nz - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, n = hm.nx, H = hm.h;
  return lerp(lerp(H[j * n + i], H[j * n + i + 1], u), lerp(H[(j + 1) * n + i], H[(j + 1) * n + i + 1], u), v);
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}

// слияние простых геометрий с цветом вершин — для InstancedMesh
function mergeColored(parts) {
  const pos = [], nor = [], col = [];
  parts.forEach(({ geo, color, m }) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    g.computeVertexNormals();
    const p = g.attributes.position.array, n = g.attributes.normal.array, c = new T.Color(color);
    for (let i = 0; i < p.length; i += 3) { pos.push(p[i], p[i + 1], p[i + 2]); nor.push(n[i], n[i + 1], n[i + 2]); col.push(c.r, c.g, c.b); }
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  return g;
}
const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) =>
  new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(s, s, s));

const PROPS = {
  shrub: () => mergeColored([{ geo: new T.IcosahedronGeometry(1, 0), color: 0x6E7A3A, m: M4(0, .5, 0, 0, 0, 0, 1) }]),
  rock: () => mergeColored([{ geo: new T.DodecahedronGeometry(1, 0), color: 0x8A8172 }]),
  conifer: () => mergeColored([
    { geo: new T.CylinderGeometry(.18, .25, 1.6, 6), color: 0x5A3E28, m: M4(0, .8, 0) },
    { geo: new T.ConeGeometry(1.6, 3.2, 7), color: 0x2E5A32, m: M4(0, 2.8, 0) },
    { geo: new T.ConeGeometry(1.25, 2.6, 7), color: 0x33663A, m: M4(0, 4.2, 0) },
    { geo: new T.ConeGeometry(.85, 2.0, 7), color: 0x3A7040, m: M4(0, 5.5, 0) }]),
  juniper: () => mergeColored([
    { geo: new T.CylinderGeometry(.15, .22, 1, 5), color: 0x5A4632, m: M4(0, .5, 0) },
    { geo: new T.IcosahedronGeometry(1.2, 0), color: 0x3E5A38, m: M4(0, 1.8, 0, 0, 0, 0, 1) }]),
  palm: () => {
    const parts = [{ geo: new T.CylinderGeometry(.16, .26, 7, 6), color: 0x8A6A44, m: M4(.35, 3.5, 0, 0, 0, -.1) }];
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * TAU;
      const leaf = new T.ConeGeometry(.45, 3.4, 4); leaf.scale(1, 1, .25);
      parts.push({ geo: leaf, color: 0x3F7F3A, m: new T.Matrix4().makeTranslation(.7, 7, 0)
        .multiply(new T.Matrix4().makeRotationY(a)).multiply(new T.Matrix4().makeRotationZ(-1.95)).multiply(new T.Matrix4().makeTranslation(0, 1.6, 0)) });
    }
    return mergeColored(parts);
  },
  building: () => mergeColored([{ geo: new T.BoxGeometry(1, 1, 1), color: 0xFFFFFF, m: M4(0, .5, 0) }]),
  peak: () => mergeColored([
    { geo: new T.ConeGeometry(1, 1, 7), color: 0x6E665A, m: M4(0, .5, 0) },
    { geo: new T.ConeGeometry(.36, .36, 7), color: 0xF1F3F6, m: M4(0, .83, 0) }]),
};

function instanced(scene, geo, items, opts = {}) {
  if (!items.length) return;
  const mat = new T.MeshLambertMaterial({ vertexColors: true, fog: opts.fog !== false });
  const im = new T.InstancedMesh(geo, mat, items.length);
  items.forEach((it, i) => {
    im.setMatrixAt(i, M4(it.x, it.y, it.z, it.rx || 0, it.ry || 0, it.rz || 0, 1).scale(new T.Vector3(it.sx || it.s, it.sy || it.s, it.sz || it.s)));
    if (it.color != null) im.setColorAt(i, new T.Color(it.color));
  });
  im.castShadow = !!opts.shadow; im.receiveShadow = !!opts.receive;
  scene.add(im);
  return im;
}

function buildWorld(loc) {
  const tr = buildTrack(loc), hm = buildHeightmap(loc, tr);
  const scene = new T.Scene(), P = tr.pts, N = tr.N, H = tr.half, R = rng(loc.id.length * 7919 + N);
  scene.fog = new T.Fog(loc.sky[1], loc.fog[0], loc.fog[1]);

  // небо
  const skyG = new T.SphereGeometry(1800, 24, 14), cTop = new T.Color(loc.sky[0]), cHor = new T.Color(loc.sky[1]);
  const sc = [];
  for (let i = 0; i < skyG.attributes.position.count; i++) {
    const y = skyG.attributes.position.getY(i) / 1800, c = cHor.clone().lerp(cTop, smooth(0, .55, y));
    sc.push(c.r, c.g, c.b);
  }
  skyG.setAttribute('color', new T.Float32BufferAttribute(sc, 3));
  scene.add(new T.Mesh(skyG, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false })));

  // свет
  scene.add(new T.HemisphereLight(loc.hemi[0], loc.hemi[1], loc.hemi[2]));
  const sun = new T.DirectionalLight(loc.sun[0], loc.sun[1]);
  const sunDir = new T.Vector3(loc.sun[2], loc.sun[3], loc.sun[4]).normalize();
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 260 });
  sun.shadow.bias = -0.0008;
  scene.add(sun, sun.target);
  if (loc.id === 'awaza') {
    const disc = new T.Mesh(new T.CircleGeometry(60, 32), new T.MeshBasicMaterial({ color: 0xFFD9A0, fog: false }));
    disc.position.copy(sunDir.clone().multiplyScalar(1600)); disc.lookAt(0, 0, 0); scene.add(disc);
  }

  // рельеф
  const tg = new T.BufferGeometry(), tp = [], tc = [], ti = [];
  for (let j = 0; j < hm.nz; j++) for (let i = 0; i < hm.nx; i++) {
    const x = hm.x0 + i * hm.step, z = hm.z0 + j * hm.step, k = j * hm.nx + i, y = hm.h[k];
    const sx = (hm.h[j * hm.nx + Math.min(i + 1, hm.nx - 1)] - hm.h[j * hm.nx + Math.max(i - 1, 0)]) / (2 * hm.step);
    const sz = (hm.h[Math.min(j + 1, hm.nz - 1) * hm.nx + i] - hm.h[Math.max(j - 1, 0) * hm.nx + i]) / (2 * hm.step);
    tp.push(x, y, z);
    const c = terrainColor(loc, y, Math.hypot(sx, sz), hm.dist[k], H, x, z); tc.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < hm.nz - 1; j++) for (let i = 0; i < hm.nx - 1; i++) {
    const a = j * hm.nx + i, b = a + 1, c = a + hm.nx, d = c + 1;
    ti.push(a, c, b, b, c, d);
  }
  tg.setAttribute('position', new T.Float32BufferAttribute(tp, 3));
  tg.setAttribute('color', new T.Float32BufferAttribute(tc, 3));
  tg.setIndex(ti); tg.computeVertexNormals();
  const terrain = new T.Mesh(tg, new T.MeshLambertMaterial({ vertexColors: true }));
  terrain.receiveShadow = true; scene.add(terrain);
  const far = new T.Mesh(new T.PlaneGeometry(8000, 8000), new T.MeshLambertMaterial({ color: new T.Color(tc[0], tc[1], tc[2]) }));
  far.rotation.x = -Math.PI / 2; far.position.y = hm.farY - .5; scene.add(far);

  // дорога
  const roadTex = canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#5c5c5e'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 70 + Math.random() * 40 | 0; g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.fillStyle = '#EDEDED'; g.fillRect(10, 0, 7, h); g.fillRect(w - 17, 0, 7, h);
    g.fillStyle = '#E8D27A'; g.fillRect(w / 2 - 3, 0, 6, h * .45);
  });
  roadTex.anisotropy = 8;
  const rp = [], ruv = [], ri = [];
  for (let i = 0; i <= N; i++) {
    const p = P[i % N], s = i * tr.ds;
    rp.push(p.x + p.nx * H, p.y + .02, p.z + p.nz * H, p.x - p.nx * H, p.y + .02, p.z - p.nz * H);
    ruv.push(0, s / 16, 1, s / 16);
    if (i < N) { const a = i * 2; ri.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const rg = new T.BufferGeometry();
  rg.setAttribute('position', new T.Float32BufferAttribute(rp, 3));
  rg.setAttribute('uv', new T.Float32BufferAttribute(ruv, 2));
  rg.setIndex(ri); rg.computeVertexNormals();
  const road = new T.Mesh(rg, new T.MeshLambertMaterial({ map: roadTex, color: loc.road, side: T.DoubleSide }));
  road.receiveShadow = true; scene.add(road);

  // поребрики в поворотах
  const cp = [], cc = [], red = new T.Color(0xD23A2A), white = new T.Color(0xF2F2F2);
  for (let i = 0; i < N; i++) {
    if (Math.abs(tr.kSm[i]) < 1 / 110) continue;
    const p = P[i], q = P[(i + 1) % N], col = (i >> 1) % 2 ? red : white;
    [1, -1].forEach(sd => {
      const a = [p.x + p.nx * sd * (H - .2), p.y + .05, p.z + p.nz * sd * (H - .2)], b = [p.x + p.nx * sd * (H + 1.2), p.y + .05, p.z + p.nz * sd * (H + 1.2)];
      const c2 = [q.x + q.nx * sd * (H - .2), q.y + .05, q.z + q.nz * sd * (H - .2)], d = [q.x + q.nx * sd * (H + 1.2), q.y + .05, q.z + q.nz * sd * (H + 1.2)];
      cp.push(...a, ...c2, ...b, ...b, ...c2, ...d);
      for (let k = 0; k < 6; k++) cc.push(col.r, col.g, col.b);
    });
  }
  if (cp.length) {
    const cg = new T.BufferGeometry();
    cg.setAttribute('position', new T.Float32BufferAttribute(cp, 3));
    cg.setAttribute('color', new T.Float32BufferAttribute(cc, 3));
    cg.computeVertexNormals();
    scene.add(new T.Mesh(cg, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })));
  }

  // старт/финиш: клетка и арка
  const checker = canvasTex(128, 32, (g, w, h) => { for (let y = 0; y < 2; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#111' : '#F4F4F4'; g.fillRect(x * 16, y * 16, 16, 16); } });
  checker.repeat.set(Math.round(H / 2), 1);
  const p0 = P[0], ang0 = Math.atan2(p0.tx, p0.tz);
  const line = new T.Mesh(new T.PlaneGeometry(2 * H, 3), new T.MeshLambertMaterial({ map: checker }));
  line.rotation.order = 'YXZ'; line.rotation.set(-Math.PI / 2, ang0, 0); line.position.set(p0.x, p0.y + .04, p0.z); scene.add(line);
  const gantry = new T.Group(); gantry.position.set(p0.x, p0.y, p0.z); gantry.rotation.y = ang0;
  const gm = new T.MeshLambertMaterial({ color: 0x2A2F2B });
  [-1, 1].forEach(sd => { const post = new T.Mesh(new T.BoxGeometry(.5, 6.5, .5), gm); post.position.set(sd * (H + 1.5), 3.25, 0); post.castShadow = true; gantry.add(post); });
  const banner = canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = '#1E7A4F'; g.fillRect(0, 0, w, h); g.fillStyle = '#E8C24A'; g.fillRect(0, h - 6, w, 6);
    g.fillStyle = '#fff'; g.font = 'italic 900 36px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ÝARYŞ · СТАРТ / ФИНИШ', w / 2, h / 2);
  });
  banner.wrapS = banner.wrapT = T.ClampToEdgeWrapping;
  const bm = new T.Mesh(new T.BoxGeometry(2 * H + 3.5, 1.3, .4), [gm, gm, gm, gm, new T.MeshBasicMaterial({ map: banner }), new T.MeshBasicMaterial({ map: banner })]);
  bm.position.y = 6; gantry.add(bm); scene.add(gantry);

  // ограждение: столбики или отбойник
  const posts = [];
  for (let i = 0; i < N; i += loc.id === 'kopetdag' ? 2 : 5) {
    const p = P[i];
    [1, -1].forEach(sd => {
      const x = p.x + p.nx * sd * (H + tr.barrier), z = p.z + p.nz * sd * (H + tr.barrier);
      posts.push({ x, y: p.y, z, s: 1, sx: .25, sy: 1.1, sz: .25, color: (i / 5 | 0) % 2 ? loc.post[0] : loc.post[1] });
    });
  }
  instanced(scene, mergeColored([{ geo: new T.BoxGeometry(1, 1, 1), color: 0xFFFFFF, m: M4(0, .5, 0) }]), posts);
  if (loc.id === 'kopetdag') {
    [1, -1].forEach(sd => {
      const gp = [], gi = [];
      for (let i = 0; i <= N; i++) {
        const p = P[i % N], o = H + tr.barrier;
        gp.push(p.x + p.nx * sd * o, p.y + .45, p.z + p.nz * sd * o, p.x + p.nx * sd * o, p.y + .85, p.z + p.nz * sd * o);
        if (i < N) { const a = i * 2; gi.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(gp, 3)); g.setIndex(gi); g.computeVertexNormals();
      scene.add(new T.Mesh(g, new T.MeshPhongMaterial({ color: 0xC9CDD1, shininess: 80, side: T.DoubleSide })));
    });
  }

  // окружение
  const b = tr.bounds, scatter = (count, minD, maxD, fn) => {
    const out = [];
    for (let t = 0; t < count * 6 && out.length < count; t++) {
      const x = lerp(b.minX - 300, b.maxX + 300, R()), z = lerp(b.minZ - 300, b.maxZ + 300, R());
      const k = Math.round((z - hm.z0) / hm.step) * hm.nx + Math.round((x - hm.x0) / hm.step);
      const d = hm.dist[k];
      if (d == null || d < H + minD || d > maxD) continue;
      const it = fn(x, z, hmSample(hm, x, z), d); if (it) out.push(it);
    }
    return out;
  };
  const minProp = tr.barrier + 3;
  if (loc.id === 'karakum') {
    instanced(scene, PROPS.shrub(), scatter(700, minProp, 400, (x, z, y) => ({ x, y: y - .2, z, s: .6 + R() * 1.4, sy: .5 + R() * .7, ry: R() * TAU })));
    instanced(scene, PROPS.rock(), scatter(120, minProp, 400, (x, z, y) => ({ x, y, z, s: .5 + R() * 1.8, ry: R() * TAU, rx: R() })));
    // кратер «Врата ада»
    const spot = scatter(1, 140, 220, (x, z, y) => ({ x, y, z }))[0];
    if (spot) {
      const grp = new T.Group(); grp.position.set(spot.x, spot.y, spot.z);
      const rim = new T.Mesh(new T.TorusGeometry(22, 4, 8, 28), new T.MeshLambertMaterial({ color: 0x6B5236 })); rim.rotation.x = Math.PI / 2; grp.add(rim);
      const fire = new T.Mesh(new T.CircleGeometry(20, 28), new T.MeshBasicMaterial({ color: 0xFF7A1A })); fire.rotation.x = -Math.PI / 2; fire.position.y = -.5; grp.add(fire);
      const glow = new T.PointLight(0xFF7A2A, 2.2, 140); glow.position.y = 6; grp.add(glow);
      grp.userData.flicker = glow; scene.add(grp); scene.userData.crater = glow;
    }
  } else if (loc.id === 'kopetdag') {
    instanced(scene, PROPS.rock(), scatter(500, 5, 320, (x, z, y) => ({ x, y, z, s: .6 + R() * 3.2, ry: R() * TAU, rx: R() })), { receive: true });
    instanced(scene, PROPS.juniper(), scatter(380, 6, 260, (x, z, y) => y < 55 ? { x, y, z, s: .7 + R() * .8, ry: R() * TAU } : null));
  } else if (loc.id === 'forest') {
    instanced(scene, PROPS.conifer(), scatter(1700, minProp - 1, 330, (x, z, y) => ({ x, y: y - .1, z, s: .8 + R() * .9, ry: R() * TAU })));
    instanced(scene, PROPS.rock(), scatter(120, minProp, 300, (x, z, y) => ({ x, y, z, s: .4 + R() * 1.2, ry: R() * TAU, color: 0x7A7A70 })));
  } else {
    instanced(scene, PROPS.palm(), scatter(260, minProp, 260, (x, z, y) => y > -.5 ? { x, y, z, s: .8 + R() * .5, ry: R() * TAU } : null));
    const cols = [0xF4F1EA, 0xEDE6D6, 0xDCE6EE, 0xF1E4CF];
    instanced(scene, PROPS.building(), scatter(40, 60, 380, (x, z, y) => z > b.maxZ - 40
      ? { x, y: y - 1, z, s: 1, sx: 24 + R() * 20, sy: 18 + R() * 50, sz: 18 + R() * 16, ry: R() * .6, color: cols[R() * 4 | 0] } : null));
    const sea = new T.Mesh(new T.PlaneGeometry(9000, 9000), new T.MeshPhongMaterial({ color: 0x2E6F93, shininess: 120, specular: 0xFFC48A }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = 0; scene.add(sea);
  }
  // далёкие вершины на горизонте
  if (loc.id !== 'awaza') {
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, rad = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 420, peaks = [];
    const count = loc.id === 'kopetdag' ? 26 : loc.id === 'forest' ? 18 : 10;
    for (let i = 0; i < count; i++) {
      const a = i / count * TAU + R() * .2, r = rad + R() * 300;
      const big = loc.id === 'kopetdag' ? 1 : .45;
      peaks.push({ x: cx + Math.cos(a) * r, y: hm.farY - 2, z: cz + Math.sin(a) * r, s: 1,
        sx: (180 + R() * 160) * big * 1.6, sy: (160 + R() * 200) * big, sz: (180 + R() * 160) * big * 1.6, ry: R() * TAU,
        // дымка: смешиваем с цветом горизонта, т.к. туман на таком расстоянии съел бы вершины целиком
        color: new T.Color(loc.id === 'forest' ? 0x6F8F78 : loc.id === 'karakum' ? 0xC7A57A : 0xFFFFFF).lerp(new T.Color(loc.sky[1]), .35).getHex() });
    }
    instanced(scene, PROPS.peak(), peaks, { fog: false });
  }
  return { scene, tr, hm, sun, sunDir, loc };
}

function disposeScene(scene) {
  scene.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    const m = o.material; if (!m) return;
    (Array.isArray(m) ? m : [m]).forEach(mm => { if (mm.map) mm.map.dispose(); mm.dispose(); });
  });
}

/* ================================================================
 *  ФИЗИКА
 * ================================================================ */
const WB_A = 1.2, WB_B = 1.4, WB = WB_A + WB_B, CG_H = .45;
const tire = a => Math.sin(1.6 * Math.atan(11 * a));   // пик сцепления ~7.7°, дальше — срыв

function makeCar(spec, isBot) {
  return { spec, mesh: buildCarMesh(spec), isBot, x: 0, z: 0, y: 0, ys: 0, psi: 0, vx: 0, vy: 0, r: 0, steer: 0,
    axs: 0, ays: 0, pitch: 0, roll: 0, spin: 0, off: 0, slipR: 0, slipF: 0, near: null,
    in: { steer: 0, throttle: 0, brake: 0, hb: 0 }, lap: 1, maxLap: 1, lastS: 0, lapStart: 0, laps: [], progress: 0,
    finished: false, finishTime: 0, stuck: 0, wrong: 0, dodge: 0, skill: 1, baseSkill: 1, powerMul: 1, reverseT: 0 };
}

function stepCar(c, dt, tr) {
  const P = c.spec, m = P.mass, Iz = m * 1.5, inp = c.in, vx = c.vx;
  const off = smooth(tr.half - .3, tr.half + 1.5, c.near.d);
  c.off = off;
  const mu = P.mu * (1 - off * (1 - P.offroad));
  const rollRes = P.crr * (1 + off * (P.offroad > .9 ? 1.2 : 7));

  // руль: чем выше скорость, тем меньше угол; плавный поворот; помощь — не даём передней оси уйти за пик
  const maxSteer = P.steer / (1 + Math.max(0, vx) / 17);
  let target = inp.steer * maxSteer;
  if (vx > 4) { const bf = Math.atan2(c.vy + WB_A * c.r, vx); target = clamp(target, bf - .16, bf + .16); }
  const rate = Math.abs(target) < Math.abs(c.steer) ? 4.5 : 2.6;
  c.steer += clamp(target - c.steer, -rate * dt, rate * dt);
  const d = c.steer, cd = Math.cos(d), sd = Math.sin(d);

  // нагрузка на оси с переносом веса и прижимной силой (антикрыло, днище)
  const down = P.df * vx * vx;
  const Nf = Math.max(.25 * m * G, m * G * WB_B / WB - m * c.axs * CG_H / WB + down * .45);
  const Nr = Math.max(.25 * m * G, m * G * WB_A / WB + m * c.axs * CG_H / WB + down * .55);
  const awd = P.drive === 'awd', Ndrive = awd ? Nf + Nr : Nr;

  let Fd = 0, Fb = 0;
  if (inp.throttle > 0) {
    if (vx > -1) Fd = inp.throttle * Math.min(P.fmax, P.power * c.powerMul / Math.max(vx, 1));
    else Fb += inp.throttle * mu * m * G * .8;
  }
  if (inp.brake > 0) {
    if (vx > 1) Fb += inp.brake * mu * m * G * .95;
    else if (inp.throttle === 0 && vx > -7) Fd = -inp.brake * 4200;
  }
  // трекшн-контроль по кругу трения: тяга — то, что осталось у ведущих шин после боковой нагрузки.
  // Нагрузку оцениваем по углу увода (а не по силе: у сорванной шины сила мала, а нужда в сцеплении велика)
  const latNeed = Math.min(1, Math.abs(tire(c.slipR))), grip = mu * Ndrive * .95;
  const FxMax = grip * Math.max(.3, Math.sqrt(Math.max(0, 1 - (latNeed * .95) ** 2)));
  Fd = clamp(Fd, -FxMax, FxMax);
  // стабилизация: если зад уже скользит, двигатель придушивается (как ESP)
  Fd *= clamp(1 - (Math.abs(c.slipR) - .15) * 5, .3, 1);
  Fb = Math.min(Fb, .85 * mu * (Nf + Nr));                        // ABS
  const FxF = awd ? Fd * .4 : 0, FxR = awd ? Fd * .6 : Fd;
  const hbF = inp.hb ? mu * Nr * .6 : 0;
  // тормозные силы — по нагрузке на оси, баланс смещён вперёд (зад не блокируется первым)
  const bF = Fb * clamp(Nf / (Nf + Nr) + .1, 0, .85), bR = Fb - bF;
  // чувствительность шины к нагрузке: перегруженная шина даёт меньше сцепления на килограмм
  const Nf0 = m * G * WB_B / WB, Nr0 = m * G * WB_A / WB;
  const muF = mu * clamp(1 - .15 * (Nf / Nf0 - 1), .8, 1.12), muR = mu * clamp(1 - .15 * (Nr / Nr0 - 1), .8, 1.12);
  const useF = clamp((Math.abs(FxF) + bF) / (muF * Nf), 0, .98);
  const useR = clamp((Math.abs(FxR) + bR + hbF) / (muR * Nr), 0, .98);
  const capF = muF * Nf * Math.sqrt(1 - useF * useF);
  const capR = muR * Nr * Math.sqrt(1 - useR * useR) * (inp.hb ? .45 : 1);

  const sgn = vx >= 0 ? 1 : -1, vxa = Math.max(Math.abs(vx), .5);
  const af = Math.atan2(c.vy + WB_A * c.r, vxa) - d * sgn;
  const ar = Math.atan2(c.vy - WB_B * c.r, vxa);
  const Fyf = -capF * tire(af), Fyr = -capR * tire(ar);
  // для ESP, звука и дыма углы увода имеют смысл только в движении
  const meaningful = smooth(3, 6, Math.abs(vx));
  c.slipF = af * meaningful; c.slipR = ar * meaningful;

  const Fdrag = -P.cd * vx * Math.abs(vx) - rollRes * vx;
  const ax = (Fd + Fdrag - Fyf * sd) / m + c.vy * c.r - G * Math.sin(c.pitch);
  const ay = (Fyr + Fyf * cd) / m - vx * c.r;
  let rdot = (WB_A * Fyf * cd - WB_B * Fyr) / Iz;
  // ESP: если машина вращается быстрее, чем задаёт руль, подтормаживает (корректирующий момент).
  // С ручником ESP отключается — занос по желанию игрока.
  if (vx > 8 && !inp.hb) {
    const rRef = clamp(vx * Math.tan(d) / WB, -mu * G / vx, mu * G / vx);
    const excess = c.r - rRef;
    if (Math.abs(c.r) > Math.abs(rRef) && Math.abs(ar) > .06) rdot -= excess * 4.5;
  }

  let nvx = vx + ax * dt;
  const bdv = (Fb + hbF) / m * dt;                             // тормоз не разворачивает скорость
  if (Math.abs(nvx) <= bdv) nvx = 0; else nvx -= Math.sign(nvx) * bdv;
  c.vx = nvx; c.vy += ay * dt; c.r += rdot * dt;

  // на малой скорости — кинематика (без численной «дрожи» углов увода)
  const k = vx < 0 ? 0 : clamp((Math.abs(c.vx) - 3) / 5, 0, 1);
  if (k < 1) { const rk = c.vx * Math.tan(d) / WB; c.r = lerp(rk, c.r, k); c.vy *= k; }

  const ta = 1 - Math.exp(-dt * 8);
  c.axs = lerp(c.axs, clamp((Fd - Fb * sgn + Fdrag) / m, -14, 14), ta);
  c.ays = lerp(c.ays, clamp(ay + c.vx * c.r, -14, 14), ta);

  const s = Math.sin(c.psi), co = Math.cos(c.psi);
  c.x += (c.vx * s + c.vy * co) * dt;
  c.z += (c.vx * co - c.vy * s) * dt;
  c.psi += c.r * dt;
}

function setWorldVel(c, wx, wz) {
  const s = Math.sin(c.psi), co = Math.cos(c.psi);
  c.vx = wx * s + wz * co; c.vy = wx * co - wz * s;
}
function worldVel(c) {
  const s = Math.sin(c.psi), co = Math.cos(c.psi);
  return [c.vx * s + c.vy * co, c.vx * co - c.vy * s];
}

function groundAt(w, x, z, hint) {
  const n = nearest(w.tr, x, z, hint);
  return n.d < w.tr.half + .5 ? n.y + .02 : hmSample(w.hm, x, z);
}

/* ================================================================
 *  РЕНДЕР, СЦЕНЫ, СОСТОЯНИЕ
 * ================================================================ */
const canvas = $('#gl');
const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
const camera = new T.PerspectiveCamera(62, 1, .3, 4000);

const garage = (() => {
  const scene = new T.Scene();
  scene.background = new T.Color(0x18211B);
  scene.fog = new T.Fog(0x18211B, 14, 40);
  scene.add(new T.HemisphereLight(0xE8F2EA, 0x1A221C, .9));
  const key = new T.DirectionalLight(0xFFFFFF, .9); key.position.set(5, 9, 6); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
  scene.add(key);
  const rim = new T.DirectionalLight(0x9FE3C2, .5); rim.position.set(-6, 3, -6); scene.add(rim);
  const floor = new T.Mesh(new T.CircleGeometry(40, 48), new T.MeshLambertMaterial({ color: 0x223026 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const disc = new T.Mesh(new T.CylinderGeometry(3.4, 3.5, .12, 48), new T.MeshPhongMaterial({ color: 0x2C3B31, shininess: 40 }));
  disc.position.y = .06; disc.receiveShadow = true; scene.add(disc);
  const ring = new T.Mesh(new T.TorusGeometry(3.45, .04, 6, 64), new T.MeshBasicMaterial({ color: 0x4CC38A }));
  ring.rotation.x = Math.PI / 2; ring.position.y = .12; scene.add(ring);
  const turn = new T.Group(); turn.position.y = .12; scene.add(turn);
  return { scene, turn, meshes: {}, angle: .6, drag: null };
})();

const S = {
  screen: 'title', carIdx: Math.max(0, CARS.findIndex(c => c.id === store.get('car', 'ahal'))),
  locIdx: Math.max(0, LOCS.findIndex(l => l.id === store.get('loc', 'karakum'))),
  laps: store.get('laps', 2), diff: store.get('diff', 1), sound: store.get('sound', true), cam: 0,
  race: null,
};

function showGarageCar() {
  const spec = CARS[S.carIdx];
  garage.turn.children.slice().forEach(o => garage.turn.remove(o));
  if (!garage.meshes[spec.id]) garage.meshes[spec.id] = buildCarMesh(spec);
  garage.turn.add(garage.meshes[spec.id]);
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

/* ---------------- экраны ---------------- */
function show(id) {
  S.screen = id;
  document.querySelectorAll('.scr').forEach(e => e.classList.toggle('on', e.id === 'scr-' + id));
  $('#hud').classList.toggle('on', id === 'race' || id === 'pause' || id === 'result');
}
let toastT;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2200); }

const inHost = window.parent !== window || !!window.YardamHost;
if (inHost) $('#b-exit').hidden = false;
function exitToApp() {
  try { if (window.YardamHost && window.YardamHost.postMessage) window.YardamHost.postMessage('exit'); } catch (e) { /* нет канала */ }
  try { window.parent.postMessage({ source: 'yardam-game', game: 'race3d', type: 'exit' }, '*'); } catch (e) { /* нет родителя */ }
}

function renderGarageUI() {
  const c = CARS[S.carIdx];
  $('#g-tag').textContent = c.tag; $('#g-name').textContent = c.name; $('#g-desc').textContent = c.desc;
  $('#g-dots').innerHTML = CARS.map((_, i) => `<i class="${i === S.carIdx ? 'on' : ''}"></i>`).join('');
  const rows = [
    ['Мощность', clamp((c.power / 745.7 - 120) / 250, .08, 1), Math.round(c.power / 745.7) + ' л.с.'],
    ['Макс. скорость', clamp((c.top * 3.6 - 170) / 110, .08, 1), Math.round(c.top * 3.6) + ' км/ч'],
    ['Разгон 0–100', clamp((8.5 - c.acc) / 5.5, .08, 1), c.acc.toFixed(1) + ' с'],
    ['Сцепление', clamp((c.mu - .8) / .35, .08, 1), c.mu.toFixed(2) + ' g'],
    ['Бездорожье', clamp((c.offroad - .4) / .56, .08, 1), Math.round(c.offroad * 100) + '%'],
  ];
  $('#g-stats').innerHTML = rows.map(r => `<div class="stat"><span class="k">${r[0]}</span><div class="bar"><i style="width:${r[1] * 100}%"></i></div><span class="v">${r[2]}</span></div>`).join('');
  showGarageCar();
}

function fmt(t) {
  if (t == null || !isFinite(t)) return '—';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
}

const trackPreview = LOCS.map(sampleCurve);
function renderTracksUI() {
  const list = $('#t-list'); list.innerHTML = '';
  LOCS.forEach((l, i) => {
    const btn = document.createElement('button');
    btn.className = 'card' + (i === S.locIdx ? ' on' : '');
    const best = store.get('best.' + l.id, null);
    const pv = trackPreview[i];
    btn.innerHTML = `<canvas width="192" height="192"></canvas><span class="info"><span class="kind">${l.kind}</span><span class="nm">${l.name}</span>
      <span class="ds">${l.desc}</span><span class="tags"><span>${(pv.len / 1000).toFixed(1)} км</span><span>ширина ${l.half * 2} м</span>
      ${best ? `<span>рекорд круга ${fmt(best)}</span>` : ''}</span></span>`;
    const g = btn.querySelector('canvas').getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 192); grd.addColorStop(0, l.art[0]); grd.addColorStop(1, l.art[1]);
    g.fillStyle = grd; g.fillRect(0, 0, 192, 192);
    let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
    pv.pts.forEach(p => { mnx = Math.min(mnx, p.x); mxx = Math.max(mxx, p.x); mnz = Math.min(mnz, p.z); mxz = Math.max(mxz, p.z); });
    const sc = 150 / Math.max(mxx - mnx, mxz - mnz), ox = 96 - (mnx + mxx) / 2 * sc, oz = 96 - (mnz + mxz) / 2 * sc;
    g.lineJoin = 'round';
    [[14, 'rgba(0,0,0,.25)'], [8, '#fff']].forEach(([lw, st]) => {
      g.lineWidth = lw; g.strokeStyle = st; g.beginPath();
      pv.pts.forEach((p, k) => k ? g.lineTo(ox + p.x * sc, oz + p.z * sc) : g.moveTo(ox + p.x * sc, oz + p.z * sc));
      g.closePath(); g.stroke();
    });
    g.fillStyle = '#1E7A4F'; g.beginPath(); g.arc(ox + pv.pts[0].x * sc, oz + pv.pts[0].z * sc, 9, 0, TAU); g.fill();
    btn.onclick = () => { S.locIdx = i; store.set('loc', l.id); renderTracksUI(); };
    list.appendChild(btn);
  });
  const seg = (id, val) => document.querySelectorAll(id + ' button').forEach(b => b.classList.toggle('on', +b.dataset.v === val));
  seg('#o-laps', S.laps); seg('#o-diff', S.diff);
}
document.querySelectorAll('#o-laps button').forEach(b => b.onclick = () => { S.laps = +b.dataset.v; store.set('laps', S.laps); renderTracksUI(); });
document.querySelectorAll('#o-diff button').forEach(b => b.onclick = () => { S.diff = +b.dataset.v; store.set('diff', S.diff); renderTracksUI(); });

function setSoundLabels() { ['#b-sound', '#p-sound'].forEach(s => $(s).textContent = 'Звук: ' + (S.sound ? 'вкл' : 'выкл')); }
function toggleSound() { S.sound = !S.sound; store.set('sound', S.sound); setSoundLabels(); if (!S.sound) audioMute(); }

$('#b-play').onclick = () => { renderTracksUI(); show('tracks'); };
$('#b-garage').onclick = () => { renderGarageUI(); show('garage'); };
$('#b-sound').onclick = toggleSound; $('#p-sound').onclick = toggleSound;
$('#b-exit').onclick = exitToApp;
$('#g-back').onclick = () => show('title');
$('#g-prev').onclick = () => { S.carIdx = (S.carIdx + CARS.length - 1) % CARS.length; renderGarageUI(); };
$('#g-next').onclick = () => { S.carIdx = (S.carIdx + 1) % CARS.length; renderGarageUI(); };
$('#g-pick').onclick = () => { store.set('car', CARS[S.carIdx].id); renderTracksUI(); show('tracks'); };
$('#t-back').onclick = () => show('title');
$('#t-start').onclick = () => startRace();
$('#h-pause').onclick = () => pause(true);
$('#p-resume').onclick = () => pause(false);
$('#p-restart').onclick = () => startRace();
$('#p-menu').onclick = () => leaveRace('title');
$('#r-again').onclick = () => startRace();
$('#r-tracks').onclick = () => { leaveRace('tracks'); renderTracksUI(); };
$('#r-garage').onclick = () => { leaveRace('garage'); renderGarageUI(); };
$('#h-cam').onclick = () => { S.cam = (S.cam + 1) % 3; };
$('#h-reset').onclick = () => { if (S.race && S.race.state === 'run') resetCar(S.race.player); };

// вращение машины в гараже пальцем (экраны лежат поверх canvas, поэтому слушаем окно)
window.addEventListener('pointerdown', e => {
  if ((S.screen === 'garage' || S.screen === 'title') && !e.target.closest('button, .garage-panel')) garage.drag = e.clientX;
});
window.addEventListener('pointermove', e => { if (garage.drag != null) { garage.angle += (e.clientX - garage.drag) * .01; garage.drag = e.clientX; } });
window.addEventListener('pointerup', () => { garage.drag = null; });

/* ---------------- управление ---------------- */
if ('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 760) document.body.classList.add('touch');
const keys = {}, touch = { left: new Set(), right: new Set(), gas: new Set(), brake: new Set(), hb: new Set() };
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (!S.race) return;
  if (e.code === 'Escape' || e.code === 'KeyP') pause(S.screen !== 'pause');
  if (e.code === 'KeyC') S.cam = (S.cam + 1) % 3;
  if (e.code === 'KeyR' && S.race.state === 'run') resetCar(S.race.player);
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
document.querySelectorAll('.ctrl button').forEach(btn => {
  const set = touch[btn.dataset.k];
  const up = e => { set.delete(e.pointerId); btn.classList.toggle('on', set.size > 0); };
  btn.addEventListener('pointerdown', e => { e.preventDefault(); btn.setPointerCapture(e.pointerId); set.add(e.pointerId); btn.classList.add('on'); audioStart(); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => btn.addEventListener(ev, up));
  btn.addEventListener('contextmenu', e => e.preventDefault());
});
function playerInput(c) {
  const left = keys.ArrowLeft || keys.KeyA || touch.left.size > 0, right = keys.ArrowRight || keys.KeyD || touch.right.size > 0;
  c.in.steer = (left ? 1 : 0) - (right ? 1 : 0);
  c.in.throttle = keys.ArrowUp || keys.KeyW || touch.gas.size > 0 ? 1 : 0;
  c.in.brake = keys.ArrowDown || keys.KeyS || touch.brake.size > 0 ? 1 : 0;
  c.in.hb = keys.Space || touch.hb.size > 0 ? 1 : 0;
}

/* ---------------- звук ---------------- */
const audio = { ctx: null };
function audioStart() {
  if (!S.sound || audio.ctx) { if (audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume(); return; }
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const out = ctx.createGain(); out.gain.value = 0; out.connect(ctx.destination);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.connect(out);
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g2 = ctx.createGain();
    o1.type = 'sawtooth'; o2.type = 'square'; g2.gain.value = .35;
    o1.connect(lp); o2.connect(g2); g2.connect(lp); o1.start(); o2.start();
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const ns = ctx.createBufferSource(); ns.buffer = buf; ns.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = .9;
    const ng = ctx.createGain(); ng.gain.value = 0; ns.connect(bp); bp.connect(ng); ng.connect(ctx.destination); ns.start();
    Object.assign(audio, { ctx, out, lp, o1, o2, ng });
  } catch (e) { /* звук недоступен */ }
}
function audioMute() { if (!audio.ctx) return; const t = audio.ctx.currentTime; audio.out.gain.setTargetAtTime(0, t, .05); audio.ng.gain.setTargetAtTime(0, t, .05); }
function audioUpdate(c, rpm) {
  if (!audio.ctx || !S.sound) return;
  const t = audio.ctx.currentTime, el = c.spec.electric;
  const wave = el ? 'triangle' : 'sawtooth';
  if (audio.o1.type !== wave) audio.o1.type = wave;
  const f = el ? 90 + Math.abs(c.vx) * 9 : rpm / 60 * 3;
  audio.o1.frequency.setTargetAtTime(f, t, .03); audio.o2.frequency.setTargetAtTime(f * .5, t, .03);
  audio.lp.frequency.setTargetAtTime(500 + c.in.throttle * 1400 + rpm * .08, t, .05);
  audio.out.gain.setTargetAtTime(.05 + c.in.throttle * .06, t, .05);
  const skid = Math.abs(c.vx) > 6 ? clamp((Math.abs(c.slipR) - .1) * 3 + (c.in.hb ? .3 : 0), 0, .5) : 0;
  audio.ng.gain.setTargetAtTime(skid * .25 + (c.off > .5 && Math.abs(c.vx) > 5 ? .04 : 0), t, .05);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { audioMute(); if (S.race && S.screen === 'race') pause(true); }
});

/* ---------------- частицы (пыль/дым) ---------------- */
const PUFFS = 90;
function makeParticles(scene) {
  const im = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), new T.MeshLambertMaterial({ transparent: true, opacity: .45, depthWrite: false }), PUFFS);
  im.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const items = Array.from({ length: PUFFS }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1 }));
  items.forEach((_, i) => { im.setMatrixAt(i, new T.Matrix4().makeScale(0, 0, 0)); im.setColorAt(i, new T.Color(1, 1, 1)); });
  scene.add(im);
  return { im, items, next: 0 };
}
const _m = new T.Matrix4(), _q = new T.Quaternion(), _v = new T.Vector3(), _s = new T.Vector3(), _c = new T.Color();
function emit(ps, x, y, z, color, size) {
  const i = ps.next, p = ps.items[i]; ps.next = (i + 1) % PUFFS;
  Object.assign(p, { life: 1, x, y, z, vx: (Math.random() - .5) * 1.5, vy: .6 + Math.random(), vz: (Math.random() - .5) * 1.5, s: size });
  ps.im.setColorAt(i, _c.set(color)); ps.im.instanceColor.needsUpdate = true;
}
function updateParticles(ps, dt) {
  ps.items.forEach((p, i) => {
    if (p.life <= 0) return;
    p.life -= dt * .9; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    const sc = p.life > 0 ? p.s * (1.6 - p.life) * Math.min(1, p.life * 3) : 0;
    ps.im.setMatrixAt(i, _m.compose(_v.set(p.x, p.y, p.z), _q, _s.set(sc, sc, sc)));
  });
  ps.im.instanceMatrix.needsUpdate = true;
}

/* ================================================================
 *  ГОНКА
 * ================================================================ */
function placeOnTrack(c, w, s, lat) {
  const tr = w.tr, i = Math.floor(s / tr.ds) % tr.N, p = tr.pts[i];
  c.x = p.x + p.nx * lat; c.z = p.z + p.nz * lat; c.psi = Math.atan2(p.tx, p.tz);
  c.vx = c.vy = c.r = c.steer = c.axs = c.ays = 0;
  c.near = nearest(tr, c.x, c.z); c.lastS = c.near.s;
  c.y = c.ys = groundAt(w, c.x, c.z, c.near.i);
}
function resetCar(c) {
  const w = S.race.world;
  c.resets = (c.resets || 0) + 1;
  placeOnTrack(c, w, c.near.s, 0);
  c.stuck = 0; c.wrong = 0;
  if (!c.isBot) flash('На трассе', true);
}

function startRace() {
  if (S.screen === 'loading') return;                 // двойной тап «Старт» — мир уже строится
  if (S.race) disposeScene(S.race.world.scene);       // вместе с машинами
  S.race = null;
  show('loading');
  $('#load-text').textContent = 'Строим трассу «' + LOCS[S.locIdx].name + '»…';
  audioStart();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const loc = LOCS[S.locIdx], world = buildWorld(loc);
    const pSpec = CARS[S.carIdx], others = CARS.filter(c => c !== pSpec);
    const bSpec = others[Math.floor(Math.random() * others.length)];
    const player = makeCar(pSpec, false), bot = makeCar(bSpec, true);
    const skill = [.8, .9, .97][S.diff];
    bot.skill = bot.baseSkill = skill; bot.powerMul = [.9, .97, 1.02][S.diff];
    placeOnTrack(bot, world, 14, world.tr.half * .38);
    placeOnTrack(player, world, 4, -world.tr.half * .38);
    world.scene.add(player.mesh, bot.mesh);
    const particles = makeParticles(world.scene);
    // миникарта
    const mm = document.createElement('canvas'); mm.width = mm.height = 216;
    const g = mm.getContext('2d'), b = world.tr.bounds;
    const sc = 176 / Math.max(b.maxX - b.minX, b.maxZ - b.minZ), ox = 108 - (b.minX + b.maxX) / 2 * sc, oz = 108 - (b.minZ + b.maxZ) / 2 * sc;
    g.lineJoin = 'round'; g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 7; g.beginPath();
    world.tr.pts.forEach((p, k) => k ? g.lineTo(ox + p.x * sc, oz + p.z * sc) : g.moveTo(ox + p.x * sc, oz + p.z * sc));
    g.closePath(); g.stroke();
    S.race = { world, player, bot, particles, mm, mmT: { sc, ox, oz }, t: 0, cd: 3.6, state: 'countdown', laps: S.laps,
      lastMsg: '', hud: {}, camPos: null, camH: player.psi, shake: 0 };
    show('race');
  }));
}
function leaveRace(to) {
  if (S.race) { disposeScene(S.race.world.scene); S.race = null; }
  audioMute();
  show(to);
  if (to === 'title' || to === 'garage') showGarageCar();
}
function pause(on) {
  if (!S.race || S.race.state === 'done') return;
  if (on) { show('pause'); audioMute(); } else { show('race'); audioStart(); }
}
let msgT;
function flash(text, small, ms) {
  const e = $('#msg'); e.textContent = text; e.classList.toggle('small', !!small); e.classList.add('on');
  clearTimeout(msgT); msgT = setTimeout(() => e.classList.remove('on'), ms || 1100);
}

function botDrive(c, rival, dt) {
  const tr = S.race.world.tr, P = tr.pts, N = tr.N, i = c.near.i, v = Math.max(c.vx, 0);
  // уклонение от соперника впереди
  const s = Math.sin(c.psi), co = Math.cos(c.psi), rx = rival.x - c.x, rz = rival.z - c.z;
  const fwd = rx * s + rz * co, lat = rx * co - rz * s;
  const want = fwd > 0 && fwd < 16 && Math.abs(lat) < 3.4 ? (lat > 0 ? -1 : 1) * 3.8 : 0;
  c.dodge = lerp(c.dodge, want, 1 - Math.exp(-dt * 2));
  const look = 7 + v * .55, j = (i + Math.round(look / tr.ds)) % N, pj = P[j];
  const off = clamp(tr.line[j] + c.dodge, -tr.half + 1.6, tr.half - 1.6);
  const dx = pj.x + pj.nx * off - c.x, dz = pj.z + pj.nz * off - c.z;
  const alpha = Math.atan2(dx * co - dz * s, dx * s + dz * co);
  const delta = Math.atan2(2 * WB * Math.sin(alpha), Math.hypot(dx, dz));
  c.in.steer = clamp(delta / (c.spec.steer / (1 + v / 17)), -1, 1);
  // резиновая лента: чуть сильнее, если отстаёт, слабее — если далеко впереди
  const gap = c.progress - rival.progress;
  c.skill = c.baseSkill + (gap < -60 ? .03 : 0) - (gap > 140 ? .05 : 0);
  // скорость: смотрим вперёд на дистанцию торможения
  // запас: шина не держит весь μ сразу на обеих осях, плюс перенос веса
  const mu = c.spec.mu * c.skill * .86, dec = mu * G * .72;
  let vt = 120;
  const span = Math.round((v * v / (2 * dec) + 30) / tr.ds);
  for (let k = 0; k < span; k += 2) {
    const q = (i + k) % N, vmax = Math.sqrt(mu * G / (Math.abs(tr.kLine[q]) + 1e-4));
    vt = Math.min(vt, Math.sqrt(vmax * vmax + 2 * dec * k * tr.ds));
  }
  if (c.off > .5) vt = Math.min(vt, 22);
  if (v < vt - .5) { c.in.throttle = 1; c.in.brake = 0; }
  else if (v > vt + 1.5) { c.in.throttle = 0; c.in.brake = clamp((v - vt) / 5, .25, 1); }
  else { c.in.throttle = .35; c.in.brake = 0; }
  if (Math.abs(c.slipR) > .14) c.in.throttle *= .4;
  c.in.hb = 0;
  // упёрся — сдаёт назад с вывернутым рулём
  if (c.stuck > 1.2 && c.reverseT <= 0) c.reverseT = 1.3;
  if (c.reverseT > 0) {
    c.reverseT -= dt;
    c.in.throttle = 0; c.in.brake = 1; c.in.steer = -Math.sign(alpha || 1);
    if (c.reverseT <= 0) c.stuck = 0;
  }
}

function updateCarAfterPhysics(c, race, dt) {
  const w = race.world, tr = w.tr;
  c.near = nearest(tr, c.x, c.z, c.near.i);
  // отбойник / край зоны
  const limit = tr.half + tr.barrier - 1.05;
  if (c.near.d > limit) {
    const p = tr.pts[c.near.i], sg = Math.sign(c.near.lat), nx = p.nx * sg, nz = p.nz * sg, push = c.near.d - limit;
    c.x -= nx * push; c.z -= nz * push;
    let [wx, wz] = worldVel(c);
    const vn = wx * nx + wz * nz;
    if (vn > 0) {
      wx -= 1.3 * vn * nx; wz -= 1.3 * vn * nz; wx *= .97; wz *= .97; c.r *= .6;
      if (!c.isBot && vn > 6) race.shake = Math.min(1, vn / 20);
    }
    // отбойник доворачивает машину вдоль себя, если она упёрлась носом
    const fx = Math.sin(c.psi), fz = Math.cos(c.psi);
    if (fx * nx + fz * nz > 0 && c.vx >= 0) {
      const dir = fx * p.tx + fz * p.tz >= 0 ? 1 : -1;
      const da = Math.atan2(Math.sin(Math.atan2(p.tx * dir, p.tz * dir) - c.psi), Math.cos(Math.atan2(p.tx * dir, p.tz * dir) - c.psi));
      c.psi += clamp(da, -2.2 * dt, 2.2 * dt);
    }
    setWorldVel(c, wx, wz);
    c.near = nearest(tr, c.x, c.z, c.near.i);
  }
  // круги
  const s = c.near.s, L = tr.len;
  if (c.lastS > L * .75 && s < L * .25) {
    c.lap++;
    if (c.lap > c.maxLap) {
      c.maxLap = c.lap;
      c.laps.push(race.t - c.lapStart); c.lapStart = race.t;
      if (c.lap > race.laps && !c.finished) { c.finished = true; c.finishTime = race.t; onFinish(c); }
      else if (!c.isBot) flash(c.lap === race.laps ? 'Последний круг!' : 'Круг ' + c.lap, true, 1400);
    }
  } else if (c.lastS < L * .25 && s > L * .75) c.lap--;
  c.lastS = s;
  c.progress = (c.lap - 1) * L + s;
  // земля и наклон кузова
  const sn = Math.sin(c.psi), co = Math.cos(c.psi), B = c.mesh.userData.B;
  const hf = groundAt(w, c.x + sn * 1.3, c.z + co * 1.3, c.near.i), hb = groundAt(w, c.x - sn * 1.3, c.z - co * 1.3, c.near.i);
  const hl = groundAt(w, c.x + co * .9, c.z - sn * .9, c.near.i), hr = groundAt(w, c.x - co * .9, c.z + sn * .9, c.near.i);
  c.pitch = Math.atan2(hf - hb, 2.6); c.roll = Math.atan2(hl - hr, 1.8);
  c.y = (hf + hb + hl + hr) / 4;
  c.ys = lerp(c.ys, c.y, .5);
  const m = c.mesh, ud = m.userData;
  m.position.set(c.x, c.ys, c.z);
  m.rotation.order = 'YXZ'; m.rotation.set(-c.pitch, c.psi, c.roll);
  ud.body.rotation.z = clamp(c.ays * .011, -.08, .08);
  ud.body.rotation.x = clamp(-c.axs * .006, -.05, .05);
  ud.body.position.y = Math.sin(race.t * 30) * .012 * c.off * Math.min(1, Math.abs(c.vx) / 10);
  c.spin += c.vx / B.r * dt;
  ud.wheels.forEach(wh => { wh.w.rotation.x = c.spin; if (wh.front) wh.pivot.rotation.y = c.steer; });
  // пыль и дым
  const speed = Math.abs(c.vx);
  const slide = Math.abs(c.slipR) > .13 || (c.in.hb && speed > 5);
  if ((c.off > .5 && speed > 7) || (slide && speed > 6)) {
    if (Math.random() < .55) {
      const side = Math.random() < .5 ? 1 : -1, bx = c.x - sn * 1.6 + co * side * .8, bz = c.z - co * 1.6 - sn * side * .8;
      const col = c.off > .5 ? { karakum: 0xE3C48C, kopetdag: 0xA89A86, forest: 0x7A6A4E, awaza: 0xE8DCC0 }[w.loc.id] : 0xDDDDDD;
      emit(race.particles, bx, c.ys + .3, bz, col, c.off > .5 ? 1.1 : .8);
    }
  }
}

function collideCars(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), R = 3.9;
  if (d >= R || d < 1e-3) return;
  const nx = dx / d, nz = dz / d, push = (R - d) / 2;
  a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
  const [ax, az] = worldVel(a), [bx, bz] = worldVel(b);
  const rel = (bx - ax) * nx + (bz - az) * nz;
  if (rel >= 0) return;
  const ma = a.spec.mass, mb = b.spec.mass, j = -(1 + .25) * rel / (1 / ma + 1 / mb);
  setWorldVel(a, ax - j / ma * nx, az - j / ma * nz); setWorldVel(b, bx + j / mb * nx, bz + j / mb * nz);
  a.r += (Math.random() - .5) * .3; b.r += (Math.random() - .5) * .3;
  if (!a.isBot || !b.isBot) S.race.shake = Math.min(1, -rel / 15);
}

function onFinish(c) {
  const race = S.race;
  if (c.isBot) { if (!race.player.finished) flash('Соперник финишировал', true, 1600); return; }
  race.state = 'done';
  flash('Финиш!', false, 1600);
  const place = race.bot.finished && race.bot.finishTime < c.finishTime ? 2 : 1;
  const best = Math.min(...c.laps), key = 'best.' + race.world.loc.id, rec = store.get(key, null);
  const isRec = rec == null || best < rec;
  if (isRec) store.set(key, best);
  setTimeout(() => {
    if (S.race !== race) return;
    $('#r-title').textContent = place === 1 ? 'Победа!' : 'Финиш!';
    $('#r-place').textContent = place + ' место'; $('#r-place').classList.toggle('win', place === 1);
    $('#r-track').textContent = race.world.loc.name; $('#r-time').textContent = fmt(c.finishTime);
    $('#r-best').textContent = fmt(best); $('#r-rec').textContent = fmt(isRec ? best : rec);
    $('#r-new').hidden = !isRec;
    show('result'); audioMute();
  }, 1700);
}

const GEARS = [0, .16, .3, .45, .6, .78, 1.0];
function engineRpm(c) {
  const v = Math.abs(c.vx), top = c.spec.top;
  let g = 1; while (g < 6 && v > GEARS[g] * top) g++;
  const lo = GEARS[g - 1] * top, hi = GEARS[g] * top;
  let rpm = 1400 + 6000 * clamp((v - lo) / (hi - lo), 0, 1);
  if (v < 2 && c.in.throttle) rpm = 2600 + Math.random() * 300;
  return { rpm, gear: c.vx < -.5 ? 'R' : v < .5 && !c.in.throttle ? 'N' : String(g) };
}

function setText(race, id, txt) { if (race.hud[id] !== txt) { race.hud[id] = txt; $(id).textContent = txt; } }

function updateRace(dt) {
  const race = S.race, w = race.world, p = race.player, b = race.bot;
  const running = S.screen === 'race' || S.screen === 'result';
  if (running) {
    if (race.state === 'countdown') {
      race.cd -= dt;
      const n = Math.ceil(race.cd - .6);
      const label = n > 0 ? String(n) : '';
      if (label && label !== race.lastMsg) { race.lastMsg = label; flash(label, false, 700); }
      if (race.cd <= .6) { race.state = 'run'; flash('СТАРТ!', false, 900); }
      playerInput(p); p.in.steer = 0;
      const rev = p.in.throttle; p.in = { steer: 0, throttle: 0, brake: 0, hb: 0 }; p.revving = rev;
      b.in = { steer: 0, throttle: 0, brake: 0, hb: 0 };
    } else {
      race.t += dt;
      if (race.state !== 'run') p.in = { steer: 0, throttle: 0, brake: .6, hb: 0 };
      else if (S.autopilot) botDrive(p, b, dt);          // автопилот — для автотестов физики
      else playerInput(p);
      botDrive(b, p, dt);
      if (b.finished) b.in.throttle = Math.min(b.in.throttle, .4);   // после финиша катится, не перекрывая трассу
      const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
      for (let k = 0; k < n; k++) { stepCar(p, h, w.tr); stepCar(b, h, w.tr); }
    }
    collideCars(p, b);
    updateCarAfterPhysics(p, race, dt); updateCarAfterPhysics(b, race, dt);
    // застрял / не туда
    [p, b].forEach(c => {
      if (race.state !== 'run') return;
      const tp = w.tr.pts[c.near.i], fw = Math.sin(c.psi) * tp.tx + Math.cos(c.psi) * tp.tz;
      c.stuck = Math.abs(c.vx) < 1.5 && !(c.reverseT > 0) ? c.stuck + dt : c.reverseT > 0 ? c.stuck : 0;
      c.wrong = fw < -.35 && Math.abs(c.vx) > 3 ? c.wrong + dt : 0;
      if ((c.isBot || S.autopilot) && (c.stuck > 4 || c.wrong > 1.5)) resetCar(c);
      if (!c.isBot && c.stuck > 3 && race.lastMsg !== 'stuck') { race.lastMsg = 'stuck'; flash('Застряли? Жмите ↺', true, 2000); }
      if (!c.isBot && c.stuck === 0 && race.lastMsg === 'stuck') race.lastMsg = '';
      if (!c.isBot && c.wrong > 1.2 && race.lastMsg !== 'wrong') { race.lastMsg = 'wrong'; flash('Не туда! ↺', true, 1500); }
      if (!c.isBot && c.wrong === 0 && race.lastMsg === 'wrong') race.lastMsg = '';
    });
    updateParticles(race.particles, dt);
    if (w.scene.userData.crater) w.scene.userData.crater.intensity = 2 + Math.sin(race.t * 13) * .3 + Math.random() * .3;
  }

  // камера
  const sn = Math.sin(p.psi), co = Math.cos(p.psi);
  const speed = Math.abs(p.vx);
  race.camH += Math.atan2(Math.sin(p.psi - race.camH), Math.cos(p.psi - race.camH)) * (1 - Math.exp(-dt * 5));
  const ch = Math.sin(race.camH), cc = Math.cos(race.camH);
  let pos, look;
  if (S.cam === 2) {
    pos = new T.Vector3(p.x + sn * .2, p.ys + 1.3, p.z + co * .2);
    look = new T.Vector3(p.x + sn * 20, p.ys + 1.0 + Math.sin(p.pitch) * 20, p.z + co * 20);
  } else {
    const dist = S.cam === 0 ? 8.5 : 5.2, hgt = S.cam === 0 ? 3.3 : 2.1;
    pos = new T.Vector3(p.x - ch * dist, p.ys + hgt, p.z - cc * dist);
    look = new T.Vector3(p.x + sn * 4, p.ys + 1.2, p.z + co * 4);
  }
  if (!race.camPos || S.cam === 2) race.camPos = pos.clone();
  else race.camPos.lerp(pos, 1 - Math.exp(-dt * 12));
  const gy = groundAt(w, race.camPos.x, race.camPos.z, p.near.i) + 1.2;
  if (race.camPos.y < gy) race.camPos.y = gy;
  camera.position.copy(race.camPos);
  if (race.shake > 0) { camera.position.x += (Math.random() - .5) * race.shake * .4; camera.position.y += (Math.random() - .5) * race.shake * .3; race.shake = Math.max(0, race.shake - dt * 2.5); }
  camera.lookAt(look);
  const fov = 62 + clamp(speed / 70, 0, 1) * 12;
  if (Math.abs(camera.fov - fov) > .05) { camera.fov = fov; camera.updateProjectionMatrix(); }
  w.sun.position.set(p.x + w.sunDir.x * 120, p.ys + w.sunDir.y * 120, p.z + w.sunDir.z * 120);
  w.sun.target.position.set(p.x, p.ys, p.z); w.sun.target.updateMatrixWorld();

  // HUD
  const order = (p.finished && (!b.finished || p.finishTime < b.finishTime)) || (!b.finished && p.progress >= b.progress) ? 1 : 2;
  if (race.hud.pos !== order) { race.hud.pos = order; $('#h-pos').innerHTML = order + '<sup>/2</sup>'; }
  setText(race, '#h-lap', clamp(p.lap, 1, race.laps) + '/' + race.laps);
  setText(race, '#h-time', fmt(race.t));
  const eg = engineRpm(p);
  setText(race, '#h-speed', String(Math.round(speed * 3.6)));
  setText(race, '#h-gear', p.spec.electric ? (p.vx < -.5 ? 'R' : 'D') : eg.gear);
  const mm = $('#minimap').getContext('2d'), t = race.mmT;
  mm.clearRect(0, 0, 216, 216); mm.drawImage(race.mm, 0, 0);
  [[b, '#E5533D'], [p, '#4CC38A']].forEach(([c, col]) => {
    mm.fillStyle = col; mm.strokeStyle = '#fff'; mm.lineWidth = 3;
    mm.beginPath(); mm.arc(t.ox + c.x * t.sc, t.oz + c.z * t.sc, 9, 0, TAU); mm.fill(); mm.stroke();
  });
  if (S.screen === 'race') audioUpdate(p.revving && race.state === 'countdown' ? { ...p, in: { throttle: 1 }, vx: 0 } : p, p.revving && race.state === 'countdown' ? 5200 : eg.rpm);
}

function updateGarage(dt) {
  if (garage.drag == null) garage.angle += dt * .35;
  garage.turn.rotation.y = garage.angle;
  // в портрете машина должна стоять в верхней половине экрана, над панелью
  const narrow = window.innerWidth / window.innerHeight < .8;
  camera.position.set(0, narrow ? 4.2 : 2.6, narrow ? 13.5 : 8.5);
  camera.lookAt(0, narrow ? -2.6 : 0.2, 0);
  if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); }
}

/* ---------------- цикл ---------------- */
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (S.race && ['race', 'pause', 'result'].includes(S.screen)) {
    updateRace(S.screen === 'pause' ? 0 : dt);
    renderer.render(S.race.world.scene, camera);
  } else if (S.screen !== 'loading') {
    updateGarage(dt);
    renderer.render(garage.scene, camera);
  }
}
resize(); setSoundLabels(); renderGarageUI(); show('title');
requestAnimationFrame(frame);

// хуки для автотестов — только при открытии с ?test
if (/[?&]test\b/.test(location.search)) window.__yarysh = { S, CARS, LOCS, startRace, nearest, updateRace, botDrive, resetCar };
})();
