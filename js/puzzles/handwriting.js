// Write it by hand: a text (e.g. "I love you" in Russian, then in Mandarin) is shown for a few seconds, then hidden;
// he writes it from memory, one character at a time, with his finger. Each drawing is recognised by comparing it
// with a bank of characters of that script (see handwriting-core.js): it passes if the right character is among the
// closest matches, or scores nearly as well as the best one. Stroke order doesn't matter. A cheap in-game hint shows the text again for a few seconds.
// A step with "input": "candidates" works like a handwriting keyboard: after each stroke, a row of likely characters
// appears (offline recognition by hanzi_lookup, in vendor/) and he taps the right one to fill the next box.
// A step with "input": "keyboard" is typed with the phone's own Chinese keyboard instead.
// A step with "input": "listen" plays one of its "options" (a recorded clip), once; he picks what was said.
// A wrong pick means a new random clip: he can't listen to the same one twice. Each option can have its own
// recording ("audio", ideally another voice) that he may play as often as he likes before choosing.
// payload: {
//   "steps": [{ "title": "Russian", "language": "ru" }, { "title": "Mandarin", "language": "zh", "input": "keyboard" }],
//   "showSeconds": 30, "againSeconds": 15, "againRappen": 2
// }
// answers.private.json: { "steps": [{ "text": "Я люблю тебя" },
//                                    { "text": "我爱你", "also": ["我愛你"] }] }   (also: other accepted typings)
// A writing step may set "lenient": true to accept rougher handwriting.

import { away } from '../away-bus.js';
import { el } from '../ui.js';
import { formatChf } from '../credit.js';
import { deobfuscate, obfuscate } from '../answers.js';
import { feedbackLine } from './common.js';
import { compare, normalize } from '../handwriting-core.js';

