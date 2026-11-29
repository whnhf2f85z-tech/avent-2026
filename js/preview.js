// Preview mode: ?preview=<secret>. Uses a separate storage namespace, shows a PREVIEW badge and a debug panel with
// a date/time simulator. Doors follow the simulated date like the real calendar, or all open (a switch in the panel).

import { CONFIG } from '../config.js';
import * as clock from './clock.js';
import * as store from './storage.js';
import { sha256Hex } from './sha256.js';
import { openTransferDialog } from './transfer.js';
import { el, pad2 } from './ui.js';

const SIM_KEY = `${CONFIG.previewStorageNamespace}:sim`;
const PANEL_KEY = `${CONFIG.previewStorageNamespace}:panel-open`;
const OPEN_KEY = `${CONFIG.previewStorageNamespace}:open-all`;

/** Preview: are all doors open (true) or do they follow the simulated date (false, the default)? */
export const previewOpensAll = () => store.rawGet(OPEN_KEY) === true;

export function isPreviewRequest() {
  try {
    const secret = new URLSearchParams(location.search).get('preview');
    return !!secret && sha256Hex(secret) === CONFIG.previewSecretHash;
  } catch {
    return false;
  }
}

const Z = (month, day, hour = 0, minute = 0, second = 0) =>
  clock.zurichToUtc(CONFIG.year, month, day, hour, minute, second);

const PRESETS = [
  ['30 nov. 23:59:50', () => Z(11, 30, 23, 59, 50)],
  ['3 déc. 23:59:50', () => Z(12, 3, 23, 59, 50)],
  ['10 déc. 23:44:00', () => Z(12, 10, 23, 44)],
  ['25 déc. 12:00', () => Z(12, 25, 12)],
  ['26 déc. 10:00', () => Z(12, 26, 10)],
];

function describeNow() {
  const p = clock.zurichParts(clock.now());
  const day = clock.calendarDayAt(clock.now());
  const dayText = day < CONFIG.firstDay ? 'avant l’Avent' : day > CONFIG.lastDay ? 'après l’Avent' : `jour ${day}`;
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)} Zurich · ${dayText} · ${clock.timeSource()}`;
}

/** Playground: badge + a small panel (reset, export/import). No time simulation. */
export function mountPlayground(ctx) {
  document.body.classList.add('is-preview');
  document.body.prepend(el('div', { class: 'preview-badge preview-badge--play' }, 'BAC À SABLE · tous les jours ouverts · données de test'));
  const panel = el('details', { class: 'debug' }, el('summary', {}, 'Bac à sable'),
    el('div', { class: 'debug__body' },
      el('p', {}, 'Chaque énigme se joue comme si c’était son jour. Cette progression est séparée de la vraie.'),
      el('div', { class: 'debug__row' },
        el('button', {
          onclick: () => {
            if (!confirm('Effacer toute la progression du bac à sable ?')) return;
            store.resetProgress();
            ctx.render();
          },
        }, 'Effacer la progression'),
        el('button', { onclick: () => openTransferDialog(ctx) }, 'Exporter / importer'))));
  document.body.append(panel);
}

export function mountPreview(ctx) {
  clock.restoreSimulation(store.rawGet(SIM_KEY));
  document.body.classList.add('is-preview');
  document.body.prepend(el('div', { class: 'preview-badge' }, 'MODE APERÇU · données de test uniquement'));

  const setTime = (ms) => {
    store.rawSet(SIM_KEY, clock.setSimulation(ms));
    ctx.render();
  };
  const shift = (ms) => setTime(clock.now() + ms);

  const nowText = el('p', { class: 'debug__now' });
  const dateInput = el('input', { type: 'datetime-local', step: 1 });
  const daySelect = el('select', {},
    Array.from({ length: CONFIG.lastDay }, (_, i) => el('option', { value: i + 1 }, `Jour ${i + 1}`)));

  const body = el('div', { class: 'debug__body' },
    nowText,
    el('div', { class: 'debug__row' },
      dateInput,
      el('button', {
        onclick: () => {
          const m = dateInput.value.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?/);
          if (m) setTime(clock.zurichToUtc(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0)));
        },
      }, 'Régler (heure de Zurich)')),
    el('div', { class: 'debug__row' },
      el('button', { onclick: () => shift(-86_400_000) }, '−1 jour'),
      el('button', { onclick: () => shift(-3_600_000) }, '−1 h'),
      el('button', { onclick: () => shift(60_000) }, '+1 min'),
      el('button', { onclick: () => shift(3_600_000) }, '+1 h'),
      el('button', { onclick: () => shift(86_400_000) }, '+1 jour')),
    el('div', { class: 'debug__row' },
      PRESETS.map(([label, at]) => el('button', { onclick: () => setTime(at()) }, label)),
      el('button', { onclick: () => setTime(null) }, 'Heure réelle')),
    el('div', { class: 'debug__row debug__doors', role: 'radiogroup', 'aria-label': 'Portes' },
      ...[[false, 'Portes selon la date'], [true, 'Toutes les portes ouvertes']].map(([value, label]) => el('label', {},
        el('input', { type: 'radio', name: 'preview-doors', checked: previewOpensAll() === value || null,
          onchange: () => { store.rawSet(OPEN_KEY, value); ctx.render(); } }), ` ${label}`))),
    el('div', { class: 'debug__row' },
      daySelect,
      el('button', { onclick: () => ctx.go(`#/day/${daySelect.value}`) }, 'Ouvrir le jour')),
    el('div', { class: 'debug__row' },
      el('button', {
        onclick: () => {
          if (!confirm('Effacer toute la progression de l’APERÇU ? (La vraie progression n’est pas touchée.)')) return;
          store.resetProgress();
          ctx.render();
        },
      }, 'Effacer la progression de l’aperçu'),
      el('button', { onclick: () => openTransferDialog(ctx) }, 'Exporter / importer')),
  );

  const panel = el('details', { class: 'debug' }, el('summary', {}, 'Debug'), body);
  panel.open = store.rawGet(PANEL_KEY) ?? true;
  panel.addEventListener('toggle', () => store.rawSet(PANEL_KEY, panel.open));
  document.body.append(panel);

  const update = () => { nowText.textContent = describeNow(); };
  update();
  return { update };
}
