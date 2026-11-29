// Shown instead of the grid before Dec 1 (Zurich). Preview mode skips it.

import { CONFIG } from '../config.js';
import { zurichToUtc } from './clock.js';
import { el } from './ui.js';

export function renderCountdown(app, ctx) {
  const target = zurichToUtc(CONFIG.year, CONFIG.month, CONFIG.firstDay);
  const units = ['days', 'hours', 'minutes', 'seconds'].map((name) => ({
    name,
    value: el('span', { class: 'countdown__value' }, '–'),
  }));

  app.append(el('section', { class: 'countdown' },
    el('p', { class: 'countdown__lead' }, 'La première porte s’ouvre le 1er décembre'),
    el('div', { class: 'countdown__units' },
      units.map((u) => el('div', { class: 'countdown__unit' }, u.value, el('span', { class: 'countdown__name' }, u.name)))),
    el('a', { class: 'intro-link', href: '#/intro' }, 'Relire l’introduction'),
  ));

  function tick() {
    const left = Math.max(0, Math.floor((target - ctx.now()) / 1000));
    const values = [Math.floor(left / 86400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
    values.forEach((v, i) => { units[i].value.textContent = String(v).padStart(2, '0'); });
  }
  tick();
  return { tick };
}
