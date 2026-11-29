// Trusted time + Europe/Zurich calendar maths. The phone's own timezone is never used.

import { CONFIG } from '../config.js';

const zurichFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: CONFIG.timeZone,
  year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric',
  hourCycle: 'h23',
});

/** Wall-clock parts in Zurich for an instant (ms since epoch). */
export function zurichParts(ms) {
  const parts = {};
  for (const p of zurichFormat.formatToParts(ms)) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  return parts;
}

function zurichOffsetAt(ms) {
  const p = zurichParts(ms);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** Instant (ms) of a Zurich wall-clock time. Month is 1-based; overflowing days roll over. */
export function zurichToUtc(year, month, day, hour = 0, minute = 0, second = 0) {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  const first = guess - zurichOffsetAt(guess);
  return guess - zurichOffsetAt(first);
}

/**
 * Which calendar day an instant falls on, in Zurich time:
 * 0 = before Dec 1, 1..25 = that day, 26 = after Dec 25 (including later years).
 */
export function calendarDayAt(ms) {
  const p = zurichParts(ms);
  const { year, month, firstDay, lastDay } = CONFIG;
  if (p.year < year || (p.year === year && p.month < month)) return firstDay - 1;
  if (p.year === year && p.month === month && p.day <= lastDay) return p.day;
  return lastDay + 1;
}

export const dayStart = (day) => zurichToUtc(CONFIG.year, CONFIG.month, day);
export const dayEnd = (day) => zurichToUtc(CONFIG.year, CONFIG.month, day + 1);

// ---- Time source ---------------------------------------------------------

let offsetMs = 0;          // trusted time minus device time
let source = 'device';     // 'server' | 'time-api' | 'device' | 'simulated'
let synced = false;
let simulation = null;     // { base, anchor } in preview mode

export function now() {
  const real = Date.now();
  if (simulation) return simulation.base + (real - simulation.anchor);
  return real + offsetMs;
}

export function timeSource() {
  return simulation ? 'simulated' : source;
}

/** Preview only: run the clock from `ms`, ticking forward in real time. null = real time. */
export function setSimulation(ms) {
  simulation = ms == null ? null : { base: ms, anchor: Date.now() };
  return simulation;
}

export function restoreSimulation(saved) {
  simulation = saved && Number.isFinite(saved.base) && Number.isFinite(saved.anchor) ? saved : null;
}

export const getSimulation = () => simulation;

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONFIG.timeRequestTimeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// A HEAD request: the service worker never answers those, so this always asks the real server.
async function fromOwnSite() {
  const t0 = Date.now();
  const res = await fetchWithTimeout(`./?__time=${t0}`, { method: 'HEAD', cache: 'no-store' });
  const t1 = Date.now();
  const header = res.headers.get('Date');
  const serverMs = header ? Date.parse(header) : NaN;
  if (!Number.isFinite(serverMs)) throw new Error('no Date header');
  // The header has 1-second resolution: add half a second, compare with the request midpoint.
  return serverMs + 500 - (t0 + t1) / 2;
}

async function fromTimeApi() {
  const t0 = Date.now();
  const res = await fetchWithTimeout(CONFIG.timeApiUrl, { cache: 'no-store' });
  const t1 = Date.now();
  const data = await res.json();
  let text = String(data.dateTime ?? data.utc_datetime ?? '');
  if (text && !/[zZ]|[+-]\d\d:?\d\d$/.test(text)) text += 'Z';
  const apiMs = Date.parse(text);
  if (!Number.isFinite(apiMs)) throw new Error('bad time API response');
  return apiMs - (t0 + t1) / 2;
}

/** Sync with trusted time. Fails silently; keeps the last good offset if a resync fails. */
export async function syncClock() {
  for (const [name, getOffset] of [['server', fromOwnSite], ['time-api', fromTimeApi]]) {
    try {
      offsetMs = await getOffset();
      source = name;
      synced = true;
      return source;
    } catch {
      // try the next source
    }
  }
  if (!synced) { offsetMs = 0; source = 'device'; }
  return source;
}
