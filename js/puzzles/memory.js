// Memory / pairs: every image appears on two cards; flip two at a time to find all the pairs.
// Solved by playing; no hidden answer.
// payload: {
//   "images": ["photo-01.jpg", …],   // one per pair (10 images → 20 cards)
//   "alt": ["…", …],                 // optional descriptions, same order
//   "reshuffleAfter": 15,            // optional: if he hasn't finished after this many tries, every card
//                                    // (found pairs too) is reshuffled and a new round starts. 0 or missing = never
//   "swapOnMiss": true,              // optional: after a wrong pair, those two cards trade places with two other
//                                    // face-down cards in a visible glide (found pairs never move)
//   "reshuffleCounts": "moves",      // what counts towards it: "moves" (every try) or "wrong" (default: only
//                                    // tries that don't match)
//   "prompt": "…"                    // optional line above the cards
// }
// A hint { "unlock": "peek" } shows every face-down card for a moment.

import { el } from '../ui.js';
import { feedbackLine, shuffled } from './common.js';

const FLIP_BACK_MS = 900;
const PEEK_MS = 1600;
const FLIP_MS = 480;        // a card turning face down (matches the CSS)
const SWAP_MS = 700;        // the glide when two cards trade places

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const images = p.images ?? [];
  const alts = Array.isArray(p.alt) ? p.alt : [];
  const limit = Number(p.reshuffleAfter) || 0;
  const countMoves = p.reshuffleCounts === 'moves';
  const swapOnMiss = !!p.swapOnMiss;
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pairs = images.length;
  const feedback = feedbackLine();

  // Preload so a flipped card never shows an empty face.
  images.forEach((name) => { new Image().src = api.asset(name); });

  const freshDeck = () => shuffled([...images.keys(), ...images.keys()]);
  const draft = api.loadDraft();
  const draftOk = Array.isArray(draft?.deck) && draft.deck.length === pairs * 2
    && Array.isArray(draft.matched) && draft.matched.length < pairs;

  let deck;
  let matched;
  let wrong = draftOk ? draft.wrong ?? 0 : 0;
  let moves = draftOk ? draft.moves ?? 0 : 0;
  let round = draftOk ? draft.round ?? 1 : 1;
  let done = false;
  if (draftOk) {
    deck = draft.deck;
    matched = new Set(draft.matched);
  } else if (api.isSolved()) {
    deck = freshDeck();
    matched = new Set(images.keys());
    done = true;
  } else {
    deck = freshDeck();
    matched = new Set();
  }

  let open = [];          // positions currently face up and not matched (0–2)
  let reshufflePending = false;
  let flipBackTimer = null;
  let peeking = false;
  let moving = false;     // a wrong pair is turning back and trading places: taps wait
  let peekQueued = false;

  const grid = el('div', { class: `memory memory--${pairs * 2}` });
  const status = el('p', { class: 'memory__status' });
  const reshuffleNote = el('p', { class: 'memory__note small' });
  const againBtn = el('button', {
    type: 'button', class: 'btn btn--outline', hidden: true,
    onclick: () => {
      deck = freshDeck(); matched = new Set(); wrong = 0; moves = 0; round = 1; done = false; open = [];
      feedback.info(''); save(); build();
    },
  }, 'Mélanger et rejouer');

  const save = () => api.saveDraft(done ? null : { deck, matched: [...matched], wrong, moves, round });

  let cards = [];

  /** (Re)creates the card buttons for the current deck layout. */
  function build() {
    cards = deck.map((img, pos) => el('button', { type: 'button', class: 'memory__card', onclick: () => flip(pos) },
      el('span', { class: 'memory__inner' },
        el('span', { class: 'memory__back', 'aria-hidden': 'true' }),
        el('span', { class: 'memory__front' },
          el('img', { src: api.asset(images[img]), alt: '', draggable: 'false' })))));
    grid.replaceChildren(...cards);
    draw();
  }

  /** Updates which cards are face up (classes only, so the flips animate). */
  function draw() {
    cards.forEach((card, pos) => {
      const img = deck[pos];
      const faceUp = matched.has(img) || open.includes(pos) || peeking;
      card.classList.toggle('is-up', faceUp);
      card.classList.toggle('is-matched', matched.has(img));
      card.setAttribute('aria-label', faceUp ? `Carte ${pos + 1} : ${alts[img] ?? `picture ${img + 1}`}` : `Carte ${pos + 1}, face cachée`);
    });
    const found = matched.size;
    const left = limit - (countMoves ? moves : wrong);
    const unit = countMoves ? 'essai' : 'erreur';
    const plural = left > 1 ? 's' : '';
    status.textContent = done
      ? `Les ${pairs} paires trouvées en ${moves} coups.`
      : `${round > 1 ? `Manche ${round} · ` : ''}${found} paire${found > 1 ? 's' : ''} sur ${pairs} · ${moves} coup${moves > 1 ? 's' : ''}`;
    reshuffleNote.textContent = limit && !done
      ? `Encore ${left} ${unit}${plural} pour tout trouver avant que les lutins mélangent tout` : '';
    reshuffleNote.classList.toggle('is-low', !!limit && !done && left <= 3);
    againBtn.hidden = !done;
  }

  function closeOpen() {
    clearTimeout(flipBackTimer);
    flipBackTimer = null;
    open = [];
  }

  function flip(pos) {
    if (done || peeking || moving || reshufflePending || matched.has(deck[pos])) return;
    if (open.length === 2) {                   // two wrong cards still showing: turn them back now
      const wasOpen = open.includes(pos);
      closeOpen();
      if (wasOpen) { draw(); return; }         // tapping one of them only closes them
    }
    if (open.includes(pos)) return;
    open.push(pos);

    if (open.length === 2) {
      moves++;
      const [a, b] = open;
      if (deck[a] === deck[b]) {
        matched.add(deck[a]);
        open = [];
        if (matched.size === pairs) {
          done = true;
          save();
          draw();
          feedback.ok(`Toutes les paires trouvées en ${moves} coups !`);
          setTimeout(() => api.onSolved(), 700);
          return;
        }
      } else {
        wrong++;
      }
      if (limit && (countMoves ? moves : wrong) >= limit) {
        reshufflePending = true;                 // show the last two cards, then the elves step in
        save();
        draw();
        flipBackTimer = setTimeout(reshuffle, FLIP_BACK_MS);
        return;
      }
      if (deck[a] !== deck[b] && swapOnMiss) {
        moving = true;
        flipBackTimer = setTimeout(() => { closeOpen(); draw(); setTimeout(() => swapAway(a, b), FLIP_MS); }, FLIP_BACK_MS);
      } else if (deck[a] !== deck[b]) flipBackTimer = setTimeout(() => { closeOpen(); draw(); }, FLIP_BACK_MS);
      save();
    }
    draw();
  }

  /** Out of tries: the elves reshuffle every card and a new round starts. */
  function reshuffle() {
    closeOpen();
    reshufflePending = false;
    deck = freshDeck();
    matched = new Set();
    wrong = 0;
    moves = 0;
    round++;
    save();
    build();
    grid.classList.remove('is-shuffling');
    void grid.offsetWidth;                       // restart the shuffle animation
    grid.classList.add('is-shuffling');
    feedback.info(`${limit} ${countMoves ? 'essais' : 'erreurs'} : les lutins ont tout mélangé ! Manche ${round}, tu vas y arriver.`);
  }

  /** After a wrong pair: each of the two cards trades places with another face-down card, gliding so he can follow. */
  function swapAway(a, b) {
    const others = shuffled([...deck.keys()].filter((pos) => pos !== a && pos !== b && !matched.has(deck[pos])));
    const swaps = [[a, others[0]], [b, others[1]]].filter(([, o]) => o != null);
    swaps.forEach(([x, y]) => { [deck[x], deck[y]] = [deck[y], deck[x]]; });
    save();
    const settle = (positions) => positions.forEach((pos) => {
      const card = cards[pos];
      card.querySelector('img').src = api.asset(images[deck[pos]]);
      card.style.transition = 'none';
      card.style.transform = '';
      card.style.opacity = '';
      card.classList.remove('is-moving');
      void card.offsetWidth;
      card.style.transition = '';
    });
    const end = () => {
      moving = false;
      draw();
      if (peekQueued) { peekQueued = false; peek(); }
    };
    if (!swaps.length) { end(); return; }

    if (reducedMotion()) {
      // No gliding: one swap at a time, the two cards glow and fade into each other's place.
      const step = (i) => {
        if (i >= swaps.length) { end(); return; }
        const pair = swaps[i];
        pair.forEach((pos) => cards[pos].classList.add('is-moving'));
        setTimeout(() => pair.forEach((pos) => { cards[pos].style.opacity = '0.25'; }), 350);
        setTimeout(() => { settle(pair); pair.forEach((pos) => cards[pos].classList.add('is-moving')); }, 700);
        setTimeout(() => { pair.forEach((pos) => cards[pos].classList.remove('is-moving')); step(i + 1); }, 1150);
      };
      step(0);
      return;
    }

    const boxes = new Map(swaps.flat().map((pos) => [pos, cards[pos].getBoundingClientRect()]));
    swaps.flat().forEach((pos) => cards[pos].classList.add('is-moving'));
    void grid.offsetWidth;
    swaps.forEach(([x, y]) => {
      const bx = boxes.get(x);
      const by = boxes.get(y);
      cards[x].style.transform = `translate(${by.left - bx.left}px, ${by.top - bx.top}px)`;
      cards[y].style.transform = `translate(${bx.left - by.left}px, ${bx.top - by.top}px)`;
    });
    setTimeout(() => { settle(swaps.flat()); end(); }, SWAP_MS + 60);
  }

  function peek() {
    closeOpen();
    peeking = true;
    draw();
    setTimeout(() => { peeking = false; draw(); }, PEEK_MS);
  }

  // Paid hint: a short peek at every card (after any glide in progress).
  api.onUnlock?.('peek', () => {
    if (done) return;
    if (moving) { peekQueued = true; return; }
    peek();
  });

  build();
  container.append(el('div', { class: 'memory-wrap' },
    p.prompt ? el('p', { class: 'puzzle__question' }, p.prompt) : null,
    status,
    grid,
    reshuffleNote,
    el('div', { class: 'memory__bar' }, againBtn),
    feedback.node));
  if (done) feedback.info('Déjà résolue. Tu peux mélanger et rejouer pour le plaisir.');
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const errors = [];
  if (!Array.isArray(p.images) || p.images.length < 2) errors.push('payload.images needs at least 2 images (one per pair)');
  else if (new Set(p.images).size !== p.images.length) errors.push('the same image is listed twice (each image already makes a pair)');
  if (p.reshuffleAfter != null && !(Number.isInteger(p.reshuffleAfter) && p.reshuffleAfter >= 0)) errors.push('"reshuffleAfter" must be a whole number (0 = never)');
  if (p.swapOnMiss != null && typeof p.swapOnMiss !== 'boolean') errors.push('"swapOnMiss" must be true or false');
  if (p.reshuffleCounts != null && !['moves', 'wrong'].includes(p.reshuffleCounts)) errors.push('"reshuffleCounts" must be "moves" or "wrong"');
  return errors;
}
