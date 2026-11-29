// Mastermind: find a hidden code of `length` pegs (default 4) from 8 colours; a colour may repeat.
// After each try: a gold pin for every peg of the right colour in the right place, a cream ring for every right
// colour in the wrong place (gold first, in no particular order). Layout: CrackTheCode-design-spec (a green code
// board with one row per try, the covered code on top; palette, buttons and the pin key beside it).
// `maxTries` per code: when they're used up, the board closes; he can buy `extraTries` more with a hint
// (repeatable), or take a new code for free: the old one is shown and a random new one is hidden.
// payload: { "length": 4, "repeats": true, "maxTries": 10, "extraTries": 3 }      // all optional
// answers.private.json: { "code": ["blue", "gold", "burgundy", "green"] } (colour ids below). Shipped obfuscated.
// Hints: the written ones (strategy, true for any code), then a repeatable paid "Rule out a colour": names one colour
// that isn't in the code hidden now (it fades on the palette). Never says where a colour goes.

import { el, formatDuration } from '../ui.js';
import { deobfuscate, obfuscate } from '../answers.js';

// Palette order (and keys 1–8). Mixed so the code's colours don't all sit in the first row.
export const COLOURS = [
  { id: 'burgundy', name: 'Bordeaux', hex: '#7A2232' },
  { id: 'cream', name: 'Crème', hex: '#F2EADB' },
  { id: 'gold', name: 'Or', hex: '#C9A04E' },
  { id: 'plum', name: 'Prune', hex: '#6E4874' },
  { id: 'chocolate', name: 'Chocolat', hex: '#5A3A28' },
  { id: 'blue', name: 'Bleu', hex: '#4C6A8E' },
  { id: 'orange', name: 'Orange', hex: '#C0703A' },
  { id: 'green', name: 'Vert', hex: '#3F8A62' },
];
const byId = new Map(COLOURS.map((c) => [c.id, c]));

/** → { exact, near }: right colour in the right place, right colour in the wrong place. */
export function score(guess, code) {
  let exact = 0;
  const g = {}, c = {};
  guess.forEach((x, i) => { if (x === code[i]) exact++; else { g[x] = (g[x] ?? 0) + 1; c[code[i]] = (c[code[i]] ?? 0) + 1; } });
  const near = Object.keys(g).reduce((a, k) => a + Math.min(g[k], c[k] ?? 0), 0);
  return { exact, near };
}

