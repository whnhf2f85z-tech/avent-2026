// Crossword (design: Desktop/Crossword-design-spec.pdf). Tap a square (tap again to switch direction) or a clue,
// then type: a hidden text box keeps the phone keyboard open (long-press for Ä, Ö, Ü). A sticky clue bar with ‹ ›
// shows the active clue. "Check my grid" says how many letters are wrong (never which); paid extra hints reveal
// the selected letter or mark the mistakes. Laptop: grid and clues side by side; phone: clue tabs.
// payload: {
//   "language": "de",                                   // optional: German headings (Waagerecht/Senkrecht)
//   "shape": ["....#...", …],                           // "#" = black square
//   "clues": [{ "number": 1, "dir": "across", "row": 0, "col": 0, "length": 10, "clue": "…" }, …],
//   "solution": "…obfuscated…"
// }
// Layouts come from scripts/generate-crossword.js.

import { el } from '../ui.js';
import { deobfuscate } from '../answers.js';

export const SOLUTION_KEY = 'crossword';
const LETTER = /^[A-ZÄÖÜ]$/;
const NS = 'http://www.w3.org/2000/svg';
const chevron = (d) => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('class', 'cw-icon'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p);
  return s;
};
const tick = () => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('class', 'cw-tick'); s.setAttribute('aria-label', 'filled');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M3 8.5l3 3 7-7'); s.append(p);
  return s;
};

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const shape = p.shape ?? [];
  const rows = shape.length, cols = shape[0]?.length ?? 0;
  const de = p.language === 'de';
  const T = de ? { across: 'Waagerecht', down: 'Senkrecht' } : { across: 'Horizontalement', down: 'Verticalement' };
  const order = (p.clues ?? []).slice().sort((a, b) => (a.dir === b.dir ? a.number - b.number : a.dir === 'across' ? -1 : 1));
  const solution = p.solution ? deobfuscate(p.solution, SOLUTION_KEY).split('/').map((r) => [...r]) : null;
  const open = (r, c) => r >= 0 && c >= 0 && r < rows && c < cols && shape[r][c] !== '#';
  const phone = window.matchMedia('(max-width: 767px)');
  const key = (r, c) => `${r},${c}`;

  const wordAt = { across: {}, down: {} };
  const cellsOf = (cl) => Array.from({ length: cl.length }, (_, k) => [cl.row + (cl.dir === 'down' ? k : 0), cl.col + (cl.dir === 'across' ? k : 0)]);
  for (const cl of order) cellsOf(cl).forEach(([r, c]) => { wordAt[cl.dir][key(r, c)] = cl; });
  const totalLetters = shape.reduce((s, row) => s + [...row].filter((ch) => ch !== '#').length, 0);

  const draft = api.loadDraft();
  let letters = Array.isArray(draft?.letters) && draft.letters.length === rows ? draft.letters.map((r) => [...r]) : shape.map((r) => [...r].map(() => ''));
  let revealed = new Set(draft?.revealed ?? []);
  let wrongMarks = new Set();
  let done = false;
  if (api.isSolved() && !draft && solution) { letters = solution.map((r) => r.map((ch) => (ch === '#' ? '' : ch))); done = true; }
  let sel = null;            // [r, c]
  let dir = 'across';
  let tab = 'across';        // phone clue tab
  const save = () => api.saveDraft(done ? null : { letters, revealed: [...revealed] });
  const active = () => (sel ? wordAt[dir][key(...sel)] : null);

  // ---- Clue bar ----
  const prevBtn = el('button', { type: 'button', class: 'cw-bar__nav', 'aria-label': 'Définition précédente' }, chevron('M10 3L5 8l5 5'));
  const nextBtn = el('button', { type: 'button', class: 'cw-bar__nav', 'aria-label': 'Définition suivante' }, chevron('M6 3l5 5-5 5'));
  const pill = el('span', { class: 'cw-bar__pill' });
  const barText = el('span', { class: 'cw-bar__text' });
  const barMid = el('button', { type: 'button', class: 'cw-bar__mid', 'aria-label': 'Changer de sens' }, pill, barText);
  const bar = el('div', { class: 'cw-bar' }, prevBtn, barMid, nextBtn);
  const live = el('p', { class: 'sr-only', 'aria-live': 'polite' });

  // ---- Grid ----
  const grid = el('div', { class: 'cw-grid', style: `--cols:${cols}`, role: 'grid' });
  const numberOf = {};
  for (const cl of order) numberOf[key(cl.row, cl.col)] = cl.number;
  const cellEls = shape.map((row, r) => [...row].map((ch, c) => {
    if (ch === '#') return grid.appendChild(el('span', { class: 'cw-sq is-black', 'aria-hidden': 'true' }));
    const letter = el('span', { class: 'cw-sq__letter' });
    const btn = el('button', { type: 'button', class: 'cw-sq', tabindex: '-1', 'data-r': r, 'data-c': c },
      numberOf[key(r, c)] ? el('span', { class: 'cw-sq__num' }, numberOf[key(r, c)]) : null, letter);
    btn.addEventListener('pointerdown', (e) => { e.preventDefault(); tapCell(r, c); });
    btn.addEventListener('click', (e) => { if (e.detail === 0) tapCell(r, c); });
    grid.appendChild(btn);
    return { btn, letter };
  }));
  // The hidden box that receives typing (and keeps the phone keyboard open). It always holds one space, so a
  // backspace shows up as an "input" event even on Android keyboards.
  const input = el('input', {
    type: 'text', class: 'cw-input', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false',
    'aria-label': 'Tape une lettre', enterkeyhint: 'next',
  });
  input.value = ' ';

  // ---- Toolbar ----
  const progressText = el('span', { class: 'cw-progress__text' });
  const progressFill = el('span', { class: 'cw-progress__fill' });
  const clearBtn = el('button', { type: 'button', class: 'cw-btn cw-btn--outline' }, 'Effacer le mot');
  const checkBtn = el('button', { type: 'button', class: 'cw-btn cw-btn--check' }, 'Vérifier ma grille');
  const toolbar = el('div', { class: 'cw-toolbar' },
    el('div', { class: 'cw-progress' }, progressText, el('span', { class: 'cw-progress__track' }, progressFill)),
    el('div', { class: 'cw-toolbar__buttons' }, clearBtn, checkBtn));
  const result = el('p', { class: 'cw-result', 'aria-live': 'polite' });

  // ---- Clue lists (laptop: both; phone: tabs) ----
  const lists = { across: el('ol', { class: 'cw-list' }), down: el('ol', { class: 'cw-list' }) };
  const items = new Map();
  for (const d of ['across', 'down']) {
    lists[d].replaceChildren(...order.filter((cl) => cl.dir === d).map((cl) => {
      const tickSlot = el('span', { class: 'cw-item__tick' });
      const li = el('li', {}, el('button', {
        type: 'button', class: 'cw-item', onclick: () => selectClue(cl),
      }, el('span', { class: 'cw-item__num' }, cl.number), el('span', { class: 'cw-item__text' }, cl.clue, ' ', el('span', { class: 'cw-item__len' }, `(${cl.length})`)), tickSlot));
      items.set(cl, { li, btn: li.firstChild, tickSlot });
      return li;
    }));
  }
  const tabBtns = {
    across: el('button', { type: 'button', class: 'cw-tab', onclick: () => { tab = 'across'; draw(); } }, `${T.across} · ${order.filter((c) => c.dir === 'across').length}`),
    down: el('button', { type: 'button', class: 'cw-tab', onclick: () => { tab = 'down'; draw(); } }, `${T.down} · ${order.filter((c) => c.dir === 'down').length}`),
  };
  const sections = {
    across: el('section', { class: 'cw-section' }, el('h3', { class: 'cw-section__title' }, T.across), lists.across),
    down: el('section', { class: 'cw-section' }, el('h3', { class: 'cw-section__title' }, T.down), lists.down),
  };
  const clueCard = el('aside', { class: 'cw-clues' }, el('div', { class: 'cw-tabs', role: 'tablist' }, tabBtns.across, tabBtns.down), sections.across, sections.down);

  const help = el('p', { class: 'cw-help' });
  container.append(el('div', { class: 'cw' },
    help,
    el('div', { class: 'cw-layout' },
      el('div', { class: 'cw-main' }, bar, el('div', { class: 'cw-gridcard' }, grid, input), toolbar, result),
      clueCard),
    live));

  // ---- Selection ----
  function focusInput() { if (!done) input.focus({ preventScroll: true }); }
  function tapCell(r, c) {
    if (done) return;
    if (sel && sel[0] === r && sel[1] === c) {
      const other = dir === 'across' ? 'down' : 'across';
      if (wordAt[other][key(r, c)]) dir = other;
    } else {
      sel = [r, c];
      if (!wordAt[dir][key(r, c)]) dir = dir === 'across' ? 'down' : 'across';
    }
    focusInput();
    draw();
  }
  function selectClue(cl) {
    if (done) return;
    dir = cl.dir;
    const cells = cellsOf(cl);
    sel = cells.find(([r, c]) => !letters[r][c]) ?? cells[0];
    focusInput();
    draw();
  }
  function jump(delta) {
    const cur = active();
    const k = cur ? order.indexOf(cur) : -1;
    selectClue(order[(k + delta + order.length) % order.length]);
  }
  prevBtn.addEventListener('pointerdown', (e) => e.preventDefault());
  nextBtn.addEventListener('pointerdown', (e) => e.preventDefault());
  barMid.addEventListener('pointerdown', (e) => e.preventDefault());
  prevBtn.addEventListener('click', () => jump(-1));
  nextBtn.addEventListener('click', () => jump(1));
  barMid.addEventListener('click', () => {
    if (!sel) { jump(1); return; }
    const other = dir === 'across' ? 'down' : 'across';
    if (wordAt[other][key(...sel)]) { dir = other; draw(); }
    focusInput();
  });

  // ---- Typing ----
  function nextInWord(fromStart) {
    const cl = active();
    if (!cl) return;
    const cells = cellsOf(cl);
    const i = cells.findIndex(([r, c]) => r === sel[0] && c === sel[1]);
    // The next empty square after this one in the word; if none, simply the next square.
    const after = cells.slice(i + 1).find(([r, c]) => !letters[r][c]);
    if (after) sel = after; else if (!fromStart && cells[i + 1]) sel = cells[i + 1];
  }
  function type(ch) {
    if (done || !sel) return;
    const [r, c] = sel;
    if (!revealed.has(key(r, c))) { letters[r][c] = ch; wrongMarks.delete(key(r, c)); }
    nextInWord(false);
    changed();
  }
  function backspace() {
    if (done || !sel) return;
    const [r, c] = sel;
    if (letters[r][c] && !revealed.has(key(r, c))) { letters[r][c] = ''; wrongMarks.delete(key(r, c)); }
    else {
      const cl = active();
      if (cl) {
        const cells = cellsOf(cl);
        const i = cells.findIndex(([rr, cc]) => rr === r && cc === c);
        if (i > 0) {
          sel = cells[i - 1];
          const [r2, c2] = sel;
          if (!revealed.has(key(r2, c2))) { letters[r2][c2] = ''; wrongMarks.delete(key(r2, c2)); }
        }
      }
    }
    changed();
  }
  input.addEventListener('input', () => {
    const v = input.value;
    if (v.length < 1) backspace();
    else for (const raw of v.slice(1).toUpperCase()) {
      if (raw === 'ß') { type('S'); type('S'); }
      else if (LETTER.test(raw)) type(raw);
      else if (raw === ' ') toggleDir();
      else if (!de) {
        // French grids have no accents: É → E, Ç → C, Œ → OE, Æ → AE.
        const plain = raw.replace('Œ', 'OE').replace('Æ', 'AE').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        for (const ch of plain) if (/^[A-Z]$/.test(ch)) type(ch);
      }
    }
    input.value = ' ';
    input.setSelectionRange?.(1, 1);
  });
  function toggleDir() {
    if (!sel) return;
    const other = dir === 'across' ? 'down' : 'across';
    if (wordAt[other][key(...sel)]) { dir = other; draw(); }
  }
  input.addEventListener('keydown', (e) => {
    const arrows = { ArrowLeft: ['across', 0, -1], ArrowRight: ['across', 0, 1], ArrowUp: ['down', -1, 0], ArrowDown: ['down', 1, 0] };
    if (arrows[e.key] && sel) {
      e.preventDefault();
      const [d, dr, dc] = arrows[e.key];
      if (dir !== d && wordAt[d][key(...sel)]) { dir = d; draw(); return; }
      let [r, c] = sel;
      do { r += dr; c += dc; } while (r >= 0 && c >= 0 && r < rows && c < cols && !open(r, c));
      if (open(r, c)) { sel = [r, c]; if (!wordAt[dir][key(r, c)]) dir = d; draw(); }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      jump(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      jump(1);
    } else if (e.key === 'Backspace' && input.value === ' ') {
      e.preventDefault();                       // physical keyboards: handled here
      backspace();
    }
  });
  input.addEventListener('focus', () => grid.classList.add('has-focus'));
  input.addEventListener('blur', () => grid.classList.remove('has-focus'));

  clearBtn.addEventListener('pointerdown', (e) => e.preventDefault());
  clearBtn.addEventListener('click', () => {
    const cl = active();
    if (done || !cl) return;
    for (const [r, c] of cellsOf(cl)) if (!revealed.has(key(r, c))) { letters[r][c] = ''; wrongMarks.delete(key(r, c)); }
    sel = cellsOf(cl)[0];
    changed();
  });

  function changed() {
    result.textContent = '';
    save();
    draw();
    api.refreshHints?.();
    if (solution && letters.every((row, r) => row.every((ch, c) => !open(r, c) || ch === solution[r][c]))) win();
  }

  // ---- Check (a count only: marking the wrong squares is a paid hint) ----
  checkBtn.addEventListener('click', () => {
    if (done || !solution) return;
    let empty = 0, wrong = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (!open(r, c)) continue;
      if (!letters[r][c]) empty++;
      else if (letters[r][c] !== solution[r][c]) wrong++;
    }
    if (!wrong && !empty) { win(); return; }
    result.classList.toggle('is-good', !wrong);
    result.textContent = wrong
      ? `${wrong} lettre${wrong > 1 ? 's sont fausses' : ' est fausse'}.${empty ? ` ${empty} case${empty > 1 ? 's sont' : ' est'} encore vide${empty > 1 ? 's' : ''}.` : ''}`
      : `Tout ce que tu as rempli est juste. Encore ${empty} case${empty > 1 ? 's' : ''}.`;
  });

  function win() {
    if (done) return;
    done = true;
    sel = null;
    input.blur();
    save();
    draw();
    result.classList.add('is-good');
    result.textContent = de ? 'Alles richtig. Ausgezeichnet!' : 'Tous les mots sont justes. Brillant !';
    setTimeout(() => api.onSolved(), 900);
  }

  api.setExtraHint?.([
    {
      label: 'Révéler la lettre sélectionnée',
      available: () => !done && !!sel && letters[sel[0]][sel[1]] !== solution?.[sel[0]][sel[1]],
      run: () => {
        const [r, c] = sel;
        letters[r][c] = solution[r][c];
        revealed.add(key(r, c));
        wrongMarks.delete(key(r, c));
        nextInWord(false);
        changed();
      },
    },
    {
      label: 'Montrer mes erreurs',
      // Offered once any letter is typed, mistakes or not, so the button itself never gives a mistake away.
      available: () => !done && !!solution && letters.some((row) => row.some((ch) => ch)),
      run: () => {
        wrongMarks = new Set();
        letters.forEach((row, r) => row.forEach((ch, c) => { if (ch && ch !== solution[r][c]) wrongMarks.add(key(r, c)); }));
        draw();
        const n = wrongMarks.size;
        result.classList.remove('is-good');
        result.textContent = n ? `${n} lettre${n > 1 ? 's sont fausses' : ' est fausse'}. ${n > 1 ? 'Elles sont marquées' : 'Elle est marquée'} dans la grille.`
          : 'Aucune erreur pour l’instant : chaque lettre tapée est juste.';
      },
    },
  ]);

  // ---- Drawing ----
  let lastClue = null, lastSelKey = null;
  function draw() {
    const cur = active();
    const crossing = sel ? wordAt[dir === 'across' ? 'down' : 'across'][key(...sel)] : null;
    const inWord = new Set(cur ? cellsOf(cur).map(([r, c]) => key(r, c)) : []);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (!open(r, c)) continue;
      const k = key(r, c), { btn, letter } = cellEls[r][c];
      letter.textContent = letters[r][c];
      btn.classList.toggle('is-selected', !!sel && sel[0] === r && sel[1] === c);
      btn.classList.toggle('is-word', inWord.has(k));
      btn.classList.toggle('is-wrong', wrongMarks.has(k));
      btn.classList.toggle('is-revealed', revealed.has(k));
      btn.classList.toggle('is-done', done);
      const cl = wordAt.across[k] ?? wordAt.down[k];
      const i = cellsOf(cl).findIndex(([rr, cc]) => rr === r && cc === c);
      btn.setAttribute('aria-label', `${cl.number} ${cl.dir === 'across' ? T.across : T.down}, lettre ${i + 1} sur ${cl.length}, ${letters[r][c] || 'vide'}`);
    }
    // Clue bar
    if (cur) {
      pill.textContent = `${cur.number} ${cur.dir === 'across' ? T.across : T.down}`;
      barText.replaceChildren(cur.clue, ' ', el('span', { class: 'cw-bar__len' }, `(${cur.length})`));
    } else {
      pill.textContent = done ? (de ? 'Gelöst' : 'Résolu') : (de ? 'Start' : 'Début');
      barText.textContent = done ? (de ? 'Alles richtig!' : 'Tous les mots sont justes !') : 'Touche une case ou une définition pour commencer.';
    }
    if (cur && cur !== lastClue) { live.textContent = `${cur.number} ${cur.dir === 'across' ? T.across : T.down} : ${cur.clue}, ${cur.length} lettres`; tab = cur.dir; }
    lastClue = cur;
    // Lists
    for (const [cl, it] of items) {
      const filled = cellsOf(cl).every(([r, c]) => letters[r][c] && !wrongMarks.has(key(r, c)));
      it.btn.classList.toggle('is-active', cl === cur);
      it.btn.classList.toggle('is-crossing', cl === crossing);
      it.btn.classList.toggle('is-filled', filled);
      it.tickSlot.replaceChildren(...(filled ? [tick()] : []));
    }
    for (const d of ['across', 'down']) {
      tabBtns[d].classList.toggle('is-selected', tab === d);
      tabBtns[d].setAttribute('aria-selected', String(tab === d));
      sections[d].classList.toggle('is-tab', tab === d);
    }
    // Progress
    const filledCount = letters.reduce((s, row, r) => s + row.filter((ch, c) => open(r, c) && ch).length, 0);
    const cluesDone = order.filter((cl) => cellsOf(cl).every(([r, c]) => letters[r][c])).length;
    progressText.textContent = `${filledCount} lettres sur ${totalLetters} · ${cluesDone} définitions sur ${order.length}`;
    progressFill.style.width = `${(filledCount / totalLetters) * 100}%`;
    help.textContent = !de
      ? (phone.matches
        ? 'Touche une case ou une définition, puis tape. Touche à nouveau la même case pour changer de sens. Pas d’accents : É s’écrit E.'
        : 'Touche une case (encore une fois pour changer de sens) ou une définition, puis tape. Pas d’accents dans la grille : É s’écrit E, Ç s’écrit C.')
      : phone.matches
      ? 'Touche une case ou une définition, puis tape. Touche à nouveau la même case pour changer de sens. Pour Ä, Ö, Ü, appui long sur A, O ou U.'
      : 'Touche une case (encore une fois pour changer de sens) ou une définition, puis tape. Les trémas prennent une case : Ä, Ö, Ü. Sur téléphone, appui long sur A, O ou U.';
    checkBtn.hidden = done; clearBtn.hidden = done;
    // Hints depend on the selection ("Reveal the selected letter").
    const sk = `${sel?.[0]},${sel?.[1]},${sel ? letters[sel[0]][sel[1]] : ''}`;
    if (sk !== lastSelKey) { lastSelKey = sk; api.refreshHints?.(); keepInView(); }
  }

  // With the phone keyboard open, keep the selected square visible (the clue bar is sticky).
  function keepInView() {
    if (!sel || !phone.matches) return;
    const btn = cellEls[sel[0]][sel[1]].btn;
    const vv = window.visualViewport;
    const r = btn.getBoundingClientRect();
    const bottom = vv ? vv.height + vv.offsetTop : window.innerHeight;
    if (r.bottom > bottom - 12 || r.top < 90) btn.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  window.visualViewport?.addEventListener('resize', () => { if (container.isConnected) keepInView(); });
  phone.addEventListener?.('change', () => { if (container.isConnected) draw(); });

  draw();
  if (done && api.isSolved()) { result.classList.add('is-good'); result.textContent = 'Déjà résolue. Voici la grille terminée.'; }
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const errors = [];
  if (!Array.isArray(p.shape) || !p.shape.length) errors.push('payload.shape is missing');
  if (!Array.isArray(p.clues) || !p.clues.length) errors.push('payload.clues is missing');
  if (!p.solution) errors.push('payload.solution is missing (run scripts/generate-crossword.js)');
  return errors;
}
