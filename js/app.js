import { CONFIG } from '../config.js';
import * as clock from './clock.js';
import * as store from './storage.js';
import { isPreviewRequest, mountPlayground, mountPreview, previewOpensAll } from './preview.js';
import { renderCalendar, lockedMessage } from './calendar.js';
import { renderCountdown } from './countdown.js';
import { showPuzzle } from './puzzle-view.js';
import { renderRecap } from './recap.js';
import { renderIntro } from './intro.js';
import { recapAvailable, streak, totalCredit } from './progress.js';
import { formatChf, tierFor, tierRappen } from './credit.js';
import { onLongPress, openTransferDialog } from './transfer.js';
import { animateTotal, showCelebration } from './celebrate.js';
import { el, toast } from './ui.js';
import { setupPwa } from './pwa.js';
import { away as awayBus } from './away-bus.js';

const preview = isPreviewRequest();
// Playground (config.playground): all doors open; each puzzle acts as its own day. Preview wins if both apply.
const playground = !preview && !!CONFIG.playground;
store.initStorage(preview ? CONFIG.previewStorageNamespace
  : playground ? CONFIG.playgroundStorageNamespace : CONFIG.storageNamespace);
// Every door open: always in the playground; in preview only when "Open all doors" is chosen in the panel
// (otherwise doors follow the simulated date, exactly like the real calendar).
const unlocked = () => playground || (preview && previewOpensAll());

const app = document.getElementById('app');
let view = null;
let lastToday = null;
let panel = null;

const ctx = {
  preview,
  unlocked,
  playground,
  now: clock.now,
  // In the playground the calendar counts as finished; doors and puzzles use their own day instead.
  today: () => (playground ? CONFIG.lastDay + 1 : clock.calendarDayAt(clock.now())),
  go: (hash) => { if (location.hash === hash) render(); else location.hash = hash; },
  render,
  refreshHeader,
  // Pop-up + fireworks for a solve that earned credit. The header total counts up on "Redeem".
  // "Door opened" screen for a solve that earned credit. The header total counts up on the way back.
  celebrate: (info) => {
    const days = store.allDays();
    const fund = totalCredit(days);
    const fundMax = Object.keys(CONFIG.schedule).reduce((sum, d) => sum + tierRappen(tierFor(Number(d))), 0);
    const last = info.day >= CONFIG.lastDay;
    const target = last ? '#/recap' : '#/';
    showCelebration({
      ...info,
      fund,
      fundMax,
      streak: streak(days, ctx.today()),
      next: last ? 'Ton récapitulatif est prêt.'
        : playground ? `La porte ${info.day + 1} t’attend.`
        : `La porte ${info.day + 1} s’ouvre demain matin.`,
      buttonText: last ? 'Voir le récapitulatif' : 'Retour au calendrier',
      onClose: () => {
        ctx.go(target);
        setTimeout(() => animateTotal(document.getElementById('total'), fund - info.credit, fund), 60);
      },
    });
  },
};

