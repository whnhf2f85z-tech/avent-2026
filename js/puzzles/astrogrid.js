// Astrogrid: complete the scan of an asteroid. Each face cell says how deep the first ore lies on its line:
// grey = at the surface, 1–6 = after that many rock blocks, – = no ore at all. Opposite faces look along the
// same line from both ends. Solved by playing (one solution, deducible). Generate with scripts/generate-astrogrid.js.
// payload: { "size": 7, "faces": { "top": "..S-3..", … }, "solution": "…obfuscated…" }

import { CONFIG } from '../../config.js';
import { el } from '../ui.js';
import { formatChf } from '../credit.js';
import { deobfuscate } from '../answers.js';
import { FACES, deduce, easiestCell, lineOf, step } from '../astrogrid-core.js';
import { feedbackLine } from './common.js';
import { guide, replayButton } from './guide.js';
import * as store from '../storage.js';

export const SOLUTION_KEY = 'astrogrid';

const LABEL = { top: 'Dessus', left: 'Gauche', front: 'Devant', right: 'Droite', back: 'Arrière', bottom: 'Dessous' };
// Where each face sits in the unfolded net (column, row) and what lies beyond each of its edges.
const NET = { top: [2, 1], left: [1, 2], front: [2, 2], right: [3, 2], back: [4, 2], bottom: [2, 3] };
const BEYOND = {
  front: { up: 'top', down: 'bottom', left: 'left', right: 'right' },
  left: { up: 'top', down: 'bottom', left: 'back', right: 'front' },
  right: { up: 'top', down: 'bottom', left: 'front', right: 'back' },
  back: { up: 'top', down: 'bottom', left: 'right', right: 'left' },
  top: { up: 'back', down: 'front', left: 'left', right: 'right' },
  bottom: { up: 'front', down: 'back', left: 'left', right: 'right' },
};

/** The cell on the opposite face that looks along the same line. */
function partner(face, i, j, n) {
  switch (face) {
    case 'front': return ['back', i, n - 1 - j];
    case 'back': return ['front', i, n - 1 - j];
    case 'left': return ['right', i, n - 1 - j];
    case 'right': return ['left', i, n - 1 - j];
    case 'top': return ['bottom', n - 1 - i, j];
    case 'bottom': return ['top', n - 1 - i, j];
  }
}

// A guided 3 × 3 × 3 example comes first when the content file sets "example": true (once per device; it can be
// replayed from the button above the real puzzle).

/** Ore blocks revealed by the clues on screen: each clue fixes the first ore of its line ('S' = depth 0). */
function oreFromClues(n, valueOf) {
  const ore = new Set();
  for (const f of FACES) for (let k = 0; k < n * n; k++) {
    const v = valueOf(f, k);
    if (!v || v === '.' || v === '-') continue;
    const d = v === 'S' ? 0 : Number(v);
    if (!(d >= 0 && d < n)) continue;
    const vox = lineOf(f, Math.floor(k / n), k % n, n)[d];
    if (vox) ore.add(vox.join(','));
  }
  return ore;
}
/** Small gold cubes for those ore blocks, placed inside the see-through 3D asteroid. */
function oreNodes(n, ore) {
  return [...ore].map((key) => {
    const [x, y, z] = key.split(',').map(Number);
    const pos = `--vx:${(x + 0.5) / n - 0.5};--vy:${(y + 0.5) / n - 0.5};--vz:${0.5 - (z + 0.5) / n};--n:${n}`;
    return el('div', { class: 'astro3d__ore', style: pos, 'aria-hidden': 'true' },
      ...['f', 'b', 'l', 'r', 't', 'd'].map((s) => el('span', { class: `astro3d__orefce astro3d__orefce--${s}` })));
  });
}

export function render(container, puzzle, api) {
  const flag = `guide-${api.day}`;
  const start = () => { container.replaceChildren(); renderReal(container, puzzle, api, puzzle.payload?.example ? runGuide : null); };
  const runGuide = () => guide(container, exampleOptions(() => { store.setFlag(flag); start(); }));
  if (puzzle.payload?.example && !store.getFlag(flag) && !api.isSolved()) runGuide(); else start();
}

