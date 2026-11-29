// Yakazu rules, solver and generator (shared by the puzzle in the browser and scripts/generate-yakazu.js).
// Grid: array of rows; '#' = black cell, '.' = empty white cell, '1'–'9' = given.
// Rule: every horizontal or vertical run of N ≥ 2 white cells contains 1…N exactly once.
// A single white cell in one direction is only constrained by its run in the other direction.

/** Runs of white cells (length ≥ 2): arrays of [r, c]. Also returns, per cell, the indexes of its runs. */
export function runsOf(rows) {
  const n = rows.length, m = rows[0].length;
  const runs = [];
  const cellRuns = rows.map((row) => [...row].map(() => []));
  const scan = (outer, inner, at) => {
    for (let a = 0; a < outer; a++) {
      let run = [];
      for (let b = 0; b <= inner; b++) {
        const pos = b < inner ? at(a, b) : null;
        if (pos && rows[pos[0]][pos[1]] !== '#') run.push(pos);
        else {
          if (run.length >= 2) { runs.push(run); run.forEach(([r, c]) => cellRuns[r][c].push(runs.length - 1)); }
          run = [];
        }
      }
    }
  };
  scan(n, m, (r, c) => [r, c]);
  scan(m, n, (c, r) => [r, c]);
  return { runs, cellRuns };
}

/** Problems in a (partial) fill: cells whose value repeats in a run or exceeds the run's length. */
export function conflicts(rows, values) {
  const { runs } = runsOf(rows);
  const bad = new Set();
  for (const run of runs) {
    const seen = new Map();
    for (const [r, c] of run) {
      const v = values[r][c];
      if (!v) continue;
      if (v > run.length) bad.add(`${r},${c}`);
      if (seen.has(v)) { bad.add(`${r},${c}`); bad.add(seen.get(v)); } else seen.set(v, `${r},${c}`);
    }
  }
  return bad;
}

export function isComplete(rows, values) {
  for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) {
    if (rows[r][c] !== '#' && !values[r][c]) return false;
  }
  return conflicts(rows, values).size === 0;
}

// ---- Solver -------------------------------------------------------------

function setup(rows) {
  const { runs, cellRuns } = runsOf(rows);
  const cells = [];
  for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) {
    if (rows[r][c] === '#') continue;
    const lens = cellRuns[r][c].map((i) => runs[i].length);
    cells.push({ r, c, runs: cellRuns[r][c], max: lens.length ? Math.min(...lens) : 9 });
  }
  return { runs, cells };
}

/** Counts solutions up to `limit` (backtracking with the most-constrained cell first). */
export function countSolutions(rows, limit = 2) {
  const { runs, cells } = setup(rows);
  const val = new Map(cells.map((x) => [`${x.r},${x.c}`, rows[x.r][x.c] === '.' ? 0 : Number(rows[x.r][x.c])]));
  const used = runs.map((run) => new Set(run.map(([r, c]) => val.get(`${r},${c}`)).filter(Boolean)));
  let count = 0;
  let solution = null;
  const free = cells.filter((x) => !val.get(`${x.r},${x.c}`));
  const options = (x) => {
    const out = [];
    for (let v = 1; v <= x.max; v++) if (x.runs.every((i) => !used[i].has(v))) out.push(v);
    return out;
  };
  (function go() {
    if (count >= limit) return;
    let best = null, bestOpts = null;
    for (const x of free) {
      if (val.get(`${x.r},${x.c}`)) continue;
      const o = options(x);
      if (!best || o.length < bestOpts.length) { best = x; bestOpts = o; if (o.length <= 1) break; }
    }
    if (!best) { count++; if (!solution) solution = new Map(val); return; }
    for (const v of bestOpts) {
      val.set(`${best.r},${best.c}`, v); best.runs.forEach((i) => used[i].add(v));
      go();
      val.set(`${best.r},${best.c}`, 0); best.runs.forEach((i) => used[i].delete(v));
      if (count >= limit) return;
    }
  })();
  return { count, solution };
}

/**
 * Logic-only solver (naked singles + hidden singles per run). Returns true if it fills the whole grid,
 * i.e. the puzzle can be solved by deduction alone, without guessing.
 */
export function solvesByLogic(rows) {
  const { runs, cells } = setup(rows);
  const key = (x) => `${x.r},${x.c}`;
  const val = new Map(cells.map((x) => [key(x), rows[x.r][x.c] === '.' ? 0 : Number(rows[x.r][x.c])]));
  const byKey = new Map(cells.map((x) => [key(x), x]));
  const cand = new Map();
  for (const x of cells) {
    if (val.get(key(x))) continue;
    const s = new Set();
    for (let v = 1; v <= x.max; v++) s.add(v);
    cand.set(key(x), s);
  }
  const place = (k, v) => {
    val.set(k, v); cand.delete(k);
    for (const i of byKey.get(k).runs) for (const [r, c] of runs[i]) cand.get(`${r},${c}`)?.delete(v);
  };
  for (const [k, v] of val) if (v) for (const i of byKey.get(k).runs) for (const [r, c] of runs[i]) cand.get(`${r},${c}`)?.delete(v);
  let progress = true;
  while (progress && cand.size) {
    progress = false;
    for (const [k, s] of cand) {
      if (s.size === 0) return false;
      if (s.size === 1) { place(k, [...s][0]); progress = true; }
    }
    for (const run of runs) {
      for (let v = 1; v <= run.length; v++) {
        const where = run.filter(([r, c]) => cand.get(`${r},${c}`)?.has(v));
        const placed = run.some(([r, c]) => val.get(`${r},${c}`) === v);
        if (!placed && where.length === 1) { place(`${where[0][0]},${where[0][1]}`, v); progress = true; }
      }
    }
  }
  return cand.size === 0;
}

