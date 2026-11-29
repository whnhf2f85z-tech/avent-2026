// Intro story, shown the first time the calendar is opened (and again via "Read the intro again").
// Text lives in content/intro.json; photos in img/story/.
// Laptop: blurred calendar photo behind a split card (photo left, text right).
// Phone: the photo fills the top, a cream sheet slides over it with the text and buttons pinned at the bottom.

import { CONFIG } from '../config.js';
import { formatChf } from './credit.js';
import { el } from './ui.js';

const CHAPTERS = ['un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix'];
const ARROW = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** "Ho ho… *hold on a second.*" → text with the starred words in <em>. */
function titleParts(text) {
  return String(text ?? '').split(/(\*[^*]+\*)/).filter(Boolean)
    .map((part) => (/^\*.+\*$/.test(part) ? el('em', {}, part.slice(1, -1)) : part));
}

/** CHF 45.00 → CHF 45; CHF 0.20 stays. */
const shortChf = (rappen) => formatChf(rappen).replace(/\.00$/, '');

/** The most he can earn, from the default schedule in config.js. */
const maxRappen = () => Object.values(CONFIG.schedule).reduce((sum, tier) => sum + (CONFIG.tiers[tier]?.rappen ?? 0), 0);

export function renderIntro(app, ctx, { onDone }) {
  const root = el('section', { class: 'story', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'L’histoire' });
  root.append(el('div', { class: 'story__backdrop', 'aria-hidden': 'true' }));
  app.append(root);
  document.documentElement.classList.add('has-story');
  let destroyed = false;
  const cleanups = [];
  const finish = () => { if (!destroyed) onDone(); };

  fetch('content/intro.json', { cache: 'no-cache' })
    .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
    .then((story) => { if (!destroyed) show(story); })
    .catch(() => finish());   // never block the calendar on a missing intro

  function show(story) {
    const pages = story.pages ?? [];
    if (!pages.length) { finish(); return; }
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fill = (text) => String(text).replace(/\{hintCost\}/g, formatChf(CONFIG.hintCostRappen));
    const src = (page) => (page.photo ? (/\//.test(page.photo) ? page.photo : `img/story/${page.photo}`) : null);
    let index = 0;

    const skip = el('button', { type: 'button', class: 'story__skip', onclick: finish }, 'Passer l’histoire');
    const bar = el('div', { class: 'story__bar' },
      el('div', { class: 'brand story__brand', 'aria-hidden': 'true' },
        el('span', { class: 'brand__word' }, 'Avent'), el('span', { class: 'brand__year' }, String(CONFIG.year))),
      skip);
    const photos = el('div', { class: 'story__photos' });
    const caption = el('p', { class: 'story__caption' });
    const media = el('div', { class: 'story__media' }, photos, el('div', { class: 'story__fade', 'aria-hidden': 'true' }), caption);
    const text = el('div', { class: 'story__text', 'aria-live': 'polite' });
    const dots = el('div', { class: 'story__dots', 'aria-hidden': 'true' });
    const nav = el('div', { class: 'story__nav' });
    const sheet = el('div', { class: 'story__sheet' }, el('div', { class: 'story__frame', 'aria-hidden': 'true' }), text,
      el('div', { class: 'story__foot' }, dots, nav));
    const card = el('article', { class: 'story__card' }, media, sheet);
    root.append(bar, card);

    const go = (to) => { if (to < 0 || to >= pages.length || to === index) return; index = to; root.scrollTop = 0; draw(true); };

    function setPhoto(page, animate) {
      const url = src(page);
      if (!url) { photos.replaceChildren(); return; }
      if (!animate) photos.replaceChildren();
      const img = el('img', { class: 'story__photo', src: url, alt: page.caption ?? '', decoding: 'async' });
      if (animate && !reduce) img.classList.add('is-entering');
      if (animate) img.classList.add('is-fading');
      photos.append(img);
      const settle = () => {
        requestAnimationFrame(() => requestAnimationFrame(() => img.classList.remove('is-fading', 'is-entering')));
        setTimeout(() => { while (img.isConnected && img.previousElementSibling) img.previousElementSibling.remove(); }, 450);
      };
      if (!animate) return;
      if (img.complete) settle(); else { img.onload = settle; img.onerror = settle; }
    }

    function draw(animate = false) {
      const page = pages[index];
      const last = index === pages.length - 1;
      setPhoto(page, animate);
      caption.textContent = page.caption ?? '';
      const next = pages[index + 1];
      if (next && src(next)) { const pre = new Image(); pre.src = src(next); }

      text.replaceChildren(...[
        el('div', { class: 'story__eyebrow' },
          el('span', {}, `Chapitre ${CHAPTERS[index] ?? index + 1}`),
          el('span', { class: 'story__count' }, `${index + 1} / ${pages.length}`)),
        el('h2', { class: 'story__title' }, ...titleParts(page.title)),
        el('span', { class: 'story__rule', 'aria-hidden': 'true' }),
        ...(page.text ?? []).map((p) => el('p', { class: 'story__p' }, fill(p))),
        page.aside ? el('p', { class: 'story__aside' }, fill(page.aside)) : null,
        page.facts ? el('dl', { class: 'story__facts' },
          el('div', {}, el('dt', {}, 'Jusqu’à'), el('dd', {}, shortChf(maxRappen()))),
          el('div', {}, el('dt', {}, 'Indice'), el('dd', {}, formatChf(CONFIG.hintCostRappen))),
          el('div', {}, el('dt', {}, 'Mauvaise réponse'), el('dd', {}, 'Gratuit'))) : null,
        last && story.signature ? el('p', { class: 'story__signature' }, story.signature) : null].filter(Boolean));
      if (animate && !reduce) { text.classList.remove('is-in'); void text.offsetWidth; text.classList.add('is-in'); }

      dots.replaceChildren(...pages.map((_, i) => el('span', { class: i === index ? 'is-current' : i < index ? 'is-past' : '' })));
      const nextBtn = el('button', { type: 'button', class: `story__btn ${last ? 'story__btn--gold' : 'story__btn--next'}`, onclick: last ? finish : () => go(index + 1) },
        last ? (story.startButton ?? 'Ouvrir le calendrier') : 'Suivant');
      nextBtn.insertAdjacentHTML('beforeend', ARROW);
      nav.classList.toggle('is-first', index === 0);
      nav.replaceChildren(...[index > 0 ? el('button', { type: 'button', class: 'story__btn story__btn--back', onclick: () => go(index - 1) }, 'Retour') : null, nextBtn].filter(Boolean));
      if (animate) nextBtn.focus({ preventScroll: true });
    }

    const onKey = (e) => {
      if (e.key === 'ArrowRight') go(index + 1);
      else if (e.key === 'ArrowLeft') go(index - 1);
      else if (e.key === 'Escape') finish();
    };
    document.addEventListener('keydown', onKey);
    cleanups.push(() => document.removeEventListener('keydown', onKey));
    let sx = null, sy = 0;
    card.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    card.addEventListener('touchend', (e) => {
      if (sx == null) return;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      sx = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(index + (dx < 0 ? 1 : -1));
    }, { passive: true });

    draw(false);
  }

  return {
    destroy: () => {
      destroyed = true;
      cleanups.forEach((fn) => fn());
      document.documentElement.classList.remove('has-story');
    },
  };
}
