// Free-text riddle / enigma. payload: { "question": "…" }. Typed answer.

import { el } from '../ui.js';
import { answerForm, encodeTyped, requireFields } from './common.js';

export const encodeAnswer = encodeTyped;

export function render(container, puzzle, api) {
  container.append(
    el('p', { class: 'puzzle__question' }, puzzle.payload?.question ?? ''),
    answerForm(api),
  );
}

export const validate = (puzzle) => requireFields(puzzle.payload, ['question']);
