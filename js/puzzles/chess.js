// Chess problems, in stages ("White to move and mate in N"), played on the board: tap a piece then its square,
// or drag it. The board answers with Black's stubbornest defence. A wrong move is answered with Black's escape,
// explained, and the pieces go back by themselves. The door is solved when the last problem is. Move rules come
// from chess.js (vendor/chess.js). Page layout follows Chess-door-design-spec.
// payload: {
//   "stages": [
//     { "title": "Mate in one", "fen": "r4rk1/…", "mateIn": 1, "hints": ["…"] },
//     { "title": "Mate in two", "fen": "1r5k/…", "mateIn": 2, "hints": ["…"] }
//   ]
// }
// No answer is stored: the page works out the mating moves itself. scripts/validate.js checks that every problem
// has exactly one solution. Hints belong to each problem.

import { el, formatDuration, titleNodes } from '../ui.js';
import { Chess, keys, matesInOne, bestDefence, defences } from '../chess-core.js';

const NS = 'http://www.w3.org/2000/svg';
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const NAME = { k: 'roi', q: 'dame', r: 'tour', b: 'fou', n: 'cavalier', p: 'pion' };
const FILES = 'abcdefgh';
const NUMBER = ['zéro', 'un', 'deux', 'trois'];
const icon = (paths, cls = 'sl-icon') => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  for (const d of [paths].flat()) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
};
const ICONS = {
  arrow: ['M5 12h14', 'M13 6l6 6-6 6'],
  check: 'M5 12.5l4.5 4.5L19 7.5',
  undo: ['M9 14L4 9l5-5', 'M4 9h11a5 5 0 0 1 0 10h-3'],
  flip: ['M7 4v16', 'M3 8l4-4 4 4', 'M17 20V4', 'M13 16l4 4 4-4'],
  first: ['M7 6v12', 'M17 6l-7 6 7 6'],
  prev: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  last: ['M17 6v12', 'M7 6l7 6-7 6'],
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** "Qg8+" → "Qg8 check", "Nf7#" → "Nf7 checkmate", for the screen-reader announcement. */
const spoken = (san) => san.replace(/#$/, ' échec et mat').replace(/\+$/, ' échec');

export function render(container, puzzle, api) {
  const stages = puzzle.payload?.stages ?? [];
  const N = stages.length;

  // Draft: { view, reached, done: [bool], moves: [[san…]] (current line per stage), spent: [ms], hintsShown: [n] }
  const saved = api.loadDraft();
  let s;
  if (saved && Array.isArray(saved.moves)) s = saved;
  else if (api.isSolved()) s = { view: N - 1, reached: N - 1, done: stages.map(() => true), moves: stages.map((st) => solutionLine(st)) };
  else s = { view: 0, reached: 0, done: stages.map(() => false), moves: stages.map(() => []) };
  s.spent ??= stages.map(() => 0);
  s.hintsShown ??= stages.map(() => 0);

  let game = null;          // chess.js game for the position on the board
  let selected = null;      // square of the picked-up piece
  let busy = false;         // while the board answers or puts pieces back
  let wrong = null;         // { white, black, text }: the last wrong try, shown until the next move
  let lastMove = null;
  let hintSquare = null;
  let flipped = false;
  let replayAt = null;      // solved problem: which position of the line is shown (null = the final one)

  const nav = el('nav', { class: 'sl-steps', 'aria-label': 'Problèmes' });
  const timerSlot = el('div', { class: 'cd-task__meta sl-timer' });
  const body = el('div', { class: 'sl-body' });
  const card = el('section', { class: 'cd-card sl-card' }, el('div', { class: 'sl-top' }, nav, timerSlot), body);
  const hintSlot = el('div', { class: 'cd-panel ch-hintcard' });
  const live = el('p', { class: 'visually-hidden', 'aria-live': 'polite' });
  const root = el('div', { class: 'cd sl ch' }, card, hintSlot, live);
  container.append(root);
  api.placeTimer?.(timerSlot, { solvedLabel: 'Total' });
  api.placeHints?.(hintSlot, { card: true, meta: 'Pour le problème en cours' });

  const save = () => api.saveDraft(s);
  const say = (text) => { live.textContent = ''; setTimeout(() => { live.textContent = text; }, 30); };
  const tick = setInterval(() => {
    if (!root.isConnected) { clearInterval(tick); return; }
    if (document.visibilityState === 'hidden' || s.done[s.view]) return;
    s.spent[s.view] = (s.spent[s.view] ?? 0) + 1000;
  }, 1000);

  // Hints belong to each problem (stages[i].hints): the button offers the next hint for the problem on screen.
  // Once they're used, a repeatable "Show which piece moves" lights up the piece that moves next.
  const stageHints = (i) => stages[i].hints ?? [];
  api.setExtraHint?.([
    {
      label: 'Voir un indice',
      available: () => !s.done[s.view] && s.hintsShown[s.view] < stageHints(s.view).length,
      run: () => { s.hintsShown[s.view]++; save(); drawSide(); },
    },
    {
      label: 'Montrer la pièce à jouer',
      available: () => !s.done[s.view] && s.hintsShown[s.view] >= stageHints(s.view).length && !busy && !!nextSolutionMove(),
      run: () => { const m = nextSolutionMove(); if (m) { hintSquare = m.from; drawBoard(); } },
    },
  ]);
  function nextSolutionMove() {
    if (!game || game.turn() !== 'w') return null;
    const left = stages[s.view].mateIn - Math.floor(s.moves[s.view].length / 2);
    const san = left <= 1 ? matesInOne(game.fen())[0] : keys(game.fen(), left)[0];
    return san ? game.moves({ verbose: true }).find((m) => m.san === san) : null;
  }

  function drawNav() {
    const items = stages.map((st, i) => {
      const locked = i > s.reached, current = i === s.view, done = s.done[i];
      return el('button', {
        type: 'button', class: `sl-step${current ? ' is-current' : ''}${done ? ' is-done' : ''}${locked ? ' is-locked' : ''}`,
        'aria-current': current ? 'step' : null, 'aria-disabled': locked ? 'true' : null,
        'aria-label': `Problème ${i + 1}, mat en ${st.mateIn}${done ? ', résolu' : locked ? ', verrouillé' : ''}`,
        onclick: () => { if (!locked && !current && !busy) go(i); },
      },
      el('span', { class: 'sl-step__chip', 'aria-hidden': 'true' }, done ? icon(ICONS.check, 'sl-step__tick') : String(i + 1)),
      el('span', { class: 'sl-step__label' }, `Mat en ${st.mateIn}`));
    });
    nav.replaceChildren(...items.flatMap((it, k) => (k ? [el('span', { class: 'sl-steps__link', 'aria-hidden': 'true' }), it] : [it])));
  }

  function go(i) { s.view = i; save(); open(); api.refreshHints?.(); }

  // ───── One problem ─────
  let boardEl, ranksEl, filesEl, squares, taskEl, hintsEl, tableEl, wrongEl, helpEl, playBtns, replayEl, win;

  function lineGame(upTo) {
    const g = new Chess(stages[s.view].fen);
    const line = s.moves[s.view];
    for (const san of line.slice(0, upTo ?? line.length)) g.move(san);
    return g;
  }

  function open() {
    const st = stages[s.view];
    try { game = lineGame(); } catch { s.moves[s.view] = []; game = lineGame(); }
    const hist = game.history({ verbose: true });
    lastMove = hist.length ? hist[hist.length - 1] : null;
    selected = null; wrong = null; busy = false; hintSquare = null; replayAt = null;
    api.ownsReward?.(s.view === N - 1);      // the last problem's banner holds "Collect your reward"
    drawNav();

    boardEl = el('div', { class: 'ch-board', role: 'grid', 'aria-label': `Échiquier, ${st.title ?? `mat en ${st.mateIn}`}` });
    squares = {};
    ranksEl = el('div', { class: 'ch-ranks', 'aria-hidden': 'true' });
    filesEl = el('div', { class: 'ch-files', 'aria-hidden': 'true' });
    for (let r = 7; r >= 0; r--) for (let f = 0; f < 8; f++) {
      const sq = `${FILES[f]}${r + 1}`;
      squares[sq] = el('button', { type: 'button', class: `ch-sq ${(f + r) % 2 ? 'is-light' : 'is-dark'}`, role: 'gridcell', 'data-sq': sq, tabindex: '-1' });
    }
    layoutBoard();
    boardInput();

    taskEl = el('p', { class: 'ch-task' },
      el('span', { class: 'ch-turn', 'aria-hidden': 'true' }),
      el('strong', {}, 'Les blancs jouent'), ` et font mat en ${NUMBER[st.mateIn] ?? st.mateIn} coup${st.mateIn > 1 ? 's' : ''}.`,
      st.mateIn > 1 ? ' Les noirs se défendront de leur mieux.' : '');
    hintsEl = el('div', { class: 'ch-hints' });
    tableEl = el('div', { class: 'ch-table', role: 'table', 'aria-label': 'Coups' });
    wrongEl = el('div', { class: 'ch-wrong', role: 'status' });
    helpEl = el('p', { class: 'ch-help' }, 'Touche une pièce, puis la case où elle va. Ou fais-la glisser.');
    const takeBack = el('button', { type: 'button', class: 'sl-pill', onclick: () => takeBackMove() }, icon(ICONS.undo), 'Annuler le coup');
    const flip = el('button', { type: 'button', class: 'sl-pill', onclick: () => { flipped = !flipped; layoutBoard(); drawBoard(); } }, icon(ICONS.flip), 'Retourner l’échiquier');
    playBtns = el('div', { class: 'ch-actions' }, takeBack, flip);
    const step = (kind, label) => el('button', { type: 'button', class: `ch-step ch-step--${kind}`, 'data-kind': kind, 'aria-label': label, onclick: () => replay(kind) }, icon(ICONS[kind]));
    replayEl = el('div', { class: 'ch-replay' },
      el('span', { class: 'sl-label' }, 'Rejouer la solution'),
      el('div', { class: 'ch-replay__btns', role: 'group', 'aria-label': 'Rejouer la solution' },
        step('first', 'Position de départ'), step('prev', 'Coup précédent'), step('next', 'Coup suivant'), step('last', 'Position finale')));
    win = el('div', { class: 'cd-win sl-win ch-win', role: 'status' });

    body.replaceChildren(el('div', { class: 'ch-play' },
      el('div', { class: 'ch-head' },
        el('span', { class: 'cd-eyebrow' }, `Problème ${s.view + 1} sur ${N}`),
        el('h3', { class: 'sl-head__title ch-title' }, titleNodes(st.title ?? `Mat en ${st.mateIn}`)),
        taskEl, hintsEl),
      el('div', { class: 'ch-boardwrap' }, ranksEl, boardEl, el('span', {}), filesEl),
      el('div', { class: 'ch-side' }, tableEl, wrongEl, helpEl, playBtns, replayEl)), win);
    drawBoard();
    drawSide();
  }

  // Squares in screen order (a1 bottom-left, or top-right when flipped), and the coordinates outside the board.
  function layoutBoard() {
    const order = [];
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
      const r = flipped ? row : 7 - row, f = flipped ? 7 - col : col;
      order.push(squares[`${FILES[f]}${r + 1}`]);
    }
    boardEl.replaceChildren(...order);
    ranksEl.replaceChildren(...Array.from({ length: 8 }, (_, k) => el('span', {}, flipped ? k + 1 : 8 - k)));
    filesEl.replaceChildren(...Array.from({ length: 8 }, (_, k) => el('span', {}, FILES[flipped ? 7 - k : k])));
  }

  function findKing(g, color) {
    for (const row of g.board()) for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
    return null;
  }

  const interactive = () => !busy && !s.done[s.view] && game.turn() === 'w';

  function drawBoard(anim) {
    const board = game.board();
    const targets = selected ? game.moves({ square: selected, verbose: true }).map((m) => m.to) : [];
    const checkSq = game.inCheck() ? findKing(game, game.turn()) : null;
    for (const [sq, btn] of Object.entries(squares)) {
      const f = FILES.indexOf(sq[0]), r = Number(sq[1]) - 1;
      const p = board[7 - r][f];
      btn.replaceChildren();
      if (p) btn.append(el('span', { class: `ch-piece ch-piece--${p.color}`, 'aria-hidden': 'true' }, `${GLYPH[p.type]}︎`));
      if (targets.includes(sq)) btn.append(el('span', { class: `ch-dot${p ? ' ch-dot--take' : ''}`, 'aria-hidden': 'true' }));
      btn.classList.toggle('is-selected', sq === selected);
      btn.classList.toggle('is-last', !!lastMove && (sq === lastMove.from || sq === lastMove.to));
      btn.classList.toggle('is-check', sq === checkSq);
      btn.classList.toggle('is-hint', sq === hintSquare);
      btn.setAttribute('aria-label', `${sq}${p ? `, ${NAME[p.type]} ${p.color === 'w' ? (p.type === 'q' || p.type === 'r' ? 'blanche' : 'blanc') : (p.type === 'q' || p.type === 'r' ? 'noire' : 'noir')}` : ''}${sq === selected ? ', sélectionnée' : ''}${targets.includes(sq) ? ', coup possible ici' : ''}`);
    }
    boardEl.classList.toggle('is-locked', !interactive());
    if (!boardEl.querySelector('[tabindex="0"]')) squares[flipped ? 'h8' : 'a1'].setAttribute('tabindex', '0');
    if (anim && !reduced()) [anim].flat().forEach(slide);
  }

  // Slides a piece onto its square from where it was (FLIP).
  function slide({ from, to, ms = 200 }) {
    const a = squares[from].getBoundingClientRect(), b = squares[to].getBoundingClientRect();
    const piece = squares[to].querySelector('.ch-piece');
    if (!piece) return;
    piece.style.transition = 'none';
    piece.style.transform = `translate(${a.left - b.left}px, ${a.top - b.top}px)`;
    piece.getBoundingClientRect();
    piece.style.transition = `transform ${ms}ms ease`;
    piece.style.transform = '';
  }

  // ── Input: tap-tap, drag and drop, keyboard ──
  function boardInput() {
    let drag = null;   // { from, ghost, startX, startY, moved }
    const squareAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('.ch-sq')?.dataset.sq ?? null;
    boardEl.addEventListener('pointerdown', (ev) => {
      if (ev.button > 0 || !interactive()) return;
      const sq = ev.target.closest('.ch-sq')?.dataset.sq;
      if (!sq) return;
      const p = game.get(sq);
      if (p && p.color === 'w') {
        ev.preventDefault();
        drag = { from: sq, startX: ev.clientX, startY: ev.clientY, moved: false, ghost: null };
        try { boardEl.setPointerCapture?.(ev.pointerId); } catch { /* synthetic or finished pointer */ }
      } else {
        ev.preventDefault();
        tap(sq);                                     // second tap of a tap-tap move
      }
    });
    boardEl.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        selected = drag.from; drawBoard();
        const piece = squares[drag.from].querySelector('.ch-piece');
        drag.ghost = piece.cloneNode(true);
        drag.ghost.classList.add('ch-ghost');
        drag.ghost.style.fontSize = getComputedStyle(piece).fontSize;
        document.body.append(drag.ghost);
        piece.style.opacity = '.25';
      }
      drag.ghost.style.left = `${ev.clientX}px`;
      drag.ghost.style.top = `${ev.clientY}px`;
    });
    const end = (ev) => {
      if (!drag) return;
      const d = drag; drag = null;
      d.ghost?.remove();
      if (!d.moved) { tap(d.from); return; }
      const to = ev.type === 'pointerup' ? squareAt(ev.clientX, ev.clientY) : null;
      const move = to && game.moves({ square: d.from, verbose: true }).find((m) => m.to === to);
      if (move) play(move, true); else { selected = null; drawBoard(); }
    };
    boardEl.addEventListener('pointerup', end);
    boardEl.addEventListener('pointercancel', end);
    boardEl.addEventListener('keydown', (ev) => {
      const sq = ev.target.closest?.('.ch-sq')?.dataset.sq;
      if (!sq) return;
      const dirs = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
      if (dirs[ev.key]) {
        ev.preventDefault();
        let [df, dr] = dirs[ev.key];
        if (flipped) { df = -df; dr = -dr; }
        const f = FILES.indexOf(sq[0]) + df, r = Number(sq[1]) + dr;
        if (f < 0 || f > 7 || r < 1 || r > 8) return;
        const next = squares[`${FILES[f]}${r}`];
        Object.values(squares).forEach((b) => b.setAttribute('tabindex', '-1'));
        next.setAttribute('tabindex', '0');
        next.focus();
      } else if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        tap(sq);
        squares[sq].focus();
      }
    });
    boardEl.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }

  function tap(sq) {
    if (!interactive()) return;
    const p = game.get(sq);
    if (selected) {
      if (sq === selected) { selected = null; drawBoard(); return; }
      const move = game.moves({ square: selected, verbose: true }).find((m) => m.to === sq);
      if (move) { play(move); return; }
    }
    selected = p && p.color === 'w' ? sq : null;
    drawBoard();
  }

  async function play(move, dropped = false) {
    const st = stages[s.view];
    const before = game.fen();
    const left = st.mateIn - Math.floor(s.moves[s.view].length / 2);
    const made = game.move({ from: move.from, to: move.to, promotion: 'q' });
    selected = null; hintSquare = null; lastMove = made; wrong = null;
    drawBoard(dropped ? null : { from: made.from, to: made.to });

    if (game.isCheckmate()) {
      s.moves[s.view] = game.history();
      say(`Blancs ${spoken(made.san)}.`);
      solved();
      return;
    }
    const good = left > 1 && keys(before, left).includes(made.san);
    busy = true; drawBoard(); drawSide();
    await wait(reduced() ? 100 : 400);
    if (!root.isConnected) return;
    // The board answers: the stubbornest defence after a good move, or the escape after a wrong one.
    let reply = null;
    if (!game.isGameOver()) {
      if (good) reply = bestDefence(game.fen())?.defence;
      else { const list = defences(game.fen()); reply = (list.find((d) => d.mates.length === 0) ?? list[0])?.defence; }
    }
    const r = reply ? game.move(reply) : null;
    if (r) { lastMove = r; drawBoard({ from: r.from, to: r.to }); }
    say(`Blancs ${spoken(made.san)}.${r ? ` Noirs ${spoken(r.san)}.` : ''}`);
    if (good && r) {
      s.moves[s.view] = game.history();
      save();
      busy = false;
      drawBoard(); drawSide();
      return;
    }
    // Wrong: explain, then put the pieces back.
    const mateWord = left > 1 ? 'Ce coup ne force pas le mat.' : 'Ce coup n’est pas mat.';
    wrong = {
      white: made.san, black: r?.san ?? null,
      text: r ? [el('strong', {}, `Les noirs s’échappent avec ${r.san}.`), el('span', { class: 'ch-long' }, ` ${mateWord}`), ' Les pièces reviennent ; réessaie.']
        : game.isStalemate() ? [el('strong', {}, 'Pat.'), ' Les noirs ne peuvent plus bouger sans être en échec : c’est nul. Les pièces reviennent ; réessaie.']
          : [el('strong', {}, 'Pas mat.'), ' Les pièces reviennent ; réessaie.'],
    };
    drawSide();
    await wait(reduced() ? 600 : 1200);
    if (!root.isConnected) return;
    game = lineGame();
    const hist = game.history({ verbose: true });
    lastMove = hist.length ? hist[hist.length - 1] : null;
    busy = false;
    drawBoard([r ? { from: r.to, to: r.from, ms: 250 } : null, { from: made.to, to: made.from, ms: 250 }].filter(Boolean));
    drawSide();
  }

  function takeBackMove() {
    if (busy || s.done[s.view] || !s.moves[s.view].length) return;
    s.moves[s.view] = s.moves[s.view].slice(0, -2);
    save();
    game = lineGame();
    const hist = game.history({ verbose: true });
    lastMove = hist.length ? hist[hist.length - 1] : null;
    selected = null; wrong = null; hintSquare = null;
    drawBoard(); drawSide();
  }

  // Solved problem: step through the line.
  function replay(kind) {
    if (!s.done[s.view]) return;
    const n = s.moves[s.view].length;
    const at = replayAt ?? n;
    const to = { first: 0, prev: Math.max(0, at - 1), next: Math.min(n, at + 1), last: n }[kind];
    if (to === at) return;
    const prevLine = lineGame(at).history({ verbose: true });
    replayAt = to;
    game = lineGame(to);
    const hist = game.history({ verbose: true });
    lastMove = hist.length ? hist[hist.length - 1] : null;
    let anim = null;
    if (to === at + 1) anim = { from: lastMove.from, to: lastMove.to };
    else if (to === at - 1) { const undone = prevLine[at - 1]; anim = { from: undone.to, to: undone.from }; }
    drawBoard(anim);
    drawSide();
  }
  document.addEventListener('keydown', function onKey(ev) {
    if (!root.isConnected) { document.removeEventListener('keydown', onKey); return; }
    if (!s.done[s.view] || ev.target.closest?.('input, textarea, .ch-board')) return;
    if (ev.key === 'ArrowLeft') { replay('prev'); ev.preventDefault(); }
    if (ev.key === 'ArrowRight') { replay('next'); ev.preventDefault(); }
  });

  function drawSide() {
    const st = stages[s.view];
    const done = s.done[s.view];
    hintsEl.replaceChildren(...stageHints(s.view).slice(0, s.hintsShown[s.view]).map((h, k) =>
      el('p', { class: 'cd-hint' }, el('em', { class: 'cd-hint__label' }, `Indice ${k + 1}`), ' ', h)));
    hintsEl.hidden = done || !s.hintsShown[s.view];
    taskEl.querySelector('.ch-turn').classList.toggle('is-black', game.turn() === 'b' && !done);

    // Move table: White · Black.
    const line = s.moves[s.view];
    const shownUpTo = done ? (replayAt ?? line.length) : line.length;
    const cell = (text, cls = '') => el('span', { class: `ch-mv${cls}`, role: 'cell' }, text);
    const rows = [];
    for (let k = 0; k < line.length; k += 2) {
      const isMate = /#$/.test(line[k] ?? '') || /#$/.test(line[k + 1] ?? '');
      const ahead = (i) => (i >= shownUpTo ? ' is-ahead' : '');
      rows.push(el('div', { class: `ch-row${isMate ? ' is-mate' : ''}`, role: 'row' },
        el('span', { class: 'ch-n', role: 'cell' }, `${k / 2 + 1}.`), cell(line[k] ?? '', ahead(k)), cell(line[k + 1] ?? '', ahead(k + 1))));
    }
    if (!done) {
      const n = Math.floor(line.length / 2) + 1;
      const hist = game.history();
      const pending = busy && !wrong && hist.length > line.length ? hist[line.length] : null;
      if (wrong) rows.push(el('div', { class: 'ch-row is-wrong', role: 'row' },
        el('span', { class: 'ch-n', role: 'cell' }, `${n}.`), cell(el('s', {}, wrong.white)), cell(wrong.black ?? '')));
      else rows.push(el('div', { class: 'ch-row is-current', role: 'row' },
        el('span', { class: 'ch-n', role: 'cell' }, `${n}.`), cell(pending ?? 'À toi', pending ? '' : ' ch-mv--your'), cell(pending ? '…' : '')));
    }
    tableEl.replaceChildren(
      el('div', { class: 'ch-row ch-row--head', role: 'row' }, el('span', { role: 'columnheader' }), el('span', { role: 'columnheader' }, 'Blancs'), el('span', { role: 'columnheader' }, 'Noirs')),
      ...rows);

    wrongEl.hidden = !wrong;
    if (wrong) wrongEl.replaceChildren(el('span', { class: 'ch-wrong__x', 'aria-hidden': 'true' }, '✕'), el('p', {}, ...wrong.text));
    helpEl.hidden = done;
    playBtns.hidden = done;
    playBtns.querySelector('button').disabled = busy || !line.length;
    replayEl.hidden = !done;
    if (done) {
      const at = replayAt ?? line.length;
      replayEl.querySelectorAll('.ch-step').forEach((b) => {
        const kind = b.dataset.kind;
        b.disabled = (kind === 'first' || kind === 'prev') ? at === 0 : at === line.length;
        b.classList.toggle('is-current', kind === 'last' && at === line.length);
      });
    }

    win.hidden = !done;
    if (done) {
      const last = s.view + 1 === N;
      const time = s.spent[s.view] ? ` en ${formatDuration(s.spent[s.view])}` : '';
      const next = stages[s.view + 1];
      const reward = last && api.hasCelebration?.()
        ? el('button', { type: 'button', class: 'cd-win__btn', onclick: (ev) => { api.celebrate?.(); ev.currentTarget.remove(); } }, 'Récupérer ta récompense') : null;
      win.replaceChildren(...[
        el('div', {},
          el('span', { class: 'cd-win__eyebrow' }, `Mat en ${NUMBER[st.mateIn] ?? st.mateIn} trouvé${time}`),
          el('p', { class: 'cd-win__title' }, last ? 'Deux sur deux. La porte est ouverte.' : `Un de fait. Place au mat en ${NUMBER[next.mateIn] ?? next.mateIn}.`)),
        last ? reward : el('button', { type: 'button', class: 'cd-win__btn sl-win__btn', onclick: () => go(s.view + 1) }, `Problème ${s.view + 2}`, icon(ICONS.arrow)),
      ].filter(Boolean));
    }
    api.refreshHints?.();      // what the hint button offers depends on the board
  }

  function solved() {
    s.done[s.view] = true;
    s.reached = Math.max(s.reached, Math.min(N - 1, s.view + 1));
    save();
    if (s.view + 1 === N) api.onSolved();     // first, so the banner can offer "Collect your reward"
    drawNav(); drawBoard(); drawSide();
  }

  open();
}

