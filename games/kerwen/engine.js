/* Kerwen — торговый караван на Шёлковом пути: экономика, дорога, события и купец-соперник (бот).
 * Состояние — простой JSON (можно сохранить и продолжить). Время идёт только в пути или на отдыхе.
 */
(function (root) {
  'use strict';

  const GOODS = [
    { id: 'silk', name: 'Шёлк', base: 120, icon: '🧵' },
    { id: 'spice', name: 'Пряности', base: 90, icon: '🌶' },
    { id: 'carpet', name: 'Ковры', base: 150, icon: '🟥' },
    { id: 'cotton', name: 'Хлопок', base: 30, icon: '☁' },
    { id: 'salt', name: 'Соль', base: 16, icon: '🧂' },
    { id: 'fruit', name: 'Сухофрукты', base: 26, icon: '🍈' },
    { id: 'ceram', name: 'Керамика', base: 45, icon: '🏺' },
    { id: 'fish', name: 'Рыба', base: 34, icon: '🐟' },
  ];
  const G = Object.fromEntries(GOODS.map(g => [g.id, g]));

  // Исторические города. Координаты — по развалинам или по нынешним городам рядом.
  const CITIES = [
    { id: 'nisa', name: 'Ниса', lng: 58.20, lat: 37.95, make: ['carpet', 'fruit'], want: ['silk', 'fish'],
      fact: 'Ниса — резиденция парфянских царей у подножия Копетдага, рядом с нынешним Ашхабадом. Крепости Старой и Новой Нисы внесены в список Всемирного наследия ЮНЕСКО.' },
    { id: 'abiverd', name: 'Абиверд', lng: 59.65, lat: 37.30, make: ['ceram', 'fruit'], want: ['salt', 'spice'],
      fact: 'Абиверд — средневековый город в предгорьях Копетдага на дороге из Нисы в Мерв, славился ремесленниками и садами.' },
    { id: 'tejen', name: 'Теджен', lng: 60.50, lat: 37.38, make: ['cotton', 'fruit'], want: ['ceram', 'carpet'],
      fact: 'Теджен — оазис на одноимённой реке, которая течёт с гор и теряется в песках Каракумов.' },
    { id: 'serakhs', name: 'Серахс', lng: 61.21, lat: 36.53, make: ['spice', 'silk'], want: ['cotton', 'salt'],
      fact: 'Серахс — древний город на перекрёстке дорог в Нишапур и Герат. Здесь сохранился мавзолей Абу-л-Фазла, построенный в XI веке.' },
    { id: 'merv', name: 'Мерв', lng: 62.19, lat: 37.66, make: ['silk', 'ceram'], want: ['fish', 'cotton'],
      fact: 'Мерв в оазисе реки Мургаб был одним из крупнейших городов средневекового мира и столицей сельджуков. Мавзолей султана Санджара XII века стоит до сих пор. Древний Мерв — объект Всемирного наследия ЮНЕСКО.' },
    { id: 'amul', name: 'Амуль', lng: 63.58, lat: 39.07, make: ['cotton', 'fruit'], want: ['carpet', 'ceram'],
      fact: 'Амуль — переправа через Амударью на пути из Мерва в Бухару, рядом с нынешним Туркменабатом.' },
    { id: 'zemm', name: 'Земм', lng: 65.21, lat: 37.83, make: ['spice', 'silk'], want: ['carpet', 'fish'],
      fact: 'Земм — переправа через Амударью у нынешнего Керки, откуда дороги вели на юг, в Балх и Индию.' },
    { id: 'gurganj', name: 'Гургандж', lng: 59.15, lat: 42.32, make: ['carpet', 'cotton'], want: ['spice', 'silk'],
      fact: 'Гургандж (Куня-Ургенч) — столица Хорезма. Минарет Кутлуг-Тимура высотой около 60 метров и мавзолей Тюрабек-ханым — объекты Всемирного наследия ЮНЕСКО.' },
    { id: 'dehistan', name: 'Дехистан', lng: 54.72, lat: 37.80, make: ['salt', 'ceram'], want: ['silk', 'fruit'],
      fact: 'Дехистан (Мисриан) — средневековый город на юго-западе, на дороге к Каспию. От него остались порталы мечети и минареты XI–XII веков.' },
    { id: 'balkan', name: 'Балкан', lng: 53.00, lat: 40.00, make: ['fish', 'salt'], want: ['carpet', 'spice'],
      fact: 'Каспийская гавань у Балханских гор: отсюда товары шли морем, а в обмен везли рыбу и соль.' },
  ];
  const C = Object.fromEntries(CITIES.map(c => [c.id, c]));

  const TERRAIN = {
    steppe: { name: 'степь', speed: 40, use: 1, events: { bandits: 0.045, oasis: 0.04, merchant: 0.05, lame: 0.03, guide: 0.03, nomads: 0.04 } },
    river: { name: 'вдоль реки', speed: 45, use: 1, events: { bandits: 0.035, merchant: 0.06, lame: 0.025, guide: 0.02, nomads: 0.05 } },
    desert: { name: 'пустыня', speed: 32, use: 1.5, events: { bandits: 0.06, storm: 0.08, oasis: 0.05, merchant: 0.03, lame: 0.04, dry: 0.05, guide: 0.04 } },
  };
  const ROUTES = [
    ['nisa', 'abiverd', 'steppe'], ['abiverd', 'tejen', 'steppe'], ['tejen', 'serakhs', 'river'], ['tejen', 'merv', 'desert'],
    ['serakhs', 'merv', 'steppe'], ['merv', 'amul', 'desert'], ['amul', 'zemm', 'river'], ['amul', 'gurganj', 'river'],
    ['nisa', 'dehistan', 'steppe'], ['dehistan', 'balkan', 'desert'], ['balkan', 'gurganj', 'desert'], ['nisa', 'gurganj', 'desert'],
    ['merv', 'zemm', 'desert'],
  ];
  function km(a, b) {
    const R = 6371, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const ROUTE = {};
  for (const [a, b, t] of ROUTES) {
    const d = km(C[a], C[b]) * 1.15, days = Math.max(2, Math.round(d / TERRAIN[t].speed));
    ROUTE[a + '-' + b] = ROUTE[b + '-' + a] = { a, b, terrain: t, km: Math.round(d), days };
  }
  const neighbors = id => ROUTES.filter(r => r[0] === id || r[1] === id).map(r => (r[0] === id ? r[1] : r[0]));
  const route = (a, b) => ROUTE[a + '-' + b] || null;

  const RULES = { goal: 10000, limit: 150, camelBuy: 90, camelSell: 55, guardHire: 70, guardPay: 2, provPrice: 4, capPerCamel: 8, maxCamels: 12, maxGuards: 8 };

  function mix(a) { let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  function rand(s) { s.rs = (s.rs + 0x6D2B79F5) >>> 0; return mix(s.rs); }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; return mix(a); }; }

  function newCaravan(city, name) {
    return { name, city, travel: null, gold: 500, camels: 3, guards: 1, prov: 14, cargo: Object.fromEntries(GOODS.map(g => [g.id, 0])) };
  }
  function create(opts) {
    opts = opts || {};
    const s = { v: 1, rs: (opts.seed >>> 0) || 1, day: 1, rival: opts.rival || 'medium', over: null,
      me: newCaravan('merv', 'Вы'), bot: null, sat: {}, mod: {}, seen: {}, visited: { merv: true }, news: [], pending: null, log: [] };
    for (const c of CITIES) {
      s.sat[c.id] = {}; s.mod[c.id] = {};
      for (const g of GOODS) { s.sat[c.id][g.id] = 0; s.mod[c.id][g.id] = 0.85 + rand(s) * 0.3; }
    }
    if (s.rival !== 'none') s.bot = newCaravan('nisa', 'Соперник');
    remember(s, 'merv');
    return s;
  }

  // ---------- рынок ----------
  function factor(cid, gid) { const c = C[cid]; return c.make.includes(gid) ? 0.55 : c.want.includes(gid) ? 1.75 : 1; }
  function midPrice(s, cid, gid, extraSat) {
    return G[gid].base * factor(cid, gid) * s.mod[cid][gid] * Math.exp(0.45 * (s.sat[cid][gid] + (extraSat || 0)));
  }
  const SAT_STEP = 0.016;
  const buyPrice = (s, cid, gid, k) => Math.max(1, Math.round(midPrice(s, cid, gid, (k || 0) * SAT_STEP) * 1.05));
  const sellPrice = (s, cid, gid, k) => Math.max(1, Math.round(midPrice(s, cid, gid, -(k || 0) * SAT_STEP) * 0.95));
  function prices(s, cid) {
    const out = {};
    for (const g of GOODS) out[g.id] = { buy: buyPrice(s, cid, g.id), sell: sellPrice(s, cid, g.id), tag: factor(cid, g.id) };
    return out;
  }
  function remember(s, cid) { s.seen[cid] = { day: s.day, p: prices(s, cid) }; }
  const cargoUsed = c => GOODS.reduce((n, g) => n + c.cargo[g.id], 0);
  const capacity = c => c.camels * RULES.capPerCamel;
  const provMax = c => 10 + c.camels * 6;
  const dailyUse = (c, terrain) => Math.ceil((1 + Math.floor((c.camels + c.guards) / 3)) * (terrain ? TERRAIN[terrain].use : 1));

  function costToBuy(s, cid, gid, q) { let t = 0; for (let k = 0; k < q; k++) t += buyPrice(s, cid, gid, k); return t; }
  function incomeToSell(s, cid, gid, q) { let t = 0; for (let k = 0; k < q; k++) t += sellPrice(s, cid, gid, k); return t; }
  function maxBuy(s, c, gid) {
    const room = capacity(c) - cargoUsed(c);
    let q = 0, t = 0;
    while (q < room) { const p = buyPrice(s, c.city, gid, q); if (t + p > c.gold) break; t += p; q++; }
    return q;
  }
  function buy(s, c, gid, q) {
    if (c.travel || q <= 0) return 0;
    q = Math.min(q, maxBuy(s, c, gid));
    if (!q) return 0;
    const cost = costToBuy(s, c.city, gid, q);
    c.gold -= cost; c.cargo[gid] += q; s.sat[c.city][gid] += q * SAT_STEP;
    if (c === s.me) remember(s, c.city);
    checkEnd(s);
    return q;
  }
  function sell(s, c, gid, q) {
    if (c.travel) return 0;
    q = Math.min(q, c.cargo[gid]);
    if (q <= 0) return 0;
    const inc = incomeToSell(s, c.city, gid, q);
    c.gold += inc; c.cargo[gid] -= q; s.sat[c.city][gid] -= q * SAT_STEP;
    if (c === s.me) remember(s, c.city);
    checkEnd(s);
    return q;
  }
  function buyCamel(s, c) {
    if (c.travel || c.camels >= RULES.maxCamels || c.gold < RULES.camelBuy) return false;
    c.gold -= RULES.camelBuy; c.camels++; return true;
  }
  function sellCamel(s, c) {
    if (c.travel || c.camels <= 1) return false;
    if (cargoUsed(c) > (c.camels - 1) * RULES.capPerCamel) return false;
    c.camels--; c.gold += RULES.camelSell; c.prov = Math.min(c.prov, provMax(c)); return true;
  }
  function hireGuard(s, c) {
    if (c.travel || c.guards >= RULES.maxGuards || c.gold < RULES.guardHire) return false;
    c.gold -= RULES.guardHire; c.guards++; return true;
  }
  function dismissGuard(s, c) { if (c.travel || c.guards <= 0) return false; c.guards--; return true; }
  function buyProv(s, c, n) {
    if (c.travel) return 0;
    n = Math.min(n, provMax(c) - c.prov, Math.floor(c.gold / RULES.provPrice));
    if (n <= 0) return 0;
    c.prov += n; c.gold -= n * RULES.provPrice; return n;
  }
  function capital(c) {
    let v = c.gold + c.camels * RULES.camelSell + c.prov * 2;
    for (const g of GOODS) v += c.cargo[g.id] * g.base * 0.8;
    return Math.round(v);
  }
  // сколько припасов нужно на дорогу (с запасом на бурю)
  function provNeed(c, to) {
    const r = route(c.city, to); if (!r) return 0;
    return dailyUse(c, r.terrain) * (r.days + 1);
  }

  // ---------- дорога ----------
  function depart(s, c, to) {
    const r = route(c.city, to);
    if (!r || c.travel || s.over || s.pending) return false;
    c.travel = { from: c.city, to, days: r.days, done: 0, terrain: r.terrain };
    return true;
  }
  function news(s, text) { s.news.push({ day: s.day, text }); if (s.news.length > 40) s.news.shift(); }
  function loseCamel(s, c) {
    if (c.camels <= 0) return [];
    c.camels--;
    const lost = [];
    let over = cargoUsed(c) - capacity(c);
    for (const g of GOODS.slice().sort((a, b) => a.base - b.base)) {
      if (over <= 0) break;
      const k = Math.min(over, c.cargo[g.id]);
      if (k) { c.cargo[g.id] -= k; over -= k; lost.push(k + ' ' + g.name.toLowerCase()); }
    }
    c.prov = Math.min(c.prov, provMax(c));
    return lost;
  }
  function loseCargoShare(c, share) {
    const lost = [];
    for (const g of GOODS) {
      const k = Math.floor(c.cargo[g.id] * share + (c.cargo[g.id] > 0 && share > 0.3 ? 0.5 : 0));
      if (k > 0) { c.cargo[g.id] -= k; lost.push(k + ' ' + g.name.toLowerCase()); }
    }
    return lost;
  }
  // один день мира: расход, жалованье, рынок, соперник
  function worldDay(s) {
    s.day++;
    for (const c of CITIES) for (const g of GOODS) {
      s.sat[c.id][g.id] *= 0.93;
      if (rand(s) < 0.03) s.mod[c.id][g.id] = 0.8 + rand(s) * 0.4; // слухи: где-то неурожай, где-то пришёл большой караван
    }
    if (s.bot) botDay(s);
  }
  function upkeep(s, c, terrain) {
    const use = dailyUse(c, terrain);
    const notes = [];
    if (c.prov >= use) c.prov -= use;
    else {
      c.prov = 0;
      if (c.camels > 1) { const lost = loseCamel(s, c); notes.push('Кончились припасы: пал верблюд' + (lost.length ? ', брошено ' + lost.join(', ') : '')); }
      else if (c.guards > 0) { c.guards--; notes.push('Кончились припасы: охранник ушёл'); }
    }
    const pay = c.guards * RULES.guardPay;
    if (c.gold >= pay) c.gold -= pay;
    else if (c.guards > 0) { c.guards--; notes.push('Нечем платить — охранник ушёл'); }
    return notes;
  }

  // Шаг игрока: день пути (или отдыха в городе). Возвращает { notes, event, arrived }.
  function step(s) {
    const me = s.me;
    if (s.over || s.pending) return { notes: [] };
    const t = me.travel;
    const notes = upkeep(s, me, t ? t.terrain : null);
    worldDay(s);
    if (!t) { remember(s, me.city); checkEnd(s); return { notes, rested: true }; }
    t.done++;
    if (t.done >= t.days) {
      me.city = t.to; me.travel = null;
      const first = !s.visited[me.city]; s.visited[me.city] = true;
      remember(s, me.city);
      checkEnd(s);
      return { notes, arrived: me.city, first };
    }
    const ev = rollEvent(s, me, t.terrain);
    if (ev) s.pending = ev;
    checkEnd(s);
    return { notes, event: ev };
  }

  function rollEvent(s, c, terrain) {
    const table = TERRAIN[terrain].events;
    let r = rand(s);
    for (const [kind, p] of Object.entries(table)) {
      if (r < p) return makeEvent(s, c, kind);
      r -= p;
    }
    return null;
  }
  function pick(s, arr) { return arr[Math.floor(rand(s) * arr.length)]; }
  function makeEvent(s, c, kind) {
    const t = c.travel;
    if (kind === 'bandits') {
      const toll = Math.max(30, Math.round(c.gold * 0.15));
      const win = Math.min(0.9, 0.2 + 0.13 * c.guards);
      return { kind, title: 'Разбойники!', text: `Из-за бархана выезжают всадники и требуют дань. С вами ${c.guards} ${plural(c.guards, 'охранник', 'охранника', 'охранников')} — шанс отбиться около ${Math.round(win * 100)}%.`,
        options: [`Откупиться (${toll} тилла)`, 'Защищаться', 'Бежать'], toll, win };
    }
    if (kind === 'storm') return { kind, title: 'Песчаная буря', text: 'Небо пожелтело, ветер несёт песок. Переждать — потерять день. Идти дальше — рискнуть грузом и верблюдами.', options: ['Переждать день', 'Идти сквозь бурю'] };
    if (kind === 'oasis') { const n = 4 + Math.floor(rand(s) * 4); return { kind, title: 'Оазис', text: `Среди песков — колодец и тень тутовника. Можно пополнить припасы (+${n}).`, options: ['Набрать воды'], n }; }
    if (kind === 'dry') return { kind, title: 'Пересохший колодец', text: 'Колодец, на который рассчитывал караванбаши, пуст. Приходится тратить свои запасы (−3 припаса).', options: ['Идти дальше'] };
    if (kind === 'nomads') return { kind, title: 'Кочевники', text: 'У дороги стоят юрты. Хозяева угощают чалом и чуреком и дают припасы в дорогу (+3).', options: ['Поблагодарить'] };
    if (kind === 'guide') {
      if (t.days - t.done < 2) return null;
      return { kind, title: 'Проводник', text: 'Старый проводник знает короткую тропу между колодцами. Он просит 40 тилла и сократит путь на день.', options: ['Нанять за 40', 'Отказаться'] };
    }
    if (kind === 'lame') {
      if (c.camels <= 1) return null;
      return { kind, title: 'Хромой верблюд', text: 'Один верблюд захромал. Можно бросить его вместе с частью груза или задержаться на день и попробовать вылечить.', options: ['Бросить верблюда', 'Лечить (+1 день)'] };
    }
    if (kind === 'merchant') {
      const have = GOODS.filter(g => c.cargo[g.id] > 0);
      if (have.length && rand(s) < 0.5) {
        const g = pick(s, have), q = Math.min(c.cargo[g.id], 4 + Math.floor(rand(s) * 6)), p = Math.round(g.base * (1.15 + rand(s) * 0.35));
        return { kind, sub: 'sell', g: g.id, q, p, title: 'Встречный купец', text: `Купец хочет купить ${q} ед. товара «${g.name}» по ${p} тилла (обычная цена около ${g.base}).`, options: [`Продать за ${q * p}`, 'Отказаться'] };
      }
      const g = pick(s, GOODS), q = 3 + Math.floor(rand(s) * 6), p = Math.round(g.base * (0.55 + rand(s) * 0.25));
      return { kind, sub: 'buy', g: g.id, q, p, title: 'Встречный купец', text: `Купец распродаёт ${q} ед. товара «${g.name}» по ${p} тилла (обычная цена около ${g.base}).`, options: [`Купить за ${q * p}`, 'Отказаться'] };
    }
    return null;
  }

  // Выбор варианта в событии. Возвращает текст исхода.
  function choose(s, k) {
    const e = s.pending, c = s.me, t = c.travel;
    if (!e) return '';
    s.pending = null;
    const r = rand(s);
    let out = '';
    switch (e.kind) {
      case 'bandits':
        if (k === 0) { const pay = Math.min(c.gold, e.toll); c.gold -= pay; out = `Вы отдали ${pay} тилла. Разбойники ускакали.`; }
        else if (k === 1) {
          if (r < e.win) {
            const loot = 40 + Math.floor(rand(s) * 90); c.gold += loot;
            out = `Охрана отбилась! В брошенных тюках нашлось ${loot} тилла.`;
            if (c.guards > 0 && rand(s) < 0.25) { c.guards--; out += ' Один охранник ранен и остался в селении.'; }
          } else {
            const lost = loseCargoShare(c, 0.35), gold = Math.round(c.gold * 0.2); c.gold -= gold;
            out = 'Разбойники взяли верх. ' + (lost.length ? 'Отобрали ' + lost.join(', ') + '. ' : '') + `Пропало ${gold} тилла.`;
            if (c.guards > 0) { c.guards--; out += ' Один охранник бежал.'; }
          }
        } else {
          if (r < 0.45 + 0.04 * Math.max(0, 6 - c.camels)) { t.days++; out = 'Караван свернул в барханы и ушёл от погони, но потерял день.'; }
          else { const lost = loseCargoShare(c, 0.2); out = 'Уйти не удалось. ' + (lost.length ? 'Пришлось бросить ' + lost.join(', ') + '.' : 'Разбойники забрали немного провизии.'); c.prov = Math.max(0, c.prov - 2); }
        }
        break;
      case 'storm':
        if (k === 0) { t.days++; out = 'Буря стихла к вечеру. Потерян день.'; }
        else if (r < 0.5) out = 'Караван прошёл сквозь бурю без потерь.';
        else if (r < 0.8 || c.camels <= 1) { const lost = loseCargoShare(c, 0.15); out = lost.length ? 'Ветер сорвал тюки: пропало ' + lost.join(', ') + '.' : 'Буря потрепала караван, но груз уцелел.'; }
        else { const lost = loseCamel(s, c); out = 'В буре отбился верблюд' + (lost.length ? ', с ним пропало ' + lost.join(', ') : '') + '.'; }
        break;
      case 'oasis': c.prov = Math.min(provMax(c), c.prov + e.n); out = `Припасы пополнены (+${e.n}).`; break;
      case 'dry': c.prov = Math.max(0, c.prov - 3); out = 'Караван идёт дальше.'; break;
      case 'nomads': c.prov = Math.min(provMax(c), c.prov + 3); out = 'Добрая встреча в пути.'; break;
      case 'guide':
        if (k === 0 && c.gold >= 40) { c.gold -= 40; t.days = Math.max(t.done + 1, t.days - 1); out = 'Проводник ведёт короткой тропой — на день быстрее.'; }
        else out = k === 0 ? 'Не хватает денег. Караван идёт своей дорогой.' : 'Караван идёт своей дорогой.';
        break;
      case 'lame':
        if (k === 0) { const lost = loseCamel(s, c); out = 'Верблюда пришлось оставить' + (lost.length ? '; брошено ' + lost.join(', ') : '') + '.'; }
        else { t.days++; if (r < 0.7) out = 'Через день верблюд снова на ногах.'; else { const lost = loseCamel(s, c); out = 'Вылечить не удалось' + (lost.length ? '; брошено ' + lost.join(', ') : '') + '.'; } }
        break;
      case 'merchant':
        if (k === 0 && e.sub === 'sell') { const q = Math.min(e.q, c.cargo[e.g]); c.cargo[e.g] -= q; c.gold += q * e.p; out = `Продано ${q} ед. за ${q * e.p} тилла.`; }
        else if (k === 0) {
          const q = Math.min(e.q, capacity(c) - cargoUsed(c), Math.floor(c.gold / e.p));
          if (q > 0) { c.cargo[e.g] += q; c.gold -= q * e.p; out = `Куплено ${q} ед. за ${q * e.p} тилла.`; } else out = 'Нет места или денег — сделка не состоялась.';
        } else out = 'Купцы разошлись.';
        break;
    }
    checkEnd(s);
    return out;
  }

  // ---------- соперник ----------
  const BOT = {
    easy: { random: 0.4, know: false, look2: false, camels: 6 },
    medium: { random: 0.1, know: true, look2: false, camels: 9 },
    hard: { random: 0, know: true, look2: true, camels: 12 },
  };
  function botDay(s) {
    const b = s.bot, L = BOT[s.rival];
    const t = b.travel;
    if (t) {
      upkeep(s, b, t.terrain);
      // события соперника разыгрываются сами
      const r = rand(s), tbl = TERRAIN[t.terrain].events;
      if (r < tbl.bandits) {
        if (rand(s) > 0.2 + 0.13 * b.guards) { loseCargoShare(b, 0.3); b.gold = Math.round(b.gold * 0.85); news(s, 'На караван соперника напали разбойники'); }
      } else if (tbl.storm && r < tbl.bandits + tbl.storm) t.days++;
      t.done++;
      if (t.done >= t.days) { b.city = t.to; b.travel = null; }
      else return;
    }
    botInCity(s, b, L);
  }
  function estSell(s, L, cid, gid, q) {
    if (L.know) return incomeToSell(s, cid, gid, q);
    return q * G[gid].base * factor(cid, gid) * 0.95;
  }
  function botInCity(s, b, L) {
    const sold = [];
    for (const g of GOODS) if (b.cargo[g.id]) { const q = b.cargo[g.id]; sell(s, b, g.id, q); sold.push(g.name.toLowerCase()); }
    if (sold.length) news(s, `Соперник продал ${sold.join(', ')} в городе ${C[b.city].name}`);
    while (b.camels < L.camels && b.gold > 400 + b.camels * 120) buyCamel(s, b);
    if (s.rival === 'hard') while (b.guards < 4 && b.gold > 1500 + b.guards * 500) hireGuard(s, b);
    // план: куда идти и что везти
    const opts = [];
    for (const d of neighbors(b.city)) {
      const r = route(b.city, d);
      let best = null;
      for (const g of GOODS) {
        const room = capacity(b), q = Math.min(room, Math.floor((b.gold - 60) / Math.max(1, buyPrice(s, b.city, g.id))));
        if (q <= 0) continue;
        const prof = estSell(s, L, d, g.id, q) - costToBuy(s, b.city, g.id, q);
        if (!best || prof > best.prof) best = { g: g.id, q, prof };
      }
      let v = (best ? Math.max(0, best.prof) : 0) / r.days;
      if (L.look2) { // ещё один переход вперёд по базовым ценам
        let next = 0;
        for (const d2 of neighbors(d)) {
          const r2 = route(d, d2);
          for (const g of GOODS) next = Math.max(next, (G[g.id].base * (factor(d2, g.id) - factor(d, g.id)) * capacity(b) * 0.8) / r2.days);
        }
        v = v * 0.9 + next * 0.1;
      }
      opts.push({ d, best, v });
    }
    let choice = opts.reduce((a, o) => (o.v > a.v ? o : a), opts[0]);
    if (rand(s) < L.random) choice = opts[Math.floor(rand(s) * opts.length)];
    if (choice.best && choice.best.prof > 0) buy(s, b, choice.best.g, choice.best.q);
    const need = provNeed(b, choice.d);
    if (b.prov < need) buyProv(s, b, need - b.prov + 2);
    depart(s, b, choice.d);
  }

  // ---------- итог ----------
  function checkEnd(s) {
    if (s.over) return s.over;
    const me = capital(s.me), bot = s.bot ? capital(s.bot) : 0;
    if (me >= RULES.goal) s.over = { win: true, reason: 'goal' };
    else if (s.bot && bot >= RULES.goal) s.over = { win: false, reason: 'rival' };
    else if (s.day > RULES.limit) s.over = { win: !s.bot ? false : me > bot, reason: 'time' };
    else if (s.me.camels === 0 || (s.me.camels <= 1 && s.me.gold < 20 && cargoUsed(s.me) === 0 && !s.me.travel)) s.over = { win: false, reason: 'ruin' };
    return s.over;
  }
  function plural(n, a, b, c) { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? b : c; }

  const api = { GOODS, G, CITIES, C, ROUTES, ROUTE, TERRAIN, RULES, neighbors, route, create, prices, buyPrice, sellPrice, costToBuy, incomeToSell,
    maxBuy, buy, sell, buyCamel, sellCamel, hireGuard, dismissGuard, buyProv, capital, cargoUsed, capacity, provMax, provNeed, dailyUse,
    depart, step, choose, checkEnd, rng, plural, factor, botInCity, BOT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KerwenEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
