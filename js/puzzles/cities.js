// Geography: pin cities on a blank world map. A round is N random cities from the pool; each must be
// pinned within the radius before its timer runs out. Enough hits wins; too many misses ends the round
// and a new set of cities is drawn. Solved by playing; no hidden answer.
// payload: {
//   "cities": [{ "name": "Lima", "country": "Peru", "lat": -12.046, "lon": -77.043 }, …],   // the pool
//   "perRound": 10,       // cities per round
//   "toWin": 8,           // hits needed
//   "radiusKm": 300,      // a pin counts if it is this close…
//   "sameCountry": true,  // …and (optional) inside the same country as the city
//   "seconds": 30         // per city
// }
// A hint { "unlock": "country" } shows each city's country from then on.
// Map: Leaflet + Natural Earth borders (via CDN), no labels.

import { el } from '../ui.js';
import { feedbackLine, shuffled } from './common.js';

const LEAFLET_JS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
const LEAFLET_CSS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
const TOPOJSON_JS = 'https://cdn.jsdelivr.net/npm/topojson-client@3/dist/topojson-client.min.js';
const WORLD_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json';
const WORLD_BOUNDS = [[-56, -168], [76, 190]];

/** Great-circle distance in km. */
export function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const loaded = new Map();
function loadOnce(url, make) {
  if (!loaded.has(url)) loaded.set(url, new Promise((resolve, reject) => {
    const node = make();
    node.onload = resolve;
    node.onerror = () => { loaded.delete(url); reject(new Error(`Could not load ${url}`)); };
    document.head.append(node);
  }));
  return loaded.get(url);
}
/**
 * Countries crossing the date line (Russia, Fiji…) would be drawn with a band across the whole map.
 * Unwrap each ring so its longitudes are continuous, and drop Antarctica (no cities there).
 */
function fixDateLine(world) {
  const unwrap = (ring) => {
    let shift = 0;
    return ring.map(([lon, lat], i) => {
      if (i > 0) {
        const prev = ring[i - 1][0];
        if (lon - prev > 180) shift -= 360;
        else if (prev - lon > 180) shift += 360;
      }
      return [lon + shift, lat];
    });
  };
  world.features = world.features.filter((f) => f.id !== '010' && f.properties?.name !== 'Antarctica');
  for (const f of world.features) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === 'Polygon') g.coordinates = g.coordinates.map(unwrap);
    if (g.type === 'MultiPolygon') g.coordinates = g.coordinates.map((poly) => poly.map(unwrap));
  }
  return world;
}

// ---- Which country is a point in? (point-in-polygon on the map's own borders) ----

function ringContains(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const polygonsOf = (f) => (f.geometry?.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry?.coordinates ?? []);

function indexWorld(world) {
  for (const f of world.features) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const poly of polygonsOf(f)) for (const [x, y] of poly[0]) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    f.box = [minX, minY, maxX, maxY];
  }
  return world;
}

/** The country feature containing the point, or null (sea). */
export function featureAt(world, lat, lon) {
  for (const f of world.features) {
    const [minX, minY, maxX, maxY] = f.box;
    if (lat < minY || lat > maxY) continue;
    for (const x of [lon, lon + 360, lon - 360]) {     // unwrapped date-line countries reach past ±180
      if (x < minX || x > maxX) continue;
      if (polygonsOf(f).some((poly) => ringContains(poly[0], x, lat) && !poly.slice(1).some((hole) => ringContains(hole, x, lat)))) return f;
    }
  }
  return null;
}

/** Nearest country within maxKm of the point (for coastal cities and pins just off the coast). */
function nearestFeature(world, lat, lon, maxKm) {
  let best = null;
  let bestKm = maxKm;
  const pad = maxKm / 80 + 1;
  for (const f of world.features) {
    const [minX, minY, maxX, maxY] = f.box;
    if (lat < minY - pad || lat > maxY + pad) continue;
    for (const poly of polygonsOf(f)) for (const [x, y] of poly[0]) {
      const km = distanceKm({ lat, lon }, { lat: y, lon: x });
      if (km < bestKm) { bestKm = km; best = f; }
    }
  }
  return best;
}

// Territories the map draws separately but the game counts as part of a country.
const SAME_AS = { 'Hong Kong': 'China', Macao: 'China', Macau: 'China' };
const countryKey = (f) => (f ? SAME_AS[f.properties?.name] ?? f.properties?.name ?? f.id : null);

