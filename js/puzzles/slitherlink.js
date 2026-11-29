// Slitherlink, in stages: a rules page, then several grids that get harder. Draw one closed loop along the
// dotted lines; a number says how many sides of its cell the loop uses. Solved by playing (each grid has exactly
// one solution); the door is solved when the last grid is. Generate grids with scripts/generate-slitherlink.js.
// payload: {
//   "stages": [
//     { "title": "A gentle start", "grid": ["1.1.", …], "solution": "…" },   // obfuscated '0'/'1' per edge
//     …
//   ]
// }
// Page layout follows Door24-OneLoop-design-spec: one card (stepper + timer, then the rules or a grid with its
// tools), then the hints card.

import { el, formatDuration, titleNodes } from '../ui.js';
import { deobfuscate } from '../answers.js';
import { geometry, isSolved, parse, status, countSolutions, cluesFor } from '../slitherlink-core.js';

export const SOLUTION_KEY = 'slitherlink';
const NS = 'http://www.w3.org/2000/svg';
const U = 10;                 // one cell, in SVG units
const PAD = 1.6;              // room around the grid for dots, halos and crosses, in SVG units
const svg = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
const icon = (paths, cls = 'sl-icon') => {
  const s = svg('svg', { viewBox: '0 0 24 24', class: cls, 'aria-hidden': 'true' });
  for (const d of [paths].flat()) s.append(svg('path', { d }));
  return s;
};
const ICONS = {
  line: 'M4 12h16',
  cross: ['M6 6l12 12', 'M18 6L6 18'],
  undo: ['M9 14L4 9l5-5', 'M4 9h11a5 5 0 0 1 0 10h-3'],
  arrow: ['M5 12h14', 'M13 6l6 6-6 6'],
  check: 'M5 12.5l4.5 4.5L19 7.5',
};
const isPhone = () => window.matchMedia?.('(max-width: 767px)').matches;

// The worked example on the rules page: a 3×3 grid and its loop.
const EXAMPLE_INSIDE = [1, 1, 0, 0, 1, 0, 0, 1, 1];
function exampleEdges() {
  const g = geometry(3, 3);
  return g.edgeCells.map((cells) => {
    const a = EXAMPLE_INSIDE[cells[0]] ?? 0, b = cells.length > 1 ? EXAMPLE_INSIDE[cells[1]] : 0;
    return a !== b ? 1 : 0;
  });
}

/**
 * Draws a board. Returns { node, draw(edges, marks) }. Strokes and dots keep the spec's pixel sizes whatever the
 * grid size: a ResizeObserver converts them to SVG units.
 */
