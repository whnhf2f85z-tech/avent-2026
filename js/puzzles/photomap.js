// Photo map guess: "Where was this photo taken?" He drops a pin on a real OpenStreetMap map (streets and names, zoomable);
// within the radius solves it. Unlimited tries; a miss only says "not there". How far the last pin was (a rough band,
// never the exact distance) is a paid hint, once per wrong pin.
// payload: {
//   "image": "photo.jpg",
//   "question": "Where was this taken?",           // optional
//   "radiusKm": 3,
//   "start": { "lat": 46.8, "lon": 8.2, "zoom": 3 } // optional first view of the map (default: Europe)
// }
// answers.private.json: { "location": [46.948, 7.447] }   (lat, lon: right-click "What's here?" in Google Maps)

import { el } from '../ui.js';
import { deobfuscate, obfuscate } from '../answers.js';
import { feedbackLine, zoomableImage } from './common.js';
import { distanceKm, loadLeaflet } from './cities.js';

// Standard OpenStreetMap tiles: free, no key, attribution required (fine for one player's light use).
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '© contributeurs <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** Rough distance band for a miss: enough to steer, never enough to triangulate. */
export function band(km) {
  if (km > 1000) return 'Très loin : pas même la bonne partie du monde.';
  if (km > 200) return 'Loin : tu es dans la mauvaise région.';
  if (km > 50) return 'Ça se réchauffe…';
  if (km > 10) return 'Tout près ! Tu es dans le coin.';
  return 'Très proche ! Encore un peu plus précis.';
}

export function render(container, puzzle, api) {
  const p = puzzle.payload ?? {};
  const radius = p.radiusKm ?? 3;
  const secret = puzzle.answer?.at ? JSON.parse(deobfuscate(puzzle.answer.at, puzzle.answer.salt)) : null;
  const target = secret ? { lat: secret[0], lon: secret[1] } : null;
  const feedback = feedbackLine();
  const mapBox = el('div', { class: 'photomap__map' }, el('p', { class: 'cities__loading' }, 'Chargement de la carte…'));
  const checkBtn = el('button', { type: 'button', class: 'btn btn--primary btn--block', disabled: true }, 'Vérifier mon épingle');
  const draft = api.loadDraft();
  let pin = draft?.pin ?? null;
  let lastMiss = draft?.lastMiss ?? null;      // km from the spot of the last wrong pin that was checked
  let missShown = !!draft?.missShown;          // its distance was already bought
  let solved = api.isSolved();
  const save = () => api.saveDraft({ pin, lastMiss, missShown });
  // Paid hint, once per wrong pin: a rough idea of how far that pin was.
  api.setExtraHint?.({
    anytime: true,
    label: 'À quelle distance était ma dernière épingle ?',
    available: () => !solved && lastMiss != null && !missShown,
    run: () => { missShown = true; save(); feedback.info(`Ta dernière épingle : ${band(lastMiss)}`); },
  });

  container.append(el('div', { class: 'photomap' },
    p.question ? el('p', { class: 'puzzle__question' }, p.question) : null,
    zoomableImage(api.asset(p.image), 'La photo à situer', 'photomap__photo'),
    el('p', { class: 'small photomap__help' }, `Touche la photo pour l’agrandir. Puis zoome sur la carte et place ton épingle : elle doit être à moins de ${radius < 1 ? `${Math.round(radius * 1000)} m` : `${String(radius).replace('.', ',')} km`} de l’endroit.`),
    mapBox,
    checkBtn,
    feedback.node));

  loadLeaflet().then((L) => {
    if (!mapBox.isConnected) return;
    mapBox.replaceChildren();
    const start = p.start ?? { lat: 48, lon: 10, zoom: 3 };
    const map = L.map(mapBox, { minZoom: 2, maxZoom: 18, worldCopyJump: true, zoomSnap: 0.5, wheelPxPerZoomLevel: 20, wheelDebounceTime: 15 }).setView([start.lat, start.lon], start.zoom);
    // The map's box can change size after it's drawn (the card layout settles, the phone rotates): redraw the tiles.
    if (window.ResizeObserver) new ResizeObserver(() => map.invalidateSize()).observe(mapBox);
    L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(map);
    map.attributionControl.setPrefix(false);
    mapBox.leafletMap = map;   // handy for debugging
    const pinStyle = { radius: 9, color: '#faf7f0', weight: 2, fillColor: '#722633', fillOpacity: 1 };
    let marker = null;
    const setPin = (latlng) => {
      pin = { lat: latlng.lat, lon: ((latlng.lng + 540) % 360) - 180 };
      marker ??= L.circleMarker(latlng, pinStyle).addTo(map);
      marker.setLatLng(latlng);
      checkBtn.disabled = solved;
      save();
    };
    if (pin) setPin(L.latLng(pin.lat, pin.lon));
    map.on('click', (e) => { if (!solved) setPin(e.latlng); });

    const showTruth = () => {
      L.circle([target.lat, target.lon], { radius: radius * 1000, color: '#b8955a', weight: 1, fillColor: '#b8955a', fillOpacity: 0.15, interactive: false }).addTo(map);
      L.circleMarker([target.lat, target.lon], { radius: 8, color: '#213229', weight: 2, fillColor: '#d6b77c', fillOpacity: 1 }).addTo(map);
    };
    if (solved && target) { showTruth(); map.setView([target.lat, target.lon], 12); }

    checkBtn.addEventListener('click', () => {
      if (!pin || !target || solved) return;
      const km = distanceKm(pin, target);
      if (km <= radius) {
        solved = true;
        checkBtn.disabled = true;
        showTruth();
        map.flyTo([target.lat, target.lon], 13, { duration: 1.2 });
        feedback.ok(`Trouvé ! Ton épingle est à ${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1).replace('.', ',')} km`} de l’endroit.`);
        api.saveDraft(null);
        setTimeout(() => api.onSolved(), 1500);
      } else {
        lastMiss = km; missShown = false; save();
        feedback.no('Ce n’est pas là. Réessaie, il n’y a aucune pénalité.');
        api.refreshHints?.();
      }
    });
  }).catch(() => {
    mapBox.replaceChildren(el('p', { class: 'cities__loading' }, 'La carte a besoin d’internet. Connecte-toi et rouvre cette porte.'));
  });

  if (solved) feedback.info('Déjà résolue. L’endroit est marqué en or.');
}

export function encodeAnswer(puzzle, entry, salt) {
  const loc = entry.location ?? (entry.lat != null ? [entry.lat, entry.lon] : null);
  if (!Array.isArray(loc) || loc.length !== 2 || !(Math.abs(loc[0]) <= 90) || !(Math.abs(loc[1]) <= 180)) {
    throw new Error('needs "location": [latitude, longitude]');
  }
  return { salt, at: obfuscate(JSON.stringify(loc.map(Number)), salt) };
}

export function validate(puzzle) {
  const p = puzzle.payload ?? {};
  const errors = [];
  if (!p.image) errors.push('payload.image is missing');
  if (p.radiusKm != null && !(p.radiusKm > 0)) errors.push('"radiusKm" must be a positive number');
  return errors;
}
