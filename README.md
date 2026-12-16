# Inward

Inward is a private journal for examining your own thoughts, one layer at a time. You start a thought, write its first layer, then go "Deeper": each new layer asks what lies underneath the one before. It is organised around the seven deadly sins, each shown as a pixel-art animal inside a circle, and around them sit a checklist, study and reading logs, a small itinerary for the day, and a page of your numbers.

One person uses it on their own computer. There is no login, and everything is saved in a local SQLite file.

## Running it

You need Node.js 22.13 or newer (Inward uses the built-in `node:sqlite`).

```bash
npm install
npm start            # http://localhost:3000
npm run dev          # the same, restarting when the server code changes
npm test             # API and unit tests, on an in-memory database
npm run db:reset     # delete the database file; the next start makes a fresh one
```

A new database starts with sample entries so the screens have something to show. Erase them in Settings when you are ready to start your own, or start with `SAMPLE_DATA=false`.

### Browser test

`npm run test:ui` is a smoke test in a real browser. It starts the server on a free port with a temporary database, visits every page at 1440, 900 and 390 px wide in light and dark, walks through the main flows, and fails on any console error. It saves screenshots to a temporary folder and prints where.

Playwright is a dev-time tool and is not a dependency, so install it when you want the test. The test also builds the demo, so it needs esbuild too:

```bash
npm install --no-save playwright esbuild
npx playwright install chromium     # or have Google Chrome or Chromium installed
npm run test:ui
```

### Static demo

The demo is one self-contained file that answers the API in the browser and keeps its data in that browser's `localStorage`. It is handy for a hosted preview.

```bash
npm install --no-save esbuild
npm run build:demo   # writes demo/dist/index.html
```

Open `demo/dist/index.html` directly, or host it anywhere. A small orange pill in the top bar says "Demo: changes stay in this browser".

## Environment variables

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `3000` | The port to listen on. |
| `HOST` | `127.0.0.1` | The address to listen on. |
| `DB_PATH` | `data/app.db` | Where the SQLite file lives. |
| `SAMPLE_DATA` | `true` | Fill a brand-new database with sample entries. `false` starts empty. |

Keep `HOST` at `127.0.0.1` unless you know why you are changing it. There is no login, so anyone who can reach the port can read and change everything you wrote. If you open it to a network, put your own protection in front of it. While `HOST` is a loopback address the API answers only to `localhost`, `127.0.0.1` and `[::1]` Host headers, so a web page can't reach your journal through your browser. Whatever `HOST` is, the API refuses writes whose `Origin` is not the same as the Host header.

Behind a reverse proxy, set `HOST` to a non-loopback address and have the proxy preserve the Host header.

## Project layout

```
server/           Node and Express 5 server (the only runtime dependency)
  index.js          checks the Node version, then imports start.js
  start.js          opens the database, seeds a new one, listens
  app.js            the Express app: Host and Origin check, JSON body, /api routers, static files, JSON errors
  config.js         the environment variables above
  db.js             opens SQLite (WAL, foreign keys) and runs migrations
  migrations.js     the append-only list of schema changes
  seed.js           default settings and quotes, and the sample entries
  events.js         the history behind your numbers
  validate.js       input checks that give readable 400 errors
  routes/           thoughts, tasks, notes, subjects, readings, quotes, settings, stats, data
shared/           used by the server, the browser and the demo (served at /shared)
  symbols.js        the seven symbols and their 16 x 16 pixel art
  sample-data.js    the sample entries
  activity.js       day maths and the activity summary
  readings.js       reading progress
public/           the app: plain HTML, CSS and JavaScript ES modules, no build step
  index.html
  css/              styles.css (tokens, base, shared), home.css, thought.css, numbers.css
  fonts/            Figtree and Shantell Sans, with their licences
  js/
    main.js           boot, top bar, hash routing
    api.js            every fetch to /api
    store.js          the one state object, with subscribe and setState
    ui.js, util.js    dialogs, toasts, deferred delete with Undo; element helpers
    dialogs.js        symbol sheet, All thoughts, Settings
    symbols.js, icons.js
    numbers-model.js  Your numbers: the six tiles and the chart geometry (no DOM)
    panel-text.js     the wording of the Home panels (no DOM)
    tally.js          how many thoughts and layers sit on each symbol
    thought-list.js   search and sort for the All thoughts dialog
    thought-model.js  the thought page's logic: prompts, changed layers, names, wording
    views/            home.js, thought.js, numbers.js
    components/       ring, centre-mark, quote, checklist, reading, itinerary, numbers, spiral
demo/             the static demo: mock-api.js, shim.js, build.mjs
tests/            node:test files, and ui-smoke.mjs (the browser test, run by npm run test:ui)
docs/             the build specification and design decisions
```

## Fonts

The fonts are self-hosted: Figtree and Shantell Sans, both under the SIL Open Font License. The licence texts are in `public/fonts/`.