function board(rows, { interactive = false, onPress, onDrag, label, example = false } = {}) {
  const { R, C, clue } = parse(rows);
  const g = geometry(R, C);
  const root = svg('svg', {
    viewBox: `${-PAD} ${-PAD} ${C * U + 2 * PAD} ${R * U + 2 * PAD}`,
    class: `sl-board${interactive ? ' is-interactive' : ''}${example ? ' sl-board--example' : ''}`,
    role: 'img', 'aria-label': label ?? `Slitherlink grid, ${R} by ${C}`,
  });
  const vxy = (vtx) => [(vtx % (C + 1)) * U, Math.floor(vtx / (C + 1)) * U];
  const exy = (e) => { const [a, b] = g.edgeVerts[e]; return [...vxy(a), ...vxy(b)]; };

  const guides = svg('g', { class: 'sl-guides' });
  const hover = svg('line', { class: 'sl-hover', x1: 0, y1: 0, x2: 0, y2: 0 });
  const lines = svg('g', { class: 'sl-lines' });
  const crosses = svg('g', { class: 'sl-crosses' });
  const discs = svg('g', { class: 'sl-discs' });
  const texts = svg('g', { class: 'sl-clues' });
  const halos = svg('g', { class: 'sl-halos' });
  const dots = svg('g', { class: 'sl-dots' });
  const guideNodes = [], lineNodes = [], crossNodes = [], clueNodes = [], discNodes = [], dotNodes = [], haloNodes = [];
  for (let e = 0; e < g.nE; e++) {
    const [x1, y1, x2, y2] = exy(e);
    guideNodes.push(guides.appendChild(svg('line', { x1, y1, x2, y2 })));
    lineNodes.push(lines.appendChild(svg('line', { x1, y1, x2, y2, class: 'sl-line' })));
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, d = 0.95;
    crossNodes.push(crosses.appendChild(svg('path', { d: `M${mx - d} ${my - d}L${mx + d} ${my + d}M${mx + d} ${my - d}L${mx - d} ${my + d}`, class: 'sl-cross' })));
  }
  clue.forEach((k, i) => {
    const x = (i % C) * U + U / 2, y = Math.floor(i / C) * U + U / 2;
    discNodes.push(discs.appendChild(svg('circle', { cx: x, cy: y, r: 2.95 })));
    const t = texts.appendChild(svg('text', { x, y, class: 'sl-clue' }));
    t.textContent = k >= 0 ? String(k) : '';
    clueNodes.push(t);
  });
  for (let vtx = 0; vtx < g.nV; vtx++) {
    const [cx, cy] = vxy(vtx);
    haloNodes.push(halos.appendChild(svg('circle', { cx, cy, r: 1 })));
    dotNodes.push(dots.appendChild(svg('circle', { cx, cy, r: 0.5 })));
  }
  root.append(guides, hover, lines, crosses, discs, texts, halos, dots);

  // Pixel sizes from the spec (at 96 px cells on a laptop, 76 px on a phone), converted to SVG units.
  let dotR = 0.5, badR = 0.7, haloR = 1.4;
  function sizes() {
    const w = root.getBoundingClientRect().width;
    if (!w) return;
    const k = w / (C * U + 2 * PAD);          // screen px per SVG unit
    const cell = k * U;
    const phone = isPhone();
    const px = (n) => `${(n / k).toFixed(3)}px`;
    const loop = example ? (phone ? 6 : 7) : Math.min(phone ? 8 : 10, Math.max(5, cell * 0.105));
    root.style.setProperty('--sl-loop', px(loop));
    root.style.setProperty('--sl-side', px(2));
    root.style.setProperty('--sl-dash', `${px(phone ? 4 : 5)} ${px(phone ? 7 : 8)}`);
    root.style.setProperty('--sl-cross', px(phone ? 2.2 : 2.5));
    root.style.setProperty('--sl-hit', px(phone ? 32 : 30));
    dotR = Math.max(3, Math.min(phone ? 4.5 : 5, cell * 0.06)) / k;
    badR = (dotR * k + 2) / k;
    haloR = (badR * k + 7) / k;
    dotNodes.forEach((d) => d.setAttribute('r', dotR.toFixed(3)));
    haloNodes.forEach((d) => d.setAttribute('r', haloR.toFixed(3)));
    draw(lastEdges, lastMarks);
  }
  if (window.ResizeObserver) new ResizeObserver(() => requestAnimationFrame(sizes)).observe(root);

  let lastEdges = new Array(g.nE).fill(0), lastMarks = {};
  function draw(edges, marks = {}) {
    lastEdges = edges; lastMarks = marks;
    const st = status(rows, edges);
    const wrong = new Set(marks.wrong ?? []);
    edges.forEach((v, e) => {
      lineNodes[e].classList.toggle('is-on', v === 1);
      lineNodes[e].classList.toggle('is-wrong', v === 1 && wrong.has(e));
      crossNodes[e].classList.toggle('is-on', v === 2);
      crossNodes[e].classList.toggle('is-wrong', v === 2 && wrong.has(e));
      guideNodes[e].classList.toggle('is-hidden', v !== 0);     // the dashed side hides under a line or a cross
    });
    clueNodes.forEach((t, i) => {
      t.classList.toggle('is-met', st.cells[i] === 'met');
      t.classList.toggle('is-over', st.cells[i] === 'over');
      discNodes[i].classList.toggle('is-on', st.cells[i] === 'over');
    });
    const bad = new Set(st.badVerts);
    dotNodes.forEach((d, vtx) => { d.classList.toggle('is-bad', bad.has(vtx)); d.setAttribute('r', (bad.has(vtx) ? badR : dotR).toFixed(3)); });
    haloNodes.forEach((d, vtx) => d.classList.toggle('is-on', bad.has(vtx)));
  }

  if (interactive) {
    // Nearest side to the pointer, if it's close enough. While sliding, positions right next to a dot are
    // skipped: there both directions are equally close.
    const edgeAt = (ev, sliding = false) => {
      const m = root.getScreenCTM();
      if (!m) return -1;
      const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
      const x = pt.x / U, y = pt.y / U;
      if (sliding && Math.abs(x - Math.round(x)) < 0.25 && Math.abs(y - Math.round(y)) < 0.25) return -1;
      let best = -1, bestD = 0.42;
      const rh = Math.round(y), ch = Math.floor(x);
      if (rh >= 0 && rh <= R && ch >= 0 && ch < C) { const d = Math.abs(y - rh); if (d < bestD) { bestD = d; best = g.h(rh, ch); } }
      const cv = Math.round(x), rv = Math.floor(y);
      if (cv >= 0 && cv <= C && rv >= 0 && rv < R) { const d = Math.abs(x - cv); if (d < bestD) { bestD = d; best = g.v(rv, cv); } }
      return best;
    };
    const showHover = (e) => {
      if (e < 0) { hover.classList.remove('is-on'); return; }
      const [x1, y1, x2, y2] = exy(e);
      Object.entries({ x1, y1, x2, y2 }).forEach(([k, v]) => hover.setAttribute(k, v));
      hover.classList.add('is-on');
    };
    let dragging = false, last = -1;
    root.addEventListener('pointerdown', (ev) => {
      if (ev.button > 0) return;
      const e = edgeAt(ev);
      if (e < 0) return;
      ev.preventDefault();
      dragging = true; last = e;
      root.setPointerCapture?.(ev.pointerId);
      onPress(e, ev.shiftKey);
    });
    root.addEventListener('pointermove', (ev) => {
      if (!dragging) { if (ev.pointerType === 'mouse') showHover(edgeAt(ev)); return; }
      const e = edgeAt(ev, true);
      if (e < 0 || e === last) return;
      // Only sides that touch the previous one, so a quick slide can't skip across the grid.
      if (last >= 0 && !g.edgeVerts[e].some((vtx) => g.edgeVerts[last].includes(vtx))) { last = e; return; }
      last = e;
      onDrag(e);
    });
    const end = () => { dragging = false; last = -1; };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
    root.addEventListener('pointerleave', () => showHover(-1));
    root.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }
  return { node: root, draw };
}

