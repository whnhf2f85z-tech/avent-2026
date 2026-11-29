// Hidden export/import of progress (long-press the title, or the button in the preview panel).

import * as store from './storage.js';
import { timeSource } from './clock.js';
import { el, toast } from './ui.js';

export function openTransferDialog(ctx) {
  const code = store.exportCode();
  const out = el('textarea', { readonly: true, rows: 4 }, code);
  const input = el('textarea', { rows: 4, placeholder: 'Colle un code de progression ici' });
  const error = el('p', { class: 'error', role: 'alert' });

  const dialog = el('dialog', { class: 'transfer' },
    el('h2', {}, 'Transférer ta progression'),
    el('p', {}, 'Copie ce code pour garder une sauvegarde ou passer sur un autre téléphone.'),
    out,
    el('button', {
      class: 'btn',
      onclick: async () => {
        try { await navigator.clipboard.writeText(code); toast('Code copié.'); }
        catch { out.select(); toast('Sélectionne le code et copie-le.'); }
      },
    }, 'Copier le code'),
    el('h3', {}, 'Restaurer depuis un code'),
    input,
    error,
    el('button', {
      class: 'btn',
      onclick: () => {
        if (!input.value.trim()) return;
        if (!confirm('Remplacer la progression de cet appareil par celle du code ?')) return;
        try {
          store.importCode(input.value);
          dialog.close();
          toast('Progression restaurée.');
          ctx.render();
        } catch (err) {
          error.textContent = err.message;
        }
      },
    }, 'Restaurer'),
    el('p', { class: 'small' }, `Source de l’heure : ${timeSource()}`),
    el('button', { class: 'btn btn--ghost', onclick: () => dialog.close() }, 'Fermer'),
  );

  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/** Calls `handler` after the element is pressed for `ms` without moving away. */
export function onLongPress(element, handler, ms = 900) {
  let timer = null;
  const cancel = () => { clearTimeout(timer); timer = null; };
  element.addEventListener('pointerdown', () => { cancel(); timer = setTimeout(() => { timer = null; handler(); }, ms); });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) element.addEventListener(type, cancel);
  element.addEventListener('contextmenu', (e) => e.preventDefault());
}
