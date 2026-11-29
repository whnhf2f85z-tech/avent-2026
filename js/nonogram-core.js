// Nonogram logic: clues from a picture, a line-by-line solver (the way a person solves), and a solution counter.
// A grid is an array of rows; a cell is 1 (filled), 0 (empty) or −1 (unknown, solver only).

/** Runs of filled cells in a line: [1,1,0,1] → [2, 1]; an empty line → []. */
export function runs(line) {
  const out = [];
  let n = 0;
  for (const v of line) { if (v === 1) n++; else if (n) { out.push(n); n = 0; } }
  if (n) out.push(n);
  return out;
}

/** Picture rows ('.' = empty, any other character = filled) → { rows: [[…]], cols: [[…]] } clues. */
export function cluesOf(picture) {
  const g = picture.map((r) => [...r].map((ch) => (ch === '.' ? 0 : 1)));
  return {
    rows: g.map((r) => runs(r)),
    cols: g[0].map((_, c) => runs(g.map((r) => r[c]))),
  };
}

export const sameRuns = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// Every way to place `clue` in a line of length n that agrees with the known cells; returns per-cell
// [canBeEmpty, canBeFilled], or null if there's no way.
function lineOptions(clue, known) {
  const n = known.length;
  const canE = new Array(n).fill(false), canF = new Array(n).fill(false);
  const cur = new Array(n).fill(0);
  let any = false;
  const memo = new Set();
  const place = (k, start) => {
    const key = `${k},${start}`;
    if (k === clue.length) {
      for (let i = start; i < n; i++) if (known[i] === 1) return false;
      for (let i = start; i < n; i++) cur[i] = 0;
      cur.forEach((v, i) => { if (v) canF[i] = true; else canE[i] = true; });
      any = true;
      return true;
    }
    if (memo.has(key)) return false;
    let ok = false;
    const len = clue[k];
    for (let s = start; s + len <= n; s++) {
      // cells start…s−1 empty
      if (s > start && known[s - 1] === 1) break;
      let fits = true;
      for (let i = s; i < s + len; i++) if (known[i] === 0) { fits = false; break; }
      if (!fits) continue;
      if (s + len < n && known[s + len] === 1) continue;
      for (let i = start; i < s; i++) cur[i] = 0;
      for (let i = s; i < s + len; i++) cur[i] = 1;
      if (s + len < n) cur[s + len] = 0;
      if (place(k + 1, Math.min(n, s + len + 1))) ok = true;
    }
    if (!ok) memo.add(key);
    return ok;
  };
  place(0, 0);
  return any ? { canE, canF } : null;
}

/** Line-by-line logic. Returns the grid (with −1 where logic gets stuck), or null on a contradiction. */
export function solveByLines(rowClues, colClues, start) {
  const R = rowClues.length, C = colClues.length;
  const g = start ? start.map((r) => [...r]) : Array.from({ length: R }, () => new Array(C).fill(-1));
  let changed = true;
  while (changed) {
    changed = false;
    for (let r = 0; r < R; r++) {
      const o = lineOptions(rowClues[r], g[r]);
      if (!o) return null;
      for (let c = 0; c < C; c++) if (g[r][c] === -1 && o.canE[c] !== o.canF[c]) { g[r][c] = o.canF[c] ? 1 : 0; changed = true; }
    }
    for (let c = 0; c < C; c++) {
      const col = g.map((row) => row[c]);
      const o = lineOptions(colClues[c], col);
      if (!o) return null;
      for (let r = 0; r < R; r++) if (g[r][c] === -1 && o.canE[r] !== o.canF[r]) { g[r][c] = o.canF[r] ? 1 : 0; changed = true; }
    }
  }
  return g;
}

export const isComplete = (g) => g.every((r) => r.every((v) => v !== -1));

/** Counts solutions up to `limit` (line logic plus guessing). */
export function countSolutions(rowClues, colClues, limit = 2) {
  let count = 0;
  const rec = (start) => {
    if (count >= limit) return;
    const g = solveByLines(rowClues, colClues, start);
    if (!g) return;
    if (isComplete(g)) { count++; return; }
    const r = g.findIndex((row) => row.includes(-1));
    const c = g[r].indexOf(-1);
    for (const v of [1, 0]) { const t = g.map((row) => [...row]); t[r][c] = v; rec(t); }
  };
  rec(null);
  return count;
}

/** True when the player's grid (1 = filled, anything else = not) matches every clue. */
export function matchesClues(rowClues, colClues, grid) {
  const g = grid.map((r) => r.map((v) => (v === 1 ? 1 : 0)));
  return g.every((r, i) => sameRuns(runs(r), rowClues[i])) && colClues.every((cl, c) => sameRuns(runs(g.map((r) => r[c])), cl));
}
