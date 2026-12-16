/* Гёль — уровни режима «Ковры». Число ходов и пороги звёзд подобраны прогонами бота (см. README). */
(function (root) {
  'use strict';
  // узоры «несотканных» клеток, 8×8: # — клетку нужно соткать (собрать на ней узор)
  const P = {
    band: ['........', '........', '........', '########', '########', '........', '........', '........'],
    rhomb: ['........', '...##...', '..####..', '.######.', '.######.', '..####..', '...##...', '........'],
    frame: ['........', '.######.', '.#....#.', '.#....#.', '.#....#.', '.#....#.', '.######.', '........'],
    cross: ['...##...', '...##...', '...##...', '########', '########', '...##...', '...##...', '...##...'],
    gol: ['........', '..####..', '.#.##.#.', '.######.', '.######.', '.#.##.#.', '..####..', '........'],
    corners: ['........', '.##..##.', '.##..##.', '........', '........', '.##..##.', '.##..##.', '........'],
    stripes: ['........', '.#.##.#.', '.#.##.#.', '.#.##.#.', '.#.##.#.', '.#.##.#.', '.#.##.#.', '........'],
    bottom: ['........', '........', '........', '........', '.######.', '.######.', '.######.', '.######.'],
    full: ['........', '.######.', '.######.', '.######.', '.######.', '.######.', '.######.', '........'],
  };
  const cells = name => { const out = []; P[name].forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') out.push(y * 8 + x); })); return out; };

  // goals: score — набрать очки; collect — собрать узоры цвета c; weave — соткать все отмеченные клетки
  const LEVELS = [
    { colors: 5, moves: 11, stars: [2650, 3150], goals: [{ t: 'score', n: 1500 }] },
    { colors: 5, moves: 11, stars: [3150, 4350], goals: [{ t: 'collect', c: 0, n: 20 }] },
    { colors: 5, moves: 21, stars: [4950, 6250], goals: [{ t: 'weave' }], weave: 'band' },
    { colors: 5, moves: 16, stars: [4300, 5050], goals: [{ t: 'score', n: 3000 }] },
    { colors: 5, moves: 13, stars: [3900, 4950], goals: [{ t: 'collect', c: 0, n: 22 }, { t: 'collect', c: 1, n: 22 }] },
    { colors: 5, moves: 14, stars: [3900, 6000], goals: [{ t: 'weave' }], weave: 'rhomb' },
    { colors: 6, moves: 26, stars: [4300, 5000], goals: [{ t: 'score', n: 3200 }, { t: 'collect', c: 2, n: 18 }] },
    { colors: 6, moves: 21, stars: [3950, 4950], goals: [{ t: 'weave' }], weave: 'gol' },
    { colors: 6, moves: 18, stars: [2850, 3850], goals: [{ t: 'collect', c: 3, n: 15 }, { t: 'collect', c: 4, n: 15 }, { t: 'collect', c: 5, n: 15 }] },
    { colors: 6, moves: 25, stars: [3800, 4800], goals: [{ t: 'weave' }], weave: 'frame' },
    { colors: 6, moves: 36, stars: [6300, 7050], goals: [{ t: 'score', n: 4600 }] },
    { colors: 6, moves: 32, stars: [5050, 5800], goals: [{ t: 'weave' }, { t: 'collect', c: 5, n: 15 }], weave: 'cross' },
    { colors: 6, moves: 29, stars: [4600, 5600], goals: [{ t: 'collect', c: 1, n: 26 }, { t: 'collect', c: 2, n: 26 }] },
    { colors: 6, moves: 24, stars: [3650, 4850], goals: [{ t: 'weave' }], weave: 'corners' },
    { colors: 5, moves: 15, stars: [4650, 6400], goals: [{ t: 'score', n: 3600 }, { t: 'collect', c: 4, n: 30 }] },
    { colors: 6, moves: 20, stars: [3200, 4100], goals: [{ t: 'weave' }], weave: 'stripes' },
    { colors: 6, moves: 36, stars: [6250, 7000], goals: [{ t: 'score', n: 5200 }, { t: 'collect', c: 0, n: 22 }] },
    { colors: 6, moves: 29, stars: [5000, 5900], goals: [{ t: 'weave' }], weave: 'bottom' },
    { colors: 6, moves: 19, stars: [3350, 3900], goals: [{ t: 'collect', c: 0, n: 18 }, { t: 'collect', c: 2, n: 18 }, { t: 'collect', c: 4, n: 18 }, { t: 'collect', c: 5, n: 18 }] },
    { colors: 6, moves: 25, stars: [4950, 5400], goals: [{ t: 'weave' }, { t: 'score', n: 4000 }], weave: 'gol' },
    { colors: 6, moves: 37, stars: [7200, 8200], goals: [{ t: 'score', n: 5800 }] },
    { colors: 6, moves: 25, stars: [3600, 4900], goals: [{ t: 'weave' }, { t: 'collect', c: 3, n: 20 }], weave: 'frame' },
    { colors: 6, moves: 27, stars: [4600, 5900], goals: [{ t: 'collect', c: 1, n: 32 }, { t: 'collect', c: 3, n: 32 }] },
    { colors: 6, moves: 21, stars: [3650, 4700], goals: [{ t: 'weave' }], weave: 'full' },
  ].map((l, k) => ({ ...l, id: k + 1, weaveCells: l.weave ? cells(l.weave) : null }));

  const api = { LEVELS, PATTERNS: P };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GolLevels = api;
})(typeof window !== 'undefined' ? window : globalThis);
