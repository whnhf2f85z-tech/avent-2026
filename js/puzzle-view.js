// Puzzle screen: header, credit status, the puzzle type, hints. Owns all credit/hint bookkeeping.

import { CONFIG } from '../config.js';
import * as store from './storage.js';
import { dayEnd } from './clock.js';
import { applyHint, applySolve, hintIsPaid, hintSpend, potentialCredit } from './progress.js';
import { formatChf, tierFor, tierLabel, tierRappen } from './credit.js';
import { checkAnswer } from './answers.js';
import { getType } from './puzzles/index.js';
import { puzzleTimer } from './puzzles/common.js';
import { el, formatDuration, pad2, plainTitle, titleNodes, weekdayName } from './ui.js';

const TIER_DOTS = { 'very-easy': 1, easy: 2, medium: 3, hard: 4, 'very-hard': 5, finale: 5 };


const UNLOCK_LABEL = { tool: 'outil de décodage', peek: 'un coup d’œil à toutes les cartes', country: 'afficher le pays de chaque ville', spacing: 'espaces entre les mots', slow: 'lecture plus lente', written: 'voir le code écrit' };
const UNLOCK_TEXT = {
  tool: 'Outil de décodage débloqué. Il est au-dessus de la case réponse.',
  peek: 'Chaque carte a été montrée un instant. Tu les as toutes vues ?',
  country: 'Désormais, chaque ville est accompagnée de son pays.',
  spacing: 'Tu peux maintenant voir le code mot par mot : bouton au-dessus du code.',
  slow: 'Une vitesse plus lente est disponible, sous le bouton Lecture.',
  written: 'Les points et les traits sont maintenant écrits sous le lecteur.',
};

