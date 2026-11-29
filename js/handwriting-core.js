// Handwriting check: does a drawn character look like the target? Both are turned into small ink grids
// (cropped to their ink, scaled to fit, centred), then compared with distance maps in both directions:
//   precision: how far the drawn ink is from the target's ink (scribbles elsewhere cost),
//   recall:    how far the target's ink is from the drawn ink (missing strokes cost).
// Stroke order, speed and small wobbles don't matter.

export const GRID = 48;          // comparison grid size
const FIT = 40;                  // the ink's longer side is scaled to this many cells
const STRETCH = 1.8;             // max extra stretch of the shorter side

/** Crop an alpha/ink bitmap (Uint8 0/1, w×h) to its ink and fit it into the comparison grid. */
export function normalize(ink, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const out = new Uint8Array(GRID * GRID);
  if (x1 < 0) return { grid: out, empty: true, aspect: 1 };
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  // Stretch each direction to fit (handwriting is often narrower or wider than print), but by at most
  // STRETCH times the other one, so a thin stroke (like "l" or "一") stays thin.
  let sx = FIT / bw, sy = FIT / bh;
  const base = Math.min(sx, sy);
  sx = Math.min(sx, base * STRETCH); sy = Math.min(sy, base * STRETCH);
  const ox = (GRID - bw * sx) / 2, oy = (GRID - bh * sy) / 2;
  // Each grid cell is inked if any source pixel mapping into it is inked (keeps thin lines).
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (ink[y * w + x]) {
    const gx = Math.min(GRID - 1, Math.floor(ox + (x - x0) * sx)), gy = Math.min(GRID - 1, Math.floor(oy + (y - y0) * sy));
    out[gy * GRID + gx] = 1;
    if (sx > 1 || sy > 1) {                    // upscaling: fill the block so lines stay unbroken
      const gx2 = Math.min(GRID - 1, Math.floor(ox + (x - x0 + 1) * sx)), gy2 = Math.min(GRID - 1, Math.floor(oy + (y - y0 + 1) * sy));
      for (let yy = gy; yy <= gy2; yy++) for (let xx = gx; xx <= gx2; xx++) out[yy * GRID + xx] = 1;
    }
  }
  return { grid: out, empty: false, aspect: bw / bh };
}

/** Euclidean-ish distance map (two-pass chamfer 3-4) to the nearest inked cell. */
export function distanceMap(grid) {
  const n = GRID, INF = 1e9, d = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) d[i] = grid[i] ? 0 : INF;
  const at = (x, y) => (x < 0 || y < 0 || x >= n || y >= n ? INF : d[y * n + x]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
  }
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) {
    const i = y * n + x;
    d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
  }
  for (let i = 0; i < n * n; i++) d[i] /= 3;
  return d;
}

/** Mean distance (in grid cells) from the ink of `a` to the ink of `b`, using b's distance map. */
function meanDistance(a, mapB) {
  let sum = 0, count = 0;
  for (let i = 0; i < a.length; i++) if (a[i]) { sum += mapB[i]; count++; }
  return count ? sum / count : Infinity;
}

/**
 * Compare a drawing with a target (both normalized). Lower is better: the larger of the two mean distances,
 * plus a small penalty when the shapes' proportions differ a lot.
 */
export function compare(drawn, target) {
  if (drawn.empty || target.empty) return Infinity;
  const precision = meanDistance(drawn.grid, distanceMap(target.grid));
  const recall = meanDistance(target.grid, distanceMap(drawn.grid));
  const ratio = Math.max(drawn.aspect, target.aspect) / Math.min(drawn.aspect, target.aspect);
  return Math.max(precision, recall) + Math.max(0, Math.log2(ratio) - 0.6) * 2;
}
