// Progress persistence in localStorage, namespaced, with an in-memory fallback if storage is blocked.

import { emptyDay } from './progress.js';
import { sha256Hex } from './sha256.js';

let namespace = null;
let state = null;

const fresh = () => ({ v: 1, days: {} });
const isValid = (s) => s && s.v === 1 && s.days && typeof s.days === 'object';

export function rawGet(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

export function rawSet(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable (private mode, blocked): keep going in memory
  }
}

export function initStorage(ns) {
  namespace = ns;
  const saved = rawGet(ns);
  state = isValid(saved) ? saved : fresh();
}

const save = () => rawSet(namespace, state);

export const getDay = (day) => ({ ...emptyDay(), ...state.days[day] });
export const allDays = () => state.days;

export function setDay(day, rec) {
  state.days[day] = { ...emptyDay(), ...rec };
  save();
  return state.days[day];
}

/** Small persistent flags stored with the progress (e.g. introSeen). */
export const getFlag = (name) => !!state.flags?.[name];
export function setFlag(name, value = true) {
  state.flags = { ...state.flags, [name]: value };
  save();
}

export function resetProgress() {
  state = fresh();
  save();
}

// ---- Export / import ------------------------------------------------------
// Code format: ADV1-<base64url(JSON)>-<first 8 hex of sha256(JSON)>

function b64urlEncode(text) {
  let s = '';
  for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(text) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
}

export function exportCode() {
  const json = JSON.stringify(state);
  return `ADV1-${b64urlEncode(json)}-${sha256Hex(json).slice(0, 8)}`;
}

/** Throws a readable error if the code is invalid; otherwise replaces current progress. */
export function importCode(code) {
  const m = String(code).trim().replace(/\s+/g, '').match(/^ADV1-([A-Za-z0-9_-]+)-([0-9a-f]{8})$/);
  if (!m) throw new Error('Ceci ne ressemble pas à un code de progression.');
  let json;
  try { json = b64urlDecode(m[1]); } catch { throw new Error('Le code est abîmé.'); }
  if (sha256Hex(json).slice(0, 8) !== m[2]) throw new Error('Le code est incomplet ou mal recopié.');
  const parsed = JSON.parse(json);
  if (!isValid(parsed)) throw new Error('Le code a un format inconnu.');
  state = parsed;
  save();
}
