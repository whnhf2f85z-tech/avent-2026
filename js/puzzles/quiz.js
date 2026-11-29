// Quiz: one or several questions, all must be right. A question has options (multiple choice), or no options
// and a typed answer (several spellings accepted, small typos forgiven).
// payload: {
//   "questions": [{ "question": "…", "image": "optional.svg", "options": ["A", "B", { "text": "C", "image": "c.svg" }] },
//                 { "question": "Typed one", "placeholder": "Country", "fuzzy": 1 }],   // no options → text box
//   "shuffle": false,          // shuffle option order on each visit
//   "feedback": "none"         // "none" | "count" ("2 of 3 right")
// }
// answers.private.json: { "correct": [2, ["Switzerland", "Suisse"]] }  → per question: option number (1-based) or
// option text; for a typed question, the accepted answer(s).

import { el } from '../ui.js';
import { checkAnswer, encodeAnswers, encodeParts, partMatches } from '../answers.js';
import { feedbackLine, shuffled, uid, zoomableImage } from './common.js';

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];

const optionId = (o) => (typeof o === 'string' ? o : o.id ?? o.text);
const asOption = (o) => (typeof o === 'string' ? { text: o } : o);

export function render(container, puzzle, api) {
  const { questions = [], shuffle = false, feedback: feedbackMode = 'none' } = puzzle.payload ?? {};
  const saved = api.loadDraft()?.selected;
  const selected = Array.isArray(saved) ? [...saved] : [];
  const feedback = feedbackLine();

  // "2 of 5 answered" progress line (only for several questions)
  const progressText = el('span', { class: 'quiz__progress-text' });
  const progressFill = el('span', { class: 'quiz__progress-fill' });
  const dashes = questions.map(() => el('i', {}));          // one gold dash per answered question
  const updateProgress = () => {
    const n = questions.filter((_, i) => answered(i)).length;
    progressText.textContent = `${n} sur ${questions.length} répondues`;
    progressFill.style.width = `${(n / questions.length) * 100}%`;
    dashes.forEach((d, k) => d.classList.toggle('is-on', k < n));
  };

  const isTyped = (q) => !Array.isArray(q.options);
  const answered = (i) => (isTyped(questions[i]) ? !!String(selected[i] ?? '').trim() : selected[i] != null);
  const isRight = (i) => (isTyped(questions[i]) ? checkAnswer(puzzle.answer?.typed?.[i], selected[i] ?? '') : partMatches(puzzle.answer, i, selected[i]));
  const inputs = [];

  const blocks = questions.map((q, qi) => {
    const labelId = uid('q');
    if (isTyped(q)) {
      const input = el('input', {
        type: 'text', class: 'quiz__input', 'aria-labelledby': labelId, placeholder: q.placeholder ?? 'Ta réponse',
        autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: qi === questions.length - 1 ? 'done' : 'next',
      });
      input.value = selected[qi] ?? '';
      input.addEventListener('input', () => { selected[qi] = input.value; api.saveDraft({ selected }); updateProgress(); feedback.info(''); });
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const next = inputs[inputs.indexOf(input) + 1];
        if (next) next.focus(); else check();
      });
      inputs.push(input);
      return el('div', { class: 'quiz__question quiz__question--typed' },
        el('label', { id: labelId, class: 'quiz__typed-label' },
          questions.length > 1 ? el('span', { class: 'quiz__number' }, `${ROMAN[qi] ?? qi + 1}.`) : null,
          q.question),
        q.image ? zoomableImage(api.asset(q.image), q.alt ?? '', 'quiz__image') : null,
        input);
    }
    const options = (shuffle ? shuffled(q.options) : q.options).map((raw) => ({ ...asOption(raw), id: optionId(raw) }));
    const buttons = options.map((o) => el('button', {
      type: 'button', class: 'quiz__option', role: 'radio',
      onclick: () => {
        selected[qi] = o.id;
        api.saveDraft({ selected });
        markSelection();
        updateProgress();
        feedback.info('');
      },
    },
    o.image ? el('img', { src: api.asset(o.image), alt: o.alt ?? o.text ?? '', draggable: 'false' }) : null,
    o.text ? el('span', {}, o.text) : null));

    function markSelection() {
      buttons.forEach((button, i) => {
        const on = selected[qi] === options[i].id;
        button.classList.toggle('is-selected', on);
        button.setAttribute('aria-checked', String(on));
      });
    }
    markSelection();

    return el('fieldset', { class: 'quiz__question' },
      el('legend', { id: labelId },
        questions.length > 1 ? el('span', { class: 'quiz__number' }, `${ROMAN[qi] ?? qi + 1}.`) : null,
        q.question),
      q.image ? zoomableImage(api.asset(q.image), q.alt ?? '', 'quiz__image') : null,
      el('div', { class: 'quiz__options', role: 'radiogroup', 'aria-labelledby': labelId }, buttons));
  });

  function check() {
    if (questions.some((_, i) => !answered(i))) {
      feedback.no(questions.length > 1 ? 'Réponds d’abord à toutes les questions.' : 'Choisis d’abord une réponse.');
      return;
    }
    const right = questions.filter((_, i) => isRight(i)).length;
    if (right === questions.length) {
      feedback.ok(questions.length > 1 ? 'Tout est juste !' : 'Bravo !');
      api.onSolved();
    } else if (feedbackMode === 'count') {
      feedback.no(`${right} sur ${questions.length} justes. Réessaie, il n’y a aucune pénalité.`);
    } else {
      feedback.no(questions.length > 1
        ? 'Toutes les réponses ne sont pas encore justes. Réessaie, il n’y a aucune pénalité.'
        : 'Pas tout à fait. Réessaie, il n’y a aucune pénalité.');
    }
  }

  updateProgress();
  container.append(el('div', { class: 'quiz' },
    questions.length > 1 ? el('div', { class: 'quiz__progress' }, progressText, el('span', { class: 'quiz__progress-track' }, progressFill), el('span', { class: 'quiz__dashes', 'aria-hidden': 'true' }, ...dashes)) : null,
    blocks,
    el('button', { type: 'button', class: 'btn btn--primary btn--block', onclick: check }, questions.length > 1 ? 'Vérifier mes réponses' : 'Vérifier ma réponse'),
    feedback.node));
  if (api.isSolved()) feedback.info('Déjà résolue. Tu peux la rejouer pour le plaisir.');
}

