// Matching in columns: the facts stay put; next to each fact he drags the right name (and, optionally, the right
// picture) into place. Names and pictures are separate columns, each shuffled, so both must be matched.
// Drag a tile onto another tile in the same column to swap them, or tap one and then the other.
// "Check my matches" only gives counts. Paid extra hint: lock in one correct row.
// payload: {
//   "prompt": "Which aircraft goes with each fact?",   // optional
//   "facts": ["Two full passenger decks…", …],         // shown in this order
//   "choices": ["Airbus A380", …],                      // one per fact (shuffled on screen)
//   "pictures": ["plane-01.jpg", …],                    // optional third column, one per fact (neutral file names!)
//   "labels": { "fact": "Fact", "choice": "Aircraft", "picture": "Picture" },   // optional column titles
//   "credits": [{ "by": "…", "license": "CC BY 2.0", "source": "https://…" }],   // optional, shown after solving
//   "feedback": "count"                                 // "count" (default) | "positions" (also ticks right tiles)
// }
// answers.private.json: { "pairs": ["Airbus A380", …], "pictures": ["plane-07.jpg", …] }  (fact 1, fact 2, …)

import { el } from '../ui.js';
import { encodeParts, partMatches } from '../answers.js';
import { feedbackLine, openZoom, shuffled } from './common.js';

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const facts = p.facts ?? [];
  const n = facts.length;
  const hasPics = Array.isArray(p.pictures) && p.pictures.length === n;
  const labels = { fact: 'Indice', choice: 'Nom', picture: 'Image', ...p.labels };
  const mode = p.feedback ?? 'count';
  const feedback = feedbackLine();
  const ans = puzzle.answer ?? {};
  const right = {
    name: (i, v) => partMatches(ans, i, v),
    pic: (i, v) => hasPics && partMatches(ans.pictures, i, v),
  };
  const pool = { name: p.choices ?? [], pic: hasPics ? p.pictures : [] };
  const correctFor = (col, i) => pool[col].find((v) => right[col](i, v));
  const cols = hasPics ? ['name', 'pic'] : ['name'];

  // State: what sits in each row of each column.
  const draft = api.loadDraft();
  const valid = (arr, col) => Array.isArray(arr) && arr.length === n && [...arr].sort().join('|') === [...pool[col]].sort().join('|');
  const rowRight = (i) => cols.every((c) => right[c](i, state[c][i]));
  const state = {};
  let locked = new Set(Array.isArray(draft?.locked) ? draft.locked : []);
  let done = false;
  let marked = false;
  for (const c of cols) {
    const saved = draft?.[c];
    if (valid(saved, c)) state[c] = [...saved];
    else {
      state[c] = shuffled(pool[c]);
      for (let k = 0; k < 10 && state[c].filter((v, i) => right[c](i, v)).length > 2; k++) state[c] = shuffled(pool[c]);
    }
  }
  if (api.isSolved() && !draft) { for (const c of cols) state[c] = facts.map((_, i) => correctFor(c, i)); done = true; }

  const save = () => api.saveDraft(done ? null : { ...Object.fromEntries(cols.map((c) => [c, state[c]])), locked: [...locked] });

  const table = el('div', { class: `match${hasPics ? ' match--pics' : ''}`, role: 'table' });
  const checkBtn = el('button', { type: 'button', class: 'btn btn--primary', onclick: check }, 'Vérifier mes associations');
  const credits = el('div', { class: 'match__credits' });
  let selected = null;     // { col, i }

  function tileContent(col, v) {
    if (col === 'pic') return el('img', { src: api.asset(v), alt: 'Un avion', draggable: 'false' });
    return el('span', {}, v);
  }

  function draw() {
    const head = el('div', { class: 'match__row match__row--head', role: 'row' },
      el('span', { role: 'columnheader' }, labels.fact),
      el('span', { role: 'columnheader' }, labels.choice),
      hasPics ? el('span', { role: 'columnheader' }, labels.picture) : null);
    const rows = facts.map((fact, i) => {
      const lock = locked.has(i);
      const tiles = cols.map((col) => {
        const v = state[col][i];
        const ok = done || lock || (marked && right[col](i, v));
        const sel = selected && selected.col === col && selected.i === i;
        return el('button', {
          type: 'button', role: 'cell',
          class: `match__tile match__tile--${col}${ok ? ' is-right' : ''}${lock ? ' is-locked' : ''}${sel ? ' is-selected' : ''}`,
          'data-col': col, 'data-i': i, disabled: done || lock ? true : null,
          'aria-label': `${col === 'pic' ? 'Image' : v} à côté de l’indice ${i + 1}${sel ? ', sélectionné' : ''}`,
        }, tileContent(col, v));
      });
      return el('div', { class: `match__row${rowRight(i) && (done || lock) ? ' is-done' : ''}`, role: 'row' },
        el('div', { class: 'match__fact', role: 'cell' }, el('span', { class: 'match__num', 'aria-hidden': 'true' }, i + 1), el('span', {}, fact)),
        ...tiles);
    });
    table.replaceChildren(head, ...rows);
    checkBtn.hidden = done;
  }

  function swap(col, a, b) {
    if (a === b || locked.has(a) || locked.has(b)) return;
    [state[col][a], state[col][b]] = [state[col][b], state[col][a]];
    marked = false;
    feedback.info('');
    save();
    api.refreshHints?.();
  }

  // Tap: select, then tap another tile in the same column to swap. Tapping a selected picture enlarges it.
  function tap(col, i) {
    if (done || locked.has(i)) return;
    if (selected && selected.col === col && selected.i !== i) { swap(col, selected.i, i); selected = null; }
    else if (selected && selected.col === col && selected.i === i) {
      if (col === 'pic') openZoom(api.asset(state.pic[i]), 'Un avion');
      selected = null;
    } else selected = { col, i };
    draw();
  }

  // Drag: pointer events (touch, mouse, pen). The tile follows the finger; drop it on a tile of the same column.
  let drag = null;
  let justDragged = false;
  table.addEventListener('pointerdown', (e) => {
    const tile = e.target.closest('.match__tile');
    if (!tile || tile.disabled || done || e.button > 0) return;
    drag = { tile, col: tile.dataset.col, i: Number(tile.dataset.i), x: e.clientX, y: e.clientY, id: e.pointerId, moving: false, ghost: null, over: null };
  });
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', cancelDrag);
  function onMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!table.isConnected) { cleanup(); return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moving) {
      if (Math.hypot(dx, dy) < 6) return;
      drag.moving = true;
      selected = null;
      const r = drag.tile.getBoundingClientRect();
      drag.ox = drag.x - r.left; drag.oy = drag.y - r.top;
      drag.ghost = drag.tile.cloneNode(true);
      drag.ghost.classList.add('match__ghost');
      Object.assign(drag.ghost.style, { width: `${r.width}px`, height: `${r.height}px` });
      document.body.append(drag.ghost);
      drag.tile.classList.add('is-lifted');
      autoScroll();
    }
    e.preventDefault();
    drag.lastY = e.clientY;
    drag.ghost.style.transform = `translate(${e.clientX - drag.ox}px, ${e.clientY - drag.oy}px)`;
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('.match__tile');
    const target = under && under.dataset.col === drag.col && !under.disabled && under !== drag.tile ? under : null;
    if (drag.over !== target) { drag.over?.classList.remove('is-over'); target?.classList.add('is-over'); drag.over = target; }
  }
  function autoScroll() {
    if (!drag?.moving) return;
    const y = drag.lastY ?? drag.y;
    const edge = 70;
    if (y < edge) window.scrollBy(0, -Math.ceil((edge - y) / 5));
    else if (y > window.innerHeight - edge) window.scrollBy(0, Math.ceil((y - (window.innerHeight - edge)) / 5));
    requestAnimationFrame(autoScroll);
  }
  function onUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.moving) {
      justDragged = true;
      setTimeout(() => { justDragged = false; }, 0);
      const target = drag.over;
      const { col, i } = drag;
      cleanup();
      if (target) swap(col, i, Number(target.dataset.i));
      draw();
    } else drag = null;
  }
  function cancelDrag() { if (drag) { cleanup(); draw(); } }
  function cleanup() {
    drag?.ghost?.remove();
    drag?.tile?.classList.remove('is-lifted');
    drag?.over?.classList.remove('is-over');
    drag = null;
    if (!table.isConnected) {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', cancelDrag);
    }
  }
  table.addEventListener('click', (e) => {
    const tile = e.target.closest('.match__tile');
    if (!tile || justDragged) return;
    tap(tile.dataset.col, Number(tile.dataset.i));
  });

  function check() {
    if (done) return;
    selected = null;
    const counts = Object.fromEntries(cols.map((c) => [c, state[c].filter((v, i) => right[c](i, v)).length]));
    if (cols.every((c) => counts[c] === n)) {
      done = true;
      save();
      draw();
      showCredits();
      feedback.ok(`Les ${n} lignes sont justes. Bien vu !`);
      setTimeout(() => api.onSolved(), 900);
      return;
    }
    if (mode === 'positions') marked = true;
    draw();
    const parts = [`${counts.name} nom${counts.name > 1 ? 's' : ''} sur ${n}`];
    if (hasPics) parts.push(`${counts.pic} image${counts.pic > 1 ? 's' : ''} sur ${n}`);
    feedback.no(`${parts.join(' et ')} à la bonne place${marked ? ' (cochés)' : ''}. Continue !`);
  }

  // Paid hint: put the right name (and picture) next to one fact that isn't fully right yet, and lock that row.
  api.setExtraHint?.([{
    label: 'Valider une ligne juste',
    available: () => !done && facts.some((_, i) => !locked.has(i) && !rowRight(i)),
    run: () => {
      const todo = facts.map((_, i) => i).filter((i) => !locked.has(i) && !rowRight(i));
      const i = todo[Math.floor(Math.random() * todo.length)];
      if (i == null) return;
      for (const c of cols) {
        const from = state[c].indexOf(correctFor(c, i));
        if (from >= 0 && from !== i) [state[c][from], state[c][i]] = [state[c][i], state[c][from]];
      }
      locked.add(i);
      selected = null;
      marked = false;
      save();
      draw();
      feedback.info(`L’indice ${i + 1} a maintenant ${hasPics ? 'son avion et son image' : 'sa bonne réponse'}, validé${hasPics ? 's' : 'e'}.`);
    },
  }]);

  function showCredits() {
    if (!p.credits?.length) return;
    credits.replaceChildren(el('details', {},
      el('summary', {}, 'Crédits photo'),
      el('ul', {}, p.credits.map((c) => el('li', {},
        `${c.by} · `, c.source ? el('a', { href: c.source, target: '_blank', rel: 'noopener' }, c.license) : c.license)))));
  }

  draw();
  if (done) showCredits();
  container.append(el('div', { class: 'match-wrap' },
    p.prompt ? el('p', { class: 'puzzle__question' }, p.prompt) : null,
    el('p', { class: 'small match__help' }, hasPics
      ? 'Fais glisser chaque nom et chaque image à côté de son indice (ou touche-en un, puis un autre dans la même colonne, pour les échanger). Touche une image sélectionnée pour l’agrandir.'
      : 'Fais glisser chaque nom à côté de son indice (ou touche-en un, puis un autre, pour les échanger).'),
    table,
    el('div', { class: 'match__actions' }, checkBtn),
    feedback.node,
    credits));
  if (done && api.isSolved()) feedback.info('Déjà résolue. Voici les bonnes associations.');
}

