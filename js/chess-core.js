// Chess puzzle logic on top of chess.js (vendored, BSD licence): mates in N, keys and defences.
// Shared by the puzzle type, scripts/validate.js and the self-check.

import { Chess } from '../vendor/chess.js/chess.js';

export { Chess };

/** White moves (SAN) that mate at once. */
export function matesInOne(fen) {
  const g = new Chess(fen);
  return g.moves({ verbose: true }).filter((m) => { g.move(m); const ok = g.isCheckmate(); g.undo(); return ok; }).map((m) => m.san);
}

/**
 * Mate in n for the side to move: returns the first moves (SAN) that force mate in at most n moves.
 * n = 1 or 2 is instant; 3 is fine for sparse positions.
 */
export function keys(fen, n) {
  const g = new Chess(fen);
  return g.moves({ verbose: true }).filter((m) => { g.move(m); const ok = forced(g, n - 1); g.undo(); return ok; }).map((m) => m.san);
}

// After the attacker's move: mated now, or every defence allows mate within `left` more moves.
function forced(g, left) {
  if (g.isCheckmate()) return true;
  if (left <= 0 || g.isGameOver()) return false;
  const defences = g.moves({ verbose: true });
  for (const d of defences) {
    g.move(d);
    const ok = g.moves({ verbose: true }).some((m) => { g.move(m); const r = forced(g, left - 1); g.undo(); return r; });
    g.undo();
    if (!ok) return false;
  }
  return true;
}

/** After a key move: each defence (SAN) with the attacker's mating replies (SAN). */
export function defences(fen) {
  const g = new Chess(fen);
  return g.moves({ verbose: true }).map((d) => {
    g.move(d);
    const mates = matesInOne(g.fen());
    g.undo();
    return { defence: d.san, mates };
  });
}

/** The defence the board plays: the one that leaves the fewest mates (the stubbornest), then the first. */
export function bestDefence(fen) {
  const list = defences(fen);
  list.sort((a, b) => a.mates.length - b.mates.length);
  return list[0] ?? null;
}
