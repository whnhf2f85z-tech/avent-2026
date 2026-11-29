// Cipher / code breaking: show a ciphertext, optionally with a decoding tool, then a typed answer.
// payload: {
//   "question": "Decode the message, then type the answer it gives you.",   (**word** is shown in bold)
//   "ciphertext": "WKH DQVZHU LV …",
//   "tool": "caesar",        // optional: caesar | substitution | vigenere | atbash | a1z26 | morse
//   "toolAsHint": true,      // optional: tool hidden until a hint { "unlock": "tool" } is revealed
//   "given": { "Q": "E" },   // substitution only: letters revealed from the start
//   "legend": "symbols.svg", // optional image, e.g. a key for a symbol cipher
//   "scratchpad": false,     // optional: hide the Scratchpad (shown by default, saved on the device)
//   "spaced": "SVACMFX EZ …" // optional: the same ciphertext with the real word breaks; a hint { "unlock": "spacing" }
//                            // then lets him switch between the blocks and word-by-word (node scripts/cipher.js … prints both)
//   "audio": "morse",        // optional: the message is heard, not shown. "morse" holds it, obfuscated
//   "morse": "…"             //   (node scripts/cipher.js morse-audio "TEXT"). Unlock hints: "slow" (half speed),
//                            //   "written" (the dots and dashes appear), "tool" (the Morse table, with toolAsHint).
// }
// answers.private.json: { "answers": ["…"], "fuzzy": 0 }

import { el, formatDuration } from '../ui.js';
import { ALPHABET, MORSE, atbash, caesar, vigenere } from '../ciphers.js';
import { deobfuscate } from '../answers.js';
import { encodeTyped, requireFields, uid, zoomableImage } from './common.js';

export const encodeAnswer = encodeTyped;
export const MORSE_AUDIO_KEY = 'morse-audio';

