// Sudoku rules, a human-style logic solver (for rating and hints), and a generator.
// Grid: 9 strings of 9 chars, '.' = empty, '1'–'9' = given. Cells are numbered 0–80 (row * 9 + col).

const ALL = 0x3fe;   // bits 1–9
const bit = (v) => 1 << v;
const count = (m) => { let n = 0; for (let v = 1; v <= 9; v++) if (m & bit(v)) n++; return n; };
const first = (m) => { for (let v = 1; v <= 9; v++) if (m & bit(v)) return v; return 0; };

export const UNITS = (() => {
  const u = [];
  for (let r = 0; r < 9; r++) u.push(Array.from({ length: 9 }, (_, c) => r * 9 + c));
  for (let c = 0; c < 9; c++) u.push(Array.from({ length: 9 }, (_, r) => r * 9 + c));
  for (let b = 0; b < 9; b++) {
    const r0 = Math.floor(b / 3) * 3, c0 = (b % 3) * 3;
    u.push(Array.from({ length: 9 }, (_, k) => (r0 + Math.floor(k / 3)) * 9 + c0 + (k % 3)));
  }
  return u;
})();
const UNITS_OF = Array.from({ length: 81 }, (_, i) => UNITS.map((u, k) => (u.includes(i) ? k : -1)).filter((k) => k >= 0));
const PEERS = Array.from({ length: 81 }, (_, i) => [...new Set(UNITS_OF[i].flatMap((k) => UNITS[k]))].filter((j) => j !== i));

export const toCells = (rows) => rows.join('').split('').map((ch) => (ch === '.' ? 0 : Number(ch)));
export const toRows = (cells) => Array.from({ length: 9 }, (_, r) => cells.slice(r * 9, r * 9 + 9).map((v) => v || '.').join(''));

/** Cells (as "r,c") breaking a rule: same number twice in a row, column or box. */
export function conflicts(values) {
  const bad = new Set();
  for (const unit of UNITS) {
    const seen = new Map();
    for (const i of unit) {
      const v = values[Math.floor(i / 9)][i % 9];
      if (!v) continue;
      if (seen.has(v)) { bad.add(`${Math.floor(i / 9)},${i % 9}`); bad.add(seen.get(v)); } else seen.set(v, `${Math.floor(i / 9)},${i % 9}`);
    }
  }
  return bad;
}
export const isComplete = (values) => values.every((row) => row.every((v) => v)) && conflicts(values).size === 0;

/** Counts solutions up to `limit`. */
export function countSolutions(rows, limit = 2) {
  const g = toCells(rows);
  let n = 0;
  let solution = null;
  (function go() {
    if (n >= limit) return;
    let best = -1, bestMask = 0, bestCount = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      let m = ALL;
      for (const j of PEERS[i]) if (g[j]) m &= ~bit(g[j]);
      const c = count(m);
      if (c < bestCount) { best = i; bestMask = m; bestCount = c; if (c <= 1) break; }
    }
    if (best < 0) { n++; solution ??= [...g]; return; }
    for (let v = 1; v <= 9; v++) {
      if (!(bestMask & bit(v))) continue;
      g[best] = v; go(); g[best] = 0;
      if (n >= limit) return;
    }
  })();
  return { count: n, solution };
}

/**
 * Logic solver with human techniques. level 'basic' = naked + hidden singles; 'hard' adds pointing/claiming
 * (box–line) and naked/hidden pairs. Returns { solved, cells, cand, used: Set of technique names }.
 * With `stopAtPlacement`, stops at the first placed cell and returns it as `placed: { i, v, how }`.
 */