export function encodeAnswer(puzzle, entry, salt) {
  const p = puzzle.payload ?? {};
  const facts = p.facts ?? [];
  const one = (list, pool, key) => {
    if (!Array.isArray(list) || list.length !== facts.length) throw new Error(`needs "${key}": one for each of the ${facts.length} facts`);
    for (const v of list) if (!pool.includes(v)) throw new Error(`"${v}" is not in the payload's ${key === 'pairs' ? '"choices"' : '"pictures"'}`);
    if (new Set(list).size !== list.length) throw new Error(`"${key}" uses the same one twice`);
  };
  one(entry.pairs, p.choices ?? [], 'pairs');
  const out = encodeParts(entry.pairs, salt);
  if (p.pictures) {
    one(entry.pictures, p.pictures, 'pictures');
    out.pictures = encodeParts(entry.pictures, `${salt}:pictures`);
  }
  return out;
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const errors = [];
  const n = p.facts?.length ?? 0;
  if (!Array.isArray(p.facts) || n < 2) errors.push('payload.facts needs at least 2 facts');
  if (!Array.isArray(p.choices) || p.choices.length !== n) errors.push('payload.choices needs exactly one choice per fact');
  if (new Set(p.choices ?? []).size !== (p.choices ?? []).length) errors.push('payload.choices has duplicates');
  if (p.pictures && p.pictures.length !== n) errors.push('payload.pictures needs exactly one picture per fact');
  return errors;
}