export function render(container, puzzle, api) {
  const stages = puzzle.payload?.stages ?? [];
  const N = stages.length;
  const solutions = stages.map((st) => (st.solution ? [...deobfuscate(st.solution, SOLUTION_KEY)].map(Number) : null));
  const blank = (i) => new Array(geometry(stages[i].grid.length, stages[i].grid[0].length).nE).fill(0);

  // Draft: { view: 0 = rules, 1…N = grid; reached: highest grid opened; done: [bool]; edges: [[…]]; spent: [ms] }
  const saved = api.loadDraft();
  let s;
  if (saved && Array.isArray(saved.edges)) s = saved;
  else if (api.isSolved()) s = { view: N, reached: N, done: stages.map(() => true), edges: solutions.map((sol, i) => sol ?? blank(i)) };
  else s = { view: 0, reached: 0, done: stages.map(() => false), edges: stages.map((_, i) => blank(i)) };
  s.spent ??= stages.map(() => 0);
  s.hintsShown ??= stages.map(() => 0);     // hints revealed per grid
  let history = [];
  let marks = {};
  let dragValue = 1;
  let mode = 'line';         // what a tap draws: 'line' or 'cross'

  const nav = el('nav', { class: 'sl-steps', 'aria-label': 'Manches' });
  const timerSlot = el('div', { class: 'cd-task__meta sl-timer' });
  const body = el('div', { class: 'sl-body' });
  const card = el('section', { class: 'cd-card sl-card' }, el('div', { class: 'sl-top' }, nav, timerSlot), body);
  const hintSlot = el('div', { class: 'cd-panel' });
  const root = el('div', { class: 'cd sl' }, card, hintSlot);
  container.append(root);
  api.placeTimer?.(timerSlot);
  api.placeHints?.(hintSlot, { card: true });

  const save = () => api.saveDraft(s);
  const go = (view) => { s.view = view; history = []; marks = {}; save(); draw(); };

  // Time spent on each grid, for the "Grid 1 solved in 2:14" banner. Counts while the grid is open and unsolved.
  const tick = setInterval(() => {
    if (!root.isConnected) { clearInterval(tick); return; }
    if (document.visibilityState === 'hidden' || s.view === 0 || s.done[s.view - 1]) return;
    s.spent[s.view - 1] = (s.spent[s.view - 1] ?? 0) + 1000;
  }, 1000);

  // Extra paid hint: shows which lines and crosses are wrong on the current grid.
  let note = null;
  const wrongOf = (i) => {
    const sol = solutions[i], cur = s.edges[i];
    if (!sol) return [];
    return cur.map((v, e) => ((v === 1 && sol[e] !== 1) || (v === 2 && sol[e] === 1) ? e : -1)).filter((e) => e >= 0);
  };
  // Hints belong to each grid (stages[i].hints): the button always offers the next hint for the grid on screen,
  // and nothing on the rules page.
  const stageHints = (i) => stages[i]?.hints ?? [];
  api.setExtraHint?.([{
    get label() { return `Indice ${s.hintsShown[s.view - 1] + 1} pour la grille ${s.view}`; },
    available: () => s.view > 0 && !s.done[s.view - 1] && s.hintsShown[s.view - 1] < stageHints(s.view - 1).length,
    run: () => { s.hintsShown[s.view - 1]++; save(); drawHints(); },
  }, {
    label: 'Montrer mes erreurs',
    // Offered once the grid has any mark, mistakes or not, so the button itself never gives a mistake away.
    available: () => s.view > 0 && !s.done[s.view - 1] && s.edges[s.view - 1].some((v) => v),
    run: () => {
      const wrong = wrongOf(s.view - 1);
      marks = { wrong };
      draw();
      note = wrong.length ? `${wrong.length} marque${wrong.length > 1 ? 's sont fausses : elles sont' : ' est fausse : elle est'} en rouge.`
        : 'Aucune erreur pour l’instant : chaque trait et chaque croix sont justes.';
      drawNote();
    },
  }]);
  const noteEl = el('p', { class: 'sl-note', role: 'status', 'aria-live': 'polite' });
  const drawNote = () => { noteEl.textContent = note ?? ''; noteEl.hidden = !note; };
  const hintsEl = el('div', { class: 'ch-hints sl-hints' });
  const drawHints = () => {
    const i = s.view - 1;
    const shown = i >= 0 ? stageHints(i).slice(0, s.hintsShown[i]) : [];
    hintsEl.replaceChildren(...shown.map((h, k) => el('p', { class: 'cd-hint' }, el('em', { class: 'cd-hint__label' }, `Indice ${k + 1}`), ' ', h)));
    hintsEl.hidden = !shown.length;
  };

  function drawNav() {
    const item = (view, label, chipText) => {
      const locked = view > s.reached;
      const done = view === 0 ? s.reached > 0 && s.view !== 0 : s.done[view - 1];
      const current = view === s.view;
      const chip = el('span', { class: 'sl-step__chip', 'aria-hidden': 'true' }, done && !current ? icon(ICONS.check, 'sl-step__tick') : chipText);
      return el('button', {
        type: 'button',
        class: `sl-step${current ? ' is-current' : ''}${done ? ' is-done' : ''}${locked ? ' is-locked' : ''}`,
        'aria-current': current ? 'step' : null, 'aria-disabled': locked ? 'true' : null,
        'aria-label': view === 0 ? 'Règles' : `Grille ${view}${s.done[view - 1] ? ', résolue' : locked ? ', verrouillée' : ''}`,
        onclick: () => { if (!locked && !current) go(view); },
      }, chip, el('span', { class: 'sl-step__label' }, label));
    };
    const items = [item(0, 'Règles', '?'), ...stages.map((_, i) => item(i + 1, el('span', {}, 'Grille', el('span', { class: 'sl-step__n' }, ` ${i + 1}`)), String(i + 1)))];
    nav.replaceChildren(...items.flatMap((it, k) => (k ? [el('span', { class: 'sl-steps__link', 'aria-hidden': 'true' }), it] : [it])));
  }

  function drawRules() {
    // Fill the example's numbers from its loop, but leave one cell empty to show that blanks are allowed.
    const edges = exampleEdges();
    const full = cluesFor(3, 3, edges.map(String).join(''));
    const shown = full.map((row, r) => [...row].map((ch, c) => (r === 1 && c === 2 ? '.' : ch)).join(''));
    const ex = board(shown, { example: true, label: 'Exemple : une grille 3 sur 3 résolue' });
    ex.draw(edges);
    // In the example every number is complete, so it shows them in the "done" green, as in the game.
    const rule = (n, title, text) => el('li', { class: 'sl-rule' },
      el('span', { class: `sl-rule__n${n === 3 ? ' sl-rule__n--gold' : ''}`, 'aria-hidden': 'true' }, n),
      el('p', {}, el('strong', {}, title), ' ', text));
    const tile = (ic, strong, rest) => el('div', { class: 'sl-tile' }, ic, el('p', {}, el('strong', {}, strong), ' ', rest));
    const start = el('button', { type: 'button', class: 'sl-start', onclick: () => { s.reached = Math.max(s.reached, 1); go(firstOpen()); } },
      s.reached > 0 ? 'Retour aux grilles' : 'Commencer par la grille 1', icon(ICONS.arrow));
    body.replaceChildren(el('div', { class: 'sl-rules' },
      el('div', { class: 'sl-rules__text' },
        el('span', { class: 'cd-eyebrow' }, 'Comment jouer'),
        el('p', { class: 'sl-rules__lead' }, 'Trace une seule boucle fermée le long des pointillés, de point en point.'),
        el('ol', { class: 'sl-rulelist' },
          rule(1, 'Ni croisement, ni embranchement.', 'À chaque point, soit aucun trait, soit exactement deux traits.'),
          rule(2, 'Les chiffres comptent les côtés.', 'Un chiffre dit combien des quatre côtés de sa case font partie de la boucle. Les cases vides peuvent en avoir n’importe combien.'),
          rule(3, 'Une seule solution.', 'Il n’y a qu’une boucle, et qu’une façon de la tracer.')),
        el('div', { class: 'sl-tiles' },
          tile(el('span', { class: 'sl-tile__ic sl-tile__ic--line', 'aria-hidden': 'true' }), 'Touche un côté', 'pour tracer un trait. Touche encore pour l’effacer.'),
          tile(el('span', { class: 'sl-tile__ic', 'aria-hidden': 'true' }, '• ', icon(ICONS.cross, 'sl-icon sl-icon--cross'), ' •'), 'Passe en ×', 'pour marquer les côtés qui ne sont sûrement pas sur la boucle.'),
          tile(el('span', { class: 'sl-tile__ic sl-tile__ic--slide', 'aria-hidden': 'true' }, '- - - ›'), 'Fais glisser ton doigt', 'pour marquer plusieurs côtés d’un coup.')),
        el('p', { class: 'sl-howto' }, 'Touche un côté pour tracer un trait, encore pour l’effacer. Passe en × pour marquer les côtés hors de la boucle. Fais glisser ton doigt pour en marquer plusieurs d’un coup.')),
      el('figure', { class: 'sl-example' }, ex.node, el('figcaption', {}, 'Un exemple résolu. Compte les côtés autour de chaque chiffre.')),
      el('div', { class: 'sl-rules__foot' },
        el('p', {}, `${N} grille${N > 1 ? 's' : ''}, chacune un peu plus difficile que la précédente. Résous la dernière pour ouvrir la porte.`),
        start)));
  }

  const firstOpen = () => { const i = s.done.findIndex((d) => !d); return i < 0 ? N : i + 1; };

  function drawGrid() {
    const i = s.view - 1;
    const st = stages[i];
    const done = () => s.done[i];
    const apply = (e, value) => {
      if (done() || s.edges[i][e] === value) return;
      history.push([e, s.edges[i][e]]);
      s.edges[i][e] = value;
      marks = {}; note = null;
      after();
    };
    const b = board(st.grid, {
      interactive: true,
      label: `Grille ${i + 1}, ${st.grid.length} sur ${st.grid[0].length}`,
      // A tap puts the current tool's mark (Shift-click: a cross), or takes it away if it's already there.
      // Sliding repeats that.
      onPress: (e, shift) => { const want = shift || mode === 'cross' ? 2 : 1; dragValue = s.edges[i][e] === want ? 0 : want; apply(e, dragValue); },
      onDrag: (e) => apply(e, dragValue),
    });
    const panel = el('div', { class: 'sl-panel' }, b.node);

    const modeBtn = (value, ic, text) => el('button', {
      type: 'button', role: 'radio', class: `sl-mode__btn sl-mode__btn--${value}`, 'aria-checked': String(mode === value),
      onclick: () => { mode = value; modes.querySelectorAll('[role=radio]').forEach((x) => x.setAttribute('aria-checked', String(x.classList.contains(`sl-mode__btn--${mode}`)))); },
    }, icon(ic), text);
    const modes = el('div', { class: 'sl-mode', role: 'radiogroup', 'aria-label': 'Toucher trace' }, modeBtn('line', ICONS.line, 'Trait'), modeBtn('cross', ICONS.cross, 'Croix'));
    const marksDrawn = () => s.edges[i].filter(Boolean).length;
    const undoBtn = el('button', { type: 'button', class: 'sl-pill', onclick: () => {
      const step = history.pop();
      if (!step || done()) return;
      s.edges[i][step[0]] = step[1];
      marks = {}; note = null;
      after();
    } }, icon(ICONS.undo), 'Annuler');
    let clearArmed = 0;
    const clearBtn = el('button', { type: 'button', class: 'sl-pill', onclick: () => {
      if (done() || !marksDrawn()) return;
      // Ask again only when there's a fair amount to lose.
      if (marksDrawn() > 5 && Date.now() > clearArmed) {
        clearArmed = Date.now() + 3000;
        clearBtn.textContent = 'Touche encore pour effacer';
        clearBtn.classList.add('is-armed');
        setTimeout(() => { clearBtn.textContent = 'Effacer la grille'; clearBtn.classList.remove('is-armed'); }, 3000);
        return;
      }
      clearArmed = 0;
      history = []; s.edges[i] = blank(i); marks = {}; note = null; after();
    } }, 'Effacer la grille');
    const legendRow = (sw, long, short) => el('li', {}, sw, el('span', { class: 'sl-legend__long' }, long), el('span', { class: 'sl-legend__short' }, short));
    const legend = el('div', { class: 'sl-legend' },
      el('span', { class: 'cd-eyebrow sl-legend__title' }, 'La grille t’aide'),
      el('ul', {},
        legendRow(el('span', { class: 'sl-sw sl-sw--met' }, '2'), 'Vert : ce chiffre a tous ses côtés', 'Complet'),
        legendRow(el('span', { class: 'sl-sw sl-sw--over' }, '0'), 'Bordeaux : trop de côtés', 'Trop de côtés'),
        legendRow(el('span', { class: 'sl-sw sl-sw--dot' }), 'Un point avec plus de deux traits', 'Point à 3+ traits')));
    const win = el('div', { class: 'cd-win sl-win', role: 'status' });

    function after() {
      save();
      b.draw(s.edges[i], marks);
      if (!done() && isSolved(st.grid, s.edges[i])) solvedStage();
      refresh();
      api.refreshHints?.();
    }
    function refresh() {
      panel.classList.toggle('is-done', done());
      modes.querySelectorAll('button').forEach((x) => { x.disabled = done(); });
      undoBtn.disabled = done() || !history.length;
      clearBtn.disabled = done() || !marksDrawn();
      drawNote();
      if (!done()) { win.hidden = true; return; }
      win.hidden = false;
      const last = i + 1 === N;
      const time = s.spent[i] ? ` en ${formatDuration(s.spent[i])}` : '';
      win.replaceChildren(...[
        el('div', {},
          el('span', { class: 'cd-win__eyebrow' }, `Grille ${i + 1} résolue${time}`),
          el('p', { class: 'cd-win__title' }, last ? 'Une boucle parfaite. La porte est ouverte.' : i + 2 === N ? 'Deux boucles de faites. La dernière est la plus dure.' : 'Une boucle de faite. La suivante est un peu plus dure.')),
        last ? (api.hasCelebration?.() ? el('button', { type: 'button', class: 'cd-win__btn', onclick: (ev) => { api.celebrate?.(); ev.currentTarget.remove(); } }, 'Récupérer ta récompense') : null)
          : el('button', { type: 'button', class: 'cd-win__btn sl-win__btn', onclick: () => go(i + 2) }, `Grille ${i + 2}`, icon(ICONS.arrow)),
      ].filter(Boolean));
    }
    function solvedStage() {
      s.done[i] = true;
      // Tidy: crosses are only notes, drop them from the finished grid.
      s.edges[i] = s.edges[i].map((v) => (v === 1 ? 1 : 0));
      s.reached = Math.max(s.reached, Math.min(N, i + 2));
      history = [];
      save();
      b.draw(s.edges[i]);
      drawNav();
      if (i + 1 === N) api.onSolved();     // the last grid opens the door; the banner then offers the reward
    }
    const tools = el('div', { class: 'sl-tools' },
      el('div', { class: 'sl-mode-wrap' },
        el('span', { class: 'sl-label' }, 'Toucher trace'),
        modes,
        el('p', { class: 'sl-shortcut' }, 'Raccourci : maintiens Maj pour placer une croix.')),
      el('div', { class: 'sl-actions' }, undoBtn, clearBtn),
      noteEl,
      hintsEl,
      legend);
    body.replaceChildren(el('div', { class: 'sl-play' },
      el('div', { class: 'sl-head' },
        el('span', { class: 'cd-eyebrow' }, `Grille ${i + 1} sur ${N}`),
        el('h3', { class: 'sl-head__title' }, titleNodes(st.title ?? `Grille ${i + 1}`))),
      panel,
      tools),
    win);
    b.draw(s.edges[i], marks);
    refresh();
    drawHints();
  }

  function draw() {
    api.ownsReward?.(s.view === N);    // the last grid's banner holds "Collect your reward"
    drawNav();
    if (s.view === 0) drawRules(); else drawGrid();
    api.refreshHints?.();
  }
  draw();
}

export function validate(puzzle) {
  const stages = puzzle.payload?.stages;
  if (!Array.isArray(stages) || !stages.length) return ['payload.stages needs at least one grid'];
  const errors = [];
  stages.forEach((st, i) => {
    const rows = st.grid;
    if (!Array.isArray(rows) || !rows.length || rows.some((r) => r.length !== rows[0].length || /[^.0-3]/.test(r))) {
      errors.push(`stage ${i + 1}: grid rows must all have the same length and only use . 0 1 2 3`);
      return;
    }
    const { count, solution } = countSolutions(rows, 2);
    if (count !== 1) errors.push(`stage ${i + 1}: the grid has ${count === 0 ? 'no solution' : 'more than one solution'}`);
    if (!st.solution) errors.push(`stage ${i + 1}: solution is missing (needed for the "Show my mistakes" hint)`);
    else if (solution && deobfuscate(st.solution, SOLUTION_KEY) !== solution) errors.push(`stage ${i + 1}: the stored solution doesn't match the grid`);
  });
  return errors;
}
