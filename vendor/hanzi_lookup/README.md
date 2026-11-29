# hanzi_lookup (vendored)

Chinese handwriting recognition in WebAssembly, by Gábor Ugray: https://github.com/gugray/hanzi_lookup
Files copied unchanged from `web_demo/` (master, 2019): `hanzi_lookup.js`, `hanzi_lookup_bg.wasm`, `worker.js`.
`hl-worker.js` is our small wrapper of `worker.js` (adds a request id).

- Library: GNU LGPL v3 (`LICENSE`).
- Stroke data (Make Me a Hanzi, from Arphic fonts): Arphic Public License (`LICENSE-APL`).

Used by `js/puzzles/handwriting.js` (steps with `"input": "candidates"`).