export const countryOf = (world, lat, lon, toleranceKm) =>
  featureAt(world, lat, lon) ?? (toleranceKm ? nearestFeature(world, lat, lon, toleranceKm) : null);

let worldPromise = null;
/** Leaflet itself (script + styles), loaded once from the CDN. */
export function loadLeaflet() {
  return Promise.all([
    loadOnce(LEAFLET_CSS, () => Object.assign(document.createElement('link'), { rel: 'stylesheet', href: LEAFLET_CSS })),
    loadOnce(LEAFLET_JS, () => Object.assign(document.createElement('script'), { src: LEAFLET_JS })),
  ]).then(() => window.L);
}

export function loadWorld() {
  worldPromise ??= Promise.all([
    loadOnce(LEAFLET_CSS, () => Object.assign(document.createElement('link'), { rel: 'stylesheet', href: LEAFLET_CSS })),
    loadOnce(LEAFLET_JS, () => Object.assign(document.createElement('script'), { src: LEAFLET_JS })),
    loadOnce(TOPOJSON_JS, () => Object.assign(document.createElement('script'), { src: TOPOJSON_JS })),
  ]).then(() => fetch(WORLD_URL))
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((topo) => indexWorld(fixDateLine(window.topojson.feature(topo, topo.objects.countries))))
    .catch((err) => { worldPromise = null; throw err; });
  return worldPromise;
}

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const pool = p.cities ?? [];
  const perRound = Math.min(p.perRound ?? 10, pool.length);
  const toWin = Math.min(p.toWin ?? 8, perRound);
  const radius = p.radiusKm ?? 100;
  const sameCountry = !!p.sameCountry;
  let world = null;
  const seconds = p.seconds ?? 30;
  const allowedMisses = perRound - toWin;
  const feedback = feedbackLine();

  // ---- State (persisted so a reload can't be used to skip a hard city) ----
  let s = api.loadDraft();
  const validDraft = s && Array.isArray(s.cities) && s.cities.length === perRound && s.cities.every((i) => pool[i]);
  if (!validDraft) s = null;

  const newRound = (round = 1) => ({
    cities: shuffled([...pool.keys()]).slice(0, perRound), i: 0, hits: 0, misses: 0, round, phase: 'ready', results: [],
  });
  if (!s) s = api.isSolved() ? { ...newRound(), phase: 'won' } : newRound();
  const save = () => api.saveDraft(s.phase === 'won' ? null : s);

  // A city that was on screen when the app was closed counts as a miss.
  let resumedMiss = false;
  if (s.phase === 'guess') { recordResult(null); resumedMiss = true; }

  // ---- DOM ----
  const cityName = el('span', { class: 'cities__name' });
  const countryName = el('span', { class: 'cities__country' });
  const score = el('p', { class: 'cities__score' });
  const timerFill = el('span', { class: 'cities__timer-fill' });
  const timerText = el('span', { class: 'cities__timer-text' });
  const mapBox = el('div', { class: 'cities__map' }, el('p', { class: 'cities__loading' }, 'Chargement de la carte…'));
  const overlay = el('div', { class: 'cities__overlay' });
  const mainBtn = el('button', { type: 'button', class: 'btn btn--primary btn--block cities__main' });
  const resultLine = el('p', { class: 'cities__result', 'aria-live': 'polite' });

  const wrap = el('div', { class: 'cities' },
    el('div', { class: 'cities__prompt' }, el('span', { class: 'cities__where' }, 'Où est'), cityName, countryName),
    el('div', { class: 'cities__bar' }, score, el('div', { class: 'cities__timer' }, timerFill), timerText),
    el('div', { class: 'cities__stage' }, mapBox, overlay),
    resultLine,
    mainBtn,
    feedback.node);
  container.append(wrap);

  let map = null;
  let L = null;
  let layers = null;
  let guess = null;
  let deadline = 0;
  let ticker = null;

  const city = () => pool[s.cities[s.i]];

  function recordResult(pin) {
    const target = pool[s.cities[s.i]];
    const km = pin ? Math.round(distanceKm(pin, target)) : null;
    let wrongCountry = false;
    if (pin && sameCountry && world && km <= radius) {
      const home = countryKey(countryOf(world, target.lat, target.lon, 60));   // coastal cities may sit just offshore
      wrongCountry = !home || countryKey(countryOf(world, pin.lat, pin.lon, 8)) !== home;
    }
    const hit = km != null && km <= radius && !wrongCountry;
    s.results.push({ city: s.cities[s.i], km, hit, wrongCountry });
    if (hit) s.hits++; else s.misses++;
    s.phase = s.hits >= toWin ? 'won' : s.misses > allowedMisses ? 'lost' : 'result';
    save();
    return { target, km, hit, wrongCountry };
  }

  // ---- Map ----
  loadWorld().then((w) => {
    world = w;
    if (!wrap.isConnected) return;
    L = window.L;
    mapBox.replaceChildren();
    map = L.map(mapBox, {
      renderer: L.canvas({ padding: 0.5 }), minZoom: 1, maxZoom: 7, zoomSnap: 0.25,
      // Faster trackpad / mouse-wheel zoom (Leaflet's default needs a lot of scrolling per level).
      wheelPxPerZoomLevel: 20, wheelDebounceTime: 15,
      maxBounds: [[-80, -220], [88, 220]], maxBoundsViscosity: 0.7, attributionControl: true, worldCopyJump: false,
    });
    if (window.ResizeObserver) new ResizeObserver(() => map?.invalidateSize()).observe(mapBox);
    map.attributionControl.setPrefix(false).addAttribution('Frontières : Natural Earth');
    L.geoJSON(world, {
      interactive: false,
      style: { color: '#B8924A', weight: 0.6, fillColor: '#35594A', fillOpacity: 1 },
    }).addTo(map);
    layers = L.layerGroup().addTo(map);
    mapBox.leafletMap = map;   // handy for debugging in the console
    resetView();
    map.on('click', (e) => {
      if (s.phase !== 'guess') return;
      const pin = { lat: e.latlng.lat, lon: ((e.latlng.lng + 540) % 360) - 180 };
      guess = pin;
      layers.clearLayers();
      L.circleMarker(e.latlng, { radius: 8, color: '#1C3328', weight: 2, fillColor: '#E8C878', fillOpacity: 1 }).addTo(layers);
      mainBtn.disabled = false;
    });
    draw();
  }).catch(() => {
    mapBox.replaceChildren(el('p', { class: 'cities__loading' }, 'La carte a besoin d’internet. Connecte-toi et rouvre cette porte.'));
  });

  function resetView() {
    if (!map) return;
    map.invalidateSize();
    map.fitBounds(WORLD_BOUNDS, { animate: false });
  }

  // ---- Flow ----
  function startCity() {
    guess = null;
    layers?.clearLayers();
    resetView();
    s.phase = 'guess';
    save();
    deadline = Date.now() + seconds * 1000;
    timerFill.style.width = '100%';
    timerText.textContent = `${seconds} s`;
    clearInterval(ticker);
    ticker = setInterval(tick, 100);
    feedback.info('');
    resultLine.textContent = '';
    draw();
  }

  function tick() {
    if (!wrap.isConnected) { clearInterval(ticker); return; }
    const left = Math.max(0, deadline - Date.now());
    timerFill.style.width = `${(left / (seconds * 1000)) * 100}%`;
    timerText.textContent = `${Math.ceil(left / 1000)} s`;
    wrap.classList.toggle('is-hurry', left < 8000);
    if (left <= 0) submit(true);
  }

  function submit(timedOut = false) {
    if (s.phase !== 'guess') return;
    clearInterval(ticker);
    const { target, km, hit, wrongCountry } = recordResult(guess);
    if (map) {
      const truth = L.latLng(target.lat, target.lon);
      L.circle(truth, { radius: radius * 1000, color: '#E8C878', weight: 1, fillColor: '#E8C878', fillOpacity: 0.12, interactive: false }).addTo(layers);
      L.circleMarker(truth, { radius: 7, color: '#1C3328', weight: 2, fillColor: '#7FC49B', fillOpacity: 1 }).addTo(layers);
      if (guess) {
        const g = L.latLng(guess.lat, guess.lon);
        L.polyline([g, truth], { color: '#E8C878', weight: 1.5, dashArray: '4 5' }).addTo(layers);
        map.fitBounds(L.latLngBounds([g, truth]).pad(0.6), { maxZoom: 5 });
      } else {
        map.setView(truth, 4);
      }
    }
    const name = `${target.name}${target.country ? `, ${target.country}` : ''}`;
    resultLine.className = `cities__result ${hit ? 'is-hit' : 'is-miss'}`;
    resultLine.textContent = hit
      ? `✓ À ${km} km de ${name}${sameCountry ? ', dans le bon pays' : ''}. Bien visé !`
      : wrongCountry
        ? `✗ À ${km} km de ${name}, mais ton épingle n’est pas dans le bon pays. Si près !`
        : km == null
        ? `✗ ${timedOut ? 'Temps écoulé !' : 'Pas d’épingle.'} ${name} est marquée en or.`
        : `✗ À ${km.toLocaleString('fr-CH')} km de ${name}. Il fallait être à moins de ${radius} km.`;
    if (s.phase === 'won') finishWin();
    draw();
  }

  function finishWin() {
    feedback.ok(`${s.hits} villes trouvées. Tu es un vrai globe-trotter !`);
    setTimeout(() => api.onSolved(), 1400);
  }

  function next() {
    if (s.phase === 'result') { s.i++; startCity(); return; }
    if (s.phase === 'lost') { Object.assign(s, newRound(s.round + 1)); startCity(); return; }
    if (s.phase === 'ready') { startCity(); return; }
    if (s.phase === 'guess') { submit(); return; }
    if (s.phase === 'won') { Object.assign(s, newRound()); startCity(); }
  }
  mainBtn.addEventListener('click', next);

  function draw() {
    const c = city();
    const showCountry = api.isUnlocked?.('country');
    const playing = s.phase === 'guess' || s.phase === 'result';
    cityName.textContent = s.phase === 'ready' || !c ? '…' : `${c.name}?`;
    countryName.textContent = showCountry && c && s.phase !== 'ready' ? c.country ?? '' : '';
    score.textContent = `${s.round > 1 ? `Manche ${s.round} · ` : ''}Ville ${Math.min(s.i + 1, perRound)} sur ${perRound} · ${s.hits} ✓ · ${s.misses} ✗`;
    if (s.phase !== 'guess') { timerFill.style.width = '0%'; timerText.textContent = ''; wrap.classList.remove('is-hurry'); }

    overlay.hidden = s.phase !== 'ready';
    overlay.replaceChildren(
      el('p', { class: 'cities__rules' },
        `${perRound} villes, ${seconds} secondes chacune. Place chacune à moins de ${radius} km${sameCountry ? ', dans le bon pays' : ''}. `,
        `Trouves-en ${toWin} sur ${perRound} pour ouvrir la porte. Trop d’erreurs, et une nouvelle série de villes est tirée.`),
      el('p', { class: 'small' }, 'Pince ou utilise + / − pour zoomer, touche pour placer ton épingle, puis confirme.'));

    mainBtn.disabled = s.phase === 'guess' && !guess;
    mainBtn.textContent = {
      ready: 'Commencer',
      guess: 'Confirmer mon épingle',
      result: 'Ville suivante',
      lost: 'Réessayer avec de nouvelles villes',
      won: 'Rejouer pour le plaisir',
    }[s.phase];
    if (s.phase === 'lost') {
      feedback.no(`${s.misses} erreurs : cette manche est terminée. Une nouvelle série de villes t’attend.`);
    }
    wrap.classList.toggle('is-playing', playing);
  }

  // Revealing the country hint mid-city updates the prompt straight away.
  api.onUnlock?.('country', draw);

  if (resumedMiss) resultLine.textContent = '✗ Le temps de cette ville s’est écoulé pendant ton absence.';
  if (s.phase === 'won' && api.isSolved()) feedback.info('Déjà résolue. Tu peux rejouer pour le plaisir.');
  draw();
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const errors = [];
  const cities = p.cities ?? [];
  const perRound = p.perRound ?? 10;
  if (cities.length < perRound) errors.push(`needs at least ${perRound} cities (has ${cities.length})`);
  cities.forEach((c, i) => {
    if (!c.name) errors.push(`city ${i + 1}: "name" is missing`);
    if (!(Math.abs(c.lat) <= 90) || !(Math.abs(c.lon) <= 180)) errors.push(`city ${i + 1} (${c.name}): lat/lon out of range`);
  });
  if ((p.toWin ?? 8) > perRound) errors.push('"toWin" cannot be larger than "perRound"');
  return errors;
}
