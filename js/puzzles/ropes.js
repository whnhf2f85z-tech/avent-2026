// The burning-ropes riddle, playable (door 18 spec: Desktop/Door18-Two-Ropes-spec.pdf).
// Two ropes that each burn for exactly an hour, but unevenly (thick parts burn slowly, thin parts fast), a lighter
// and a fast clock. Tap a rope to plan spots; "Start the clock" lights them all at once; while it runs, any tap on
// unburnt rope lights it there immediately. The clock never stops. Solved when a rope burns out completely inside
// the window around the target (or, with "win": "flame", when any flame goes out in it). Solved by playing.
// payload: {
//   "ropes": 2, "minutesPerRope": 60, "target": 45, "tolerance": 0.5,   // window = target ± tolerance minutes
//   "secondsPerMinute": 2,                                               // 1 clock minute = 2 real seconds
//   "win": "rope"                                                        // "rope" (recommended) | "flame"
// }

import { el } from '../ui.js';
import { advance, burntOut, light, makeProfile, makeRope, pieces, thick } from '../ropes-core.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  n.append(...kids.flat().filter(Boolean));
  return n;
};
const fmt = (min) => {
  const total = Math.round(min * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};
const LETTERS = 'AB';
const SNAP = 0.04;                          // taps this close to an end light the end

// ---- Rope geometry (viewBox 0 0 1000 96, centre line y = 48) ----
const X = (u) => 12 + u * 976;
const half = (ctrl, u) => 6 + thick(ctrl, Math.min(1, Math.max(0, u))) * 25;
function band(ctrl, a, b, f1, f2, dy = 0) {
  const steps = Math.max(2, Math.round((b - a) * 200)), top = [], bot = [];
  for (let s = 0; s <= steps; s++) {
    const u = a + ((b - a) * s) / steps, h = half(ctrl, u), x = X(u).toFixed(1);
    top.push(`${x} ${(48 + dy + f1 * h).toFixed(1)}`);
    bot.unshift(`${x} ${(48 + dy + f2 * h).toFixed(1)}`);
  }
  return `M${top.join(' L')} L${bot.join(' L')} Z`;
}
function twists(ctrl, a, b, shift, pitch, lean) {
  const d = [];
  for (let u0 = Math.floor(a / pitch) * pitch - lean; u0 < b; u0 += pitch) {
    const ut = Math.max(a, u0), ub = Math.min(b, u0 + lean);
    if (ub <= ut) continue;
    const ht = half(ctrl, ut) * 0.97, hb = half(ctrl, ub) * 0.97;
    const mid = X((ut + ub) / 2) - 2 + shift;
    d.push(`M${(X(ut) + shift).toFixed(1)} ${(48 - ht).toFixed(1)} Q${mid.toFixed(1)} ${(48 + ht * 0.15).toFixed(1)} ${(X(ub) + shift).toFixed(1)} ${(48 + hb).toFixed(1)}`);
  }
  return d.join(' ');
}
function seeded(seed) {   // mulberry32
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const NSS = { 'vector-effect': 'non-scaling-stroke' };

const JUTE = 'img/cal/rope-strip.jpg';
let juteSeq = 0;

/** The rope drawing, bottom to top: shadow, body, shading, highlight, grooves, ridges, fibres, outline, frayed ends. */
function ropeLayers(ctrl, phone) {
  const pitch = phone ? 0.034 : 0.017, lean = phone ? 0.026 : 0.013, ridge = phone ? 6 : 3;
  const rand = seeded(Math.round(ctrl.reduce((a, b) => a + b, 0) * 1e6));
  const fibres = [];
  for (let k = 0; k < (phone ? 60 : 140); k++) {
    const u = 0.01 + rand() * 0.98, h = half(ctrl, u), y = 48 + (rand() * 2 - 1) * h * 0.85;
    const len = 5 + rand() * 9, ang = -0.5 + rand() * 0.35;
    fibres.push(`M${X(u).toFixed(1)} ${y.toFixed(1)} l${(Math.cos(ang) * len).toFixed(1)} ${(Math.sin(ang) * len).toFixed(1)}`);
  }
  const frays = [];
  for (const [u, dir] of [[0, -1], [1, 1]]) {
    const h = half(ctrl, u);
    for (let k = 0; k < 10; k++) {
      const y = 48 - h * 0.9 + (k / 9) * h * 1.8, len = 6 + rand() * 7, x = X(u);
      frays.push(`M${x.toFixed(1)} ${y.toFixed(1)} q${(dir * len * 0.6).toFixed(1)} ${(rand() * 4 - 2).toFixed(1)} ${(dir * len).toFixed(1)} ${(rand() * 6 - 3).toFixed(1)}`);
    }
  }
  // The rope's body is the photographed jute (img/cal/rope-strip.jpg), clipped to the rope's shape; the drawn shading,
  // twists and fibres stay on top, lighter. Without the photo the plain fill underneath shows.
  let hMax = 0;
  for (let k = 0; k <= 40; k++) hMax = Math.max(hMax, half(ctrl, k / 40));
  const id = `rp-jute-${++juteSeq}`;
  const clip = svg('clipPath', { id }, svg('path', { d: band(ctrl, 0, 1, -1, 1) }));
  const photo = svg('image', { href: JUTE, x: 0, y: (48 - hMax).toFixed(1), width: 1000, height: (2 * hMax).toFixed(1), preserveAspectRatio: 'none', 'clip-path': `url(#${id})` });
  return [
    svg('defs', {}, clip),
    svg('path', { d: band(ctrl, 0, 1, -0.7, 1.05, 7), fill: '#3A2A14', 'fill-opacity': 0.12 }),
    svg('path', { d: band(ctrl, 0, 1, -1, 1), fill: '#B88D4F' }),
    photo,
    svg('path', { d: band(ctrl, 0, 1, 0.3, 1), fill: '#3A2A14', 'fill-opacity': 0.28 }),
    svg('path', { d: band(ctrl, 0, 1, -0.82, -0.32), fill: '#F3E1B6', 'fill-opacity': 0.12 }),
    svg('path', { d: band(ctrl, 0, 1, -1, 1), fill: 'none', stroke: '#5A3F1E', 'stroke-width': 1, 'stroke-opacity': 0.6, ...NSS }),
    svg('path', { d: frays.join(' '), fill: 'none', stroke: '#A07C44', 'stroke-width': 1, ...NSS }),
  ];
}

const flameIcon = () => el('span', { class: 'rp-flame' },
  svg('svg', { viewBox: '0 0 22 30', class: 'rp-flame__svg', 'aria-hidden': 'true' },
    svg('path', { d: 'M11 1 C15 8 20 12 20 19 C20 25 16 29 11 29 C6 29 2 25 2 19 C2 14 6 11 8 6 C9 10 10 12 12 13 C12 8 11 5 11 1 Z', fill: '#E08A2E' }),
    svg('path', { d: 'M11 13 C13 17 15 19 15 22 C15 25.5 13.2 27.5 11 27.5 C8.8 27.5 7 25.5 7 22 C7 19 9.5 17.5 11 13 Z', fill: '#F7D57A' })));

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const nRopes = Math.min(2, p.ropes ?? 2);
  const perRope = p.minutesPerRope ?? 60;
  const target = p.target ?? 45;
  const tol = p.tolerance ?? 0.5;
  const winRule = p.win ?? 'rope';
  const secPerMin = globalThis.__ropesSecondsPerMinute ?? p.secondsPerMinute ?? 2;   // the global is for testing only
  const phoneQuery = window.matchMedia('(max-width: 767px)');
  const lo = target - tol, hi = target + tol;

  let ropes, t, phase, planned, spots, lastOut, raf, last, cursor;

  // ---- Steps ----
  const step = (n, title, text) => el('li', { class: `rp-step${n === 3 ? ' rp-step--gold' : ''}` },
    el('span', { class: 'rp-step__num', 'aria-hidden': 'true' }, n),
    el('div', {}, el('strong', {}, title), ' ', el('span', {}, text)));
  const steps = el('ol', { class: 'rp-steps' },
    step(1, 'Touche pour allumer', 'Touche n’importe quel point d’une corde, extrémités comprises. Ajoute autant de points que tu veux.'),
    step(2, 'Lance le chrono', 'Tous les points s’allument en même temps. Tu peux continuer à toucher pendant que ça brûle.'),
    step(3, 'Vise la fenêtre', `${winRule === 'rope' ? 'Une corde qui finit de brûler' : 'Une flamme qui s’éteint'} entre ${fmt(lo)} et ${fmt(hi)}, et c’est gagné.`));

  // ---- Clock bar ----
  const digits = el('span', { class: 'rp-digits' }, '00:00');
  const fill = el('span', { class: 'rp-track__fill' });
  const statusText = el('span', {});
  const status = el('span', { class: 'rp-status' }, el('span', { class: 'rp-status__dot' }), statusText);
  const pct = (m) => `${(m / perRope) * 100}%`;
  const ticks = el('div', { class: 'rp-ticks' },
    [0, 15, 30, 45, 60].filter((m) => m <= perRope).map((m) => el('span', {
      class: `rp-tick${m === target ? ' rp-tick--target' : ''}${m === 15 ? ' rp-tick--wide' : ''}`, style: `left:${pct(m)}`,
    }, m, m === target ? el('span', { class: 'rp-tick__word' }, ' · cible') : null)));
  const bar = el('div', { class: 'rp-bar' },
    el('div', { class: 'rp-elapsed' },
      el('span', { class: 'rp-eyebrow' }, 'Écoulé'),
      el('div', { class: 'rp-time' }, digits, el('span', { class: 'rp-of' }, ` / ${fmt(perRope)}`))),
    el('div', { class: 'rp-timeline' },
      el('div', { class: 'rp-track' }, fill,
        el('span', { class: 'rp-track__window', style: `left:${pct(lo)};width:${pct(hi - lo)}` }),
        el('span', { class: 'rp-track__handle', style: `left:${pct(target)}` })),
      ticks),
    status);

  // ---- Ropes ----
  const live = el('p', { class: 'sr-only', 'aria-live': 'polite' });
  const ropeViews = Array.from({ length: nRopes }, (_, k) => {
    const count = el('span', { class: 'rp-rope__count' });
    const art = svg('svg', { viewBox: '0 0 1000 96', preserveAspectRatio: 'none', class: 'rp-rope__svg', 'aria-hidden': 'true' });
    const staticLayer = svg('g', {});
    const burntLayer = svg('g', {});
    art.append(staticLayer, burntLayer);
    const markers = el('span', { class: 'rp-rope__markers', 'aria-hidden': 'true' });
    const button = el('button', { type: 'button', class: 'rp-rope__btn', 'aria-label': `Corde ${LETTERS[k]} : touche pour placer une flamme` }, art, markers);
    const row = el('div', { class: 'rp-rope' },
      el('div', { class: 'rp-rope__label' }, el('span', { class: 'rp-rope__letter' }, el('span', { class: 'rp-rope__word' }, 'Corde '), LETTERS[k]), count),
      button);
    button.addEventListener('click', (e) => onRopeClick(k, e));
    button.addEventListener('keydown', (e) => onRopeKey(k, e));
    button.addEventListener('blur', () => { if (cursor?.rope === k) { cursor = null; draw(); } });
    return { row, count, staticLayer, burntLayer, markers, button };
  });
  const legend = el('p', { class: 'rp-legend' },
    el('span', { class: 'rp-legend__item' }, el('span', { class: 'rp-swatch rp-swatch--thick' }), 'Épais : brûle lentement'),
    el('span', { class: 'rp-legend__item' }, el('span', { class: 'rp-swatch rp-swatch--thin' }), 'Fin : brûle vite'),
    el('span', { class: 'rp-legend__note' }, `Chaque corde brûle en exactement ${perRope} minutes au total. Nouvel essai, nouvelles cordes. 1 minute = ${secPerMin} seconde${secPerMin > 1 ? 's' : ''}.`));

  // ---- Banner + footer ----
  const bannerEyebrow = el('span', { class: 'rp-eyebrow' });
  const bannerTitle = el('p', { class: 'rp-banner__title' });
  const bannerBtn = el('button', { type: 'button', class: 'rp-banner__btn' });
  const banner = el('div', { class: 'rp-banner', hidden: true, role: 'status' }, el('div', {}, bannerEyebrow, bannerTitle), bannerBtn);
  const icon = (d) => svg('svg', { viewBox: '0 0 16 16', class: 'rp-icon', 'aria-hidden': 'true' }, svg('path', { d }));
  const startBtn = el('button', { type: 'button', class: 'rp-btn rp-btn--start' }, icon('M5 3.5 L12.5 8 L5 12.5 Z'), 'Lancer le chrono');
  const clearBtn = el('button', { type: 'button', class: 'rp-btn' }, 'Effacer les points');
  const newBtn = el('button', { type: 'button', class: 'rp-btn' }, icon('M12.6 6.2 A5 5 0 1 0 13 9 M12.8 2.8 V6.4 H9.2'), 'Nouvelles cordes');

  const board = el('section', { class: 'rp-board', 'aria-label': 'Plateau' },
    bar,
    el('div', { class: 'rp-ropes' }, ropeViews.map((v) => v.row), legend, banner),
    el('div', { class: 'rp-footer' }, el('div', { class: 'rp-footer__left' }, clearBtn, newBtn), startBtn));

  container.append(el('div', { class: 'ropes' }, steps, board, live));

  // ---- State ----
  function reset() {
    cancelAnimationFrame(raf);
    ropes = Array.from({ length: nRopes }, () => makeRope(makeProfile(Math.random, 400, perRope)));
    t = 0;
    phase = 'planning';           // planning → burning → won | missed
    planned = ropes.map(() => []);
    spots = ropes.map(() => 0);
    lastOut = null;
    cursor = null;
    banner.hidden = true;
    buildRopes();
    draw();
  }
  function buildRopes() {
    const phone = phoneQuery.matches;
    ropeViews.forEach((v, k) => v.staticLayer.replaceChildren(...ropeLayers(ropes[k].ctrl, phone)));
  }
  phoneQuery.addEventListener?.('change', () => { if (container.isConnected) { buildRopes(); draw(); } });

  const say = (text) => { live.textContent = text; };
  const where = (u) => (u === 0 ? 'at the left end' : u === 1 ? 'at the right end' : `à ${Math.round(u * 100)} %`);
  const snap = (u) => (u <= SNAP ? 0 : u >= 1 - SNAP ? 1 : u);

  // ---- Drawing ----
  function draw() {
    const phone = phoneQuery.matches;
    ropeViews.forEach((v, k) => {
      const rope = ropes[k];
      const { burnt, flames } = pieces(rope);
      v.burntLayer.replaceChildren(...burnt.flatMap(([a, b]) => [
        svg('path', { d: band(rope.ctrl, a, b, -1.04, 1.04), fill: '#231E1A', 'fill-opacity': 0.92 }),
        svg('path', { d: twists(rope.ctrl, a, b, 0, phone ? 0.034 : 0.017, phone ? 0.026 : 0.013), fill: 'none', stroke: '#6A625A', 'stroke-width': 1.2, ...NSS }),
      ]));
      const at = (u) => `${(1.2 + 97.6 * u).toFixed(2)}%`;
      v.markers.replaceChildren(...[
        ...planned[k].map((u) => el('span', { class: 'rp-pin', style: `left:${at(u)}` })),
        ...flames.map((f) => { const m = flameIcon(); m.style.left = at(f.u); return m; }),
        cursor?.rope === k ? el('span', { class: 'rp-cursor', style: `left:${at(cursor.u)}` }) : null,
      ].filter(Boolean));
      const n = spots[k] + planned[k].length;
      v.count.textContent = `${n} point${n > 1 ? 's' : ''}`;
      v.button.disabled = phase === 'won' || phase === 'missed';
    });

    digits.textContent = fmt(t);
    fill.style.width = `${Math.min(100, (t / perRope) * 100)}%`;
    const burning = ropes.reduce((s, r) => s + r.flames.length, 0);
    const st = {
      planning: ['idle', 'Place tes flammes'],
      burning: ['burning', `${burning} flamme${burning > 1 ? 's' : ''} allumée${burning > 1 ? 's' : ''}`],
      won: ['won', 'Résolu'],
      missed: ['missed', 'Raté'],
    }[phase];
    status.dataset.state = st[0];
    statusText.textContent = st[1];

    startBtn.hidden = phase !== 'planning';
    startBtn.disabled = !planned.some((list) => list.length);
    clearBtn.disabled = phase === 'planning' && !planned.some((list) => list.length);
  }

  // ---- Lighting ----
  function act(k, u) {
    u = snap(u);
    if (phase === 'planning') {
      const list = planned[k];
      const same = list.findIndex((x) => Math.abs(x - u) < 0.03);
      if (same >= 0) { list.splice(same, 1); say(`Point retiré de la corde ${LETTERS[k]}`); }
      else { list.push(u); say(`Point placé sur la corde ${LETTERS[k]} ${where(u)}`); }
    } else if (phase === 'burning') {
      if (!light(ropes[k], u)) return;              // already burnt there: nothing happens
      spots[k]++;
      say(`Corde ${LETTERS[k]} allumée ${where(u)}`);
    } else return;
    draw();
  }
  function onRopeClick(k, e) {
    if (e.detail === 0) { act(k, cursor?.rope === k ? cursor.u : 0); return; }   // keyboard Enter/Space
    const r = ropeViews[k].button.getBoundingClientRect();
    act(k, Math.min(1, Math.max(0, ((e.clientX - r.left) / r.width - 0.012) / 0.976)));
  }
  function onRopeKey(k, e) {
    const move = { ArrowLeft: -0.05, ArrowRight: 0.05 }[e.key];
    if (move == null && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const u0 = cursor?.rope === k ? cursor.u : 0;
    const u = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : Math.min(1, Math.max(0, Math.round((u0 + move) * 20) / 20));
    cursor = { rope: k, u };
    say(`Corde ${LETTERS[k]}, ${where(u)}`);
    draw();
  }

  // ---- Clock ----
  startBtn.addEventListener('click', () => {
    if (phase !== 'planning' || !planned.some((l) => l.length)) return;
    planned.forEach((list, k) => list.forEach((u) => { if (light(ropes[k], u)) spots[k]++; }));
    planned = ropes.map(() => []);
    phase = 'burning';
    say('Le chrono tourne');
    last = performance.now();
    draw();
    raf = requestAnimationFrame(tick);
  });
  clearBtn.addEventListener('click', () => { if (phase === 'planning') { planned = ropes.map(() => []); draw(); } else reset(); });
  newBtn.addEventListener('click', () => reset());

  function tick(now) {
    if (!container.isConnected || phase !== 'burning') return;
    let dt = Math.min(now - last, 100) / 1000 / secPerMin;   // real seconds → clock minutes
    last = now;
    while (dt > 1e-9) {
      const { used, out } = advance(ropes, dt);
      t += used;
      dt -= used;
      for (const o of out) {
        if (o.burntOut) { lastOut = { rope: o.rope, t }; say(`La corde ${LETTERS[o.rope]} a fini de brûler à ${fmt(t)}`); }
        const counts = winRule === 'rope' ? o.burntOut : true;
        if (counts && t >= lo - 1e-9 && t <= hi + 1e-9) { win(o.rope); return; }
      }
    }
    if (t > hi || ropes.every(burntOut)) { miss(); return; }
    draw();
    raf = requestAnimationFrame(tick);
  }

  function win(k) {
    phase = 'won';
    draw();
    api.ownsReward?.();      // the result banner has its own "Collect your reward" (after a reload, the shared one shows)
    api.onSolved({ celebrateLater: true });
    say(`Résolu à ${fmt(t)}`);
    showBanner('won', `La corde ${LETTERS[k]} s’est éteinte à ${fmt(t)}`, 'Pile dans la fenêtre.');
  }
  function miss() {
    phase = 'missed';
    draw();
    say(`Raté. ${lastOut ? `La corde ${LETTERS[lastOut.rope]} s’est éteinte à ${fmt(lastOut.t)}` : 'Aucune corde ne s’est éteinte dans la fenêtre'}`);
    showBanner('missed', lastOut ? `La corde ${LETTERS[lastOut.rope]} s’est éteinte à ${fmt(lastOut.t)}` : `Rien ne s’est éteint avant ${fmt(hi)}`, 'Pas cette fois.');
  }
  function showBanner(kind, eyebrow, title) {
    banner.dataset.kind = kind;
    bannerEyebrow.textContent = eyebrow;
    bannerTitle.textContent = title;
    if (kind === 'won') {
      bannerBtn.hidden = !api.hasCelebration?.();
      bannerBtn.textContent = 'Récupérer ta récompense';
      bannerBtn.onclick = () => { api.celebrate?.(); bannerBtn.hidden = true; };
    } else {
      bannerBtn.hidden = false;
      bannerBtn.textContent = 'Réessayer';
      bannerBtn.onclick = () => reset();
    }
    banner.hidden = false;
  }

  reset();
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const errors = [];
  if (p.ropes != null && !(p.ropes >= 1 && p.ropes <= 2)) errors.push('"ropes" must be 1 or 2');
  if (p.target != null && !(p.target > 0)) errors.push('"target" must be a positive number of minutes');
  if (p.win != null && !['rope', 'flame'].includes(p.win)) errors.push('"win" must be "rope" or "flame"');
  return errors;
}