function route() {
  const m = location.hash.match(/^#\/day\/(\d{1,2})$/);
  if (m) return { name: 'day', day: Number(m[1]) };
  if (location.hash === '#/recap') return { name: 'recap' };
  if (location.hash === '#/intro') return { name: 'intro' };
  return { name: 'home' };
}

function refreshHeader() {
  const today = ctx.today();
  const days = store.allDays();
  const hide = !unlocked() && today < CONFIG.firstDay;
  document.getElementById('stats').hidden = hide;
  document.getElementById('total').textContent = formatChf(totalCredit(days));
  const n = streak(days, today);
  const streakEl = document.getElementById('streak');
  streakEl.setAttribute('aria-label', n ? `Série de ${n} jour${n > 1 ? 's' : ''}` : 'Pas encore de série');
  streakEl.replaceChildren(...(n
    ? [el('span', {}, String(n)), el('span', { class: 'streak__word' }, n > 1 ? ' jours d’affilée' : ' jour')]
    : [el('span', { class: 'streak__word' }, 'Pas encore de série'), el('span', { class: 'streak__short' }, '0')]));
}

function render() {
  view?.destroy?.();
  view = null;
  app.replaceChildren();
  const today = ctx.today();
  lastToday = today;
  refreshHeader();

  const r = route();
  // The intro story comes first, the very first time (and whenever he asks to read it again).
  if (r.name === 'intro' || !store.getFlag('introSeen')) {
    view = renderIntro(app, ctx, {
      onDone: () => {
        store.setFlag('introSeen');
        if (location.hash === '#/intro') ctx.go('#/'); else render();
      },
    });
  } else if (!unlocked() && today < CONFIG.firstDay) {
    view = renderCountdown(app, ctx);
  } else if (r.name === 'day' && r.day >= CONFIG.firstDay && r.day <= CONFIG.lastDay) {
    if (!unlocked() && r.day > today) {
      toast(lockedMessage(r.day));
      ctx.go('#/');
      return;
    }
    preloadWatch();
    view = showPuzzle(app, r.day, ctx);
  } else if (r.name === 'recap' && recapAvailable(store.allDays())) {
    view = renderRecap(app, ctx);
  } else {
    view = renderCalendar(app, ctx);
  }
  window.scrollTo(0, 0);
}

function tick() {
  const today = ctx.today();
  if (today !== lastToday) {
    // Midnight (or a simulated jump) passed: keep an open puzzle's input, re-render everything else.
    if (view?.onDayChange) {
      lastToday = today;
      refreshHeader();
      view.onDayChange();
    } else {
      render();
    }
  } else {
    view?.tick?.();
  }
  panel?.update();
}

// ---- "I hope you haven't cheated" ------------------------------------------

let hiddenAt = null;
let lastLine = null;

function welcomeBack() {
  const away = hiddenAt == null ? 0 : Date.now() - hiddenAt;
  hiddenAt = null;
  if (awayBus.claimed) { awayBus.claimed = false; return; }   // a puzzle shows its own pop-up this time
  const { minAwaySeconds, lines } = CONFIG.awayMessages ?? {};
  const r = route();
  if (!lines?.length || away < minAwaySeconds * 1000 || r.name !== 'day') return;
  if (store.getDay(r.day).solved) return;
  if (document.querySelector('.away') || document.querySelector('.story')) return;
  const searchable = !!view?.puzzle?.()?.searchable;
  const pool = lines
    .map((l) => (typeof l === 'string' ? { text: l } : l))
    .filter((l) => !(l.unsearchableOnly && searchable))
    .map((l) => l.text);
  if (!pool.length) return;
  let i = Math.floor(Math.random() * pool.length);
  if (pool.length > 1 && pool[i] === lastLine) i = (i + 1) % pool.length;
  lastLine = pool[i];
  const buttons = CONFIG.awayMessages.buttons?.length ? CONFIG.awayMessages.buttons : ['Je jure que je n’ai pas triché'];
  showAwayDialog(pool[i], buttons[Math.floor(Math.random() * buttons.length)], away);
}

// Maître Bestie, six moods; the next one each time (never the same twice in a row).
const WATCH = [
  { file: 'w1-magnifier.jpg', mood: 'Inspection', focus: '50% 40%' },
  { file: 'w2-sideeye.jpg', mood: 'Soupçon', focus: '45% 35%' },
  { file: 'w3-watch.jpg', mood: 'Chronomètre', focus: '50% 40%' },
  { file: 'w4-notebook.jpg', mood: 'Prise de notes', focus: '40% 40%' },
  { file: 'w5-door.jpg', mood: 'Pris sur le fait', focus: '60% 40%' },
  { file: 'w6-grumpy.jpg', mood: 'Déçu', focus: '35% 40%' },
];
let watchIndex = Math.floor(Math.random() * WATCH.length) - 1;
let watchPreloaded = false;
/** Load the six photos once a game is open, so the pop-up never shows an empty photo. */
function preloadWatch() {
  if (watchPreloaded) return;
  watchPreloaded = true;
  WATCH.forEach((w) => { const img = new Image(); img.src = `img/watch/${w.file}`; });
}

/** "Away for 0:42", "Away for 12:05", "Away for 1:02:10". */
function awayFor(ms) {
  const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Léa's line with its last words in italic: *starred* words if she marked some, otherwise the last two. */
function awayTitle(line) {
  if (/\*[^*]+\*/.test(line)) {
    return line.split(/(\*[^*]+\*)/).filter(Boolean).map((p) => (/^\*.+\*$/.test(p) ? el('em', {}, p.slice(1, -1)) : p));
  }
  const words = line.trim().split(/\s+/);
  if (words.length < 4) return [line];
  return [`${words.slice(0, -2).join(' ')} `, el('em', {}, words.slice(-2).join(' '))];
}

function showAwayDialog(line, buttonText, awayMs, opts = {}) {
  const pinned = opts.mood != null ? WATCH.findIndex((x) => x.file.startsWith(opts.mood)) : -1;
  watchIndex = pinned >= 0 ? pinned : (watchIndex + 1) % WATCH.length;
  const w = WATCH[watchIndex];
  const button = el('button', { type: 'button', class: 'away__btn', onclick: () => dialog.close() }, buttonText);
  const dialog = el('dialog', { class: 'away', role: 'alertdialog', 'aria-labelledby': 'away-line', 'aria-describedby': 'away-fact' },
    el('div', { class: 'away__photo' },
      el('img', { src: `img/watch/${w.file}`, alt: `Maître Mélengeon, ${w.mood.toLowerCase()}`, style: `object-position:${w.focus}` }),
      el('span', { class: 'away__mood' }, el('i', { 'aria-hidden': 'true' }), w.mood)),
    el('div', { class: 'away__body' },
      el('p', { class: 'away__eyebrow' }, opts.eyebrow ?? 'Pendant ton absence'),
      el('h2', { id: 'away-line', class: 'away__line' }, ...awayTitle(line)),
      el('span', { class: 'away__rule', 'aria-hidden': 'true' }),
      el('p', { id: 'away-fact', class: 'away__fact' }, opts.fact ?? `Absent ${awayFor(awayMs)} · le chrono s’est arrêté`),
      button,
      el('p', { class: 'away__sign' }, '— M. M.')));
  dialog.addEventListener('cancel', (e) => e.preventDefault());   // Esc does nothing: only the button closes it
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  button.focus();
}

awayBus.show = ({ line, button, eyebrow, fact, mood }) => { preloadWatch(); showAwayDialog(line, button, 0, { eyebrow, fact, mood }); };

setupPwa();

async function start() {
  // Offline (e.g. airplane mode): open at once with the phone clock; the time is checked again once back online.
  if (navigator.onLine !== false) await clock.syncClock();
  window.addEventListener('online', async () => { await clock.syncClock(); tick(); });
  if (preview) panel = mountPreview(ctx);
  if (playground) mountPlayground(ctx);
  onLongPress(document.getElementById('title'), () => openTransferDialog(ctx));
  window.addEventListener('hashchange', render);
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    welcomeBack();
    await clock.syncClock();
    tick();
  });
  setInterval(() => clock.syncClock(), CONFIG.timeResyncMinutes * 60_000);
  setInterval(tick, 1000);
  render();
}

start();