const BANKS = {
  // Russian: printed and cursive letters both count (the text is shown in cursive).
  ru: { chars: 'абвгдеёжзийклмнопрстуфхцчшщъыьэюяАБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', fonts: ['Arial, Roboto, sans-serif', '"Marck Script", cursive', '"Bad Script", cursive'], show: '"Marck Script", cursive', top: 3, close: 0.4, margin: 0.1, unit: 'lettre',
    // Upright handwritten forms that look like Latin letters: cursive т is written like "m", и like "u", п like "n", д like "g".
    // Also letters often written like their Latin look-alikes (р like p, е like e, в like B, т like T).
    aliases: { т: ['m', 'T'], и: 'u', п: 'n', д: 'g', р: 'p', е: 'e', в: 'B', с: 'c', о: 'o', а: 'a', у: 'y', х: 'x', к: 'k' },
    // Never accepted when the drawing looks more like the other one: е for в (and back), и for й (й needs its breve).
    never: { в: 'е', е: 'в', й: 'и' },
    // Cursive д (written like a looped g) is easily read as з or у: it passes when one of those wins by a little.
    alike: { д: 'зу' } },
  zh: {
    chars: '的一是不了人我在有他这中大来上国个到说们为子和你地出道也时年得就那要下以生会自着去之过家学对可她里后小么心多天而能好都然没日于起还发成事只作当想看文无开手十用主行方又如前所本见经头面公同三已老从动两长知民样现分将外但身些与高意进把法此实回二理美点月明其种声全工己话儿者向情部正名定女问力机给等几很业最间新什打便位因重被走电四第门相次东政海口使教西再平真听世气信北少关并内加化由却代军产入先山五太水万市眼体别处总才场师书比住员九笑性通目华报立马命张活难神数件安表原车白应路期叫死常提感金何更反合放做系计或司利受光王果亲界及今京务制解各任至清物台象记边共风战干接它许八特觉望直服毛林题建南度统色字请交爱让认算论百吃义科怎元社术结六功指思非流每青管夫连远资队跟带花快条院变联言权往展该领传近留红治决周保达办运武半候七必城父强步完革深区即求品士转量空甚众技轻程告江语英基派满式李息写呢识极令黄德收脸钱党倒未持取设始版双历越史商千片容研像找友孩站广改议形委早房音火际则首单据导影失拿网香似斯专石若兵弟谁校志飞观争究包组造落视济喜离虽坐集编宝谈府拉黑且随格尽剑讲布杀微怕母调局根曾准团段终乐切级克精哪官示冷域您伐',
    fonts: ['"PingFang SC", "Noto Sans SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif'], top: 5, margin: 0.15, unit: 'caractère',
  },
  latin: { chars: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', fonts: ['Arial, Roboto, sans-serif'], top: 3, margin: 0.1, unit: 'lettre' },
};
const MAX_SCORE = 3.2;            // even the best match must be this close (rejects scribbles)
const SIZE = 160;                 // offscreen size for recognition

// Chinese handwriting suggestions (hanzi_lookup, WebAssembly, run in a worker; loaded on first use).
let hlWorker = null, hlReady = null, hlSeq = 0;
const hlWaiting = new Map();
/** Forget a worker that crashed or hangs: the next lookup starts a fresh one. */
function hlReset() {
  hlWorker?.terminate();
  hlWorker = null; hlReady = null;
  for (const done of hlWaiting.values()) done([]);
  hlWaiting.clear();
}
function hanziLookup(strokes, limit = 8) {
  // A stroke of one point (a tap, e.g. a dot) crashes the recogniser: give it a tiny down-right tail, like 丶.
  strokes = strokes.filter((st) => st.length).map((st) => (st.length === 1 ? [st[0], [st[0][0] + 3, st[0][1] + 4]] : st));
  if (!hlReady) {
    hlReady = new Promise((resolve, reject) => {
      hlWorker = new Worker(new URL('../../vendor/hanzi_lookup/hl-worker.js', import.meta.url));
      hlWorker.onmessage = (e) => {
        if (e.data.what === 'loaded') resolve();
        else if (e.data.what === 'lookup') {
          hlWaiting.get(e.data.id)?.(e.data.matches.map((m) => m.hanzi));
          hlWaiting.delete(e.data.id);
          if (e.data.failed) hlReset();
        }
      };
      hlWorker.onerror = (err) => { hlReset(); reject(err); };
      hlWorker.postMessage({ wasm_uri: 'hanzi_lookup_bg.wasm' });
    });
  }
  return hlReady.then(() => (strokes.length ? new Promise((resolve) => {
    const id = ++hlSeq;
    hlWaiting.set(id, resolve);
    hlWorker.postMessage({ id, strokes, limit });
    setTimeout(() => { if (hlWaiting.has(id)) hlReset(); }, 8000);   // no answer: start again next time
  }) : []));
}

const banks = new Map();
function inkFrom(draw) {
  const c = document.createElement('canvas');
  c.width = SIZE; c.height = SIZE;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.strokeStyle = '#000';
  draw(g);
  const data = g.getImageData(0, 0, SIZE, SIZE).data;
  const ink = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < ink.length; i++) ink[i] = data[i * 4 + 3] > 100 ? 1 : 0;
  return normalize(ink, SIZE, SIZE);
}
const glyph = (ch, font) => inkFrom((g) => { g.font = `120px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, SIZE / 2, SIZE / 2); });
/** Reference shapes for a script, in every font of that script (web fonts are loaded first). */
async function bankFor(lang, extra) {
  const spec = BANKS[lang] ?? BANKS.latin;
  const key = `${lang}:${extra}`;
  if (!banks.has(key)) {
    const chars = [...new Set(spec.chars + extra)];
    await Promise.all(spec.fonts.map((f) => document.fonts?.load(`120px ${f}`, chars.join('')).catch(() => null)));
    const aliasGlyphs = Object.entries(spec.aliases ?? {}).flatMap(([ch, looks]) => [].concat(looks).flatMap((look) => (spec.aliasFonts ?? spec.fonts).map((f) => ({ ch, g: glyph(look, f) }))));
    banks.set(key, [...spec.fonts.flatMap((f) => chars.map((ch) => ({ ch, g: glyph(ch, f) }))), ...aliasGlyphs]);
  }
  return banks.get(key);
}
const strokesInk = (strokes) => inkFrom((g) => {
  g.lineWidth = SIZE * 0.06; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const s of strokes) {
    g.beginPath();
    s.forEach(([x, y], i) => (i ? g.lineTo(x * SIZE, y * SIZE) : g.moveTo(x * SIZE, y * SIZE)));
    if (s.length === 1) g.lineTo(s[0][0] * SIZE + 0.5, s[0][1] * SIZE + 0.5);
    g.stroke();
  }
});
/** Is this drawing recognised as `target`? (case doesn't matter) */
// A step can be "lenient": true (more forgiving: the letter may rank lower and sit further behind the best match).
const LENIENT = { top: 6, close: 0.45, margin: 0.15, max: 3.5 };   // between strict and very forgiving
// `word`: the letters of the whole text. A drawing that looks most like another letter of the same word is refused
// when it is clearly that letter (well behind it). And the pairs in `never` must win outright (е/в, и/й).
// Handwritten д, у and а look alike, so near misses between letters of a long word like « здравствуйте » pass.
export async function recognise(strokes, target, lang, lenient = false, word = '') {
  const base = BANKS[lang] ?? BANKS.latin;
  const spec = lenient ? { ...base, ...(typeof lenient === 'object' ? lenient : LENIENT) } : base;   // an object: custom values (tests)
  const drawn = strokesInk(strokes);
  if (drawn.empty) return false;
  const ranked = (await bankFor(lang, target + target.toLowerCase() + target.toUpperCase()))
    .map((b) => ({ ch: b.ch, s: compare(drawn, b.g) }))
    .sort((a, b) => a.s - b.s);
  const same = (ch) => ch === target || ch.toLowerCase() === target.toLowerCase();
  const pos = ranked.findIndex((r) => same(r.ch));
  // Upper and lower case of the same letter count once in the ranking.
  const seen = new Set();
  let rank = 0;
  for (let i = 0; i <= pos; i++) { const k = ranked[i].ch.toLowerCase(); if (!seen.has(k)) { seen.add(k); rank++; } }
  // Among the closest few (and not far behind the best), or nearly as close as the best match.
  const behind = ranked[pos].s - ranked[0].s;
  const best = ranked[0].ch.toLowerCase();
  const rival = spec.never?.[target.toLowerCase()];
  if (rival && ranked.findIndex((r) => r.ch.toLowerCase() === rival) < pos) return false;
  const alike = spec.alike?.[target.toLowerCase()]?.includes(best);
  if (lenient && alike && behind <= 0.8 && ranked[pos].s <= (spec.max ?? MAX_SCORE)) return true;
  if (best !== target.toLowerCase() && word.toLowerCase().includes(best) && behind > 0.35) return false;
  return ((rank <= spec.top && behind <= (spec.close ?? Infinity)) || behind <= spec.margin) && ranked[pos].s <= (spec.max ?? MAX_SCORE);
}

/** Preview only: what a drawing was read as (closest letters, and where the expected one ranked). */
export async function explain(strokes, target, lang, lenient, word) {
  const base = BANKS[lang] ?? BANKS.latin;
  const spec = lenient ? { ...base, ...LENIENT } : base;
  const drawn = strokesInk(strokes);
  if (drawn.empty) return 'vide';
  const ranked = (await bankFor(lang, target + target.toLowerCase() + target.toUpperCase()))
    .map((b) => ({ ch: b.ch.toLowerCase(), s: compare(drawn, b.g) })).sort((a, b) => a.s - b.s);
  const top = [];
  for (const r of ranked) { if (!top.some((t) => t.ch === r.ch)) top.push(r); }
  const t = top.findIndex((r) => r.ch === target.toLowerCase());
  return `${top.slice(0, 4).map((r) => `${r.ch} ${r.s.toFixed(2)}`).join(', ')} · attendu ${target.toLowerCase()} : ${t + 1}e (${top[t].s.toFixed(2)}, limite ${spec.top}e / +${spec.close})${word.includes(top[0].ch) && top[0].ch !== target.toLowerCase() ? ' · refusé car ressemble à une autre lettre du mot' : ''}`;
}

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const steps = p.steps ?? [];
  const showFor = p.showSeconds ?? 30, againFor = p.againSeconds ?? 15, againCost = p.againRappen ?? 2;
  const secrets = (puzzle.answer?.steps ?? []).map((s) => JSON.parse(deobfuscate(s, puzzle.answer.salt)));
  const feedback = feedbackLine();

  // ---- State ----
  const draft = api.loadDraft();
  let s = draft && Number.isInteger(draft.step) ? draft : { step: 0, cells: null, cur: 0, shown: false, phase: 'intro' };
  if (api.isSolved() && !draft) s = { step: steps.length, phase: 'done' };
  // Reopening while the text was up (app closed, phone locked): carry on with the seconds of looking that were left.
  // The text still only shows under a finger, so this gives no free look.
  const resumeMs = s.phase === 'memorize' ? Math.max(0, s.leftMs ?? showFor * 1000) : 0;
  if (s.phase === 'memorize') s.phase = resumeMs >= 1000 ? 'intro' : 'write';
  let marks = [];                                           // per cell: true / false after a check
  let timer = null;
  const save = () => api.saveDraft(s.phase === 'done' ? null : s);
  const secret = () => secrets[s.step] ?? { text: '?' };
  const chars = () => [...(secret().text ?? '')].filter((c) => c.trim());
  const lang = () => steps[s.step]?.language ?? 'latin';
  const unit = () => (BANKS[lang()] ?? BANKS.latin).unit;
  function ensureCells() {
    if (!Array.isArray(s.cells) || s.cells.length !== chars().length) { s.cells = chars().map(() => []); s.cur = 0; s.picked = {}; }
  }
  // Alphabet hint (a step with "alphabetHint": true): once paid, the printed alphabet shows under the pad and a tap
  // puts that letter in the highlighted box instead of a drawing. s.picked = { boxIndex: letter }.
  const picked = (i) => s.picked?.[i] ?? null;
  const filled = (i) => !!(s.cells?.[i]?.length || picked(i));
  const unpick = (i) => { if (s.picked) delete s.picked[i]; };
  const alphabetOn = () => !!s.alphabet && s.alphabet === s.step + 1;

  // ---- DOM ----
  const stepLine = el('p', { class: 'hw__step' });
  const stage = el('div', { class: 'hw__stage' });
  const reveal = el('div', { class: 'hw__reveal', hidden: true });
  const previews = el('div', { class: 'hw__previews' });
  const pad = el('canvas', { class: 'hw__pad', 'aria-label': 'Zone de dessin : écris ici le caractère en surbrillance' });
  const padWrap = el('div', { class: 'hw__padwrap' }, pad);
  const undoBtn = el('button', { type: 'button', class: 'btn btn--outline' }, '↶ Annuler');
  const clearBtn = el('button', { type: 'button', class: 'btn btn--outline' }, 'Effacer');
  const prevBtn = el('button', { type: 'button', class: 'btn btn--outline', 'aria-label': 'Précédent' }, '‹');
  const nextBtn = el('button', { type: 'button', class: 'btn btn--outline', 'aria-label': 'Suivant' }, '›');
  const checkBtn = el('button', { type: 'button', class: 'btn btn--primary btn--block' }, 'Vérifier mon écriture');
  const againBtn = el('button', { type: 'button', class: 'btn btn--outline hw__again' });
  const mainBtn = el('button', { type: 'button', class: 'btn btn--primary btn--block' });
  const alphaKeys = el('div', { class: 'hw__alphakeys', role: 'group', 'aria-label': 'Alphabet russe' },
    ...[...'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'].map((ch) => el('button', { type: 'button', class: 'hw__alphakey', lang: 'ru', onclick: () => pickLetter(ch) }, ch)));
  const debugLine = el('p', { class: 'small hw__debug', hidden: true, style: 'font-family:monospace;font-size:11px;white-space:pre-wrap;text-align:left' });
  const alphaArea = el('div', { class: 'hw__alpha', hidden: true },
    el('p', { class: 'hw__alphahelp' }, 'Touche une lettre pour la mettre dans la case en surbrillance.'),
    alphaKeys);
  const writeArea = el('div', { class: 'hw__write' },
    previews,
    padWrap,
    el('div', { class: 'hw__tools' }, prevBtn, undoBtn, clearBtn, nextBtn),
    alphaArea,
    checkBtn,
    debugLine,
    el('div', { class: 'hw__againrow' }, againBtn));
  // Keyboard mode: a text box for the phone's Chinese keyboard.
  const typeInput = el('input', { type: 'text', class: 'hw__type', lang: 'zh-CN', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': 'Tape les caractères ici' });
  const typeCheck = el('button', { type: 'button', class: 'btn btn--primary btn--block' }, 'Vérifier');
  const againBtn2 = el('button', { type: 'button', class: 'btn btn--outline hw__again' });
  const typeArea = el('div', { class: 'hw__typearea' },
    el('p', { class: 'hw__typehelp' }, 'Tape-le avec le clavier chinois de ton téléphone : dessine chaque caractère sur le clavier (ou tape le pinyin), puis touche le bon caractère.'),
    typeInput,
    typeCheck,
    el('details', { class: 'hw__howto' },
      el('summary', {}, 'Comment taper en chinois ?'),
      el('p', {}, el('strong', {}, 'Android (Gboard): '), 'Paramètres → Système → Langues et saisie → Clavier à l’écran → Gboard → Langues → Ajouter un clavier → Chinois (simplifié) → choisis « Écriture manuscrite » (ou « Pinyin »). Puis touche 🌐 (ou maintiens la barre d’espace) pour changer.'),
      el('p', {}, el('strong', {}, 'iPhone: '), 'Réglages → Général → Clavier → Claviers → Ajouter un clavier → Chinois simplifié → Écriture manuscrite (ou Pinyin – QWERTY). Change avec 🌐.'),
      el('p', {}, el('strong', {}, 'Mac: '), 'Réglages Système → Clavier → Saisie de texte → Modifier → + → Chinois simplifié → Pinyin – simplifié (ou Écriture manuscrite, sur le trackpad). Change depuis le menu de saisie dans la barre des menus.')),
    el('div', { class: 'hw__againrow' }, againBtn2));
  // Candidates mode: draw, then tap the right character in the row of suggestions.
  const slots = el('div', { class: 'hw__slots' });
  const candRow = el('div', { class: 'hw__cands', 'aria-live': 'polite' });
  const cPad = el('canvas', { class: 'hw__pad', 'aria-label': 'Zone de dessin : dessine un caractère, puis choisis-le en dessous' });
  const cPadWrap = el('div', { class: 'hw__padwrap' }, cPad);
  const cUndo = el('button', { type: 'button', class: 'btn btn--outline' }, '↶ Annuler');
  const cClear = el('button', { type: 'button', class: 'btn btn--outline' }, 'Effacer');
  const cCheck = el('button', { type: 'button', class: 'btn btn--primary btn--block' }, 'Vérifier');
  const againBtn3 = el('button', { type: 'button', class: 'btn btn--outline hw__again' });
  const candArea = el('div', { class: 'hw__candarea' },
    slots,
    cPadWrap,
    candRow,
    el('div', { class: 'hw__tools hw__tools--two' }, cUndo, cClear),
    cCheck,
    el('div', { class: 'hw__againrow' }, againBtn3));
  // Listening mode.
  const listenStatus = el('p', { class: 'hw__listenstatus', 'aria-live': 'polite' });
  const listenOptions = el('div', { class: 'hw__listenopts' });
  const listenHelp = el('p', { class: 'hw__listenhelp' }, 'Touche 🔊 pour écouter chaque option (une autre voix), autant que tu veux. Puis touche celle que tu as entendue.');
  const listenArea = el('div', { class: 'hw__listen' }, listenStatus, listenHelp, listenOptions);
  api.setExtraHint?.({
    anytime: true,
    label: 'Voir l’alphabet russe (lettres d’imprimerie) et choisir les lettres',
    available: () => s.phase === 'write' && !!steps[s.step]?.alphabetHint && !alphabetOn(),
    run: () => { s.alphabet = s.step + 1; save(); draw(); alphaArea.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); },
  });
  container.append(el('div', { class: 'hw' }, stepLine, stage, reveal, writeArea, typeArea, candArea, listenArea, mainBtn, feedback.node));
  const isListen = () => steps[s.step]?.input === 'listen';
  let heard = null;          // the option played this time (never saved: a reload means a new clip)
  let listenArmedAt = 0, lastListenKey = null, feedbackKey = 0;
  let lastHeard = null;
  if (isListen() && (s.phase === 'listening' || s.phase === 'choose')) s.phase = 'intro';
  const optionsOf = () => (steps[s.step]?.options ?? []).map((o) => (typeof o === 'string' ? { text: o } : o));
  function playClip() {
    const opts = optionsOf().filter((o) => secret().clips?.[o.text]);
    if (!opts.length) { feedback.no('Aucun enregistrement pour cette étape.'); return; }
    const pool = opts.length > 1 ? opts.filter((o) => o.text !== lastHeard) : opts;
    heard = pool[Math.floor(Math.random() * pool.length)];
    lastHeard = heard.text;
    s.phase = 'listening';
    feedback.info('');
    draw();
    const ready = () => { if (s.phase === 'listening') { s.phase = 'choose'; draw(); } };
    const failed = () => { if (s.phase !== 'listening') return; s.phase = 'intro'; feedback.no('Le son n’a pas pu être lu. Vérifie le volume (et le mode silencieux) et touche pour réessayer.'); draw(); };
    playSound(api.asset(secret().clips[heard.text]), heard.text, ready, failed);
  }
  // Play a recording; if it can't play, fall back to the device's own Mandarin voice (if it has one).
  let soundGen = 0;
  function playSound(url, text, onEnd, onFail) {
    const gen = ++soundGen;
    let settled = false;
    const end = () => { if (!settled && gen === soundGen) { settled = true; onEnd(); } };
    const fail = () => {
      if (settled || gen !== soundGen) return;
      settled = true;
      const synth = globalThis.speechSynthesis;
      const voice = synth?.getVoices?.().find((v) => /^zh(-|_)(CN|Hans)/i.test(v.lang)) ?? synth?.getVoices?.().find((v) => /^zh/i.test(v.lang));
      if (!synth || !voice) { onFail(); return; }
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice; u.lang = voice.lang; u.rate = 0.8;
      u.onend = () => onEnd();
      u.onerror = () => onFail();
      synth.cancel();
      synth.speak(u);
    };
    const audio = new Audio(url);
    audio.addEventListener('ended', end);
    audio.addEventListener('error', fail);
    audio.play().catch(fail);
    return audio;
  }
  function drawListen() {
    listenStatus.textContent = s.phase === 'listening' ? '🔊 Écoute bien…' : 'Qu’as-tu entendu ?';
    listenHelp.hidden = s.phase !== 'choose' || !optionsOf().some((o) => o.audio);
    const shuffledOpts = [...optionsOf()].sort(() => Math.random() - 0.5);
    listenOptions.replaceChildren(...shuffledOpts.map((o) => el('div', { class: 'hw__listenrow' },
      el('button', {
        type: 'button', class: 'hw__listenopt', disabled: s.phase !== 'choose', lang: 'zh-CN', onclick: () => choose(o),
      }, el('span', { class: 'hw__listenzh' }, o.text), o.reading ? el('span', { class: 'hw__listenpy' }, o.reading) : null),
      o.audio ? el('button', {
        type: 'button', class: 'hw__listenplay', disabled: s.phase !== 'choose', 'aria-label': `Écouter ${o.reading ?? o.text}`,
        onclick: (e) => playOption(o, e.currentTarget),
      }, '🔊') : null)));
  }
  let optionAudio = null;
  function playOption(o, button) {
    optionAudio?.pause();
    button.classList.add('is-playing');
    const done = () => button.classList.remove('is-playing');
    optionAudio = playSound(api.asset(o.audio), o.text, done, done);
  }
  function choose(o) {
    optionAudio?.pause();
    if (s.phase !== 'choose' || !heard) return;
    if (o.text === heard.text) { heard = null; s.missed = false; stepDone(); return; }
    feedback.no(`Pas tout à fait : c’était ${heard.text}${heard.reading ? ` (${heard.reading}${heard.meaning ? `, « ${heard.meaning} »` : ''})` : ''}. Écoute-en une nouvelle !`);
    heard = null;
    s.missed = true;
    feedbackKey++;
    s.phase = 'intro';
    save();
    draw();
  }
  const isCandidates = () => steps[s.step]?.input === 'candidates';
  let cStrokes = [];
  let cDrawing = null;
  let cands = [];
  const cctx = cPad.getContext('2d');
  function fitCPad() {
    const w = cPadWrap.clientWidth || 280, dpr = window.devicePixelRatio || 1;
    cPad.width = Math.round(w * dpr); cPad.height = Math.round(w * dpr);
    cPad.style.height = `${w}px`;
    drawCPad();
  }
  function drawCPad() {
    const n = cPad.width;
    cctx.clearRect(0, 0, n, n);
    cctx.strokeStyle = 'rgba(184, 146, 74, .35)'; cctx.lineWidth = Math.max(1, n / 300);
    cctx.setLineDash([n / 60, n / 60]);
    cctx.beginPath();
    cctx.moveTo(n / 2, 0); cctx.lineTo(n / 2, n); cctx.moveTo(0, n / 2); cctx.lineTo(n, n / 2);
    cctx.moveTo(0, 0); cctx.lineTo(n, n); cctx.moveTo(n, 0); cctx.lineTo(0, n);
    cctx.stroke();
    cctx.setLineDash([]);
    drawStrokes(cctx, cStrokes, n, n * 0.045);
  }
  const cpt = (e) => { const r = cPad.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  cPad.addEventListener('pointerdown', (e) => {
    if (s.phase !== 'write') return;
    e.preventDefault();
    cPad.setPointerCapture(e.pointerId);
    cDrawing = [cpt(e)];
    cStrokes.push(cDrawing);
    drawCPad();
  });
  cPad.addEventListener('pointermove', (e) => {
    if (!cDrawing) return;
    const q = cpt(e), last = cDrawing[cDrawing.length - 1];
    if (Math.hypot(q[0] - last[0], q[1] - last[1]) < 0.006) return;
    cDrawing.push(q);
    drawCPad();
  });
  const cEnd = () => { if (!cDrawing) return; cDrawing = null; lookupCands(); };
  cPad.addEventListener('pointerup', cEnd);
  cPad.addEventListener('pointercancel', cEnd);
  cUndo.addEventListener('click', () => { cStrokes.pop(); drawCPad(); lookupCands(); });
  cClear.addEventListener('click', () => { cStrokes = []; drawCPad(); lookupCands(); });
  async function lookupCands() {
    if (!cStrokes.length) { ++lookupToken; cands = []; drawCands(); return; }   // a lookup still running is now stale
    const token = ++lookupToken;
    const strokes = cStrokes.map((st) => [...st]);
    const toPts = (list) => list.map((st) => st.map(([x, y]) => [Math.round(x * 256), Math.round(y * 256)]));
    try {
      // The recogniser expects textbook stroke directions. Ask three times: as drawn; with strokes that clearly go
      // the "wrong" way (upwards, or up and to the left) flipped; and also with gently rising strokes flipped (a
      // left-to-right top stroke, as in 爱). Then merge the lists, best ranks first.
      const variants = [strokes, strokes.map(canonicalStroke), strokes.map(gentleStroke)];
      const lists = await Promise.all(variants.map((v) => hanziLookup(toPts(v), DEPTH)));
      let list = [];
      for (let i = 0; i < DEPTH; i++) for (const l of lists) if (l[i] && !list.includes(l[i])) list.push(l[i]);
      // Expected characters the recogniser found further down: bring them into view.
      const best = (ch) => Math.min(...lists.map((l) => (l.includes(ch) ? l.indexOf(ch) : Infinity)));
      for (const ch of new Set(chars())) {
        if (list.indexOf(ch) >= SHOWN && best(ch) < BOOST_DEPTH) list = [...list.slice(0, 3).filter((c) => c !== ch), ch, ...list.slice(3).filter((c) => c !== ch)];
      }
      // Safety net that ignores stroke order and direction: if the drawing clearly has the shape of one of the
      // expected characters, make sure it's among the suggestions (it never appears for a drawing unlike it).
      const expected = [...new Set(chars())].filter((ch) => !list.slice(0, SHOWN).includes(ch));
      const looksLike = await Promise.all(expected.map((ch) => recognise(strokes, ch, 'zh')));
      expected.filter((_, i) => looksLike[i]).forEach((ch) => { list = [ch, ...list.filter((c) => c !== ch)]; });
      if (token !== lookupToken) return;                // a newer stroke has arrived meanwhile
      cands = list.slice(0, SHOWN);
    } catch {
      cands = [];
      feedback.info('Le lecteur de caractères n’a pas pu se charger. Vérifie ta connexion et rouvre la porte.');
    }
    drawCands();
  }
  let lookupToken = 0;
  const SHOWN = 16, DEPTH = 30, BOOST_DEPTH = 24;      // suggestions shown; recogniser depth; how deep an expected one may be
  /** Flip a stroke drawn against the usual direction: strokes never go up-left, and rarely mostly upwards. */
  function canonicalStroke(st) {
    const [x0, y0] = st[0], [x1, y1] = st[st.length - 1];
    const dx = x1 - x0, dy = y1 - y0;
    return dy < 0 && (dx < 0 || -dy > Math.abs(dx)) ? [...st].reverse() : st;
  }
  /** Also flip gently rising strokes (going right and a little up), e.g. a top stroke drawn left to right. */
  function gentleStroke(st) {
    const [x0, y0] = st[0], [x1, y1] = st[st.length - 1];
    const dx = x1 - x0, dy = y1 - y0;
    return dx > 0 && dy < 0 && -dy < dx * 0.6 ? [...st].reverse() : canonicalStroke(st);
  }
  function drawCands() {
    candRow.replaceChildren(...(cands.length
      ? cands.map((ch) => el('button', { type: 'button', class: 'hw__cand', lang: 'zh-CN', onclick: () => pick(ch) }, ch))
      : [el('span', { class: 'hw__cands-hint' }, cStrokes.length ? 'Lecture…' : 'Dessine un caractère : des suggestions apparaissent ici.')]));
  }
  function pick(ch) {
    const n = chars().length;
    s.picked = Array.isArray(s.picked) && s.picked.length === n ? s.picked : Array(n).fill('');
    s.picked[s.slot ?? 0] = ch;
    const nextEmpty = s.picked.findIndex((c) => !c);
    s.slot = nextEmpty >= 0 ? nextEmpty : Math.min(n - 1, (s.slot ?? 0) + 1);
    cStrokes = []; cands = []; ++lookupToken;
    save(); feedback.info('');
    drawCPad(); drawCands(); drawSlots();
  }
  function drawSlots() {
    const n = chars().length;
    if (!Array.isArray(s.picked) || s.picked.length !== n) s.picked = Array(n).fill('');
    s.slot = Math.min(n - 1, s.slot ?? 0);
    slots.replaceChildren(...s.picked.map((c, i) => el('button', {
      type: 'button', class: `hw__slot${i === s.slot ? ' is-current' : ''}${c ? ' is-filled' : ''}`, lang: 'zh-CN',
      'aria-label': `Caractère ${i + 1} : ${c || 'vide'}`, onclick: () => { s.slot = i; save(); drawSlots(); },
    }, c || '')));
    cCheck.disabled = s.picked.some((c) => !c);
    const paid = api.hintIsPaid?.() ?? false;
    againBtn3.textContent = `Revoir (${againFor} s) · ${paid ? `−${formatChf(againCost)}` : 'gratuit'}`;
  }
  cCheck.addEventListener('click', () => {
    if (s.phase !== 'write' || s.picked.some((c) => !c)) return;
    const given = s.picked.join('');
    const accepted = [secret().text, ...(secret().also ?? [])].map((t) => [...t].filter((c) => c.trim()).join(''));
    if (accepted.includes(given)) { s.picked = null; s.slot = 0; stepDone(); return; }
    const want = [...accepted[0]];
    const right = want.filter((c, i) => s.picked[i] === c).length;
    feedback.no(`${right} caractère${right > 1 ? 's' : ''} sur ${want.length} à la bonne place. Touche une case pour la refaire.`);
  });
  const isKeyboard = () => steps[s.step]?.input === 'keyboard';
  typeInput.addEventListener('input', () => { s.typed = typeInput.value; save(); feedback.info(''); });
  typeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); typeCheck.click(); } });
  const squash = (t) => [...String(t ?? '').normalize('NFC')].filter((c) => /[\p{L}\p{N}]/u.test(c)).join('');
  typeCheck.addEventListener('click', () => {
    if (s.phase !== 'write') return;
    const given = squash(typeInput.value);
    if (!given) { feedback.info('Tape d’abord les caractères.'); return; }
    const accepted = [secret().text, ...(secret().also ?? [])].map(squash);
    if (accepted.includes(given)) { stepDone(); return; }
    const want = [...accepted[0]], got = [...given];
    const right = want.filter((c, i) => got[i] === c).length;
    feedback.no(`${right} caractère${right > 1 ? 's' : ''} sur ${want.length} à la bonne place${got.length !== want.length ? ` (tu en as tapé ${got.length})` : ''}. Réessaie !`);
  });

  // ---- Drawing pad ----
  let drawing = null;
  function fitPad() {
    const w = padWrap.clientWidth || 280;
    const dpr = window.devicePixelRatio || 1;
    pad.width = Math.round(w * dpr); pad.height = Math.round(w * dpr);
    pad.style.height = `${w}px`;
    drawPad();
  }
  const ctx = pad.getContext('2d');
  function drawStrokes(g, strokes, size, width) {
    g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#1C3328';
    for (const st of strokes) {
      g.beginPath();
      st.forEach(([x, y], i) => (i ? g.lineTo(x * size, y * size) : g.moveTo(x * size, y * size)));
      if (st.length === 1) g.lineTo(st[0][0] * size + 0.5, st[0][1] * size + 0.5);
      g.stroke();
    }
  }
  function drawPad() {
    const n = pad.width;
    ctx.clearRect(0, 0, n, n);
    // Practice grid (米字格): border, centre lines, diagonals, all faint.
    ctx.strokeStyle = 'rgba(184, 146, 74, .35)'; ctx.lineWidth = Math.max(1, n / 300);
    ctx.setLineDash([n / 60, n / 60]);
    ctx.beginPath();
    ctx.moveTo(n / 2, 0); ctx.lineTo(n / 2, n); ctx.moveTo(0, n / 2); ctx.lineTo(n, n / 2);
    if (lang() === 'zh') { ctx.moveTo(0, 0); ctx.lineTo(n, n); ctx.moveTo(n, 0); ctx.lineTo(0, n); }
    ctx.stroke();
    ctx.setLineDash([]);
    if (s.cells?.[s.cur]) drawStrokes(ctx, s.cells[s.cur], n, n * 0.045);
    if (picked(s.cur)) drawPicked(ctx, picked(s.cur), n);
  }
  function drawPicked(g, ch, n) {
    g.save();
    g.fillStyle = '#1F3329';
    g.font = `500 ${Math.round(n * 0.55)}px Arial, Roboto, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(ch, n / 2, n / 2);
    g.restore();
  }
  function pickLetter(ch) {
    if (s.phase !== 'write' || !alphabetOn()) return;
    s.cells[s.cur] = [];
    s.picked = { ...(s.picked ?? {}), [s.cur]: ch };
    marks[s.cur] = undefined;
    if (s.cur < s.cells.length - 1) s.cur++;
    save(); drawPad(); drawPreviews(); updateButtons();
  }
  const pt = (e) => {
    const r = pad.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * 1000) / 1000, Math.round(((e.clientY - r.top) / r.height) * 1000) / 1000];
  };
  pad.addEventListener('pointerdown', (e) => {
    if (s.phase !== 'write') return;
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    drawing = [pt(e)];
    unpick(s.cur);
    s.cells[s.cur].push(drawing);
    marks[s.cur] = undefined;
    drawPad();
  });
  pad.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    const q = pt(e), last = drawing[drawing.length - 1];
    if (Math.hypot(q[0] - last[0], q[1] - last[1]) < 0.006) return;
    drawing.push(q);
    drawPad();
  });
  const endStroke = () => { if (!drawing) return; drawing = null; save(); drawPreviews(); updateButtons(); };
  pad.addEventListener('pointerup', endStroke);
  pad.addEventListener('pointercancel', endStroke);

  // ---- Previews (one small box per character, words grouped) ----
  function drawPreviews() {
    const text = [...secret().text];
    const groups = [];
    let k = 0, group = [];
    for (const c of text) {
      if (!c.trim()) { if (group.length) groups.push(group); group = []; continue; }
      group.push(k++);
    }
    if (group.length) groups.push(group);
    previews.replaceChildren(...groups.map((g) => el('div', { class: 'hw__word' }, g.map((i) => {
      const c = el('canvas', { width: 80, height: 80 });
      drawStrokes(c.getContext('2d'), s.cells[i], 80, 4.5);
      if (picked(i)) drawPicked(c.getContext('2d'), picked(i), 80);
      return el('button', {
        type: 'button', class: `hw__cell${i === s.cur ? ' is-current' : ''}${marks[i] === true ? ' is-ok' : marks[i] === false ? ' is-bad' : ''}`,
        'aria-label': `${unit()} ${i + 1}${filled(i) ? '' : ', vide'}`, onclick: () => { s.cur = i; save(); drawPad(); drawPreviews(); updateButtons(); },
      }, c);
    }))));
  }
  function updateButtons() {
    undoBtn.disabled = !filled(s.cur);
    clearBtn.disabled = !filled(s.cur);
    prevBtn.disabled = s.cur === 0;
    nextBtn.disabled = s.cur >= s.cells.length - 1;
    checkBtn.disabled = !s.cells.every((c, i) => filled(i));
    const paid = api.hintIsPaid?.() ?? false;
    againBtn.textContent = `Revoir (${againFor} s) · ${paid ? `−${formatChf(againCost)}` : 'gratuit'}`;
  }
  undoBtn.addEventListener('click', () => { if (picked(s.cur)) unpick(s.cur); else s.cells[s.cur].pop(); marks[s.cur] = undefined; save(); drawPad(); drawPreviews(); updateButtons(); });
  clearBtn.addEventListener('click', () => { s.cells[s.cur] = []; unpick(s.cur); marks[s.cur] = undefined; save(); drawPad(); drawPreviews(); updateButtons(); });
  prevBtn.addEventListener('click', () => { if (s.cur > 0) { s.cur--; save(); drawPad(); drawPreviews(); updateButtons(); } });
  nextBtn.addEventListener('click', () => { if (s.cur < s.cells.length - 1) { s.cur++; save(); drawPad(); drawPreviews(); updateButtons(); } });

  // ---- Showing the text ----
  // Screenshot guard. A web page can't block screenshots, but while the text is on screen it hides it the moment
  // the app loses focus or goes to the background (app switcher, notification shade, assistant screenshot), on a
  // three-finger touch (the swipe screenshot of many Android phones) and on the desktop screenshot keys; then
  // Maître's pop-up asks if he just tried. The countdown pauses until he closes it. The plain buttons screenshot
  // (power + volume down) can't be seen by a web page at all.
  let veiled = false;
  let caught = false;
  const veil = () => {
    if (s.phase !== 'memorize' || veiled) return;
    veiled = true;
    caught = true;
    reveal.classList.add('is-veiled');
    if (document.visibilityState === 'hidden') away.claimed = true;
  };
  const accuse = () => {
    if (!caught || document.visibilityState === 'hidden' || !container.isConnected) return;
    caught = false;
    away.claimed = false;
    const lift = () => { veiled = false; reveal.classList.remove('is-veiled'); };
    if (!away.show || document.querySelector('dialog.away')) { lift(); return; }
    away.show({ line: 'Tu n’aurais pas essayé de faire une capture d’écran, *par hasard ?*', button: 'Moi ? Jamais.', eyebrow: 'Une petite question', fact: 'Le texte est caché et le compte à rebours en pause', mood: 'w5' });
    document.querySelector('dialog.away')?.addEventListener('close', lift);
  };
  const guard = {
    blur: () => veil(),
    visibilitychange: () => (document.visibilityState === 'hidden' ? veil() : accuse()),
    focus: () => accuse(),
    keydown: (e) => { if (e.key === 'PrintScreen' || (e.metaKey && e.shiftKey) || (e.key === 's' && e.metaKey && e.shiftKey)) { veil(); accuse(); } },
    keyup: (e) => { if (e.key === 'PrintScreen') { veil(); accuse(); } },
    touchstart: (e) => { if (e.touches.length >= 3) { veil(); setTimeout(accuse, 600); } },
  };
  const onGuard = (on) => {
    for (const [name, fn] of Object.entries(guard)) {
      const target = name === 'visibilitychange' || name.startsWith('key') ? document : window;
      if (on) target.addEventListener(name, fn, { passive: true, capture: true });
      else target.removeEventListener(name, fn, { capture: true });
    }
  };

  function showText(seconds, after) {
    clearInterval(timer);
    onGuard(true);
    s.phase = 'memorize';
    s.leftMs = seconds * 1000;
    save();
    // Hold to read: the text shows only while one finger stays on the round spot (or the mouse button / Space is
    // held on it), and the countdown only runs meanwhile. A second finger hides it again. With a finger pinned to
    // the screen, a screenshot needs another hand, and the guard above still watches the other ways.
    let shownMs = 0;
    let lastTick = Date.now();
    let holds = 0;
    const count = el('span', { class: 'hw__count' }, seconds);
    const ready = el('button', { type: 'button', class: 'btn btn--outline' }, 'Je suis prête');
    const HOLD = 'Garde ton doigt ici';
    const HOLDING = 'Ne lâche pas…';
    const holdLabel = el('span', { class: 'hw__hold-label' }, 'Garde ton doigt ici');
    const hold = el('button', { type: 'button', class: 'hw__hold', 'aria-label': 'Garde ton doigt ici' },
      el('span', { class: 'hw__hold-dot', 'aria-hidden': 'true' }), holdLabel);
    const box = el('div', { class: 'hw__window' },
      el('div', { class: 'hw__secret', 'aria-hidden': 'true' }, ...[
        el('p', { class: `hw__text hw__text--${lang()}`, lang: lang(), style: (BANKS[lang()] ?? {}).show ? `font-family:${BANKS[lang()].show}` : null }, secret().text),
        secret().reading ? el('p', { class: 'hw__reading' }, secret().reading) : null].filter(Boolean)),
      el('p', { class: 'hw__covered' }, 'Caché tant que ton doigt n’est pas sur le rond'));
    reveal.replaceChildren(
      el('p', { class: 'hw__nosnap' }, 'Capture d’écran ', el('em', {}, 'strictement interdite.'), ' Maître Mélengeon surveille, et il prend des notes.'),
      el('p', { class: 'hw__eyebrow' }, 'Retiens ceci'),
      box,
      hold,
      el('p', { class: 'hw__timer' }, 'Caché dans ', count, ' s de lecture'),
      ready);
    const onHold = new Set();          // fingers / mouse on the round spot
    const elsewhere = new Set();       // any other finger on the screen
    const off = new AbortController();
    const touchHold = new Set();       // touches on the spot, tracked apart: Android Chrome may cancel the pointer of a long press
    const setHeld = () => {
      const held = (onHold.size > 0 || touchHold.size > 0 || holds > 0) && elsewhere.size === 0 && !veiled;
      reveal.classList.toggle('is-held', held);
      box.querySelector('.hw__secret').setAttribute('aria-hidden', String(!held));
      holdLabel.textContent = held ? HOLDING : HOLD;
      return held;
    };
    const opts = { capture: true, passive: true, signal: off.signal };
    window.addEventListener('pointerdown', (e) => { (hold.contains(e.target) ? onHold : elsewhere).add(e.pointerId); setHeld(); }, opts);
    for (const name of ['pointerup', 'pointercancel']) {
      window.addEventListener(name, (e) => { onHold.delete(e.pointerId); elsewhere.delete(e.pointerId); setHeld(); }, opts);
    }
    hold.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); holds = 1; setHeld(); } });
    hold.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { holds = 0; setHeld(); } });
    hold.addEventListener('blur', () => { holds = 0; setHeld(); });
    hold.addEventListener('contextmenu', (e) => e.preventDefault());
    // A long press on Android starts the browser's own long-press gesture, which cancels the pointer after a second or
    // so (the text then vanished under a still finger). Taking over the touch stops that gesture.
    hold.addEventListener('touchstart', (e) => { e.preventDefault(); for (const t of e.changedTouches) touchHold.add(t.identifier); setHeld(); }, { passive: false, signal: off.signal });
    for (const name of ['touchend', 'touchcancel']) {
      window.addEventListener(name, (e) => { for (const t of e.changedTouches) touchHold.delete(t.identifier); setHeld(); }, opts);
    }
    const finish = () => { clearInterval(timer); off.abort(); onGuard(false); s.phase = 'write'; save(); after?.(); draw(); };
    ready.addEventListener('click', finish);
    timer = setInterval(() => {
      if (!container.isConnected) { clearInterval(timer); off.abort(); onGuard(false); return; }
      const now = Date.now();
      const step = Math.min(1000, now - lastTick);
      lastTick = now;
      if (!setHeld()) return;                              // the countdown only runs while the text is visible
      shownMs += step;
      const left = Math.max(0, seconds - Math.floor(shownMs / 1000));
      count.textContent = left;
      if (s.leftMs - (seconds * 1000 - shownMs) >= 1000) { s.leftMs = seconds * 1000 - shownMs; save(); }
      if (left <= 0) finish();
    }, 200);
    draw();
  }
  const showAgain = () => {
    if (s.phase !== 'write') return;
    api.useHint?.(againCost);
    showText(againFor);
  };
  againBtn.addEventListener('click', showAgain);
  againBtn2.addEventListener('click', showAgain);
  againBtn3.addEventListener('click', showAgain);

  // ---- Checking ----
  checkBtn.addEventListener('click', () => {
    if (s.phase !== 'write' || !s.cells.every((c, i) => filled(i))) return;
    checkBtn.disabled = true;
    feedback.info('Lecture de ton écriture…');
    setTimeout(async () => {                                 // let the message paint before the work
      marks = await Promise.all(chars().map((ch, i) => (picked(i) ? picked(i) === ch.toLowerCase()
        : recognise(s.cells[i], ch, lang(), !!steps[s.step]?.lenient, chars().join('')))));
      const bad = marks.filter((m) => !m).length;
      if (bad && /[?&]preview=/.test(location.search)) {
        const why = await Promise.all(chars().map((ch, i) => (marks[i] || picked(i) ? null
          : explain(s.cells[i], ch, lang(), !!steps[s.step]?.lenient, chars().join('').toLowerCase()).then((t) => `case ${i + 1} : ${t}`))));
        debugLine.textContent = `Aperçu · lu comme → ${why.filter(Boolean).join(' | ')}`;
        debugLine.hidden = false;
      } else debugLine.hidden = true;
      drawPreviews();
      updateButtons();
      if (bad) {
        feedback.no(`${bad} ${unit()}${bad > 1 ? 's' : ''} pas encore reconnu${unit() === 'lettre' ? 'e' : ''}${bad > 1 ? 's' : ''} (en rouge). Réécris-${bad > 1 ? 'les' : unit() === 'lettre' ? 'la' : 'le'} et vérifie encore.`);
        return;
      }
      stepDone();
    }, 30);
  });

  function stepDone() {
    s.step++;
    s.cells = null;
    s.picked = {};
    s.typed = '';
    typeInput.value = '';
    marks = [];
    if (s.step >= steps.length) {
      s.phase = 'done';
      save();
      feedback.ok(steps[steps.length - 1]?.input === 'listen' ? 'Bien entendu. Magnifique !' : 'Magnifiquement écrit !');
      draw();
      setTimeout(() => api.onSolved(), 900);
    } else {
      s.phase = 'intro';
      save();
      feedback.ok(`${steps[s.step - 1].title ?? 'Étape'} : réussi ! Place à la suivante.`);
      draw();
    }
  }

  mainBtn.addEventListener('click', () => {
    if (s.phase === 'intro' && isListen()) {
      if (performance.now() < listenArmedAt) return;   // a leftover tap from the previous screen: ignore it
      playClip();
    }
    else if (s.phase === 'intro') { ensureCells(); s.shown = true; showText(showFor); }
    else if (s.phase === 'done') { s = { step: 0, cells: null, cur: 0, phase: 'intro' }; marks = []; feedback.info(''); save(); draw(); }
  });

  // ---- Render ----
  function draw() {
    const st = steps[s.step];
    // Step tabs (Russian · Mandarin · Listening): done ones ticked, the current one forest.
    stepLine.replaceChildren(...steps.map((x, i) => el('span', {
      class: `hw__tab${s.phase === 'done' || i < s.step ? ' is-done' : i === s.step ? ' is-current' : ''}`, 'aria-current': i === s.step && s.phase !== 'done' ? 'step' : null,
    }, el('span', { class: 'hw__tabnum', 'aria-hidden': 'true' }, s.phase === 'done' || i < s.step ? '✓' : String(i + 1)), x.title ?? `Étape ${i + 1}`)));
    stepLine.setAttribute('aria-label', s.phase === 'done' ? 'Terminé' : `Étape ${s.step + 1} sur ${steps.length}${st?.title ? ` : ${st.title}` : ''}`);
    stage.hidden = s.phase !== 'intro';
    if (s.phase === 'intro' && isListen()) {
      stage.replaceChildren(
        el('p', {}, 'Touche « Écouter » pour entendre une courte phrase en mandarin, une seule fois. Puis choisis ce qui a été dit.'),
        el('p', { class: 'small' }, 'Active le son. Pas de réécoute, mais tu peux écouter chaque option avant de choisir. Si tu te trompes, tu entendras une nouvelle phrase.'));
    } else if (s.phase === 'intro') {
      stage.replaceChildren(
        el('p', {}, isCandidates()
          ? `Tu verras un court texte pendant ${showFor} secondes. Retiens-le, puis dessine chaque caractère : des suggestions apparaissent, et tu touches la bonne.`
          : isKeyboard()
          ? `Tu verras un court texte pendant ${showFor} secondes. Retiens-le, puis tape-le avec le clavier chinois de ton téléphone.`
          : `Tu verras un court texte pendant ${showFor} secondes. Retiens-le, puis écris-le à la main, ${unit() === 'lettre' ? 'une' : 'un'} ${unit()} à la fois.`),
        el('p', { class: 'small' }, isCandidates()
          ? `L’ordre des traits compte peu : les suggestions se mettent à jour après chaque trait. Besoin de revoir ? Ça coûte ${formatChf(againCost)}.`
          : isKeyboard()
          ? `Dessine chaque caractère sur la zone d’écriture du clavier (ou tape le pinyin) et touche le bon. Besoin de revoir ? Ça coûte ${formatChf(againCost)}.`
          : `Dessine avec ton doigt. L’ordre des traits ne compte pas, seule la forme${lang() === 'ru' ? ' (cursives ou capitales, les deux marchent)' : ''}. Besoin de revoir ? Ça coûte ${formatChf(againCost)}.`));
    }
    reveal.hidden = s.phase !== 'memorize';
    writeArea.hidden = s.phase !== 'write' || isKeyboard() || isCandidates();
    alphaArea.hidden = !alphabetOn();
    api.refreshHints?.();
    typeArea.hidden = s.phase !== 'write' || !isKeyboard();
    candArea.hidden = s.phase !== 'write' || !isCandidates();
    listenArea.hidden = !isListen() || !(s.phase === 'listening' || s.phase === 'choose');
    if (!listenArea.hidden) drawListen();
    mainBtn.hidden = !(s.phase === 'intro' || s.phase === 'done');
    mainBtn.textContent = s.phase === 'done' ? 'Rejouer pour le plaisir'
      : isListen() ? (s.missed ? '🔊 En écouter une nouvelle' : '🔊 Écouter') : 'Montre-moi le texte';
    // The Listen button only works a moment after it appears, so a tap meant for the previous button can't start it.
    const listenKey = isListen() && s.phase === 'intro' ? `${s.step}:${s.missed ? 'again' : 'first'}:${feedbackKey}` : null;
    if (listenKey && listenKey !== lastListenKey) listenArmedAt = performance.now() + 1000;
    lastListenKey = listenKey;
    if (s.phase === 'write' && isCandidates()) {
      fitCPad(); drawSlots(); drawCands();
      hanziLookup([], 1).catch(() => {});              // start loading the reader early
    } else if (s.phase === 'write' && isKeyboard()) {
      typeInput.value = s.typed ?? '';
      const paid = api.hintIsPaid?.() ?? false;
      againBtn2.textContent = `Revoir (${againFor} s) · ${paid ? `−${formatChf(againCost)}` : 'gratuit'}`;
    } else if (s.phase === 'write') { ensureCells(); fitPad(); drawPreviews(); updateButtons(); }
  }
  new ResizeObserver(() => { if (s.phase === 'write' && !isKeyboard() && !isCandidates()) fitPad(); }).observe(padWrap);
  new ResizeObserver(() => { if (s.phase === 'write' && isCandidates()) fitCPad(); }).observe(cPadWrap);
  api.refreshHints?.();
  draw();
  if (resumeMs >= 1000) showText(Math.ceil(resumeMs / 1000));
  if (api.isSolved() && s.phase === 'done') feedback.info('Déjà résolue. Tu peux réécrire pour le plaisir.');
}

export function encodeAnswer(puzzle, entry, salt) {
  const steps = puzzle.payload?.steps ?? [];
  if (!Array.isArray(entry.steps) || entry.steps.length !== steps.length) throw new Error(`needs "steps": one { "text": … } per step (${steps.length})`);
  return { salt, steps: entry.steps.map((st, i) => {
    const v = typeof st === 'string' ? { text: st } : st;
    if (steps[i]?.input === 'listen') {
      if (!v?.clips || typeof v.clips !== 'object') throw new Error(`step ${i + 1} (listen) needs "clips": { "<option text>": "file.m4a" }`);
      return obfuscate(JSON.stringify({ clips: v.clips }), salt);
    }
    if (!v?.text?.trim()) throw new Error(`step ${i + 1} has no "text"`);
    return obfuscate(JSON.stringify({ text: v.text, reading: v.reading ?? null, also: v.also ?? [] }), salt);
  }) };
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const errors = [];
  if (!Array.isArray(p.steps) || !p.steps.length) errors.push('payload.steps needs at least one step');
  (p.steps ?? []).forEach((st, i) => { if (st.language && !BANKS[st.language]) errors.push(`step ${i + 1}: language must be one of ${Object.keys(BANKS).join(', ')}`); });
  return errors;
}