// The example asteroid: 3 × 3 × 3 with two ore blocks, one in the very centre and one at the top-left corner of
// the front face. Clues from astrogrid-core (cluesOf); the three cells marked '.' are the ones to find.
const EX = {
  top: '----1-S--', left: '--S-1----', front: 'S---1----',
  right: '2---1----', back: '--.-.-.--', bottom: '2---1----',
};
function exampleBoard() {
  const cells = {};
  const paint = (cell, v) => {
    cell.classList.toggle('is-surface', v === 'S');
    cell.textContent = v === 'S' ? '' : v === '-' ? '–' : v === '.' ? '' : v;
  };
  const node = el('div', { class: 'gx gx--astro', 'aria-label': 'Astéroïde d’exemple, 3 × 3 × 3, déplié en 6 faces' },
    ...FACES.map((f) => el('div', { class: 'gx__face', style: `grid-column:${NET[f][0]};grid-row:${NET[f][1]}` },
      el('span', { class: 'gx__label' }, LABEL[f]),
      el('div', { class: 'gx__facegrid' }, ...[...EX[f]].map((ch, k) => {
        const id = `${f}:${Math.floor(k / 3)},${k % 3}`;
        const cell = el('span', { class: `gx__cell${ch === '.' ? ' is-empty' : ''}` });
        paint(cell, ch);
        cells[id] = cell;
        return cell;
      })))));
  // Look-only 3D view of the same little asteroid (what is filled in so far, and the cells of the current step).
  const values = Object.fromEntries(FACES.map((f) => [f, [...EX[f]]]));
  let marks = {};
  let rot = { x: -24, y: -34 };
  const cube = el('div', { class: 'astro3d__cube' });
  const scene = el('div', { class: 'astro3d__scene gx3d__scene' }, cube);
  const NORMAL = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, -1, 0], bottom: [0, 1, 0] };
  const facing = (f) => {
    const [x, y, z] = NORMAL[f]; const a = (rot.x * Math.PI) / 180, b = (rot.y * Math.PI) / 180;
    return y * Math.sin(a) + (-x * Math.sin(b) + z * Math.cos(b)) * Math.cos(a);
  };
  const spin = (animate = false) => {
    cube.classList.toggle('is-animating', animate);
    cube.style.transform = `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`;
    const show = () => { for (const face of cube.children) if (face.dataset.face) face.style.visibility = facing(face.dataset.face) > 0.03 ? 'visible' : 'hidden'; };
    if (animate) { for (const face of cube.children) if (face.dataset.face) face.style.visibility = 'visible'; clearTimeout(spin.t); spin.t = setTimeout(show, 620); } else show();
  };
  const build = () => {
    cube.replaceChildren(...FACES.map((f) => el('div', { class: `astro3d__face astro3d__face--${f}`, style: '--n:3', 'data-face': f },
      values[f].map((v, k) => {
        const id = `${f}:${Math.floor(k / 3)},${k % 3}`;
        const cls = ['astro3d__cell'];
        if (v === 'S') cls.push('is-surface');
        if (id === marks.target) cls.push('is-selected');
        if ((marks.partner ?? []).includes(id)) cls.push('is-partner');
        if ((marks.cross ?? []).includes(id)) cls.push('is-crossing');
        return el('span', { class: cls.join(' ') }, v === 'S' || v === '.' ? '' : v === '-' ? '–' : v);
      }))), ...oreNodes(3, oreFromClues(3, (f, k) => values[f][k])));
    spin();
  };
  let drag = null;
  scene.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, rot: { ...rot } }; scene.setPointerCapture?.(e.pointerId); });
  scene.addEventListener('pointermove', (e) => {
    if (!drag) return;
    rot = { x: Math.max(-90, Math.min(90, drag.rot.x - (e.clientY - drag.y) * 0.5)), y: drag.rot.y + (e.clientX - drag.x) * 0.5 };
    spin();
  });
  for (const ev of ['pointerup', 'pointercancel']) scene.addEventListener(ev, () => { drag = null; });
  const VIEWS = { Devant: [0, 0], Droite: [0, -90], Arrière: [0, 180], Gauche: [0, 90], Dessus: [-90, 0], Dessous: [90, 0] };
  const view3D = el('div', { class: 'astro3d gx3d', hidden: true },
    el('p', { class: 'astro3d__help' }, 'Fais glisser pour tourner l’astéroïde. À l’intérieur, en or : les deux blocs de minerai. Les couleurs de l’étape en cours y sont aussi.'),
    scene,
    el('div', { class: 'astro3d__views' }, Object.entries(VIEWS).map(([name, [x, y]]) =>
      el('button', { type: 'button', class: 'btn btn--outline astro3d__view', onclick: () => { rot = { x, y }; spin(true); } }, name))));
  let in3D = false;
  const toggle = el('button', { type: 'button', class: 'gx3d__toggle', 'aria-pressed': 'false' });
  const drawToggle = () => {
    toggle.textContent = in3D ? '← Revenir au patron' : '🧊 Voir l’astéroïde en 3D';
    toggle.setAttribute('aria-pressed', String(in3D));
    node.hidden = in3D;
    view3D.hidden = !in3D;
  };
  toggle.addEventListener('click', () => { in3D = !in3D; if (in3D) build(); drawToggle(); });
  drawToggle();
  const wrap = el('div', { class: 'gx3d__wrap' }, node, view3D, toggle);
  return {
    node: wrap,
    set: (id, v) => {
      paint(cells[id], v); cells[id].classList.remove('is-empty'); cells[id].classList.add('is-filled');
      const [f, rc] = id.split(':'); const [i, j] = rc.split(',').map(Number); values[f][i * 3 + j] = v;
      if (in3D) build();
    },
    mark: (m) => {
      marks = m;
      const { target, partner = [], cross = [] } = m;
      for (const [id, cell] of Object.entries(cells)) {
        cell.classList.toggle('is-target', id === target);
        cell.classList.toggle('is-partner', partner.includes(id));
        cell.classList.toggle('is-cross', cross.includes(id));
      }
      if (in3D) build();
    },
  };
}
function exampleOptions(onDone) {
  const sw = el('span', { class: 'gx__sw', 'aria-hidden': 'true' });
  return {
    title: el('span', {}, 'Un petit astéroïde, ', el('em', {}, 'pas à pas')),
    intro: ['Cet astéroïde est un cube de 3 × 3 × 3 blocs, déplié en 6 faces. Chaque case regarde droit vers l’intérieur, à travers une ligne de 3 blocs, et dit à quelle profondeur se trouve le premier minerai.',
      'Deux cases sur des faces opposées regardent la même ligne, depuis ses deux bouts. C’est la clé de tout. Le bouton « Voir l’astéroïde en 3D » montre le cube replié, pour bien voir quelle face est en face de quelle autre.'],
    legend: el('p', { class: 'gx__legend' },
      el('span', {}, sw, ' minerai en surface'), el('span', {}, el('b', {}, '1'), ' un bloc de roche, puis du minerai'),
      el('span', {}, el('b', {}, '2'), ' deux blocs de roche, puis du minerai'), el('span', {}, el('b', {}, '–'), ' aucun minerai sur la ligne')),
    board: exampleBoard(),
    keys: [{ value: 'S', label: el('span', { class: 'gx__sw' }), aria: 'Minerai en surface' }, { value: '1', label: '1' }, { value: '2', label: '2' }, { value: '-', label: '–', aria: 'Aucun minerai' }],
    steps: [
      { cell: 'back:2,0', value: '-', partner: ['front:2,2'], text: 'La case qui clignote, sur l’Arrière, regarde la même ligne que la case dorée sur le Devant, depuis l’autre bout. Le Devant dit « – » : aucun minerai sur toute la ligne. Vue de l’autre côté, c’est donc « – » aussi.' },
      { cell: 'back:1,1', value: '1', partner: ['front:1,1'], cross: ['top:0,1'], text: ['Au centre, le Devant dit 1 : un bloc de roche, puis du minerai au milieu du cube. Depuis l’Arrière, il faut savoir si le premier bloc (au fond) est du minerai. ', 'La case verte du Dessus traverse justement ce bloc, et elle dit « – » : pas de minerai. Donc un bloc de roche, puis le minerai du milieu : 1.'] },
      { cell: 'back:0,2', value: '2', partner: ['front:0,0'], cross: ['left:0,0', 'left:0,1'], text: ['Le Devant dit S : le minerai est en surface, tout au bout de cette ligne côté Devant. Depuis l’Arrière, il faut traverser deux blocs avant d’y arriver. ', 'Les deux cases vertes de Gauche traversent ces deux blocs, et disent « – » : ce sont de la roche. Deux blocs de roche, puis le minerai : 2.'] },
    ],
    outro: 'C’est toute la méthode : une case et sa partenaire en face voient la même ligne, et les lignes qui la croisent disent quels blocs sont de la roche. Le vrai astéroïde fait 7 × 7 × 7, mais il se résout de la même façon.',
    onDone,
  };
}

