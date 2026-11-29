// Burning-rope simulation. Each rope is a row of cells with uneven burn times that add up to `total` minutes.
// A flame eats the cell it's on, then moves to the next one; two flames on the same cell eat it twice as fast.
// A flame goes out when the next cell is already burnt (or it reaches the end of the rope).

/** Thickness at u ∈ [0, 1] from control points in [0.1, 1], cosine-interpolated (as in the door 18 spec). */
export function thick(ctrl, u) {
  const n = ctrl.length - 1, p = Math.min(1, Math.max(0, u)) * n, i = Math.min(n - 1, Math.floor(p)), f = p - i;
  const k = (1 - Math.cos(f * Math.PI)) / 2;
  return ctrl[i] * (1 - k) + ctrl[i + 1] * k;
}

/** A random thickness profile: 13 control points in [0.1, 1]. */
export function makeControls(rand = Math.random, points = 13) {
  return Array.from({ length: points }, () => 0.1 + rand() * 0.9);
}

/** Burn time of each cell: proportional to thickness, adding up to `total` minutes. */
export function makeProfile(rand = Math.random, cells = 400, total = 60, ctrl = makeControls(rand)) {
  const raw = Array.from({ length: cells }, (_, i) => thick(ctrl, (i + 0.5) / cells));
  const sum = raw.reduce((a, b) => a + b, 0);
  const out = raw.map((v) => (v / sum) * total);
  out.ctrl = ctrl;
  return out;
}

export function makeRope(profile) {
  return { w: [...profile], r: [...profile], flames: [], ctrl: profile.ctrl };   // r = burn time left in each cell
}

export const burntOut = (rope) => rope.r.every((x) => x <= 0);

/**
 * Light a rope at a point (0 = left end, 1 = right end). Near an end it lights just that end (one flame);
 * elsewhere two flames burn outwards. Returns false if that spot has already burnt.
 */
export function light(rope, at, snap = 0.04) {
  const n = rope.r.length;
  const i = Math.min(n - 1, Math.max(0, Math.floor(at * n)));
  if (rope.r[i] <= 0) return false;
  const has = (cell, dir) => rope.flames.some((f) => f.i === cell && f.dir === dir);
  if (at <= snap) { if (has(0, 1)) return false; rope.flames.push({ i: firstUnburnt(rope, 0, 1), dir: 1 }); return true; }
  if (at >= 1 - snap) { if (has(n - 1, -1)) return false; rope.flames.push({ i: firstUnburnt(rope, n - 1, -1), dir: -1 }); return true; }
  rope.flames.push({ i, dir: -1, origin: true }, { i, dir: 1, origin: true });   // origin: lit here, burning outwards
  return true;
}
function firstUnburnt(rope, i, dir) {
  while (i >= 0 && i < rope.r.length && rope.r[i] <= 0) i += dir;
  return i;
}

/**
 * Advance all ropes by up to `dt` minutes. Stops early at the first moment a flame goes out, so the caller can
 * pause there. Returns { used, out: [{ rope, burntOut }] } (out is empty if no flame went out).
 */
export function advance(ropes, dt) {
  let used = 0;
  for (let guard = 0; guard < 100000; guard++) {
    // How many flames are eating each cell, and how soon the first cell finishes.
    let next = Infinity;
    const eaters = ropes.map((rope) => {
      const m = new Map();
      for (const f of rope.flames) m.set(f.i, (m.get(f.i) ?? 0) + 1);
      for (const [i, k] of m) next = Math.min(next, rope.r[i] / k);
      return m;
    });
    if (next === Infinity) return { used: dt, out: [] };          // nothing burning
    const step = Math.min(next, dt - used);
    ropes.forEach((rope, ri) => { for (const [i, k] of eaters[ri]) rope.r[i] = Math.max(0, rope.r[i] - step * k); });
    used += step;
    if (step < next) return { used, out: [] };                    // time's up before any cell finished
    // Cells that finished: their flames move on, or go out.
    const out = [];
    ropes.forEach((rope, ri) => {
      const before = rope.flames.length;
      rope.flames = rope.flames.flatMap((f) => {
        if (rope.r[f.i] > 1e-9) return [f];
        rope.r[f.i] = 0;
        const j = f.i + f.dir;
        return j >= 0 && j < rope.r.length && rope.r[j] > 0 ? [{ i: j, dir: f.dir }] : [];
      });
      // Two flames that ended up on the same cell from opposite sides keep burning it together (handled above).
      if (rope.flames.length < before) out.push({ rope: ri, burntOut: burntOut(rope) });
    });
    if (out.length) return { used, out };
    if (used >= dt) return { used, out: [] };
  }
  return { used, out: [] };
}

/** Where a flame is drawn, 0–1 along the rope. */
export function flamePos(rope, f) {
  const n = rope.r.length;
  const done = rope.w[f.i] ? 1 - rope.r[f.i] / rope.w[f.i] : 1;
  return (f.dir > 0 ? f.i + done : f.i + 1 - done) / n;
}

/**
 * What's left of a rope, for drawing: unburnt intervals and flame fronts, as positions u ∈ [0, 1].
 * Partly burnt cells are drawn proportionally (from the side(s) their flames come from).
 */
export function pieces(rope) {
  const n = rope.r.length;
  const parts = [];
  const flames = [];
  for (let i = 0; i < n; i++) {
    const r = rope.r[i];
    if (r <= 0) continue;
    const len = r / rope.w[i];
    const here = rope.flames.filter((f) => f.i === i);
    const right = here.find((f) => f.dir > 0), left = here.find((f) => f.dir < 0);
    if (right && left && (right.origin || left.origin)) {          // lit here: burning outwards from the middle
      const gap = (1 - len) / 2;
      parts.push([i, i + 0.5 - gap], [i + 0.5 + gap, i + 1]);
      flames.push({ u: (i + 0.5 - gap) / n, dir: -1 }, { u: (i + 0.5 + gap) / n, dir: 1 });
    } else if (right && left) {                                    // two flames closing in on the last bit
      parts.push([i + 0.5 - len / 2, i + 0.5 + len / 2]);
      flames.push({ u: (i + 0.5 - len / 2) / n, dir: 1 }, { u: (i + 0.5 + len / 2) / n, dir: -1 });
    } else if (right) { parts.push([i + 1 - len, i + 1]); flames.push({ u: (i + 1 - len) / n, dir: 1 }); }
    else if (left) { parts.push([i, i + len]); flames.push({ u: (i + len) / n, dir: -1 }); }
    else parts.push([i, i + 1]);
  }
  const unburnt = [];
  for (const [a, b] of parts) {
    const prev = unburnt[unburnt.length - 1];
    if (prev && Math.abs(prev[1] - a) < 1e-6) prev[1] = b; else unburnt.push([a, b]);
  }
  const u = unburnt.map(([a, b]) => [a / n, b / n]);
  const burnt = [];
  let at = 0;
  for (const [a, b] of u) { if (a - at > 1e-6) burnt.push([at, a]); at = b; }
  if (1 - at > 1e-6) burnt.push([at, 1]);
  return { unburnt: u, burnt, flames };
}
