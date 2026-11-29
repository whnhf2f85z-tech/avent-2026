// Rebus / image puzzle: one or more images (tap to enlarge), then a typed answer.
// payload: {
//   "question": "What word do these pictures make?",   // optional
//   "images": ["one.png", "two.png"],                  // or "image": "single.png"
//   "join": "+",                                       // optional text shown between images
//   "alt": ["Picture 1", "Picture 2"],                 // optional; don't give the answer away
//   "caption": "Optional line under the images"
// }
// answers.private.json: { "answers": ["…"], "fuzzy": 0 }

import { el } from '../ui.js';
import { answerForm, encodeTyped, zoomableImage } from './common.js';

export const encodeAnswer = encodeTyped;

const imagesOf = (p) => (Array.isArray(p.images) ? p.images : p.image ? [p.image] : []);

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const images = imagesOf(p);
  const alts = Array.isArray(p.alt) ? p.alt : [p.alt];
  const row = [];
  images.forEach((name, i) => {
    if (i > 0 && p.join) row.push(el('span', { class: 'rebus__join', 'aria-hidden': 'true' }, p.join));
    row.push(zoomableImage(api.asset(name), alts[i] ?? `Image ${i + 1}`, 'rebus__image'));
  });

  container.append(...[
    p.question ? el('p', { class: 'puzzle__question' }, p.question) : null,
    el('figure', { class: `rebus rebus--${Math.min(images.length, 3)}` },
      el('div', { class: 'rebus__row' }, row),
      p.caption ? el('figcaption', {}, p.caption) : null,
      el('p', { class: 'small rebus__tip' }, 'Touche une image pour l’agrandir.')),
    answerForm(api),
  ].filter(Boolean));
}

export function validate(puzzle) {
  return imagesOf(puzzle.payload ?? {}).length ? [] : ['payload needs "image" or "images"'];
}
