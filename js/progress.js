// Pure progress rules: door states, hints, solving, credit, streak. No DOM, no storage.
// `today` is the Zurich calendar day: 0 before Dec 1, 1..25, 26 after Dec 25.

import { CONFIG } from '../config.js';

export const emptyDay = () => ({
  opened: false,
  openedAt: null,
  solved: false,
  solvedAt: null,
  counted: false,        // solved on its own day, so it earned credit
  hintsRevealed: 0,      // all hints shown, paid or free
  hintsPaid: 0,          // hints revealed on the puzzle's own day, before solving
  creditEarned: 0,       // rappen
});

/** 'locked' | 'today' | 'missed' | 'solved-credit' | 'solved-fun' */
export function dayStatus(day, today, rec) {
  if (rec?.solved) return rec.counted ? 'solved-credit' : 'solved-fun';
  if (day > today) return 'locked';
  if (day === today) return 'today';
  return 'missed';
}

/** Hints cost credit only on the puzzle's own day and only while it is unsolved. */
export const hintIsPaid = (day, today, rec) => !rec.solved && day === today;

/** What paid hints have cost so far (rappen). Older records only counted hints at the standard price. */
export const hintSpend = (rec) => rec.hintRappen ?? rec.hintsPaid * CONFIG.hintCostRappen;

/** `cost` lets a cheaper hint exist (e.g. 5 rappen); the default is the house hint price. */
// `reveal` false: a repeatable hint offered alongside the written ones ("anytime"); it doesn't move the written
// hints on, and is counted apart (hintsExtra).
export function applyHint(rec, day, today, cost = CONFIG.hintCostRappen, reveal = true) {
  const paid = hintIsPaid(day, today, rec);
  return {
    ...rec,
    hintsRevealed: rec.hintsRevealed + (reveal ? 1 : 0),
    hintsExtra: (rec.hintsExtra ?? 0) + (reveal ? 0 : 1),
    hintsPaid: rec.hintsPaid + (paid ? 1 : 0),
    hintRappen: hintSpend(rec) + (paid ? cost : 0),
  };
}

export const potentialCredit = (tierRappen, rec) => Math.max(0, tierRappen - hintSpend(rec));

/** First solve only; replays never change the record. */
export function applySolve(rec, day, today, tierRappen, nowMs) {
  if (rec.solved) return rec;
  const counted = day === today;
  return {
    ...rec,
    solved: true,
    solvedAt: nowMs,
    counted,
    creditEarned: counted ? potentialCredit(tierRappen, rec) : 0,
  };
}

export function totalCredit(days) {
  let total = 0;
  for (const rec of Object.values(days)) if (rec?.solved && rec.counted) total += rec.creditEarned;
  return total;
}

/** Consecutive days solved with credit, ending today (or yesterday while today is still open). */
export function streak(days, today) {
  const solvedOnDay = (d) => days[d]?.solved && days[d].counted;
  let d = Math.min(today, CONFIG.lastDay);
  if (today <= CONFIG.lastDay && !solvedOnDay(d)) d--;
  let n = 0;
  while (d >= CONFIG.firstDay && solvedOnDay(d)) { n++; d--; }
  return n;
}

export const recapAvailable = (days) => !!days[CONFIG.lastDay]?.solved;

/**
 * Time that counts for the totals (ms): only what was spent on the puzzle's own day, while credit could be
 * earned. Playing for fun after the cut-off doesn't count.
 */
export const dayTime = (rec) => rec?.stats?.onDay ?? 0;

/** Total counted time over all days (ms). */
export function totalTime(days) {
  let ms = 0;
  for (const rec of Object.values(days)) ms += dayTime(rec);
  return ms;
}

/** Credit earned per hour spent, in rappen (rounded); null if too little time to be meaningful. */
export function hourlyWage(creditRappen, ms) {
  if (ms < 5 * 60_000) return null;
  return Math.round(creditRappen / (ms / 3_600_000));
}
