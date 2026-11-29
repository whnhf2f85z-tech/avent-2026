// Yakazu: fill the white cells so that every run of N white cells (across or down) holds 1…N once each.
// Solved by playing (the grid has exactly one solution). Generate grids with scripts/generate-yakazu.js.
// payload: {
//   "grid": ["....#..2", …],      // '#' black, '.' empty, digit = given
//   "solution": "…"              // obfuscated full grid, used only for the "reveal a cell" hint
// }

import { CONFIG } from '../../config.js';
import { el } from '../ui.js';
import { formatChf } from '../credit.js';
import { deobfuscate } from '../answers.js';
import { conflicts, countSolutions, isComplete, nextLogicalCell, runsOf } from '../yakazu-core.js';
import { numberGrid } from './numgrid.js';
import { feedbackLine } from './common.js';
import { guide, replayButton } from './guide.js';
import * as store from '../storage.js';

export const SOLUTION_KEY = 'yakazu';

// A guided 3 × 3 example comes first when the content file sets "example": true (once per device; it can be
// replayed from the button above the real grid).
export function render(container, puzzle, api) {
  const flag = `guide-${api.day}`;
  const start = () => { container.replaceChildren(); renderReal(container, puzzle, api, puzzle.payload?.example ? runGuide : null); };
  const runGuide = () => guide(container, exampleOptions(() => { store.setFlag(flag); start(); }));
  if (puzzle.payload?.example && !store.getFlag(flag) && !api.isSolved()) runGuide(); else start();
}

// The example: . . #   Row 2 and column 2 are runs of 3 (1, 2, 3); the others are runs of 2 (1, 2).
//              . . .
//              # . .
const EX_ROWS = ['1.#', '...', '#..'];
function exampleBoard() {
  const cells = {};
  const node = el('div', { class: 'gx gx--yakazu', role: 'grid', 'aria-label': 'Grille d’exemple, 3 sur 3' },
    ...EX_ROWS.flatMap((row, r) => [...row].map((ch, c) => {
      const id = `${r},${c}`;
      const cell = el('span', { class: `gx__cell${ch === '#' ? ' is-black' : ch !== '.' ? ' is-given' : ''}`, role: 'gridcell' }, ch === '#' || ch === '.' ? '' : ch);
      cells[id] = cell;
      return cell;
    })));
  return {
    node,
    set: (id, v) => { cells[id].textContent = String(v); cells[id].classList.add('is-filled'); },
    mark: ({ target, partner = [], cross = [] }) => {
      for (const [id, cell] of Object.entries(cells)) {
        cell.classList.toggle('is-target', id === target);
        cell.classList.toggle('is-partner', partner.includes(id));
        cell.classList.toggle('is-cross', cross.includes(id));
      }
    },
  };
}
function exampleOptions(onDone) {
  return {
    title: el('span', {}, 'Un exemple tout ', el('em', {}, 'simple')),
    intro: ['Chaque série de cases blanches, en ligne ou en colonne, contient les chiffres de 1 jusqu’à sa longueur, une fois chacun : une série de 2 cases contient 1 et 2, une série de 3 contient 1, 2 et 3. Les cases noires coupent les séries.',
      'Ici, la ligne du milieu et la colonne du milieu sont des séries de 3. Toutes les autres sont des séries de 2.'],
    board: exampleBoard(),
    keys: [1, 2, 3].map((v) => ({ value: v, label: String(v) })),
    steps: [
      { cell: '1,1', value: 3, cross: ['1,0', '1,2'], text: 'La ligne du milieu a 3 cases : il lui faut un 3. Mais ses cases de gauche et de droite sont aussi dans des colonnes de 2 cases, qui ne contiennent que 1 et 2. Le 3 ne peut donc aller qu’au centre.' },
      { cell: '0,1', value: 2, cross: ['0,0'], text: 'La ligne du haut est une série de 2 : elle contient 1 et 2. Le 1 est déjà là, donc ici c’est 2.' },
      { cell: '1,0', value: 2, cross: ['0,0'], text: 'La colonne de gauche est aussi une série de 2. Avec le 1 en haut, il manque le 2.' },
      { cell: '1,2', value: 1, cross: ['1,0', '1,1'], text: 'Retour à la ligne du milieu : 2 et 3 sont déjà pris. Il reste le 1.' },
      { cell: '2,2', value: 2, cross: ['1,2'], text: 'La colonne de droite est une série de 2. Le 1 est juste au-dessus, donc ici c’est 2.' },
      { cell: '2,1', value: 1, cross: ['2,2', '0,1', '1,1'], text: 'Dernière case : la ligne du bas a besoin de 1 et 2, et le 2 est pris. C’est 1. Vérifie la colonne du milieu : 2, 3, 1, chacun une fois.' },
    ],
    outro: 'Bravo, c’est toute la méthode : regarde la longueur de chaque série et où ses chiffres peuvent aller. La vraie grille est plus grande, mais elle se résout de la même façon, sans jamais deviner.',
    onDone,
  };
}

