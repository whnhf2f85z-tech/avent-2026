// Guess the logo: a round shows N random items (a teaser crop of a logo); he types the name. Enough right
// answers win; too many misses end the round and a fresh set is drawn. One answer per item (typos and
// listed variants are accepted). Each item can have one paid hint (house hint price).
// With "autoNext": true it's a deck of cards: after each answer the next card comes straight away (no result
// shown, no going back), and the score is only given at the end of the deck.
// payload: {
//   "perRound": 10, "toWin": 8, "autoNext": false,
//   "text": { "rules": ["…", "…"], "placeholder": "Airline name", "alt": "Part of an airline logo", "noun": "logo" },
//   "items": [{ "id": "01", "image": "logo-01.jpg", "full": "logo-01-full.jpg", "hint": "Its home country…" }, …]
// }
// answers.private.json: { "items": { "01": ["Lufthansa"], "02": ["KLM", "Royal Dutch Airlines"] } }
//   (or { "answers": […], "fuzzy": 0 } per item). The first answer is the name shown after the guess.

import { el } from '../ui.js';
import { checkAnswer, deobfuscate, encodeAnswers, obfuscate } from '../answers.js';
import { feedbackLine, shuffled, uid } from './common.js';

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const pool = p.items ?? [];
  const perRound = Math.min(p.perRound ?? 10, pool.length);
  const toWin = Math.min(p.toWin ?? 8, perRound);
  const allowedMisses = perRound - toWin;
  const auto = !!p.autoNext;
  const t = {
    noun: 'logo',
    placeholder: 'Nom de la compagnie',
    alt: 'Partie d’un logo de compagnie aérienne',
    rules: [`${perRound} logos, un par un. Tu n’en vois qu’une partie : tape le nom de la compagnie.`,
      `Trouves-en ${toWin} sur ${perRound} pour ouvrir la porte. Trop d’erreurs, et une nouvelle série est tirée.`,
      'Les petites fautes de frappe passent. Chaque logo a un indice si besoin.'],
    ...p.text,
  };
  const Noun = t.noun[0].toUpperCase() + t.noun.slice(1);
  const secrets = puzzle.answer ?? {};
  const feedback = feedbackLine();

  const nameOf = (item) => {
    const n = secrets.names?.[item.id];
    return n ? deobfuscate(n, secrets.salt) : 'this one';
  };
  const isRight = (item, input) => {
    const enc = secrets.items?.[item.id];
    return !!enc && checkAnswer({ ...enc, salt: `${secrets.salt}:${item.id}` }, input);
  };

  // ---- State (persisted; a reload in the middle of an item counts as a miss) ----
  let s = api.loadDraft();
  if (!(s && Array.isArray(s.order) && s.order.length === perRound && s.order.every((i) => pool[i]))) s = null;
  const newRound = (round = 1) => ({ order: shuffled([...pool.keys()]).slice(0, perRound), i: 0, hits: 0, misses: 0, round, phase: 'ready', hint: false });
  if (!s) s = api.isSolved() ? { ...newRound(), phase: 'won' } : newRound();
  const save = () => api.saveDraft(s.phase === 'won' ? null : s);
  let resumedMiss = false;
  // Reloading in the middle of an item would skip it, so it counts as a miss (deck mode just resumes the same card).
  if (s.phase === 'guess' && !auto) { score(false); resumedMiss = true; }

  const item = () => pool[s.order[s.i]];

  function score(hit) {
    if (hit) s.hits++; else s.misses++;
    if (auto) {
      // Deck mode: straight on to the next card; the verdict only comes after the last one.
      s.i++;
      s.hint = false;
      s.phase = s.i < perRound ? 'guess' : s.hits >= toWin ? 'won' : 'lost';
    } else {
      s.phase = s.hits >= toWin ? 'won' : s.misses > allowedMisses ? 'lost' : 'result';
    }
    save();
  }

  // ---- DOM ----
  const inputId = uid('logo');
  const img = el('img', { class: 'logos__img', alt: t.alt, draggable: 'false' });
  const frame = el('div', { class: `logos__frame${auto ? ' logos__frame--card' : ''}` });
  const scoreLine = el('p', { class: 'logos__score' });
  const input = el('input', { type: 'text', id: inputId, autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'done', placeholder: t.placeholder });
  const checkBtn = el('button', { type: 'submit', class: 'btn btn--primary' }, 'Vérifier');
  const form = el('form', { class: 'logos__form' }, el('label', { for: inputId, class: 'sr-only' }, 'Ta réponse'), input, checkBtn);
  const hintBtn = el('button', { type: 'button', class: 'btn btn--outline' });
  const skipBtn = el('button', { type: 'button', class: 'btn btn--ghost' }, auto ? 'Passer' : 'Je ne sais pas');
  const hintText = el('p', { class: 'logos__hint' });
  const result = el('p', { class: 'logos__result', 'aria-live': 'polite' });
  const mainBtn = el('button', { type: 'button', class: 'btn btn--primary btn--block' });
  const rules = el('div', { class: 'logos__rules' },
    t.rules.map((line, k) => el('p', { class: k === t.rules.length - 1 && t.rules.length > 2 ? 'small' : '' }, line)));
  frame.append(img, rules);

  const wrap = el('div', { class: 'logos' },
    scoreLine,
    frame,
    hintText,
    form,
    el('div', { class: 'logos__actions' }, hintBtn, skipBtn),
    result,
    mainBtn,
    feedback.node);
  container.append(wrap);

  // ---- Flow ----
  function start() {
    s.phase = 'guess';
    s.hint = false;
    save();
    input.value = '';
    result.textContent = '';
    result.className = 'logos__result';
    feedback.info('');
    draw();
    input.focus({ preventScroll: true });
  }

  function answer(given) {
    if (s.phase !== 'guess') return;
    const it = item();
    const hit = given != null && isRight(it, given);
    score(hit);
    if (auto) {
      input.value = '';
      if (s.phase === 'guess') {
        result.textContent = '';
        frame.classList.remove('is-dealt');
        void frame.offsetWidth;                 // restart the "next card" animation
        frame.classList.add('is-dealt');
        draw();
        input.focus({ preventScroll: true });
        return;
      }
      result.className = `logos__result ${s.phase === 'won' ? 'is-hit' : 'is-miss'}`;
      result.textContent = `${s.hits} sur ${perRound} justes.`;
      if (s.phase === 'won') {
        feedback.ok(`Terminé : ${s.hits} sur ${perRound} justes. Bravo !`);
        setTimeout(() => api.onSolved(), 1400);
      }
      draw();
      return;
    }
    result.className = `logos__result ${hit ? 'is-hit' : 'is-miss'}`;
    result.textContent = hit ? `✓ ${nameOf(it)} ! Bien vu.`
      : given == null ? `C’était ${nameOf(it)}.`
      : `✗ Pas tout à fait : c’était ${nameOf(it)}.`;
    if (s.phase === 'won') {
      feedback.ok(`${s.hits} logos trouvés. L’étoffe d’un commandant de bord !`);
      setTimeout(() => api.onSolved(), 1400);
    }
    draw();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    answer(input.value);
  });
  skipBtn.addEventListener('click', () => answer(null));

  let armedUntil = 0;
  hintBtn.addEventListener('click', () => {
    if (s.phase !== 'guess' || s.hint) return;
    const paid = api.hintIsPaid?.() ?? false;
    if (paid && Date.now() > armedUntil) {
      armedUntil = Date.now() + 4000;
      draw();
      setTimeout(draw, 4100);
      return;
    }
    armedUntil = 0;
    api.useHint?.();
    s.hint = true;
    save();
    draw();
  });

  mainBtn.addEventListener('click', () => {
    if (s.phase === 'ready') return start();
    if (s.phase === 'result') { s.i++; return start(); }
    if (s.phase === 'lost') { Object.assign(s, newRound(s.round + 1)); return start(); }
    if (s.phase === 'won') { Object.assign(s, newRound()); return start(); }
  });

  function draw() {
    const it = item();
    const guessing = s.phase === 'guess';
    const showing = auto ? guessing : guessing || s.phase === 'result' || s.phase === 'lost' || (s.phase === 'won' && result.textContent);
    rules.hidden = s.phase !== 'ready';
    img.hidden = !showing;
    if (showing && it) img.src = api.asset(guessing ? it.image : it.full ?? it.image);

    scoreLine.textContent = auto
      ? `${s.round > 1 ? `Paquet ${s.round} · ` : ''}${Noun} ${Math.min(s.i + 1, perRound)} sur ${perRound}`
      : `${s.round > 1 ? `Manche ${s.round} · ` : ''}${Noun} ${Math.min(s.i + 1, perRound)} sur ${perRound} · ${s.hits} ✓ · ${s.misses} ✗`;
    frame.hidden = auto && !guessing && s.phase !== 'ready';
    form.hidden = !guessing;
    skipBtn.hidden = !guessing;
    hintBtn.hidden = !guessing || !it?.hint;
    hintText.textContent = (guessing || s.phase === 'result') && s.hint && it?.hint ? `💡 ${it.hint}` : '';
    if (guessing && it?.hint) {
      const paid = api.hintIsPaid?.() ?? false;
      const cost = api.hintCost ?? '20 pts';
      hintBtn.disabled = s.hint;
      hintBtn.textContent = s.hint ? 'Indice utilisé'
        : !paid ? 'Indice · gratuit'
        : Date.now() < armedUntil ? `Touche encore pour confirmer · −${cost}` : `Indice · −${cost}`;
      hintBtn.classList.toggle('btn--armed', paid && Date.now() < armedUntil);
    }

    mainBtn.hidden = guessing;
    mainBtn.textContent = { ready: 'Commencer', result: 'Suivant', lost: auto ? 'Mélanger un nouveau paquet' : 'Réessayer avec une nouvelle série', won: 'Rejouer pour le plaisir' }[s.phase] ?? '';
    if (s.phase === 'lost') {
      feedback.no(auto
        ? `${s.hits} sur ${perRound} justes : il en faut ${toWin}. Un paquet tout juste mélangé t’attend.`
        : `${s.misses} erreurs : cette manche est terminée. Une nouvelle série t’attend.`);
    }
  }

  if (resumedMiss) result.textContent = `✗ Compté comme raté pendant ton absence.`;
  if (s.phase === 'won' && api.isSolved()) feedback.info('Déjà résolue. Tu peux rejouer pour le plaisir.');
  draw();
}

