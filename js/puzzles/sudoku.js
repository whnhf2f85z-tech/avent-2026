// Classic 9×9 Sudoku. Solved by playing (one solution). Generate grids with scripts/generate-sudoku.js.
// payload: { "grid": ["...7..5..", …], "solution": "…obfuscated…" }

import { CONFIG } from '../../config.js';
import { el } from '../ui.js';
import { formatChf } from '../credit.js';
import { deobfuscate } from '../answers.js';
import { conflicts, countSolutions, isComplete, nextLogicalCell } from '../sudoku-core.js';
import { numberGrid } from './numgrid.js';
import { feedbackLine } from './common.js';

export const SOLUTION_KEY = 'sudoku';

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const rows = p.grid;
  const feedback = feedbackLine();
  const solution = p.solution ? deobfuscate(p.solution, SOLUTION_KEY).split('/') : null;
  const want = (r, c) => Number(solution[r][c]);
  const draft = api.loadDraft();
  const hintNote = el('p', { class: 'yakazu__hint', 'aria-live': 'polite' });
  const timerSlot = el('div', { class: 'timer-slot' });
  const hintSlot = el('div', { class: 'hint-slot' });
  let hintTarget = null;

  const grid = numberGrid({
    rows,
    values: api.isSolved() && !draft ? solution?.map((row) => [...row].map(Number)) : draft?.values,
    notes: draft?.notes,
    maxDigit: 9,
    boxes: 3,
    conflictsOf: conflicts,
    isDone: isComplete,
    onChange: (state) => {
      api.saveDraft(state);
      if (hintTarget && state.values[hintTarget[0]][hintTarget[1]]) { hintTarget = null; grid.setMarks({}); hintNote.textContent = ''; }
      drawNudge?.();
      api.refreshHints?.();
    },
    onDone: () => {
      feedback.ok('Chaque ligne, colonne et carré est complet. Brillant !');
      api.saveDraft(null);
      setTimeout(() => api.onSolved(), 900);
    },
  });

  const correctValues = () => grid.values().map((row, r) => row.map((v, c) => (v === want(r, c) ? v : 0)));
  const wrongCells = () => {
    const out = [];
    grid.values().forEach((row, r) => row.forEach((v, c) => { if (v && rows[r][c] === '.' && v !== want(r, c)) out.push([r, c]); }));
    return out;
  };
  const cellsLeft = () => grid.values().some((row, r) => row.some((v, c) => v !== want(r, c)));

  // "Need a nudge?" under the keypad: the cheap one-tap hint (never shows the number).
  const nudgeCost = CONFIG.workOutHintRappen ?? 5;
  const legendItem = (kind, text) => el('span', { class: 'nudge-legend__item', 'data-kind': kind },
    el('span', { class: `nudge-legend__swatch nudge-legend__swatch--${kind}`, 'aria-hidden': 'true' }), text);
  const legend = el('div', { class: 'nudge-legend', hidden: true, 'aria-live': 'polite' },
    legendItem('blue', 'Bleu : une case que tu peux trouver maintenant'),
    legendItem('run', 'Grisé : la ligne, colonne ou carré où son chiffre ne peut aller que dans la case bleue'));
  const nudgeBtn = el('button', { type: 'button', class: 'btn btn--outline', onclick: () => {
    if (grid.isDone() || !cellsLeft()) return;
    const h = nextLogicalCell(correctValues());
    if (!h) return;
    api.useHint?.(nudgeCost);
    hintTarget = h.target;
    grid.select(...h.target);
    grid.setMarks({ run: h.unit ?? [] });
    hintNote.textContent = h.unit ? '' : 'Un seul chiffre convient encore dans la case bleue.';
    legend.hidden = false;
    legend.querySelector('[data-kind=run]').hidden = !h.unit;
  } });
  function drawNudge() {
    const paid = api.hintIsPaid?.() ?? false;
    nudgeBtn.hidden = !solution || grid.isDone() || !cellsLeft();
    checkBtn.hidden = !solution || grid.isDone();
    nudgeBtn.textContent = `Un coup de pouce ? · ${paid ? `−${formatChf(nudgeCost)}` : 'gratuit'}`;
    if (!hintTarget) legend.hidden = true;
  }

  // "Check my grid": counts only, never which cells (the "Show my mistakes" hint does that).
  const checkBtn = el('button', { type: 'button', class: 'btn btn--primary', onclick: () => {
    if (grid.isDone() || !solution) return;
    if (!hintTarget) { grid.setMarks({}); hintNote.textContent = ''; }
    let wrong = 0, empty = 0;
    grid.values().forEach((row, r) => row.forEach((v, c) => {
      if (rows[r][c] !== '.') return;
      if (!v) empty++;
      else if (v !== want(r, c)) wrong++;
    }));
    const total = rows.join('').split('').filter((ch) => ch === '.').length;
    if (empty === total) feedback.info(`Rien de rempli pour l’instant : ${total} cases à faire.`);
    else if (!wrong) feedback.ok(`Tout ce que tu as rempli est juste. Encore ${empty} case${empty > 1 ? 's' : ''}.`);
    else feedback.no(`${wrong} chiffre${wrong > 1 ? 's ne sont' : ' n’est'} pas encore juste${wrong > 1 ? 's' : ''}${empty ? `, et ${empty} case${empty > 1 ? 's sont' : ' est'} encore vide${empty > 1 ? 's' : ''}` : ''}. Continue !`);
  } }, 'Vérifier ma grille');
  container.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target.closest('.numgrid') || !/^(BUTTON|A|INPUT|TEXTAREA)$/.test(e.target.tagName))) { e.preventDefault(); checkBtn.click(); }
  });

  if (solution) api.setExtraHint?.([{
    label: 'Montrer mes erreurs',
    // Always offered until the grid is solved, mistakes or not, so the button itself never gives a mistake away.
    available: () => !grid.isDone(),
    run: () => {
      const wrong = wrongCells();
      const filled = grid.values().some((row, r) => row.some((v, c) => v && rows[r][c] === '.'));
      hintTarget = null;
      legend.hidden = true;
      grid.setMarks({ wrong });
      hintNote.textContent = wrong.length ? `${wrong.length} chiffre${wrong.length > 1 ? 's sont faux' : ' est faux'} (hachures rouges).`
        : filled ? 'Aucune erreur : chaque chiffre rempli est juste.' : 'Aucune erreur : tu n’as encore rien rempli.';
    },
  }]);

  container.append(el('div', { class: 'yakazu sudoku' },
    el('div', { class: 'rules-box' },
      el('p', {}, el('strong', {}, 'Comment jouer : '), 'remplis la grille pour que chaque ligne, chaque colonne et chaque carré 3×3 contienne les chiffres 1 à 9 une seule fois.'),
      el('p', { class: 'small' }, 'Touche une case, puis un chiffre (ou tape-le). ✎ Notes permet de noter des candidats au crayon. Deux chiffres identiques dans une ligne, colonne ou carré deviennent rouges. Vérifier ma grille (ou Entrée) dit combien sont faux, pas lesquels.')),
    timerSlot,
    grid.node,
    el('div', { class: 'yakazu__actions' }, checkBtn, nudgeBtn),
    legend,
    hintNote,
    feedback.node,
    hintSlot));
  api.placeHints?.(hintSlot);
  api.placeTimer?.(timerSlot);
  drawNudge();
  if (api.isSolved() && grid.isDone()) feedback.info('Déjà résolue. Voici la grille terminée.');
}

export function validate(puzzle) {
  const rows = puzzle.payload?.grid;
  if (!Array.isArray(rows) || rows.length !== 9 || rows.some((r) => !/^[.1-9]{9}$/.test(r))) return ['payload.grid needs 9 rows of 9 characters (. or 1–9)'];
  const errors = [];
  const n = countSolutions(rows, 2).count;
  if (n !== 1) errors.push(n === 0 ? 'the grid has no solution' : 'the grid has more than one solution');
  if (!puzzle.payload?.solution) errors.push('payload.solution is missing');
  return errors;
}
