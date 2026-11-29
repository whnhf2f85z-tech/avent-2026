// Astrogrid: an n×n×n asteroid unfolded into 6 faces. Every face cell looks straight in along one line of n
// blocks; its clue is the depth of the first ore block on that line: 'S' = at the surface, '1'…'n-1' = that
// many rock blocks first, '-' = no ore on the whole line. Opposite faces look along the same line from both ends.
//
// Net (as on astrogrid.fr):      Top
//                         Left  Front  Right  Back
//                                Bottom
// Coordinates: x left→right, y top→bottom, z front→back.

export const FACES = ['top', 'left', 'front', 'right', 'back', 'bottom'];

/** Voxel coordinates along the line seen from face cell (row i, col j), from the surface inward. */
export function lineOf(face, i, j, n) {
  const out = [];
  for (let d = 0; d < n; d++) {
    switch (face) {
      case 'front': out.push([j, i, d]); break;
      case 'back': out.push([n - 1 - j, i, n - 1 - d]); break;
      case 'left': out.push([d, i, n - 1 - j]); break;
      case 'right': out.push([n - 1 - d, i, j]); break;
      case 'top': out.push([j, d, n - 1 - i]); break;
      case 'bottom': out.push([j, n - 1 - d, i]); break;
    }
  }
  return out;
}

const idx = ([x, y, z], n) => (z * n + y) * n + x;

/** Clue for one face cell, given the ore voxels (Uint8Array, 1 = ore). */
export function clueAt(ore, face, i, j, n) {
  const line = lineOf(face, i, j, n);
  for (let d = 0; d < n; d++) if (ore[idx(line[d], n)]) return d === 0 ? 'S' : String(d);
  return '-';
}

/** All clues: { face: string of n*n chars } */
export function cluesOf(ore, n) {
  const out = {};
  for (const f of FACES) {
    let s = '';
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) s += clueAt(ore, f, i, j, n);
    out[f] = s;
  }
  return out;
}

/**
 * Deduction from the given clues ('.' = unknown). Every given clue fixes its line up to the first ore:
 * the blocks before it are rock, the block at its depth is ore ('-' = the whole line is rock). A missing
 * clue is then known if, scanning in from its face, we meet known ore (or only rock) before any unknown
 * block. Returns { clues, complete, contradiction }.
 */
export function deduce(puzzle, n) {
  const state = new Int8Array(n * n * n);   // 0 unknown, 1 rock, 2 ore
  let contradiction = false;
  const set = (v, s) => {
    const k = idx(v, n);
    if (state[k] && state[k] !== s) contradiction = true;
    state[k] = s;
  };
  for (const f of FACES) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const ch = puzzle[f][i * n + j];
    if (ch === '.') continue;
    const line = lineOf(f, i, j, n);
    const depth = ch === '-' ? n : ch === 'S' ? 0 : Number(ch);
    for (let d = 0; d < Math.min(depth, n); d++) set(line[d], 1);
    if (depth < n) set(line[depth], 2);
  }
  const clues = {};
  let complete = true;
  for (const f of FACES) {
    let s = '';
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const ch = puzzle[f][i * n + j];
      if (ch !== '.') { s += ch; continue; }
      const line = lineOf(f, i, j, n);
      let found = '-';
      for (let d = 0; d < n; d++) {
        const st = state[idx(line[d], n)];
        if (st === 2) { found = d === 0 ? 'S' : String(d); break; }
        if (st === 0) { found = '.'; break; }
      }
      if (found === '.') complete = false;
      s += found;
    }
    clues[f] = s;
  }
  return { clues, complete, contradiction };
}

/** A random asteroid and a puzzle with as few clues as possible that still deduces every other clue. */
export function generate({ n = 7, density = 0.1, rand = Math.random } = {}) {
  const ore = new Uint8Array(n * n * n);
  for (let k = 0; k < ore.length; k++) ore[k] = rand() < density ? 1 : 0;
  const solution = cluesOf(ore, n);
  const puzzle = Object.fromEntries(FACES.map((f) => [f, [...solution[f]]]));
  const cells = [];
  for (const f of FACES) for (let k = 0; k < n * n; k++) cells.push([f, k]);
  for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
  for (const [f, k] of cells) {
    const keep = puzzle[f][k];
    puzzle[f][k] = '.';
    const test = Object.fromEntries(FACES.map((g) => [g, puzzle[g].join('')]));
    if (!deduce(test, n).complete) puzzle[f][k] = keep;
  }
  const out = Object.fromEntries(FACES.map((f) => [f, puzzle[f].join('')]));
  const givens = FACES.reduce((s, f) => s + out[f].replace(/\./g, '').length, 0);
  return { puzzle: out, solution, givens, total: FACES.length * n * n };
}