/** The main line of a problem (for showing a solved door): key, best defence, … mate. */
function solutionLine(st) {
  const g = new Chess(st.fen);
  for (let left = st.mateIn; left >= 1; left--) {
    const san = left === 1 ? matesInOne(g.fen())[0] : keys(g.fen(), left)[0];
    if (!san) break;
    g.move(san);
    if (left > 1) { const d = bestDefence(g.fen()); if (!d) break; g.move(d.defence); }
  }
  return g.history();
}

export function validate(puzzle) {
  const stages = puzzle.payload?.stages;
  if (!Array.isArray(stages) || !stages.length) return ['payload.stages needs at least one problem'];
  const errors = [];
  stages.forEach((st, i) => {
    let g;
    try { g = new Chess(st.fen); } catch (err) { errors.push(`problem ${i + 1}: bad FEN (${err.message})`); return; }
    if (g.turn() !== 'w') errors.push(`problem ${i + 1}: White must be to move`);
    if (![1, 2, 3].includes(st.mateIn)) { errors.push(`problem ${i + 1}: mateIn must be 1, 2 or 3`); return; }
    if (st.mateIn > 1 && matesInOne(st.fen).length) errors.push(`problem ${i + 1}: there's already a mate in one`);
    const k = st.mateIn === 1 ? matesInOne(st.fen) : keys(st.fen, st.mateIn);
    if (k.length !== 1) errors.push(`problem ${i + 1}: needs exactly one first move that mates in ${st.mateIn} (found ${k.length ? k.join(', ') : 'none'})`);
  });
  return errors;
}
