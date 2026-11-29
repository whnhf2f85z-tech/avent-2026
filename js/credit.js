import { CONFIG } from '../config.js';

/** Tier key for a day: the content file's "tier" override, else the schedule in config. */
export function tierFor(day, puzzle) {
  const tier = puzzle?.tier ?? CONFIG.schedule[day];
  if (!CONFIG.tiers[tier]) throw new Error(`Unknown tier "${tier}" for day ${day}`);
  return tier;
}

export const tierRappen = (tier) => CONFIG.tiers[tier].rappen;
export const tierLabel = (tier) => CONFIG.tiers[tier].label;

/** French edition: 150 → "150 pts", 4500 → "4 500 pts" (no money: points). The name is kept so every caller
 * keeps working. */
export function formatChf(rappen) {
  const r = Math.max(0, Math.round(rappen));
  return `${String(r).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F')}\u00A0pts`;
}