/**
 * Arrow-key move from a face cell. Inside a face it's a normal move; past an edge it continues onto the
 * face that shares that edge on the real cube (e.g. up from Front's top row → Top's bottom row).
 */
export function step(face, i, j, dir, n) {
  const [di, dj] = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }[dir];
  const ni = i + di, nj = j + dj;
  if (ni >= 0 && ni < n && nj >= 0 && nj < n) return [face, ni, nj];
  const surface = (f, a, b) => lineOf(f, a, b, n)[0];
  const sub = (a, b) => a.map((x, k) => x - b[k]);
  const same = (a, b) => a.every((x, k) => x === b[k]);
  // The 3D direction this arrow points to on this face, and the block we're standing on.
  const along = di ? sub(surface(face, 1, 0), surface(face, 0, 0)).map((x) => x * di)
    : sub(surface(face, 0, 1), surface(face, 0, 0)).map((x) => x * dj);
  const here = surface(face, i, j);
  for (const g of FACES) {
    const outward = sub(lineOf(g, 0, 0, n)[0], lineOf(g, 0, 0, n)[1]);
    if (!same(outward, along)) continue;            // the face that "looks" in the direction we're going
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (same(surface(g, a, b), here)) return [g, a, b];
  }
  return [face, i, j];
}

/**
 * Hint: the easiest empty cell to work out from what's known, and the known cells that are enough to do it.
 * `known` = { face: string } with '.' for unknown (givens plus correctly filled cells). Returns
 * { target: [face, k], support: [[face, k], …] } or null. Never reveals the value itself.
 */
export function easiestCell(known, n, rand = Math.random) {
  const key = (v) => v.join(',');
  const reasons = new Map();                 // block → { state, cells: [[face, k], …] }
  for (const f of FACES) for (let k = 0; k < n * n; k++) {
    const ch = known[f][k];
    if (ch === '.') continue;
    const line = lineOf(f, Math.floor(k / n), k % n, n);
    const depth = ch === '-' ? n : ch === 'S' ? 0 : Number(ch);
    line.forEach((v, d) => {
      if (d > depth) return;
      const state = d < depth ? 1 : 2;       // rock before the first ore, ore at its depth
      const r = reasons.get(key(v)) ?? { state, cells: [] };
      r.cells.push([f, k]);
      reasons.set(key(v), r);
    });
  }
  const options = [];
  for (const f of FACES) for (let k = 0; k < n * n; k++) {
    if (known[f][k] !== '.') continue;
    const needed = [];
    let ok = false;
    for (const v of lineOf(f, Math.floor(k / n), k % n, n)) {
      const r = reasons.get(key(v));
      if (!r) break;                         // an unknown block: not deducible yet
      needed.push(r);
      if (r.state === 2) { ok = true; break; }
    }
    if (!ok && needed.length === n) ok = true;   // only rock all the way through
    if (!ok) continue;
    // Few clue cells that together explain every block needed (greedy cover).
    const left = new Set(needed.map((_, i) => i));
    const support = [];
    while (left.size) {
      const counts = new Map();
      for (const i of left) for (const [g, kk] of needed[i].cells) counts.set(`${g}:${kk}`, (counts.get(`${g}:${kk}`) ?? 0) + 1);
      const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      const [g, kk] = best.split(':');
      support.push([g, Number(kk)]);
      for (const i of [...left]) if (needed[i].cells.some(([g2, k2]) => g2 === g && k2 === Number(kk))) left.delete(i);
    }
    options.push({ target: [f, k], support });
  }
  if (!options.length) return null;
  const fewest = Math.min(...options.map((o) => o.support.length));
  const easiest = options.filter((o) => o.support.length === fewest);
  return easiest[Math.floor(rand() * easiest.length)];
}
