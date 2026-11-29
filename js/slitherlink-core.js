// Slitherlink: draw one closed loop along the grid lines. A number says how many of that cell's four sides
// the loop uses. Pure logic, shared by the puzzle type, the generator and the self-check.
//
// clues: ["3.2.", "..1.", …]  ('.' = no number, 0–3 = clue)
// Edges are numbered: first the horizontal ones (row by row, (R+1)·C of them), then the vertical ones
// (R·(C+1)). An edge state is 0 = unknown/empty, 1 = line, 2 = cross (sure it's not on the loop).

const geoCache = new Map();

export function geometry(R, C) {
  const key = `${R}x${C}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const H = (R + 1) * C;
  const h = (r, c) => r * C + c;
  const v = (r, c) => H + r * (C + 1) + c;
  const nE = H + R * (C + 1);
  const vid = (r, c) => r * (C + 1) + c;
  const nV = (R + 1) * (C + 1);
  const cellEdges = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) cellEdges.push([h(r, c), h(r + 1, c), v(r, c), v(r, c + 1)]);
  const vertEdges = Array.from({ length: nV }, () => []);
  const edgeVerts = [];
  const edgeCells = [];
  for (let r = 0; r <= R; r++) for (let c = 0; c < C; c++) {
    const e = h(r, c);
    edgeVerts[e] = [vid(r, c), vid(r, c + 1)];
    edgeCells[e] = [r > 0 ? (r - 1) * C + c : -1, r < R ? r * C + c : -1].filter((x) => x >= 0);
  }
  for (let r = 0; r < R; r++) for (let c = 0; c <= C; c++) {
    const e = v(r, c);
    edgeVerts[e] = [vid(r, c), vid(r + 1, c)];
    edgeCells[e] = [c > 0 ? r * C + c - 1 : -1, c < C ? r * C + c : -1].filter((x) => x >= 0);
  }
  edgeVerts.forEach(([a, b], e) => { vertEdges[a].push(e); vertEdges[b].push(e); });
  const g = { R, C, H, nE, nV, h, v, vid, cellEdges, vertEdges, edgeVerts, edgeCells };
  geoCache.set(key, g);
  return g;
}

/** clue rows → { R, C, clue: number[] (−1 = none) } */
export function parse(rows) {
  const R = rows.length, C = rows[0].length;
  const clue = rows.join('').split('').map((ch) => (/[0-3]/.test(ch) ? Number(ch) : -1));
  return { R, C, clue };
}

/** Lines (edge state 1) around each cell, and the vertices where 3+ lines meet. For live feedback. */
export function status(rows, edges) {
  const { R, C, clue } = parse(rows);
  const g = geometry(R, C);
  const on = (e) => edges[e] === 1;
  const cells = g.cellEdges.map((es, i) => {
    const n = es.filter(on).length;
    const x = es.filter((e) => edges[e] === 2).length;
    if (clue[i] < 0) return '';
    if (n > clue[i] || 4 - x < clue[i]) return 'over';
    // A 0 only turns gold once all four sides are crossed out, otherwise it would start gold.
    return n === clue[i] && (clue[i] > 0 || x === 4) ? 'met' : '';
  });
  const badVerts = [];
  g.vertEdges.forEach((es, vtx) => { if (es.filter(on).length > 2) badVerts.push(vtx); });
  return { cells, badVerts };
}

/** True when the lines form one single closed loop and every number is satisfied. Crosses are ignored. */
export function isSolved(rows, edges) {
  const { R, C, clue } = parse(rows);
  const g = geometry(R, C);
  const on = (e) => edges[e] === 1;
  if (g.cellEdges.some((es, i) => clue[i] >= 0 && es.filter(on).length !== clue[i])) return false;
  const lit = [];
  for (let e = 0; e < g.nE; e++) if (on(e)) lit.push(e);
  if (!lit.length) return false;
  for (const es of g.vertEdges) { const n = es.filter(on).length; if (n !== 0 && n !== 2) return false; }
  // Walk the loop from the first line: it must visit every line.
  let count = 0, prev = -1, cur = lit[0], at = g.edgeVerts[cur][0];
  do {
    count++;
    const next = g.edgeVerts[cur][0] === at ? g.edgeVerts[cur][1] : g.edgeVerts[cur][0];
    const out = g.vertEdges[next].find((e) => e !== cur && on(e));
    prev = cur; cur = out; at = next;
  } while (cur !== lit[0] && count <= lit.length);
  return count === lit.length && prev !== -1;
}

// ───────── Solver ─────────
// State: Int8Array, −1 unknown, 0 off, 1 on.

function propagate(g, clue, s) {
  let changed = true;
  const set = (e, val) => { if (s[e] === -1) { s[e] = val; changed = true; return true; } return s[e] === val; };
  while (changed) {
    changed = false;
    // Every dot: 0 or 2 lines.
    for (const es of g.vertEdges) {
      let on = 0, unk = 0;
      for (const e of es) { if (s[e] === 1) on++; else if (s[e] === -1) unk++; }
      if (on > 2 || (on === 1 && unk === 0)) return false;
      if (on === 2 && unk) { for (const e of es) if (s[e] === -1) set(e, 0); }
      else if (on === 1 && unk === 1) { for (const e of es) if (s[e] === -1) set(e, 1); }
      else if (on === 0 && unk === 1) { for (const e of es) if (s[e] === -1) set(e, 0); }
    }
    // Every number.
    for (let i = 0; i < clue.length; i++) {
      if (clue[i] < 0) continue;
      const es = g.cellEdges[i];
      let on = 0, unk = 0;
      for (const e of es) { if (s[e] === 1) on++; else if (s[e] === -1) unk++; }
      if (on > clue[i] || on + unk < clue[i]) return false;
      if (unk && on === clue[i]) { for (const e of es) if (s[e] === -1) set(e, 0); }
      else if (unk && on + unk === clue[i]) { for (const e of es) if (s[e] === -1) set(e, 1); }
    }
    if (changed) continue;
    // One loop only: a line that would close a smaller loop is off.
    const loop = loopCheck(g, clue, s);
    if (loop === false) return false;
    if (loop === 'closed') { for (let e = 0; e < g.nE; e++) if (s[e] === -1) set(e, 0); }
    else for (const e of loop) set(e, 0);
  }
  return true;
}

// Returns false (contradiction), 'closed' (one finished loop: everything else is off) or the edges that
// would close a loop too early.
function loopCheck(g, clue, s) {
  const parent = Array.from({ length: g.nV }, (_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const deg = new Int8Array(g.nV);
  let onCount = 0;
  for (let e = 0; e < g.nE; e++) if (s[e] === 1) {
    onCount++;
    const [a, b] = g.edgeVerts[e];
    deg[a]++; deg[b]++;
    parent[find(a)] = find(b);
  }
  if (!onCount) return [];
  // Is there a closed component (every dot in it has 2 lines)?
  const compEdges = new Map(), open = new Set();
  for (let e = 0; e < g.nE; e++) if (s[e] === 1) { const r = find(g.edgeVerts[e][0]); compEdges.set(r, (compEdges.get(r) ?? 0) + 1); }
  for (let vtx = 0; vtx < g.nV; vtx++) if (deg[vtx] === 1) open.add(find(vtx));
  for (const [root, n] of compEdges) {
    if (open.has(root)) continue;
    if (n !== onCount) return false;               // a finished loop plus other lines elsewhere
    return 'closed';
  }
  const bad = [];
  for (let e = 0; e < g.nE; e++) {
    if (s[e] !== -1) continue;
    const [a, b] = g.edgeVerts[e];
    if (deg[a] !== 1 || deg[b] !== 1 || find(a) !== find(b)) continue;
    // Closing here is fine only if it finishes the whole puzzle.
    if (compEdges.get(find(a)) !== onCount) { bad.push(e); continue; }
    s[e] = 1;
    const ok = clue.every((k, i) => k < 0 || g.cellEdges[i].filter((x) => s[x] === 1).length === k);
    s[e] = -1;
    if (!ok) bad.push(e);
  }
  return bad;
}

function pickEdge(g, s) {
  // Prefer extending an open path end.
  for (const es of g.vertEdges) {
    let on = 0;
    for (const e of es) if (s[e] === 1) on++;
    if (on === 1) for (const e of es) if (s[e] === -1) return e;
  }
  for (let e = 0; e < g.nE; e++) if (s[e] === -1) return e;
  return -1;
}

function finished(g, clue, s) {
  const edges = Array.from(s, (x) => (x === 1 ? 1 : 0));
  return isSolvedParsed(g, clue, edges);
}

function isSolvedParsed(g, clue, edges) {
  const rows = [];
  for (let r = 0; r < g.R; r++) rows.push(clue.slice(r * g.C, (r + 1) * g.C).map((k) => (k < 0 ? '.' : String(k))).join(''));
  return isSolved(rows, edges);
}

/** Counts solutions up to `limit`. Returns { count, solution: '0101…' | null }. */
export function countSolutions(rows, limit = 2) {
  const { R, C, clue } = parse(rows);
  const g = geometry(R, C);
  let count = 0, solution = null;
  const rec = (s) => {
    if (count >= limit) return;
    if (!propagate(g, clue, s)) return;
    const e = pickEdge(g, s);
    if (e < 0) {
      if (finished(g, clue, s)) { count++; solution ??= Array.from(s, (x) => (x === 1 ? '1' : '0')).join(''); }
      return;
    }
    for (const val of [1, 0]) { const t = Int8Array.from(s); t[e] = val; rec(t); }
  };
  rec(new Int8Array(g.nE).fill(-1));
  return { count, solution };
}

/**
 * Solves the way a person would, without guessing deep: level 1 = only the basic rules (dots, numbers, one loop);
 * level 2 = also "if this side were a line, something breaks at once". Returns the level needed (1 or 2), or 0 if
 * neither is enough.
 */
export function logicLevel(rows) {
  const { R, C, clue } = parse(rows);
  const g = geometry(R, C);
  const s = new Int8Array(g.nE).fill(-1);
  if (!propagate(g, clue, s)) return 0;
  if (!s.includes(-1)) return finished(g, clue, s) ? 1 : 0;
  let progress = true;
  while (progress && s.includes(-1)) {
    progress = false;
    for (let e = 0; e < g.nE; e++) {
      if (s[e] !== -1) continue;
      for (const val of [1, 0]) {
        const t = Int8Array.from(s); t[e] = val;
        if (!propagate(g, clue, t)) { s[e] = 1 - val; if (!propagate(g, clue, s)) return 0; progress = true; break; }
      }
    }
  }
  return !s.includes(-1) && finished(g, clue, s) ? 2 : 0;
}

// ───────── Generator ─────────

/** Small seeded random generator (mulberry32), so a seed always gives the same grid. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A set of cells whose outline is one single loop: connected, no holes, never touching itself at a corner.
function validRegion(R, C, inside) {
  const at = (r, c) => r >= 0 && r < R && c >= 0 && c < C && inside[r * C + c];
  // No dot where the region touches itself diagonally.
  for (let r = 0; r <= R; r++) for (let c = 0; c <= C; c++) {
    const a = at(r - 1, c - 1), b = at(r - 1, c), d = at(r, c - 1), e = at(r, c);
    if ((a && e && !b && !d) || (b && d && !a && !e)) return false;
  }
  const flood = (want, seeds) => {
    const seen = new Uint8Array(R * C);
    const stack = [...seeds];
    seeds.forEach((i) => { seen[i] = 1; });
    while (stack.length) {
      const i = stack.pop(), r = Math.floor(i / C), c = i % C;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
        const j = rr * C + cc;
        if (!seen[j] && !!inside[j] === want) { seen[j] = 1; stack.push(j); }
      }
    }
    return seen;
  };
  const ins = [], outs = [], border = [];
  for (let i = 0; i < R * C; i++) {
    if (inside[i]) ins.push(i); else {
      outs.push(i);
      const r = Math.floor(i / C), c = i % C;
      if (r === 0 || c === 0 || r === R - 1 || c === C - 1) border.push(i);
    }
  }
  if (!ins.length) return false;
  const a = flood(true, [ins[0]]);
  if (ins.some((i) => !a[i])) return false;
  // Every outside cell must reach the grid's border (no holes).
  const b = flood(false, border);
  return outs.every((i) => b[i]);
}

/** Random loop: grows a region cell by cell. Returns the edge string ('0'/'1'). */
export function randomLoop(R, C, rand, fill = 0.55) {
  const inside = new Uint8Array(R * C);
  inside[Math.floor(rand() * R * C)] = 1;
  const target = Math.round(R * C * fill);
  let size = 1, stuck = 0;
  while (size < target && stuck < 400) {
    const i = Math.floor(rand() * R * C);
    if (inside[i]) continue;
    const r = Math.floor(i / C), c = i % C;
    const touches = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dr, dc]) => {
      const rr = r + dr, cc = c + dc;
      return rr >= 0 && rr < R && cc >= 0 && cc < C && inside[rr * C + cc];
    });
    if (!touches) continue;
    inside[i] = 1;
    if (validRegion(R, C, inside)) { size++; stuck = 0; } else { inside[i] = 0; stuck++; }
  }
  const g = geometry(R, C);
  const edges = new Array(g.nE).fill('0');
  for (let e = 0; e < g.nE; e++) {
    const cells = g.edgeCells[e].map((i) => inside[i]);
    const a = cells[0] ?? 0, b = cells.length > 1 ? cells[1] : 0;
    if (a !== b) edges[e] = '1';
  }
  return edges.join('');
}

export function cluesFor(R, C, solution) {
  const g = geometry(R, C);
  const rows = [];
  for (let r = 0; r < R; r++) {
    let row = '';
    for (let c = 0; c < C; c++) row += String(g.cellEdges[r * C + c].filter((e) => solution[e] === '1').length);
    rows.push(row);
  }
  return rows;
}

/**
 * One puzzle. level: 1 = basic rules only, 2 = needs a one-step "what if". keep: share of numbers to keep at
 * least (more numbers = easier). Returns { grid, solution, clues, level } or null.
 */
export function generate({ R, C, seed, level = 1, keep = 0, fill = 0.55 }) {
  const rand = rng(seed);
  const solution = randomLoop(R, C, rand, fill);
  const full = cluesFor(R, C, solution);
  const cells = full.join('').split('');
  const order = cells.map((_, i) => i).sort(() => rand() - 0.5);
  const minKeep = Math.ceil(cells.length * keep);
  let kept = cells.length;
  const rowsOf = () => Array.from({ length: R }, (_, r) => cells.slice(r * C, (r + 1) * C).join(''));
  for (const i of order) {
    if (kept <= minKeep) break;
    const was = cells[i];
    cells[i] = '.';
    const rows = rowsOf();
    const lvl = logicLevel(rows);
    if (lvl && lvl <= level && countSolutions(rows, 2).count === 1) kept--;
    else cells[i] = was;
  }
  const grid = rowsOf();
  return { grid, solution, clues: kept, level: logicLevel(grid) };
}