export function showPuzzle(app, day, ctx) {
  // Playground: this puzzle plays as if today were its own day.
  if (ctx.playground) ctx = { ...ctx, today: () => day };
  const root = el('article', { class: 'puzzle' }, el('p', { class: 'note' }, 'Chargement…'));
  app.append(root);

  let puzzle = null;
  let tierRp = 0;
  let tierKey = null;
  let timer = null;
  let destroyed = false;
  let hintArmedUntil = 0;
  let statusKey = '';
  let body = null;
  let restartArmedUntil = 0;
  const restartBtn = el('button', { type: 'button', class: 'restart-btn', onclick: () => restart() });
  const bar = el('div', { class: 'puzzle-bar' });
  const statusEl = el('div', { class: 'info-strip', 'aria-live': 'polite' });
  const hintsEl = el('section', { class: 'hints' });
  const noticeEl = el('div', { class: 'puzzle__notice', 'aria-live': 'polite' });
  // "Collect your reward": every door, once solved for credit, waits for this tap before the celebration page.
  // Types with their own success banner put the button there (api.ownsReward() + hasCelebration/celebrate);
  // for the others this shared banner appears under the puzzle.
  let rewardOwned = false;
  const rewardEyebrow = el('span', { class: 'cd-win__eyebrow' });
  const rewardBtn = el('button', { type: 'button', class: 'cd-win__btn', onclick: () => celebrateNow() }, 'Récupérer ta récompense');
  const rewardBar = el('div', { class: 'cd reward-wrap', hidden: true },
    el('div', { class: 'cd-win reward-bar', role: 'status' },
      el('div', {}, rewardEyebrow, el('p', { class: 'cd-win__title' }, 'Résolue. La porte est ouverte.')), rewardBtn));

  const unlockListeners = [];
  // A type can offer a repeatable hint (e.g. "Reveal a cell") once the written hints are used up.
  let extraHints = [];
  let armedHint = null;
  let hintsOpen = false;
  let hintsMeta = null;
  let hintsReveal = null;
  let hintsCard = false;     // placeHints(slot, { card: true }): an always-open card instead of the collapsible bar
  const revealedHints = () => (puzzle.hints ?? []).slice(0, store.getDay(day).hintsRevealed);
  const hintText = (h) => (typeof h === 'string' ? h : h.text ?? UNLOCK_TEXT[h.unlock] ?? 'Débloqué.');
  const hintLabel = (h) => (typeof h === 'string' ? '' : `: ${h.label ?? UNLOCK_LABEL[h.unlock] ?? h.unlock}`);

  const backLink = () => el('a', { class: 'back', href: '#/' }, el('span', { class: 'back__chevron', 'aria-hidden': 'true' }, '‹'), 'Retour au calendrier');

  load();

  async function load() {
    try {
      const res = await fetch(`content/day-${pad2(day)}.json`, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      puzzle = await res.json();
      if (destroyed) return;
      build();
    } catch (err) {
      if (destroyed) return;
      root.replaceChildren(backLink(), el('p', { class: 'error' }, `Impossible de charger le jour ${day} (${err.message}).`));
    }
  }

  function build() {
    const tier = tierFor(day, puzzle);
    tierRp = tierRappen(tier);
    if (!store.getDay(day).opened) store.setDay(day, { ...store.getDay(day), opened: true, openedAt: ctx.now() });

    body = el('div', { class: 'puzzle__body' });
    // One content width for every door (1040 px); "layout" in a content file no longer changes it.
    tierKey = tier;
    if (puzzle.card) makeShell();
    root.replaceChildren(...[
      doorHero(tier),
      statusEl,
      noticeEl,
      shell ? shell.wrap : body,
      rewardBar,
      hintsEl,
    ].filter(Boolean));

    // Every game is timed from opening to solving (only while it's on screen); shown under the info strip.
    const api = makeApi(puzzle, 'main', solved);
    timer = puzzleTimer(api, { creditTime: () => ctx.today() === day });
    bar.replaceChildren(timer.node, restartBtn);
    noticeEl.after(bar);
    placeShell();
    getType(puzzle.type).render(body, puzzle, api);
    timer.start();
    refresh();
  }

  // Shared game card (Advent2026-Full-Design-Spec §3) for doors whose type draws only the game itself. Opt in with
  // "card": { "eyebrow": "Quiz · five questions", "title": "Get all *five right.*", "how": ["…", "…", "…"] }.
  // Header: eyebrow, title, timer and Start over / Play again; the green banner at the bottom; then "How it works"
  // and "Need a nudge?" (one row per hint) side by side.
  let shell = null;
  function makeShell() {
    const c = puzzle.card;
    const timerSlot = el('div', { class: 'cd-task__meta sl-timer gc__timer' });
    const winSlot = el('div', { class: 'gc__win' });
    const hintPanel = el('div', { class: 'cd-panel gc__hints' });
    const how = c.how?.length ? el('section', { class: 'cd-panel tx-how gc__how' },
      el('h3', { class: 'cd-panel__title' }, 'Comment ça marche'),
      el('ol', { class: 'tx-steps' }, ...c.how.map((s, k) => el('li', {},
        el('span', { class: `tx-step${k === c.how.length - 1 ? ' tx-step--gold' : ''}`, 'aria-hidden': 'true' }, String(k + 1)), el('span', {}, s))))) : null;
    shell = {
      timerSlot, winSlot, hintPanel,
      wrap: el('div', { class: `cd gc gc--${puzzle.type}` },
        el('section', { class: 'cd-card gc__card' },
          el('div', { class: 'sl-top tx-top gc__head' },
            el('div', {}, el('span', { class: 'cd-eyebrow' }, c.eyebrow ?? ''), el('p', { class: 'tx-question' }, titleNodes(c.title ?? ''))),
            timerSlot),
          el('div', { class: 'gc__body' }, body),
          winSlot),
        el('div', { class: 'cd-side tx-side gc__below' }, how, hintPanel)),
    };
  }
  function placeShell() {
    if (!shell) {
      // Doors that keep their own layout and don't place the hints: the same always-open card, at the bottom.
      hintsCard = 'list';
      hintsEl.classList.add('hints--card', 'hints--solo', 'cd', 'cd-panel');
      return;
    }
    shell.timerSlot.append(bar);
    shell.winSlot.append(rewardBar);
    hintsCard = 'list';
    hintsEl.classList.add('hints--inline', 'hints--card');
    shell.hintPanel.append(hintsEl);
  }

  // Door hero (Advent2026-Full-Design-Spec §3): a film-graded photo per door (img/cal/dN.jpg, or the content file's
  // "hero"), the back pill, the lacquered door badge, "Door N · Weekday D December", the title and the intro.
  // Without a photo it stays on the dark ink background.
  function doorHero(tier) {
    const src = puzzle.hero ? (/^(img|content)\//.test(puzzle.hero) ? puzzle.hero : `content/assets/day-${pad2(day)}/${puzzle.hero}`) : `img/cal/d${day}.jpg`;
    const img = el('img', { class: 'dhero__img', src, alt: '', loading: 'lazy', decoding: 'async', style: puzzle.heroFocus ? `object-position:${puzzle.heroFocus}` : null });
    const hero = el('header', { class: 'dhero is-loading' });
    img.addEventListener('load', () => hero.classList.remove('is-loading'));
    img.addEventListener('error', () => { hero.classList.add('is-nophoto'); img.remove(); });
    const weekday = weekdayName(CONFIG.year, CONFIG.month, day);
    hero.append(
      el('div', { class: 'dhero__photo', 'aria-hidden': 'true' }, img),
      el('div', { class: 'dhero__inner' },
        el('a', { class: 'dhero__back', href: '#/' }, el('span', { 'aria-hidden': 'true' }, '‹'),
          el('span', { class: 'dhero__back-long' }, 'Retour au calendrier'), el('span', { class: 'dhero__back-short' }, 'Calendrier')),
        el('div', { class: 'dhero__head' },
          el('div', { class: `door-badge${tier === 'finale' ? ' door-badge--finale' : ''}`, 'aria-hidden': 'true' }, el('span', {}, day)),
          el('p', { class: 'dhero__eyebrow' },
            el('span', {}, `Porte ${day}`), el('span', { class: 'dhero__sep', 'aria-hidden': 'true' }, '·'),
            el('span', {}, `${weekday} ${day} décembre${day === CONFIG.lastDay ? ' · La finale' : ''}`),
            puzzle.placeholder ? el('span', { class: 'placeholder-tag' }, 'Provisoire') : null)),
        el('h2', { class: 'dhero__title puzzle__title' }, titleNodes(puzzle.title ?? `Jour ${day}`)),
        puzzle.intro ? el('p', { class: 'dhero__intro' }, puzzle.intro) : null));
    return hero;
  }

  // "Start over" (or "Play again" once solved): a fresh board. Hints already bought stay revealed, and the
  // timer keeps running: starting over doesn't reset the time.
  function hasProgress() {
    const draft = store.getDay(day).draft;
    return !!draft && Object.values(draft).some((v) => v != null);
  }
  function drawRestart() {
    const rec = store.getDay(day);
    const armed = Date.now() < restartArmedUntil;
    restartBtn.textContent = armed ? 'Touche encore pour tout effacer' : rec.solved && !rec.replay ? '↺ Rejouer' : '↺ Recommencer';
    restartBtn.classList.toggle('is-armed', armed);
  }
  function restart() {
    const rec = store.getDay(day);
    const firstReplay = rec.solved && !rec.replay;
    if (!firstReplay && hasProgress() && Date.now() >= restartArmedUntil) {
      restartArmedUntil = Date.now() + 4000;
      drawRestart();
      setTimeout(() => { if (!destroyed) drawRestart(); }, 4100);
      return;
    }
    restartArmedUntil = 0;
    store.setDay(day, { ...store.getDay(day), draft: {}, replay: rec.solved ? true : undefined });
    rerender();
  }
  function rerender() {
    // Put the timer bar and the hints back in the page before clearing the old board (a type may have moved them).
    noticeEl.after(bar);
    hintsEl.classList.remove('hints--inline', 'hints--card', 'hints--solo', 'cd', 'cd-panel');
    hintsCard = false;
    hintsMeta = null;
    hintsReveal = null;
    body.after(hintsEl);
    body.after(rewardBar);
    if (shell) { shell.wrap.after(hintsEl); shell.wrap.after(rewardBar); }
    rewardOwned = false;
    body.replaceChildren();
    extraHints = [];
    armedHint = null;
    unlockListeners.length = 0;
    placeShell();
    getType(puzzle.type).render(body, puzzle, makeApi(puzzle, 'main', solved));
    refresh();
    body.scrollIntoView?.({ block: 'nearest' });
  }

  /** The api handed to a puzzle type. `draftKey` keeps each stage's draft separate (multi-stage). */
  function makeApi(part, draftKey, onSolved) {
    return {
      day,
      check: (input) => checkAnswer(part.answer, input),
      asset: (name) => (/^(https?:|data:|content\/)/.test(name) ? name : `content/assets/day-${pad2(day)}/${name}`),
      onSolved,
      // A replay ("Play again") shows a fresh board: the puzzle acts as unsolved until it's solved again.
      isSolved: () => { const r = store.getDay(day); return !!r.solved && !r.replay; },
      // True while he replays a door he already solved ("Play again"): just for fun.
      isReplay: () => !!store.getDay(day).replay,
      // "Collect your reward": show the "door opened" page now. False if there's nothing to show (a replay, a
      // solve that didn't earn credit, or already collected).
      celebrate: () => celebrateNow(),
      hasCelebration: () => !!store.getDay(day).rewardPending,
      // The type shows "Collect your reward" in its own banner, so the shared one stays hidden.
      // ownsReward(false) hands it back (e.g. a multi-stage door showing an earlier stage).
      ownsReward: (owned = true) => { rewardOwned = owned; drawReward(); },
      // Hints can unlock features, e.g. { "unlock": "tool" }. A type asks isUnlocked() when it
      // renders and registers onUnlock() to show the feature as soon as that hint is revealed.
      isUnlocked: (name) => revealedHints().some((h) => h?.unlock === name),
      // In-game hints (e.g. one per logo): same price and rules as the day's hints.
      hintIsPaid: () => hintIsPaid(day, ctx.today(), store.getDay(day)),
      hintCost: formatChf(CONFIG.hintCostRappen),
      setExtraHint: (hint) => { extraHints = [hint ?? []].flat(); if (puzzle) renderHints(); },
      refreshHints: () => { if (puzzle && !destroyed) renderHints(); },
      // Move the timer next to the puzzle (e.g. right above a grid).
      // On the shared game card the timer stays in the card header and the hints in the card below.
      placeTimer: (slot, opts) => { if (timer) { if (!shell) slot.append(bar); if (opts?.solvedLabel) timer.setSolvedLabel(opts.solvedLabel); } },
      // Small per-day values a puzzle wants to keep (e.g. the timer).
      stats: {
        get: (k) => store.getDay(day).stats?.[k],
        set: (k, v) => { const rec = store.getDay(day); store.setDay(day, { ...rec, stats: { ...rec.stats, [k]: v } }); },
      },
      // Show the hint section inside the puzzle (e.g. right under a grid) instead of at the bottom of the page.
      // { card: true }: an always-open card ("Need a nudge? · 1 of 4 used · CHF 0.20 each"), no reveal button once solved.
      placeHints: (slot, opts) => {
        if (shell) return;
        hintsEl.classList.remove('hints--solo', 'cd', 'cd-panel');
        hintsCard = opts?.card === 'list' ? 'list' : opts?.card === true;
        hintsMeta = opts?.meta ?? null;      // card: replaces "n used · CHF 0.20 each" ({price} = the hint price)
        hintsReveal = opts?.reveal ?? null;  // card: the reveal button's label instead of "Reveal hint 2"
        hintsEl.classList.add('hints--inline');
        hintsEl.classList.toggle('hints--card', hintsCard);
        slot.append(hintsEl);
        if (puzzle) renderHints();
      },
      useHint: (cost = CONFIG.hintCostRappen) => {
        const rec = store.getDay(day);
        const paid = hintIsPaid(day, ctx.today(), rec);
        store.setDay(day, applyHint(rec, day, ctx.today(), cost));
        refresh();
        return paid;
      },
      onUnlock: (name, fn) => unlockListeners.push({ name, fn }),
      loadDraft: () => store.getDay(day).draft?.[draftKey] ?? null,
      saveDraft: (value) => {
        const rec = store.getDay(day);
        store.setDay(day, { ...rec, draft: { ...rec.draft, [draftKey]: value } });
      },
    };
  }

  // The credit is saved at once; the "door opened" page waits for "Collect your reward" (rewardPending is kept
  // in storage, so the button is still there if he leaves and comes back).
  function solved() {
    if (!store.getDay(day).solved) timer?.stop();          // first solve: freeze the time before recording it
    const before = store.getDay(day);
    const after = applySolve(before, day, ctx.today(), tierRp, ctx.now());
    if (after !== before) store.setDay(day, after);
    if (store.getDay(day).replay) store.setDay(day, { ...store.getDay(day), replay: undefined });   // replay finished
    refresh();
    if (after !== before && after.counted) {
      store.setDay(day, { ...store.getDay(day), rewardPending: true });
      drawReward();
    } else {
      ctx.refreshHeader();
    }
  }
  function celebrateNow() {
    const rec = store.getDay(day);
    if (!rec.rewardPending) return false;
    store.setDay(day, { ...rec, rewardPending: undefined });
    drawReward();
    ctx.celebrate({
      day, title: plainTitle(puzzle.title ?? `Jour ${day}`),
      note: /^\s*\[.*\]\s*$/.test(puzzle.note ?? '') ? null : puzzle.note,   // never show a [placeholder]
      doneTitle: puzzle.doneTitle ?? CONFIG.doneTitles?.[(day - 1) % (CONFIG.doneTitles?.length || 1)],
      credit: rec.creditEarned, tierRappen: tierRp, hintsPaid: rec.hintsPaid, hintSpend: hintSpend(rec),
      time: rec.stats?.time ?? null,
    });
    return true;
  }
  function drawReward() {
    const rec = store.getDay(day);
    rewardBar.hidden = rewardOwned || !rec.rewardPending;
    const time = rec.stats?.time;
    rewardEyebrow.textContent = time != null ? `Résolue en ${formatDuration(time)}` : 'Résolue';
  }

  // ---- Info strip: difficulty · worth · house rules ----------------------

  function statusContent() {
    const rec = store.getDay(day);
    const today = ctx.today();
    const cost = formatChf(CONFIG.hintCostRappen);
    let worth;
    let rules;
    let notice = null;

    // A door can word its own house rules: puzzle.rules = { today: "… {price} …", solved: "…{hints}…" }.
    const hintWords = rec.hintsPaid ? `, ${rec.hintsPaid === 1 ? 'un indice utilisé' : `${rec.hintsPaid} indices utilisés`}` : '';
    if (rec.solved && rec.counted && rec.creditEarned > 0) {
      worth = { label: 'Gagné', value: formatChf(rec.creditEarned), sub: rec.hintsPaid ? `${formatChf(tierRp)} − ${formatChf(hintSpend(rec))} d’indices` : null };
      rules = puzzle.rules?.solved ? puzzle.rules.solved.replace('{hints}', hintWords) : 'Résolue le jour même. Les parties suivantes sont pour le plaisir.';
    } else if (rec.solved && rec.counted) {
      worth = { label: 'Résultat', value: 'Résolue · pour le plaisir', sub: 'Les indices ont mangé les points du jour' };
      rules = 'Résolue le jour même. Les parties suivantes sont pour le plaisir.';
    } else if (rec.solved) {
      worth = { label: 'Résultat', value: 'Résolue · pour le plaisir' };
      rules = 'Pour le plaisir : pas de points, et les indices sont gratuits.';
    } else if (day === today) {
      const value = potentialCredit(tierRp, rec);
      worth = { label: 'Vaut aujourd’hui', value: formatChf(value), sub: rec.hintsPaid ? `${formatChf(tierRp)} − ${formatChf(hintSpend(rec))} d’indices` : null };
      rules = puzzle.rules?.today ? puzzle.rules.today.replace('{price}', cost) : `Résous-la aujourd’hui pour gagner ces points. Un indice coûte ${cost}. Les parties suivantes sont pour le plaisir.`;
      const left = dayEnd(day) - ctx.now();
      if (!ctx.playground && left <= CONFIG.closingNoticeMinutes * 60_000) {
        notice = `Les points du jour s’envolent à minuit. Encore ${formatDuration(left)}.`;
      }
    } else if (day < today) {
      worth = { label: 'Vaut aujourd’hui', value: 'Pour le plaisir', sub: 'Ce jour est passé' };
      rules = 'Pour le plaisir : pas de points, et les indices sont gratuits.';
    } else {
      worth = { label: 'Ouvre le', value: `${day} décembre`, sub: 'Aperçu seulement : pas de points maintenant' };
      rules = 'La résoudre avant son jour ne rapporte pas de points.';
    }

    const showRecap = rec.solved && day === CONFIG.lastDay;
    return { key: JSON.stringify([worth, rules, notice, showRecap]), worth, rules, notice, showRecap };
  }

  function renderStatus() {
    const s = statusContent();
    if (s.key === statusKey) return;
    statusKey = s.key;
    const dots = TIER_DOTS[tierKey] ?? 1;
    statusEl.replaceChildren(
      el('div', { class: 'info-strip__cell' },
        el('p', { class: 'info-strip__label' }, 'Difficulté'),
        el('p', { class: 'info-strip__value info-strip__value--plain' },
          el('span', { class: 'dots', 'aria-hidden': 'true' },
            Array.from({ length: 5 }, (_, i) => el('span', { class: i < dots ? 'is-on' : '' }))),
          el('span', { class: 'info-strip__tier' }, puzzle.difficultyNote ? `${tierLabel(tierKey)} · ${puzzle.difficultyNote}` : tierLabel(tierKey)))),
      el('div', { class: 'info-strip__cell' },
        el('p', { class: 'info-strip__label' }, s.worth.label),
        el('p', { class: 'info-strip__value' }, s.worth.value),
        s.worth.sub ? el('p', { class: 'info-strip__sub' }, s.worth.sub) : null),
      el('div', { class: 'info-strip__cell info-strip__cell--rules' },
        el('p', { class: 'info-strip__label' }, 'Règles du jeu'),
        el('p', { class: 'info-strip__text' }, s.rules)),
    );
    noticeEl.replaceChildren(...[
      s.notice ? el('p', { class: 'status__notice' }, s.notice) : null,
      s.showRecap ? el('a', { class: 'recap-link', href: '#/recap' }, 'Voir le récapitulatif') : null,
    ].filter(Boolean));
  }

  // ---- Hints: "Need a nudge?" --------------------------------------------

  function renderHints() {
    const hints = puzzle.hints ?? [];
    const rec = store.getDay(day);
    const textLeft = rec.hintsRevealed < hints.length;
    // Repeatable hints come after the written ones, unless they say "anytime" (offered alongside them).
    const extras = extraHints.filter((h) => h.available() && (!textLeft || h.anytime));
    if (!hints.length && !extraHints.length) { hintsEl.replaceChildren(); return; }
    const shown = hints.slice(0, rec.hintsRevealed);
    const next = rec.hintsRevealed + 1;
    const paid = hintIsPaid(day, ctx.today(), rec);
    // One button per choice: the next written hint, or each repeatable hint the puzzle offers.
    const choices = [
      ...(textLeft ? [{ id: 'text', label: hintsCard === true && hintsReveal ? hintsReveal : `Voir l’indice ${next}${hintLabel(hints[rec.hintsRevealed])}` }] : []),
      ...extras.map((h, i) => ({ id: `extra${i}`, label: typeof h.label === 'function' ? h.label() : h.label, hint: h }))];
    const buttons = choices.map((c) => {
      const cost = `−${formatChf(c.hint?.cost ?? CONFIG.hintCostRappen)}`;
      const armed = paid && armedHint === c.id && Date.now() < hintArmedUntil;
      const label = !paid ? `${c.label} · gratuit` : armed ? `Touche encore pour confirmer · ${cost}` : `${c.label} · ${cost}`;
      return el('button', { class: `btn btn--outline${armed ? ' btn--armed' : ''}`, onclick: () => revealHint(paid, c) }, label);
    });
    if (!buttons.length && !shown.length) { hintsEl.replaceChildren(); return; }   // nothing to offer: no empty box
    const revealed = rec.hintsRevealed;                     // written hints shown so far
    const used = revealed + (rec.hintsExtra ?? 0);          // every hint taken, written or repeatable
    if (hintsCard === 'list') {
      // Every hint listed by name; only the next one has a Reveal button (hints go in order).
      const price = formatChf(CONFIG.hintCostRappen);
      const done = !!rec.solved && !rec.replay;
      const short = price.replace(/^CHF\s*/, '');
      const name = (h, i) => (typeof h === 'string' ? `Indice ${i + 1}` : h.label ?? UNLOCK_LABEL[h.unlock] ?? `Indice ${i + 1}`);
      const rows = hints.map((h, i) => {
        const shownRow = i < revealed;
        let btn = null;
        if (i === revealed && !done) {
          const armed = paid && armedHint === 'text' && Date.now() < hintArmedUntil;
          btn = el('button', { type: 'button', class: `cd-reveal cd-reveal--small${armed ? ' is-armed' : ''}`, onclick: () => revealHint(paid, { id: 'text' }) },
            !paid ? 'Voir · gratuit' : armed ? `Confirmer · −${short}` : `Voir · −${short}`);
        }
        return el('li', { class: `cd-hintrow${shownRow ? ' is-revealed' : ''}` },
          el('span', { class: 'cd-hintrow__chip' }, i + 1),
          el('span', { class: 'cd-hintrow__text' }, shownRow ? [el('strong', {}, `${name(h, i)}:`), ' ', hintText(h)] : name(h, i)),
          btn);
      });
      if (!done) {
        extras.forEach((h, i) => {
          const id = `extra${i}`;
          const armed = paid && h.confirm !== false && armedHint === id && Date.now() < hintArmedUntil;
          const cost = formatChf(h.cost ?? CONFIG.hintCostRappen).replace(/^CHF\s*/, '');
          rows.push(el('li', { class: 'cd-hintrow' },
            el('span', { class: 'cd-hintrow__chip' }, '+'),
            el('span', { class: 'cd-hintrow__text' }, typeof h.label === 'function' ? h.label() : h.label),
            el('button', { type: 'button', class: `cd-reveal cd-reveal--small${armed ? ' is-armed' : ''}`, onclick: () => revealHint(paid, { id, label: h.label, hint: h }) },
              !paid ? 'Voir · gratuit' : armed ? `Confirmer · −${cost}` : `Voir · −${cost}`)));
        });
      }
      if (!rows.length) { hintsEl.replaceChildren(); return; }
      hintsEl.replaceChildren(
        el('div', { class: 'cd-panel__head cd-panel__head--stack' },
          el('h3', { class: 'cd-panel__title' }, 'Un coup de pouce ?'),
          el('span', { class: 'cd-panel__meta' }, done ? `${used} indice${used > 1 ? 's' : ''} utilisé${used > 1 ? 's' : ''}` : paid ? `${price} l’un aujourd’hui · gratuits ensuite` : 'Gratuits : ce jour est passé')),
        el('ol', { class: 'cd-hintlist' }, rows));
      return;
    }
    if (hintsCard) {
      const price = formatChf(CONFIG.hintCostRappen);
      const done = !!rec.solved && !rec.replay;
      hintsEl.replaceChildren(
        el('div', { class: 'cd-panel__head' },
          el('h3', { class: 'cd-panel__title' }, 'Un coup de pouce ?'),
          el('span', { class: 'cd-panel__meta' }, hintsMeta ? (hintsMeta.includes('{price}') ? (paid || done ? hintsMeta.replace('{price}', price) : 'Indices gratuits aujourd’hui') : `${hintsMeta} · ${paid || done ? `${price} l’un` : 'gratuit'}`) : done ? `${used} indice${used > 1 ? 's' : ''} utilisé${used > 1 ? 's' : ''}` : paid ? `${price} l’un aujourd’hui · gratuits ensuite` : 'Gratuits : ce jour est passé')),
        ...shown.map((h, i) => el('p', { class: 'cd-hint' }, el('em', { class: 'cd-hint__label' }, `Indice ${i + 1}`), ' ', hintText(h))),
        ...(done ? [] : buttons.map((b) => { b.className = `cd-reveal${b.classList.contains('btn--armed') ? ' is-armed' : ''}`; return b; })));
      return;
    }
    const count = extraHints.length ? `${used} indice${used > 1 ? 's' : ''} utilisé${used > 1 ? 's' : ''}` : `${used} indice${used > 1 ? 's' : ''} sur ${hints.length} utilisé${used > 1 ? 's' : ''}`;

    // A collapsible bar: "Need a nudge? Hints cost CHF 0.20 each" (shorter on a phone). Stays open once opened.
    const price = formatChf(CONFIG.hintCostRappen);
    const details = el('details', { class: 'hints__bar', ...(hintsOpen ? { open: true } : {}) },
      el('summary', { class: 'hints__summary' },
        el('span', { class: 'hints__title' }, 'Un coup de pouce ?'),
        el('span', { class: 'hints__price' },
          paid ? [el('span', { class: 'hints__price--long' }, `Un indice coûte ${price}`), el('span', { class: 'hints__price--short' }, `${price} l’indice`)]
            : 'Indices gratuits'),
        used ? el('span', { class: 'hints__count' }, count) : null,
        el('span', { class: 'hints__chevron', 'aria-hidden': 'true' })),
      el('div', { class: 'hints__body' }, ...[
        shown.length ? el('ol', { class: 'hints__list' }, shown.map((h) => el('li', { class: typeof h === 'string' ? '' : 'hint--unlock' }, hintText(h)))) : null,
        buttons.length ? el('div', { class: 'hints__buttons' }, buttons) : null,
      ].filter(Boolean)));
    details.addEventListener('toggle', () => { hintsOpen = details.open; });
    hintsEl.replaceChildren(details);
  }

  function revealHint(paid, choice) {
    const confirm = choice.hint?.confirm !== false;          // cheap hints can skip the "tap again" step
    if (paid && confirm && (armedHint !== choice.id || Date.now() >= hintArmedUntil)) {
      armedHint = choice.id;
      hintArmedUntil = Date.now() + 4000;
      renderHints();
      setTimeout(() => { if (!destroyed) renderHints(); }, 4100);
      return;
    }
    hintArmedUntil = 0;
    armedHint = null;
    hintsOpen = true;
    const hint = choice.hint ? null : (puzzle.hints ?? [])[store.getDay(day).hintsRevealed];
    store.setDay(day, applyHint(store.getDay(day), day, ctx.today(), choice.hint?.cost ?? CONFIG.hintCostRappen, !choice.hint?.anytime));
    choice.hint?.run();                                   // e.g. reveal a cell
    refresh();
    if (hint?.unlock) unlockListeners.filter((l) => l.name === hint.unlock).forEach((l) => l.fn());
  }

  function refresh() {
    if (!puzzle || destroyed) return;
    statusKey = '';
    renderStatus();
    renderHints();
    drawRestart();
    drawReward();
  }

  return {
    puzzle: () => puzzle,
    tick: () => { if (puzzle && !destroyed) renderStatus(); },
    onDayChange: refresh,
    destroy: () => { destroyed = true; timer?.pause(); },
  };
}
