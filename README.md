# Sonic Map Pocket

A phone app for mapping which songs transition well into which. Everything runs in the browser and your data stays on your phone. Nothing about your library is stored in this repository.

Open it, choose `library.json` once, import your song maps, and add transitions. "Save a backup" gives you a `sonicmap.json` that also opens in the Mac version of Sonic Map.

## Files
- `index.html`, `app.css`, `core.js`, `ui.js`: the app (`core.js` holds the matching and link rules, `ui.js` the screens)
- `sw.js`: lets it work offline. Change `VERSION` in it whenever you change another file.
- `manifest.webmanifest` and the `*.png` files: the home screen icon and name

Do not upload your `library.json` or song map files here. The repository is public, and the app does not need them.
