// "When did it happen?": place facts on a timeline (design: Desktop/Timeline-quiz-design-spec.pdf).
// Each fact gets a year (slider + − / + for one year); numbered pins show them on a dark timeline card. "Check my
// dates" only says how many are within `tolerance` years. All within the tolerance wins.
// Paid extra hints: show which dates are right (marks each fact until it's edited), or lock in one fact.
// payload: {
//   "range": [1900, 2026], "tolerance": 5,
//   "facts": ["…", "…"]                      // shown in this order (don't list them chronologically!)
// }
// answers.private.json: { "years": [1978, 2003, …] }   (one per fact, same order)

import { el } from '../ui.js';
import { deobfuscate, obfuscate } from '../answers.js';

const NS = 'http://www.w3.org/2000/svg';
const icon = (d) => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 14 14'); s.setAttribute('class', 'tl-icon'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
};
const ICON = { minus: 'M3 7h8', plus: 'M3 7h8M7 3v8', check: 'M2.5 7.5l3 3 6-7', cross: 'M3.5 3.5l7 7M10.5 3.5l-7 7' };

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const facts = p.facts ?? [];
  const n = facts.length;
  const [lo, hi] = p.range ?? [1900, 2026];
  const tol = p.tolerance ?? 5;
  const mid = Math.round((lo + hi) / 2);
  const years = puzzle.answer?.years ? JSON.parse(deobfuscate(puzzle.answer.years, puzzle.answer.salt)) : [];
  const within = (i, y) => y != null && Math.abs(y - years[i]) <= tol;
  const phone = window.matchMedia('(max-width: 767px)');

  const draft = api.loadDraft();
  let picks = Array.isArray(draft?.picks) && draft.picks.length === n ? draft.picks : facts.map(() => null);
  let locked = new Set(Array.isArray(draft?.locked) ? draft.locked : []);
  let results = facts.map(() => null);          // shown marks (paid hint, locked facts, win): true / false; cleared when edited
  let lastCheck = null;                          // { ok } of the last check
  let won = false;
  if (api.isSolved() && !draft) { picks = [...years]; won = true; results = facts.map(() => true); }
  locked.forEach((i) => { results[i] = true; });
  const save = () => api.saveDraft(won ? null : { picks, locked: [...locked] });
  const frac = (y) => (y - lo) / (hi - lo);

  // ---- Timeline card ----
  const counter = el('span', { class: 'tl-board__count' });
  const plot = el('div', { class: 'tl-plot', 'aria-hidden': 'true' });
  const pins = el('div', { class: 'tl-pins' });
  const board = el('section', { class: 'tl-board', 'aria-label': 'Ta frise' },
    el('div', { class: 'tl-board__top' }, el('span', { class: 'tl-board__label' }, 'Ta frise'), counter),
    plot);

  function drawAxis() {
    const small = phone.matches;
    const labels = small ? [lo, 1950, 2000, hi] : [lo, 1925, 1950, 1975, 2000, hi];
    const majors = new Set(labels);
    const step = small ? 10 : 5;
    const ticks = [];
    for (let y = Math.ceil(lo / step) * step; y <= hi; y += step) ticks.push(y);
    if (!ticks.includes(hi)) ticks.push(hi);
    if (!ticks.includes(lo)) ticks.unshift(lo);
    plot.replaceChildren(
      el('div', { class: 'tl-axis' }),
      ...ticks.map((y) => el('span', {
        class: `tl-tick${majors.has(y) ? ' tl-tick--major' : y % 10 === 0 ? ' tl-tick--decade' : ' tl-tick--half'}`,
        style: `left:${frac(y) * 100}%`,
      })),
      ...labels.map((y, k) => el('span', {
        class: `tl-label${k === 0 ? ' tl-label--first' : k === labels.length - 1 ? ' tl-label--last' : ''}`,
        style: `left:${frac(y) * 100}%`,
      }, y)),
      pins);
  }
  function drawPins() {
    const small = phone.matches;
    const gap = small ? 12 : 8;
    const rowLast = [];
    const row = {};
    picks.map((y, i) => ({ y, i })).filter((m) => m.y != null).sort((a, b) => a.y - b.y).forEach(({ y, i }) => {
      let r = 0;
      while (rowLast[r] != null && y - rowLast[r] < gap) r++;
      rowLast[r] = y;
      row[i] = r;
    });
    pins.replaceChildren(...picks.map((y, i) => {
      if (y == null) return null;
      const state = results[i] === true ? 'ok' : results[i] === false ? 'no' : 'set';
      const stem = (small ? 12 : 14) + row[i] * (small ? 30 : 34);
      return el('span', { class: `tl-pin tl-pin--${state}`, style: `left:${frac(y) * 100}%;--stem:${stem}px` },
        el('span', { class: 'tl-pin__head' }, i + 1));
    }).filter(Boolean));
    counter.textContent = `${picks.filter((y) => y != null).length} sur ${n} placés`;
  }

  // ---- Fact cards ----
  const cards = facts.map((fact, i) => {
    const year = el('span', { class: 'tl-card__year' });
    const slider = el('input', { type: 'range', min: lo, max: hi, step: 1, class: 'tl-slider', 'aria-label': `Année de l’événement ${i + 1}` });
    const minus = el('button', { type: 'button', class: 'tl-round', 'aria-label': 'Un an plus tôt' }, icon(ICON.minus));
    const plus = el('button', { type: 'button', class: 'tl-round', 'aria-label': 'Un an plus tard' }, icon(ICON.plus));
    const pill = el('p', { class: 'tl-pill', hidden: true });
    const real = el('span', { class: 'tl-real', hidden: true });
    const set = (y) => {
      if (won || locked.has(i)) return;
      picks[i] = Math.min(hi, Math.max(lo, Math.round(y)));
      results[i] = null;                         // editing a fact clears its mark
      save();
      draw();
      api.refreshHints?.();
    };
    slider.addEventListener('input', () => set(Number(slider.value)));
    // A tap on an unset slider right at its middle doesn't fire "input": the first touch sets it too.
    slider.addEventListener('change', () => { if (picks[i] == null) set(Number(slider.value)); });
    slider.addEventListener('pointerup', () => { if (picks[i] == null) set(Number(slider.value)); });
    minus.addEventListener('click', () => set((picks[i] ?? mid) - 1));
    plus.addEventListener('click', () => set((picks[i] ?? mid) + 1));
    const node = el('li', { class: 'tl-card' },
      el('span', { class: 'tl-card__chip' }, i + 1),
      el('p', { class: 'tl-card__text' }, fact),
      year,
      el('div', { class: 'tl-card__controls' }, minus, slider, plus),
      el('div', { class: 'tl-card__status' }, pill, real));
    return { node, year, slider, minus, plus, pill, real };
  });

  // ---- Footer / win banner ----
  const status = el('p', { class: 'tl-footer__status', 'aria-live': 'polite' });
  const checkBtn = el('button', { type: 'button', class: 'tl-check' }, 'Vérifier mes dates');
  const footer = el('div', { class: 'tl-footer' }, status, checkBtn);
  const rewardBtn = el('button', { type: 'button', class: 'tl-win__btn' }, 'Récupérer ta récompense');
  const win = el('div', { class: 'tl-win', hidden: true, role: 'status' },
    el('div', {}, el('span', { class: 'tl-win__eyebrow' }, `${n} sur ${n}`), el('p', { class: 'tl-win__title' }, 'Toutes les dates sont sur la frise.')),
    rewardBtn);
  rewardBtn.addEventListener('click', () => { api.celebrate?.(); rewardBtn.hidden = true; });
  api.ownsReward?.();

  function draw() {
    drawPins();
    cards.forEach((c, i) => {
      const y = picks[i];
      const r = results[i];
      const frozen = won || locked.has(i);
      c.node.classList.toggle('is-ok', r === true);
      c.node.classList.toggle('is-no', r === false);
      c.year.replaceChildren(y == null ? el('span', { class: 'tl-unset' }, 'Pas encore placé') : String(y));
      c.slider.value = y ?? mid;
      c.slider.classList.toggle('is-unset', y == null);
      c.slider.style.setProperty('--fill', `${y == null ? 0 : frac(y) * 100}%`);
      c.slider.setAttribute('aria-valuetext', y == null ? 'not set' : String(y));
      c.slider.disabled = frozen; c.minus.disabled = frozen; c.plus.disabled = frozen;
      c.pill.hidden = r == null;
      c.pill.className = `tl-pill tl-pill--${r ? 'ok' : 'no'}`;
      c.pill.replaceChildren(icon(r ? ICON.check : ICON.cross), r ? `À ${tol} ans près` : 'Pas tout à fait. Déplace-le et vérifie encore.');
      c.real.hidden = !won;
      c.real.textContent = `Vraie date : ${years[i]}`;
    });
    const placed = picks.filter((y) => y != null).length;
    const all = placed === n;
    checkBtn.disabled = !all;
    checkBtn.setAttribute('aria-disabled', String(!all));
    status.textContent = !all
      ? (phone.matches ? `${placed} date${placed > 1 ? 's' : ''} sur ${n} placée${placed > 1 ? 's' : ''}. Place-les toutes pour vérifier.` : `Place les ${n} dates pour vérifier. ${placed} sur ${n} faites.`)
      : lastCheck && lastCheck.picks.every((y, i) => y === picks[i])
        ? `${lastCheck.ok} sur ${n} sont à ${tol} ans près. Ajuste les autres et vérifie encore.`
        : `Les ${n} dates sont placées. Quand tu veux.`;
    footer.hidden = won;
    win.hidden = !won;
    rewardBtn.hidden = !api.hasCelebration?.();
  }

  checkBtn.addEventListener('click', () => {
    if (won || picks.some((y) => y == null)) return;
    const ok = picks.filter((y, i) => within(i, y)).length;   // a count only: which ones is a paid hint
    lastCheck = { ok, picks: [...picks] };
    if (ok === n) {
      won = true;
      results = facts.map(() => true);
      save();
      api.onSolved({ celebrateLater: true });
    }
    draw();
    api.refreshHints?.();
  });

  api.setExtraHint?.([{
    label: 'Montrer les dates justes',
    available: () => !won && picks.every((y) => y != null) && results.some((r, i) => r == null && !locked.has(i)),
    run: () => {
      results = picks.map((y, i) => within(i, y));
      draw();
    },
  }, {
    label: 'Valider un événement',
    available: () => !won && facts.some((_, i) => !locked.has(i) && !within(i, picks[i])),
    run: () => {
      const todo = facts.map((_, i) => i).filter((i) => !locked.has(i) && !within(i, picks[i]));
      const i = todo[Math.floor(Math.random() * todo.length)];
      if (i == null) return;
      picks[i] = years[i];
      locked.add(i);
      results[i] = true;
      save();
      draw();
    },
  }]);

  drawAxis();
  phone.addEventListener?.('change', () => { if (container.isConnected) { drawAxis(); draw(); } });
  container.append(el('div', { class: 'tl' }, board, el('ol', { class: 'tl-cards' }, cards.map((c) => c.node)), footer, win));
  draw();
}

export function encodeAnswer(puzzle, entry, salt) {
  const facts = puzzle.payload?.facts ?? [];
  const [lo, hi] = puzzle.payload?.range ?? [1900, 2026];
  if (!Array.isArray(entry.years) || entry.years.length !== facts.length) throw new Error(`needs "years": one per fact (${facts.length})`);
  entry.years.forEach((y, i) => { if (!Number.isInteger(y) || y < lo || y > hi) throw new Error(`fact ${i + 1}: ${y} is not a year between ${lo} and ${hi}`); });
  return { salt, years: obfuscate(JSON.stringify(entry.years), salt) };
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const errors = [];
  if (!Array.isArray(p.facts) || p.facts.length < 2) errors.push('payload.facts needs at least 2 facts');
  if (p.range && !(Array.isArray(p.range) && p.range.length === 2 && p.range[0] < p.range[1])) errors.push('payload.range must be [first year, last year]');
  if (puzzle.answer?.years) {
    // Facts listed in chronological order would give the answer away.
    const ys = JSON.parse(deobfuscate(puzzle.answer.years, puzzle.answer.salt));
    if (ys.every((y, i) => i === 0 || y >= ys[i - 1])) errors.push('the facts are listed in chronological order: mix them up');
  }
  return errors;
}
