// Ordering / timeline: put items in the right order by dragging (handle) or with ↑/↓ buttons.
// payload: {
//   "prompt": "Put these in order, earliest first.",           // optional
//   "labels": { "first": "Earliest", "last": "Latest" },     // optional, shown above/below the list
//   "items": ["Text", { "id": "b", "text": "Caption", "image": "b.jpg" }, …],   // any order; shuffled on screen
//   "feedback": "count"     // "count" (default: "3 of 6 in the right place") | "positions" (marks them) | "none"
// }
// answers.private.json: { "order": ["first item", "second item", …] }  (texts/ids, or item numbers 1-based)

import { el } from '../ui.js';
import { encodeParts, partMatches } from '../answers.js';
import { feedbackLine, shuffled } from './common.js';

const itemId = (it) => (typeof it === 'string' ? it : it.id ?? it.text);
const asItem = (it) => ({ ...(typeof it === 'string' ? { text: it } : it), id: itemId(it) });

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const items = (p.items ?? []).map(asItem);
  const byId = new Map(items.map((it) => [it.id, it]));
  const mode = p.feedback ?? 'count';
  const feedback = feedbackLine();
  const isCorrectAt = (i, id) => partMatches(puzzle.answer, i, id);
  const allCorrect = (o) => o.every((id, i) => isCorrectAt(i, id));

  let order = api.loadDraft()?.order;
  if (!Array.isArray(order) || order.length !== items.length || !order.every((id) => byId.has(id))) {
    order = items.map((it) => it.id);
    for (let tries = 0; tries < 20 && (tries === 0 || allCorrect(order)); tries++) order = shuffled(order);
  }
  let marked = false;   // "positions" feedback is showing

  const list = el('ol', { class: 'ordering__list' });

  function save() {
    api.saveDraft({ order });
    if (marked) { marked = false; feedback.info(''); }
  }

  function move(from, to, focusDir) {
    if (to < 0 || to >= order.length) return;
    const [id] = order.splice(from, 1);
    order.splice(to, 0, id);
    save();
    draw();
    // Keep keyboard/screen-reader focus on the same arrow of the moved item.
    list.children[to]?.querySelector(`[data-dir="${focusDir}"]`)?.focus();
  }

  function draw() {
    list.replaceChildren(...order.map((id, i) => {
      const it = byId.get(id);
      const handle = el('button', { type: 'button', class: 'ordering__handle', 'aria-label': 'Glisser pour réordonner', tabindex: '-1' }, '⠿');
      const li = el('li', { class: `ordering__item${marked && isCorrectAt(i, id) ? ' is-correct' : ''}`, 'data-id': id },
        handle,
        el('div', { class: 'ordering__content' },
          it.image ? el('img', { src: api.asset(it.image), alt: it.alt ?? '', draggable: 'false' }) : null,
          it.text ? el('span', {}, it.text) : null),
        el('div', { class: 'ordering__arrows' },
          el('button', { type: 'button', class: 'btn', 'data-dir': 'up', disabled: i === 0, 'aria-label': `Monter « ${it.text ?? `élément ${i + 1}`} »`, onclick: () => move(i, i - 1, 'up') }, '↑'),
          el('button', { type: 'button', class: 'btn', 'data-dir': 'down', disabled: i === order.length - 1, 'aria-label': `Descendre « ${it.text ?? `élément ${i + 1}`} »`, onclick: () => move(i, i + 1, 'down') }, '↓')));
      handle.addEventListener('pointerdown', (event) => startDrag(event, li, handle));
      return li;
    }));
  }

  // Dragging: the item stays in the list flow and swaps places with neighbours as the finger passes
  // their midpoint. Pointer capture + touch-action:none on the handle make this work on Android Chrome.
  function startDrag(event, li, handle) {
    if (event.button > 0) return;
    event.preventDefault();
    try { handle.setPointerCapture(event.pointerId); } catch { /* synthetic events have no capturable pointer */ }
    li.classList.add('is-dragging');
    let y = event.clientY;
    let scrolling = 0;

    const reorder = () => {
      let next = li.nextElementSibling;
      while (next && y > next.getBoundingClientRect().top + next.offsetHeight / 2) {
        list.insertBefore(next, li);
        next = li.nextElementSibling;
      }
      let prev = li.previousElementSibling;
      while (prev && y < prev.getBoundingClientRect().top + prev.offsetHeight / 2) {
        list.insertBefore(li, prev);
        prev = li.previousElementSibling;
      }
    };
    const autoScroll = () => {
      const edge = 70;
      const speed = y < edge ? -(edge - y) / 4 : y > innerHeight - edge ? (y - (innerHeight - edge)) / 4 : 0;
      if (speed) { window.scrollBy(0, speed); reorder(); }
      scrolling = requestAnimationFrame(autoScroll);
    };
    const onMove = (e) => { y = e.clientY; reorder(); };
    const onEnd = () => {
      cancelAnimationFrame(scrolling);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onEnd);
      handle.removeEventListener('pointercancel', onEnd);
      li.classList.remove('is-dragging');
      const newOrder = [...list.children].map((c) => c.dataset.id);
      if (newOrder.join('\n') !== order.join('\n')) { order = newOrder; save(); }
      draw();
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onEnd);
    handle.addEventListener('pointercancel', onEnd);
    scrolling = requestAnimationFrame(autoScroll);
  }

  function check() {
    const right = order.filter((id, i) => isCorrectAt(i, id)).length;
    if (right === order.length) {
      marked = true;
      draw();
      feedback.ok('Le bon ordre !');
      api.onSolved();
      return;
    }
    const again = 'Réessaie, il n’y a aucune pénalité.';
    if (mode === 'none') feedback.no(`Pas tout à fait. ${again}`);
    else feedback.no(`${right} sur ${order.length} à la bonne place. ${again}`);
    if (mode === 'positions') { marked = true; draw(); }
  }

  draw();
  container.append(el('div', { class: 'ordering' },
    p.prompt ? el('p', { class: 'puzzle__question' }, p.prompt) : null,
    p.labels?.first ? el('p', { class: 'ordering__label' }, `▲ ${p.labels.first}`) : null,
    list,
    p.labels?.last ? el('p', { class: 'ordering__label' }, `▼ ${p.labels.last}`) : null,
    el('p', { class: 'small' }, 'Fais glisser la poignée ⠿, ou utilise les flèches.'),
    el('button', { type: 'button', class: 'btn btn--primary btn--block', onclick: check }, 'Vérifier l’ordre'),
    feedback.node));
  if (api.isSolved()) feedback.info('Déjà résolue. Tu peux la rejouer pour le plaisir.');
}