const TOOLS = { caesar: caesarTool, substitution: substitutionTool, vigenere: vigenereTool, atbash: atbashTable, a1z26: a1z26Table, morse: morseTable };

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const tool = TOOLS[p.tool];
  // Every save merges into one draft object: { key, shift, mapping, answer }.
  const draft = () => api.loadDraft() ?? {};
  const toolApi = { ...api, saveDraft: (v) => api.saveDraft({ ...draft(), ...v }) };

  // ---- The code: as written (e.g. blocks of 5), or, after the "spacing" hint, with the real word breaks ----
  let view = 'blocks';
  const viewListeners = [];
  const text = () => (view === 'words' && p.spaced ? p.spaced : p.ciphertext ?? '');
  const ctx = { text, onView: (fn) => viewListeners.push(fn) };
  const letterCount = (p.ciphertext ?? '').replace(/[^A-Z]/gi, '').length;
  const code = el('div', { class: 'cd-code', translate: 'no', 'aria-label': 'Message chiffré', role: 'text' });
  const drawCode = () => {
    const groups = text().trim().split(/\s+/).filter(Boolean);
    code.classList.toggle('cd-code--words', view === 'words');
    // Letter blocks (e.g. groups of 5) line up in 4 columns on a phone; anything else (Morse, words) just wraps.
    code.classList.toggle('cd-code--grid', view === 'blocks' && groups.every((g) => /^[A-Z]{1,6}$/i.test(g)));
    code.replaceChildren(...groups.map((g, i) => el('span', { class: `cd-group${i === 0 ? ' cd-group--first' : ''}` }, g)));
  };
  const viewBtns = [['blocks', 'Blocs de 5'], ['words', 'Mot par mot']].map(([v, label]) =>
    el('button', { type: 'button', class: 'cd-viewbtn', 'aria-pressed': 'false', onclick: () => setView(v) }, label));
  const viewSwitch = el('div', { class: 'cd-view', role: 'group', 'aria-label': 'Affichage du code' }, viewBtns);
  viewSwitch.hidden = true;
  function setView(v) {
    view = v;
    drawCode();
    viewBtns.forEach((b, i) => b.setAttribute('aria-pressed', String((i === 0 ? 'blocks' : 'words') === v)));
    viewListeners.forEach((fn) => fn());
  }
  if (p.spaced) {
    const showSpacing = () => { viewSwitch.hidden = false; setView('words'); };
    if (api.isUnlocked('spacing')) showSpacing();
    else api.onUnlock('spacing', showSpacing);
  }
  setView(view);

  const countLabel = letterCount ? `${letterCount} lettres` : '';
  const cipherBand = p.audio === 'morse' ? morseBand(p, api) : el('div', { class: 'cd-cipher' },
    el('div', { class: 'cd-cipher__head' },
      el('span', { class: 'cd-cipher__label' }, icon('lock'),
        el('span', { class: 'cd-long' }, ['Message chiffré', countLabel].filter(Boolean).join(' · ')),
        el('span', { class: 'cd-short' }, countLabel || 'Message chiffré'))),
    viewSwitch,
    code,
    p.legend ? zoomableImage(api.asset(p.legend), 'Clé de chiffrement', 'cipher__legend') : null);

  // ---- Task band: the instructions, the timer and "Start over" ----
  const meta = el('div', { class: 'cd-task__meta' });
  const taskBand = el('div', { class: `cd-task${p.audio ? ' cd-task--side' : ''}` },
    el('span', { class: 'cd-eyebrow' }, 'Ta mission'),
    p.question ? el('p', { class: 'cd-task__text' }, emphasis(p.question)) : null,
    meta);
  api.placeTimer?.(meta);

  // ---- Decoder (a tool, often a paid hint) ----
  const toolSlot = el('section', { class: 'cipher__tool cd-tool' });
  const showTool = () => {
    if (toolSlot.childElementCount) return;
    toolSlot.append(...[tool(p, toolApi, ctx)].flat());
    toolSlot.hidden = false;
  };
  toolSlot.hidden = true;
  if (tool) {
    if (!p.toolAsHint || api.isUnlocked('tool')) showTool();
    else api.onUnlock('tool', showTool);
  }

  // ---- Answer band ----
  const id = uid('answer');
  const input = el('input', {
    type: 'text', id, class: 'cd-input', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'done',
  });
  const phone = matchMedia('(max-width: 767px)');
  const placeholder = () => { input.placeholder = phone.matches ? 'Tape la réponse' : 'Tape la réponse que donne le message'; };
  placeholder();
  phone.addEventListener?.('change', placeholder);
  const wrong = el('p', { class: 'cd-wrong', role: 'status', hidden: true }, el('span', { 'aria-hidden': 'true' }, '✕'),
    el('span', { class: 'cd-long' }, p.audio ? 'Ce n’est pas ça. Les erreurs sont gratuites, alors réécoute.' : 'Ce n’est pas ça. Les erreurs sont gratuites, alors réessaie.'),
    el('span', { class: 'cd-short' }, p.audio ? 'Ce n’est pas ça. Réécoute.' : 'Ce n’est pas ça. Les erreurs sont gratuites.'));
  const checkBtn = el('button', { type: 'submit', class: 'cd-check' }, 'Vérifier');
  const form = el('form', { class: 'cd-answer' },
    el('label', { for: id, class: 'cd-answer__label' }, 'Ta réponse'),
    el('div', { class: 'cd-answer__row' }, input, checkBtn),
    wrong);
  const rewardBtn = el('button', { type: 'button', class: 'cd-win__btn' }, 'Récupérer ta récompense');
  const winEyebrow = el('span', { class: 'cd-win__eyebrow' });
  const win = el('div', { class: 'cd-win', role: 'status', hidden: true },
    el('div', {}, winEyebrow, el('p', { class: 'cd-win__title' }, p.audio ? 'Reçu cinq sur cinq.' : 'Tu l’as déchiffré.')), rewardBtn);
  rewardBtn.addEventListener('click', () => { api.celebrate?.(); rewardBtn.hidden = true; });
  api.ownsReward?.();

  function showSolved() {
    form.classList.add('is-solved');
    input.readOnly = true;
    checkBtn.hidden = true;
    wrong.hidden = true;
    const time = api.stats?.get('time');
    const verb = p.audio ? 'Message reçu' : 'Décodé';
    winEyebrow.textContent = time != null ? `${verb} en ${formatDuration(time)}` : verb;
    rewardBtn.hidden = !api.hasCelebration?.();
    win.hidden = false;
  }
  input.addEventListener('input', () => { wrong.hidden = true; form.classList.remove('is-wrong'); });
  input.addEventListener('focus', () => { if (phone.matches) setTimeout(() => input.scrollIntoView?.({ block: 'center' }), 300); });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (form.classList.contains('is-solved') || !input.value.trim()) return;
    if (api.check(input.value)) {
      toolApi.saveDraft({ answer: input.value.trim() });
      api.onSolved({ celebrateLater: true });
      showSolved();
    } else {
      wrong.hidden = false;
      form.classList.add('is-wrong');
      input.select();
    }
  });
  if (api.isSolved()) {
    input.value = draft().answer ?? '';
    showSolved();
  }

  const card = el('div', { class: 'cd-card' }, taskBand, cipherBand, toolSlot, el('div', { class: 'cd-answerband' }, form, win));

  // ---- Scratchpad (saved on this device) and hints ----
  const side = el('div', { class: 'cd-side' });
  if (p.scratchpad !== false) {
    const key = `advent-2026-door-${String(api.day).padStart(2, '0')}-notes`;
    const notes = el('textarea', {
      class: `cd-notes${p.audio ? ' cd-notes--morse' : ''}`, spellcheck: 'false', autocapitalize: p.audio ? 'off' : 'characters', 'aria-label': 'Brouillon',
      placeholder: p.audio ? 'Note les points et les traits ici…' : p.tool === 'vigenere' ? 'Cherche le mot-clé ici…' : 'Fais tes essais ici…',
    });
    try { notes.value = localStorage.getItem(key) ?? ''; } catch { /* storage unavailable */ }
    const store = () => { try { localStorage.setItem(key, notes.value); } catch { /* ignore */ } };
    notes.addEventListener('input', store);
    const panel = el('section', { class: 'cd-panel cd-scratch' },
      el('div', { class: 'cd-panel__head' }, el('h3', { class: 'cd-panel__title' }, 'Brouillon'), el('span', { class: 'cd-panel__meta' }, 'Enregistré sur cet appareil')),
      notes);
    if (p.audio) panel.append(morseKeys(notes, store));
    side.append(panel);
  }
  const hintSlot = el('div', { class: 'cd-panel cd-hints' });
  side.append(hintSlot);
  api.placeHints?.(hintSlot, { card: p.audio ? 'list' : true });

  container.append(el('div', { class: 'cd' }, card, side));
}