// ---- Generator (used by the script) -----------------------------------------

export function generate({ size = 9, blackRatio = 0.24, rand = Math.random } = {}) {
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  for (let attempt = 0; attempt < 2000; attempt++) {
    // 1. Black cells with 180° symmetry; every white cell must belong to a run of ≥ 2.
    const g = Array.from({ length: size }, () => Array(size).fill('.'));
    const target = Math.round(size * size * blackRatio);
    let blacks = 0;
    while (blacks < target) {
      const r = Math.floor(rand() * size), c = Math.floor(rand() * size);
      if (g[r][c] === '#') continue;
      g[r][c] = '#'; g[size - 1 - r][size - 1 - c] = '#';
      blacks = g.flat().filter((x) => x === '#').length;
    }
    const rows = g.map((row) => row.join(''));
    const { cellRuns } = runsOf(rows);
    if (rows.some((row, r) => [...row].some((ch, c) => ch !== '#' && cellRuns[r][c].length === 0))) continue;

    // 2. A random full solution.
    const full = randomFill(rows, rand);
    if (!full) continue;

    // 3. Remove givens while the solution stays unique and logic-solvable.
    let puzzle = full.map((row) => [...row]);
    const order = [];
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (rows[r][c] !== '#') order.push([r, c]);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (const [r, c] of order) {
      const keep = puzzle[r][c];
      puzzle[r][c] = '.';
      const test = puzzle.map((row) => row.join(''));
      if (countSolutions(test, 2).count !== 1 || !solvesByLogic(test)) puzzle[r][c] = keep;
    }
    const puzzleRows = puzzle.map((row) => row.join(''));
    const givens = puzzleRows.join('').replace(/[#.]/g, '').length;
    return { puzzle: puzzleRows, solution: full, givens, whites: order.length };
  }
  throw new Error('could not generate a grid');
}

function randomFill(rows, rand) {
  const { runs, cells } = setup(rows);
  const val = new Map();
  const used = runs.map(() => new Set());
  const order = [...cells].sort((a, b) => a.max - b.max);
  let steps = 0;
  const go = (i) => {
    if (++steps > 200000) return false;
    if (i === order.length) return true;
    const x = order[i];
    const opts = [];
    for (let v = 1; v <= x.max; v++) if (x.runs.every((k) => !used[k].has(v))) opts.push(v);
    for (let j = opts.length - 1; j > 0; j--) { const k = Math.floor(rand() * (j + 1)); [opts[j], opts[k]] = [opts[k], opts[j]]; }
    for (const v of opts) {
      val.set(`${x.r},${x.c}`, v); x.runs.forEach((k) => used[k].add(v));
      if (go(i + 1)) return true;
      x.runs.forEach((k) => used[k].delete(v));
    }
    val.delete(`${x.r},${x.c}`);
    return false;
  };
  if (!go(0)) return null;
  return rows.map((row, r) => [...row].map((ch, c) => (ch === '#' ? '#' : String(val.get(`${r},${c}`)))).join(''));
}

/**
 * Hint: a cell that can be worked out now from the known numbers (values: 2D array, 0 = unknown), and the
 * known cells that justify it. Uses the same two deductions as the logic solver:
 *  - "only one number fits here" (naked single), or
 *  - "this number fits only here in its run" (hidden single).
 * Returns { target: [r, c], support: [[r, c], …], run: [[r, c], …] | null } or null. Never reveals the value.
 */
export function nextLogicalCell(rows, values) {
  const { runs, cells } = setup(rows);
  const at = (r, c) => values[r][c] || 0;
  const cand = new Map();
  for (const x of cells) {
    if (at(x.r, x.c)) continue;
    const s = new Set();
    for (let v = 1; v <= x.max; v++) if (x.runs.every((i) => !runs[i].some(([r, c]) => at(r, c) === v))) s.add(v);
    cand.set(`${x.r},${x.c}`, { x, s });
  }
  const options = [];
  // Naked single: every other number is ruled out by a known cell in one of its runs (or is too big).
  for (const { x, s } of cand.values()) {
    if (s.size !== 1) continue;
    const support = new Map();
    for (let v = 1; v <= x.max; v++) {
      if (s.has(v)) continue;
      for (const i of x.runs) {
        const hit = runs[i].find(([r, c]) => at(r, c) === v);
        if (hit) { support.set(hit.join(','), hit); break; }
      }
    }
    options.push({ target: [x.r, x.c], support: [...support.values()], run: null });
  }
  // Hidden single: in a run, a missing number has only one possible cell.
  for (const run of runs) {
    for (let v = 1; v <= run.length; v++) {
      if (run.some(([r, c]) => at(r, c) === v)) continue;
      const where = run.filter(([r, c]) => cand.get(`${r},${c}`)?.s.has(v));
      if (where.length !== 1) continue;
      const support = new Map();
      for (const [r, c] of run) {                       // why v can't go in the other empty cells of the run
        if (at(r, c) || (r === where[0][0] && c === where[0][1])) continue;
        const y = cand.get(`${r},${c}`).x;
        for (const i of y.runs) {
          const hit = runs[i].find(([rr, cc]) => at(rr, cc) === v);
          if (hit) { support.set(hit.join(','), hit); break; }
        }
      }
      options.push({ target: where[0], support: [...support.values()], run });
    }
  }
  if (!options.length) return null;
  options.sort((a, b) => a.support.length - b.support.length);
  return options[0];
}
