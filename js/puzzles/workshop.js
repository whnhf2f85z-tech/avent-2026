// Door 25, the finale: "The Chocolatier's Workshop", a three-wall escape room (Door25-ChocolatiersWorkshop-design-spec,
// with the story, puzzles and answers from the Door 25 proposal).
// He turns between three photo walls (Counter · Back wall · Vault), taps objects, picks up items and uses them.
// Four puzzles each give one coloured digit; the vault has four dials of the same colours (left to right: green,
// cream, gold, burgundy). The right code opens the vault: Léa's message, then "Collect your reward".
//   Drawer lock (recipe book clue) → UV torch + brass key
//   Gold:     torch on the chalkboard → a glowing digit
//   Burgundy: brass key on the praline box → a 5 × 7 picture-logic tray; the pralines draw the digit
//   Green:    chessboard → white to mate in one; the rank the mating piece lands on
//   Cream:    cork board → a 3 × 3 sliding photo; its back shows the digit and Léa's line
// payload: {
//   "walls": { "counter": "wall-counter.jpg", "back": "wall-back.jpg", "safe": "wall-safe.jpg", "safeOpen": "wall-safe-open.jpg" },
//   "photo": "photo.jpg", "photoLine": "… (optional)", "message": "…", "messagePhoto": null,
//   "note": "…", "noteClue": "…", "recipe": { "title": "…", "items": [["cocoa nibs", "12 g"], …], "margin": "…" },
//   "chalkboard": "…", "chess": { "fen": "…" }, "tray": { "rows": [[5], …], "cols": [[1, 1], …] },
//   "hints": { "drawer": [..], "chalk": [..], "chess": [..], "photo": [..], "vault": [..] },
//   "objects": { "counter": { "recipe": [x, y, w, h], … } }      // optional: re-measured hit areas (photo units 1200 × 675)
//   "bulbs": { "counter": [[x, y], …] }                           // optional: garland bulbs that flicker
// }
// answers.private.json: { "code": "7583", "drawer": ["vanilla", "anise", "cinnamon"] } → shipped obfuscated.
// Hints: each object has its own (offered only once he has opened that object), CHF 0.20 each, in the object's card
// and in the "Need a nudge?" card. Dev tool: add ?edit to the URL to drag the hit areas and copy their JSON.

import { el, formatDuration } from '../ui.js';
import { deobfuscate, obfuscate } from '../answers.js';
import { Chess, matesInOne } from '../chess-core.js';
import { countSolutions, matchesClues, runs, sameRuns } from '../nonogram-core.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 1200, H = 675;                         // photo units: every position below is in a 1200 × 675 copy
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const phone = () => window.matchMedia?.('(max-width: 640px)').matches;
const noHover = () => window.matchMedia?.('(hover: none)').matches;

export const COLOURS = {
  green: { name: 'Vert', hex: '#3F8A62', face: '#2F7352', ink: '#fff' },
  cream: { name: 'Crème', hex: '#F2EADB', face: '#E4DACA', ink: '#1E2B24' },
  gold: { name: 'Or', hex: '#C9A04E', face: '#B8913F', ink: '#1E2B24' },
  burgundy: { name: 'Bordeaux', hex: '#7A2232', face: '#6E1C2C', ink: '#fff' },
};
const DIALS = ['green', 'cream', 'gold', 'burgundy'];            // the vault's dials, left to right

const WALLS = [
  { id: 'counter', name: 'Comptoir', crop: 85 },
  { id: 'back', name: 'Mur du fond', crop: 70 },
  { id: 'safe', name: 'Coffre', crop: 50 },
];
const OBJECTS = {
  counter: {
    recipe: { name: 'Livre de recettes', rect: [245, 322, 240, 92] },
    drawer: { name: 'Tiroir', rect: [445, 420, 295, 95] },
    pot: { name: 'Casserole en cuivre', rect: [748, 255, 145, 122] },
    chess: { name: 'Échiquier', rect: [975, 345, 225, 110] },
  },
  back: {
    chalk: { name: 'Ardoise', rect: [160, 97, 320, 307] },
    clock: { name: 'Horloge', rect: [635, 100, 162, 192] },
    praline: { name: 'Boîte de pralines', rect: [476, 305, 142, 100] },
    cork: { name: 'Tableau en liège', rect: [895, 122, 270, 220] },
  },
  safe: {
    safe: { name: 'Le coffre de Mélengeon', rect: [455, 210, 295, 370] },
    note: { name: 'Le mot de Mélengeon', rect: [885, 180, 85, 120] },
  },
};
// Things with hints: the name in the hint card, its dot colour, and when it counts as solved.
const HINTED = {
  drawer: { name: 'Serrure du tiroir', dot: '#D6C6A4' },
  chalk: { name: 'Ardoise', dot: COLOURS.gold.hex },
  praline: { name: 'Boîte de pralines', dot: COLOURS.burgundy.hex },
  chess: { name: 'Échiquier', dot: COLOURS.green.hex },
  photo: { name: 'Photo déchirée', dot: '#E4DACA' },
  vault: { name: 'Coffre', dot: '#1F3329' },
};