// ---- Morse by ear: tones made by the phone (Web Audio), no recording needed ----
const SPEEDS = {
  normal: { unit: 0.07, letter: 0.55, word: 1.3 },     // seconds: dot, gap between letters, gap between words
  slow: { unit: 0.14, letter: 1.1, word: 2.6 },        // exactly half speed
};

/** The tone schedule for a Morse string ("- .... . / .- …"): [[start, length], …] and the total length. */
export function morseSchedule(morse, speed) {
  const { unit, letter, word } = SPEEDS[speed];
  const beeps = [];
  let t = 0.3;
  morse.trim().split(/\s*\/\s*/).forEach((w, wi) => {
    if (wi) t += word - letter;
    w.trim().split(/\s+/).forEach((code, li) => {
      if (li) t += letter - unit;
      [...code].forEach((sym, si) => {
        if (si) t += unit;
        const len = sym === '-' ? unit * 3 : unit;
        beeps.push([t, len]);
        t += len;
      });
    });
  });
  return { beeps, total: t + 0.3 };
}

function morseBand(p, api) {
  let morse = '';
  try { morse = deobfuscate(p.morse, MORSE_AUDIO_KEY); } catch { /* shown as an error below */ }
  const reveal = (name, fn) => { if (api.isUnlocked(name)) fn(); else api.onUnlock(name, fn); };
  let speed = 'normal';
  let sched = morseSchedule(morse, speed);
  let ctx = null, osc = null, gain = null, raf = 0;
  let playing = false, offset = 0, startAt = 0, finished = false;
  let plays = Number(api.stats?.get('plays')) || 0;

  // Signal bars: a fixed, noise-like pattern (never the real Morse rhythm, so the picture gives nothing away).
  const barCount = () => (matchMedia('(max-width: 767px)').matches ? 40 : 64);
  const heights = Array.from({ length: 64 }, (_, i) => 30 + Math.round(70 * Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453 % 1)));
  const bars = el('div', { class: 'cd-bars', 'aria-hidden': 'true' });
  const drawBars = () => {
    const n = barCount();
    if (bars.childElementCount !== n) bars.replaceChildren(...heights.slice(0, n).map((h) => el('span', { class: 'cd-bar', style: `height:${h}%` })));
    const lit = Math.round((position() / sched.total) * n);
    [...bars.children].forEach((b, i) => b.classList.toggle('is-played', i < lit));
  };
  bars.addEventListener('click', (e) => {
    const r = bars.getBoundingClientRect();
    seek(((e.clientX - r.left) / r.width) * sched.total);
  });

  const playIcon = el('span', { class: 'cd-play__icon', 'aria-hidden': 'true' });
  const playBtn = el('button', { type: 'button', class: 'cd-play' }, playIcon);
  const pillIcon = el('span', { class: 'cd-play__icon', 'aria-hidden': 'true' });
  const pillText = el('span', {});
  const pillBtn = el('button', { type: 'button', class: 'cd-playpill' }, pillIcon, pillText);
  const clock = el('span', { class: 'cd-radio__time' });
  const count = el('span', { class: 'cd-radio__count' });
  const lamp = el('span', { class: 'cd-lamp', 'aria-hidden': 'true' });
  const live = el('span', { class: 'sr-only', 'aria-live': 'polite' });
  const written = el('div', { class: 'cd-code cd-code--morse', translate: 'no', 'aria-label': 'Le message en morse', role: 'text' },
    morse.split(/\s*\/\s*/).flatMap((w, i) => [
      i ? el('span', { class: 'cd-slash', 'aria-hidden': 'true' }, '/') : null,
      el('span', { class: 'cd-morseword' }, w.trim().split(/\s+/).map((ch) => el('span', { class: 'cd-morsechar' }, ch))),
    ]).filter(Boolean));
  written.hidden = true;

  const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  function position() { return playing && ctx ? Math.min(sched.total, Math.max(0, ctx.currentTime - startAt)) : offset; }
  function draw() {
    const pos = position();
    clock.textContent = `${fmt(pos)} / ${fmt(Math.ceil(sched.total))}`;
    count.textContent = `Écouté ${plays}×`;
    playIcon.textContent = playing ? '❚❚' : '▶';
    pillIcon.textContent = playing ? '❚❚' : '▶';
    pillText.textContent = playing ? 'Pause' : finished ? 'Réécouter' : 'Écouter le message';
    const label = playing ? 'Mettre en pause' : 'Écouter le message';
    playBtn.setAttribute('aria-label', label);
    pillBtn.setAttribute('aria-label', label);
    // The lamp glows while a tone sounds.
    const on = playing && sched.beeps.some(([at, len]) => pos >= at && pos < at + len);
    lamp.classList.toggle('is-on', on);
    drawBars();
  }
  function silence() {
    cancelAnimationFrame(raf);
    try { osc?.stop(); } catch { /* already stopped */ }
    osc?.disconnect(); gain?.disconnect();
    osc = gain = null;
  }
  function pause(msg = 'En pause') {
    if (!playing) return;
    offset = position();
    playing = false;
    silence();
    live.textContent = msg;
    draw();
  }
  function play() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !morse) { live.textContent = 'Le son n’est pas disponible sur cet appareil.'; return; }
    ctx ??= new AC();
    ctx.resume?.();
    if (offset >= sched.total - 0.05) offset = 0;
    finished = false;
    gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(ctx.destination);
    osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 620;
    osc.connect(gain);
    const now = ctx.currentTime + 0.05;
    startAt = now - offset;
    const ramp = 0.006;
    for (const [at, len] of sched.beeps) {
      if (at + len <= offset) continue;
      const s0 = Math.max(at, offset), s1 = at + len;
      gain.gain.setValueAtTime(0, startAt + s0);
      gain.gain.linearRampToValueAtTime(0.5, startAt + s0 + ramp);
      gain.gain.setValueAtTime(0.5, startAt + s1 - ramp);
      gain.gain.linearRampToValueAtTime(0, startAt + s1);
    }
    osc.start(now);
    osc.stop(startAt + sched.total);
    playing = true;
    live.textContent = 'Lecture';
    const tick = () => {
      if (!band.isConnected) { pause(); return; }          // "Start over" or leaving the page stops the sound
      if (position() >= sched.total) {
        playing = false;
        offset = 0;
        finished = true;
        silence();
        plays += 1;
        api.stats?.set('plays', plays);
        live.textContent = 'Terminé';
        draw();
        return;
      }
      draw();
      raf = requestAnimationFrame(tick);
    };
    tick();
  }
  function seek(sec) {
    const was = playing;
    if (was) pause('');
    offset = Math.min(Math.max(0, sec), sched.total - 0.01);
    finished = false;
    if (was) play(); else draw();
  }
  const toggle = () => (playing ? pause() : play());
  for (const b of [playBtn, pillBtn]) {
    b.addEventListener('click', toggle);
    b.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); seek(position() + (e.key === 'ArrowRight' ? 2 : -2)); }
    });
  }
  addEventListener('resize', () => { if (band.isConnected) drawBars(); });

  // Hint "slow": switches to half speed and shows a Normal / Slow switch.
  function setSpeed(v) {
    if (v === speed) return;
    const frac = position() / sched.total;
    const was = playing;
    if (was) pause('');
    speed = v;
    sched = morseSchedule(morse, speed);
    offset = frac * sched.total;
    speedBtns.forEach((b, i) => b.setAttribute('aria-pressed', String((i === 0 ? 'normal' : 'slow') === v)));
    if (was) play(); else draw();
  }
  const speedBtns = [['normal', 'Normale'], ['slow', 'Lente']].map(([v, label]) =>
    el('button', { type: 'button', class: 'cd-viewbtn', 'aria-pressed': String(v === 'normal'), onclick: () => setSpeed(v) }, label));
  const speedSwitch = el('div', { class: 'cd-view cd-speed', role: 'group', 'aria-label': 'Vitesse de lecture' }, speedBtns);
  speedSwitch.hidden = true;
  reveal('slow', () => { speedSwitch.hidden = false; setSpeed('slow'); });
  reveal('written', () => { written.hidden = false; });

  const band = el('div', { class: 'cd-cipher cd-radio' },
    el('div', { class: 'cd-cipher__head' },
      el('span', { class: 'cd-cipher__label' }, icon('radio'), 'Transmission entrante'),
      el('span', { class: 'cd-radio__sound cd-long' }, icon('speaker'), 'Son activé'),
      el('span', { class: 'cd-lampwrap cd-short' }, lamp.cloneNode(), 'Signal')),
    el('div', { class: 'cd-radio__player' },
      playBtn,
      el('div', { class: 'cd-radio__body' }, bars, el('div', { class: 'cd-radio__meta' }, clock, count)),
      el('span', { class: 'cd-lampwrap cd-lampwrap--big cd-long' }, lamp, 'Signal')),
    speedSwitch,
    pillBtn,
    el('p', { class: 'cd-radio__note cd-short' }, 'Active le son et désactive le mode silencieux.'),
    written,
    live);
  // The phone lamp (in the header) mirrors the laptop one.
  const phoneLamp = band.querySelector('.cd-short .cd-lamp');
  new MutationObserver(() => phoneLamp.classList.toggle('is-on', lamp.classList.contains('is-on'))).observe(lamp, { attributes: true, attributeFilter: ['class'] });
  draw();
  return band;
}

