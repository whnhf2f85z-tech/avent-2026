// Guess the country from its exports (in the spirit of the Tradle game): a treemap shows what one country sells
// abroad; he types countries until he finds it. Each guess shows the distance to the hidden country, the direction
// to go, and how close it is (100% = found). Unlimited guesses. Layout: Door13-MadeAbroad-design-spec.
// payload: {
//   "year": 2023,
//   "source": "…",                                            // optional, shown small under the legend
//   "sectors": { "metals": { "label": "Copper", "color": "#A86B48" }, … },   // sector "other" = "Everything else"
//   "products": [{ "name": "Gold", "sector": "precious", "usd": 8150000000, "note": "…" }, …],   // shares are worked out
//   "doneLine": "…"                                           // optional flavour line in the solved banner
// }
// Tapping a tile selects it (the detail bar under the map names it). "Look inside {sector}" in the detail bar, or a
// sector in the legend, opens that sector: only its products fill the map, with their share of the sector too.
// answers.private.json: { "country": "Uzbekistan" } (a name or ISO code from js/countries.js). The shipped answer
// holds the ISO code, obfuscated.

import { el, formatDuration } from '../ui.js';
import { deobfuscate, obfuscate } from '../answers.js';
import { countryByCode, countryPicker, findCountry, suggestions } from './country-picker.js';
import { distanceKm } from './cities.js';

export { findCountry, suggestions };

const MAX_KM = 20000;   // half the Earth's circumference: 0% proximity
const NS = 'http://www.w3.org/2000/svg';
const byCode = { get: countryByCode, has: (code) => !!countryByCode(code) };


/** Compass bearing from a to b along a rhumb line (a constant heading, as on a flat map), degrees clockwise
 *  from north. A great-circle heading would send him "north" from America to Asia, over the pole. */
export function bearing(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  let dLon = rad(b.lon - a.lon);
  if (Math.abs(dLon) > Math.PI) dLon -= Math.sign(dLon) * 2 * Math.PI;
  const dPsi = Math.log(Math.tan(Math.PI / 4 + rad(b.lat) / 2) / Math.tan(Math.PI / 4 + rad(a.lat) / 2));
  return ((Math.atan2(dLon, dPsi) * 180) / Math.PI + 360) % 360;
}
const COMPASS = ['Nord', 'Nord-est', 'Est', 'Sud-est', 'Sud', 'Sud-ouest', 'Ouest', 'Nord-ouest'];
const compass = (deg) => COMPASS[Math.round(deg / 45) % 8];
export const proximity = (km) => Math.round((Math.max(0, MAX_KM - km) / MAX_KM) * 100);

/** Squarified treemap: values sorted largest first → rectangles filling w × h. */
export function squarify(values, w, h) {
  const total = values.reduce((a, b) => a + b, 0);
  const areas = values.map((v) => (v * w * h) / total);
  const out = [];
  let x = 0, y = 0, i = 0;
  const worst = (row, side) => {
    const sum = row.reduce((a, b) => a + b, 0);
    return Math.max((side * side * Math.max(...row)) / (sum * sum), (sum * sum) / (side * side * Math.min(...row)));
  };
  while (i < areas.length) {
    const side = Math.min(w, h);
    const row = [areas[i]];
    let j = i + 1;
    while (j < areas.length && worst([...row, areas[j]], side) <= worst(row, side)) row.push(areas[j++]);
    const thick = row.reduce((a, b) => a + b, 0) / side;
    let off = 0;
    for (const a of row) {
      const len = a / thick;
      out.push(w >= h ? { x, y: y + off, w: thick, h: len } : { x: x + off, y, w: len, h: thick });
      off += len;
    }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    i = j;
  }
  return out;
}

const money = (usd) => (usd >= 1e9 ? `${(usd / 1e9).toFixed(1).replace('.', ',')} milliard${usd >= 2e9 ? 's' : ''} de dollars` : `${Math.round(usd / 1e6)} millions de dollars`);
const pct = (share) => (share >= 0.095 ? `${Math.round(share * 100)} %` : `${(share * 100).toFixed(1).replace('.', ',')} %`);
const km = (n) => `${n.toLocaleString('fr-CH')} km`;
const phone = () => window.matchMedia?.('(max-width: 767px)').matches;
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Dark tile colours get cream text, light ones dark text. */
function inkFor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#2A2620' : '#FFFDF8';
}

