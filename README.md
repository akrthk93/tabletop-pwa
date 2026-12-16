# Tabletop

Personal board game tracker PWA: play log, rules quick-reference cards, live score/round counters, timer, randomiser and a "what should we play?" picker.

- Static site, no build step. Hosted on GitHub Pages.
- All play data stays in the browser's localStorage. Back up from Settings → Export.
- `games.json` is generated from the BGG collection export; `rules.js` holds the reference cards.