/** Quick keys under the Scratchpad: · – Space / (and ⌫ on a phone). They type at the cursor without opening the keyboard. */
function morseKeys(notes, store) {
  let selStart = notes.value.length, selEnd = selStart;
  const remember = () => { selStart = notes.selectionStart; selEnd = notes.selectionEnd; };
  ['keyup', 'click', 'select', 'input', 'blur'].forEach((ev) => notes.addEventListener(ev, remember));
  const insert = (text) => {
    const v = notes.value;
    const a = Math.min(selStart, v.length), b = Math.min(selEnd, v.length);
    notes.value = v.slice(0, a) + text + v.slice(b);
    selStart = selEnd = a + text.length;
    if (document.activeElement === notes) notes.setSelectionRange(selStart, selEnd);
    store();
  };
  const back = () => {
    const v = notes.value;
    let a = Math.min(selStart, v.length);
    const b = Math.min(selEnd, v.length);
    if (a === b && a > 0) a -= v.slice(0, a).endsWith(' / ') ? 3 : 1;
    notes.value = v.slice(0, a) + v.slice(b);
    selStart = selEnd = a;
    if (document.activeElement === notes) notes.setSelectionRange(a, a);
    store();
  };
  // Laptop: while typing in the Scratchpad, "." gives · and "-" gives –.
  notes.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== '.' && e.key !== '-')) return;
    e.preventDefault();
    remember();
    insert(e.key === '.' ? '·' : '–');
  });
  const keys = [['·', 'Point', () => insert('·')], ['–', 'Trait', () => insert('–')], ['Espace', 'Espace entre les lettres', () => insert(' ')],
    ['/', 'Barre entre les mots', () => insert(' / ')], ['⌫', 'Effacer', back]];
  return el('div', { class: 'cd-keys' }, keys.map(([label, aria, fn], i) => {
    const b = el('button', { type: 'button', class: `cd-key${i === 4 ? ' cd-key--back' : ''}${label === 'Espace' ? ' cd-key--word' : ''}`, 'aria-label': aria }, label);
    b.addEventListener('pointerdown', (e) => e.preventDefault());   // keep the phone keyboard closed
    b.addEventListener('click', fn);
    return b;
  }));
}