function svg(d, cls, viewBox = '0 0 24 24') {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', viewBox); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  for (const path of [d].flat()) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', path); s.append(p); }
  return s;
}
const ICON = {
  arrow: ['M12 19V5', 'M6 11l6-6 6 6'],
  check: 'M5 12.5l4.5 4.5L19 7.5',
};

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const sectors = p.sectors ?? {};
  const last = (x) => (x.sector === 'other' ? 1 : 0);   // "Everything else" goes in the bottom-right corner
  const products = [...(p.products ?? [])].sort((a, b) => last(a) - last(b) || b.usd - a.usd);
  const total = products.reduce((a, b) => a + b.usd, 0);
  const target = byCode.get(deobfuscate(puzzle.answer?.country ?? '', puzzle.answer?.salt ?? ''));
  const sectorOf = (k) => sectors[k] ?? { label: 'Autres', color: '#8C7F70' };
  const sectorUsd = (k) => products.filter((x) => x.sector === k).reduce((a, b) => a + b.usd, 0);
  const sectorSize = (k) => products.filter((x) => x.sector === k).length;
  const sectorKeys = Object.keys(sectors).filter((k) => sectorSize(k))
    .sort((a, b) => (a === 'other') - (b === 'other') || sectorUsd(b) - sectorUsd(a));

  // Draft: { guesses: ["FR", …], spent: ms }
  const saved = api.loadDraft();
  const s = saved && Array.isArray(saved.guesses) ? saved : { guesses: [], spent: 0 };
  // A door marked solved without a saved game here (e.g. solved under older content, or progress moved to
  // another phone) shows a fresh board: never fill in the answer by itself.
  let done = !!target && s.guesses.includes(target.c);
  let zoom = null;          // sector being looked inside, or null for all exports
  let laidOut = false;
  let selected = products[1] ?? products[0];   // the second-largest tile (spec mockup: Cotton yarn)

  // ── Card header ──
  const timerSlot = el('div', { class: 'cd-task__meta sl-timer' });
  const head = el('div', { class: 'sl-top tx-top' },
    el('div', {},
      el('span', { class: 'cd-eyebrow' }, `Ce qu’un pays a vendu à l’étranger${p.year ? ` en ${p.year}` : ''}`),
      el('p', { class: 'tx-question' }, 'Quel est ce ', el('em', {}, 'pays ?')),
      el('p', { class: 'tx-total' }, `${money(total)} de marchandises au total`)),
    timerSlot);

  // ── Treemap · detail bar · legend · source ──
  const map = el('ul', { class: 'tx-map', 'aria-label': `Ce qu’il a vendu à l’étranger${p.year ? ` en ${p.year}` : ''}` });
  const detail = el('div', { class: 'tx-detail' });
  const legend = el('ul', { class: 'tx-legend' });
  const chart = el('div', { class: 'tx-chart' }, map, detail, legend,
    p.source ? el('p', { class: 'tx-source' }, `Source : ${p.source}. Parts de la valeur de toutes les marchandises exportées.`) : null);

  const tiles = products.map((prod) => {
    const color = sectorOf(prod.sector).color;
    const btn = el('button', { type: 'button', class: 'tx-tile__btn',
      'aria-label': `${prod.name}, ${pct(prod.usd / total)} des exportations, ${sectorOf(prod.sector).label}` },
    el('span', { class: 'tx-tile__name' }, prod.name),
    el('span', { class: 'tx-tile__pct' }, pct(prod.usd / total)),
    sectorSize(prod.sector) > 1 ? el('span', { class: 'tx-tile__sub' }, `${pct(prod.usd / sectorUsd(prod.sector))} de la catégorie ${sectorOf(prod.sector).label.toLowerCase()}`) : null);
    const li = el('li', { class: 'tx-tile', style: `--c:${color};background:${color};color:${inkFor(color)}` }, btn);
    li._prod = prod;
    // Tap: open the tile's sector (the deep dive) with this tile selected; inside a sector, a tap just selects.
    btn.addEventListener('click', () => { selected = prod; if (!zoom && sectorSize(prod.sector) > 1) open(prod.sector); else drawSelection(); });
    btn.addEventListener('focus', () => showDetail(prod));
    btn.addEventListener('mouseenter', () => showDetail(prod));
    btn.addEventListener('keydown', (ev) => moveFocus(ev, li));
    return li;
  });
  map.append(...tiles);
  map.addEventListener('mouseleave', () => showDetail(selected));
  map.addEventListener('focusout', (ev) => { if (!map.contains(ev.relatedTarget)) showDetail(selected); });

  function showDetail(prod) {
    const sec = sectorOf(prod.sector);
    const inside = zoom && sectorSize(zoom) > 1 ? ` · ${pct(prod.usd / sectorUsd(zoom))} de la catégorie ${sec.label.toLowerCase()}` : '';
    const action = zoom
      ? el('button', { type: 'button', class: 'tx-detail__btn', onclick: () => open(null) }, el('span', { 'aria-hidden': 'true' }, '‹ '), 'Toutes les exportations')
      : el('span', { class: 'tx-detail__tip' }, 'Touche une case pour regarder dedans');
    detail.replaceChildren(
      el('p', { class: 'tx-detail__text', 'aria-live': 'polite' },
        el('i', { class: 'tx-swatch', style: `background:${sec.color}` }),
        el('strong', {}, prod.name), ` ${pct(prod.usd / total)} des exportations${inside} · ${sec.label}`,
        prod.note ? el('span', { class: 'tx-detail__note' }, prod.note) : null),
      action);
  }
  function drawSelection() {
    tiles.forEach((t) => t.classList.toggle('is-picked', t._prod === selected));
    showDetail(selected);
  }

  // Arrow keys: to the nearest tile in that direction.
  function moveFocus(ev, from) {
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[ev.key];
    if (!dir) { if (ev.key === 'Escape' && zoom) open(null); return; }
    ev.preventDefault();
    const c = (t) => { const r = t.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const [x0, y0] = c(from);
    let best = null, bestScore = Infinity;
    for (const t of tiles) {
      if (t === from || t.classList.contains('is-out')) continue;
      const [x, y] = c(t);
      const along = (x - x0) * dir[0] + (y - y0) * dir[1];
      if (along <= 1) continue;
      const across = Math.abs((x - x0) * dir[1] + (y - y0) * dir[0]);
      const score = along + across * 2;
      if (score < bestScore) { bestScore = score; best = t; }
    }
    best?.querySelector('button').focus();
  }

  function open(key) {
    zoom = key;
    if (key && selected.sector !== key) selected = products.find((x) => x.sector === key);
    drawLegend();
    layout();
    drawSelection();
    (tiles.find((t) => t._prod === selected) ?? tiles[0]).querySelector('button').focus({ preventScroll: true });
  }

  function drawLegend() {
    legend.replaceChildren(...sectorKeys.map((k) => el('li', {},
      el('button', { type: 'button', class: `tx-legend__btn${zoom === k ? ' is-on' : ''}`, 'aria-pressed': String(zoom === k),
        disabled: sectorSize(k) < 2 ? true : null, title: sectorSize(k) > 1 ? `Regarder dans ${sectorOf(k).label.toLowerCase()}` : null,
        onclick: () => open(zoom === k ? null : k) },
      el('i', { style: `background:${sectorOf(k).color}` }),
      el('span', { class: 'tx-legend__name' }, sectorOf(k).label),
      el('span', { class: 'tx-legend__pct' }, `${Math.round((sectorUsd(k) / total) * 100)} %`)))));
  }

  function layout() {
    const W = map.clientWidth, H = map.clientHeight;
    if (!W || !H) return;
    const gap = phone() ? 1 : 1.5;
    const [nameW, nameH, pctW, pctH] = [92, 46, 40, 22];
    const shown = tiles.filter((t) => !zoom || t._prod.sector === zoom);
    // One squarified layout in size order, with "Everything else" placed last (bottom-right corner).
    const rects = squarify(shown.map((t) => t._prod.usd), W + gap, H + gap);
    map.classList.toggle('is-ready', laidOut && !reduced());
    map.classList.toggle('is-zoomed', !!zoom);
    tiles.forEach((t) => {
      const k = shown.indexOf(t);
      const out = k < 0;
      t.classList.toggle('is-out', out);
      t.querySelector('button').tabIndex = out ? -1 : 0;
      if (out) { t.setAttribute('aria-hidden', 'true'); return; }
      t.removeAttribute('aria-hidden');
      const r = rects[k];
      Object.assign(t.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${Math.max(0, r.w - gap)}px`, height: `${Math.max(0, r.h - gap)}px` });
      t.classList.toggle('is-named', r.w >= nameW && r.h >= nameH);
      t.classList.toggle('is-pct', r.w >= pctW && r.h >= pctH);
      t.classList.toggle('is-big', r.w > 240 && r.h > 140);
    });
    laidOut = true;
  }
  const ro = new ResizeObserver(() => requestAnimationFrame(() => { laidOut = false; layout(); }));
  ro.observe(map);

  // ── Guessing: input with autocomplete, then the guesses, then the banner ──
  const picker = countryPicker({ id: 'tx', isUsed: (code) => s.guesses.includes(code), onGuess: (c) => guess(c) });
  const form = picker.form;
  const count = el('span', { class: 'cd-panel__meta' });
  const rows = el('ol', { class: 'tx-rows', 'aria-label': 'Tes propositions' });
  const rowHead = el('div', { class: 'tx-rowhead', 'aria-hidden': 'true' },
    el('span', {}), el('span', {}, 'Pays'), el('span', {}, 'Distance'), el('span', {}, 'Direction'), el('span', {}, 'Proximité'));
  const live = el('p', { class: 'visually-hidden', 'aria-live': 'polite' });
  const win = el('div', { class: 'cd-win tx-win', role: 'status', hidden: true });
  const guessing = el('div', { class: 'tx-guessing' }, form,
    el('div', { class: 'tx-list' },
      el('div', { class: 'cd-panel__head tx-list__head' }, el('h3', { class: 'cd-panel__title' }, 'Tes propositions'), count),
      rowHead, rows),
    win, live);

  const card = el('section', { class: 'cd-card tx-card' }, head, chart, guessing);
  const steps = [
    'Chaque case est un produit que le pays vend à l’étranger. Plus la case est grande, plus sa part est grande.',
    'Propose n’importe quel pays. Tu verras à quelle distance il est, dans quelle direction aller, et à quel point tu es proche.',
    'Propose autant de fois que tu veux. 100 % veut dire trouvé. Les distances se mesurent entre les centres des pays.',
  ];
  const how = el('section', { class: 'cd-panel tx-how' },
    el('h3', { class: 'cd-panel__title' }, 'Comment ça marche'),
    el('ol', { class: 'tx-steps' }, ...steps.map((t, k) => el('li', {}, el('span', { class: `tx-step${k === 2 ? ' tx-step--gold' : ''}`, 'aria-hidden': 'true' }, String(k + 1)), el('span', {}, t)))));
  const hintSlot = el('div', { class: 'cd-panel tx-hintcard' });
  const root = el('div', { class: 'cd tx' }, card, el('div', { class: 'cd-side tx-side' }, how, hintSlot));
  container.append(root);
  api.placeTimer?.(timerSlot);
  api.placeHints?.(hintSlot, { card: true });
  api.ownsReward?.();

  const tick = setInterval(() => {
    if (!root.isConnected) { clearInterval(tick); ro.disconnect(); return; }
    if (document.visibilityState !== 'hidden' && !done) { s.spent = (s.spent ?? 0) + 1000; if (s.spent % 10000 === 0) api.saveDraft(s); }
  }, 1000);

  function guess(c) {
    if (done) return;
    s.guesses.push(c.c);
    const r = result(c.c);
    live.textContent = r.hit ? `${c.n} : trouvé !` : `${c.n} : ${km(r.km)}, ${r.word}, ${r.prox} %`;
    if (r.hit) done = true;
    api.saveDraft(s);
    if (r.hit) api.onSolved();
    draw(true);
    if (!done) picker.focus();
  }

  function result(code) {
    const c = byCode.get(code);
    const hit = code === target?.c;
    const d = hit ? 0 : Math.round(distanceKm(c, target));
    const deg = hit ? 0 : bearing(c, target);
    return { c, hit, km: d, deg, word: hit ? 'Trouvé' : compass(deg), prox: hit ? 100 : proximity(d) };
  }

  function row(code, k, fresh) {
    const r = result(code);
    const tone = r.hit ? 'is-found' : r.prox >= 95 ? 'is-close' : '';
    const icon = el('span', { class: `tx-dir__icon${r.hit ? ' is-found' : ''}` },
      r.hit ? svg(ICON.check, 'tx-ico') : svg(ICON.arrow, 'tx-ico'));
    if (!r.hit) icon.firstChild.style.transform = `rotate(${Math.round(r.deg)}deg)`;
    return el('li', { class: `tx-row ${tone}${fresh ? ' is-new' : ''}`,
      'aria-label': r.hit ? `${r.c.n} : trouvé` : `${r.c.n} : ${km(r.km)}, ${r.word}, proche à ${r.prox} %` },
    el('span', { class: 'tx-row__n' }, String(k + 1)),
    el('span', { class: 'tx-row__name' }, r.c.n),
    el('span', { class: 'tx-row__km' }, km(r.km)),
    el('span', { class: 'tx-dir' }, icon, el('span', { class: 'tx-dir__word' }, r.word)),
    el('span', { class: 'tx-prox' },
      el('span', { class: 'tx-bar' }, el('span', { class: 'tx-bar__fill', style: `width:${r.prox}%` })),
      el('span', { class: 'tx-row__pct' }, `${r.prox} %`)));
  }

  function draw(fresh = false) {
    if (!target) { rows.replaceChildren(el('li', { class: 'tx-empty' }, 'Cette porte n’a pas encore de réponse (lance scripts/build-answers.js).')); return; }
    const n = s.guesses.length;
    rows.replaceChildren(...(n ? s.guesses.map((g, k) => row(g, k, fresh && k === n - 1))
      : [el('li', { class: 'tx-empty' }, 'Aucune proposition pour l’instant. N’importe quel pays est un bon début : la flèche te dira où aller ensuite.')]));
    rowHead.hidden = !n;
    count.textContent = n ? `${n} proposition${n > 1 ? 's' : ''}` : '';
    form.hidden = done;
    win.hidden = !done;
    if (done) {
      win.replaceChildren(...[
        el('div', {},
          el('span', { class: 'cd-win__eyebrow' }, `Trouvé en ${n} proposition${n > 1 ? 's' : ''}${s.spent ? ` · ${formatDuration(s.spent)}` : ''}`),
          el('p', { class: 'cd-win__title' }, `C’est ${target.n}.`),
          p.doneLine ? el('p', { class: 'tx-win__line' }, p.doneLine) : null),
        api.hasCelebration?.() ? el('button', { type: 'button', class: 'cd-win__btn', onclick: (ev) => { api.celebrate?.(); ev.currentTarget.remove(); } }, 'Récupérer ta récompense') : null,
      ].filter(Boolean));
    }
  }

  drawLegend();
  drawSelection();
  draw();
}

export function encodeAnswer(puzzle, entry, salt) {
  const c = findCountry(String(entry.country ?? ''));
  if (!c) throw new Error(`needs "country": a name or ISO code from js/countries.js (got "${entry.country}")`);
  return { salt, country: obfuscate(c.c, salt) };
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const errors = [];
  if (!Array.isArray(p.products) || p.products.length < 3) errors.push('needs at least 3 "products"');
  (p.products ?? []).forEach((x, k) => {
    if (!x.name) errors.push(`product ${k + 1}: "name" is missing`);
    if (!(x.usd > 0)) errors.push(`product ${x.name ?? k + 1}: "usd" must be a positive number`);
    if (x.sector && !p.sectors?.[x.sector]) errors.push(`product ${x.name}: unknown sector "${x.sector}"`);
  });
  if (!puzzle.answer?.country) errors.push('no answer yet: add { "country": "…" } to answers.private.json and run scripts/build-answers.js');
  else if (!byCode.has(deobfuscate(puzzle.answer.country, puzzle.answer.salt))) errors.push('the encoded country is not in js/countries.js');
  return errors;
}
