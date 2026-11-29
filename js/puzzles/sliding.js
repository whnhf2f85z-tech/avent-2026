// Photo puzzle: sliding tiles. Tap a tile in the same row or column as the gap to slide it (several
// tiles move together, like a real 15-puzzle). Solved by playing; no hidden answer.
// payload: {
//   "image": "photo.jpg",
//   "size": 3,               // 3 (easy) … 4 (hard); 2–6 allowed
//   "numbers": false,        // optional: small numbers on the tiles (helps on 4×4)
//   "prompt": "…"            // optional line above the board
// }

import { el } from '../ui.js';
import { feedbackLine } from './common.js';

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const n = Math.min(6, Math.max(2, Number(p.size) || 3));
  const count = n * n;
  const blank = count - 1;
  const src = api.asset(p.image);
  const feedback = feedbackLine();

  const solvedOrder = () => Array.from({ length: count }, (_, i) => i);
  const isSolvedOrder = (o) => o.every((t, i) => t === i);

  /** Shuffle by random legal moves from the solved state, so it is always solvable. */
  function shuffle() {
    const o = solvedOrder();
    let b = blank;
    let prev = -1;
    const steps = count * 15;
    for (let k = 0; k < steps || isSolvedOrder(o); k++) {
      const r = Math.floor(b / n), c = b % n;
      const options = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]
        .filter(([rr, cc]) => rr >= 0 && rr < n && cc >= 0 && cc < n)
        .map(([rr, cc]) => rr * n + cc)
        .filter((q) => q !== prev);
      const q = options[Math.floor(Math.random() * options.length)];
      [o[b], o[q]] = [o[q], o[b]];
      prev = b;
      b = q;
    }
    return o;
  }

  const draft = api.loadDraft();
  const validDraft = Array.isArray(draft?.order) && draft.order.length === count
    && [...draft.order].sort((a, b) => a - b).every((t, i) => t === i);
  let order;
  let moves = 0;
  let done = false;
  if (validDraft && !isSolvedOrder(draft.order)) {
    order = [...draft.order];
    moves = draft.moves ?? 0;
  } else if (api.isSolved()) {
    order = solvedOrder();
    done = true;
  } else {
    order = shuffle();
  }

  const board = el('div', { class: 'sliding', style: `--n:${n}` });
  const movesEl = el('span', { class: 'sliding__moves' });
  const peek = el('img', { class: 'sliding__peek', src, alt: '', hidden: true, draggable: 'false' });
  board.append(peek);

  // One element per tile; its home position decides which part of the photo it shows.
  const tiles = Array.from({ length: count }, (_, id) => {
    const r = Math.floor(id / n), c = id % n;
    const tile = el('button', {
      type: 'button', class: `sliding__tile${id === blank ? ' sliding__tile--blank' : ''}`,
      'aria-label': `Pièce ${id + 1}`, tabindex: id === blank ? '-1' : null,
      style: `background-image:url("${src}");background-position:${(c / (n - 1)) * 100}% ${(r / (n - 1)) * 100}%`,
      onclick: () => tap(order.indexOf(id)),
    }, p.numbers ? el('span', { class: 'sliding__num' }, id + 1) : null);
    board.append(tile);
    return tile;
  });

  // Keep the board's shape equal to the photo's.
  const probe = new Image();
  probe.onload = () => board.style.setProperty('--ratio', `${probe.naturalWidth} / ${probe.naturalHeight}`);
  probe.src = src;

  function place() {
    order.forEach((id, pos) => {
      tiles[id].style.transform = `translate(${(pos % n) * 100}%, ${Math.floor(pos / n) * 100}%)`;
    });
    board.classList.toggle('is-solved', done);
    movesEl.replaceChildren(done ? 'Terminé !' : String(moves), done ? '' : el('span', { class: 'sliding__unit' }, ` coup${moves > 1 ? 's' : ''}`));
  }

  function tap(pos) {
    if (done) return;
    let b = order.indexOf(blank);
    const sameRow = Math.floor(pos / n) === Math.floor(b / n);
    const sameCol = pos % n === b % n;
    if (pos === b || (!sameRow && !sameCol)) return;
    const step = sameRow ? (pos > b ? 1 : -1) : (pos > b ? n : -n);
    while (b !== pos) {
      [order[b], order[b + step]] = [order[b + step], order[b]];
      b += step;
      moves++;
    }
    if (isSolvedOrder(order)) {
      done = true;
      api.saveDraft(null);
      place();
      feedback.ok(`Terminé en ${moves} coups !`);
      setTimeout(() => api.onSolved(), 650);   // let the last tile settle first
      return;
    }
    api.saveDraft({ order, moves });
    place();
  }

  const peekBtn = el('button', {
    type: 'button', class: 'btn btn--outline', 'aria-pressed': 'false',
    onclick: () => {
      peek.hidden = !peek.hidden;
      peekBtn.setAttribute('aria-pressed', String(!peek.hidden));
      peekBtn.textContent = peek.hidden ? 'Jeter un œil à l’image' : 'Cacher l’image';
    },
  }, 'Jeter un œil à l’image');

  place();
  container.append(el('div', { class: 'sliding-wrap' },
    p.prompt ? el('p', { class: 'puzzle__question' }, p.prompt) : null,
    el('p', { class: 'small sliding__help' }, 'Touche une pièce à côté du trou, ou n’importe quelle pièce de sa ligne ou colonne, pour la faire glisser.'),
    board,
    el('div', { class: 'sliding__bar' }, movesEl, el('div', { class: 'sliding__buttons' }, peekBtn)),
    feedback.node));
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const errors = [];
  if (!p.image) errors.push('payload.image is missing');
  if (p.size != null && !(Number.isInteger(p.size) && p.size >= 2 && p.size <= 6)) errors.push('"size" must be a whole number from 2 to 6');
  return errors;
}