/** "Begins with **DEAREST**" → strong text for the starred part. */
function emphasis(str) {
  return str.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? el('strong', {}, part) : part));
}

function icon(name) {
  const paths = {
    lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
    wave: 'M3 12h3l2-6 4 12 3-9 2 3h4',
    radio: 'M12 12h.01M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8',
    speaker: 'M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6',
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'cd-icon');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  if (p.audio === 'morse') {
    const errors = requireFields(p, ['morse']);
    for (const k of ['ciphertext', 'spaced']) if (p[k]) errors.push(`"${k}" isn't shown with "audio": "morse"`);
    for (const h of puzzle.hints ?? []) if (h?.unlock && !['slow', 'written', 'tool'].includes(h.unlock)) errors.push(`unknown unlock "${h.unlock}" for a Morse sound puzzle`);
    if (p.toolAsHint && !(puzzle.hints ?? []).some((h) => h?.unlock === 'tool')) errors.push('"toolAsHint" needs a hint { "unlock": "tool" }');
    return errors;
  }
  const errors = requireFields(p, ['ciphertext']);
  if (p.tool && !TOOLS[p.tool]) errors.push(`unknown tool "${p.tool}" (known: ${Object.keys(TOOLS).join(', ')})`);
  if (p.given && p.tool !== 'substitution') errors.push('"given" only works with the substitution tool');
  const unlockHint = (puzzle.hints ?? []).some((h) => h?.unlock === 'tool');
  if (p.toolAsHint && !p.tool) errors.push('"toolAsHint" needs a "tool"');
  if (p.toolAsHint && !unlockHint) errors.push('"toolAsHint" needs a hint { "unlock": "tool" } so he can unlock it');
  if (unlockHint && !p.toolAsHint) errors.push('a hint unlocks the tool, but "toolAsHint" is not set (the tool is already visible)');
  const spacingHint = (puzzle.hints ?? []).some((h) => h?.unlock === 'spacing');
  if (spacingHint && !p.spaced) errors.push('a hint unlocks "spacing", but the payload has no "spaced" text');
  if (p.spaced && !spacingHint) errors.push('"spaced" needs a hint { "unlock": "spacing" } so he can unlock it');
  if (p.spaced && p.spaced.replace(/[^A-Z]/gi, '') !== (p.ciphertext ?? '').replace(/[^A-Z]/gi, '')) errors.push('"spaced" must have the same letters as "ciphertext"');
  return errors;
}