// Drawer lock symbols (drawn, 48 × 48).
const SYMBOLS = [
  { id: 'cocoa', name: 'Cabosse', svg: '<g transform="rotate(-28 24 24)"><ellipse cx="24" cy="24" rx="10" ry="18"/><path d="M24 7v34M18.5 9c-2.6 9.5-2.6 20.5 0 30M29.5 9c2.6 9.5 2.6 20.5 0 30"/></g>' },
  { id: 'hazelnut', name: 'Noisette', svg: '<path d="M24 17c-8.5 0-13 7-13 13.5C11 37.5 16.5 42 24 42s13-4.5 13-11.5C37 24 32.5 17 24 17z"/><path d="M11.5 21c2.5-6 7-9.5 12.5-9.5S34 15 36.5 21c-3.6 1.8-7.8 2.6-12.5 2.6S15.1 22.8 11.5 21z"/><path d="M24 11.5V6"/>' },
  { id: 'cinnamon', name: 'Bâton de cannelle', svg: '<g transform="rotate(-32 24 24)"><rect x="7" y="15.5" width="34" height="7.5" rx="3.75"/><rect x="7" y="25" width="34" height="7.5" rx="3.75"/><path d="M11.5 16v6.5M11.5 25.5V32"/></g>' },
  { id: 'vanilla', name: 'Fleur de vanille', svg: `${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="24" cy="13.5" rx="5.2" ry="9.5" transform="rotate(${a} 24 24)"/>`).join('')}<circle cx="24" cy="24" r="3.6"/>` },
  { id: 'anise', name: 'Anis étoilé', svg: `${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M24 24c-2.6-4-3.6-9-2.4-14.5 1-1.6 3.8-1.6 4.8 0 1.2 5.5.2 10.5-2.4 14.5z" transform="rotate(${a} 24 24)"/>`).join('')}<circle cx="24" cy="24" r="2.4"/>` },
];
const symbolSvg = (sym, cls = 'ws-sym') => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 48 48'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = sym.svg;
  return s;
};
const icon = (paths, cls = 'ws-ic') => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  for (const d of [paths].flat()) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
};
const ICONS = {
  torch: ['M3 10h9l3-2h3v8h-3l-3-2H3z', 'M18 9.5l3-1.5M18 12h3.5M18 14.5l3 1.5'],
  key: ['M8 15a4 4 0 1 1 0-8 4 4 0 0 1 0 8z', 'M12 11h9M18 11v3M15 11v2'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  chevron: 'M6 9l6 6 6-6',
  handle: ['M12 4v8', 'M5 20a7 7 0 0 1 14 0', 'M12 12l-4 6M12 12l4 6'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3 2'],
};

const DEFAULT_TRAY = { rows: [[5], [1], [1], [4], [1], [1], [5]], cols: [[1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [7]] };

/** The code, the drawer combination: from the shipped (obfuscated) answer. */
function secrets(puzzle) {
  const a = puzzle.answer ?? {};
  const code = a.code ? deobfuscate(a.code, a.salt) : '';
  const drawer = a.drawer ? deobfuscate(a.drawer, a.salt).split(',') : [];
  return { code: /^\d{4}$/.test(code) ? code : '', drawer };
}

let grainUrl = null;
function grain() {
  if (grainUrl) return grainUrl;
  try {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const g = c.getContext('2d'); const img = g.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0);
    grainUrl = c.toDataURL('image/png');
  } catch { grainUrl = ''; }
  return grainUrl;
}

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const { code, drawer: drawerAnswer } = secrets(puzzle);
  const digit = (colour) => code[DIALS.indexOf(colour)] ?? '?';
  const hintsFor = (k) => p.hints?.[k] ?? [];
  const tray = p.tray ?? DEFAULT_TRAY;
  const TR = tray.rows.length, TC = tray.cols.length;
  const editMode = /[?&]edit\b/.test(location.search);
  const objects = Object.fromEntries(Object.entries(OBJECTS).map(([wall, objs]) => [wall, Object.fromEntries(Object.entries(objs)
    .map(([id, o]) => [id, { ...o, rect: p.objects?.[wall]?.[id] ?? o.rect }]))]));

  // ── State (saved as he goes) ──
  const fresh = () => ({
    wall: 'safe', card: null, seen: {}, opened: [], found: {}, items: {}, holding: null, clues: ['note'],
    wheels: [0, 0, 0], drawerOpen: false, boxOpen: false, tray: Array(TR * TC).fill(0), trayMode: 1, trayV: 2,
    chessDone: false, photo: null, photoDone: false, dials: [0, 0, 0, 0], vault: false, hints: {}, spent: 0,
  });
  const saved = api.loadDraft();
  const s = saved && saved.found ? { ...fresh(), ...saved } : fresh();
  if (!saved?.found) { s.seen = {}; }
  // Drafts from before the tray counted pralines (1 used to mean an empty space): start the tray afresh.
  if (s.trayV !== 2) { s.tray = Array(TR * TC).fill(0); s.trayMode = 1; s.trayV = 2; }
  const save = () => api.saveDraft(s);
  if (!saved?.found) save();

  // ── Layout ──
  const timerSlot = el('div', { class: 'cd-task__meta sl-timer' });
  const head = el('div', { class: 'sl-top tx-top ws-top' },
    el('div', {},
      el('span', { class: 'cd-eyebrow' }, 'Un escape game · quatre chiffres, un coffre'),
      el('p', { class: 'tx-question' }, 'Ouvre le ', el('em', {}, 'coffre.'))),
    el('div', { class: 'mm-head__right' }, el('span', { class: 'mm-replay ws-replay', hidden: true }, 'Rejouer · pour le plaisir'), timerSlot));

  const room = el('div', { class: 'ws-room', role: 'region', 'aria-label': 'L’atelier', style: grain() ? `--ws-grain:url(${grain()})` : null });
  const toastEl = el('p', { class: 'ws-toast', role: 'status', hidden: true });
  const tabs = el('div', { class: 'ws-tabs', role: 'tablist', 'aria-label': 'Murs' });
  const messageSlot = el('div', { class: 'ws-messageslot' });
  const notebook = el('section', { class: 'ws-notebook', 'aria-label': 'Carnet' });
  const inventory = el('section', { class: 'ws-inventory', 'aria-label': 'Inventaire' });
  const live = el('p', { class: 'visually-hidden', 'aria-live': 'polite' });
  const banner = el('div', { class: 'cd-win ws-win', role: 'status', hidden: true });
  const card = el('section', { class: 'cd-card tx-card ws-card' }, head,
    el('div', { class: 'ws-body' },
      el('div', { class: 'ws-main' }, el('div', { class: 'ws-roomwrap' }, room, toastEl), tabs, messageSlot),
      el('div', { class: 'ws-aside' }, notebook, inventory)),
    el('div', { class: 'ws-winwrap' }, banner), live);

  const howSteps = [
    ['Passe d’un mur à l’autre avec les flèches (ou en glissant). Touche tout ce qui a l’air intéressant.'],
    ['Chaque énigme donne un chiffre d’une couleur. Ramasse des objets et utilise-les sur d’autres.'],
    ['Règle les quatre molettes du coffre par couleur, puis tourne la poignée. Essais illimités.'],
  ];
  const how = el('section', { class: 'cd-panel tx-how ws-how' },
    el('h3', { class: 'cd-panel__title' }, 'Comment ça marche'),
    el('ol', { class: 'tx-steps' }, ...howSteps.map(([t], k) => el('li', {}, el('span', { class: `tx-step${k === 2 ? ' tx-step--gold' : ''}`, 'aria-hidden': 'true' }, String(k + 1)), el('span', {}, t)))));
  const nudge = el('section', { class: 'cd-panel ws-nudge', 'aria-label': 'Un coup de pouce ?' });
  // "Your host tonight" (Door25-Maitre-Bestie-spec): Maître Bestie and his note open the game, above the room.
  const host = p.host ?? {};
  const signed = el('p', { class: 'ws-host__sign' }, '— M. M.');
  const hostImg = host.image ? el('img', { class: 'ws-host__img', src: host.image.startsWith('img/') ? host.image : api.asset(host.image), alt: host.alt ?? '', loading: 'lazy', decoding: 'async' }) : null;
  const hostCard = el('section', { class: `ws-host${hostImg ? '' : ' is-nophoto'}`, 'aria-label': 'Ton hôte ce soir' },
    hostImg ? el('div', { class: 'ws-host__photo' }, hostImg,
      el('div', { class: 'ws-host__over' }, el('span', { class: 'ws-host__eyebrow' }, 'Ton hôte ce soir'), el('span', { class: 'ws-host__name' }, host.name ?? 'Maître Mélengeon'))) : null,
    el('div', { class: 'ws-host__text' },
      el('span', { class: 'ws-host__eyebrow' }, 'Ton hôte ce soir'),
      el('h3', { class: 'ws-host__name' }, host.name ?? 'Maître Mélengeon'),
      el('p', { class: 'ws-host__line' }, host.line ?? 'Maître chocolatier · Zurich · très bon garçon'),
      el('div', { class: 'ws-host__note' }, el('p', {}, p.note ?? ''), signed)));
  hostImg?.addEventListener('error', () => { hostCard.classList.add('is-nophoto'); hostImg.closest('.ws-host__photo')?.remove(); });
  const root = el('div', { class: 'cd tx ws' }, hostCard, card, el('div', { class: 'cd-side tx-side ws-below' }, how, nudge));
  container.append(root);
  api.placeTimer?.(timerSlot, { solvedLabel: 'Ouvert en' });
  api.ownsReward?.();

  const tick = setInterval(() => {
    if (!root.isConnected) { clearInterval(tick); document.removeEventListener('keydown', onKey); return; }
    if (document.visibilityState !== 'hidden' && !s.vault) { s.spent = (s.spent ?? 0) + 1000; if (s.spent % 10000 === 0) save(); }
  }, 1000);

  // Preload the wall photos.
  const wallSrc = (id) => api.asset(id === 'safe' && s.vault ? (p.walls?.safeOpen ?? 'wall-safe-open.jpg') : (p.walls?.[id] ?? `wall-${id}.jpg`));
  [p.walls?.counter ?? 'wall-counter.jpg', p.walls?.back ?? 'wall-back.jpg', p.walls?.safe ?? 'wall-safe.jpg', p.walls?.safeOpen ?? 'wall-safe-open.jpg']
    .forEach((f) => { const i = new Image(); i.src = api.asset(f); });

  // ── Toast ──
  let toastTimer = null;
  function toast(text, ms = 4200) {
    if (s.card) { live.textContent = text; return; }        // never over an open card: the card says it itself
    toastEl.replaceChildren(el('span', { class: 'ws-toast__dot', 'aria-hidden': 'true' }), el('span', {}, text));
    toastEl.hidden = false;
    toastEl.classList.remove('is-out');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.classList.add('is-out'); toastTimer = setTimeout(() => { toastEl.hidden = true; }, 300); }, ms);
  }

  // ── Hints ──
  const opened = (k) => s.opened.includes(k);
  function markOpened(k) { if (HINTED[k] && !opened(k)) { s.opened.push(k); save(); drawNudge(); } }
  const solvedHint = (k) => ({ drawer: s.drawerOpen, chalk: !!s.found.gold, praline: !!s.found.burgundy, chess: !!s.found.green, photo: !!s.found.cream, vault: s.vault }[k]);
  const used = (k) => s.hints[k] ?? 0;
  const totalHints = () => Object.values(s.hints).reduce((a, b) => a + b, 0);
  let armed = null, armedUntil = 0;
  function hintButtonLabel(k, short = false) {
    const n = used(k) + 1, N = hintsFor(k).length;
    const paid = api.hintIsPaid?.() !== false;
    const price = `−${api.hintCost ?? '20 pts'}`;
    if (paid && armed === k && Date.now() < armedUntil) return `Touche encore · ${price}`;
    if (short) return paid ? `Voir · ${price}` : 'Voir · gratuit';
    return `Indice ${n} sur ${N} · ${paid ? price : 'gratuit'}`;
  }
  function takeHint(k, redraw) {
    if (used(k) >= hintsFor(k).length || solvedHint(k)) return;
    const paid = api.hintIsPaid?.() !== false;
    if (paid && (armed !== k || Date.now() >= armedUntil)) {
      armed = k; armedUntil = Date.now() + 4000;
      redraw();
      setTimeout(() => { if (armed === k && Date.now() >= armedUntil) { armed = null; redraw(); } }, 4100);
      return;
    }
    armed = null;
    api.useHint?.();
    s.hints[k] = used(k) + 1;
    save();
    redraw();
    drawNudge();
    live.textContent = `Indice : ${hintsFor(k)[used(k) - 1]}`;
  }

  function drawNudge() {
    const paid = api.hintIsPaid?.() !== false;
    const headMeta = paid || s.vault ? `${api.hintCost ?? '20 pts'} l’un · seulement pour ce que tu as ouvert` : 'Gratuits · seulement pour ce que tu as ouvert';
    const rows = [];
    if (s.vault) {
      const n = totalHints();
      rows.push(el('li', { class: 'ws-nrow' }, el('span', { class: 'ws-nrow__dot', style: `background:${HINTED.vault.dot}` }),
        el('span', { class: 'ws-nrow__name' }, 'Les quatre énigmes et le coffre'),
        el('span', { class: 'ws-nrow__state' }, n ? `${n} indice${n > 1 ? 's' : ''} utilisé${n > 1 ? 's' : ''}` : 'Aucun indice utilisé')));
    } else {
      for (const k of s.opened) {
        const N = hintsFor(k).length, u = used(k), done = solvedHint(k);
        if (!N) continue;
        let state;
        if (done) state = el('span', { class: 'ws-nrow__state' }, u ? `Résolu · ${u} indice${u > 1 ? 's' : ''}` : 'Résolu');
        else if (u >= N) state = el('span', { class: 'ws-nrow__state' }, 'Tous les indices utilisés');
        else {
          const isArmed = paid && armed === k && Date.now() < armedUntil;
          state = el('button', { type: 'button', class: `ws-nrow__btn${isArmed ? ' is-armed' : ''}`, onclick: () => takeHint(k, () => { drawNudge(); drawCard(); }) },
            isArmed ? hintButtonLabel(k) : `${N - u} indice${N - u > 1 ? 's' : ''} disponible${N - u > 1 ? 's' : ''}`);
        }
        rows.push(el('li', { class: 'ws-nrow' },
          el('span', { class: 'ws-nrow__dot', style: `background:${HINTED[k].dot}` }),
          el('span', { class: 'ws-nrow__name' }, HINTED[k].name), state,
          u ? el('ol', { class: 'ws-nrow__hints' }, ...hintsFor(k).slice(0, u).map((h) => el('li', {}, h))) : null));
      }
    }
    nudge.replaceChildren(
      el('h3', { class: 'cd-panel__title' }, 'Un coup de pouce ?'),
      el('p', { class: 'ws-nudge__meta' }, headMeta),
      rows.length ? el('ul', { class: 'ws-nrows' }, ...rows) : el('p', { class: 'ws-nudge__empty' }, 'Les indices apparaissent ici pour chaque chose que tu ouvres.'));
  }

  // ── Notebook and inventory ──
  let freshDigit = null, freshUntil = 0, cluesOpen = false;
  function drawNotebook() {
    const n = DIALS.filter((c) => s.found[c]).length;
    const clues = [];
    if (s.clues.includes('note')) clues.push(['Le mot de Mélengeon', p.noteClue ?? 'Un chiffre de chaque couleur, dans l’atelier.']);
    if (s.clues.includes('recipe')) clues.push(['Livre de recettes, dans la marge', p.recipe?.margin ?? 'Tiroir : les trois épices, de la plus légère à la plus lourde.']);
    notebook.replaceChildren(
      el('div', { class: 'ws-panelhead' }, el('span', { class: 'ws-label' }, 'Carnet'), el('span', { class: 'ws-count' }, `${n} chiffre${n > 1 ? 's' : ''} sur 4`)),
      el('div', { class: 'ws-slots' }, ...DIALS.map((c) => el('div', {
        class: `ws-slot${s.found[c] ? ' is-found' : ''}${freshDigit === c && Date.now() < freshUntil ? ' is-new' : ''}`, style: `--c:${COLOURS[c].hex}`,
        'aria-label': `${COLOURS[c].name} : ${s.found[c] ? digit(c) : 'pas encore trouvé'}`,
      }, el('span', { class: 'ws-slot__digit' }, s.found[c] ? digit(c) : '·'), el('span', { class: 'ws-slot__name' }, COLOURS[c].name)))),
      el('p', { class: 'ws-caption' }, 'Dans l’ordre des molettes du coffre, de gauche à droite.'),
      el('div', { class: `ws-clues${cluesOpen ? ' is-open' : ''}` },
        el('button', { type: 'button', class: 'ws-clues__toggle', 'aria-expanded': String(cluesOpen), onclick: () => { cluesOpen = !cluesOpen; drawNotebook(); } },
          el('span', {}, `Indices lus · ${clues.length}`), icon(ICONS.chevron, 'ws-ic ws-clues__chev')),
        el('span', { class: 'ws-label ws-clues__label' }, 'Indices lus'),
        el('div', { class: 'ws-clues__list' }, ...clues.map(([label, text]) => el('div', { class: 'ws-clue' },
          el('span', { class: 'ws-clue__label' }, label), el('span', { class: 'ws-clue__text' }, text))))));
  }

  const ITEMS = [{ id: 'torch', name: 'Lampe UV', icon: ICONS.torch }, { id: 'key', name: 'Clé en laiton', icon: ICONS.key }];
  function drawInventory() {
    const have = ITEMS.filter((it) => s.items[it.id]);
    inventory.replaceChildren(
      el('div', { class: 'ws-panelhead' }, el('span', { class: 'ws-label' }, 'Inventaire'),
        el('span', { class: 'ws-invhelp' }, el('span', { class: 'ws-long' }, 'Touche pour prendre, puis utilise'), el('span', { class: 'ws-short' }, 'Touche pour prendre, puis touche un objet'))),
      have.length ? el('div', { class: 'ws-items' }, ...have.map((it) => {
        const usedUp = s.items[it.id] === 'used';
        const inHand = s.holding === it.id;
        return el('button', {
          type: 'button', class: `ws-item${inHand ? ' is-held' : ''}${usedUp ? ' is-used' : ''}`, 'aria-pressed': String(inHand), disabled: usedUp,
          onclick: () => { s.holding = inHand ? null : it.id; save(); drawInventory(); drawRoom(); live.textContent = inHand ? `${it.name} posée.` : `${it.name} en main. Touche un objet pour l’utiliser.`; },
        }, el('span', { class: 'ws-item__ic' }, icon(it.icon)),
        el('span', { class: 'ws-item__text' }, el('span', { class: 'ws-item__name' }, it.name),
          el('span', { class: 'ws-item__state' }, usedUp ? 'Utilisé' : inHand ? 'En main' : 'Touche pour prendre')));
      })) : el('p', { class: 'ws-empty' }, 'Rien pour l’instant. Les objets trouvés arrivent ici.'));
  }

  // ── The room ──
  let sceneEl = null, turnDir = 0, swiped = 0;
  const wallIndex = () => WALLS.findIndex((w) => w.id === s.wall);
  function turn(d) {
    if (s.card) return;
    const i = (wallIndex() + d + WALLS.length) % WALLS.length;
    go(WALLS[i].id, d);
  }
  function go(id, d = 0) {
    if (id === s.wall) return;
    turnDir = d || (WALLS.findIndex((w) => w.id === id) > wallIndex() ? 1 : -1);
    s.wall = id;
    save();
    drawRoom();
    drawTabs();
    live.textContent = `${WALLS[wallIndex()].name}.`;
  }

  const pct = (v, of) => `${(v / of) * 100}%`;
  function objectLabel(wall, id, o) {
    if (id === 'drawer') return s.drawerOpen ? 'Tiroir, ouvert' : 'Tiroir, verrouillé';
    if (id === 'praline') return s.boxOpen ? 'Boîte de pralines, ouverte' : 'Boîte de pralines, verrouillée';
    if (id === 'safe') return s.vault ? 'Le coffre de Mélengeon, ouvert' : 'Le coffre de Mélengeon, verrouillé';
    return o.name;
  }

  function drawRoom() {
    const wall = WALLS[wallIndex()];
    room.style.setProperty('--p', `${phone() ? wall.crop : 50}%`);
    room.classList.toggle('has-card', !!s.card);
    room.classList.toggle('is-holding', !!s.holding);
    const scene = el('div', { class: 'ws-stage' });
    const inner = el('div', { class: 'ws-scene' });
    const img = el('img', { class: 'ws-photo', src: wallSrc(wall.id), alt: '', draggable: 'false' });
    img.addEventListener('error', () => room.classList.add('is-nophoto'));
    img.addEventListener('load', () => room.classList.remove('is-nophoto'));
    inner.append(img);

    // Overlays drawn on the photo.
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'ws-overlay'); svg.setAttribute('aria-hidden', 'true');
    let defs = '';
    let body = '';
    if (wall.id === 'safe' && !s.vault) {
      defs += '<radialGradient id="wsFace" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>'
        + '<linearGradient id="wsRim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E9C987"/><stop offset="1" stop-color="#4E3A18"/></linearGradient>'
        + '<filter id="wsShadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-opacity=".5"/></filter>';
      DIALS.forEach((c, i) => {
        const x = 536 + i * 44, y = 320;
        const ticks = Array.from({ length: 18 }, (_, k) => { const a = (k / 18) * Math.PI * 2; return `<line x1="${x + Math.cos(a) * 14.2}" y1="${y + Math.sin(a) * 14.2}" x2="${x + Math.cos(a) * 16.2}" y2="${y + Math.sin(a) * 16.2}" stroke="#3A2A10" stroke-width=".8"/>`; }).join('');
        body += `<g filter="url(#wsShadow)"><circle cx="${x}" cy="${y}" r="16.5" fill="url(#wsRim)"/>${ticks}<circle cx="${x}" cy="${y}" r="12.5" fill="${COLOURS[c].face}"/><circle cx="${x}" cy="${y}" r="12.5" fill="url(#wsFace)"/><rect x="${x - 1}" y="${y - 12}" width="2" height="5" rx="1" fill="${c === 'cream' || c === 'gold' ? '#3A2A10' : '#F3DFAE'}"/></g>`;
      });
    }
    if (wall.id === 'back' && s.found.gold && s.holding === 'torch') {
      const [x, y, w, h] = objects.back.chalk.rect;
      defs += '<filter id="wsBlur"><feGaussianBlur stdDeviation="14"/></filter><filter id="wsBlur2"><feGaussianBlur stdDeviation="5"/></filter>';
      body += `<rect x="${x + 10}" y="${y + 10}" width="${w - 20}" height="${h - 20}" rx="10" fill="#B9A3E8" opacity=".3" filter="url(#wsBlur)"/>`
        + `<text x="425" y="394" text-anchor="middle" font-family="Cormorant Garamond, Georgia, serif" font-weight="600" font-size="128" fill="#F3DFAE" filter="url(#wsBlur2)">${digit('gold')}</text>`
        + `<text x="425" y="394" text-anchor="middle" font-family="Cormorant Garamond, Georgia, serif" font-weight="600" font-size="128" fill="#E2C070">${digit('gold')}</text>`;
    }
    for (const [x, y] of p.bulbs?.[wall.id] ?? []) body += `<circle class="ws-bulb" cx="${x}" cy="${y}" r="9" fill="url(#wsBulb)"/>`;
    if (p.bulbs?.[wall.id]?.length) defs += '<radialGradient id="wsBulb"><stop offset="0" stop-color="#FFE7A8" stop-opacity=".9"/><stop offset="1" stop-color="#FFE7A8" stop-opacity="0"/></radialGradient>';
    svg.innerHTML = `<defs>${defs}</defs>${body}`;
    inner.append(svg);

    // Hit areas.
    const firstLook = !s.seen[wall.id];
    for (const [id, o] of Object.entries(objects[wall.id])) {
      const [x, y, w, h] = o.rect;
      const tagText = s.holding ? `${o.name} · utiliser ${s.holding === 'torch' ? 'la lampe' : 'la clé'}` : o.name;
      const btn = el('button', {
        type: 'button', class: `ws-obj${editMode ? ' is-edit' : ''}`, 'data-id': id, 'aria-label': objectLabel(wall.id, id, o),
        style: `left:${pct(x, W)};top:${pct(y, H)};width:${pct(w, W)};height:${pct(h, H)}`,
        onclick: () => { if (Date.now() - swiped < 400 || editMode) return; tapObject(wall.id, id); },
      }, el('span', { class: `ws-tag${y < 70 ? ' is-below' : ''}`, 'aria-hidden': 'true' }, tagText),
      firstLook && noHover() && !reduced() ? el('span', { class: 'ws-sparkle', 'aria-hidden': 'true' }) : null,
      el('span', { class: 'ws-obj__name', 'aria-hidden': 'true' }, o.name));
      if (editMode) editable(btn, wall.id, id);
      inner.append(btn);
    }
    if (firstLook) { s.seen[wall.id] = true; save(); }
    scene.append(inner);

    // Arrows.
    const arrows = s.vault ? [] : [
      el('button', { type: 'button', class: 'ws-arrow ws-arrow--left', 'aria-label': `Aller vers : ${WALLS[(wallIndex() + 2) % 3].name}`, onclick: () => turn(-1) }, icon(ICONS.left)),
      el('button', { type: 'button', class: 'ws-arrow ws-arrow--right', 'aria-label': `Aller vers : ${WALLS[(wallIndex() + 1) % 3].name}`, onclick: () => turn(1) }, icon(ICONS.right)),
    ];

    const old = sceneEl;
    sceneEl = scene;
    if (old && turnDir && !reduced()) {
      scene.classList.add(turnDir > 0 ? 'is-in-right' : 'is-in-left');
      old.classList.add('is-leaving');
      setTimeout(() => old.remove(), 420);
      room.querySelectorAll('.ws-arrow, .ws-scrim, .ws-cardhost, .ws-editbar').forEach((n) => n.remove());
      room.append(scene, ...arrows);
    } else {
      room.replaceChildren(scene, ...arrows);
    }
    turnDir = 0;
    if (editMode) room.append(editBar());
    drawCard();
  }

  // Swipe (phone) and arrow keys (laptop).
  let touch = null;
  room.addEventListener('touchstart', (e) => { if (!s.card && e.touches.length === 1) touch = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
  room.addEventListener('touchend', (e) => {
    if (!touch) return;
    const t = e.changedTouches[0], dx = t.clientX - touch.x, dy = t.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { swiped = Date.now(); turn(dx < 0 ? 1 : -1); }
  });
  function onKey(e) {
    if (!root.isConnected) return;
    if (s.card) {
      if (e.key === 'Escape') { e.preventDefault(); closeCard(); }
      else if (e.key === 'Tab') trapFocus(e);
      return;
    }
    if (e.target.closest?.('input, textarea, select, [role="spinbutton"]') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!root.contains(document.activeElement) && document.activeElement !== document.body) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); turn(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); turn(1); }
  }
  document.addEventListener('keydown', onKey);

  function drawTabs() {
    tabs.hidden = s.vault;
    tabs.replaceChildren(...WALLS.map((w) => el('button', {
      type: 'button', role: 'tab', class: `ws-tab${w.id === s.wall ? ' is-current' : ''}`, 'aria-selected': String(w.id === s.wall),
      onclick: () => { if (!s.card) go(w.id); },
    }, w.id === s.wall ? el('span', { class: 'ws-tab__dot', 'aria-hidden': 'true' }) : null, w.name)));
  }

  // ── Tapping objects ──
  function tapObject(wall, id) {
    if (s.card) return;
    const o = objects[wall][id];
    if (s.holding) return useItem(s.holding, id, o);
    switch (id) {
      case 'recipe': return openCard('recipe');
      case 'drawer': return s.drawerOpen ? toast('Le tiroir est vide maintenant.') : openCard('drawer');
      case 'pot': return toast('Encore tiède.');
      case 'chess': return openCard('chess');
      case 'chalk':
        markOpened('chalk');
        return toast(p.chalkboard ?? 'Spécialités du jour : chocolat chaud, pain d’épices, étoiles à la cannelle.');
      case 'clock': return toast('Bientôt minuit.');
      case 'praline':
        if (s.boxOpen) return openCard('praline');
        return toast('Verrouillée. Il faut une petite clé en laiton.');
      case 'cork': return openCard('photo');
      case 'safe': return s.vault ? toast('La commande de Noël, et une carte pour toi.') : openCard('vault');
      case 'note': return openCard('note');
      default: return null;
    }
  }
  function useItem(item, id) {
    if (item === 'torch' && id === 'chalk') {
      markOpened('chalk');
      if (!s.found.gold) { found('gold'); toast(`Sous la lampe, un ${digit('gold')} doré brille sur l’ardoise. Ajouté à ton carnet.`); }
      else toast(`Le ${digit('gold')} doré brille toujours sous la lampe.`);
      drawRoom();
      return;
    }
    if (item === 'key' && id === 'praline') {
      s.boxOpen = true; s.items.key = 'used'; s.holding = null; save();
      drawInventory(); drawRoom();
      toast('La clé en laiton tourne. La boîte s’ouvre.');
      openCard('praline');
      return;
    }
    toast(item === 'key' ? 'La clé ne va dans rien ici.' : 'Rien de caché ici.');
  }

  function found(colour) {
    if (s.found[colour]) return;
    s.found[colour] = true;
    freshDigit = colour; freshUntil = Date.now() + 3500;
    save();
    drawNotebook(); drawNudge();
    setTimeout(() => { if (root.isConnected) drawNotebook(); }, 3600);
    live.textContent = `Chiffre ${COLOURS[colour].name.toLowerCase()} trouvé : ${digit(colour)}.`;
  }

  // ── Cards over the room ──
  let lastFocus = null, entering = false;
  function openCard(id) {
    lastFocus = document.activeElement;
    s.card = id;
    entering = true;
    if (id === 'recipe' && !s.clues.includes('recipe')) s.clues.push('recipe');
    const hk = { drawer: 'drawer', praline: 'praline', chess: 'chess', photo: 'photo', vault: 'vault' }[id];
    if (hk) markOpened(hk);
    save();
    drawNotebook();
    drawRoom();
    setTimeout(() => room.querySelector('.ws-x')?.focus(), 30);
  }
  function closeCard() {
    if (!s.card) return;
    s.card = null; armed = null;
    save();
    drawRoom();
    const back = lastFocus && lastFocus.isConnected ? lastFocus : room.querySelector('.ws-obj');
    back?.focus?.();
  }
  function trapFocus(e) {
    const host = room.querySelector('.ws-cardhost');
    if (!host) return;
    const f = [...host.querySelectorAll('button:not([disabled]), [tabindex="0"], input')].filter((n) => n.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (!host.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function shell({ colour, eyebrow, title, body, controls = null, hintKey = null, dark = false, small = false }) {
    const titleId = `ws-title-${s.card}`;
    const u = hintKey ? used(hintKey) : 0;
    const N = hintKey ? hintsFor(hintKey).length : 0;
    const showHintBtn = hintKey && N && u < N && !solvedHint(hintKey);
    const paid = api.hintIsPaid?.() !== false;
    return el('div', { class: `ws-cardx${dark ? ' ws-cardx--dark' : ''}${small ? ' ws-cardx--small' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
      el('div', { class: 'ws-cardx__head' },
        el('div', {},
          el('span', { class: 'ws-cardx__eyebrow' }, colour ? el('span', { class: 'ws-cardx__dot', style: `background:${COLOURS[colour]?.hex ?? colour}` }) : null, eyebrow),
          el('h3', { class: 'ws-cardx__title', id: titleId }, ...title)),
        el('button', { type: 'button', class: 'ws-x', 'aria-label': 'Fermer', onclick: () => closeCard() }, icon(ICONS.close))),
      body,
      u ? el('div', { class: 'ws-cardx__hints' }, ...hintsFor(hintKey).slice(0, u).map((h, i) => el('p', { class: 'cd-hint' }, el('em', { class: 'cd-hint__label' }, `Indice ${i + 1}`), ' ', h))) : null,
      controls || showHintBtn ? el('div', { class: 'ws-cardx__foot' }, controls ?? el('span', {}),
        showHintBtn ? el('button', { type: 'button', class: `ws-hintbtn${paid && armed === hintKey && Date.now() < armedUntil ? ' is-armed' : ''}`, onclick: () => takeHint(hintKey, drawCard) }, hintButtonLabel(hintKey)) : null) : null);
  }

  function splash(colour, then) {
    const host = room.querySelector('.ws-cardx');
    if (!host) { then?.(); return; }
    host.append(el('div', { class: 'ws-splash', style: `--c:${COLOURS[colour].hex}` },
      el('span', { class: 'ws-splash__digit' }, digit(colour)),
      el('span', { class: 'ws-splash__text' }, `Chiffre ${COLOURS[colour].name.toLowerCase()}`)));
    setTimeout(() => { then?.(); }, 1500);
  }

  function drawCard() {
    room.querySelectorAll('.ws-scrim, .ws-cardhost').forEach((n) => n.remove());
    room.classList.toggle('has-card', !!s.card);
    if (!s.card) return;
    const builder = { note: noteCard, recipe: recipeCard, drawer: drawerCard, chess: chessCard, praline: pralineCard, photo: photoCard, vault: vaultCard }[s.card];
    if (!builder) { s.card = null; return; }
    const node = builder();
    if (entering && !reduced()) node.classList.add('is-entering');
    entering = false;
    room.append(el('div', { class: 'ws-scrim', onclick: () => closeCard() }), el('div', { class: 'ws-cardhost' }, node));
  }

  function noteCard() {
    return shell({
      eyebrow: 'Épinglé sur le coffre', title: ['Un mot de ', el('em', {}, 'Maître Mélengeon.')], small: true,
      body: el('div', { class: 'ws-paper' }, el('p', { class: 'ws-paper__text' }, p.note ?? ''), el('p', { class: 'ws-paper__sign' }, '— M. M.')),
      controls: el('button', { type: 'button', class: 'ws-btn ws-btn--primary', onclick: () => closeCard() }, 'Commencer à chercher'),
    });
  }

  function recipeCard() {
    const r = p.recipe ?? {};
    return shell({
      eyebrow: 'Livre de recettes', title: [el('em', {}, r.title ?? 'Truffes de Noël épicées')], small: true,
      body: el('div', { class: 'ws-recipe' },
        el('ul', { class: 'ws-recipe__list' }, ...(r.items ?? [['cocoa nibs', '12 g'], ['hazelnuts', '40 g'], ['cinnamon', '3 g'], ['vanilla', '1 g'], ['star anise', '2 g']])
          .map(([what, qty]) => el('li', {}, el('span', {}, what), el('span', { class: 'ws-recipe__dots', 'aria-hidden': 'true' }), el('span', {}, qty)))),
        el('p', { class: 'ws-recipe__margin' }, r.margin ?? 'Tiroir : les trois épices, de la plus légère à la plus lourde.')),
    });
  }

  let drawerMsg = '';
  function drawerCard() {
    const wheels = s.wheels.map((v, i) => {
      const sym = SYMBOLS[v];
      const spin = (d) => { s.wheels[i] = (s.wheels[i] + d + SYMBOLS.length) % SYMBOLS.length; drawerMsg = ''; save(); drawCard(); };
      return el('div', { class: 'ws-wheel' },
        el('button', { type: 'button', class: 'ws-wheel__btn', 'aria-label': `Roue ${i + 1} : symbole précédent`, onclick: () => spin(-1) }, icon(ICONS.up)),
        el('div', { class: 'ws-wheel__win', role: 'img', 'aria-label': `Roue ${i + 1} : ${sym.name}` }, symbolSvg(sym), el('span', { class: 'ws-wheel__name' }, sym.name)),
        el('button', { type: 'button', class: 'ws-wheel__btn', 'aria-label': `Roue ${i + 1} : symbole suivant`, onclick: () => spin(1) }, icon(ICONS.down)));
    });
    const lock = el('div', { class: 'ws-lock' }, ...wheels);
    const tryIt = () => {
      const now = s.wheels.map((v) => SYMBOLS[v].id);
      if (drawerAnswer.length === 3 && now.every((x, i) => x === drawerAnswer[i])) {
        s.drawerOpen = true; s.items.torch = 'have'; s.items.key = s.items.key ?? 'have'; s.card = null; save();
        drawInventory(); drawNudge(); drawRoom();
        toast('Le tiroir s’ouvre : une lampe UV et une clé en laiton. Ajoutées à ton inventaire.');
        live.textContent = 'Le tiroir est ouvert. Lampe UV et clé en laiton ajoutées à ton inventaire.';
        return;
      }
      drawerMsg = 'Il ne bouge pas.';
      drawCard();
      const l = room.querySelector('.ws-lock');
      if (l && !reduced()) { l.classList.remove('is-shake'); void l.offsetWidth; l.classList.add('is-shake'); }
    };
    return shell({
      colour: '#B8924A', eyebrow: 'Tiroir · une serrure à trois symboles', title: ['Règle la ', el('em', {}, 'serrure.')], hintKey: 'drawer',
      body: el('div', {}, el('p', { class: 'ws-cardx__text' }, 'Trois roues, cinq symboles chacune. Tourne-les, puis essaie le tiroir.'), lock,
        el('p', { class: 'ws-msg', role: 'status' }, drawerMsg)),
      controls: el('button', { type: 'button', class: 'ws-btn ws-btn--primary', onclick: tryIt }, 'Essayer le tiroir'),
    });
  }

  // Chess: tap a white piece, then its square. Only a mate counts.
  let chessSel = null, chessMsg = '', chessBusy = false, chessFen = null;
  const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  const PNAME = { k: 'roi', q: 'dame', r: 'tour', b: 'fou', n: 'cavalier', p: 'pion' };
  const FILES = 'abcdefgh';
  function chessCard() {
    const fen = p.chess?.fen ?? 'r1b3k1/1p3p1p/p1n5/8/6Q1/8/PB3PPP/5RK1 w - - 0 1';
    let game;
    try { game = new Chess(s.chessDone ? (s.chessFinal ?? fen) : (chessFen ?? fen)); } catch { game = new Chess(fen); }
    const targets = chessSel ? game.moves({ square: chessSel, verbose: true }).map((m) => m.to) : [];
    const board = el('div', { class: 'ch-board ws-chess', role: 'grid', 'aria-label': 'Échiquier, les blancs font mat en un coup' });
    const b = game.board();
    for (let r = 7; r >= 0; r--) for (let f = 0; f < 8; f++) {
      const sq = `${FILES[f]}${r + 1}`, pc = b[7 - r][f];
      const btn = el('button', {
        type: 'button', class: `ch-sq ${(f + r) % 2 ? 'is-light' : 'is-dark'}${sq === chessSel ? ' is-selected' : ''}${s.chessDone && sq === s.chessTo ? ' is-last' : ''}`,
        role: 'gridcell', 'aria-label': `${sq}${pc ? `, ${PNAME[pc.type]} ${pc.color === 'w' ? 'blanc' : 'noir'}` : ''}${targets.includes(sq) ? ', coup possible ici' : ''}`,
        onclick: () => chessTap(game, sq),
      }, pc ? el('span', { class: `ch-piece ch-piece--${pc.color}`, 'aria-hidden': 'true' }, `${GLYPH[pc.type]}︎`) : null,
      targets.includes(sq) ? el('span', { class: `ch-dot${pc ? ' ch-dot--take' : ''}`, 'aria-hidden': 'true' }) : null);
      board.append(btn);
    }
    const wrap = el('div', { class: 'ch ws-chesswrap' },
      el('div', { class: 'ch-boardwrap' },
        el('div', { class: 'ch-ranks', 'aria-hidden': 'true' }, ...Array.from({ length: 8 }, (_, k) => el('span', {}, 8 - k))),
        board, el('span', {}),
        el('div', { class: 'ch-files', 'aria-hidden': 'true' }, ...[...FILES].map((f) => el('span', {}, f)))));
    return shell({
      colour: 'green', eyebrow: 'Échiquier · chiffre vert', title: ['Mat en ', el('em', {}, 'un coup.')], hintKey: 'chess',
      body: el('div', {}, el('p', { class: 'ws-cardx__text' }, p.chess?.text ?? 'La rangée de la case où la pièce fait mat donne le chiffre vert.'), wrap,
        el('p', { class: 'ws-msg', role: 'status' }, s.chessDone ? `Échec et mat. Case ${s.chessTo ?? ''} : le chiffre vert est ${digit('green')}.` : chessMsg)),
      controls: el('span', { class: 'ws-foothelp' }, 'Touche une pièce, puis la case où elle va.'),
    });
  }
  function chessTap(game, sq) {
    if (s.chessDone || chessBusy) return;
    const pc = game.get(sq);
    if (chessSel) {
      const mv = game.moves({ square: chessSel, verbose: true }).find((m) => m.to === sq);
      if (mv) {
        const before = game.fen();
        game.move(mv);
        chessSel = null;
        if (game.isCheckmate()) {
          s.chessDone = true; s.chessFinal = game.fen(); s.chessTo = mv.to; save();
          drawCard();
          splash('green', () => { found('green'); closeCard(); toast(`Échec et mat. Le chiffre vert est ${digit('green')}. Ajouté à ton carnet.`); });
          return;
        }
        chessFen = game.fen(); chessMsg = 'Pas mat : les noirs ont une échappatoire. Les pièces reviennent.'; chessBusy = true;
        drawCard();
        setTimeout(() => { chessFen = before; chessBusy = false; drawCard(); }, 1100);
        return;
      }
    }
    chessSel = pc && pc.color === 'w' && sq !== chessSel ? sq : null;
    chessMsg = '';
    drawCard();
  }

  function pralineCard() {
    const isDone = !!s.found.burgundy;
    const cell = (r, c) => s.tray[r * TC + c];
    const grid = Array.from({ length: TR }, (_, r) => Array.from({ length: TC }, (_, c) => cell(r, c)));
    const rowOk = (r) => sameRuns(runs(grid[r].map((v) => (v === 1 ? 1 : 0))), tray.rows[r]);
    const colOk = (c) => sameRuns(runs(grid.map((row) => (row[c] === 1 ? 1 : 0))), tray.cols[c]);
    const maxCol = Math.max(...tray.cols.map((x) => x.length));
    const tbl = el('div', { class: 'ws-tray', style: `--tc:${TC};--tr:${TR};--cl:${maxCol}`, role: 'grid', 'aria-label': 'Plateau de pralines' });
    tbl.append(el('span', { class: 'ws-tray__corner' }));
    tray.cols.forEach((cl, c) => tbl.append(el('span', { class: `ws-tray__colclue${colOk(c) ? ' is-ok' : ''}`, 'aria-hidden': 'true' },
      ...Array(maxCol - cl.length).fill(0).map(() => el('i', {}, ' ')), ...cl.map((n) => el('i', {}, n)))));
    for (let r = 0; r < TR; r++) {
      tbl.append(el('span', { class: `ws-tray__rowclue${rowOk(r) ? ' is-ok' : ''}`, 'aria-hidden': 'true' }, tray.rows[r].join(' ')));
      for (let c = 0; c < TC; c++) {
        const v = cell(r, c);
        tbl.append(el('button', {
          type: 'button', class: `ws-cup${v === 1 ? ' is-praline' : v === 2 ? ' is-crossed' : ''}`, role: 'gridcell',
          'aria-label': `Ligne ${r + 1}, colonne ${c + 1} : ${v === 1 ? 'praline' : v === 2 ? 'exclue' : 'vide'}. Indices : ligne ${tray.rows[r].join(' ')}, colonne ${tray.cols[c].join(' ')}`,
          onclick: () => {
            if (isDone) return;
            const i = r * TC + c;
            s.tray[i] = s.tray[i] === s.trayMode ? 0 : s.trayMode;
            save();
            const g = Array.from({ length: TR }, (_, rr) => Array.from({ length: TC }, (_, cc) => s.tray[rr * TC + cc]));
            if (matchesClues(tray.rows, tray.cols, g)) { drawCard(); splash('burgundy', () => { found('burgundy'); closeCard(); toast(`Les pralines dessinent un ${digit('burgundy')}. Ajouté à ton carnet.`); }); return; }
            drawCard();
            room.querySelectorAll('.ws-cup')[i]?.focus();
          },
        }));
      }
    }
    const seg = el('div', { class: 'ws-seg', role: 'radiogroup', 'aria-label': 'Toucher marque' },
      ...[[1, 'Praline'], [2, 'Exclure']].map(([v, label]) => el('button', {
        type: 'button', role: 'radio', 'aria-checked': String(s.trayMode === v), class: `ws-seg__btn${s.trayMode === v ? ' is-on' : ''}`,
        onclick: () => { s.trayMode = v; save(); drawCard(); },
      }, el('span', { class: `ws-seg__dot ws-seg__dot--${v === 1 ? 'praline' : 'cross'}`, 'aria-hidden': 'true' }), label)));
    return shell({
      colour: 'burgundy', eyebrow: 'Boîte de pralines · chiffre bordeaux', title: ['Remplis le ', el('em', {}, 'plateau.')],
      body: el('div', {}, el('p', { class: 'ws-cardx__text' }, 'Chaque chiffre est une suite de pralines dans cette ligne ou colonne, dans l’ordre. Ensemble, elles dessinent le chiffre.'), tbl),
      controls: isDone ? el('span', { class: 'ws-foothelp' }, `Les pralines dessinent un ${digit('burgundy')}.`) : seg,
    });
  }

  // Torn photo: a 3 × 3 sliding puzzle; once whole it turns over.
  let flipAnim = false;
  function photoCard() {
    const n = 3, count = 9, blank = 8;
    const solvedOrder = () => Array.from({ length: count }, (_, i) => i);
    const isSolved = (o) => o.every((t, i) => t === i);
    if (!s.photo || !Array.isArray(s.photo.order)) {
      const o = solvedOrder(); let b = blank, prev = -1;
      for (let k = 0; k < 140 || isSolved(o); k++) {
        const r = Math.floor(b / n), c = b % n;
        const opts = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].filter(([rr, cc]) => rr >= 0 && rr < n && cc >= 0 && cc < n).map(([rr, cc]) => rr * n + cc).filter((q) => q !== prev);
        const q = opts[Math.floor(Math.random() * opts.length)];
        [o[b], o[q]] = [o[q], o[b]]; prev = b; b = q;
      }
      s.photo = { order: o, moves: 0 }; save();
    }
    const src = api.asset(p.photo ?? 'photo.jpg');
    const order = s.photoDone ? solvedOrder() : s.photo.order;
    const board = el('div', { class: `sliding ws-sliding${s.photoDone ? ' is-solved' : ''}`, style: '--n:3;--ratio:1 / 1' });
    for (let id = 0; id < count; id++) {
      const r = Math.floor(id / n), c = id % n, pos = order.indexOf(id);
      board.append(el('button', {
        type: 'button', class: `sliding__tile${id === blank ? ' sliding__tile--blank' : ''}`, 'aria-label': `Pièce ${id + 1}`, tabindex: id === blank ? '-1' : null,
        style: `background-image:url("${src}");background-position:${(c / (n - 1)) * 100}% ${(r / (n - 1)) * 100}%;transform:translate(${(pos % n) * 100}%, ${Math.floor(pos / n) * 100}%)`,
        onclick: () => slide(order.indexOf(id)),
      }));
    }
    const back = el('div', { class: 'ws-photoback' },
      el('span', { class: 'ws-photoback__digit' }, digit('cream')),
      p.photoLine ? el('p', { class: 'ws-photoback__line' }, p.photoLine) : null);
    const flip = el('div', { class: `ws-flip${s.photoDone && !flipAnim ? ' is-flipped' : ''}` }, el('div', { class: 'ws-flip__front' }, board), el('div', { class: 'ws-flip__back' }, back));
    if (flipAnim) { flipAnim = false; requestAnimationFrame(() => requestAnimationFrame(() => flip.classList.add('is-flipped'))); }
    return shell({
      colour: 'cream', eyebrow: 'Photo déchirée · chiffre crème', title: ['Recolle la ', el('em', {}, 'photo.')], hintKey: 'photo',
      body: el('div', {}, el('p', { class: 'ws-cardx__text' }, s.photoDone ? 'Écrit au dos, à l’encre crème :' : 'Touche une pièce à côté du trou (ou dans sa ligne ou colonne) pour la faire glisser.'), flip),
      controls: el('span', { class: 'ws-foothelp' }, s.photoDone ? `Un ${digit('cream')} crème. Ajouté à ton carnet.` : `${s.photo.moves} coup${s.photo.moves > 1 ? 's' : ''}`),
    });
  }
  function slide(pos) {
    if (s.photoDone) return;
    const n = 3, o = s.photo.order;
    let b = o.indexOf(8);
    const sameRow = Math.floor(pos / n) === Math.floor(b / n), sameCol = pos % n === b % n;
    if (pos === b || (!sameRow && !sameCol)) return;
    const step = sameRow ? (pos > b ? 1 : -1) : (pos > b ? n : -n);
    while (b !== pos) { [o[b], o[b + step]] = [o[b + step], o[b]]; b += step; s.photo.moves++; }
    save();
    if (o.every((t, i) => t === i)) {
      drawCard();
      setTimeout(() => {
        s.photoDone = true; save();
        found('cream');
        flipAnim = !reduced();
        drawCard();
      }, 500);
      return;
    }
    drawCard();
  }

  // The vault.
  let vaultMsg = false, opening = false;
  function vaultCard() {
    const dial = (c, i) => {
      const set = (v) => { s.dials[i] = (v + 10) % 10; vaultMsg = false; save(); drawCard(); room.querySelectorAll('.ws-dial')[i]?.focus(); };
      return el('div', { class: 'ws-dialcol' },
        el('button', { type: 'button', class: 'ws-dial__btn', 'aria-label': `Molette ${COLOURS[c].name.toLowerCase()} vers le haut`, tabindex: '-1', onclick: () => set(s.dials[i] + 1), disabled: opening }, icon(ICONS.up)),
        el('div', {
          class: `ws-dial ws-dial--${c}`, role: 'spinbutton', tabindex: '0', 'aria-label': `Molette ${COLOURS[c].name.toLowerCase()}`,
          'aria-valuemin': '0', 'aria-valuemax': '9', 'aria-valuenow': String(s.dials[i]),
          onkeydown: (e) => {
            if (opening) return;
            if (e.key === 'ArrowUp') { e.preventDefault(); set(s.dials[i] + 1); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); set(s.dials[i] - 1); }
            else if (/^\d$/.test(e.key)) { e.preventDefault(); s.dials[i] = Number(e.key); save(); drawCard(); room.querySelectorAll('.ws-dial')[Math.min(3, i + 1)]?.focus(); }
            else if (e.key === 'Enter') { e.preventDefault(); handle(); }
          },
        }, el('span', {}, s.dials[i])),
        el('button', { type: 'button', class: 'ws-dial__btn', 'aria-label': `Molette ${COLOURS[c].name.toLowerCase()} vers le bas`, tabindex: '-1', onclick: () => set(s.dials[i] - 1), disabled: opening }, icon(ICONS.down)));
    };
    const door = el('div', { class: `ws-door${opening ? ' is-opening' : ''}` },
      el('div', { class: 'ws-door__plate' }, 'M. MÉLENGEON · ZURICH'),
      el('div', { class: 'ws-door__band' }, ...DIALS.map(dial)),
      el('div', { class: 'ws-door__bolts', 'aria-hidden': 'true' }, ...Array(4).fill(0).map(() => el('i', {}))));
    const handleBtn = el('button', { type: 'button', class: 'ws-handle', onclick: () => handle(), disabled: opening }, icon(ICONS.handle, 'ws-ic ws-handle__ic'), 'Tourner la poignée');
    return shell({
      dark: true, eyebrow: 'Le coffre de Mélengeon · quatre molettes', title: ['Règle le ', el('em', {}, 'code.')], hintKey: 'vault',
      body: el('div', { class: 'ws-vault' }, door,
        el('p', { class: 'ws-vault__caption' }, 'Vert · Crème · Or · Bordeaux'),
        handleBtn,
        el('p', { class: 'ws-vault__msg', role: 'status' }, vaultMsg ? 'Clic… rien.' : '')),
    });
  }
  function handle() {
    if (opening || s.vault) return;
    if (code && s.dials.join('') === code) {
      opening = true;
      drawCard();
      live.textContent = 'Les verrous glissent. Le coffre s’ouvre.';
      setTimeout(() => {
        opening = false;
        s.vault = true; s.card = null; s.holding = null; s.wall = 'safe';
        save();
        api.onSolved();
        drawAll();
      }, reduced() ? 400 : 1500);
      return;
    }
    vaultMsg = true;
    drawCard();
    const ic = room.querySelector('.ws-handle__ic');
    if (ic && !reduced()) { ic.classList.remove('is-wiggle'); void ic.getBoundingClientRect(); ic.classList.add('is-wiggle'); }
  }

  // ── After the vault: Léa's message and the banner ──
  function drawEnding() {
    messageSlot.replaceChildren();
    banner.hidden = !s.vault;
    if (!s.vault) return;
    const photo = p.messagePhoto ? el('img', { class: 'ws-message__photo', src: api.asset(p.messagePhoto), alt: '' }) : null;
    messageSlot.append(el('div', { class: `ws-message${photo ? '' : ' is-textonly'}` },
      photo,
      el('div', { class: 'ws-message__text' },
        el('span', { class: 'cd-eyebrow' }, 'Trouvé dans le coffre'),
        el('p', { class: 'ws-message__body' }, p.message ?? '[Ton message : quelques phrases, avec tes mots.]'),
        el('p', { class: 'ws-message__sign' }, '— Léa'))));
    const n = totalHints();
    const time = api.stats?.get('time');
    banner.replaceChildren(...[
      hostImg && !hostCard.classList.contains('is-nophoto') ? el('img', { class: 'ws-win__avatar', src: hostImg.src, alt: '' }) : null,
      el('div', { class: 'ws-win__text' },
        el('span', { class: 'cd-win__eyebrow' }, ['Coffre ouvert', time != null ? formatDuration(time) : null, n === 0 ? 'aucun indice' : `${n} indice${n > 1 ? 's' : ''}`].filter(Boolean).join(' · ')),
        el('p', { class: 'cd-win__title' }, 'Joyeux Noël.')),
      api.hasCelebration?.() ? el('button', { type: 'button', class: 'cd-win__btn', onclick: (ev) => { api.celebrate?.(); ev.currentTarget.remove(); } }, 'Récupérer ta récompense') : null,
    ].filter(Boolean));
  }

  // ── Dev tool: ?edit → drag the hit areas, then copy their JSON ──
  function editable(btn, wall, id) {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const stage = btn.closest('.ws-stage').getBoundingClientRect();
      const r = btn.getBoundingClientRect();
      const resize = e.clientX > r.right - 18 && e.clientY > r.bottom - 18;
      const start = { x: e.clientX, y: e.clientY, rect: [...objects[wall][id].rect] };
      const k = W / stage.width;
      const move = (ev) => {
        const dx = (ev.clientX - start.x) * k, dy = (ev.clientY - start.y) * k;
        const [x, y, w, h] = start.rect;
        objects[wall][id].rect = resize ? [x, y, Math.max(20, Math.round(w + dx)), Math.max(20, Math.round(h + dy))] : [Math.round(x + dx), Math.round(y + dy), w, h];
        const [nx, ny, nw, nh] = objects[wall][id].rect;
        Object.assign(btn.style, { left: pct(nx, W), top: pct(ny, H), width: pct(nw, W), height: pct(nh, H) });
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }
  function editBar() {
    const out = el('textarea', { class: 'ws-editbar__out', rows: '3', readonly: true });
    const json = () => JSON.stringify(Object.fromEntries(Object.entries(objects).map(([w, objs]) => [w, Object.fromEntries(Object.entries(objs).map(([id, o]) => [id, o.rect]))])));
    return el('div', { class: 'ws-editbar' },
      el('span', {}, 'Edit mode: drag to move, drag the corner to resize.'),
      el('button', { type: 'button', class: 'ws-btn', onclick: () => { out.value = `"objects": ${json()}`; navigator.clipboard?.writeText(out.value).catch(() => {}); } }, 'Copy positions'),
      out);
  }

  function drawAll() {
    head.querySelector('.ws-replay').hidden = !api.isReplay?.();
    drawRoom(); drawTabs(); drawNotebook(); drawInventory(); drawNudge(); drawEnding();
  }
  if (!code) {
    room.append(el('p', { class: 'tx-empty' }, 'Cette porte n’a pas encore de code (lance scripts/build-answers.js).'));
    return;
  }
  drawAll();
  window.addEventListener('resize', () => { if (root.isConnected) room.style.setProperty('--p', `${phone() ? WALLS[wallIndex()].crop : 50}%`); });
}

export function encodeAnswer(puzzle, entry, salt) {
  const code = String(entry.code ?? '');
  if (!/^\d{4}$/.test(code)) throw new Error('needs "code": "7583" (four digits, in dial order: green, cream, gold, burgundy)');
  const ids = SYMBOLS.map((x) => x.id);
  const d = entry.drawer;
  if (!Array.isArray(d) || d.length !== 3 || d.some((x) => !ids.includes(x))) throw new Error(`needs "drawer": three of ${ids.join(', ')}`);
  return { salt, code: obfuscate(code, salt), drawer: obfuscate(d.join(','), salt) };
}

export function validate(puzzle) {
  const errors = [];
  const p = puzzle.payload ?? {};
  const { code, drawer } = secrets(puzzle);
  if (!code) errors.push('no vault code yet: add { "code": "…", "drawer": [...] } to answers.private.json and run scripts/build-answers.js');
  if (drawer.length !== 3) errors.push('no drawer combination');
  const tray = p.tray ?? DEFAULT_TRAY;
  if (countSolutions(tray.rows, tray.cols) !== 1) errors.push('the praline tray must have exactly one solution');
  try {
    const fen = p.chess?.fen ?? 'r1b3k1/1p3p1p/p1n5/8/6Q1/8/PB3PPP/5RK1 w - - 0 1';
    const mates = matesInOne(fen);
    if (mates.length !== 1) errors.push(`the chess position needs exactly one mate in one (found ${mates.length})`);
    else if (code) {
      const g = new Chess(fen); const mv = g.move(mates[0]);
      if (mv.to[1] !== code[0]) errors.push(`the chess mate lands on rank ${mv.to[1]}, but the green digit is ${code[0]}`);
    }
  } catch (err) { errors.push(`chess: ${err.message}`); }
  return errors;
}

/** The tray's picture (1 = empty space), for the self-check: the digit the gaps draw. */
export const trayClues = DEFAULT_TRAY;
