// Puzzle type registry. Every type module exports:
//
//   render(container, puzzle, api)       draw the puzzle; call api.onSolved() when it is solved
//   validate(puzzle) → string[]          optional: content errors, used by scripts/validate.js
//   encodeAnswer(puzzle, entry, salt)    only for types with a hidden answer: turns the type's
//                                        answers.private.json entry into the shipped "answer" block
//
// api = {
//   day,
//   check(input) → boolean      typed answer against puzzle.answer
//   asset(name) → url           content/assets/day-XX/<name>
//   onSolved(), isSolved()
//   loadDraft(), saveDraft(obj) in-progress state that survives reloads (per day)
// }
// The engine owns credit, hints and storage; a type only renders and reports a solve.

import * as riddle from './riddle.js';
import * as quiz from './quiz.js';
import * as cipher from './cipher.js';
import * as rebus from './rebus.js';
import * as ordering from './ordering.js';
import * as sliding from './sliding.js';
import * as memory from './memory.js';
import * as cities from './cities.js';
import * as logos from './logos.js';
import * as yakazu from './yakazu.js';
import * as astrogrid from './astrogrid.js';
import * as sudoku from './sudoku.js';
import * as photomap from './photomap.js';
import * as match from './match.js';
import * as ropes from './ropes.js';
import * as handwriting from './handwriting.js';
import * as axis from './axis.js';
import * as crossword from './crossword.js';
import * as slitherlink from './slitherlink.js';
import * as chess from './chess.js';
import * as nonogram from './nonogram.js';
import * as exports_ from './exports.js';
import * as traits from './traits.js';
import * as mastermind from './mastermind.js';
import * as workshop from './workshop.js';

export const TYPES = { riddle, quiz, cipher, rebus, ordering, sliding, memory, cities, logos, yakazu, astrogrid, sudoku, photomap, match, ropes, handwriting, axis, crossword, slitherlink, chess, nonogram, exports: exports_, traits, mastermind, workshop };

export function getType(name) {
  const type = TYPES[name];
  if (!type) throw new Error(`Unknown puzzle type "${name}"`);
  return type;
}
