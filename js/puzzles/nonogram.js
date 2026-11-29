// Nonogram (picture logic puzzle): fill squares so every row and column shows its runs of filled squares, in
// order, with at least one empty square between runs. Solved when every line matches; the hidden picture then
// appears in colour. Layout follows Door14-HiddenPicture-design-spec.
// payload: {
//   "picture": "…",       // obfuscated rows joined by '/': '.' empty, a letter = filled, coloured by "palette"
//   "palette": { "g": "#2F5A43", … },
//   "name": "a Christmas tree"   // optional, shown in the solved banner
// }
// The clues are worked out from the picture. Encode a picture with: node scripts/nonogram.js --day N "<rows>"

import { el, formatDuration, titleNodes } from '../ui.js';
import { deobfuscate } from '../answers.js';
import { cluesOf, runs, sameRuns, matchesClues, countSolutions, solveByLines, isComplete } from '../nonogram-core.js';

export const SOLUTION_KEY = 'nonogram';
const NS = 'http://www.w3.org/2000/svg';
const icon = (paths, cls = 'sl-icon') => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  for (const d of [paths].flat()) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
};
const ICONS = {
  fill: 'M6 6h12v12H6z',
  cross: ['M6 6l12 12', 'M18 6L6 18'],
  undo: ['M9 14L4 9l5-5', 'M4 9h11a5 5 0 0 1 0 10h-3'],
};
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const STATE = ['vide', 'remplie', 'marquée vide'];

export function picture(payload) {
  return deobfuscate(payload.picture, SOLUTION_KEY).split('/');
}