/** Decoded-text preview: known letters highlighted, unknown ones shown as "_". */
function preview(text) {
  return el('pre', { class: 'cipher__preview', 'aria-live': 'polite', translate: 'no' }, text);
}

function caesarTool(p, api, ctx) {
  let shift = Number(api.loadDraft()?.shift) || 0;
  const out = preview('');
  const value = el('output', { class: 'cipher__shift' });
  const update = () => {
    value.textContent = `Décalage ${shift}`;
    out.textContent = caesar(ctx.text(), -shift);
    api.saveDraft({ shift });
  };
  const step = (d) => () => { shift = (shift + d + 26) % 26; update(); };
  ctx.onView(update);
  update();
  return [
    el('h3', {}, 'Roue de décodage'),
    el('div', { class: 'cipher__stepper' },
      el('button', { type: 'button', class: 'btn', onclick: step(-1), 'aria-label': 'Décaler en arrière' }, '−'),
      value,
      el('button', { type: 'button', class: 'btn', onclick: step(1), 'aria-label': 'Décaler en avant' }, '+')),
    out,
  ];
}

function vigenereTool(p, api, ctx) {
  const out = preview('');
  const input = el('input', { type: 'text', id: uid('key'), autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', value: api.loadDraft()?.key ?? '' });
  const update = () => {
    out.textContent = input.value.trim() ? vigenere(ctx.text(), input.value, true) : ctx.text();
    api.saveDraft({ key: input.value });
  };
  input.addEventListener('input', update);
  ctx.onView(update);
  update();
  return [el('h3', {}, 'Essaie un mot-clé'), el('label', { for: input.id, class: 'sr-only' }, 'Mot-clé'), input, out];
}

function substitutionTool(p, api) {
  const given = Object.fromEntries(Object.entries(p.given ?? {}).map(([k, v]) => [k.toUpperCase(), v.toUpperCase()]));
  const mapping = { ...(api.loadDraft()?.mapping ?? {}), ...given };
  const text = p.ciphertext.toUpperCase();

  const counts = {};
  for (const ch of text) if (ALPHABET.includes(ch)) counts[ch] = (counts[ch] ?? 0) + 1;
  const letters = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b));

  const out = el('pre', { class: 'cipher__preview', translate: 'no' });
  const inputs = [];

  const update = () => {
    const used = {};
    for (const v of Object.values(mapping)) if (v) used[v] = (used[v] ?? 0) + 1;
    inputs.forEach(({ input, letter }) => input.classList.toggle('is-duplicate', !!mapping[letter] && used[mapping[letter]] > 1));
    out.replaceChildren(...[...text].map((ch) => {
      if (!ALPHABET.includes(ch)) return ch;
      return mapping[ch] ? el('span', { class: 'is-known' }, mapping[ch]) : el('span', { class: 'is-unknown' }, '_');
    }));
    const draft = { ...mapping };
    for (const k of Object.keys(given)) delete draft[k];
    api.saveDraft({ mapping: draft });
  };

  const grid = el('div', { class: 'cipher__grid' }, letters.map((letter, index) => {
    const id = uid('sub');
    const input = el('input', {
      type: 'text', id, maxlength: 1, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
      value: mapping[letter] ?? '', readonly: letter in given, 'aria-label': `La lettre chiffrée ${letter} veut dire`,
    });
    input.addEventListener('input', () => {
      const v = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(-1);
      input.value = v;
      if (v) mapping[letter] = v; else delete mapping[letter];
      update();
      if (v) inputs.slice(index + 1).find((x) => !x.input.readOnly)?.input.focus();
    });
    input.addEventListener('focus', () => input.select());
    inputs.push({ input, letter });
    return el('div', { class: `cipher__cell${letter in given ? ' is-given' : ''}` },
      el('label', { for: id }, letter, el('small', {}, counts[letter])),
      input);
  }));

  update();
  return [
    el('h3', {}, 'Clé des lettres'),
    el('p', { class: 'small' }, 'Chaque case est une lettre chiffrée (avec sa fréquence). Tape la lettre qu’elle remplace selon toi.'),
    grid,
    el('button', {
      type: 'button', class: 'btn btn--ghost',
      onclick: () => {
        for (const k of Object.keys(mapping)) if (!(k in given)) delete mapping[k];
        inputs.forEach(({ input, letter }) => { input.value = mapping[letter] ?? ''; });
        update();
      },
    }, 'Effacer mes lettres'),
    out,
  ];
}

function referenceTable(title, pairs) {
  return [
    el('h3', {}, title),
    el('div', { class: 'cipher__table' }, pairs.map(([a, b]) => el('div', {}, el('b', {}, a), el('span', {}, b)))),
  ];
}

function atbashTable() {
  return referenceTable('Clé Atbash', [...ALPHABET].map((ch) => [ch, atbash(ch)]));
}

function a1z26Table() {
  return referenceTable('Clé des nombres', [...ALPHABET].map((ch, i) => [ch, String(i + 1)]));
}

function morseTable() {
  // Letters first, then digits.
  const entries = Object.entries(MORSE).sort(([a], [b]) => (/\d/.test(a) - /\d/.test(b)) || a.localeCompare(b));
  return referenceTable('Clé morse', entries);
}
