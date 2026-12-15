# Inward: design decisions on top of the build spec

The build spec is `docs/inward-spec.md` (the owner's document, kept verbatim). It is the binding authority. This file records what was decided on top of it: where the spec was ambiguous, wrong for a fresh build, or carried bugs from the prototype. Where this file and the spec disagree, **this file wins** (it is the newer decision).

## Intent

A private, single-user journal for examining your own thoughts one layer at a time, organised around the seven deadly sins drawn as pixel-art animals, with a checklist, study and reading logs and a daily itinerary around it. It runs on the owner's own computer (Node and SQLite, no login), and there is also a static single-file demo for hosted previews. Success means it matches the prototype's look, motion and behaviour, built as readable code with tests.

## Reference implementation

The owner's prototype is the claude.ai artifact "Thought tracker prototype". It is the latest design, and every decision in spec §1.3 is present in it. A copy lives in `reference/prototype/` (git-ignored):

- `app.pretty.js`: the prototype's bundled JS, re-printed with formatting (identifiers are still minified). Lines ~60–456 are the in-browser mock API (demo mode), and from ~458 on is the client (api, store, ring ~560–640, itinerary ~780, thought page ~1000–1180, centre mark ~1202, numbers ~1240–1296).
- `styles.css`: the prototype's full CSS, verbatim (font `src` values replaced with `FONT_OMITTED`).
- `demo-index.html`: the whole prototype page, byte-exact.
- `fonts/`: the four WOFF2 subsets the prototype uses (Figtree and Shantell Sans, latin and latin-ext, variable weight) plus the OFL licence texts.

Use the prototype for exact constants, copy, CSS values and behaviour. Do not copy its minified identifiers: write readable code in the spec's module layout (§2.2).

## Approaches considered

1. **Rebuild as readable modules from the spec, consulting the prototype** (chosen). Every file is readable and testable, and the prototype's bugs can be fixed on the way. It costs more work than the alternatives.
2. De-bundle the prototype's minified JS back into modules. It matches pixel for pixel quickly, but the code keeps mangled names and the bugs listed below, and it is hard to maintain.
3. Serve the prototype's single file and add a server behind it. This is fastest, but the "source" stays a minified blob, which isn't a full application.

## Decisions

**D1. A fresh database with one schema.** There is no prototype data to carry over: the demo's data lives in the browser storage of the artifact's own origin, and no server database exists. So there is a single migration 1 that creates the current tables from spec §8.1: `settings`, `thoughts`, `layers`, `tasks`, `day_notes`, `week_notes`, `subjects`, `readings`, `quotes`, `events` (with the two indexes), and **no** `habits`, `habit_checks` or `itinerary_items`. The append-only runner on `PRAGMA user_version` stays, so future changes are new migrations. The event kinds `itinerary_done` and `habit_done` are not used. The acceptance item "Old databases migrate" becomes: "a new database migrates to user_version 1, and opening it again is a no-op."

**D2. Demo storage.** Keep the key `thought-tracker-demo-v4`, so the owner's existing demo data still loads if the demo is republished to the same artifact. Drop the v3 carry-over. If writing to `localStorage` fails (quota or private mode), show an error toast once ("Couldn't save in this browser. Your changes will last until you close the tab.") instead of failing silently.

**D3. Loops keep their angle across redraws** (a prototype bug: they jumped back to 0° on every save, symbol pick, layer change or resize). Each loop's CSS `orbit` animation gets a negative `animation-delay` equal to the time elapsed since a fixed page epoch (`performance.now()` at module load) modulo its period. A redrawn loop then resumes at the same angle it would have had. The ring already keeps its rotation in module state (spec §3.4).

**D4. The caption follows typing.** The caption under the drawing updates as the open layer's title is typed (it didn't in the prototype).

**D5. Names.** The fallback app name is "Inward" (never the literal "App name"). The static `<title>` is "Inward", the meta description is "A private journal for examining your thoughts, one layer at a time.", and the document title is the page title followed by " · " and the app name ("Your numbers · Inward", "Name of thought · Inward"; just the app name on Home). The export file is `inward-YYYY-MM-DD.json`.

**D6. Insight and core get controls** (the data, API, sample data, numbers and tests all use them, but the prototype offered no way to set them):
- Layer card: an "Insight" toggle button in the footer (an `aria-pressed` button: "Mark as insight" when off, "Insight" with a check icon when on). It is part of the layer's state, so toggling it marks the layer as changed and the spiral or ◇ saves it.
- Thought head: a "Reached the core" toggle beside the meta line, shown once the thought has a saved layer. It is part of the thought's state, saved by ◇.
- The caption shows a small "Insight" pill when the layer is an insight. The thought meta line gets " Reached the core." when it is set. All thoughts rows add ", 1 insight" / ", 2 insights" after the layer count when there are any.
- Server and mock: logging and unlogging `insight_marked` and `core_reached` follow the existing reverse-action rule (§8.2).

**D7. CSS is split by area.** Instead of one `styles.css`, use `public/css/styles.css` (tokens, base, shared components, dialogs, toasts, motion rules) plus `home.css`, `thought.css` and `numbers.css`, all linked from `index.html`. The demo build inlines them in that order. This keeps each file focused for its view.

**D8. The browser smoke test is kept.** `tests/ui-smoke.mjs` uses Playwright (installed with `npm install --no-save playwright`, the same pattern as esbuild) against a server on a temp database. It loads each route at 1440, 900 and 390 px, in light and dark and with reduced motion, fails on any console error, and checks the key flows in spec §11 (the ring turns, the centre mark leads to numbers, building a thought on avarice → lust → envy survives a reload, the leave-guard dialog, and Feeling going up). Run it with `npm run test:ui`.

**D9. Times.** The client always sends `tz` = `Intl.DateTimeFormat().resolvedOptions().timeZone` where the spec says the viewer's time zone. The server validates it with `Intl.DateTimeFormat` and falls back to UTC if it is invalid.

**D10. Small spec gaps settled:**
- "Remember the last layer opened per thought" uses `sessionStorage` key `inward:lastLayer:<id>`.
- `GET /api/stats` also returns `insights.total` (already in the spec's shape) and `thoughts.coresReached`.
- Unknown hashes show Home (as the prototype does). `#new-<unknown>` is a plain new thought.
- Client imports of shared code use relative paths that resolve to `/shared/…` both in the browser and on disk (from `public/js/components/` that is `../../../shared/`).

## Non-goals

Login or multiple users; sync; a framework or build step for the app itself; habits; carrying over prototype data.

## Left to the builder

File-internal structure, helper names and test layout, as long as the module layout of spec §2.2 (as amended by D7) and the patterns of §2.3 hold.
