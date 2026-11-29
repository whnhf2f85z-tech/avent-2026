import { canInstall, install, onInstallChange } from './pwa.js';
import { CONFIG } from '../config.js';
import * as store from './storage.js';
import { dayStatus, potentialCredit, recapAvailable, streak, totalCredit } from './progress.js';
import { formatChf, tierFor, tierRappen } from './credit.js';
import { el, pad2, toast, weekdayName } from './ui.js';

export const lockedMessage = (day) =>
  `La porte ${day} s’ouvre le ${weekdayName(CONFIG.year, CONFIG.month, day)} ${day} décembre. Reviens ce jour-là !`;

// What a closed door announces. A content file can override it with "doorLabel".
const KIND = { quiz: 'Quiz', riddle: 'Énigme', rebus: 'Énigme', cipher: 'Énigme', cities: 'Jeu', logos: 'Quiz', photomap: 'Jeu', match: 'Quiz', ropes: 'Énigme', handwriting: 'Jeu', axis: 'Quiz', crossword: 'Énigme' };
const kindOf = (day, info) => info?.doorLabel ?? (day === CONFIG.lastDay ? 'Finale' : KIND[info?.type] ?? (info ? 'Jeu' : ''));

// Door kinds and tier overrides come from the content files; fetched once per session.
let doorInfo = null;
function loadDoorInfo() {
  doorInfo ??= Promise.all(Array.from({ length: CONFIG.lastDay }, (_, i) =>
    fetch(`content/day-${pad2(i + 1)}.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => (c ? { type: c.type, tier: c.tier, doorLabel: c.doorLabel } : null))
      .catch(() => null)));
  return doorInfo;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svg(viewBox, className, markup) {
  const node = document.createElementNS(SVG_NS, 'svg');
  node.setAttribute('viewBox', viewBox);
  node.setAttribute('class', className);
  node.setAttribute('aria-hidden', 'true');
  node.innerHTML = markup;
  return node;
}
const STAR = 'M12 0c.6 6.5 5.5 11.4 12 12-6.5.6-11.4 5.5-12 12-.6-6.5-5.5-11.4-12-12C6.5 11.4 11.4 6.5 12 0z';
const sparkle = () => svg('0 0 24 24', 'door__spark', `<path d="${STAR}" fill="currentColor"/>`);
const ornament = () => el('div', { class: 'ornament', 'aria-hidden': 'true' },
  svg('0 0 34 12', '', '<circle cx="3" cy="6" r="1.4" fill="currentColor"/><path d="M17 0c.4 3.2 2.8 5.6 6 6-3.2.4-5.6 2.8-6 6-.4-3.2-2.8-5.6-6-6 3.2-.4 5.6-2.8 6-6z" fill="currentColor"/><circle cx="31" cy="6" r="1.4" fill="currentColor"/>'));

/** "CHF 0.50" with the currency in its own span, so small screens can show just "0.50". */
const money = (rappen) => {
  const [cur, amount] = formatChf(rappen).split(' ');
  return el('span', { class: 'money' }, el('span', { class: 'money__cur' }, `${cur} `), amount);
};

export function renderCalendar(app, ctx) {
  const today = ctx.today();
  const days = store.allDays();
  const over = !ctx.playground && today > CONFIG.lastDay;
  let info = [];

  const grid = el('div', { class: 'cab__grid' });
  const fundCard = el('div', { class: 'chero__fund' });
  const cta = el('div', { class: 'chero__cta' });

  // In the playground every door is its own day: unopened doors show as closed but open on tap.
  const statusOf = (d) => {
    const s = dayStatus(d, ctx.playground ? d : today, days[d]);
    return ctx.playground && s === 'today' ? 'closed' : s;
  };
  const tierRpOf = (d) => {
    try { return tierRappen(tierFor(d, info[d - 1])); } catch { return tierRappen(tierFor(d)); }
  };
  const check = (cls = 'cab__icon') => svg('0 0 24 24', cls, '<path d="M6 12.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>');
  const star = (cls = 'cab__icon') => svg('0 0 24 24', cls, '<path d="M12 3.5l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.4l-5.1 2.7 1-5.6-4.1-4 5.7-.8z" fill="currentColor"/>');
  const mark = (kind) => el('span', { class: `cab__mark cab__mark--${kind}`, 'aria-hidden': 'true' }, check('cab__icon'));
  const lock = () => svg('0 0 24 24', 'cab__lock', '<rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.6"/>');

  function cell(d) {
    const status = statusOf(d);
    const rec = store.getDay(d);
    const finale = d === CONFIG.lastDay;
    const earned = status === 'solved-credit' && rec.creditEarned > 0;
    const fun = status === 'solved-fun' || (status === 'solved-credit' && !earned);
    const kind = kindOf(d, info[d - 1]);
    let cls, body, spoken;
    if (earned && !finale) {
      cls = 'is-open';
      body = [praline(), el('span', { class: 'cab__num' }, d), el('span', { class: 'cab__tag' }, check('cab__tagicon'), money(rec.creditEarned)), mark('earned')];
      spoken = `résolue, ${formatChf(rec.creditEarned)} gagnés`;
    } else if (fun && !finale) {
      cls = 'is-fun';
      body = [praline(), el('span', { class: 'cab__num' }, d), el('span', { class: 'cab__tag' }, check('cab__tagicon'), 'Pour le plaisir'), mark('fun')];
      spoken = 'solved for fun';
    } else {
      const state = finale ? 'is-finale' : status === 'today' ? 'is-today' : status === 'missed' ? 'is-missed' : status === 'locked' ? 'is-locked' : 'is-closed';
      cls = `is-door ${state}${finale && status === 'today' ? ' is-today' : ''}${finale && (earned || fun) ? ' is-done' : ''}`;
      const sub = finale
        ? (earned ? [check('cab__lock'), money(rec.creditEarned)] : fun ? [check('cab__lock'), 'Pour le plaisir'] : status === 'today' ? [star('cab__lock'), 'Aujourd’hui'] : [star('cab__lock'), 'Finale'])
        : status === 'today' ? null
          : status === 'missed' ? 'Pour le plaisir'
            : [status === 'locked' ? lock() : null, `${d} déc.`];
      body = [el('span', { class: 'cab__knob', 'aria-hidden': 'true' }), el('span', { class: 'cab__doornum' }, d),
        status === 'today' && !finale ? el('span', { class: 'cab__today' }, 'Aujourd’hui') : el('span', { class: 'cab__sub' }, sub)];
      spoken = finale ? (earned ? `la finale, résolue, ${formatChf(rec.creditEarned)} gagnés` : 'the finale')
        : { today: `aujourd’hui, ${kind}`, missed: 'manquée, à jouer pour le plaisir', locked: `fermée jusqu’au ${d} décembre`, closed: `pas encore ouverte, ${kind}` }[status] ?? kind;
    }
    return el('button', {
      type: 'button', class: `cab__cell ${cls}`, 'aria-label': `Porte ${d} : ${spoken}`,
      onclick: () => {
        if (status === 'locked' && !ctx.unlocked?.()) toast(lockedMessage(d));
        else ctx.go(`#/day/${d}`);
      },
    }, ...body);
  }
  const praline = () => el('span', { class: 'cab__praline', 'aria-hidden': 'true' }, el('span', { class: 'cab__cup' }), el('span', { class: 'cab__choc' }));

  function drawDoors() {
    grid.replaceChildren(...Array.from({ length: CONFIG.lastDay }, (_, i) => cell(i + 1)));
  }

  function drawFund() {
    const saved = totalCredit(days);
    let open = 0, solved = 0, left = 0;
    for (let d = CONFIG.firstDay; d <= CONFIG.lastDay; d++) {
      const rec = store.getDay(d);
      if (rec.solved) solved++;
      if (!rec.solved && (ctx.playground || d >= today)) { open += potentialCredit(tierRpOf(d), rec); left++; }
    }
    const reachable = saved + open;
    const pct = reachable ? Math.round((saved / reachable) * 1000) / 10 : 100;
    const n = streak(days, today);
    fundCard.replaceChildren(
      el('div', { class: 'chero__fundrow' },
        el('span', { class: 'chero__saved' }, formatChf(saved), el('small', {}, ' gagnés')),
        el('span', { class: 'chero__of' }, `sur ${formatChf(reachable)}`)),
      el('div', { class: 'chero__track', role: 'progressbar', 'aria-label': 'Points', 'aria-valuemin': 0, 'aria-valuemax': reachable, 'aria-valuenow': saved },
        el('span', { style: `width:${pct}%` })),
      el('p', { class: 'chero__meta' }, [`${solved} porte${solved > 1 ? 's' : ''} ouverte${solved > 1 ? 's' : ''}`, n ? `série de ${n} jour${n > 1 ? 's' : ''}` : null, left ? `encore ${left} porte${left > 1 ? 's' : ''}` : 'toutes les portes sont derrière toi'].filter(Boolean).join(' · ')));
    // "Open today's door · 21" (the playground: the first door not solved yet).
    let target = null;
    if (ctx.playground) { for (let d = CONFIG.firstDay; d <= CONFIG.lastDay && !target; d++) if (!store.getDay(d).solved) target = d; }
    else if (today >= CONFIG.firstDay && today <= CONFIG.lastDay) target = today;
    cta.replaceChildren(target
      ? el('a', { class: 'chero__btn', href: `#/day/${target}` }, ctx.playground ? `Ouvrir la porte · ${target}` : `Ouvrir la porte du jour · ${target}`, el('span', { 'aria-hidden': 'true' }, '›'))
      : recapAvailable(days) ? el('a', { class: 'chero__btn', href: '#/recap' }, 'Voir le récapitulatif', el('span', { 'aria-hidden': 'true' }, '›')) : '');
  }

  // Photos: the hero, and the cabinet's door/praline tiles when they exist (otherwise the drawn ones stay).
  const heroImg = el('img', { class: 'chero__img', src: 'img/cal/hero.jpg', alt: '', decoding: 'async' });
  const hero = el('header', { class: 'chero is-loading' },
    el('div', { class: 'chero__photo', 'aria-hidden': 'true' }, heroImg),
    el('div', { class: 'chero__inner' },
      el('p', { class: 'chero__eyebrow' }, `Vingt-cinq portes · 1er–${CONFIG.lastDay} décembre`),
      el('h2', { class: 'chero__title' }, 'Une petite énigme chaque matin ', el('em', {}, 'jusqu’à Noël')),
      el('p', { class: 'chero__lead' }, over
        ? 'L’Avent est terminé, mais chaque porte reste ouverte pour le plaisir.'
        : 'Résous chaque porte le jour même pour gagner des points : plus l’énigme est difficile, plus elle rapporte. Les portes passées restent ouvertes pour le plaisir.'),
      fundCard, cta));
  heroImg.addEventListener('load', () => hero.classList.remove('is-loading'));
  heroImg.addEventListener('error', () => { hero.classList.add('is-nophoto'); heroImg.remove(); });
  const cabinet = el('div', { class: 'cab' },
    el('div', { class: 'cab__plate' }, 'Avent · MMXXVI'),
    grid);
  const probe = new Image();
  probe.onload = () => cabinet.classList.add('has-tiles');
  probe.src = 'img/cal/tile-open.jpg';

  drawDoors();
  drawFund();
  loadDoorInfo().then((loaded) => {
    info = loaded;
    if (grid.isConnected) { drawDoors(); drawFund(); }
  });

  // "Install the app": only when Chrome offers it (not yet installed, not already running as the app).
  const installSlot = el('div', { class: 'cal__install' });
  const drawInstall = () => installSlot.replaceChildren(...(canInstall() ? [
    el('button', { type: 'button', class: 'cal__installbtn', onclick: () => install() },
      el('img', { src: 'img/icons/icon-192.png', alt: '', width: 28, height: 28 }), 'Ajouter Avent à l’écran d’accueil')] : []));
  const stopInstall = onInstallChange(drawInstall);
  drawInstall();
  const swatch = (c, icon, t) => el('li', {}, el('i', { class: c, 'aria-hidden': 'true' }, icon), t);
  const replay = svg('0 0 24 24', 'cal__replay', '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>');
  app.append(el('section', { class: 'calendar cal' },
    hero,
    el('div', { class: 'cal__doorshead' }, el('h3', {}, 'Les ', el('em', {}, 'portes')), el('span', {}, 'Touche une porte')),
    cabinet,
    el('ul', { class: 'cal__legend', 'aria-label': 'Légende' },
      swatch('is-open', check('cal__legend-icon'), 'Points gagnés'), swatch('is-fun', check('cal__legend-icon'), 'Résolue pour le plaisir'),
      swatch('is-today', el('b'), 'Aujourd’hui'), swatch('is-closed', lock(), 'Encore fermée'), swatch('is-finale', star('cal__legend-icon'), 'Finale')),
    el('footer', { class: 'calendar__footer' },
      el('div', { class: 'cal__links' },
        ...[recapAvailable(days) ? el('a', { class: 'cal__pill cal__pill--recap', href: '#/recap' }, 'Voir le récapitulatif') : null,
          el('a', { class: 'cal__pill cal__pill--intro', href: '#/intro' }, replay, 'Relire l’introduction')].filter(Boolean)),
      installSlot),
  ));
  return { destroy: () => stopInstall() };
}