function renderReal(container, puzzle, api, replay) {
  const p = puzzle.payload ?? {};
  const rows = p.grid;
  const feedback = feedbackLine();
  const longest = Math.max(...runsOf(rows).runs.map((run) => run.length));
  const solution = p.solution ? deobfuscate(p.solution, SOLUTION_KEY).split('/') : null;
  const draft = api.loadDraft();
  const hintNote = el('p', { class: 'yakazu__hint', 'aria-live': 'polite' });
  const timerSlot = el('div', { class: 'timer-slot' });
  const hintSlot = el('div', { class: 'hint-slot' });

  const grid = numberGrid({
    rows,
    values: api.isSolved() && !draft ? solution?.map((row) => [...row].map((ch) => (ch === '#' ? 0 : Number(ch)))) : draft?.values,
    notes: draft?.notes,
    maxDigit: longest,
    conflictsOf: (values) => conflicts(rows, values),
    isDone: (values) => isComplete(rows, values),
    onChange: (state) => {
      api.saveDraft(state);
      // Once the hinted cell is filled, its highlights go away.
      if (hintTarget && state.values[hintTarget[0]][hintTarget[1]]) { hintTarget = null; grid.setMarks({}); hintNote.textContent = ''; }
      drawNudge?.();
      api.refreshHints?.();
    },
    onDone: () => {
      feedback.ok('Chaque série est complète. Magnifiquement résolu !');
      api.saveDraft(null);
      setTimeout(() => api.onSolved(), 900);
    },
  });

  // Hints never show a value. 1) "Which cell can I work out now?": the next cell that follows by logic from
  // the correct numbers on the board, with the cells that justify it. 2) "Show my mistakes": marks wrong numbers.
  let hintTarget = null;
  const want = (r, c) => Number(solution[r][c]);
  const correctValues = () => grid.values().map((row, r) => row.map((v, c) => (rows[r][c] !== '#' && v === want(r, c) ? v : 0)));
  const wrongCells = () => {
    const out = [];
    grid.values().forEach((row, r) => row.forEach((v, c) => { if (v && rows[r][c] === '.' && v !== want(r, c)) out.push([r, c]); }));
    return out;
  };
  const cellsLeft = () => grid.values().some((row, r) => row.some((v, c) => rows[r][c] !== '#' && v !== want(r, c)));
  // "Need a nudge?" under the keypad: the cheap one-tap hint, with a legend for the colours it uses.
  const nudgeCost = CONFIG.workOutHintRappen ?? 5;
  const legendItem = (kind, text) => el('span', { class: 'nudge-legend__item', 'data-kind': kind },
    el('span', { class: `nudge-legend__swatch nudge-legend__swatch--${kind}`, 'aria-hidden': 'true' }), text);
  const legend = el('div', { class: 'nudge-legend', hidden: true, 'aria-live': 'polite' },
    legendItem('blue', 'Bleu : une case que tu peux trouver maintenant'),
    legendItem('run', 'Grisé : sa série, où un chiffre manquant ne peut aller que dans la case bleue'),
    legendItem('green', 'Vert : les chiffres qui éliminent les autres possibilités'));
  const nudgeBtn = el('button', { type: 'button', class: 'btn btn--outline', onclick: () => {
    if (grid.isDone() || !cellsLeft()) return;
    const h = nextLogicalCell(rows, correctValues());
    if (!h) return;
    api.useHint?.(nudgeCost);
    hintTarget = h.target;
    grid.select(...h.target);
    grid.setMarks({ clue: h.support, run: h.run ?? [] });
    hintNote.textContent = h.run ? '' : 'Un seul chiffre convient encore dans la case bleue.';
    legend.hidden = false;
    legend.querySelector('[data-kind=run]').hidden = !h.run;
    legend.querySelector('[data-kind=green]').hidden = !h.support.length;
    drawNudge();
  } });
  const drawNudge = () => {
    const paid = api.hintIsPaid?.() ?? false;
    nudgeBtn.hidden = !solution || grid.isDone() || !cellsLeft();
    nudgeBtn.textContent = `Un coup de pouce ? · ${paid ? `−${formatChf(nudgeCost)}` : 'gratuit'}`;
    if (!hintTarget) legend.hidden = true;
  };

  if (solution) api.setExtraHint?.([
    {
      label: 'Montrer mes erreurs',
      // Offered once any number is filled in, mistakes or not, so the button itself never gives a mistake away.
      available: () => !grid.isDone() && grid.values().some((row, r) => row.some((v, c) => v && rows[r][c] === '.')),
      run: () => {
        const wrong = wrongCells();
        hintTarget = null;
        grid.setMarks({ wrong });
        hintNote.textContent = wrong.length ? `${wrong.length} chiffre${wrong.length > 1 ? 's sont faux' : ' est faux'} (hachures rouges).`
        : 'Aucune erreur pour l’instant : chaque chiffre rempli est juste.';
      },
    },
  ]);

  container.append(el('div', { class: 'yakazu' },
    replay ? replayButton(replay) : null,
    el('div', { class: 'rules-box' },
      el('p', {}, el('strong', {}, 'Comment jouer : '), 'remplis chaque case blanche. Dans chaque série de cases blanches, horizontale ou verticale, une série de 2 cases contient 1 et 2, une série de 3 contient 1, 2 et 3, et ainsi de suite : chaque chiffre une fois.'),
      el('p', { class: 'small' }, 'Touche une case, puis un chiffre. ✎ Notes permet de noter des candidats au crayon. Les erreurs deviennent rouges.')),
    timerSlot,
    grid.node,
    el('div', { class: 'yakazu__actions' }, nudgeBtn),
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
  if (!Array.isArray(rows) || !rows.length) return ['payload.grid is missing'];
  const errors = [];
  if (rows.some((r) => r.length !== rows[0].length || /[^#.1-9]/.test(r))) errors.push('grid rows must all have the same length and only use # . 1–9');
  else {
    const n = countSolutions(rows, 2).count;
    if (n !== 1) errors.push(n === 0 ? 'the grid has no solution' : 'the grid has more than one solution');
  }
  if (!puzzle.payload?.solution) errors.push('payload.solution is missing (needed for the reveal-a-cell hint)');
  return errors;
}
