// Building blocks shared by puzzle types.

import { el, formatDuration } from '../ui.js';
import { encodeAnswers } from '../answers.js';

let counter = 0;
export const uid = (prefix) => `${prefix}-${++counter}`;

/** Fisher–Yates shuffle into a new array. */
export function shuffled(items) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Feedback line under a puzzle. Returns { node, ok(text), no(text), info(text) }. */
export function feedbackLine() {
  const node = el('p', { class: 'feedback', role: 'status', 'aria-live': 'polite' });
  const set = (cls) => (text) => { node.textContent = text; node.className = `feedback ${cls}`; };
  return { node, ok: set('feedback--ok'), no: set('feedback--no'), info: set('') };
}

/** Typed-answer form used by riddle, cipher and rebus. */
export function answerForm(api, { label = 'Ta réponse' } = {}) {
  const id = uid('answer');
  const input = el('input', {
    type: 'text', id, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done',
  });
  const feedback = feedbackLine();
  const form = el('form', { class: 'answer-form' },
    el('label', { for: id }, label),
    el('div', { class: 'answer-form__row' }, input, el('button', { type: 'submit', class: 'btn btn--primary' }, 'Vérifier')),
    feedback.node,
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!input.value.trim()) return;
    if (api.check(input.value)) {
      feedback.ok('Bravo !');
      api.onSolved();
    } else {
      feedback.no('Pas tout à fait. Réessaie, il n’y a aucune pénalité.');
      input.select();
    }
  });

  if (api.isSolved()) feedback.info('Déjà résolue. Tu peux la rejouer pour le plaisir.');
  return form;
}

/** An image that opens full screen when tapped (pinch to zoom there). */
export function zoomableImage(src, alt = '', className = '') {
  return el('button', { type: 'button', class: `zoomable ${className}`, onclick: () => openZoom(src, alt), 'aria-label': `Agrandir l’image${alt ? ` : ${alt}` : ''}` },
    el('img', { src, alt, draggable: 'false' }));
}

export function openZoom(src, alt = '') {
  const overlay = el('div', { class: 'zoom-overlay', role: 'dialog', 'aria-label': 'Image, touche pour fermer' },
    el('img', { src, alt }),
    el('button', { class: 'zoom-overlay__close btn', 'aria-label': 'Fermer' }, '×'));
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  overlay.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
}

/** Small validation helper for type `validate()` functions. */
export function requireFields(payload, fields) {
  return fields.filter((f) => payload?.[f] == null || payload[f] === '').map((f) => `payload.${f} is missing`);
}

/** encodeAnswer() for typed-answer types. answers.private.json: { "answers": [...], "fuzzy": 0|1|2 (optional) } */
export function encodeTyped(puzzle, entry, salt) {
  if (!Array.isArray(entry.answers) || !entry.answers.length) throw new Error('needs "answers": ["…"]');
  if (entry.fuzzy != null && ![0, 1, 2].includes(entry.fuzzy)) throw new Error('"fuzzy" must be 0, 1 or 2');
  return encodeAnswers(entry.answers, entry.fuzzy, salt);
}

/**
 * Puzzle stopwatch. Counts only while the puzzle is on screen (pauses when the app is hidden or he leaves the
 * page), survives reloads, and freezes at the first solve ("⏱ Solved in 23:41"); replays never restart it.
 * Besides the total it keeps `onDay`: the part spent while credit could still be earned (the puzzle's own day),
 * which is what the final totals use.
 * opts.creditTime() → true while that's the case. Returns { node, start(), pause(), stop() → ms }.
 */
export function puzzleTimer(api, { creditTime = () => false } = {}) {
  const node = el('p', { class: 'puzzle-timer' });
  let solvedLabel = 'Résolue en';     // a type can say e.g. "Total" (api.placeTimer(slot, { solvedLabel }))
  let elapsed = Number(api.stats?.get('elapsed')) || 0;
  let onDay = Number(api.stats?.get('onDay')) || 0;
  let finalTime = api.stats?.get('time') ?? null;
  let last = null;            // timestamp of the last accrual while running
  let ticker = null;
  let lastSave = 0;
  const accrue = () => {
    if (last == null) return;
    const t = Date.now();
    const d = Math.max(0, Math.min(t - last, 5000));   // never count a long gap (sleep) in one go
    last = t;
    elapsed += d;
    if (creditTime()) onDay += d;
  };
  const save = () => { lastSave = Date.now(); api.stats?.set('elapsed', Math.round(elapsed)); api.stats?.set('onDay', Math.round(onDay)); };
  const show = () => {
    node.hidden = finalTime == null && api.isSolved();     // solved before timing existed: nothing to show
    node.textContent = finalTime != null ? `⏱ ${solvedLabel} ${formatDuration(finalTime)}` : `⏱ ${formatDuration(elapsed)}`;
  };
  function pause() {
    if (last == null) return;
    accrue();
    last = null;
    clearInterval(ticker);
    save();
  }
  function start() {
    if (last != null || finalTime != null || api.isSolved() || document.visibilityState === 'hidden') { show(); return; }
    last = Date.now();
    ticker = setInterval(() => {
      if (!node.isConnected) { pause(); document.removeEventListener('visibilitychange', onVisibility); return; }
      accrue();
      show();
      if (Date.now() - lastSave > 5000) save();
    }, 1000);
    show();
  }
  const onVisibility = () => (document.visibilityState === 'hidden' ? pause() : start());
  document.addEventListener('visibilitychange', onVisibility);
  return {
    node,
    start,
    pause,
    setSolvedLabel(text) { solvedLabel = text; show(); },
    stop() {
      if (finalTime == null) {
        accrue();
        last = null;
        clearInterval(ticker);
        finalTime = Math.round(elapsed);
        save();
        api.stats?.set('time', finalTime);
      }
      show();
      return finalTime;
    },
  };
}
