// Finale page (#/recap): "Merry Christmas", the 25 days as a 5 × 5 grid, and the chocolate voucher.
// Reachable once door 25 is solved; the calendar keeps a link to it afterwards. Design: Door25 spec, section 7.
// "Save voucher" draws just the voucher on a canvas (2×) and downloads it as a PNG: no library, no shop branding.

import { CONFIG } from '../config.js';
import * as store from './storage.js';
import { dayStatus, hintSpend, totalCredit } from './progress.js';
import { formatChf } from './credit.js';
import { el, pad2, plainTitle, weekdayName } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const STAR = 'M12 0c.6 6.5 5.5 11.4 12 12-6.5.6-11.4 5.5-12 12-.6-6.5-5.5-11.4-12-12C6.5 11.4 11.4 6.5 12 0z';
const svg = (inner, cls, viewBox = '0 0 24 24') => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', viewBox); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = inner;
  return s;
};
const amount = (rp) => formatChf(rp).replace(/^CHF\s*/, '');

export function renderRecap(app, ctx) {
  const today = ctx.today();
  const days = [];
  for (let d = CONFIG.firstDay; d <= CONFIG.lastDay; d++) {
    const rec = store.getDay(d);
    let status = dayStatus(d, today, rec);
    if (status === 'today' || status === 'locked') status = 'open';
    days.push({ day: d, rec, status, title: `Porte ${d}` });
  }
  const total = totalCredit(store.allDays());
  const earned = days.filter((x) => x.status === 'solved-credit');
  const fun = days.filter((x) => x.status === 'solved-fun');
  const missed = days.filter((x) => x.status === 'missed' || x.status === 'open');
  const hints = days.reduce((a, x) => a + (x.rec.hintsPaid ?? 0), 0);
  const spent = earned.reduce((a, x) => a + hintSpend(x.rec), 0);
  let selected = CONFIG.lastDay;

  // Titles come from each door's content file.
  Promise.all(days.map((x) => fetch(`content/day-${pad2(x.day)}.json`).then((r) => r.json()).then((j) => { x.title = plainTitle(j.title ?? x.title); }).catch(() => {})))
    .then(() => drawDetail());

  // ── Hero ──
  const stars = svg(Array.from({ length: 14 }, (_, i) => {
    const x = (i * 137) % 600, y = (i * 71) % 240, r = 2 + (i % 3);
    return `<path d="${STAR}" transform="translate(${x} ${y}) scale(${r / 12})" fill="#E2C070" opacity="${0.15 + (i % 4) * 0.08}"/>`;
  }).join(''), 'fin-hero__stars', '0 0 600 240');
  const stat = (n, label) => el('div', { class: 'fin-stat' }, el('span', { class: 'fin-stat__n' }, n), el('span', { class: 'fin-stat__label' }, label));
  const hero = el('section', { class: 'fin-hero' }, stars,
    el('p', { class: 'fin-eyebrow' }, `Avent ${CONFIG.year} · les ${CONFIG.lastDay} portes`),
    el('h2', { class: 'fin-hero__title' }, 'Joyeux Noël.'),
    el('p', { class: 'fin-hero__text' }, 'Vingt-cinq portes, un atelier et un coffre-fort plus tard, voici tout ce que tu as gagné en chemin.'),
    el('p', { class: 'fin-eyebrow fin-eyebrow--fund' }, 'Tes points'),
    el('p', { class: 'fin-hero__total' }, formatChf(total)),
    el('div', { class: 'fin-stats' },
      stat(earned.length, 'le jour même'), stat(fun.length, 'pour le plaisir'), stat(missed.length, 'manquées'), stat(hints, hints > 1 ? 'indices utilisés' : 'indice utilisé')));

  // ── Your 25 days ──
  const grid = el('div', { class: 'fin-grid', role: 'list' });
  const detail = el('div', { class: 'fin-detail', 'aria-live': 'polite' });
  function resultText(x) {
    const h = x.rec.hintsPaid ?? 0;
    const hintWords = h ? ` · ${h} indice${h > 1 ? 's' : ''} utilisé${h > 1 ? 's' : ''}` : '';
    if (x.status === 'solved-credit') return `${formatChf(x.rec.creditEarned)} gagnés${hintWords}`;
    if (x.status === 'solved-fun') return 'Résolue plus tard, pour le plaisir';
    return 'Manquée';
  }
  function drawGrid() {
    grid.replaceChildren(...days.map((x) => {
      const h = Math.min(3, x.rec.hintsPaid ?? 0);
      const cls = x.status === 'solved-credit' ? (x.day === CONFIG.lastDay ? 'is-finale' : 'is-earned') : x.status === 'solved-fun' ? 'is-fun' : 'is-missed';
      return el('button', {
        type: 'button', role: 'listitem', class: `fin-day ${cls}${x.day === selected ? ' is-selected' : ''}`,
        'aria-pressed': String(x.day === selected), 'aria-label': `Porte ${x.day} : ${resultText(x)}`,
        onclick: () => { selected = x.day; drawGrid(); drawDetail(); },
      }, el('span', { class: 'fin-day__n' }, x.day),
      el('span', { class: 'fin-day__v' }, x.status === 'solved-credit' ? amount(x.rec.creditEarned) : x.status === 'solved-fun' ? 'plaisir' : '—'),
      h ? el('span', { class: 'fin-day__dots', 'aria-hidden': 'true' }, ...Array(h).fill(0).map(() => el('i', {}))) : null);
    }));
  }
  function drawDetail() {
    const x = days[selected - 1];
    detail.replaceChildren(
      el('span', { class: 'fin-eyebrow fin-eyebrow--dark' }, `Porte ${x.day} · ${weekdayName(CONFIG.year, CONFIG.month, x.day)} ${x.day} décembre`),
      el('div', { class: 'fin-detail__row' }, el('span', { class: 'fin-detail__title' }, x.title), el('span', { class: 'fin-detail__result' }, resultText(x))));
  }
  const legend = el('div', { class: 'fin-legend' },
    ...[['is-earned', 'Points gagnés le jour même'], ['is-fun', 'Résolue plus tard, pour le plaisir'], ['is-missed', 'Manquée'], ['is-hint', 'Indice utilisé']]
      .map(([c, t]) => el('span', {}, el('i', { class: c, 'aria-hidden': 'true' }), t)));
  const days25 = el('section', { class: 'fin-card' },
    el('div', { class: 'fin-card__head' }, el('h3', { class: 'fin-card__title' }, 'Tes ', el('em', {}, `${CONFIG.lastDay} jours`)), el('span', { class: 'fin-card__meta' }, 'Touche un jour pour le voir')),
    grid, detail, legend,
    el('div', { class: 'fin-total' }, el('span', {}, `Total, après ${formatChf(spent)} d’indices`), el('strong', {}, formatChf(total))));

  // ── Certificate of success (French edition: no chocolate, points out of a maximum) ──
  const dateText = `25 décembre ${CONFIG.year}`;
  const maxPts = Object.values(CONFIG.schedule).reduce((s, t) => s + (CONFIG.tiers[t]?.rappen ?? 0), 0);
  const pct = maxPts ? Math.round((total / maxPts) * 100) : 0;
  const outOf = `sur ${formatChf(maxPts)} · ${pct} % de réussite`;
  const corner = (cls) => svg('<path d="M2 30V8a6 6 0 0 1 6-6h22"/><path d="M8 30V14a6 6 0 0 1 6-6h16"/><circle cx="8" cy="8" r="2.2"/>', `fin-voucher__corner ${cls}`, '0 0 32 32');
  const voucher = el('div', { class: 'fin-voucher', role: 'img', 'aria-label': `Diplôme de réussite : ${formatChf(total)} ${outOf}, avec toute mon amitié, Léa, ${dateText}` },
    el('div', { class: 'fin-voucher__frame' },
      corner('is-tl'), corner('is-tr'), corner('is-bl'), corner('is-br'),
      svg(`<path d="${STAR}" fill="#C9A04E"/>`, 'fin-voucher__star'),
      el('p', { class: 'fin-voucher__eyebrow' }, `Diplôme de réussite · Avent ${CONFIG.year}`),
      el('p', { class: 'fin-voucher__good' }, 'Décerné pour'),
      el('p', { class: 'fin-voucher__amount' }, formatChf(total)),
      el('p', { class: 'fin-voucher__where' }, outOf),
      el('span', { class: 'fin-voucher__rule', 'aria-hidden': 'true' }),
      el('p', { class: 'fin-voucher__love' }, 'avec toute mon amitié, Léa'),
      el('p', { class: 'fin-voucher__date' }, dateText)));
  const saveBtn = el('button', { type: 'button', class: 'fin-btn fin-btn--save', onclick: () => saveVoucher(total, dateText, saveBtn, outOf) },
    svg('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', 'fin-btn__ic'), 'Enregistrer le diplôme');

  app.append(el('section', { class: 'fin' },
    el('a', { class: 'back', href: '#/' }, el('span', { class: 'back__chevron', 'aria-hidden': 'true' }, '‹'), 'Retour au calendrier'),
    hero, days25,
    el('div', { class: 'fin-card__head fin-card__head--voucher' }, el('h3', { class: 'fin-card__title' }, 'Ton ', el('em', {}, 'diplôme')),
      el('span', { class: 'fin-card__meta' }, 'Enregistre-le en image pour le garder')),
    voucher,
    el('div', { class: 'fin-actions' }, saveBtn, el('a', { class: 'fin-btn', href: '#/' }, 'Retour au calendrier'))));
  drawGrid();
  drawDetail();
  return {};
}

