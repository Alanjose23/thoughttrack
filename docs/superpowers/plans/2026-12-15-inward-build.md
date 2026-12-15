# Inward build plan

- **Spec (binding):** `docs/inward-spec.md`
- **Design decisions (win over the spec where they differ):** `docs/superpowers/specs/2026-12-15-inward-design.md` (the D1–D10 references below point here)
- **Reference implementation:** `reference/prototype/` (see the design doc's "Reference implementation" section for what each file is and the line map of `app.pretty.js`)

## Global Constraints

- Node 22.13 or newer, using the built-in `node:sqlite` (`DatabaseSync`). Express 5 is the **only** runtime dependency. ES modules throughout (`"type": "module"`). Start scripts pass `--disable-warning=ExperimentalWarning`.
- The front end is plain HTML, CSS and JS ES modules served as static files: no framework and no build step for the app itself. Hash routes.
- Module layout as in spec §2.2, amended by D7 (CSS split into `styles.css`, `home.css`, `thought.css` and `numbers.css`).
- Front-end patterns from spec §2.3 are mandatory: `h(tag, attrs, ...children)` and `s()` build elements, strings always become text nodes, and user content is never parsed as HTML. There is one `state` object with `setState(patch)` and subscribers. Views return `{ destroy() }` and optionally `beforeLeave()`. Ticks are optimistic and must not re-render, so animations finish. Deletes are deferred with Undo (5 s toast). Text wraps instead of truncating (one-line textareas that grow).
- Copy: use the spec's exact strings. Sentence case, no exclamation marks, curly quotes and apostrophes (’ “ ”), and the … character (spec §9).
- Colours, type, shapes and sizes are exactly as in spec §5. Animations use exactly the timings and easings in spec §7. Every animation and transition is off under `prefers-reduced-motion: reduce`, and animals then stand upright.
- Accessibility as in spec §10: real buttons and links, SVG controls with role, tabindex, label and Enter/Space handling, visible orange focus, a skip link, live regions, 44 px targets on coarse pointers.
- Fresh schema (D1): one migration, no habits or itinerary tables.
- No new dependencies. Dev-only tools (esbuild, Playwright) are installed with `npm install --no-save` and are never added to `package.json` dependencies.
- Never commit `node_modules/`, `data/`, `demo/dist/`, `reference/` or `.superpowers/`.
- Commit your work when the task's checks pass. End every commit message with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Task 1: Scaffold, shared modules, database and the thoughts API

Where it fits: the first task. Everything else builds on these files.

**Files to create**
- `package.json`: name `inward`, `"type": "module"`, `"engines": { "node": ">=22.13" }`, the dependency `express@^5`, and these scripts:
  - `start`: `node --disable-warning=ExperimentalWarning server/index.js`
  - `dev`: the same with `--watch-path=server --watch-path=shared`
  - `test`: `node --disable-warning=ExperimentalWarning --test tests/`
  - `db:reset`: delete `data/app.db` and its `-wal` and `-shm` files
  - `build:demo`: `node demo/build.mjs`
  - `test:ui`: `node tests/ui-smoke.mjs`

  Run `npm install` and commit `package-lock.json`.
- `.gitignore`: `node_modules/`, `data/`, `demo/dist/`, `reference/`, `.superpowers/`.
- `shared/symbols.js`: the seven symbols in the fixed order avarice, envy, wrath, sloth, gluttony, lust, pride. Each has `id`, `name` (capitalised, e.g. "Avarice"), `animal` (lower case, e.g. "toad"), `tint`, `palette` (an object mapping letter to colour) and `rows` (16 strings of 16 characters), copied **verbatim** from spec appendix A and §5.2 (tints). Also export `SYMBOL_IDS` and `symbolById(id)`. Add an assert-based test that every sprite is 16 × 16 and uses only its palette's letters plus `.`.
- `shared/activity.js`: `dayFormatter(tz)` (returns `date → 'YYYY-MM-DD'` in that IANA time zone, falling back to UTC when the zone is invalid, per D9), `shiftDay(day, n)`, `weekStart(day)` (the Monday) and `summarizeActivity(events, { tz, days, now })`. The last one implements the day-based numbers of spec §8.2: `today`, `activity: [{ day, count }]` for the last `days` days counting events with amount > 0, `streak { current, best }` with the "ending yesterday if today has none yet" rule, and sums over today and the 6 days before it for a given kind. Unit-test streaks and day boundaries in a non-UTC zone.
- `server/index.js`, `server/start.js`, `server/app.js`, `server/config.js`, `server/db.js`, `server/migrations.js`, `server/events.js` and `server/validate.js`, exactly as spec §2.2 describes them:
  - `index.js` checks the Node version (22.13 or newer) and prints a friendly message otherwise.
  - `start.js` prints a friendly message on EADDRINUSE.
  - `app.js` exports `createApp(db)` and sets up: a 1 MB JSON body limit; the `/api` routers; static `public/`; `/shared` served from `shared/`; a JSON 404 "No such API route." for unknown `/api` paths; JSON 400 "The request body must be valid JSON." for a bad body; and JSON 500 "Something went wrong on the server. Check the terminal for details." (logging the real error).
  - `db.js` exports `openDatabase(path)` (WAL, foreign keys on, runs migrations; `':memory:'` is supported), `transaction(db, fn)` and the migrations runner on `PRAGMA user_version`. Each migration runs once inside a transaction.
  - `migrations.js` is an append-only array with **one** migration creating the D1 tables exactly as spec §8.1 (columns, CHECK constraints, UNIQUE (thought_id, depth), ON DELETE CASCADE, and `events` indexed on `created_at` and on `(kind, ref_id)`).
  - `events.js` exports `logEvent(db, kind, refId, amount = 1, at)` and `undoEvent(db, kind, refId)`, which deletes the most recent match.
  - `validate.js` has `HttpError` and one helper per message in spec §8.3 "Validation messages", with those messages verbatim.
- `server/routes/thoughts.js` (create `server/routes/` here): all thought and layer endpoints from spec §8.3 except `thoughts-of-day`, which is Task 2:
  - `GET /api/thoughts` (newest change first, with `layerSymbols`, `layerCount`, `insightCount`, `exploredCount`, the layers that have a title or details)
  - `POST /api/thoughts` (with up to 50 layers; the symbol defaults to layer 1's; logs `thought_created` plus `layer_added` per layer; returns the full thought)
  - `GET`, `PATCH` and `DELETE /api/thoughts/:id`
  - `POST /api/thoughts/:id/layers`
  - `PATCH` and `DELETE /api/layers/:id`

  Rules from spec §8.1:
  - a thought follows its first layer's symbol;
  - deleting a layer moves deeper layers up **one row at a time** so UNIQUE (thought_id, depth) never breaks, and removes that layer's events;
  - `isInsight` and `coreReached` toggles log and undo `insight_marked` and `core_reached` (D6);
  - 404 "Thought not found." and "Layer not found.";
  - the name can't be empty;
  - an unknown symbol is a 400 with the spec's message.

  Every write bumps the thought's `updated_at`.
- `tests/helpers.js`: `startTestServer()`, which creates an in-memory database, `createApp`, listens on port 0, and returns `{ request(method, path, body), close() }`. `request` resolves to `{ status, body }`. **All API tests go through `request`**, so Task 7 can run the same suite against the demo's mock API.
- `tests/api.test.js` (node:test) covers the thoughts items of spec §11:
  - a new thought is a seed, and each layer takes the next depth;
  - deleting a middle layer moves deeper ones up;
  - a thought can be created with layers in one call and shrink back to a seed;
  - each layer keeps its own symbol;
  - `layerSymbols` is reported;
  - changing layer 1's symbol moves the thought;
  - deleting layer 1 makes the thought follow the new first layer;
  - an unknown symbol is a 400;
  - bad input gets a readable 400;
  - a missing thought is a 404;
  - a new database migrates to user_version 1 and reopening it is a no-op (use a temp file).

**Done when:** `npm test` passes with pristine output, and `npm start` serves `/api/health` → `{ ok: true, mode: 'server' }` on 127.0.0.1:3000. The config is env-overridable (PORT, HOST, DB_PATH, SAMPLE_DATA).

## Task 2: The rest of the API, seed data, export and erase

Where it fits: this finishes the server. It uses Task 1's `createApp`, `validate.js`, `events.js`, `shared/activity.js` and `tests/helpers.js`.

**Files**
- `server/routes/tasks.js`, `notes.js`, `subjects.js`, `readings.js`, `quotes.js`, `settings.js` and `stats.js`, plus `thoughts-of-day` added to `thoughts.js`. Every endpoint in spec §8.3 not done in Task 1, with its rules:
  - Tasks are ordered by position. Ticking logs `task_done` and un-ticking undoes it. `clear-done` returns `{ deleted }` and keeps the events.
  - Notes: Thinking is kept per day and Willing per that day's Monday week. Each is at most 20 000 characters and not trimmed. A malformed day is a 400 with the spec's message "{label} must be a date like 2026-11-17."
  - Subjects: `log` takes 1 to 1440 minutes, sets the status to `studying` and logs `study_logged`. The list puts studying subjects first, then the most recently changed.
  - Readings: all the progress rules in §8.3 "Reading progress rules", logging and undoing `pages_read` (by the difference, which may be negative), `book_finished` and its removal. The list goes reading, then to-read, then finished, newest change first within each.
  - Quotes: text is at most 400 characters and the author at most 120.
  - Settings: `appName` (at most 40 characters, not empty) and `sampleData` (true or false).
  - Stats: `GET /api/stats?tz=&days=14` (days 1 to 90) returns exactly the shape in §8.3, plus `insights.total` and `thoughts.coresReached` (D10). It uses `summarizeActivity`.
  - Thoughts of the day: `GET /api/thoughts-of-day?day=&tz=` lists the thoughts started that local day, or with a layer written or changed that day, with `startedThatDay` and `lastActivityAt`.
- `GET /api/export` (every table as a JSON download named `inward-YYYY-MM-DD.json`, per D5) and `POST /api/erase` (needs `{ "confirm": "ERASE" }`). Erase deletes every entry and the events, and keeps `app_name` and the quotes.
- `shared/sample-data.js`: `sampleData(now = new Date())` returns plain data with timestamps relative to `now`, spread over the last three weeks: the app name "Inward"; the six thoughts and layers of spec §8.4 exactly (names, symbols, insights, core reached, one empty third layer on "Snapping at small things"); four tasks (two done today); today's Thinking; this week's Willing; two subjects with logged time; four books (Meditations and Walden being read, Siddhartha to-read, Letters to a Young Poet finished); and the event history. The events must make the numbers show **current streak 5 and best 6**. Lust has nothing. Write the layer titles and details in the voice of spec §9; the prototype's seed in `reference/prototype/app.pretty.js` (search for "Needing to be the one who knows") is the reference text, so reuse it.
- `server/seed.js`: on a brand-new database it inserts the default settings (`app_name` "Inward", `sample_data` '1') and the five quotes of appendix C (stored without surrounding quote marks). It inserts `sampleData()` unless `SAMPLE_DATA=false`. Called from `start.js` only when the database is new.
- Extend `tests/api.test.js` with the remaining spec §11 items:
  - insights and the core show up in the list and the numbers;
  - ticking and un-ticking a task changes "done today";
  - logging pages tracks progress and finishes the book at the last page;
  - Thinking is kept per day and Willing per week, and a malformed day is a 400;
  - study minutes add up per subject and in the numbers;
  - the day's inward thoughts list what you started or worked on;
  - erase keeps the name and the quotes;
  - the seeded sample data gives streak 5 / best 6.

**Done when:** `npm test` passes with pristine output.

## Task 3: Front-end foundation

Where it fits: the shell every view plugs into. Tasks 4–6 build the views on these modules, so give every module a short header comment listing its exports and what they take.

**Files**
- `public/index.html` (spec §3.2, §10, D5):
  - `<title>Inward</title>`, the meta description from D5, the prototype's SVG favicon (it is in `reference/prototype/demo-index.html` `<head>`), and the theme-color meta;
  - the skip link to `#main`, `<header id="topbar">`, `<main id="main" tabindex="-1">`, and a toast host with `aria-live="polite"`;
  - `<link rel="stylesheet">` for all four CSS files (D7) and `<script type="module" src="js/main.js">`.
- `public/fonts/`: copy the four `.woff2` files and both OFL licence texts from `reference/prototype/fonts/`.
- `public/css/styles.css`:
  - `@font-face` for both families and both subsets (url `../fonts/…`, with the unicode-range and weight range from the prototype's CSS);
  - all the tokens of spec §5.2 with `light-dark()` and `color-scheme: light dark`, the depth ramp and its on-depth text colours, the symbol tints, and the wobble radii;
  - base typography (§5.3);
  - the components of §5.5: buttons and variants, icon buttons, link buttons, inputs, focus, the panel shell (§3.7), the meter, the round check, pills;
  - the top bar and brand mark, dialogs (§4.5), toasts, and the page enter, arrive and press motions;
  - the coarse-pointer 44 px rule and the global reduced-motion rule.

  Port values from `reference/prototype/styles.css`. Leave view-specific rules for the views' own files (Tasks 4–6 create `home.css`, `thought.css` and `numbers.css`; create them now as empty files with a one-line comment so the links resolve).
- `public/js/util.js`: `h()`, `s()`, the date helpers (long and short dates; the day label "Today"/"Yesterday"/"Tomorrow"/"Wed, Nov 18"; the local `YYYY-MM-DD` for a date; `viewerTimeZone()`), `plural(n, one, many)`, the minutes format ("45 min", "1 h", "1 h 30 min"), `debounce`, and `wrapField()`/`autosize()`. The last two make one-line textareas grow (`field-sizing: content` plus a JS fallback), strip line breaks, and handle Enter and Escape through callbacks.
- `public/js/api.js`: the **only** file that knows URLs. One function per endpoint of spec §8.3. It sends `tz` where needed (D9) and throws an `Error` carrying the server's `error.message`. On a network failure it throws "Can't reach the server. Check that it's running (npm start), then try again."
- `public/js/store.js`: `state` (keys: settings, thoughts, tasks, itineraryDay, note, dayThoughts, subjects, readings, quotes, stats, mode), `subscribe(fn)` (called with the patch), `setState(patch)`, `loadAll()` and the refresh helpers the views need (thoughts, stats, the itinerary day, tasks, readings, subjects, quotes, settings).
- `public/js/ui.js` (spec §4.5):
  - `openDialog({ title, wide, body, footer, onClose })`: a **new** native `<dialog>` every time. Clicking the backdrop closes it. Focus goes to the first field, otherwise the first footer button. It returns `{ el, close }`.
  - `confirmDialog({ title, message, confirmLabel, danger })` → `Promise<boolean>`.
  - `toast(message, { action, error })`: errors stay 7 s, others 5 s.
  - `deferredDelete({ message, remove, restore, commit })`, plus `flushDeletes()` for page leave.
  - `burst(el)`, which is pinned to the page; `floatText(el, text)`; and the `field()` form-row helper.
- `public/js/icons.js`: every icon in spec §5.5 (24-unit, 2 px round stroke, `currentColor`, `aria-hidden`) and `spiralPath()`.
- `public/js/symbols.js` (spec §6.2):
  - sprite → one SVG path per colour, merging horizontal runs and extending each by 0.04 right and below, with the paths cached;
  - `medallion(symbol, r, { crisp })` (the tint circle, the art scaled to 1.3 r across and centred, and a rim circle that has no stroke of its own);
  - `medallionIcon(symbol, px)` (a standalone crisp SVG in a 40-unit viewBox with r 18.5 and a `--rule` 2-unit rim);
  - `symbolLabel(symbol)` → "Avarice (the toad)".
- `public/js/main.js`:
  - boot: `GET /api/health` sets `state.mode`, then `loadAll()`; on failure, an error toast;
  - the top bar (§3.2: brand mark with the orbiting green dot, app name, long/short date, the "All thoughts" ghost button and the Settings icon button, the demo pill "Demo: changes stay in this browser" when `mode === 'demo'`);
  - the router (§3.1): hash routes; destroy the old view; `beforeLeave()` may veto, and the address is then put back with `replaceState`; flush deferred deletes on leave; restart the page-enter animation; scroll to the top; export `replaceRoute(hash)` so the thought page can swap `#new…` for `#thought-<id>` without a reload;
  - the document title (D5);
  - unknown hashes show Home.
- `public/js/views/home.js`, `thought.js`, `numbers.js` and `public/js/dialogs.js`: minimal placeholders (each view renders its page title and returns `{ destroy() }`; `dialogs.js` exports `openAllThoughts()`, `openSettings()` and `openSymbolSheet(id)` stubs) so the app boots. Tasks 4–6 replace them.

**Done when:** `npm start` shows the top bar with no console errors at 1440 and 390 px, in light and dark. Every route renders its placeholder. Deep links work, and back and forward work. Check it in a real browser: Playwright is cached (`npm install --no-save playwright`, using the system Chrome or cached Chromium), or use `google-chrome --headless --screenshot`. Add a small `node:test` for `util.js` pure helpers (minutes format, day label, plural) and for the sprite → path merge in `symbols.js`.

## Task 4: Home

Where it fits: builds on Task 3's modules (read their header comments). It implements spec §3.3 to §3.10 and the symbol sheet of §4.4.

**Files**
- `public/js/views/home.js`: the layout grid of §3.3 (three breakpoints; `display: contents` wrappers below 1280 px); the sample note with "Hide this note"; the ring area; the quote; the symbol key; the loose-thoughts note; the three panels. It subscribes to the state keys it needs.
- `public/js/components/ring.js`: everything in §3.4:
  - the geometry, the wobbly track and the drag band;
  - size growing with depth via `k` and `unit` from the rendered width;
  - the per-symbol tallies;
  - `role="button"` groups with the exact aria-label wording, the hit circle, the turn group rotated `deg + 90`, and the level name tag on the outer side;
  - the rim states;
  - the rAF wheel with all the motion rows of the table (pace, spin-up on the first ring after page load only, easing rates, slowing on point and on focus, ←/→ keys, drag following the pointer angle with release momentum and a drag-click guard, an IntersectionObserver pause, rotation kept between visits in module state, reduced motion with no rotation and upright animals);
  - the click ripple, then the sheet after 180 ms, or `#new-<symbol>` when the symbol is empty;
  - grow-in when a symbol grew since it was last drawn;
  - pop for the symbol of a just-created thought (the thought page tells the ring through a small exported hook or the store).
- The centre mark (§3.5): a link to `#numbers` holding the spiral with the cross and its halo, the spiral rotating around (0, 12), and the hover, active and focus styles.
- `public/js/components/quote.js` (§3.6.1: the quote of the day, the dots or the pager, the fade).
- The symbol key (§3.6.2) and the loose-thoughts note (§3.6.3), in `home.js` or a small component.
- `public/js/components/checklist.js` (§3.8: the status line and meter; the rows with editable wrapping text; the round check with check-pop; optimistic ticks without re-render; the add row with arrive; "Clear finished tasks" and delete, both with Undo and the exact toasts).
- `public/js/components/reading.js` (§3.9):
  - the Study group: meta, subject rows, "+15 min" with float text, removal with Undo and its toast, the add row, the empty state;
  - the Reading group: book cards, the progress meter, the page input, "+10" with float text, ••• opening the book dialog, the want-to-read queue with Start, the Finished disclosure, "+ Add a book", the empty state;
  - the book dialog with its fields, the Remove confirm and its toast.
- `public/js/components/itinerary.js` (§3.10):
  - day navigation with the day label (live region), "Back to today", the day slide, and dimming while loading;
  - Thinking per day, autosaving 700 ms after typing stops with "Saving…"/"Saved"/"Not saved yet", saving straight away when you leave a day, read-only while a day loads;
  - Feeling: the count of `thoughts-of-day` with the exact unit wording and the count bump, updated when you come back from writing;
  - Willing with the week pill, per week.
- `public/js/dialogs.js`: replace the `openSymbolSheet` stub with the real sheet (§4.4). Write a shared `thoughtRow(thought)` renderer (the 34 px medallion or the depth chip, the name, the meta "Pride. 7 layers. Changed Nov 18." with D6's insight count) that Task 6's All thoughts reuses.
- `public/css/home.css`: all Home styles, ported from `reference/prototype/styles.css`.

**Done when:** Home matches the prototype at 1440, 900 and 390 px in light and dark: the wheel turns, spins up on first load, slows on point, can be dragged, and clicking opens the sheet or a new thought. The checklist, study, reading and itinerary all work against the real server with no console errors. Reduced motion stops all motion with the animals upright. Verify it in a browser yourself (screenshots and a scripted click-through) before reporting.

## Task 5: A thought

Where it fits: builds on Tasks 3–4. It implements spec §4.1 and §4.2, plus D3, D4 and D6.

**Files**
- `public/js/views/thought.js`:
  - the page layout (two columns from 980 px with a sticky drawing; otherwise a single column);
  - the head: the name field with its Enter behaviour and line-break stripping, the meta line wording (including " Name not saved yet." and D6's " Reached the core."), and D6's "Reached the core" toggle;
  - the layer card (§4.2): stack edges, the header with the save state and pulsing dot, the "Built on" radio group with exact legends and option states, the title with its depth prompt (appendix B) and ◇, details with its prompt and the spiral button (Ctrl/⌘+Enter saves), the hint pill, the footer with Deeper, "Back to layer 1" and delete, D6's Insight toggle, the legend line, and the card-from-deeper and card-from-shallower slides;
  - the **save model** exactly as written: nothing is written until you save; ◇ saves the name and all changed layers; the spiral saves the open layer; Deeper saves and then opens the next layer or a new draft built on the same symbol; the first save creates the thought and calls `replaceRoute('#thought-<id>')`; a promise queue so saves never overlap; going home waits for the last save; the exact toasts; the spin-once, save-flash and burst feedback;
  - `beforeLeave()` with the "Save before you go?" dialog (three buttons as specified) and `beforeunload` for reloads;
  - deleting a layer (confirm only if it has writing; deeper layers move up; removing the last layer leaves a seed; toast) and deleting the thought (confirm with the exact wording; toast; home);
  - remembering the last layer per thought in `sessionStorage` (D10);
  - `#new` and `#new-<symbol>` (§4.1: an empty focused name, draft layer 1 on that symbol, the meta wording).
- `public/js/components/spiral.js`: the loops drawing (§4.2):
  - `MAX_R`, `INNER_MIN`, the step, the radius, the period and `k` formulas;
  - each loop as a `role="button"` group with its label, rotating clockwise around the centre with **D3's negative animation-delay** so a redraw keeps its angle;
  - the hit stroke; the wobbled circle line; draft loops dashed; hover and focus thickening; the active loop orange;
  - the layer's medallion at `−90° + (i·137.5° mod 360°)` tilted head-outward, or the small circle when there is no symbol, with its unsaved, active and reduced-motion states;
  - the layer-number pill;
  - the breathing seed;
  - the viewBox cropped to the outer loop plus `16·k`;
  - the caption (live-updating per D4, muted when pointing at another loop, the D6 Insight pill, and "Write the first layer to begin." when empty);
  - ring-grow on new or saved loops; pop on a picked animal.
- `public/css/thought.css`: all thought-page styles, ported from `reference/prototype/styles.css`.

**Done when:** the spec §11 flow works in a real browser. Start on avarice, go Deeper into lust and then envy, save, and the toad, goat and snake ride the three loops. They are still there after a reload. On Home the thought sits under avarice, and lust and envy grow. Leaving with unsaved changes asks first. Loops do not jump when you save or pick a symbol (D3). There are no console errors at 1440 and 390 px, in light and dark, and reduced motion is respected.

## Task 6: Your numbers, All thoughts and Settings

Where it fits: builds on Tasks 3–5. It implements spec §4.3 and §4.5 (All thoughts, Settings) and replaces the `dialogs.js` stubs from Task 3.

**Files**
- `public/js/views/numbers.js` and `public/js/components/numbers.js` (§4.3):
  - the panel and title;
  - six tiles with the exact labels, values, units and notes (the deepest-thought name cut to 34 characters plus …);
  - two or three columns by panel width (a container query);
  - the 14-day activity chart beside the tiles from 820 px (3 : 2), otherwise below: bars drawn at real pixel size and redrawn only when the box really changes size, today's bar in `--blue`, value labels on today's and the tallest bar, the axis and the tick labels, the hover tooltip ("5 steps" / "Yesterday"), and an off-screen table;
  - count-up (750 ms, ease-out cubic, from the last shown value, zero on arrival) and bar grow (0.7 s, +35 ms per bar);
  - the stats refreshed on arrival.
- `public/js/dialogs.js`:
  - **All thoughts** (wide): the title with its count, search, sort (Recently changed / Deepest first / Oldest first), the rows via `thoughtRow`, "+ New thought", and both empty states.
  - **Settings** (wide): the app name form with the toast "Name saved."; "Quotes in the ring" with list, ×, and the add form; "Your data": on the server, "Download a copy (JSON)" (links `/api/export`) and "Erase all entries"; in the demo, its note and the erase button; the erase confirm wording and the toast "All entries erased. A clean start."
- `public/css/numbers.css`: the numbers page styles plus any All thoughts and Settings dialog styles that aren't already in `styles.css`.

**Done when:** in a real browser, the centre mark (click or Enter) opens Your numbers, the values count up, the bars grow, the tooltip works, and the back link returns home. All thoughts searches and sorts. Settings renames the app (the top bar updates), adds and removes quotes, downloads the export, and erases. There are no console errors at 1440, 900 and 390 px in light and dark.

## Task 7: Static demo

Where it fits: the hosted single-file preview (spec §2.4, D2). It reuses the shared modules and the API test suite.

**Files**
- `demo/mock-api.js`: replaces `window.fetch` for same-origin `/api/*` requests and answers **every** endpoint with the same rules, shapes, status codes and messages as the server (Tasks 1–2). Use `shared/activity.js`, `shared/sample-data.js` and `shared/symbols.js` rather than re-implementing them. Data lives in `localStorage` under `thought-tracker-demo-v4`, seeded with `sampleData()` on first load (no v3 carry-over, per D2). A write failure shows D2's error toast once. `/api/health` answers `{ ok: true, mode: 'demo' }`. `/api/export` isn't offered in the demo (Settings shows its demo note instead). Structure it as a pure `handle(method, path, query, body)` over a storage object, plus a thin fetch shim, so it can be tested in Node.
- `demo/build.mjs`: uses esbuild (`npm install --no-save esbuild`; fail with a friendly message if it's missing) to bundle `public/js/main.js` plus the mock as one IIFE (mock first). It inlines the four CSS files in D7 order with the fonts as `data:` URIs, builds `index.html`'s markup, and writes one self-contained `demo/dist/index.html`. Print its size.
- Make the API test suite run against the mock as well: add a mock-backed variant of `startTestServer()` (in-memory storage object) and run `tests/api.test.js` against both backends. Server-only cases (migrations, export) skip on the mock. Fix any mismatch **in the mock**, not by weakening tests.

**Done when:** `npm test` passes against both backends. `npm run build:demo` writes `demo/dist/index.html`, which opens from `file://` or a static server with no network requests other than itself, shows the orange demo pill, keeps changes across reloads, and has no console errors at 1440 and 390 px.

## Task 8: Browser smoke test, README and polish

Where it fits: the last task. It is the acceptance pass over spec §11.

**Files**
- `tests/ui-smoke.mjs` (D8): starts the server on a free port with a temp `DB_PATH` (sample data on) and drives Chrome or Chromium via Playwright. It fails on any console error or page error. It checks:
  - each route at 1440, 900 and 390 px, in light and dark;
  - the ring's rotation changes over time (and doesn't with reduced motion; animals upright);
  - pointing at a symbol shows its name tag;
  - clicking an empty symbol (lust) goes to `#new-lust`;
  - the centre mark opens `#numbers` and the tiles count up to their final values;
  - the avarice → lust → envy flow survives a reload and the three medallions are present on the loops;
  - the leave guard appears with unsaved changes;
  - Feeling increases after creating a thought today;
  - the demo build loads with the demo pill.

  Save screenshots to a temp directory and print its path.
- `README.md`: what Inward is (two or three sentences in the spec's voice), running it (appendix D, including `test:ui` and the demo build), the environment variables and the safety note about HOST, the project layout (spec §2.2 as amended by D7), and the licence note for the fonts.
- Fix every failure the smoke test finds, in whichever module it lives in.

**Done when:** `npm test` and `npm run test:ui` both pass with pristine output. Every interface item of spec §11 is checked by the smoke test or verified manually and listed in the report.