export function encodeAnswer(puzzle, entry, salt) {
  const items = puzzle.payload?.items ?? [];
  if (!entry.items || typeof entry.items !== 'object') throw new Error('needs "items": { "<id>": ["answer", …] }');
  const out = { salt, items: {}, names: {} };
  for (const it of items) {
    const raw = entry.items[it.id];
    const spec = Array.isArray(raw) ? { answers: raw } : raw;
    if (!spec?.answers?.length) throw new Error(`no answer for item "${it.id}"`);
    out.items[it.id] = encodeAnswers(spec.answers, spec.fuzzy, `${salt}:${it.id}`);
    delete out.items[it.id].salt;
    out.names[it.id] = obfuscate(spec.answers[0], salt);
  }
  return out;
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const items = p.items ?? [];
  const errors = [];
  if (items.length < (p.perRound ?? 10)) errors.push(`needs at least ${p.perRound ?? 10} items (has ${items.length})`);
  const ids = items.map((it) => it.id);
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) errors.push('every item needs a unique "id"');
  items.forEach((it) => { if (!it.image) errors.push(`item ${it.id}: "image" is missing`); });
  if (puzzle.answer?.items) {
    const missing = ids.filter((id) => !puzzle.answer.items[id]);
    if (missing.length) errors.push(`no encoded answer for item(s) ${missing.join(', ')}; rerun build-answers`);
  }
  return errors;
}