/**
 * Canvas text can't ask for lining figures, and Cormorant's default figures are old-style (the 3 and 5 drop below the
 * line). So the amount uses a copy of Cormorant 600 loaded with "lnum" switched on. Falls back to the normal font.
 */
let liningFont = null;
async function liningSerif() {
  if (liningFont) return liningFont;
  try {
    const href = [...document.querySelectorAll('link[rel=stylesheet]')].map((l) => l.href).find((h) => h.includes('Cormorant'));
    const css = await fetch(href).then((r) => r.text());
    const block = css.split('@font-face').find((b) => b.includes("'Cormorant Garamond'") && b.includes('font-weight: 600') && b.includes('font-style: normal') && b.includes('U+0000-00FF'));
    const url = block?.match(/url\(([^)]+)\)/)?.[1];
    if (!url) throw new Error('no font');
    const face = new FontFace('VoucherSerif', `url(${url})`, { weight: '600', featureSettings: '"lnum" 1' });
    await face.load();
    document.fonts.add(face);
    liningFont = '"VoucherSerif"';
  } catch {
    liningFont = '"Cormorant Garamond"';
  }
  return liningFont;
}

/** Draws the voucher alone on a canvas at 2× and downloads it as a PNG. */
async function saveVoucher(total, dateText, btn, outOf) {
  const label = btn.lastChild.textContent;
  btn.lastChild.textContent = 'Enregistrement…';
  try {
    await Promise.all(['600 72px "Cormorant Garamond"', 'italic 400 28px "Cormorant Garamond"', '500 12px Jost', '400 16px Jost']
      .map((f) => document.fonts?.load(f).catch(() => null)));
    const amountFont = await liningSerif();
    const Wd = 720, Ht = 440, k = 2;
    const c = document.createElement('canvas');
    c.width = Wd * k; c.height = Ht * k;
    const g = c.getContext('2d');
    g.scale(k, k);
    const bg = g.createLinearGradient(0, 0, Wd, Ht);
    bg.addColorStop(0, '#FFFDF8'); bg.addColorStop(1, '#F7F0E2');
    g.fillStyle = bg; g.fillRect(0, 0, Wd, Ht);
    g.strokeStyle = '#C9A04E';
    g.lineWidth = 1.5; g.strokeRect(14, 14, Wd - 28, Ht - 28);
    g.lineWidth = .8; g.strokeRect(21, 21, Wd - 42, Ht - 42);
    // Corner flourishes.
    const flourish = (x, y, sx, sy) => {
      g.save(); g.translate(x, y); g.scale(sx, sy);
      g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(0, 34); g.lineTo(0, 10); g.quadraticCurveTo(0, 0, 10, 0); g.lineTo(34, 0); g.stroke();
      g.beginPath(); g.moveTo(7, 34); g.lineTo(7, 17); g.quadraticCurveTo(7, 7, 17, 7); g.lineTo(34, 7); g.stroke();
      g.beginPath(); g.arc(10, 10, 2.4, 0, Math.PI * 2); g.fillStyle = '#C9A04E'; g.fill();
      g.restore();
    };
    flourish(30, 30, 1, 1); flourish(Wd - 30, 30, -1, 1); flourish(30, Ht - 30, 1, -1); flourish(Wd - 30, Ht - 30, -1, -1);
    // Star mark.
    g.save(); g.translate(Wd / 2 - 9, 58); g.scale(18 / 24, 18 / 24); g.fillStyle = '#C9A04E'; g.fill(new Path2D(STAR)); g.restore();
    const text = (t, y, font, color, spacing = 0) => {
      g.font = font; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      if ('letterSpacing' in g) g.letterSpacing = `${spacing}px`;
      g.fillText(t, Wd / 2, y);
      if ('letterSpacing' in g) g.letterSpacing = '0px';
    };
    text(`DIPLÔME DE RÉUSSITE · AVENT ${CONFIG.year}`, 108, '500 12px Jost, sans-serif', '#7A2232', 3);
    text('Décerné pour', 150, 'italic 400 28px "Cormorant Garamond", Georgia, serif', '#1F3329');
    text(formatChf(total), 228, `600 72px ${amountFont}, Georgia, serif`, '#1F3329');
    text(outOf, 268, '400 16px Jost, sans-serif', '#3E4A44');
    g.strokeStyle = '#C9A04E'; g.lineWidth = 1; g.beginPath(); g.moveTo(Wd / 2 - 60, 296); g.lineTo(Wd / 2 + 60, 296); g.stroke();
    text('avec toute mon amitié, Léa', 338, 'italic 400 28px "Cormorant Garamond", Georgia, serif', '#7A2232');
    text(dateText.toUpperCase(), 370, '500 12px Jost, sans-serif', '#6B5E48', 3);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: `diplome-avent-${CONFIG.year}.png` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    btn.lastChild.textContent = 'Enregistré';
    setTimeout(() => { btn.lastChild.textContent = label; }, 2500);
  } catch {
    btn.lastChild.textContent = 'Échec de l’enregistrement. Fais une capture d’écran.';
    setTimeout(() => { btn.lastChild.textContent = label; }, 3500);
  }
}