function renderReal(container, puzzle, api, replay) {
  const p = puzzle.payload ?? {};
  const n = p.size ?? 7;
  const given = p.faces;
  const solution = p.solution ? JSON.parse(deobfuscate(p.solution, SOLUTION_KEY)) : null;
  const feedback = feedbackLine();
  const wrap = el('div', { class: 'astro' });
  const hintSlot = el('div', { class: 'hint-slot' });
  const timerSlot = el('div', { class: 'timer-slot' });
  const draft = api.loadDraft();

  // entries[face] = array of n*n chars ('' = empty); givens are never stored here
  const entries = Object.fromEntries(FACES.map((f) => [f, draft?.entries?.[f]?.split('|') ?? Array(n * n).fill('')]));
  const revealed = new Set(draft?.revealed ?? []);
  const history = [];
  let sel = null;          // [face, i, j]
  let current = 'front';   // face shown in single-face (phone) view
  let done = api.isSolved() && !draft;
  if (done && solution) FACES.forEach((f) => { entries[f] = [...solution[f]].map((ch, k) => (given[f][k] === '.' ? ch : '')); });

  const valueAt = (f, k) => (given[f][k] !== '.' ? given[f][k] : entries[f][k]);
  const save = () => api.saveDraft(done ? null : { entries: Object.fromEntries(FACES.map((f) => [f, entries[f].join('|')])), revealed: [...revealed] });

  // ---- DOM ----
  const wide = matchMedia('(min-width: 860px)');
  const board = el('div', { class: 'astro__board' });
  const faceEls = {};
  const cellEls = {};
  for (const f of FACES) {
    cellEls[f] = [];
    const grid = el('div', { class: 'astro__face', style: `--n:${n};grid-column:${NET[f][0]};grid-row:${NET[f][1]}`, 'data-face': f });
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const k = i * n + j;
      const isGiven = given[f][k] !== '.';
      const cell = el('button', {
        type: 'button', class: `astro__cell${isGiven ? ' is-given' : ''}`,
        onclick: () => { sel = [f, i, j]; draw(); },
      });
      cellEls[f].push(cell);
      grid.append(cell);
    }
    faceEls[f] = el('div', { class: 'astro__facewrap', style: `grid-column:${NET[f][0]};grid-row:${NET[f][1]}` },
      el('span', { class: 'astro__facename' }, LABEL[f]), grid);
    board.append(faceEls[f]);
  }

  // Phone: mini net to pick a face, and labels for the neighbouring faces around the big one.
  const mini = el('div', { class: 'astro__mini' }, FACES.map((f) => el('button', {
    type: 'button', class: 'astro__minibtn', style: `grid-column:${NET[f][0]};grid-row:${NET[f][1]}`,
    onclick: () => { current = f; draw(); },
  }, LABEL[f])));
  const edge = (dir) => el('button', { type: 'button', class: `astro__edge astro__edge--${dir}`, onclick: () => { current = BEYOND[current][dir]; draw(); } });
  const edges = { up: edge('up'), down: edge('down'), left: edge('left'), right: edge('right') };
  const stage = el('div', { class: 'astro__stage' }, edges.up, edges.left, board, edges.right, edges.down);

  const keys = ['S', ...Array.from({ length: n - 1 }, (_, i) => String(i + 1)), '-'];
  const pad = el('div', { class: 'astro__pad' },
    keys.map((v) => el('button', { type: 'button', class: `astro__key${v === 'S' ? ' astro__key--surface' : ''}`, 'aria-label': v === 'S' ? 'Minerai en surface' : v === '-' ? 'Pas de minerai' : `Profondeur ${v}`, onclick: () => input(v) },
      v === 'S' ? el('span', { class: 'astro__swatch' }) : v === '-' ? '–' : v)),
    el('button', { type: 'button', class: 'astro__key astro__key--tool', onclick: () => input(''), 'aria-label': 'Effacer' }, '⌫'),
    el('button', { type: 'button', class: 'astro__key astro__key--tool', onclick: undo, 'aria-label': 'Annuler' }, '↶'));

  const status = el('p', { class: 'astro__status' });
  const lineInfo = el('p', { class: 'astro__lineinfo', 'aria-live': 'polite' });
  const pairNote = el('p', { class: 'astro__pairnote', hidden: true },
    el('span', { class: 'astro__pairswatch', 'aria-hidden': 'true' }),
    'Les cases rouges forment une paire impossible : les deux bouts d’une même ligne ne peuvent pas être justes tous les deux. Au moins l’un est faux, pas forcément les deux.');

  // "Check my scan": compares what's filled so far with the solution (no positions given away).
  const checkBtn = el('button', { type: 'button', class: 'btn btn--primary', onclick: () => {
    if (done || !solution) return;
    // A check only ever gives counts: clear any red stripes left over from the "Show my mistakes" hint.
    allRight = false;
    if (wrongMarks.size) { wrongMarks = new Set(); draw(); }
    let wrong = 0, empty = 0;
    for (const f of FACES) for (let k = 0; k < n * n; k++) {
      if (given[f][k] !== '.') continue;
      if (!entries[f][k]) empty++;
      else if (entries[f][k] !== solution[f][k]) wrong++;
    }
    if (!wrong && !empty) { changed(); return; }
    const total = FACES.reduce((t, f) => t + [...given[f]].filter((ch) => ch === '.').length, 0);
    if (empty === total) { feedback.info(`Rien de scanné pour l’instant : ${total} cases à remplir.`); return; }
    if (!wrong) feedback.ok(`Tout ce que tu as rempli est juste. Encore ${empty} case${empty > 1 ? 's' : ''} à scanner.`);
    else feedback.no(`${wrong} case${wrong > 1 ? 's ne sont' : ' n’est'} pas encore juste${wrong > 1 ? 's' : ''}${empty ? `, et ${empty} ${empty > 1 ? 'sont encore vides' : 'est encore vide'}` : ''}. Continue à creuser !`);
  } }, 'Vérifier mon scan');

  function input(v) {
    if (done || !sel) return;
    const [f, i, j] = sel;
    const k = i * n + j;
    if (given[f][k] !== '.') return;
    history.push(JSON.stringify(entries));
    entries[f][k] = entries[f][k] === v ? '' : v;
    revealed.delete(`${f}${k}`);
    wrongMarks.delete(`${f}${k}`);
    allRight = false;
    if (hintMark && hintMark.target[0] === f && hintMark.target[1] === k) hintMark = null;
    changed();
  }
  function undo() {
    if (done || !history.length) return;
    const prev = JSON.parse(history.pop());
    FACES.forEach((f) => { entries[f] = prev[f]; });
    changed();
  }
  function changed() {
    save();
    api.refreshHints?.();
    const filled = FACES.every((f) => [...given[f]].every((ch, k) => ch !== '.' || entries[f][k]));
    if (filled && solution) {
      const right = FACES.every((f) => [...given[f]].every((ch, k) => ch !== '.' || entries[f][k] === solution[f][k]));
      if (right) {
          done = true; sel = null; save();
        feedback.ok('Scan terminé : chaque filon est cartographié !');
        setTimeout(() => api.onSolved(), 900);
      } else {
        feedback.no('Toutes les cases sont remplies, mais certains scans ne collent pas encore. Vérifie les faces opposées !');
      }
    } else feedback.info('');
    draw();
  }

  // Show impossible combinations: a cell and its partner on the opposite face must leave room for each other.
  function clashes() {
    const bad = new Set();
    for (const f of ['front', 'left', 'top']) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const [g, pi, pj] = partner(f, i, j, n);
      const a = valueAt(f, i * n + j), b = valueAt(g, pi * n + pj);
      if (!a || !b) continue;
      const da = a === '-' ? n : a === 'S' ? 0 : Number(a);
      const db = b === '-' ? n : b === 'S' ? 0 : Number(b);
      const ok = (a === '-' && b === '-') || (a !== '-' && b !== '-' && da + db <= n - 1);
      if (!ok) { bad.add(`${f}${i * n + j}`); bad.add(`${g}${pi * n + pj}`); }
    }
    return bad;
  }

  // Which face cells look through each block of the cube: lets us show every line crossing the selected one.
  const blockKey = ([x, y, z]) => `${x},${y},${z}`;
  const seenBy = new Map();
  for (const f of FACES) for (let k = 0; k < n * n; k++) {
    for (const v of lineOf(f, Math.floor(k / n), k % n, n)) {
      const key = blockKey(v);
      if (!seenBy.has(key)) seenBy.set(key, []);
      seenBy.get(key).push(`${f}${k}`);
    }
  }
  /** Cells whose lines cross the line dug from the selected cell (not counting itself and its partner). */
  function crossing() {
    if (!sel) return new Set();
    const [f, i, j] = sel;
    const [pf, pi, pj] = partner(f, i, j, n);
    const out = new Set();
    for (const v of lineOf(f, i, j, n)) for (const id of seenBy.get(blockKey(v))) out.add(id);
    out.delete(`${f}${i * n + j}`);
    out.delete(`${pf}${pi * n + pj}`);
    return out;
  }
  /** "a row on Left and Right, a column on Top and Bottom" */
  function describeCrossing(cross) {
    const rows = [], cols = [];
    for (const f of FACES) {
      const ks = [...cross].filter((id) => id.startsWith(f) && /^\d+$/.test(id.slice(f.length))).map((id) => Number(id.slice(f.length)));
      if (!ks.length) continue;
      (new Set(ks.map((k) => Math.floor(k / n))).size === 1 ? rows : cols).push(LABEL[f]);
    }
    const join = (a) => a.join(' et ');
    return [rows.length ? `une ligne sur ${join(rows)}` : '', cols.length ? `une colonne sur ${join(cols)}` : ''].filter(Boolean).join(', ');
  }

  // ---- 3D view (look only) ----
  let in3D = false;
  let rot = { x: -24, y: -34 };
  const VIEWS = { Devant: [0, 0], Droite: [0, -90], Arrière: [0, 180], Gauche: [0, 90], Dessus: [-90, 0], Dessous: [90, 0] };
  const cube = el('div', { class: 'astro3d__cube' });
  const scene = el('div', { class: 'astro3d__scene' }, cube);
  const view3D = el('div', { class: 'astro3d', hidden: true },
    el('p', { class: 'astro3d__help' }, 'Fais glisser pour tourner l’astéroïde. À l’intérieur, en or : le minerai que tes cases révèlent déjà. Cette vue sert juste à regarder : reviens à la grille pour remplir les cases.'),
    scene,
    el('div', { class: 'astro3d__views' }, Object.entries(VIEWS).map(([name, [x, y]]) =>
      el('button', { type: 'button', class: 'btn btn--outline astro3d__view', onclick: () => { rot = { x, y }; spin(true); } }, name))));
  const toggle3D = el('button', { type: 'button', class: 'btn btn--outline', onclick: () => { in3D = !in3D; if (in3D) build3D(); draw(); } });

  // Outward direction of each face (CSS axes: x right, y down, z towards the viewer).
  const NORMAL = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, -1, 0], bottom: [0, 1, 0] };
  /** How much a face points at the viewer after rotateX(rot.x) rotateY(rot.y): > 0 = facing us. */
  function facing(f) {
    const [x, y, z] = NORMAL[f];
    const a = (rot.x * Math.PI) / 180, b = (rot.y * Math.PI) / 180;
    const z1 = -x * Math.sin(b) + z * Math.cos(b);        // rotateY
    return y * Math.sin(a) + z1 * Math.cos(a);            // rotateX → z
  }
  function spin(animate = false) {
    cube.classList.toggle('is-animating', animate);
    cube.style.transform = `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`;
    // Faces seen edge-on (or from behind) would show up as stray lines: hide them.
    const showFaces = () => { for (const face of cube.children) if (face.dataset.face) face.style.visibility = facing(face.dataset.face) > 0.03 ? 'visible' : 'hidden'; };
    if (animate) { for (const face of cube.children) if (face.dataset.face) face.style.visibility = 'visible'; clearTimeout(spin.t); spin.t = setTimeout(showFaces, 620); }
    else showFaces();
  }
  /** Rebuilds the 6 faces from the current scan (and the selected line's highlights). */
  function build3D() {
    const cross = crossing();
    const pp = sel ? partner(...sel, n) : null;
    cube.replaceChildren(...FACES.map((f) => el('div', { class: `astro3d__face astro3d__face--${f}`, style: `--n:${n}`, 'data-face': f },
      Array.from({ length: n * n }, (_, k) => {
        const v = valueAt(f, k);
        const cls = ['astro3d__cell'];
        if (given[f][k] !== '.') cls.push('is-given');
        if (v === 'S') cls.push('is-surface');
        if (sel && sel[0] === f && sel[1] * n + sel[2] === k) cls.push('is-selected');
        if (pp && pp[0] === f && pp[1] * n + pp[2] === k) cls.push('is-partner');
        if (cross.has(`${f}${k}`)) cls.push('is-crossing');
        return el('span', { class: cls.join(' ') }, v === 'S' || !v ? '' : v === '-' ? '–' : v);
      }))), ...oreNodes(n, oreFromClues(n, valueAt)));
    spin();
  }
  // Drag (mouse or finger) to rotate.
  let drag = null;
  scene.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, rot: { ...rot } }; scene.setPointerCapture?.(e.pointerId); });
  scene.addEventListener('pointermove', (e) => {
    if (!drag) return;
    rot = { x: Math.max(-90, Math.min(90, drag.rot.x - (e.clientY - drag.y) * 0.5)), y: drag.rot.y + (e.clientX - drag.x) * 0.5 };
    spin();
  });
  for (const t of ['pointerup', 'pointercancel']) scene.addEventListener(t, () => { drag = null; });

  function draw() {
    const isWide = wide.matches;
    stage.classList.toggle('is-wide', isWide);
    const bad = clashes();
    pairNote.hidden = !bad.size || done;
    const [sf, si, sj] = sel ?? [];
    const pp = sel ? partner(sf, si, sj, n) : null;
    const cross = crossing();
    for (const f of FACES) {
      faceEls[f].hidden = !isWide && f !== current;
      for (let k = 0; k < n * n; k++) {
        const cell = cellEls[f][k];
        const v = valueAt(f, k);
        cell.textContent = v === 'S' || !v ? '' : v === '-' ? '–' : v;
        cell.classList.toggle('is-surface', v === 'S');
        cell.classList.toggle('is-selected', !!sel && sf === f && si * n + sj === k);
        cell.classList.toggle('is-partner', !!pp && pp[0] === f && pp[1] * n + pp[2] === k);
        cell.classList.toggle('is-crossing', cross.has(`${f}${k}`));
        cell.classList.toggle('is-clue', !!hintMark && hintMark.support.some(([g, kk]) => g === f && kk === k));
        cell.classList.toggle('is-wrong', wrongMarks.has(`${f}${k}`));
        cell.classList.toggle('is-bad', bad.has(`${f}${k}`));
        cell.classList.toggle('is-revealed', revealed.has(`${f}${k}`));
        cell.setAttribute('aria-label', `${LABEL[f]} ligne ${Math.floor(k / n) + 1}, colonne ${(k % n) + 1} : ${v === 'S' ? 'minerai en surface' : v === '-' ? 'pas de minerai' : v ? `profondeur ${v}` : 'vide'}`);
      }
    }
    for (const dir of ['up', 'down', 'left', 'right']) {
      edges[dir].hidden = isWide;
      edges[dir].textContent = `${{ up: '▲ ', down: '▼ ', left: '', right: '' }[dir]}${LABEL[BEYOND[current][dir]]}`;
    }
    mini.hidden = isWide;
    [...mini.children].forEach((b, idx) => {
      b.classList.toggle('is-current', FACES[idx] === current);
      b.classList.toggle('has-line', !!sel && (FACES[idx] === pp?.[0] || [...cross].some((id) => id.startsWith(FACES[idx]))));
    });
    const left = FACES.reduce((s, f) => s + [...given[f]].filter((ch, k) => ch === '.' && !entries[f][k]).length, 0);
    status.textContent = done ? 'Scan terminé.' : `Encore ${left} case${left > 1 ? 's' : ''} à scanner`;
    const clueFaces = hintMark ? [...new Set(hintMark.support.map(([g]) => LABEL[g]))] : [];
    lineInfo.textContent = hintMark && !done
      ? `Coup de pouce : ${hintMark.support.length > 1 ? 'les indices utiles sont' : 'l’indice utile est'} sur ${clueFaces.join(' et ')}.`
      : wrongMarks.size && !done ? `${wrongMarks.size} case${wrongMarks.size > 1 ? 's sont marquées fausses' : ' est marquée fausse'} (hachures rouges).`
      : allRight && !done ? 'Aucune erreur pour l’instant : chaque case remplie est juste.'
      : sel && !done
      ? `En creusant depuis ${LABEL[sf]} : la ligne ressort sur ${LABEL[pp[0]]} (en or) et traverse ${describeCrossing(cross)} (grisé).`
      : 'Touche une case pour voir la ligne qu’elle creuse dans l’astéroïde.';
    pad.classList.toggle('is-disabled', done);
    checkBtn.hidden = done || !solution || in3D;
    drawNudge?.();
    toggle3D.textContent = in3D ? 'Retour à la grille' : 'Voir en 3D';
    view3D.hidden = !in3D;
    for (const part of [mini, stage, lineInfo, pad]) part.classList.toggle('is-hidden-3d', in3D);
  }
  wide.addEventListener?.('change', draw);

  // Keyboard: 0 = ore at the surface, 1–6 = depth, X (or -) = only stone, Delete/Backspace = erase,
  // arrows = move, Cmd/Ctrl+Z = undo. Ignored while typing in a text field or in the 3D view.
  const onKey = (e) => {
    if (!wrap.isConnected) { document.removeEventListener('keydown', onKey); return; }
    if (done || in3D || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (e.key === 'Enter' && !/^(BUTTON|A)$/.test(e.target.tagName)) { e.preventDefault(); checkBtn.click(); return; }
    if (e.metaKey || e.ctrlKey) return;
    const k = e.key;
    let v = null;
    if (k === '0') v = 'S';
    else if (/^[1-9]$/.test(k) && Number(k) <= n - 1) v = k;
    else if (k === 'x' || k === 'X' || k === '-') v = '-';
    else if (k === 'Backspace' || k === 'Delete') v = '';
    if (v !== null) {
      if (!sel) return;
      e.preventDefault();
      input(v);
      return;
    }
    const dir = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[k];
    if (!dir) return;
    e.preventDefault();
    if (!sel) { sel = [current, 0, 0]; draw(); return; }
    sel = step(sel[0], sel[1], sel[2], dir, n);   // past an edge: onto the neighbouring face of the cube
    current = sel[0];                              // phone view follows to that face
    draw();
  };
  document.addEventListener('keydown', onKey);

  // Hints never show a value. 1) "Which cell can I work out now?": highlights the easiest cell to deduce from
  // what's on the board (givens + correctly filled cells) and the clue cells that are enough to do it.
  // 2) "Show my mistakes": marks the cells filled in wrongly. Both are paid like any hint; he picks one.
  let hintMark = null;      // { target: [face, k], support: [[face, k], …] }
  let wrongMarks = new Set();
  let allRight = false;     // "Show my mistakes" found none: say so until the next entry
  const isRight = (f, k) => given[f][k] !== '.' || entries[f][k] === solution[f][k];
  const knownBoard = () => Object.fromEntries(FACES.map((f) => [f,
    [...given[f]].map((ch, k) => (ch !== '.' ? ch : entries[f][k] === solution[f][k] ? entries[f][k] : '.')).join('')]));
  const wrongCells = () => {
    const out = new Set();
    for (const f of FACES) for (let k = 0; k < n * n; k++) if (given[f][k] === '.' && entries[f][k] && entries[f][k] !== solution[f][k]) out.add(`${f}${k}`);
    return out;
  };
  // "Need a nudge?" (next to View in 3D): the cheap one-tap hint. A legend under the buttons explains it.
  const nudgeCost = CONFIG.workOutHintRappen ?? 5;
  const nudgeAvailable = () => !!solution && !done && FACES.some((f) => [...given[f]].some((_, k) => !isRight(f, k)));
  const nudgeBtn = el('button', { type: 'button', class: 'btn btn--outline', onclick: () => {
    if (!nudgeAvailable()) return;
    const mark = easiestCell(knownBoard(), n);
    if (!mark) return;
    api.useHint?.(nudgeCost);
    hintMark = mark;
    const [f, k] = mark.target;
    sel = [f, Math.floor(k / n), k % n];
    current = f;
    draw();
  } });
  const nudgeLegend = el('div', { class: 'astro__nudge', hidden: true, 'aria-live': 'polite' },
    el('span', {}, el('span', { class: 'astro__nudgeswatch astro__nudgeswatch--blue', 'aria-hidden': 'true' }), 'Bleu : une case que tu peux trouver maintenant'),
    el('span', {}, el('span', { class: 'astro__nudgeswatch astro__nudgeswatch--green', 'aria-hidden': 'true' }), 'Vert : les indices qui suffisent pour la trouver'));
  const drawNudge = () => {
    const paid = api.hintIsPaid?.() ?? false;
    nudgeBtn.hidden = !nudgeAvailable() || in3D;
    nudgeBtn.textContent = `Un coup de pouce ? · ${paid ? `−${formatChf(nudgeCost)}` : 'gratuit'}`;
    nudgeLegend.hidden = !hintMark || done || in3D;
  };

  if (solution) api.setExtraHint?.([
    {
      label: 'Montrer mes erreurs',
      // Offered once any cell is filled in, mistakes or not, so the button itself never gives a mistake away.
      available: () => !done && FACES.some((f) => [...given[f]].some((ch, k) => ch === '.' && entries[f][k])),
      run: () => { wrongMarks = wrongCells(); allRight = !wrongMarks.size; draw(); },
    },
  ]);

  container.append(wrap);
  wrap.append(
    replay ? replayButton(replay) : '',
    el('div', { class: 'rules-box' },
      el('p', {}, el('strong', {}, 'Comment jouer : '), `cet astéroïde est un cube de ${n}×${n}×${n}, déplié en 6 faces. Chaque case indique à quelle profondeur se trouve le premier minerai sur la ligne droite qui part d’elle vers l’intérieur :`),
      el('p', { class: 'astro__legend' },
        el('span', {}, el('span', { class: 'astro__swatch' }), ' minerai en surface'),
        el('span', {}, el('b', {}, '3'), ' trois blocs de roche, puis du minerai'),
        el('span', {}, el('b', {}, '–'), ' pas de minerai sur toute la ligne')),
      el('p', { class: 'small' }, 'Remplis chaque case manquante. Touche une case pour voir sa ligne : sa partenaire sur la face opposée est en or, et les lignes et colonnes traversées sont grisées.'),
      el('p', { class: 'small' }, 'Si les deux bouts d’une même ligne ne collent pas (par ex. 5 face à 5 sur une ligne de 7 blocs, ou un tiret face à un chiffre), les deux cases deviennent rouges : au moins l’une est fausse, pas forcément les deux.'),
      el('p', { class: 'small' }, `Au clavier : 0 = minerai en surface, 1–${n - 1} = profondeur, X = que de la roche, Suppr = effacer, flèches pour bouger, Entrée = vérifier.`)),
    timerSlot,
    mini,
    stage,
    lineInfo,
    pairNote,
    status,
    pad,
    view3D,
    el('div', { class: 'astro__actions' }, checkBtn, toggle3D, nudgeBtn),
    nudgeLegend,
    feedback.node,
    hintSlot);
  api.placeHints?.(hintSlot);
  api.placeTimer?.(timerSlot);
  draw();
  if (done) feedback.info('Déjà résolue. Voici le scan complet.');
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const n = p.size ?? 7;
  const errors = [];
  if (!p.faces || FACES.some((f) => typeof p.faces[f] !== 'string' || p.faces[f].length !== n * n)) return [`payload.faces needs 6 faces of ${n * n} characters`];
  const check = deduce(p.faces, n);
  if (check.contradiction) errors.push('the given clues contradict each other');
  if (!check.complete) errors.push('some missing clues cannot be deduced (more than one solution)');
  if (!p.solution) errors.push('payload.solution is missing');
  return errors;
}