const KEY = 'mastermind';
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const peg = (id, extra = '') => el('span', { class: `mm-peg${id === 'cream' ? ' is-cream' : ''}${extra}`, style: `--peg:${byId.get(id)?.hex}`, 'aria-hidden': 'true' });
const names = (code) => code.map((id) => byId.get(id)?.name ?? 'vide').join(', ');
const pinWords = (r) => `${r.exact} bien placé${r.exact > 1 ? 's' : ''}, ${r.near} mal placé${r.near > 1 ? 's' : ''}`;

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const firstCode = deobfuscate(puzzle.answer?.code ?? '', puzzle.answer?.salt ?? KEY).split(',').filter(Boolean);
  const L = firstCode.length || p.length || 4;
  const maxTries = p.maxTries ?? 10;
  const extraStep = p.extraTries ?? 3;

  // Draft: { tries: [["blue", …], …], current: [id|null × L], revealed: [places], newCodes: [codes after the first,
  //          random], extra: tries bought, missed: last code shown, hintsUsed, spent }
  const saved = api.loadDraft();
  const s = saved && Array.isArray(saved.tries) ? saved : { tries: [], current: new Array(L).fill(null), revealed: [], spent: 0 };
  s.revealed ??= []; s.newCodes ??= []; s.extra ??= 0; s.hintsUsed ??= 0; s.ruledOut ??= [];
  let code = s.newCodes.length ? s.newCodes[s.newCodes.length - 1] : firstCode;
  // A door marked solved without a saved game here (e.g. solved under older content, or progress moved to
  // another phone) shows a fresh board: never fill in the answer by itself.
  let done = s.tries.some((t) => score(t, code).exact === L);
  const allowed = () => maxTries + s.extra;
  const outOfTries = () => !done && s.tries.length >= allowed();
  let slot = s.current.findIndex((x) => !x);
  if (slot < 0) slot = 0;
  let fresh = -1;          // index of the try whose pins animate in
  let revealAnim = false;  // the code row flips open
  const save = () => api.saveDraft(s);

  function randomCode() {
    const ids = COLOURS.map((c) => c.id);
    const out = [];
    while (out.length < L) {
      const id = ids[Math.floor(Math.random() * ids.length)];
      if (p.repeats === false && out.includes(id)) continue;
      out.push(id);
    }
    return out;
  }

  // ── Card header ──
  const timerSlot = el('div', { class: 'cd-task__meta sl-timer' });
  const replayChip = el('span', { class: 'mm-replay', hidden: true }, 'Rejouer · pour le plaisir');
  const head = el('div', { class: 'sl-top tx-top' },
    el('div', {},
      el('span', { class: 'cd-eyebrow' }, `${L} pions · ${COLOURS.length} couleurs${p.repeats === false ? ' · sans répétition' : ' · couleurs répétables'}`),
      el('p', { class: 'tx-question' }, 'Trouve le ', el('em', {}, 'code.'))),
    el('div', { class: 'mm-head__right' }, replayChip, timerSlot));

  // ── Board ──
  const board = el('div', { class: 'mm-board', role: 'group', 'aria-label': 'Plateau du code' });

  // ── Side: palette, buttons, key, out of tries ──
  const placeLabel = el('span', { class: 'mm-side__meta' });
  const palette = el('div', { class: 'mm-palette', role: 'group', 'aria-label': 'Couleurs' },
    ...COLOURS.map((c, i) => el('button', { type: 'button', class: 'mm-colour', 'data-id': c.id, 'aria-label': `${c.name} (touche ${i + 1})`, onclick: () => place(c.id) },
      peg(c.id), el('span', { class: 'mm-colour__name' }, c.name), el('span', { class: 'mm-colour__out' }, 'Pas dans le code'))));
  const clearBtn = el('button', { type: 'button', class: 'mm-btn mm-btn--clear' }, 'Effacer la ligne');
  const checkBtn = el('button', { type: 'button', class: 'mm-btn mm-btn--check' }, 'Vérifier');
  const note = el('p', { class: 'cd-wrong mm-note', hidden: true });
  const pick = el('div', { class: 'mm-pick' },
    el('div', { class: 'mm-side__head' }, el('h3', { class: 'cd-panel__title' }, 'Choisis une couleur'), placeLabel),
    palette,
    el('div', { class: 'mm-buttons' }, clearBtn, checkBtn),
    note);
  const triesCount = el('span', { class: 'mm-key__count' });
  const key = el('div', { class: 'mm-key' },
    el('div', { class: 'mm-key__head' }, el('span', { class: 'mm-key__title' }, 'Lire les fiches'), triesCount),
    el('p', { class: 'mm-key__row' }, el('span', { class: 'mm-key__chip' }, el('i', { class: 'mm-pin is-exact' })),
      el('span', { class: 'mm-long' }, 'Bonne couleur, bien placée'), el('span', { class: 'mm-short' }, 'Bien placée')),
    el('p', { class: 'mm-key__row' }, el('span', { class: 'mm-key__chip' }, el('i', { class: 'mm-pin is-near' })),
      el('span', { class: 'mm-long' }, 'Bonne couleur, mal placée'), el('span', { class: 'mm-short' }, 'Mal placée')),
    el('p', { class: 'mm-key__note' }, 'Les fiches ne disent pas de quel pion il s’agit.'));
  const outBox = el('div', { class: 'mm-out', role: 'status', hidden: true });
  const missedNote = el('div', { class: 'mm-missed', hidden: true });
  const side = el('div', { class: 'mm-side' }, missedNote, pick, outBox, key);

  const live = el('p', { class: 'visually-hidden', 'aria-live': 'polite' });
  const win = el('div', { class: 'cd-win tx-win mm-win', role: 'status', hidden: true });
  const card = el('section', { class: 'cd-card tx-card mm-card' }, head,
    el('div', { class: 'mm-layout' }, board, side),
    el('div', { class: 'mm-winwrap' }, win), live);

  const steps = [
    [`Un code secret de ${L} pions colorés est caché. ${p.repeats === false ? 'Chaque couleur apparaît au plus une fois.' : 'Une couleur peut apparaître plusieurs fois.'}`,
      `Un code secret de ${L} pions est caché. ${p.repeats === false ? 'Aucune couleur ne se répète.' : 'Les couleurs peuvent se répéter.'}`],
    ['Remplis une ligne et appuie sur Vérifier. Une fiche dorée : bonne couleur, bien placée ; un anneau : bonne couleur, mal placée.',
      'Remplis une ligne, appuie sur Vérifier. Fiche dorée : bien placée. Anneau : mal placée.'],
    [`Tu as ${maxTries} essais par code. S’ils sont épuisés, un indice en donne ${extraStep} de plus, ou recommence avec un nouveau code.`,
      `${maxTries} essais par code. Plus d’essais ? Un indice en donne ${extraStep} de plus, ou recommence.`],
  ];
  const how = el('section', { class: 'cd-panel tx-how' },
    el('h3', { class: 'cd-panel__title' }, 'Comment ça marche'),
    el('ol', { class: 'tx-steps' }, ...steps.map(([long, short], k) => el('li', {}, el('span', { class: `tx-step${k === 2 ? ' tx-step--gold' : ''}`, 'aria-hidden': 'true' }, String(k + 1)),
      el('span', {}, el('span', { class: 'mm-long' }, long), el('span', { class: 'mm-short' }, short))))));
  const hintSlot = el('div', { class: 'cd-panel tx-hintcard mm-hintcard' });
  const hintDone = el('p', { class: 'mm-hintdone', hidden: true });
  const root = el('div', { class: 'cd tx mm' }, card, el('div', { class: 'cd-side tx-side gd' }, how, hintSlot));
  container.append(root);
  api.placeTimer?.(timerSlot);
  api.placeHints?.(hintSlot, { card: true, meta: '{price} l’un' });
  hintSlot.append(hintDone);
  api.ownsReward?.();
  api.setExtraHint?.([{
    label: `${extraStep} essais de plus`,
    available: () => outOfTries(),
    run: () => buyTries(),
  }, {
    label: 'Éliminer une couleur',
    available: () => !done && !outOfTries() && absentLeft().length > 0,
    run: () => {
      const left = absentLeft();
      const id = left[Math.floor(Math.random() * left.length)];
      s.ruledOut.push(id);
      s.hintsUsed++;
      save();
      draw();
      live.textContent = `${byId.get(id).name} n’est pas dans le code.`;
    },
  }]);

  const tick = setInterval(() => {
    if (!root.isConnected) { clearInterval(tick); return; }
    if (document.visibilityState !== 'hidden' && !done) { s.spent = (s.spent ?? 0) + 1000; if (s.spent % 10000 === 0) save(); }
  }, 1000);

  function absentLeft() { return COLOURS.map((c) => c.id).filter((id) => !code.includes(id) && !s.ruledOut.includes(id)); }

  function buyTries() {
    s.extra += extraStep;
    s.hintsUsed++;
    save();
    draw();
    api.refreshHints?.();
    live.textContent = `${extraStep} essais de plus pour ce code.`;
  }
  // The "3 more tries" button in the out-of-tries box: pays like a hint, with a second tap to confirm.
  let buyArmed = 0;
  function buyFromBox(btn) {
    const paid = api.hintIsPaid?.() !== false;
    if (paid && Date.now() > buyArmed) { buyArmed = Date.now() + 4000; btn.textContent = `Touche encore pour confirmer · −${api.hintCost ?? '20 pts'}`; return; }
    buyArmed = 0;
    api.useHint?.();
    buyTries();
  }

  // Out of tries: show this code and hide a new one, with fresh tries.
  function newCode() {
    s.missed = code;
    code = randomCode();
    s.newCodes.push(code);
    s.tries = []; s.extra = 0; s.revealed = []; s.ruledOut = [];
    s.current = new Array(L).fill(null); slot = 0;
    save();
    draw();
    api.refreshHints?.();
    live.textContent = `Le code était ${names(s.missed)}. Un nouveau code est caché ; tu as ${maxTries} essais.`;
  }

  function say(text) { note.textContent = text; note.hidden = !text; }
  function place(id) {
    if (done || outOfTries()) return;
    s.current[slot] = id;
    const after = s.current.findIndex((x, i) => !x && i > slot);
    const any = s.current.findIndex((x) => !x);
    slot = after >= 0 ? after : any >= 0 ? any : slot;
    say(''); save(); draw();
  }
  function check() {
    if (done || outOfTries()) return;
    if (s.current.some((x) => !x)) { say(`Choisis d’abord une couleur pour les ${L} places.`); return; }
    const t = [...s.current];
    const r = score(t, code);
    s.tries.push(t);
    s.current = new Array(L).fill(null);
    slot = 0;
    fresh = s.tries.length - 1;
    live.textContent = `Essai ${s.tries.length} : ${names(t)}. ${pinWords(r)}.`;
    if (r.exact === L) { done = true; revealAnim = true; save(); api.onSolved(); } else save();
    draw();
    if (outOfTries()) { live.textContent += ` Plus d’essais pour ce code.`; api.refreshHints?.(); }
  }
  checkBtn.addEventListener('click', check);
  clearBtn.addEventListener('click', () => { if (done) return; s.current = new Array(L).fill(null); slot = 0; say(''); save(); draw(); });
  root.addEventListener('keydown', (ev) => {
    if (done || ev.target.closest('input, textarea') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const n = Number(ev.key);
    if (n >= 1 && n <= COLOURS.length) { ev.preventDefault(); place(COLOURS[n - 1].id); }
    else if (ev.key === 'Backspace') {
      ev.preventDefault();
      const last = [...s.current.keys()].reverse().find((i) => s.current[i]);
      if (last != null) { s.current[last] = null; slot = last; save(); draw(); }
    } else if (ev.key === 'Enter' && !ev.target.closest('button')) { ev.preventDefault(); check(); }
  });

  function pins(r, animate) {
    const kinds = [...Array(r.exact).fill('is-exact'), ...Array(r.near).fill('is-near'), ...Array(L - r.exact - r.near).fill('is-none')];
    return el('span', { class: 'mm-pins', role: 'img', 'aria-label': pinWords(r) },
      ...kinds.map((k, i) => el('i', { class: `mm-pin ${k}${animate ? ' is-new' : ''}`, style: animate ? `animation-delay:${i * 80}ms` : null })));
  }
  function emptyPins() { return el('span', { class: 'mm-pins', 'aria-hidden': 'true' }, ...Array(L).fill(0).map(() => el('i', { class: 'mm-pin is-empty' }))); }

  function drawBoard() {
    const rows = [];
    // Code row: "?" pegs, or the whole code once solved.
    const codeShown = done;
    rows.push(el('div', { class: 'mm-coderow' },
      el('span', { class: 'mm-coderow__label' }, 'Code'),
      el('span', { class: 'mm-row__pegs' }, ...[...Array(L).keys()].map((i) => {
        const open = codeShown;
        return el('span', { class: 'mm-hole', 'aria-label': `Code, place ${i + 1} : ${open ? byId.get(code[i]).name : 'caché'}` },
          open ? peg(code[i], revealAnim && codeShown && !reduced() ? ' is-flip' : '') : el('span', { class: 'mm-peg is-covered', 'aria-hidden': 'true' }, '?'));
      })),
      el('span', { class: 'mm-coderow__state' }, codeShown ? 'Révélé' : 'Caché')));
    rows[0].querySelectorAll('.is-flip').forEach((n, i) => { n.style.animationDelay = `${i * 120}ms`; });

    const total = Math.max(allowed(), s.tries.length);
    const current = done || outOfTries() ? -1 : s.tries.length;
    for (let k = 0; k < total; k++) {
      const t = s.tries[k];
      if (t) {
        const r = score(t, code);
        rows.push(el('div', { class: `mm-row is-done${r.exact === L ? ' is-win' : ''}` },
          el('span', { class: 'mm-row__n' }, String(k + 1)),
          el('span', { class: 'mm-row__pegs' }, ...t.map((id, i) => el('span', { class: 'mm-hole', 'aria-label': `Essai ${k + 1}, place ${i + 1}, ${byId.get(id).name}` }, peg(id)))),
          pins(r, k === fresh && !reduced())));
      } else if (k === current) {
        rows.push(el('div', { class: 'mm-row is-current' },
          el('span', { class: 'mm-row__n' }, String(k + 1)),
          el('span', { class: 'mm-row__pegs' }, ...s.current.map((id, i) => el('button', {
            type: 'button', class: `mm-hole${!id && i === slot ? ' is-next' : ''}`,
            'aria-label': `Essai ${k + 1}, place ${i + 1}, ${id ? `${byId.get(id).name} (touche pour retirer)` : 'vide'}${i === slot ? ', à remplir' : ''}`,
            onclick: () => { if (id) s.current[i] = null; slot = i; say(''); save(); draw(); },
          }, id ? peg(id) : null))),
          emptyPins()));
      } else {
        rows.push(el('div', { class: 'mm-row is-future', 'aria-hidden': 'true' },
          el('span', { class: 'mm-row__n' }, String(k + 1)),
          el('span', { class: 'mm-row__pegs' }, ...Array(L).fill(0).map(() => el('span', { class: 'mm-hole' }))),
          emptyPins()));
      }
    }
    board.replaceChildren(...rows);
    fresh = -1;
    revealAnim = false;
  }

  function draw() {
    if (!code.length) { board.replaceChildren(el('p', { class: 'tx-empty' }, 'This door has no code yet (run scripts/build-answers.js).')); return; }
    drawBoard();
    const n = s.tries.length;
    const out = outOfTries();
    replayChip.hidden = !api.isReplay?.();
    triesCount.textContent = `${n} essai${n > 1 ? 's' : ''} sur ${allowed()}`;
    placeLabel.innerHTML = '';
    placeLabel.append(el('span', { class: 'mm-long' }, `pour la place ${slot + 1} sur ${L}`), el('span', { class: 'mm-short' }, `place ${slot + 1} sur ${L}`));
    palette.querySelectorAll('.mm-colour').forEach((b) => {
      const out = s.ruledOut.includes(b.dataset.id);
      b.classList.toggle('is-out', out);
      b.setAttribute('aria-label', `${byId.get(b.dataset.id).name}${out ? ', pas dans le code' : ''} (touche ${COLOURS.findIndex((c) => c.id === b.dataset.id) + 1})`);
    });
    const full = !s.current.some((x) => !x);
    checkBtn.disabled = !full;
    checkBtn.textContent = full ? 'Vérifier' : `Vérifier · remplis les ${L}`;
    pick.hidden = done || out;
    outBox.hidden = !out;
    if (out) {
      const paid = api.hintIsPaid?.() !== false;
      outBox.replaceChildren(
        el('p', { class: 'mm-out__text' }, el('strong', {}, 'Plus d’essais.'),
          ` Prends ${extraStep} essais de plus pour ce code, ou recommence avec un nouveau code (celui-ci te sera montré).`),
        el('div', { class: 'mm-buttons' },
          el('button', { type: 'button', class: 'mm-btn mm-btn--check', onclick: (ev) => buyFromBox(ev.currentTarget) },
            `${extraStep} essais de plus · ${paid ? `−${api.hintCost ?? '20 pts'}` : 'gratuit'}`),
          el('button', { type: 'button', class: 'mm-btn mm-btn--clear', onclick: () => newCode() }, 'Nouveau code')));
    }
    missedNote.hidden = done || !s.missed;
    if (s.missed && !done) missedNote.replaceChildren(
      el('span', {}, el('strong', {}, 'Le dernier code était')),
      el('span', { class: 'mm-row__pegs', 'aria-label': names(s.missed) }, ...s.missed.map((id) => peg(id))),
      el('span', {}, `Un nouveau est caché, avec ${maxTries} nouveaux essais.`));
    win.hidden = !done;
    // Once solved: "No hints needed" (the written hints he revealed stay listed in the card above this line).
    setTimeout(() => {
      const used = s.hintsUsed + hintSlot.querySelectorAll('.cd-hint').length;
      hintDone.hidden = !done;
      hintDone.textContent = used ? `${used} indice${used > 1 ? 's' : ''} utilisé${used > 1 ? 's' : ''}.` : 'Aucun indice nécessaire. Bravo.';
    }, 0);
    if (done) {
      win.replaceChildren(...[
        el('div', {},
          el('span', { class: 'cd-win__eyebrow' }, `Trouvé en ${n} essai${n > 1 ? 's' : ''}${s.spent ? ` · ${formatDuration(s.spent)}` : ''}`),
          el('p', { class: 'cd-win__title' }, 'Quatre fiches dorées. Le code est à toi.')),
        api.hasCelebration?.() ? el('button', { type: 'button', class: 'cd-win__btn', onclick: (ev) => { api.celebrate?.(); ev.currentTarget.remove(); } }, 'Récupérer ta récompense') : null,
      ].filter(Boolean));
    }
  }
  draw();
}

export function encodeAnswer(puzzle, entry, salt) {
  const c = entry.code;
  if (!Array.isArray(c) || !c.length) throw new Error('needs "code": ["blue", "gold", …]');
  const bad = c.filter((x) => !byId.has(x));
  if (bad.length) throw new Error(`unknown colour(s) ${bad.join(', ')}; use ${COLOURS.map((x) => x.id).join(', ')}`);
  if (puzzle.payload?.repeats === false && new Set(c).size !== c.length) throw new Error('"repeats": false but the code repeats a colour');
  return { salt, code: obfuscate(c.join(','), salt) };
}

export function validate(puzzle) {
  if (!puzzle.answer?.code) return ['no code yet: add { "code": [...] } to answers.private.json and run scripts/build-answers.js'];
  const c = deobfuscate(puzzle.answer.code, puzzle.answer.salt).split(',');
  return c.every((x) => byId.has(x)) ? [] : ['the encoded code has unknown colours'];
}
