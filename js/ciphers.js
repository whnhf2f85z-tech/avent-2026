// Classic ciphers, shared by the cipher puzzle's tools and scripts/cipher.js.
// Letters are A–Z (accents are stripped); everything else passes through unchanged.

export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const clean = (text) => String(text).normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase();
const mapLetters = (text, fn) => clean(text).replace(/[A-Z]/g, (ch) => fn(ALPHABET.indexOf(ch), ch));
const mod26 = (n) => ((n % 26) + 26) % 26;

export const caesar = (text, shift) => mapLetters(text, (i) => ALPHABET[mod26(i + shift)]);

export const atbash = (text) => mapLetters(text, (i) => ALPHABET[25 - i]);

/** key: 26 letters; plaintext A becomes key[0], B becomes key[1]… */
export const substitute = (text, key) => mapLetters(text, (i) => key[i]);

export function unsubstitute(text, key) {
  return mapLetters(text, (_, ch) => ALPHABET[key.indexOf(ch)] ?? ch);
}

export function randomKey() {
  // A derangement-ish shuffle: no letter maps to itself.
  let key;
  do {
    const letters = [...ALPHABET];
    for (let i = letters.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [letters[i], letters[j]] = [letters[j], letters[i]];
    }
    key = letters.join('');
  } while ([...key].some((ch, i) => ch === ALPHABET[i]));
  return key;
}

export function vigenere(text, key, decrypt = false) {
  const shifts = [...clean(key).replace(/[^A-Z]/g, '')].map((ch) => ALPHABET.indexOf(ch));
  if (!shifts.length) return clean(text);
  let k = 0;
  return mapLetters(text, (i) => {
    const s = shifts[k++ % shifts.length];
    return ALPHABET[mod26(decrypt ? i - s : i + s)];
  });
}

/** "HELLO WORLD" → "8-5-12-12-15 23-15-18-12-4" */
export function a1z26(text) {
  return clean(text).split(/\s+/).filter(Boolean)
    .map((word) => [...word].filter((ch) => /[A-Z]/.test(ch)).map((ch) => ALPHABET.indexOf(ch) + 1).join('-'))
    .filter(Boolean).join(' ');
}

export const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
  K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
  U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
};

/** "SOS HELP" → "... --- ... / .... . .-.. .--." */
export function toMorse(text) {
  return clean(text).split(/\s+/).filter(Boolean)
    .map((word) => [...word].map((ch) => MORSE[ch]).filter(Boolean).join(' '))
    .filter(Boolean).join(' / ');
}

export function fromMorse(code) {
  const reverse = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
  return String(code).trim().split(/\s*\/\s*/)
    .map((word) => word.split(/\s+/).map((c) => reverse[c] ?? '?').join(''))
    .join(' ');
}
