// Answer normalization, encoding (used by scripts/build-answers.js) and checking (used in the browser).
//
// Encoded form of a typed answer in content/day-XX.json:
//   "answer": { "salt": "…", "hashes": ["<sha256>", …], "fuzzy": [{ "v": "<obfuscated>", "d": 1 }, …] }
// Exact answers (distance 0) are salted SHA-256 hashes. Fuzzy answers are XOR + base64, because the
// Levenshtein check needs the text. This deters casual peeking only.

import { sha256Hex } from './sha256.js';

/** Lowercase, strip accents, apostrophes and punctuation, collapse spaces. */
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’‘`´]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  const A = [...a], B = [...b];
  let prev = Array.from({ length: B.length + 1 }, (_, i) => i);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[B.length];
}

/** Default typo tolerance: 1 for answers of 6+ characters, otherwise exact. */
export function defaultFuzzy(normalized) {
  return [...normalized.replace(/ /g, '')].length >= 6 ? 1 : 0;
}

const hashOf = (salt, normalized) => sha256Hex(`${salt}:${normalized}`);

function xorBytes(bytes, salt) {
  const key = new TextEncoder().encode(salt);
  return bytes.map((b, i) => b ^ key[i % key.length] ^ ((i * 31 + 7) & 0xff));
}

function toBase64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

export function obfuscate(text, salt) {
  return toBase64(xorBytes(new TextEncoder().encode(text), salt));
}

export function deobfuscate(encoded, salt) {
  return new TextDecoder().decode(xorBytes(fromBase64(encoded), salt));
}

/**
 * @param {string[]} answers accepted answers (any form; they are normalized here)
 * @param {number|null|undefined} fuzzy max Levenshtein distance for all answers, or null for the default rule
 */
export function encodeAnswers(answers, fuzzy, salt) {
  const out = { salt, hashes: [], fuzzy: [] };
  const seen = new Set();
  for (const raw of answers) {
    const n = normalize(raw);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    const d = fuzzy == null ? defaultFuzzy(n) : fuzzy;
    if (d === 0) out.hashes.push(hashOf(salt, n));
    else out.fuzzy.push({ v: obfuscate(n, salt), d });
  }
  return out;
}

// ---- Keyed parts ------------------------------------------------------------
// For answers that are a choice rather than typed text: a quiz question's correct option, the item
// that belongs at each position of an ordering… Stored as { salt, parts: [hash, …] }, one per index.

const partHash = (salt, index, value) => sha256Hex(`${salt}:${index}:${normalize(value)}`);

export function encodeParts(values, salt) {
  return { salt, parts: values.map((v, i) => partHash(salt, i, v)) };
}

export function partMatches(encoded, index, value) {
  if (!encoded?.parts || value == null) return false;
  return encoded.parts[index] === partHash(encoded.salt, index, value);
}

export function checkAnswer(encoded, input) {
  if (!encoded || !encoded.salt) return false;
  const n = normalize(input);
  if (!n) return false;
  const h = hashOf(encoded.salt, n);
  if ((encoded.hashes ?? []).includes(h)) return true;
  for (const { v, d } of encoded.fuzzy ?? []) {
    if (levenshtein(n, deobfuscate(v, encoded.salt)) <= d) return true;
  }
  return false;
}
