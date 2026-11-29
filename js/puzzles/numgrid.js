// Shared number-grid board (Yakazu, Sudoku): tap a cell, then a number on the keypad (or type it).
// Pencil notes, erase, undo, conflict highlighting, keyboard support. The rules live in the caller.
//
// numberGrid({
//   rows,            // ['#', '.', '1'…] strings: '#' black, '.' empty, digit = given
//   values, notes,   // saved state (2D arrays) or null
//   maxDigit,        // highest number on the keypad
//   boxes,           // optional: box size for thick borders (3 for Sudoku)
//   conflictsOf(values) → Set of "r,c",
//   isDone(values) → boolean,
//   onChange({ values, notes }), onDone()
// }) → { node, reveal(r, c, v), selected() }

import { el } from '../ui.js';

export function numberGrid(o) {
  const n = o.rows.length, m = o.rows[0].length;
  const given = (r, c) => /[1-9]/.test(o.rows[r][c]);
  const black = (r, c) => o.rows[r][c] === '#';
  const values = o.values ?? o.rows.map((row) => [...row].map((ch) => (/[1-9]/.test(ch) ? Number(ch) : 0)));
  const notes = o.notes ?? o.rows.map((row) => [...row].map(() => []));
  const history = [];
  let sel = null;
  let marks = { clue: new Set(), run: new Set(), wrong: new Set() };   // hint highlights, keys "r,c"
  let noteMode = false;
  let done = false;

  const board = el('div', { class: `numgrid${o.boxes ? ' numgrid--boxes' : ''}`, role: 'grid', tabindex: '0' });
  // Cells sit on even grid tracks; the odd tracks between them are the lines (see layout()).
  const place = (node, r, c) => { node.style.gridRow = String(2 * r + 2); node.style.gridColumn = String(2 * c + 2); return node; };
  const cells = o.rows.map((row, r) => [...row].map((ch, c) => {
    if (black(r, c)) return board.appendChild(place(el('div', { class: 'numgrid__cell is-black', 'aria-hidden': 'true' }), r, c));
    const cell = el('button', {
      type: 'button', class: `numgrid__cell${given(r, c) ? ' is-given' : ''}`, role: 'gridcell',
      'data-r': r, 'data-c': c, onclick: () => select(r, c),
    });
    return board.appendChild(place(cell, r, c));
  }));
  // Thick lines: the frame, plus box borders for Sudoku. Drawn on top of everything else.
  const thickAt = (k, size) => k === 0 || k === size || (o.boxes && k % o.boxes === 0);
  for (let k = 0; k <= m; k++) if (thickAt(k, m)) board.append(el('span', { class: 'numgrid__line', 'aria-hidden': 'true', style: `grid-column:${2 * k + 1};grid-row:1 / -1` }));
  for (let k = 0; k <= n; k++) if (thickAt(k, n)) board.append(el('span', { class: 'numgrid__line', 'aria-hidden': 'true', style: `grid-row:${2 * k + 1};grid-column:1 / -1` }));

  // Size everything in whole device pixels, so every thin line is equally thin and every cell the same size
  // (fractional sizes made some lines look thicker than others on phones).
  function layout(avail) {
    if (!avail) return;
    const dpr = window.devicePixelRatio || 1;
    const thin = Math.max(1, Math.round(dpr * 0.75));
    const thick = Math.max(2, Math.round(dpr * 2));
    const tracks = (size, cellPx) => Array.from({ length: 2 * size + 1 }, (_, i) => (i % 2 ? cellPx : thickAt(i / 2, size) ? thick : thin));
    const linesW = tracks(m, 0).reduce((a, b) => a + b, 0);
    const cellPx = Math.floor((avail * dpr - linesW) / m);
    const css = (list) => list.map((d) => `${d / dpr}px`).join(' ');
    board.style.gridTemplateColumns = css(tracks(m, cellPx));
    board.style.gridTemplateRows = css(tracks(n, cellPx));
    board.style.width = `${(linesW + cellPx * m) / dpr}px`;
    board.style.setProperty('--thin', `${thin / dpr}px`);
    board.style.setProperty('--cell', `${cellPx / dpr}px`);
  }

  const noteBtn = el('button', { type: 'button', class: 'btn btn--outline numgrid__tool', 'aria-pressed': 'false', onclick: () => { noteMode = !noteMode; draw(); } }, '✎ Notes');
  const keys = Array.from({ length: o.maxDigit }, (_, i) => el('button', { type: 'button', class: 'numgrid__key', onclick: () => input(i + 1) }, i + 1));
  const pad = el('div', { class: 'numgrid__pad' },
    el('div', { class: 'numgrid__keys', style: `--keys:${Math.min(o.maxDigit, 9)}` }, keys),
    el('div', { class: 'numgrid__tools' },
      noteBtn,
      el('button', { type: 'button', class: 'btn btn--outline numgrid__tool', onclick: () => input(0) }, '⌫ Effacer'),
      el('button', { type: 'button', class: 'btn btn--outline numgrid__tool', onclick: undo }, '↶ Annuler')));

  function select(r, c) { if (done) return; sel = [r, c]; draw(); }

  function snapshot() { return { values: values.map((row) => [...row]), notes: notes.map((row) => row.map((x) => [...x])) }; }
  function restore(s) { s.values.forEach((row, r) => { values[r] = row; }); s.notes.forEach((row, r) => { notes[r] = row; }); }

  function input(v) {
    if (done || !sel) return;
    const [r, c] = sel;
    if (given(r, c)) return;
    history.push(snapshot());
    if (history.length > 200) history.shift();
    marks.wrong.delete(`${r},${c}`);
    if (v === 0) { values[r][c] = 0; notes[r][c] = []; }
    else if (noteMode && !values[r][c]) {
      const set = new Set(notes[r][c]);
      if (set.has(v)) set.delete(v); else set.add(v);
      notes[r][c] = [...set].sort();
    } else {
      values[r][c] = values[r][c] === v ? 0 : v;
      notes[r][c] = [];
    }
    changed();
  }

  function undo() {
    if (done || !history.length) return;
    restore(history.pop());
    changed();
  }

  function changed() {
    o.onChange?.({ values, notes });
    draw();
    if (o.isDone(values)) { done = true; sel = null; draw(); board.classList.add('is-done'); o.onDone?.(); }
  }

  function draw() {
    const bad = o.conflictsOf(values);
    const [sr, sc] = sel ?? [-1, -1];
    const selVal = sel ? values[sr][sc] : 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < m; c++) {
      if (black(r, c)) continue;
      const cell = cells[r][c];
      const v = values[r][c];
      cell.classList.toggle('is-selected', r === sr && c === sc);
      cell.classList.toggle('is-peer', !!sel && (r === sr || c === sc) && !(r === sr && c === sc));
      cell.classList.toggle('is-same', !!selVal && v === selVal);
      cell.classList.toggle('is-bad', bad.has(`${r},${c}`));
      cell.classList.toggle('is-clue', marks.clue.has(`${r},${c}`));
      cell.classList.toggle('is-hint-run', marks.run.has(`${r},${c}`));
      cell.classList.toggle('is-wrong', marks.wrong.has(`${r},${c}`));
      if (v) cell.replaceChildren(String(v));
      else cell.replaceChildren(...(notes[r][c].length
        ? [el('span', { class: 'numgrid__notes' }, Array.from({ length: Math.min(o.maxDigit, 9) }, (_, i) => el('span', {}, notes[r][c].includes(i + 1) ? i + 1 : '')))]
        : []));
      cell.setAttribute('aria-label', `Ligne ${r + 1}, colonne ${c + 1} : ${v || 'vide'}${given(r, c) ? ' (donné)' : ''}`);
    }
    noteBtn.setAttribute('aria-pressed', String(noteMode));
    noteBtn.classList.toggle('is-on', noteMode);
    pad.classList.toggle('is-disabled', done);
  }

  // Keyboard: digits, Backspace/Delete, arrows.
  board.addEventListener('keydown', (e) => {
    if (/^[1-9]$/.test(e.key) && Number(e.key) <= o.maxDigit) { input(Number(e.key)); e.preventDefault(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') { input(0); e.preventDefault(); return; }
    if (e.key === 'n') { noteMode = !noteMode; draw(); return; }
    const move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!move) return;
    e.preventDefault();
    let [r, c] = sel ?? [0, -1];
    for (let k = 0; k < n * m; k++) {
      r = (r + move[0] + n) % n; c = (c + move[1] + m) % m;
      if (!black(r, c)) break;
    }
    select(r, c);
  });

  draw();
  if (o.isDone(values)) { done = true; board.classList.add('is-done'); }

  const wrap = el('div', { class: 'numgrid-wrap' }, board, pad);
  if (typeof ResizeObserver !== 'undefined') {
    let last = 0;
    new ResizeObserver(([entry]) => {
      const w = Math.floor(entry.contentRect.width);
      if (w !== last) { last = w; layout(w); }
    }).observe(wrap);
  }

  return {
    node: wrap,
    selected: () => sel,
    isDone: () => done,
    /** Fill a cell with its correct value (paid hint). */
    reveal(r, c, v) {
      if (done) return;
      history.push(snapshot());
      values[r][c] = v; notes[r][c] = [];
      cells[r][c].classList.add('is-revealed');
      changed();
    },
    values: () => values,
    /** Hint highlights: { clue, run, wrong } as arrays of [r, c]; missing keys are cleared. */
    setMarks(m = {}) {
      const keys = (list) => new Set((list ?? []).map(([r, c]) => `${r},${c}`));
      marks = { clue: keys(m.clue), run: keys(m.run), wrong: keys(m.wrong) };
      draw();
    },
    select(r, c) { select(r, c); },
  };
}
