// "Door opened": full-screen forest page shown when a puzzle is solved on its day, with gold
// fireworks behind it. The credit is already saved; the button only takes him back to the calendar.

import { formatChf } from './credit.js';
import { el, formatDuration, titleNodes } from './ui.js';

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const STAR = 'M12 0c.6 6.5 5.5 11.4 12 12-6.5.6-11.4 5.5-12 12-.6-6.5-5.5-11.4-12-12C6.5 11.4 11.4 6.5 12 0z';

/**
 * @param {{ day: number, title: string, note?: string, credit: number, tierRappen: number, hintsPaid: number,
 *           fund: number, fundMax: number, streak: number, next: string, buttonText?: string, onClose: () => void }} o
 */
export function showCelebration(o) {
  document.querySelector('.celebration')?.remove();

  const canvas = el('canvas', { class: 'celebration__fireworks', 'aria-hidden': 'true' });
  const star = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  star.setAttribute('viewBox', '0 0 24 24');
  star.setAttribute('class', 'celebration__star');
  star.setAttribute('aria-hidden', 'true');
  star.innerHTML = `<path d="${STAR}" fill="currentColor"/>`;

  const pct = o.fundMax ? Math.max(1.5, Math.min(100, (o.fund / o.fundMax) * 100)) : 0;
  const button = el('button', { class: 'btn btn--gold celebration__button' }, o.buttonText ?? 'Retour au calendrier');

  const page = el('div', { class: 'celebration', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'celebration-title' },
    canvas,
    el('div', { class: 'celebration__bar' },
      el('div', { class: 'brand' }, el('span', { class: 'brand__word' }, 'Advent'), el('span', { class: 'brand__year' }, '2026'))),
    el('div', { class: 'celebration__body' },
      star,
      el('p', { class: 'celebration__eyebrow' }, `Porte ${o.day} · ${o.title}`),
      el('h2', { id: 'celebration-title', class: 'celebration__title' }, titleNodes(o.doneTitle ?? 'Magnifiquement *joué.*')),
      el('div', { class: 'celebration__card' },
        el('p', { class: 'celebration__label' }, 'Ajouté à tes points'),
        el('p', { class: 'celebration__amount' }, `+ ${formatChf(o.credit)}`),
        o.hintsPaid
          ? el('p', { class: 'celebration__detail' }, o.credit
            ? `${formatChf(o.tierRappen)} − ${formatChf(o.hintSpend ?? o.hintsPaid * 20)} d’indices`
            : `Les indices ont mangé les ${formatChf(o.tierRappen)} du jour, mais la gloire est toute à toi.`)
          : null,
        el('div', { class: 'celebration__track' }, el('span', { style: `width:${pct}%` })),
        el('div', { class: 'celebration__meta' },
          el('span', {}, `Total : ${formatChf(o.fund)}`),
          el('span', {}, o.streak ? `Série de ${o.streak} jour${o.streak > 1 ? 's' : ''}` : ''))),
      o.time ? el('p', { class: 'celebration__time' }, `⏱ Résolue en ${formatDuration(o.time)}`) : null,
      o.note ? el('p', { class: 'celebration__note' }, o.note) : null,
      button,
      o.next ? el('p', { class: 'celebration__next' }, o.next) : null));

  document.body.append(page);
  document.body.classList.add('has-celebration');
  const stopFireworks = reducedMotion() ? () => {} : fireworks(canvas);

  const close = () => {
    stopFireworks();
    document.removeEventListener('keydown', onKey);
    page.classList.add('celebration--closing');
    setTimeout(() => { page.remove(); document.body.classList.remove('has-celebration'); }, reducedMotion() ? 0 : 250);
    o.onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  button.addEventListener('click', close, { once: true });
  document.addEventListener('keydown', onKey);
  button.focus({ preventScroll: true });
}

/** Gold firework bursts on a full-screen canvas. Returns a stop function. */
function fireworks(canvas) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const resize = () => {
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  addEventListener('resize', resize);

  const COLORS = ['#c9a45c', '#e6d3a3', '#fff3d6', '#d9b56a', '#f4e4b8', '#b5473a'];
  const particles = [];
  const burst = () => {
    const x = innerWidth * (0.15 + Math.random() * 0.7);
    const y = innerHeight * (0.12 + Math.random() * 0.35);
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    const count = 46 + Math.floor(Math.random() * 20);
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.2;
      const speed = 1.6 + Math.random() * 2.6;
      particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color, size: 1.4 + Math.random() * 1.6 });
    }
  };

  const schedule = [0, 350, 700, 1150, 1600, 2100, 2600];
  const timers = schedule.map((t) => setTimeout(burst, t));
  let frame = 0;
  let stopped = false;

  const step = () => {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.vx *= 0.985;
      p.vy = p.vy * 0.985 + 0.035;
      p.x += p.vx;
      p.y += p.vy;
      p.life -= 0.012;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (!stopped) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);

  return () => {
    stopped = true;
    timers.forEach(clearTimeout);
    cancelAnimationFrame(frame);
    removeEventListener('resize', resize);
  };
}

/** Counts the header total up from `from` to `to` rappen. */
export function animateTotal(node, from, to) {
  if (reducedMotion() || from === to) { node.textContent = formatChf(to); return; }
  const start = performance.now();
  const duration = 900;
  node.classList.add('is-counting');
  const tick = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - t) ** 3;
    node.textContent = formatChf(Math.round(from + (to - from) * eased));
    if (t < 1) requestAnimationFrame(tick);
    else setTimeout(() => node.classList.remove('is-counting'), 400);
  };
  requestAnimationFrame(tick);
}