export function encodeAnswer(puzzle, entry, salt) {
  const items = puzzle.payload?.items ?? [];
  const ids = items.map(itemId);
  if (!Array.isArray(entry.order) || entry.order.length !== items.length) {
    throw new Error(`needs "order": all ${items.length} items, first to last`);
  }
  const resolved = entry.order.map((o) => {
    if (typeof o === 'number') {
      if (!ids[o - 1]) throw new Error(`there is no item ${o}`);
      return ids[o - 1];
    }
    if (!ids.includes(o)) throw new Error(`no item called "${o}"`);
    return o;
  });
  if (new Set(resolved).size !== resolved.length) throw new Error('"order" lists the same item twice');
  return encodeParts(resolved, salt);
}

export function validate(puzzle) {
  const items = puzzle.payload?.items;
  if (!Array.isArray(items) || items.length < 2) return ['payload.items needs at least 2 items'];
  const errors = [];
  const ids = items.map(itemId);
  if (ids.some((id) => id == null)) errors.push('every item needs "text" or "id"');
  if (new Set(ids).size !== ids.length) errors.push('two items have the same text (give them an "id")');
  if (puzzle.payload.feedback && !['count', 'positions', 'none'].includes(puzzle.payload.feedback)) errors.push('feedback must be "count", "positions" or "none"');
  if (puzzle.answer?.parts && puzzle.answer.parts.length !== items.length) errors.push('answer does not match the number of items; rerun build-answers');
  return errors;
}
