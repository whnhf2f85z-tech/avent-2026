// Our wrapper around the library's demo worker: same messages, plus an id so answers match their request.
// If the recogniser crashes, it says so (`failed`), so the page can start a fresh worker.
onmessage = (e) => {
  if ('wasm_uri' in e.data) {
    importScripts('hanzi_lookup.js');
    wasm_bindgen(e.data.wasm_uri).then(() => postMessage({ what: 'loaded' }));
  } else if ('strokes' in e.data) {
    try {
      const matches = JSON.parse(wasm_bindgen.lookup(e.data.strokes, e.data.limit));
      postMessage({ what: 'lookup', id: e.data.id, matches });
    } catch {
      postMessage({ what: 'lookup', id: e.data.id, matches: [], failed: true });
    }
  }
};
