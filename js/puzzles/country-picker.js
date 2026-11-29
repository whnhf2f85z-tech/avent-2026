// "Your guess" box for the country-guessing doors (13 and 21): a text field with autocomplete (typed letters in
// bold, countries already tried greyed out with "guessed"), arrow keys + Enter on a laptop, tap on a phone.

import { el } from '../ui.js';
import { normalize } from '../answers.js';
import { COUNTRIES } from '../countries.js';

const NS = 'http://www.w3.org/2000/svg';
const byCode = new Map(COUNTRIES.map((c) => [c.c, c]));
const index = COUNTRIES.map((c) => ({ c, keys: [c.n, ...(c.a ?? [])].map(normalize), name: normalize(c.n) }));

export const countryByCode = (code) => byCode.get(code);

/** A country from its name, another accepted name, or its ISO code. `allowed(code)` limits the choice. */
export function findCountry(text, allowed = () => true) {
  const q = normalize(text);
  if (!q) return null;
  const code = String(text).trim().toUpperCase();
  if (code.length === 2 && byCode.has(code)) return allowed(code) ? byCode.get(code) : null;
  return index.find((x) => x.keys.includes(q) && allowed(x.c.c))?.c ?? null;
}

/** Up to `max` countries: names starting with the text first, then names containing it, then other names. */
export function suggestions(text, max = 6, allowed = () => true) {
  const q = normalize(text);
  if (!q) return [];
  const starts = [], inside = [], alias = [];
  for (const x of index) {
    if (!allowed(x.c.c)) continue;
    if (x.name.startsWith(q)) starts.push(x.c);
    else if (x.name.includes(q)) inside.push(x.c);
    else if (x.keys.some((k) => k.includes(q))) alias.push(x.c);
  }
  return [...starts, ...inside, ...alias].slice(0, max);
}

/** The name with the typed letters in bold (when they appear as typed, accents aside). */
function boldMatch(name, query) {
  const plain = name.normalize('NFD').replace(/\p{M}/gu, '');
  const q = normalize(query);
  const at = plain.length === name.length ? plain.toLowerCase().indexOf(q) : -1;
  if (!q || at < 0) return [name];
  return [name.slice(0, at), el('b', {}, name.slice(at, at + q.length)), name.slice(at + q.length)].filter(Boolean);
}

function searchIcon() {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'tx-search'); s.setAttribute('aria-hidden', 'true');
  for (const d of ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M20 20l-4-4']) {
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p);
  }
  return s;
}

/**
 * countryPicker({ id, isUsed(code), allowed(code), onGuess(country) }) → { form, focus() }
 * onGuess is called with a country not tried before; the field is then cleared.
 */
export function countryPicker({ id = 'tx', isUsed, allowed = () => true, onGuess }) {
  let list = [];
  let pick = -1;
  const input = el('input', { type: 'text', id: `${id}-input`, class: 'cd-input tx-input', placeholder: 'Commence à taper un pays…', autocomplete: 'off',
    autocapitalize: 'words', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': `${id}-suggest`, 'aria-autocomplete': 'list' });
  const suggest = el('ul', { class: 'tx-suggest', id: `${id}-suggest`, role: 'listbox', 'aria-label': 'Pays', hidden: true });
  const go = el('button', { type: 'button', class: 'cd-check tx-go' }, 'Proposer');
  const note = el('p', { class: 'cd-wrong tx-note', hidden: true });
  const form = el('div', { class: 'tx-form' },
    el('label', { class: 'cd-answer__label', for: `${id}-input` }, 'Ta proposition'),
    el('div', { class: 'tx-form__row' }, el('div', { class: 'tx-field' }, searchIcon(), input, suggest), go),
    note);

  const pickable = (k) => list[k] && !isUsed(list[k].c);
  function show() {
    list = suggestions(input.value, 6, allowed);
    pick = list.findIndex((_, k) => pickable(k));
    suggest.replaceChildren(...list.map((c, k) => {
      const used = isUsed(c.c);
      return el('li', { role: 'option', id: `${id}-opt-${k}`, class: `${k === pick ? 'is-active' : ''}${used ? ' is-used' : ''}`,
        'aria-selected': String(k === pick), 'aria-disabled': used ? 'true' : null,
        onpointerdown: (ev) => { ev.preventDefault(); if (!used) choose(c); } },
      el('span', {}, ...boldMatch(c.n, input.value)), used ? el('span', { class: 'tx-suggest__used' }, 'guessed') : null);
    }));
    suggest.hidden = !list.length;
    input.setAttribute('aria-expanded', String(!!list.length));
    if (pick >= 0) input.setAttribute('aria-activedescendant', `${id}-opt-${pick}`); else input.removeAttribute('aria-activedescendant');
  }
  function move(d) {
    if (!list.some((_, k) => pickable(k))) return;
    let k = pick;
    do { k = (k + d + list.length) % list.length; } while (!pickable(k));
    pick = k;
    [...suggest.children].forEach((li, i) => { li.classList.toggle('is-active', i === pick); li.setAttribute('aria-selected', String(i === pick)); });
    input.setAttribute('aria-activedescendant', `${id}-opt-${pick}`);
  }
  function close() { suggest.hidden = true; input.setAttribute('aria-expanded', 'false'); }
  function say(text) { note.textContent = text; note.hidden = !text; }
  function submit() {
    const c = findCountry(input.value, allowed) ?? (pick >= 0 ? list[pick] : null);
    if (!c) { say(input.value.trim() ? 'Choisis un pays dans la liste.' : 'Tape d’abord un pays.'); return; }
    choose(c);
  }
  function choose(c) {
    if (isUsed(c.c)) { say(`Tu as déjà essayé ${c.n}.`); return; }
    input.value = '';
    say('');
    show();
    onGuess(c);
  }

  input.addEventListener('input', () => { say(''); show(); });
  input.addEventListener('focus', () => { if (input.value) show(); });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); move(1); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); move(-1); }
    else if (ev.key === 'Enter') { ev.preventDefault(); submit(); }
    else if (ev.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
  go.addEventListener('click', submit);

  return { form, focus: () => input.focus() };
}
