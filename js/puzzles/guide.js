// Guided example shown before a logic puzzle (Yakazu, Astrogrid): a tiny board solved one step at a time.
// Each step points at one cell (the target), shows the cells that explain it, and waits for the right key.
// The player can skip at any moment; once finished (or skipped) the real puzzle starts. A content file opts in
// with "payload.example" (see yakazu.js / astrogrid.js for the board each type draws).
//
//   guide(container, {
//     title, intro: [nodes…], legend: node | null,
//     board: { node, set(id, value), mark({ target, partner: [ids], cross: [ids] }) },
//     keys: [{ value, label, aria }],
//     steps: [{ cell, value, text }],
//     outro, onDone(skipped),
//   })

import { el } from '../ui.js';

export function guide(container, o) {
  let k = 0;
  let busy = false;
  const eyebrow = el('p', { class: 'guide__eyebrow' });
  const stepText = el('p', { class: 'guide__text', 'aria-live': 'polite' });
  const fb = el('p', { class: 'guide__fb', role: 'status' });
  const keypad = el('div', { class: 'guide__keys', role: 'group', 'aria-label': 'Ta réponse' },
    ...o.keys.map((key) => el('button', { type: 'button', class: `guide__key${key.cls ? ` ${key.cls}` : ''}`, 'aria-label': key.aria ?? String(key.label), onclick: () => press(key.value) }, key.label)));
  const skip = el('button', { type: 'button', class: 'guide__skip', onclick: () => o.onDone(true) }, 'Passer l’exemple');
  const next = el('button', { type: 'button', class: 'guide__go', hidden: true, onclick: () => o.onDone(false) }, 'Passer à la vraie grille →');
  const legend = o.legend ? el('div', { class: 'guide__legend' }, o.legend) : null;

  container.replaceChildren(el('section', { class: 'guide' },
    el('div', { class: 'guide__head' }, eyebrow, skip),
    el('h3', { class: 'guide__title' }, o.title),
    ...(o.intro ?? []).map((t) => el('p', { class: 'guide__intro' }, t)),
    legend,
    el('div', { class: 'guide__board' }, o.board.node),
    el('div', { class: 'guide__panel' }, stepText, keypad, fb, next)));

  function show() {
    const st = o.steps[k];
    if (!st) {
      eyebrow.textContent = 'Exemple guidé · terminé';
      o.board.mark({});
      stepText.textContent = o.outro;
      keypad.hidden = true;
      fb.textContent = '';
      skip.hidden = true;
      next.hidden = false;
      next.focus({ preventScroll: true });
      return;
    }
    eyebrow.textContent = `Exemple guidé · étape ${k + 1} sur ${o.steps.length}`;
    stepText.replaceChildren(...(Array.isArray(st.text) ? st.text : [st.text]));
    o.board.mark({ target: st.cell, partner: st.partner ?? [], cross: st.cross ?? [] });
    fb.textContent = 'Touche le bon chiffre pour la case qui clignote.';
    fb.className = 'guide__fb';
  }

  function press(v) {
    if (busy) return;
    const st = o.steps[k];
    if (!st) return;
    if (String(v) !== String(st.value)) {
      fb.textContent = 'Pas tout à fait. Relis l’explication, la réponse est dedans.';
      fb.className = 'guide__fb is-no';
      return;
    }
    busy = true;
    o.board.set(st.cell, st.value);
    fb.textContent = st.ok ?? 'Bien vu !';
    fb.className = 'guide__fb is-ok';
    setTimeout(() => { busy = false; k++; show(); }, 900);
  }

  show();
}

/** Small helper: a button above the real puzzle to see the example again. */
export function replayButton(onclick) {
  return el('button', { type: 'button', class: 'guide__replay', onclick }, '↺ Revoir l’exemple guidé');
}