export function logic(cells, level = 'hard', { stopAtPlacement = false } = {}) {
  const g = [...cells];
  const cand = g.map((v, i) => {
    if (v) return 0;
    let m = ALL;
    for (const j of PEERS[i]) if (g[j]) m &= ~bit(g[j]);
    return m;
  });
  const used = new Set();
  const place = (i, v) => { g[i] = v; cand[i] = 0; for (const j of PEERS[i]) cand[j] &= ~bit(v); };

  for (let guard = 0; guard < 1000; guard++) {
    // Naked single
    let placed = null;
    for (let i = 0; i < 81 && !placed; i++) if (!g[i] && count(cand[i]) === 1) placed = { i, v: first(cand[i]), how: 'naked' };
    // Hidden single
    for (let k = 0; k < 27 && !placed; k++) {
      for (let v = 1; v <= 9 && !placed; v++) {
        if (UNITS[k].some((i) => g[i] === v)) continue;
        const where = UNITS[k].filter((i) => cand[i] & bit(v));
        if (where.length === 1) placed = { i: where[0], v, how: 'hidden', unit: k };
      }
    }
    if (placed) {
      used.add(placed.how === 'naked' ? 'naked single' : 'hidden single');
      place(placed.i, placed.v);
      if (stopAtPlacement) return { solved: g.every(Boolean), cells: g, cand, used, placed };
      continue;
    }
    if (g.some((v, i) => !v && !cand[i])) break;          // contradiction
    if (level !== 'hard') break;

    let progress = false;
    // Pointing / claiming: in a box, a number's candidates on one line → remove from the rest of that line (and vice versa).
    for (let b = 18; b < 27 && !progress; b++) {
      for (let v = 1; v <= 9 && !progress; v++) {
        const where = UNITS[b].filter((i) => cand[i] & bit(v));
        if (where.length < 2) continue;
        for (const lineUnits of [where.map((i) => Math.floor(i / 9)), where.map((i) => 9 + (i % 9))]) {
          if (!lineUnits.every((u) => u === lineUnits[0])) continue;
          for (const j of UNITS[lineUnits[0]]) if (!UNITS[b].includes(j) && cand[j] & bit(v)) { cand[j] &= ~bit(v); progress = true; }
          if (progress) used.add('pointing');
        }
      }
    }
    for (let l = 0; l < 18 && !progress; l++) {
      for (let v = 1; v <= 9 && !progress; v++) {
        const where = UNITS[l].filter((i) => cand[i] & bit(v));
        if (where.length < 2) continue;
        const boxes = where.map((i) => UNITS_OF[i][2]);
        if (!boxes.every((x) => x === boxes[0])) continue;
        for (const j of UNITS[boxes[0]]) if (!UNITS[l].includes(j) && cand[j] & bit(v)) { cand[j] &= ~bit(v); progress = true; }
        if (progress) used.add('claiming');
      }
    }
    // Naked pairs
    for (let k = 0; k < 27 && !progress; k++) {
      const pairs = UNITS[k].filter((i) => count(cand[i]) === 2);
      for (let a = 0; a < pairs.length && !progress; a++) for (let b2 = a + 1; b2 < pairs.length && !progress; b2++) {
        if (cand[pairs[a]] !== cand[pairs[b2]]) continue;
        for (const j of UNITS[k]) if (j !== pairs[a] && j !== pairs[b2] && cand[j] & cand[pairs[a]]) { cand[j] &= ~cand[pairs[a]]; progress = true; }
        if (progress) used.add('naked pair');
      }
    }
    // Hidden pairs
    for (let k = 0; k < 27 && !progress; k++) {
      const spots = {};
      for (let v = 1; v <= 9; v++) spots[v] = UNITS[k].filter((i) => cand[i] & bit(v));
      for (let a = 1; a <= 9 && !progress; a++) for (let b2 = a + 1; b2 <= 9 && !progress; b2++) {
        if (spots[a].length !== 2 || spots[b2].length !== 2 || spots[a][0] !== spots[b2][0] || spots[a][1] !== spots[b2][1]) continue;
        for (const i of spots[a]) { const keep = cand[i] & (bit(a) | bit(b2)); if (cand[i] !== keep) { cand[i] = keep; progress = true; } }
        if (progress) used.add('hidden pair');
      }
    }
    if (!progress) break;
  }
  return { solved: g.every(Boolean), cells: g, cand, used, placed: null };
}

/** Hint: a cell that can be worked out now from the correct numbers on the board (never the value). */
export function nextLogicalCell(values) {
  const cells = values.flat();
  const r = logic(cells, 'hard', { stopAtPlacement: true });
  if (!r.placed) return null;
  const { i, how, unit } = r.placed;
  return { target: [Math.floor(i / 9), i % 9], how, unit: unit != null ? UNITS[unit].map((j) => [Math.floor(j / 9), j % 9]) : null };
}

function shuffle(a, rand) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function randomFull(rand) {
  const g = Array(81).fill(0);
  (function go(i) {
    if (i === 81) return true;
    let m = ALL;
    for (const j of PEERS[i]) if (g[j]) m &= ~bit(g[j]);
    for (const v of shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], rand)) {
      if (!(m & bit(v))) continue;
      g[i] = v;
      if (go(i + 1)) return true;
    }
    g[i] = 0;
    return false;
  })(0);
  return g;
}

/**
 * Generates a puzzle of the wanted difficulty: 'medium' = basic moves suffice; 'hard' = needs pairs or
 * box–line interactions (but no guessing). Unique solution, symmetric clues.
 */
export function generate({ difficulty = 'hard', rand = Math.random, tries = 200 } = {}) {
  for (let t = 0; t < tries; t++) {
    const full = randomFull(rand);
    const g = [...full];
    const order = shuffle([...Array(41).keys()], rand);           // cell + its 180° twin
    for (const i of order) {
      const twin = 80 - i;
      const keep = [g[i], g[twin]];
      g[i] = 0; g[twin] = 0;
      if (countSolutions(toRows(g), 2).count !== 1) { g[i] = keep[0]; g[twin] = keep[1]; }
    }
    const basic = logic(g, 'basic').solved;
    const hard = logic(g, 'hard');
    const ok = difficulty === 'hard' ? !basic && hard.solved : basic;
    if (!ok) continue;
    return { puzzle: toRows(g), solution: toRows(full), givens: g.filter(Boolean).length, techniques: [...hard.used] };
  }
  throw new Error('no grid found, try again');
}