export function encodeAnswer(puzzle, entry, salt) {
  const questions = puzzle.payload?.questions ?? [];
  if (!Array.isArray(entry.correct) || entry.correct.length !== questions.length) {
    throw new Error(`needs "correct": one option per question (${questions.length})`);
  }
  const typed = questions.map((q, i) => {
    if (Array.isArray(q.options)) return null;
    const accepted = [entry.correct[i]].flat().filter((v) => typeof v === 'string' && v.trim());
    if (!accepted.length) throw new Error(`question ${i + 1} is typed: give its accepted answer(s) as a list of texts`);
    return encodeAnswers(accepted, q.fuzzy, `${salt}:${i}`);
  });
  const ids = entry.correct.map((c, i) => {
    const options = questions[i].options;
    if (!Array.isArray(options)) return '';
    if (typeof c === 'number') {
      if (!options[c - 1]) throw new Error(`question ${i + 1} has no option ${c}`);
      return optionId(options[c - 1]);
    }
    const match = options.find((o) => optionId(o) === c);
    if (!match) throw new Error(`question ${i + 1} has no option "${c}"`);
    return optionId(match);
  });
  const out = encodeParts(ids, salt);
  if (typed.some(Boolean)) out.typed = typed;
  return out;
}

export function validate(puzzle) {
  const questions = puzzle.payload?.questions;
  if (!Array.isArray(questions) || !questions.length) return ['payload.questions must be a non-empty list'];
  const errors = [];
  questions.forEach((q, i) => {
    if (!q.question) errors.push(`question ${i + 1}: "question" text is missing`);
    if (q.options !== undefined && (!Array.isArray(q.options) || q.options.length < 2)) errors.push(`question ${i + 1}: needs at least 2 options (or none for a typed answer)`);
    const ids = (q.options ?? []).map(optionId);
    if (new Set(ids).size !== ids.length) errors.push(`question ${i + 1}: two options have the same text (give them an "id")`);
  });
  if (puzzle.answer?.parts && puzzle.answer.parts.length !== questions.length) errors.push('answer does not match the number of questions; rerun build-answers');
  return errors;
}