// "3 1" and a tiny drawn row: ■■■ □ ■ □ □
function example() {
  return el('div', { class: 'ng-example', 'aria-label': 'Exemple : 3 1 veut dire trois cases remplies, un trou, puis une' },
    el('span', { class: 'ng-ex' }, '3 1'),
    el('span', { class: 'ng-mini', 'aria-hidden': 'true' }, ...[1, 1, 1, 0, 1, 0, 0].map((v) => el('i', { class: v ? 'is-on' : '' }))));
}

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const pic = picture(p);
  const R = pic.length, C = pic[0].length;
  const { rows: rowClues, cols: colClues } = cluesOf(pic);
  const want = pic.map((row) => [...row].map((ch) => (ch === '.' ? 0 : 1)));
  const blank = () => Array.from({ length: R }, () => new Array(C).fill(0));
  const lineCount = R + C;

  // Draft: { cells: [[0 empty | 1 filled | 2 crossed]], spent: ms }
  const saved = api.loadDraft();
  const solvedNow = api.isSolved() && !(saved && saved.cells);
  const s = saved && Array.isArray(saved.cells) ? saved : { cells: solvedNow ? want.map((r) => [...r]) : blank(), spent: 0 };
  let done = matchesClues(rowClues, colClues, s.cells);
  let mode = 'fill';
  let history = [];
  let wrongMarks = new Set();
  let note = null;
  let cur = null;           // [r, c] of the last tapped square: its row, column and clues are highlighted

  // ── Card header: size · progress · timer ──
  const progressFill = el('span', { class: 'ng-progress__fill' });
  const progressText = el('span', { class: 'ng-progress__text' });
  const timerSlot = el('div', { class: 'cd-task__meta sl-timer' });
  const body = el('div', { class: 'sl-body ng-body' });
  const card = el('section', { class: 'cd-card sl-card' },
    el('div', { class: 'sl-top ng-top' },
      el('div', { class: 'ng-top__left' },
        el('span', { class: 'ng-size' }, `${C} × ${R} · une image cachée`),
        el('div', { class: 'ng-progress' },
          el('span', { class: 'ng-progress__track', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': lineCount, 'aria-label': 'Lignes complètes' }, progressFill),
          progressText)),
      timerSlot),
    body);
  const howCard = el('section', { class: 'cd-panel ng-how' },
    el('h3', { class: 'cd-panel__title' }, 'Comment lire les chiffres'),
    el('p', {}, 'Chaque chiffre est une suite de cases remplies dans cette ligne ou colonne, dans l’ordre, avec au moins une case vide entre deux suites.'),
    example(),
    el('p', { class: 'ng-how__small' }, 'Fais glisser ton doigt pour marquer toute une série.'));
  const hintSlot = el('div', { class: 'cd-panel ng-hintcard' });
  const root = el('div', { class: 'cd sl ng' }, card, howCard, hintSlot);
  container.append(root);
  api.placeTimer?.(timerSlot);
  api.placeHints?.(hintSlot, { card: true, meta: 'Un indice coûte {price}', reveal: 'Voir un indice' });
  api.ownsReward?.();
  const save = () => api.saveDraft(s);
  const tick = setInterval(() => {
    if (!root.isConnected) { clearInterval(tick); return; }
    if (document.visibilityState !== 'hidden' && !done) s.spent = (s.spent ?? 0) + 1000;
  }, 1000);

  // Repeatable paid hint: marks filled squares that should be empty, and crosses on squares that should be filled.
  const mistakes = () => {
    const out = [];
    s.cells.forEach((row, r) => row.forEach((v, c) => { if ((v === 1 && !want[r][c]) || (v === 2 && want[r][c])) out.push(`${r},${c}`); }));
    return out;
  };
  api.setExtraHint?.([{
    label: 'Montrer mes erreurs',
    // Offered once the grid has any mark, mistakes or not, so the button itself never gives a mistake away.
    available: () => !done && s.cells.some((row) => row.some((v) => v)),
    run: () => {
      const m = mistakes();
      wrongMarks = new Set(m);
      note = m.length ? `${m.length} case${m.length > 1 ? 's sont fausses : elles sont' : ' est fausse : elle est'} entourée${m.length > 1 ? 's' : ''} de rouge.`
        : 'Aucune erreur pour l’instant : chaque case marquée est juste.';
      draw();
    },
  }]);

  // ── Grid: one CSS grid holding the clues and the squares ──
  const board = el('div', { class: 'ng-board', role: 'grid', 'aria-label': `Grille image, ${R} lignes sur ${C} colonnes`, style: `--cols:${C};--rows:${R}` });
  board.append(el('div', { class: 'ng-corner', 'aria-hidden': 'true' }));
  const colClueEls = colClues.map((cl, c) => board.appendChild(el('div', { class: 'ng-clue ng-clue--col', 'aria-label': `Colonne ${c + 1} : ${cl.join(' ') || '0'}` },
    ...(cl.length ? cl : [0]).map((n) => el('span', {}, n)))));
  const rowClueEls = [];
  const cellEls = [];
  for (let r = 0; r < R; r++) {
    rowClueEls.push(board.appendChild(el('div', { class: 'ng-clue ng-clue--row', 'aria-label': `Ligne ${r + 1} : ${rowClues[r].join(' ') || '0'}` },
      ...(rowClues[r].length ? rowClues[r] : [0]).map((n) => el('span', {}, n)))));
    cellEls.push([]);
    for (let c = 0; c < C; c++) {
      const cls = ['ng-cell'];
      if (c === C - 1) cls.push('is-last-c');
      if (r === R - 1) cls.push('is-last-r');
      if (c % 5 === 4 && c < C - 1) cls.push('is-five-r');
      if (r % 5 === 4 && r < R - 1) cls.push('is-five-b');
      if (r === 0) cls.push('is-first-r');
      if (c === 0) cls.push('is-first-c');
      cellEls[r].push(board.appendChild(el('button', { type: 'button', class: cls.join(' '), 'data-r': r, 'data-c': c, role: 'gridcell', tabindex: r === 0 && c === 0 ? '0' : '-1' })));
    }
  }
  [[0, 0, 'tl'], [0, C - 1, 'tr'], [R - 1, 0, 'bl'], [R - 1, C - 1, 'br']].forEach(([r, c, k]) => cellEls[r][c].classList.add(`is-${k}`));

  // Tap or slide. A slide stays on the row or column it started in, and repeats what the first tap did.
  let drag = null;
  const cellAt = (ev) => {
    const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.ng-cell');
    return t && board.contains(t) ? [Number(t.dataset.r), Number(t.dataset.c)] : null;
  };
  const set = (r, c, v) => {
    if (s.cells[r][c] === v) return;
    history.push([r, c, s.cells[r][c]]);
    s.cells[r][c] = v;
  };
  const mark = (r, c, kind) => {           // kind 1 = fill, 2 = empty: toggles like a tap
    const value = s.cells[r][c] === kind ? 0 : kind;
    set(r, c, value);
    return value;
  };
  board.addEventListener('pointerdown', (ev) => {
    if (done || ev.button > 0) return;
    const at = cellAt(ev);
    if (!at) return;
    ev.preventDefault();
    const [r, c] = at;
    const value = mark(r, c, ev.shiftKey || mode === 'cross' ? 2 : 1);
    drag = { r, c, value, axis: null, step: history.length - 1 };
    cur = [r, c];
    changed();
  });
  board.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const at = cellAt(ev);
    if (!at) return;
    let [r, c] = at;
    if (r === drag.r && c === drag.c && !drag.axis) return;
    drag.axis ??= r === drag.r ? 'row' : c === drag.c ? 'col' : Math.abs(c - drag.c) >= Math.abs(r - drag.r) ? 'row' : 'col';
    if (drag.axis === 'row') r = drag.r; else c = drag.c;
    // Every square between the start and here (fast slides can skip squares).
    const [a, b] = drag.axis === 'row' ? [Math.min(c, drag.c), Math.max(c, drag.c)] : [Math.min(r, drag.r), Math.max(r, drag.r)];
    for (let k = a; k <= b; k++) { const rr = drag.axis === 'row' ? r : k, cc = drag.axis === 'row' ? k : c; if (s.cells[rr][cc] !== 1 || drag.value !== 2) set(rr, cc, drag.value); }
    cur = [r, c];
    changed();
  });
  const end = () => {
    if (drag && history.length > Math.max(0, drag.step)) history.push({ group: Math.max(0, drag.step) });
    drag = null;
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  board.addEventListener('contextmenu', (ev) => ev.preventDefault());
  // Keyboard: arrows move, Space fills, X marks empty.
  board.addEventListener('keydown', (ev) => {
    const t = ev.target.closest?.('.ng-cell');
    if (!t || done) return;
    const r = Number(t.dataset.r), c = Number(t.dataset.c);
    const dirs = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (dirs[ev.key]) {
      ev.preventDefault();
      const nr = Math.min(R - 1, Math.max(0, r + dirs[ev.key][0])), nc = Math.min(C - 1, Math.max(0, c + dirs[ev.key][1]));
      t.setAttribute('tabindex', '-1');
      cellEls[nr][nc].setAttribute('tabindex', '0');
      cellEls[nr][nc].focus();
      cur = [nr, nc]; draw();
    } else if (ev.key === ' ' || ev.key === 'Enter' || ev.key.toLowerCase() === 'x') {
      ev.preventDefault();
      const value = mark(r, c, ev.key.toLowerCase() === 'x' ? 2 : 1);
      history.push({ group: history.length - 1 });
      void value;
      cur = [r, c];
      changed();
    }
  });

  // ── Tools ──
  const modeBtn = (value, ic, text) => el('button', {
    type: 'button', role: 'radio', class: `sl-mode__btn sl-mode__btn--${value === 'fill' ? 'line' : 'cross'}`, 'aria-checked': String(mode === value), 'data-mode': value,
    onclick: () => { mode = value; modes.querySelectorAll('[role=radio]').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.mode === mode))); },
  }, icon(ic, `sl-icon${value === 'fill' ? ' ng-icon--fill' : ''}`), text);
  const modes = el('div', { class: 'sl-mode', role: 'radiogroup', 'aria-label': 'Toucher marque' }, modeBtn('fill', ICONS.fill, 'Remplir'), modeBtn('cross', ICONS.cross, 'Vide'));
  const marked = () => s.cells.flat().filter(Boolean).length;
  const undoBtn = el('button', { type: 'button', class: 'sl-pill ng-pill', onclick: () => {
    if (done || !history.length) return;
    const top = history[history.length - 1];
    // A slide is undone in one go.
    if (top && top.group != null) { history.pop(); const stop = top.group; while (history.length > stop) { const [r, c, v] = history.pop(); s.cells[r][c] = v; } }
    else { const [r, c, v] = history.pop(); s.cells[r][c] = v; }
    changed();
  } }, icon(ICONS.undo), 'Annuler');
  let clearArmed = 0;
  const clearBtn = el('button', { type: 'button', class: 'sl-pill ng-pill', onclick: () => {
    if (done || !marked()) return;
    if (marked() > 5 && Date.now() > clearArmed) {
      clearArmed = Date.now() + 3000;
      clearBtn.textContent = 'Touche encore pour effacer'; clearBtn.classList.add('is-armed');
      setTimeout(() => { clearBtn.textContent = 'Effacer la grille'; clearBtn.classList.remove('is-armed'); }, 3000);
      return;
    }
    history = []; s.cells = blank(); cur = null; changed();
  } }, 'Effacer la grille');
  const noteEl = el('p', { class: 'sl-note', role: 'status', 'aria-live': 'polite' });
  const win = el('div', { class: 'cd-win sl-win ng-win', role: 'status' });
  const legendRow = (sw, long, short) => el('li', {}, sw, el('span', { class: 'sl-legend__long' }, long), el('span', { class: 'sl-legend__short' }, short));
  const tools = el('div', { class: 'ng-side' },
    el('div', { class: 'ng-head' },
      el('span', { class: 'cd-eyebrow' }, 'Logique en images'),
      el('h3', { class: 'sl-head__title ng-title' }, titleNodes('Que montre *l’image ?*'))),
    el('div', { class: 'ng-rules' },
      el('p', {}, 'Chaque chiffre est une suite de cases remplies dans cette ligne ou colonne, dans l’ordre, avec au moins une case vide entre deux suites.'),
      example(),
      el('p', { class: 'ng-rules__small' }, 'Trois d’affilée, un trou, puis une. Les trous peuvent être plus longs.')),
    el('div', { class: 'sl-mode-wrap ng-modes' },
      el('span', { class: 'sl-label' }, 'Toucher marque'), modes,
      el('p', { class: 'sl-shortcut' }, 'Glisse pour marquer toute une série. Raccourci : maintiens Maj pour ×.')),
    el('div', { class: 'sl-actions ng-actions' }, undoBtn, clearBtn),
    noteEl,
    el('div', { class: 'sl-legend ng-legend' },
      el('span', { class: 'cd-eyebrow sl-legend__title' }, 'La grille t’aide'),
      el('ul', {},
        legendRow(el('span', { class: 'sl-sw sl-sw--met' }, '3'), 'Vert : cette ligne correspond à ses chiffres', 'Ligne complète'),
        legendRow(el('span', { class: 'sl-sw ng-sw--cur' }, '6'), 'Or : la ligne et la colonne où tu es', 'Ta ligne et ta colonne'))));
  body.replaceChildren(el('div', { class: 'ng-play' }, el('div', { class: 'ng-gridwrap' }, board), tools), win);

  function changed() {
    wrongMarks = new Set(); note = null;
    if (!done && matchesClues(rowClues, colClues, s.cells)) {
      done = true;
      s.cells = s.cells.map((row) => row.map((v) => (v === 1 ? 1 : 0)));
      history = []; cur = null;
      save();
      api.onSolved();     // first, so the banner below can offer "Collect your reward"
      draw(true);
      return;
    }
    save(); draw();
    api.refreshHints?.();
  }

  function draw(reveal = false) {
    const order = new Map();
    s.cells.forEach((row, r) => row.forEach((v, c) => { if (v === 1) order.set(`${r},${c}`, order.size); }));
    const rowDone = rowClues.map((cl, r) => sameRuns(runs(s.cells[r]), cl));
    const colDone = colClues.map((cl, c) => sameRuns(runs(s.cells.map((row) => row[c])), cl));
    s.cells.forEach((row, r) => row.forEach((v, c) => {
      const e = cellEls[r][c];
      e.classList.toggle('is-filled', v === 1);
      e.classList.toggle('is-crossed', v === 2);
      e.classList.toggle('is-wrong', wrongMarks.has(`${r},${c}`));
      e.classList.toggle('is-line', !!cur && !done && (cur[0] === r || cur[1] === c));
      e.classList.toggle('is-cur', !!cur && !done && cur[0] === r && cur[1] === c);
      e.style.setProperty('--tile', done && v === 1 ? (p.palette?.[pic[r][c]] ?? '') : '');
      // Reveal: each tile takes its colour 40 ms after the previous one, row by row (the fill itself isn't delayed).
      e.style.transitionDelay = done && reveal && !reduced() && v === 1 ? `0ms, ${order.get(`${r},${c}`) * 40}ms` : '';
      e.setAttribute('aria-label', `Ligne ${r + 1}, colonne ${c + 1}, ${STATE[v] ?? 'vide'}`);
    }));
    rowClueEls.forEach((e, r) => { e.classList.toggle('is-done', rowDone[r]); e.classList.toggle('is-cur', !!cur && !done && cur[0] === r); });
    colClueEls.forEach((e, c) => { e.classList.toggle('is-done', colDone[c]); e.classList.toggle('is-cur', !!cur && !done && cur[1] === c); });
    const complete = rowDone.filter(Boolean).length + colDone.filter(Boolean).length;
    progressFill.style.width = `${(complete / lineCount) * 100}%`;
    progressFill.parentElement.setAttribute('aria-valuenow', complete);
    progressText.textContent = `${complete} lignes sur ${lineCount}`;
    board.classList.toggle('is-done', done);
    noteEl.textContent = note ?? ''; noteEl.hidden = !note;
    undoBtn.disabled = done || !history.length;
    clearBtn.disabled = done || !marked();
    modes.querySelectorAll('button').forEach((b) => { b.disabled = done; });
    hintSlot.hidden = done;
    win.hidden = !done;
    if (done) {
      win.replaceChildren(...[
        el('div', {},
          el('span', { class: 'cd-win__eyebrow' }, `Image trouvée${s.spent ? ` en ${formatDuration(s.spent)}` : ''}`),
          el('p', { class: 'cd-win__title' }, p.name ? `C’est ${p.name}.` : 'Joliment dessiné.')),
        api.hasCelebration?.() ? el('button', { type: 'button', class: 'cd-win__btn', onclick: (ev) => { api.celebrate?.(); ev.currentTarget.remove(); } }, 'Récupérer ta récompense') : null,
      ].filter(Boolean));
    }
  }
  draw();
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  if (!p.picture) return ['payload.picture is missing'];
  let pic;
  try { pic = picture(p); } catch { return ['payload.picture does not decode']; }
  if (!pic.length || pic.some((r) => r.length !== pic[0].length)) return ['picture rows must all have the same length'];
  const { rows, cols } = cluesOf(pic);
  const errors = [];
  const n = countSolutions(rows, cols, 2);
  if (n !== 1) errors.push(n === 0 ? 'the picture has no solution (?)' : 'the clues allow more than one picture');
  else if (!isComplete(solveByLines(rows, cols))) errors.push('the picture can’t be solved line by line (needs guessing)');
  const letters = new Set(pic.join('').replace(/\./g, ''));
  for (const ch of letters) if (!p.palette?.[ch]) errors.push(`palette has no colour for "${ch}"`);
  return errors;
}
