# Inward: build specification for a coding agent

This document describes the **Inward** thought tracker completely enough to build it from scratch. It covers what the product is for, every screen and behaviour, the visual style, every animation, the data model, the API, the copy, and the pixel art. The working prototype is the reference implementation. Where this document and older material disagree (for example the earlier mock-prototype canvas, made before the symbols existed), this document wins.

Requirement words: **MUST** means required to match the prototype; **SHOULD** means strongly preferred; **MAY** means optional.

---

## 0. Build order (suggested)

1. Server, database, migrations, seed data and API (section 8), with the API tests (section 11).
2. Design tokens, fonts and base components (section 5).
3. The pixel-art symbols and medallion renderer (section 6, appendix A).
4. Home: top bar, ring, centre mark, quote, symbol key, panels (section 3).
5. Thought page: loops drawing, layer card and save model (section 4.2).
6. Numbers page, dialogs, toasts (sections 4.3 to 4.5).
7. Motion pass (section 7), accessibility pass (section 10), copy pass (section 9).
8. Static demo build (section 2.4).

---

## 1. Product context

### 1.1 What it is

Inward is a private journal for examining your own thoughts, one layer at a time. You start a thought, write its first layer, then go "Deeper": each new layer asks what lies underneath the one before. The app is organised around **the seven deadly sins**, each shown as an animal drawn in pixel art inside a circle:

| Symbol | Animal |
| --- | --- |
| Avarice | Toad |
| Envy | Snake |
| Wrath | Lion |
| Sloth | Snail |
| Gluttony | Pig |
| Lust | Goat |
| Pride | Peacock |

Around that core, the home screen holds a **Checklist** (tasks), **Study and reading** (subjects you log study time on, books you log pages on) and an **Itinerary** for the day in three parts (Thinking, Feeling, Willing, after the soul's three faculties). Your **numbers** (thoughts, layers, streak, activity) live on their own page, opened from the spiral with a cross in the middle of the ring.

One person uses it on their own computer. There is no login. Everything is saved in a local SQLite file.

### 1.2 Where the design came from

Two hand-drawn Excalidraw sketches by the owner:

- **Model 3 (home):** a ring of green circles with blue clockwise arrows around an "App Name" and quote hub; Checklist on the left; Itinerary (Thinking, Feeling, Willing) top right; Reading bottom right.
- **Model 2 (a thought):** "Name of Thought", concentric circles with blue check marks and a centre dot, and a card with "Thought" + a diamond, "Details…" + a spiral, a "Deeper" button, and a doubled card edge (more layers stacked behind).

The look keeps the sketch's character: black ink lines, slightly uneven hand-drawn corners, a handwriting font for headings, and the sketch's green, blue and orange "pens".

### 1.3 Decisions the owner made (do not regress these)

In order:

1. It is a **thought tracker** (not a parcel tracker), built **full-stack with Node and SQLite**.
2. The ring is **always turning clockwise** (the direction of the sketch's arrows), with **no arrows drawn**, at a lively pace.
3. A thought **grows from a seed**: each saved layer adds a loop. **◇ saves the whole thought; the spiral saves the current layer.** Animation everywhere, so the app never feels static.
4. A thought's loops go from the **outside in**: layer 1 is the outer loop, deeper layers are smaller loops closer to the middle. The loops **rotate around the middle point**.
5. **Study and Reading** are two groups in one panel.
6. The ring's plain circles became **the seven symbols**: pixel-art animals, each **kept inside a circle**.
7. The **Itinerary is kept simple**: Thinking = a field to write in; Feeling = the day's **number of entries**, updated by itself; Willing = a **description** field. (An interim habit checklist was removed.)
8. **Numbers are not on the home page.** The middle of the ring is **a spiral with a cross on top of it, standing over the spiral**; clicking the spiral opens **Your numbers on another page**. The app-name box in the middle is gone.
9. The symbols **rotate as a wheel around the middle**: each animal turns with the wheel, head pointing outward.
10. **Each layer is built on its own symbol**, and its loop shows that animal: start a loop on avarice, the loop inside can be lust, the next one envy.

---

## 2. Technology and architecture

### 2.1 Stack (MUST, to match the prototype)

- **Node.js 22.13 or newer**, using the built-in `node:sqlite` (`DatabaseSync`). Start scripts pass `--disable-warning=ExperimentalWarning`.
- **Express 5** is the only runtime dependency. ES modules throughout (`"type": "module"`).
- **Front end:** plain HTML, CSS and JavaScript ES modules served as static files. No framework and no build step for the app itself.
- **Routing:** hash routes (section 3.1).
- **Fonts:** self-hosted variable WOFF2 files (SIL Open Font License), with the licence files kept beside them.

### 2.2 Layout of the code

```
server/
  index.js        checks the Node version, then imports start.js
  start.js        opens the database, seeds a brand-new one, listens (friendly EADDRINUSE message)
  app.js          Express app: JSON body (1 MB), /api routers, static public/, /shared, JSON errors
  config.js       PORT 3000, HOST 127.0.0.1, DB_PATH data/app.db, SAMPLE_DATA true (all env-overridable)
  db.js           openDatabase (WAL, foreign keys on), transaction(db, fn), migrations runner (PRAGMA user_version)
  migrations.js   append-only list of SQL strings
  seed.js         default settings and quotes; sample entries unless SAMPLE_DATA=false
  events.js       logEvent / undoEvent
  validate.js     input helpers that throw HttpError(400) with readable messages
  routes/         thoughts, tasks, notes, subjects, readings, quotes, settings, stats
shared/           used by the server, the browser and the demo; served at /shared
  symbols.js      the seven symbols: id, name, animal, tint, palette, 16 × 16 rows
  sample-data.js  sample entries (timestamps relative to "now")
  activity.js     day maths: dayFormatter(tz), shiftDay, weekStart (Monday), summarizeActivity
public/
  index.html      top bar, <main id="main">, toast host, module script
  css/styles.css  every style; tokens at the top
  fonts/          Figtree and Shantell Sans (+ licences)
  js/
    main.js       boot, top bar, routing
    api.js        every fetch to /api (the only file that knows URLs)
    store.js      one state object + subscribe/setState; loadAll; refresh helpers
    ui.js         dialogs, confirm, toasts, deferred delete with Undo, burst, floatText, field
    util.js       h() / s() element helpers, dates, debounce, autosize, wrapField
    icons.js      line icons, spiralPath()
    symbols.js    sprite → SVG paths, medallion(), medallionIcon(), symbolLabel()
    dialogs.js    symbol sheet, all thoughts, settings
    views/        home.js, thought.js, numbers.js
    components/   ring, quote, checklist, itinerary, reading, numbers, spiral (a thought's loops)
demo/             static single-file demo: mock-api.js (in-browser copy of the API), build script
tests/api.test.js API tests on an in-memory database
```

Client modules import shared code as `../../shared/symbols.js` from `public/js/`. In the browser that resolves to `/shared/…` (served by Express); on disk it resolves to the `shared/` folder, so the demo bundler finds the same file.

### 2.3 Front-end patterns

- `h(tag, attrs, ...children)` and `s()` (SVG) create elements. Strings always become text nodes; user content is never parsed as HTML.
- A single `state` object (settings, thoughts, tasks, itineraryDay, note, dayThoughts, subjects, readings, quotes, stats, mode). `setState(patch)` notifies subscribers with the patch; components re-render only for keys they care about.
- Every view returns `{ destroy() }` and optionally `beforeLeave()` (the thought page uses it to ask before discarding unsaved work).
- Optimistic updates for ticks: show the change at once, then copy the server's answer into the stored item **without re-rendering**, so a running animation is never cut short. Roll back and show an error toast on failure.
- Deletes are **deferred with Undo** (5 s toast); the server call happens when the toast closes, or at once when leaving the page.
- Text that wraps instead of truncating: one-line `textarea` fields that grow with their content (`field-sizing: content`, with a JS fallback).

### 2.4 Static demo (for hosted previews)

- `npm run build:demo` (esbuild, installed with `npm install --no-save esbuild`) writes `demo/dist/index.html`: one self-contained file with CSS and fonts inlined (fonts as `data:` URIs) and the JS bundled as an IIFE.
- `demo/mock-api.js` replaces `window.fetch` for same-origin `/api/*` requests and answers them in the browser with the same rules and messages as the server, storing data in `localStorage` under `thought-tracker-demo-v4`. On first load it carries over `thought-tracker-demo-v3` data (layers take their thought's symbol; legacy habit arrays are dropped), otherwise it seeds the sample data.
- In demo mode, `/api/health` answers `{ ok: true, mode: 'demo' }`, and the top bar shows an orange pill: "Demo: changes stay in this browser".

---

## 3. Home

### 3.1 Routes

| Hash | View |
| --- | --- |
| (none) or `#` | Home |
| `#new` | New thought, no symbol yet |
| `#new-<symbol>` (for example `#new-sloth`) | New thought whose first layer is built on that symbol |
| `#thought-<id>` | A saved thought |
| `#numbers` | Your numbers |

Changing route destroys the current view and builds the next, restarts the page entrance animation and scrolls to the top. If the current view has `beforeLeave()` and it answers "stay", the address is put back with `history.replaceState`. When a new thought is saved for the first time, the address becomes `#thought-<id>` via `replaceState` (no reload) and the router is told its new key.

### 3.2 Top bar (all pages)

- Sticky, 60 px minimum height, padding `8px max(3vw, 16px)`, background `color-mix(in srgb, var(--paper) 90%, transparent)` with an 8 px backdrop blur, bottom border 1 px `--hair`.
- **Home:** the brand mark, then the app name ("Inward", handwriting font, 600, 19 px, `--ink`), then the date in `--ink-2` 600: long form ("Sunday, November 22") above 520 px, short form ("Sun, Nov 22") at 520 px and below. When the demo pill is shown on a narrow screen, the short date is hidden.
- **Other pages:** a back link (arrow icon, brand mark, app name in the handwriting font 18 px) that goes to `#`.
- **Right side** (never shrinks): an "All thoughts" ghost button (list icon; the label is hidden at 520 px and below) and a Settings icon button (gear).
- **Brand mark:** a 26 px SVG (viewBox 32): ring r 11 stroke `--ink` 2.4, centre dot r 2.6 `--ink`, and a green dot r 3.2 that orbits the ring every 6 s.

### 3.3 Home layout

- Container: max width 1360 px, centred, padding `18px max(3vw, 16px) 64px`.
- A **sample note** banner sits above the grid while sample data is present: dashed 1.5 px orange border, `--orange-wash` background, 14 px radius, 14.5 px text: "You're looking at sample entries so the screens have something to show. Erase them in Settings when you're ready to start your own." plus a "Hide this note" link (sets `sampleData: false`).
- Grid areas:

| Width | Columns | Areas |
| --- | --- | --- |
| below 760 px | 1 | `ring` / `checklist` / `itinerary` / `reading` |
| 760 to 1279 px | 2 equal | `ring ring` / `checklist itinerary` / `reading reading` |
| 1280 px and up | `minmax(260px, 310px)` / `minmax(0, 1fr)` / `minmax(280px, 340px)`, gap 28 px × 32 px | `left ring right`; left column stacks Checklist then Study and reading (gap 24 px); right column holds the Itinerary at its natural height (`align-content: start`, never stretched) |

- Below the desktop breakpoint, the left and right wrappers use `display: contents` so each panel takes its own grid area. Grid gap 24 px.

### 3.4 The ring (centrepiece)

**Geometry.** An SVG with viewBox `0 0 640 640` inside a square wrapper `width: min(100%, 640px)`, centred. Centre C = 320. The wrapper is a container (`ringarea`) for container queries.

- **Track:** one wobbly circle of radius R = 226, stroke `--rule` 2 px, no fill. Path: 144 segments, `r(t) = R + 1.4·sin(3t + 0.7) + 0.8·sin(7t + 1.4)`.
- **Drag band:** an invisible circle at R with stroke-width 130 (`pointer-events: stroke`, `cursor: grab`; `grabbing` while dragging).
- **Seven symbols** in this fixed order: avarice, envy, wrath, sloth, gluttony, lust, pride. Symbol `i` sits at angle `−90° + i·(360/7) + rotation` on the track (the first starts at the top).

**Size grows with depth.** Let `unit = 640 / renderedWidthPx` and `k = max(1, 0.75·unit)` (bigger in the drawing on small screens so they stay tappable and legible).

```
minR = min(34·k, 50)        // nothing built on it yet
maxR = min(56·k, 64)        // the biggest still clears the centre mark
growth(L) = 1 − e^(−L / 8)  // L = number of layers built on this symbol
r = minR + (maxR − minR) · growth(L)
```

Tallies per symbol: **thoughts** = thoughts whose own symbol is this one; **layers** = layers built on this symbol across all thoughts, plus any layers without a symbol of their own belonging to thoughts whose symbol is this one. A symbol with neither thoughts nor layers is **empty**.

**Each symbol** is a group with role `button`, `tabindex 0` and an `aria-label` such as "Avarice (the toad): 2 thoughts starting here, 3 layers built on it" or "Lust (the goat): nothing yet". Inside it:

1. An invisible hit circle of radius `max(r + 8, 24·unit)`.
2. A **turn group** with the medallion (section 6.2). With motion allowed it is rotated by `deg + 90` (where `deg` is the symbol's current angle), so the animal stands on the ring head-outward and **turns with the wheel**: upright at the top, upside down at the bottom. With reduced motion it stays upright.
3. A **name tag**: rounded rectangle (`--ink` fill, radius 0.7·font size) with the symbol name in `--paper`, Figtree 700, font size `14·unit`. It stays level (it is not inside the turn group) and sits on the outer side of the symbol: offset `(cos a·(r + 12·unit + halfW), sin a·(r + 12·unit + halfH))` where `a` is the symbol's angle, `halfW = textWidth/2 + 0.7·fontSize`, `halfH = 0.95·fontSize`. It is invisible until you point at or focus the symbol (opacity 0.15 s fade).

Rim styling: green 3 px; **empty** symbols have an `--ink-3` 2.5 px rim dashed `6 5`; hover/focus turns the rim orange 4 px (solid) and scales the art to 1.14.

**Motion of the wheel** (driven by `requestAnimationFrame`):

| Setting | Value |
| --- | --- |
| Pace | 16° per second clockwise (about 22 s per turn) |
| Spin-up | The first ring drawn after the page loads starts at 150°/s and settles to its pace |
| Easing | each frame `speed += (target − speed)·min(1, dt·rate)`, with `rate` = 1.4 while `speed > target + 20`, otherwise 2.5; `dt` capped at 0.05 s |
| Pointing at a symbol | target 4°/s (only over a symbol, not anywhere on the ring) |
| Keyboard focus inside the ring | target 4°/s |
| ← / → keys | set speed to −90 / +90°/s, which eases back (with reduced motion: step one symbol) |
| Drag | the wheel follows the pointer's angle; on release it keeps the drag's smoothed velocity (`0.6·old + 0.4·new`, clamped to ±260°/s) and eases back. A click that ends a drag opens nothing |
| Off screen | paused (IntersectionObserver) |
| Leaving and coming back | the wheel carries on from where it was (rotation kept between visits) |
| Reduced motion | no rotation; animals upright |

**Clicking a symbol:** a ripple ring (orange, 0.5 s) then, after 180 ms, the **symbol sheet** (section 4.4). If nothing is built on that symbol yet, it goes straight to `#new-<symbol>`.

**Feedback on returning home:** if a symbol grew since it was last drawn, it plays **grow-in** from its old size. If you just created a thought, its symbol **pops** once the data has refreshed.

### 3.5 Centre mark: spiral with a cross

The middle of the ring holds only an icon: **a green spiral turning inward, with a black cross on top of it, the cross standing over the spiral** (its foot planted at the spiral's centre, its crossbar above the spiral). It is a link to `#numbers` with `aria-label` and `title` "Your numbers". There is no text and no box.

- Wrapper: absolutely centred, width 34% of the ring, square.
- SVG viewBox `-50 -50 100 100`, overflow visible.
- **Spiral:** an Archimedean spiral centred at (0, 12), 3.3 turns, outer radius 34, sampled in 260 steps (`r = t·34`, `angle = t·3.3·2π`, `t` from 0 to 1). Stroke `--green` 3.8, round caps, no fill. It **rotates clockwise** around (0, 12), one turn per 16 s, so its arms seem to flow inward.
- **Cross:** path `M0 -46V12M-15 -31H15` (a Latin cross: stem from the top down to the spiral's centre, crossbar above the spiral). Drawn twice: first a **halo** in `--paper` (stroke 15) so the cross reads as lying over the spiral, then the **line** in `--ink` (stroke 7). Round caps.
- Hover: the whole mark scales to 1.07 (spring easing `cubic-bezier(0.3, 1.6, 0.5, 1)`, 0.3 s) and the spiral darkens to `--green-ink`. Active: scale 0.95. Focus: 3 px orange outline, 8 px offset, round.

### 3.6 Under the ring

1. **Quote of the day:** one quote per local day (`dayNumber % count`, where `dayNumber = floor(Date.UTC(y, m, d) / 86 400 000)`), centred, max width 30 em. Up to eight quotes get a row of dot buttons (6 px dots; the current one is ink and scaled 1.25); more than eight get a "‹ n of m ›" pager. The quote text uses the handwriting font at 17 px, line height 1.45, balanced wrapping; the author is 13 to 14 px `--ink-2`. It fades in when it changes.
2. **Symbol key:** seven pill chips that wrap, centred, max width 640 px, gap 8 px. Each chip has a 30 px medallion icon and the symbol's name (Figtree 600 14 px), a 1.5 px `--hair-strong` border, a 40 px minimum height and `title` "Avarice (the toad)". Hover: green border and `--green-wash`; press: scale 0.95. Clicking does the same as clicking that symbol on the ring.
3. **Loose thoughts note** (only when some thoughts have no symbol): "2 thoughts aren't under a symbol yet. See all thoughts" (the second part is a link that opens All thoughts).

### 3.7 Panels (shared look)

- Border 2 px `--rule`, uneven radius `--wobble-a` (Study and reading uses `--wobble-b`), background `--panel`, bottom padding 16 px.
- Title bar: centred handwriting font 500 21 px, padding `14px 16px 12px`, bottom border 2 px `--rule`.
- Body: padding `14px 16px 0`, gap 12 px.

### 3.8 Checklist panel

- Status line "2 of 4 done" (or "Nothing on the list yet") in 14.5 px `--ink-2`, above an 8 px rounded **meter** (`--blue-wash` track, `--blue` fill, width animates 0.3 s).
- Task rows: editable text (one-line wrapping field: Enter saves and leaves the field, Escape restores the old text, an empty value is restored), a **round check** on the right (from the sketch's `[o]`), and a quiet × to delete. Rows are separated by 1 px `--hair` lines; done tasks are `--ink-3` with a line through.
- Round check: 40 × 40 hit area, 24 px circle with a 2 px `--rule` border; hover turns the border blue; checked fills `--blue` with an `--on-blue` tick; keyboard focus shows a 3 px orange outline. Ticking plays **check-pop**.
- Add row: input "Add a task" (max 200) and an "Add" button (plus icon). New rows arrive with a rise.
- "Clear finished tasks" link: removes done tasks with Undo ("Cleared 2 finished tasks."). Deleting a task: "Task deleted." with Undo.

### 3.9 Study and reading panel

Two groups divided by a hairline, each with a handwriting `h3` and a meta line on the right.

**Study**: meta "1 h 55 min in the last 7 days" (or "Log time as you study").
- Subject rows: the editable name (handwriting font), a meta line ("2 h studied" or "Not started yet"), a "+15 min" small button that logs 15 minutes and floats "+15 min" up from the button, and a quiet × that removes the subject with Undo ("Subject removed. Time you logged still counts.").
- Add row: "Add a subject to study" (max 120). Empty state: "Enter a subject you want to study."
- Minutes format: "45 min", "1 h", "1 h 30 min".

**Reading**: meta "94 pages in the last 7 days".
- Books being read: a grid of cards (`minmax(min(100%, 260px), 1fr)`). Each has the title (handwriting font), author, a ••• button that opens the book dialog, a progress meter (when total pages are known), "Page [number input] of 352", the percentage, and a "+10" button that logs ten pages and floats "+10".
- "Want to read" queue rows with a "Start" ghost button.
- A "Finished (n)" disclosure listing finished books with the date finished.
- "+ Add a book" ghost button. Empty state: "Add what you're reading and log pages as you go."
- **Book dialog** fields: Title (required, max 200), Author (max 120), Total pages (hint "Leave empty if you don't know."), Current page (when editing), Status (Reading now / Want to read / Finished). Buttons: Remove (with a confirm that says logged pages still count; then the toast "Book removed."), Cancel, and "Save book" or "Add book".

### 3.10 Itinerary panel (simple format)

The owner's format:

```
Thinking
    [ a field to write in ]
Feeling
    [ # the day's number of entries ]
Willing
    [ a description ]
```

- **Day navigation:** previous and next icon buttons around the day label (handwriting font 600 17 px: "Today", "Yesterday", "Tomorrow" or "Wed, Nov 18"). A "Back to today" link appears on any other day. Changing day slides the parts in from the side you moved towards (0.35 s) and dims them to 0.45 opacity while the day loads.
- Each part has a header: a small line glyph (Thinking: a ring with a dot; Feeling: a wave; Willing: an arrow), then the name in the handwriting font 600 17 px. Parts are separated by hairlines with 14 px of space above.
- **Thinking:** a one-line field that grows with its text (placeholder "A thought for the day…"), **one per day**. It saves 700 ms after you stop typing and shows "Saving…", "Saved" or "Not saved yet". Typing for a day you are leaving is saved straight away. Fields are read-only while a new day loads. Field style: min height 46 px, padding `10px 12px`, 1.5 px dashed `--hair-strong` border, 12 px radius, handwriting font 16/1.5; focus turns the border solid ink with a 3 px orange outline.
- **Feeling:** a box (`--wash` background, 1.5 px `--hair` border, 12 px radius, min height 46 px) showing the **number of entries that day** in Figtree 600 28 px with tabular numbers, followed by "entry today" / "entries today" / "entries yesterday" / "entries on Wed, Nov 18". Entries are the thoughts started or worked on (a layer written or changed) that local day. The number updates by itself when you come back from writing and gives a little **bump** when it changes.
- **Willing:** a "This week" (or "Week of Nov 16") pill on the right of the header (`--blue-wash`, 12.5 px bold), and a field like Thinking's (placeholder "Describe what you'll do this week…") that holds **one description per week**, Monday to Sunday.

---

## 4. Other pages and dialogs

### 4.1 New thought (`#new`, `#new-<symbol>`)

The thought page (4.2) with nothing saved yet: an empty name field focused, a single draft layer 1 (built on the symbol from the address, if any), and the meta line "A new seed on Avarice. Name it, write the first layer, then save with ◇ or the spiral." (without "on Avarice" when there is no symbol).

### 4.2 A thought (`#thought-<id>`)

**Page:** max width 1260 px, padding like Home. From 980 px up, two columns `minmax(0, 1.12fr)` and `minmax(0, 1fr)` with a 40 px gap: the drawing on the left (sticky at 84 px from the top), the card on the right. Below that, one column with the drawing first.

**Head:**
- Name: a one-line textarea that grows with its text, handwriting font 600 `clamp(28px, 4.2vw, 44px)`, placeholder "Name of thought". Enter moves to the layer title (or leaves the field if the layer already has one); line breaks are stripped. Hover shows the `--wash` background; focus shows a 2 px orange outline.
- Meta (`--ink-2`): "3 layers, started on Avarice. Started Nov 22." ("Just a seed so far" when no layer is saved; " Name not saved yet." is appended while the name has unsaved changes).

**The loops drawing** (SVG, size 520, centre 260):

```
MAX_R = 226 (layer 1, the outermost loop)      INNER_MIN = 44 (stays clear of the seed)
step = min(32, (226 − 44) / max(n − 1, 1))     radius(i) = 226 − i·step    (i = 0 for layer 1)
period(i) = max(4.5, 13 − 1.6·i) seconds per turn (deeper loops turn faster)
k = max(1, 0.8 · 520 / renderedWidthPx)        (marks stay legible when the drawing is small)
```

- Each loop is a group (role `button`, `tabindex 0`, label "Layer 2: [title]" plus " (not saved yet)" when unsaved) that **rotates clockwise around the centre** (`transform-origin: 260px 260px`, `orbit` animation with that loop's period). It contains:
  - an invisible hit stroke (width `max(10, 0.85·step)`) that selects the layer;
  - the line: a hand-wobbled circle (120 points, `r·(1 + 0.007·sin(3t + s) + 0.004·sin(5t + 1.7s))`), stroke `--rule` 2.2 px. **Draft** (unsaved) loops are dashed `7 8`. Hover or focus thickens the line to 3.6 px. The **active** loop (the layer open in the card) is `--orange` 4 px;
  - **the layer's animal:** a medallion of radius `20·k` placed on the loop at angle `−90° + (i·137.5° mod 360°)` and tilted head-outward (`rotate(angle + 90)`), so it rides and turns with its loop. Rim green 2.5; an unsaved layer's animal is at 60% opacity with a dashed `--ink-3` rim; on the active loop the rim is orange 3.5. A layer with no symbol shows a small circle instead (r `6.5·k`, `--panel` fill with a blue stroke; filled `--blue` once saved). With reduced motion, animals stand upright.
- **Layer number:** a small orange-wash pill (orange 1 px border, ink bold number) at the bottom of the active loop. It does not turn.
- **The seed** in the middle: a leaf shape `M0 -15C10 -9 10 9 0 15C-10 9 -10 -9 0 -15Z` in `--green-ink`, rotated −28°, with a pale highlight stroke `M-3 -8C0 -3 0 3 -3 8`, breathing (scale 1.18 every 2.6 s).
- The viewBox is cropped vertically to the outer loop (plus `16·k`) so the caption sits right under it.
- **Caption** under the drawing: "Layer 3" (small, bold, `--ink-2`) and the layer title in the handwriting font. Pointing at another loop shows that layer in muted colour. With no layers: "Write the first layer to begin."
- Clicking a loop opens that layer in the card.

**The layer card:**
- Card: 2 px `--rule` border, `--wobble-a` corners, padding `16px 16px 14px 22px`, gap 8 px. Behind it, up to three **stack edges** (copies of the card's outline offset 8, 16 and 24 px down-right) show how many deeper layers exist, as in the sketch.
- Header row: "Layer 2 of 3" and the save state on the right ("Saved", "New layer", or "Unsaved changes" in ink with a pulsing orange dot).
- **Built on** (radio group): legend "Built on Envy (the snake)", or "What is this layer built on?" when none is picked. Seven 48 px round options (40 px on phones, all on one line) with 34 px medallions (30 px on phones). The chosen option is ringed by 3 px green; once one is chosen the others drop to 50% opacity (full again on hover); hover scales 1.08; keyboard focus shows an orange outline. Picking marks the layer as changed and pops that loop's animal in the drawing. Picking for layer 1 also moves the thought's own symbol.
- Title: one-line textarea, handwriting font 600 `clamp(20px, 2.2vw, 24px)`, with a placeholder prompt for its depth (appendix B). Enter moves to the details. Beside it on the right, the **◇ button** (save the whole thought).
- Details: textarea that grows with its text, 17/1.6, min height 9.5 em, with the depth's second prompt as placeholder. Ctrl/⌘ + Enter saves the layer. Beside it on the right, the **spiral button** (save this layer), green.
- Hint pill (orange wash) for blocked actions: "Write something in this layer first, then save it." / "Write something in this layer first, then go deeper."
- Footer: **Deeper** (a green pill: 2 px green border, `--green-wash` fill, `--green-ink` text, handwriting font 600 19 px, a spiral icon; min height 46 px), a "Back to layer 1" link when not on layer 1, and a quiet trash icon on the right to delete the layer.
- Legend line: "◇ saves the whole thought" and "(spiral) saves this layer" in small `--ink-2` text.
- Moving deeper slides the new card in from the lower right (0.34 s); moving back slides it in from the upper left (0.3 s).

**Save model (MUST):**
- Nothing is written until you save. **◇** saves the name and every changed layer (with their symbols); **the spiral** saves the open layer; **Deeper** saves the open layer, then opens the next one, or a new draft layer **built on the same symbol as the layer above it**.
- The first save of a new thought creates it (name = the typed name, or layer 1's title, or "Untitled thought"; symbol = layer 1's symbol), then replaces the address with `#thought-<id>`.
- Saves run one after another (a promise queue), so they never overlap. Going home waits for the last save before refreshing the ring.
- Feedback: the spiral icon spins once (0.7 s) and the toast says "Layer 2 saved. The thought grew a ring." (or "Layer 2 saved."); ◇ sends out eight green rays, flashes green, and the toast says "Thought saved.". The drawing plays **ring-grow** on new loops.
- **Leaving with unsaved work** asks first, in a dialog: "Save before you go?" / "Some of this thought isn't saved yet." with "Discard changes" (danger text, left), "Keep editing", and "Save thought" (primary). The browser's own unload prompt covers reloads and closing the tab.
- Delete layer: if it has writing, confirm "Delete layer 2?" / "What you wrote in this layer will be gone, and its ring with it." ("Delete layer", danger). Deeper layers move up one. Removing the last layer leaves a seed. Toast "Layer deleted.".
- Delete thought (danger ghost button at the bottom, shown once saved): confirm "Delete this thought?" / "“Name” and all 3 layers will be deleted. This can't be undone." Toast "Thought deleted.", back home.
- The page remembers the last layer you had open for each thought during the browser session.

### 4.3 Your numbers (`#numbers`)

- Page: max width 1160 px. One panel (2 px ink border, `--wobble-b`) titled "Your numbers" (an `h1`, handwriting font 600 `clamp(28px, 4.2vw, 40px)`).
- **Six tiles** in a grid of 1 px `--hair` lines inside a 14 px rounded frame: two columns, or three when the panel is at least 500 px wide. Each tile has a label (14 px 600 `--ink-2`), a value (Figtree 600 `clamp(26px, 3vw, 32px)`, tabular), an optional unit (16 px `--ink-2`) and a note (13.5 px `--ink-2`):

| Label | Value | Note |
| --- | --- | --- |
| Thoughts | total | "3 new in the last 7 days" |
| Layers | total | "3.3 per thought on average" |
| Deepest thought | deepest layer count, unit layer/layers | that thought's name (cut to 34 characters with an ellipsis) or "Save a layer to start one growing" |
| Tasks done today | count | "2 still open" |
| Pages this week | pages in the last 7 days | "plus 1 h 55 min of study", or "1 book finished" / "2 books finished" |
| Streak | current days, unit day/days | "Best run: 6 days" |

- **Activity, last 14 days** (beside the tiles when the panel is at least 820 px wide, split 3 : 2; otherwise below). Caption: "Activity, last 14 days" (bold) / "Layers added, tasks done, pages logged". Bars up to 24 px wide with 4 px rounded tops in `--blue-soft`; today's bar `--blue`. Value labels sit above today's bar and the tallest bar. Axis line in `--hair-strong`; tick labels for the first day ("Nov 9") and "Today". Pointing at a column shows a dark tooltip ("5 steps", "Yesterday") and highlights the bar. An off-screen table repeats the numbers for screen readers. Bars are drawn at real pixel size and redrawn only when the box really changes size.
- On arrival the values **count up from zero** (750 ms, ease-out cubic) and the bars **grow** from the baseline (0.7 s, staggered 35 ms per bar). The stats are refreshed on arrival.

### 4.4 Symbol sheet (dialog)

Opened from a symbol on the ring or in the key, when something is built on it.

- Title: the symbol's name ("Envy").
- Head: an 84 px medallion and "The snake. 2 thoughts so far, 3 layers built on it."
- List: the thoughts that **start on** this symbol **or have a layer built on it**, most recently changed first. Rows as in All thoughts.
- Footer: primary button "+ Start a new thought" → `#new-<symbol>`.

### 4.5 Other dialogs, toasts and undo

- **Dialogs** are native `<dialog>` elements opened modally, **a new element every time** (so one closing never affects the next). Card: 2 px ink border, `--wobble-a`, padding `16px 20px 20px` (`14px 16px 16px` on phones), gap 16 px, max height `100dvh − 40px` with scrolling. Width `min(520px, 100vw − 24px)`; wide dialogs `min(720px, 100vw − 24px)`. Backdrop `rgb(18 20 24 / 0.5)`; clicking the backdrop closes. Header: an `h2` and a × icon button. Focus goes to the first field, otherwise the first footer button.
- **Confirm dialog:** a message, Cancel and a confirm button (danger red or primary ink).
- **All thoughts** (wide): title "All thoughts (6)"; a search field ("Search thoughts") and a sort select (Recently changed / Deepest first / Oldest first); rows with the thought's 34 px medallion (or, without a symbol, a 36 px depth chip: a circle with a green border filled from the depth ramp, showing the layer count), the name (handwriting font 600 17 px) and a meta line "Pride. 7 layers. Changed Nov 18."; footer "+ New thought" → `#new`. Empty states: "No thoughts yet. Start one below." / "No thought matches that search."
- **Settings** (wide): "App name" (an inline form with Save; toast "Name saved."); "Quotes in the ring" (a list with × buttons; an add form with a quote textarea (max 400) and an author field (max 120), button "+ Add quote"); "Your data": on the server, "Download a copy (JSON)" and "Erase all entries"; in the demo, "This demo keeps your changes in this browser only." and the erase button. Erasing asks "Erase all entries?" / "Every thought, layer, task, plan, book and the history behind your numbers will be deleted. Your app name and quotes stay." ("Erase everything"), then toasts "All entries erased. A clean start."
- **Toasts:** fixed, bottom centre 20 px; an ink card with paper text (15 px, 14 px radius, shadow `0 10px 30px rgb(0 0 0 / 0.2)`), with an optional bold action button ("Undo"). Errors use the danger colour and stay 7 s; others 5 s. They slide up and fade in over 0.2 s.
- **Deferred delete:** remove from the screen at once, show the toast with Undo, and call the server when the toast ends (or immediately when leaving the page). Undo puts the item back in its original order.

---

## 5. Visual design system

### 5.1 Personality

A hand-drawn sketchbook (black ink outlines, uneven corners, a handwriting display font, three marker colours) meeting small pixel-art tokens (the seven animals). Calm, white-paper surfaces; colour is used for meaning (green = growth and thoughts, blue = progress and done, orange = focus and "you are here"). Dark mode follows the device through `light-dark()`.

### 5.2 Colour tokens (light / dark)

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--paper` | `#ffffff` | `#1b1e22` | page background, halos |
| `--panel` | `#ffffff` | `#212429` | panels, cards, inputs |
| `--ink` | `#1e1e1e` | `#ecebe8` | text, primary buttons, the cross |
| `--ink-2` | `#4d5258` | `#b8bcc2` | secondary text |
| `--ink-3` | `#666b72` | `#959ba2` | quiet icons, placeholders, empty rims |
| `--rule` | `#1e1e1e` | `#c9cac6` | 2 px outlines, loop lines, the track |
| `--hair` | `#e6e8eb` | `#33383e` | hairlines |
| `--hair-strong` | `#c4c8cd` | `#4d535b` | input borders, chips |
| `--wash` | `#f3f5f7` | `#2a2e34` | hover backgrounds, the Feeling box |
| `--green` | `#2f9e44` | `#69db7c` | symbol rims, spiral, Deeper |
| `--green-ink` | `#237032` | `#8ce99a` | Deeper text, seed |
| `--green-wash` | `#ebfbee` | `#1d3324` | Deeper and chip hover backgrounds |
| `--on-green` | `#ffffff` | `#0f2a17` | text on green |
| `--blue` | `#1971c2` | `#74c0fc` | checks, meters, today's bar, links |
| `--blue-soft` | `#a5d8ff` | `#335d7f` | chart bars |
| `--blue-wash` | `#e7f5ff` | `#1c3347` | meter tracks, week pill |
| `--on-blue` | `#ffffff` | `#0d2438` | tick on blue |
| `--orange` | `#f08c00` | `#ffa94d` | focus outlines, active loop, hover rims, ripples |
| `--orange-wash` | `#fff4e6` | `#3a2a14` | hints, sample note, layer number pill |
| `--danger` | `#c92a2a` | `#ff8787` | destructive actions, error toasts |
| `--on-danger` | `#ffffff` | `#2a0d0d` | text on danger |

Depth ramp (for depth chips of thoughts without a symbol; one hue, deeper = stronger): `--depth-1` … `--depth-8` = `#ebfbee #d3f9d8 #b2f2bb #8ce99a #69db7c #40c057 #2f9e44 #237032` (light) / `#1f3326 #23402c #275233 #2b6e3a #40a256 #51cf66 #69db7c #b2f2bb` (dark), with text `--on-depth-soft` for 1 to 4, `--on-depth-bright` for 5 to 7 and `--on-depth-strong` for 8.

Symbol tints (circle fill behind each animal; the same in both themes so the animals keep their contrast, and they read as lit tokens on dark): avarice `#fff3bf`, envy `#e9fac8`, wrath `#ffe3e3`, sloth `#e7f5ff`, gluttony `#ffe8cc`, lust `#f3d9fa`, pride `#e5dbff`.

### 5.3 Typography

- **Shantell Sans** (variable weight; handwriting): app name, panel titles, part names, thought names, layer titles, notes, quotes, the day label, Deeper, book and subject names. Fallbacks: `'Segoe Print', 'Bradley Hand', ui-rounded, system-ui, sans-serif`.
- **Figtree** (variable weight; UI): everything else. Fallbacks: `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`.
- Body 16/1.55. Sizes in use: 12.5, 13, 13.5, 14, 14.5, 15, 16, 17, 19, 21, 24, 28 to 44 (clamped page titles). Buttons are Figtree 600 15 px (14 px small). Numbers use tabular figures.
- Sentence case everywhere. No all-caps labels.

### 5.4 Shape, lines and spacing

- Outlines: 2 px `--rule` on panels, cards, dialogs and buttons. Hairlines: 1 px `--hair`.
- Hand-drawn corners (each box slightly uneven):
  - `--wobble-a: 22px 18px 24px 19px / 19px 23px 18px 22px`
  - `--wobble-b: 19px 24px 18px 23px / 23px 18px 22px 19px`
  - `--wobble-c: 26px 22px 28px 23px / 23px 27px 22px 26px`
- Pills (fully rounded) for Deeper, chips, the week tag and the demo flag. 10 to 14 px radius for inputs and small boxes.
- Touch targets are at least 44 px on coarse pointers (`@media (pointer: coarse)` raises small buttons and icon buttons to 44 × 44).

### 5.5 Components

- **Buttons:** `.btn` is 44 px high, 16 px horizontal padding, 2 px ink border, 12 px radius, panel background (hover `--wash`). `.btn.small` is 40 px high with a 10 px radius. `.btn.ghost` has no border or background (hover `--wash`). `.btn.primary` is an ink fill with paper text (hover `--ink-2`). `.btn.danger` is a danger fill.
- **Icon buttons:** 40 × 40, 10 px radius, `--ink-2` (quiet variant `--ink-3`), hover `--wash` with ink.
- **Link buttons:** blue Figtree 600 14 px, underlined with a 3 px offset.
- **Inputs:** min height 44 px, padding `8px 12px`, 2 px `--hair-strong` border, 10 px radius; on focus the border turns ink and a 3 px orange outline appears (1 px offset).
- **Focus** is always visible and orange.
- **Icons:** 24-unit line icons, 2 px round stroke, `currentColor`: spiral, diamond, check, plus, close, chevron left/right, back, list, gear, trash, more (•••), dot, book, thinking (ring with a dot), feeling (wave), willing (arrow), chart.

---

## 6. Pixel-art symbols

### 6.1 Format

Each symbol has an `id`, `name`, `animal`, `tint`, a `palette` (one letter per colour) and `rows`: **16 strings of 16 characters**, where `.` is see-through and every other letter is a palette colour. The data is shared by the server (to validate symbol ids), the browser and the demo. The complete art is in appendix A.

### 6.2 Rendering (MUST)

- Convert each sprite to SVG: for every colour, merge horizontal runs of the same letter into rectangles inside **one path per colour** (`M x y h w v 1 h −w Z`). Extend each run by a 0.04 overlap to the right and below so no background shows through between pixels. Cache the paths per symbol.
- **Medallion** (centred on 0, 0, radius r):
  1. a circle of radius r filled with the symbol's tint;
  2. the sprite scaled to **1.3·r** across, centred. A square 1.3 r wide reaches no further than 0.92 r from the centre, so **the picture always stays inside the circle**;
  3. a rim circle of radius r (no fill; the stroke is set by context).
- Moving medallions (the ring, the loops) use normal anti-aliasing so motion stays smooth. Still icons (lists, chips, the picker, the sheet) use `shape-rendering: crispEdges` for sharp pixels. Icon rim: `--rule` 2 units in a 40-unit viewBox with r 18.5.
- Sizes in use: ring 34 to 64 units (scaled with k); loops 20·k; picker 34 px (30 px on phones); key chips 30 px; list rows 34 px; symbol sheet 84 px.
- Labels: "Avarice (the toad)" (name, then "the" and the animal in lower case).

---

## 7. Motion catalogue

Every animation MUST be switched off when the device asks for reduced motion (`@media (prefers-reduced-motion: reduce)`: all transitions and animations off). The ring and the loops then stand still and the animals stand upright.

| Name | Where | Trigger | Spec |
| --- | --- | --- | --- |
| Wheel | Home ring | always | rAF rotation, 16°/s clockwise; animals turn with it (head outward); see 3.4 |
| Spin-up | Home ring | first draw after page load | starts at 150°/s, eases down to 16°/s (rate 1.4 while far above pace) |
| Slow on point | Home ring | pointer over a symbol, or keyboard focus | target 4°/s |
| Drag momentum | Home ring | drag release | keeps the drag's velocity (±260°/s cap), eases back |
| Breathe | Ring symbols | always | `transform: scale(1.05)` at 50%, 4.8 s ease-in-out infinite, delay `−0.7s × index` |
| Point at symbol | Ring symbols | hover/focus | `scale: 1.14`, 0.3 s `cubic-bezier(0.3, 1.6, 0.5, 1)`; rim orange; name tag fades in 0.15 s |
| Ripple | Ring symbols | click | an orange 3 px circle at the symbol's radius scales to 2.2 and fades out, 0.5 s ease-out; navigation after 180 ms |
| Grow-in | Ring symbols | grew since last drawn | `scale` from old/new size → 1.12 at 60% → 1, 1.1 s `cubic-bezier(0.2, 1.4, 0.4, 1)` |
| Pop | Ring symbol, loop animal | new thought on it / animal just picked | `scale` 1.3 at 35%, 0.96 at 70%; 0.9 s (ring) / 0.8 s (loop), `cubic-bezier(0.2, 1.5, 0.4, 1)` |
| Inward spiral | Centre mark | always | rotate 360° clockwise around the spiral's centre, 16 s linear infinite |
| Mark hover | Centre mark | hover / press | `scale: 1.07` (0.3 s spring) / `0.95` |
| Loops turn | Thought drawing | always | each loop rotates 360°, `max(4.5, 13 − 1.6i)` s per turn, linear infinite; its animal rides along |
| Ring-grow | Thought drawing | a new or saved loop | line from `scale: 1.3; opacity: 0` → normal, 0.9 s `cubic-bezier(0.25, 1.45, 0.45, 1)` |
| Seed breathe | Thought drawing | always | `scale(1.18)` at 50%, 2.6 s ease-in-out infinite |
| Card from deeper | Layer card | going deeper | from `opacity 0; translate(16px, 16px)`, 0.34 s `cubic-bezier(0.2, 0.7, 0.2, 1)` |
| Card from shallower | Layer card | going back | from `opacity 0; translate(−10px, −10px)`, 0.3 s, same easing |
| Spin once | Spiral save button | layer saved | icon rotates 360°, 0.7 s `cubic-bezier(0.3, 0.9, 0.3, 1)` |
| Save flash | ◇ button | thought saved | green background, paper icon for 0.9 s (0.2 s transitions) |
| Burst | ◇ button | thought saved | 8 green rays (3 × 12 px) shoot from 10 to 34 px out and fade, 0.7 s `cubic-bezier(0.2, 0.8, 0.2, 1)`; pinned to the page so a re-render can't cut it |
| Float text | +15 min, +10 | logging | the label rises from the button and fades, 0.9 s ease-out |
| Unsaved dot | Layer card | unsaved changes | orange 8 px dot, opacity to 0.35 at 50%, 1.6 s infinite |
| Page enter | Every view | route change | children rise from `opacity 0; translate 0 14px`, 0.45 s; home and thought grids 0.55 s with delays 0.05 s (ring), 0.12 s (left column, drawing), 0.2 s (right column, card) |
| Arrive | New rows | added | the same rise, 0.35 s |
| Check pop | Round checks | ticked | the check box scales from 0.4, 0.4 s `cubic-bezier(0.3, 1.8, 0.5, 1)` |
| Day slide | Itinerary | changing day | from `opacity 0; translate ±18px 0`, 0.35 s |
| Count bump | Feeling number | the count changed | `translate 0 −5px; scale 1.15` at 40%, 0.45 s `cubic-bezier(0.3, 1.8, 0.5, 1)` |
| Quote fade | Quote | changed | fade in 0.5 s |
| Count-up | Numbers tiles | page opened / data changed | 750 ms, ease-out cubic, from the last shown value (zero on arrival) |
| Bar grow | Activity chart | page opened / data changed | `scale: 1 0` → 1 from the baseline, 0.7 s, +35 ms per bar |
| Toast | Toasts | shown / hidden | opacity and `translate` (16 px) over 0.2 s |
| Brand orbit | Top bar mark | always | the green dot orbits, 6 s linear infinite |
| Press | Buttons, checks, dots | active | `scale: 0.94`, 0.12 s |
| Meter | Progress meters | value changed | width 0.3 s ease |

---

## 8. Data and API

### 8.1 Database

SQLite file (default `data/app.db`), WAL mode, foreign keys on. The schema is built by **append-only migrations** tracked in `PRAGMA user_version`; each runs once inside a transaction. Never edit a migration that has shipped; add a new one. Timestamps are UTC ISO strings. Days are local calendar days `YYYY-MM-DD`; a week is named by its Monday.

Current tables (after migrations 1 to 4):

```sql
settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)            -- app_name, sample_data ('1')
thoughts (id INTEGER PRIMARY KEY, name TEXT NOT NULL, core_reached INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
          symbol TEXT CHECK (symbol IN ('avarice','envy','wrath','sloth','gluttony','lust','pride')))
layers   (id INTEGER PRIMARY KEY, thought_id INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE,
          depth INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '',
          is_insight INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
          symbol TEXT CHECK (symbol IN ('avarice','envy','wrath','sloth','gluttony','lust','pride')),
          UNIQUE (thought_id, depth))
tasks    (id INTEGER PRIMARY KEY, text TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL,
          done_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)
day_notes  (day TEXT PRIMARY KEY, thinking TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)   -- Itinerary: Thinking
week_notes (week TEXT PRIMARY KEY, willing TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)   -- Itinerary: Willing (Monday)
subjects (id INTEGER PRIMARY KEY, name TEXT NOT NULL, minutes_total INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'studying' CHECK (status IN ('studying','done')),
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL)
readings (id INTEGER PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL DEFAULT '', total_pages INTEGER,
          current_page INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'reading' CHECK (status IN ('to-read','reading','finished')),
          finished_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)
quotes   (id INTEGER PRIMARY KEY, text TEXT NOT NULL, author TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)
events   (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ref_id INTEGER, amount INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL)                              -- indexed on created_at and (kind, ref_id)
habits, habit_checks                                             -- legacy (a removed habit checklist); unused, kept so no data is lost
```

Migration history in brief: 1 = initial schema (including `itinerary_items`); 2 = `day_notes`, `subjects`, Willing items keyed by Monday; 3 = `thoughts.symbol`, habits tables, `week_notes`, itinerary items turned into habits, `itinerary_items` dropped; 4 = `layers.symbol`, existing layers take their thought's symbol.

**Rules:**
- A thought sits under the symbol of its **first layer**. Creating or changing layer 1's symbol, or deleting layer 1 (so the next layer becomes first), sets `thoughts.symbol` to that layer's symbol when it has one.
- Deleting a layer moves deeper layers up one, one row at a time so the unique (thought, depth) rule is never broken.

### 8.2 Events and the numbers

`events` is the history behind the numbers, so counts survive clearing tasks. Kinds: `thought_created`, `layer_added`, `insight_marked`, `core_reached`, `task_done`, `pages_read` (amount = pages, may be negative when corrected), `book_finished`, `study_logged` (amount = minutes); legacy `itinerary_done`, `habit_done`. Reversing an action (un-ticking a task, un-finishing a book, removing an insight) deletes its most recent matching event.

All day-based numbers use the **viewer's time zone** (the browser sends an IANA name):

- **activity[d]** = number of events with amount > 0 on local day d (last 14 days).
- **streak.current** = consecutive days with activity ending today, or ending yesterday if today has none yet. **streak.best** = the longest run.
- **pagesThisWeek / studyThisWeek** = sums of `pages_read` / `study_logged` amounts over today and the 6 days before it.
- **tasks.doneToday** = `task_done` events today.

### 8.3 API

JSON everywhere. Errors: `{ "error": { "message": "…" } }` with 400 (validation), 404 ("Thought not found." and so on) or 500 ("Something went wrong on the server. Check the terminal for details."). Unknown `/api` routes answer 404 "No such API route." A body that isn't valid JSON answers 400 "The request body must be valid JSON."

| Method and path | Body | Notes |
| --- | --- | --- |
| `GET /api/health` | | `{ ok, mode: 'server' }` |
| `GET /api/thoughts` | | newest change first: `id, name, symbol, layerSymbols {symbol: count}, coreReached, layerCount, insightCount, exploredCount, createdAt, updatedAt` |
| `POST /api/thoughts` | `{ name, symbol?, layers?: [{ title, details, symbol }] }` | up to 50 layers; symbol defaults to layer 1's; logs `thought_created` and `layer_added` per layer; returns the full thought |
| `GET /api/thoughts/:id` | | the thought with `layers` (`id, depth, title, details, symbol, isInsight, createdAt, updatedAt`) |
| `PATCH /api/thoughts/:id` | `{ name?, symbol?, coreReached? }` | the name can't be empty |
| `DELETE /api/thoughts/:id` | | its layers go with it |
| `POST /api/thoughts/:id/layers` | `{ title?, details?, symbol? }` | the next depth (Deeper); logs `layer_added` |
| `PATCH /api/layers/:id` | `{ title?, details?, symbol?, isInsight? }` | changing layer 1's symbol moves the thought |
| `DELETE /api/layers/:id` | | deeper layers move up; its events are removed |
| `GET /api/thoughts-of-day?day=YYYY-MM-DD&tz=…` | | thoughts started, or with a layer written or changed, that local day; adds `startedThatDay`, `lastActivityAt` (Feeling counts these) |
| `GET /api/tasks` | | by position |
| `POST /api/tasks` | `{ text }` | max 200 |
| `PATCH /api/tasks/:id` | `{ text?, done? }` | ticking logs `task_done`, un-ticking removes it |
| `DELETE /api/tasks/:id` | | |
| `POST /api/tasks/clear-done` | | `{ deleted }`; events are kept |
| `GET /api/notes/:day` | | `{ day, thinking, updatedAt, week, willing, willingUpdatedAt }` |
| `PUT /api/notes/:day` | `{ thinking?, willing? }` | Thinking is kept for the day, Willing for that day's week (max 20 000 each, not trimmed) |
| `GET /api/subjects` | | studying first, then most recently changed |
| `POST /api/subjects` | `{ name }` | max 120 |
| `PATCH /api/subjects/:id` | `{ name?, status? }` | status `studying` or `done` |
| `POST /api/subjects/:id/log` | `{ minutes }` | 1 to 1440; adds to the total, sets `studying`, logs `study_logged` |
| `DELETE /api/subjects/:id` | | logged time still counts |
| `GET /api/readings` | | reading, then to-read, then finished; newest change first within each |
| `POST /api/readings` | `{ title, author?, totalPages?, status? }` | status `to-read` or `reading` |
| `PATCH /api/readings/:id` | `{ title?, author?, totalPages?, currentPage?, status? }` | progress rules below |
| `POST /api/readings/:id/log` | `{ pages }` | 1 to 5000; adds to the current page |
| `DELETE /api/readings/:id` | | logged pages still count |
| `GET/POST /api/quotes`, `PATCH/DELETE /api/quotes/:id` | `{ text, author? }` | text max 400, author max 120 |
| `GET /api/settings`, `PATCH /api/settings` | `{ appName?, sampleData? }` | name max 40, not empty |
| `GET /api/stats?tz=…&days=14` | | days 1 to 90; returns `today, thoughts {total, newThisWeek, coresReached}, layers {total, averageDepth, deepest {thoughtId, name, depth}}, insights {total}, tasks {doneToday, open}, study {minutesThisWeek, subjects}, reading {pagesThisWeek, pagesTotal, booksFinished, inProgress}, streak {current, best}, activity [{day, count}]` |
| `GET /api/export` | | every table as a JSON download `thought-tracker-YYYY-MM-DD.json` |
| `POST /api/erase` | `{ "confirm": "ERASE" }` | deletes all entries; keeps the app name and quotes |

**Reading progress rules:** the page is capped at the total; setting `finished` jumps to the last page; reaching the last page finishes the book; logging pages on a to-read book starts it; lowering the page of a finished book (without a status) puts it back to reading. Each page change logs `pages_read` with the difference; becoming finished logs `book_finished`; leaving finished removes it.

**Validation messages** (one helper each): "{Label} is required.", "{Label} must be text.", "{Label} can't be empty.", "{Label} must be {max} characters or fewer.", "{Label} must be a whole number from {min} to {max}.", "{Label} must be true or false.", "{Label} must be one of: a, b, c.", "{label} must be a date like 2026-11-17.", "Symbol must be one of: avarice, envy, wrath, sloth, gluttony, lust, pride."

### 8.4 Sample data (new databases, and the demo)

Seeded unless `SAMPLE_DATA=false`; timestamps are spread over the last three weeks so the chart and streak have something to show (current streak 5, best 6). The app name is "Inward".

| Thought | Starts on | Layers (built on) |
| --- | --- | --- |
| Needing to be the one who knows | Pride | 7: pride, pride, pride, envy, pride (insight), wrath, pride |
| Her good news stung | Envy | 2: envy, sloth |
| Why I keep putting off the big project (core reached) | Sloth | 4: sloth, sloth, pride (insight), sloth |
| Filling up on news before breakfast | Gluttony | 2: gluttony, gluttony (insight) |
| Snapping at small things | Wrath | 3: wrath, wrath, wrath (the third is still empty) |
| Keeping things I never use | Avarice | 2: avarice, avarice |

Lust has nothing, to show an empty symbol. Also: four tasks (two done today); today's Thinking ("What if the big project is really three smaller ones?" / "Start with the part I already understand."); this week's Willing ("Thirty minutes on the project each day, a walk before screens, and one honest no."); two study subjects with logged time; four books (Meditations and Walden being read, Siddhartha to read, Letters to a Young Poet finished); five public-domain starter quotes (appendix C).

---

## 9. Copy and voice

- Plain, warm, first-person-friendly. Sentence case. No exclamation marks. Name things by what people do ("Start a new thought", "Save thought", "Back to today").
- An action keeps its name through the flow (the button "Save thought" leads to the toast "Thought saved.").
- Errors say what happened and what to do, without apology: "Can't reach the server. Check that it's running (npm start), then try again."
- Empty states invite action: "Write the first layer to begin.", "Enter a subject you want to study."
- Curly quotes and apostrophes (’ “ ”) and the ellipsis character (…).
- Numbers with units read naturally: "1 thought", "3 layers", "1 h 55 min", "4 days in a row".

---

## 10. Accessibility (MUST)

- Real buttons and links; SVG controls have `role="button"`, `tabindex="0"`, labels, and Enter/Space handling.
- Visible orange focus on everything; a skip link to `#main`.
- Every icon-only button has an `aria-label`; decorative SVGs are `aria-hidden`.
- Live regions for the day label, note save states, the Feeling count and the toast host.
- The chart has an off-screen table; tiles use real text.
- Colour is never the only signal (empty symbols are dashed, unsaved loops dashed and faded, the unsaved state has words).
- 44 px touch targets on coarse pointers; nothing smaller than 13 px text except small bold pills (the week tag at 12.5 px, the demo flag at 12 px on phones).
- Respect reduced motion fully (section 7). Respect the colour scheme (light and dark).

---

## 11. Acceptance checklist

API (automated tests on an in-memory database):
- A new thought starts as a seed; each added layer takes the next depth; deleting a middle layer moves deeper ones up.
- A thought can be created with layers in one call and shrink back to a seed.
- Insights and the core show up in the list and the numbers.
- Ticking and un-ticking a task changes "done today".
- Each layer keeps its own symbol; the list reports `layerSymbols`; changing layer 1's symbol moves the thought; deleting layer 1 makes the thought follow the new first layer; an unknown symbol is a 400.
- Logging pages tracks progress and finishes the book at the last page.
- Bad input gets a readable 400; a missing thought is a 404.
- Thinking is kept per day and Willing per week; a malformed day is a 400.
- Study minutes add up per subject and in the numbers.
- The day's inward thoughts list what you started or worked on.
- Old databases migrate (itinerary items to the legacy tables; layers take their thought's symbol).

Interface (manual or browser tests):
- Home shows seven pixel-art animals in circles turning clockwise as a wheel, spinning up on first load; pointing at one slows the wheel and shows its name; clicking opens its sheet, or a new thought if it has nothing yet.
- The centre is the spiral with the cross; clicking it (or Enter on it) opens Your numbers; the back link returns home; the numbers count up and the bars grow.
- Starting on avarice, going Deeper into lust, then envy, and saving shows the toad, goat and snake on the three loops, and they are still there after a reload; on the home ring, the thought sits under avarice and lust and envy grow.
- Leaving a thought with unsaved changes asks first.
- The Itinerary shows Thinking (per day), the Feeling count (which goes up after you write a new thought) and Willing (per week); stepping days keeps each in its place.
- No console errors at 1440, 900 and 390 px wide, in light and dark.
- With reduced motion on, nothing moves and every animal stands upright.

---

## Appendix A: the seven sprites

Each block is 16 rows of 16 characters; `.` is see-through. Shared outline colour `k` is `#2a1f17`.

### Avarice: the toad (tint `#fff3bf`)
Palette: `k #2a1f17`, `g #7f9f3a`, `G #5b7a25`, `l #e3dd96`, `y #f4b63c`, `o #ffd43b`, `O #d99a0b`, `w #fffbe6`

```
................
..kkk......kkk..
.kyyyk....kyyyk.
.kykykkkkkkykyk.
kgkkkggGgggkkkgk
kgGggggggggggGgk
kgggkggggggkgggk
kGgggkkkkkkgggGk
kgggllllllllgggk
kgGgllllllllgGgk
kggkllllllllkggk
.kgGkllllllkGgk.
.kkkkkkkkkkkkkk.
kowoooooooooooOk
kOOOOOOOOOOOOOOk
.kkkkkkkkkkkkkk.
```

### Envy: the snake (tint `#e9fac8`)
Palette: `k #2a1f17`, `g #4caf50`, `G #2b7a2f`, `l #d4ef7a`, `y #ffd43b`, `r #e03131`

```
................
......kkkkk.....
.....kgggggk....
....kggGgykgk..r
....kgggggggkrr.
....kgglkkkkk..r
...kggllk.......
...kgGlk........
..kkgglkkkkkk...
.kgggGgllllggk..
kgGkkkkkkkkkGgk.
kgglllllllllggk.
.kkgGggGggGgkk..
.kgllllllllllgk.
..kkkkkkkkkkkk..
................
```

### Wrath: the lion (tint `#ffe3e3`)
Palette: `k #2a1f17`, `m #b5541c`, `M #e07b2a`, `f #f3c26b`, `F #d9a24b`, `w #ffffff`, `n #5a2e1a`, `r #a61e1e`, `t #ffffff`

```
....kkkkkkkk....
..kkmMmmmmMmkk..
.kmMmmmMMmmmMmk.
.kmmmkkkkkkmmmk.
kmMmkffffffkmMmk
kmmkfkffffkfkmmk
kMmkffkffkffkmMk
kmmkfwkffkwfkmmk
kmMkfffnnfffkMmk
kmmkFfkkkkfFkmmk
.kmmkftrrtfkmmk.
.kmMkfrrrrfkMmk.
..kmmkFffFkmmk..
..kmMmkkkkmMmk..
...kkmmMMmmkk...
.....kkkkkk.....
```

### Sloth: the snail (tint `#e7f5ff`)
Palette: `k #2a1f17`, `s #b0602f`, `S #7c3d1a`, `h #e8a45f`, `b #d9c9a3`, `B #b3a27a`

```
................
.k.k............
.k.k....kkkkk...
.k.k..kkshhhskk.
.k.k.kshhssshhsk
.kbk.kshsSSShshk
kbbbkkhsSkkSshsk
kbbbbkhsShsSshsk
kbbbbkhssSSshhsk
kbbbbbkhhssshhsk
.kbbbbbkkhhhhskk
..kbbbbbbkkkkkbk
..kBbbbbbbbbbbbk
...kBBBBBBBBBBk.
....kkkkkkkkkk..
................
```

### Gluttony: the pig (tint `#ffe8cc`)
Palette: `k #2a1f17`, `p #f6a5b8`, `P #e27c99`, `n #7a2440`, `c #ff8fab`

```
................
..kkk......kkk..
.kPPPk....kPPPk.
.kPPkkkkkkkkPPk.
.kPkppppppppkPk.
kkpppppppppppkkk
kppppppppppppppk
kpppkppppppkpppk
kpppkppppppkpppk
kpppppkkkkpppppk
kpccpkPPPPkpccpk
kpccpkPnnPkpccpk
kppppkPPPPkppppk
.kppppkkkkppppk.
..kkppppppppkk..
....kkkkkkkk....
```

### Lust: the goat (tint `#f3d9fa`)
Palette: `k #2a1f17`, `f #c99a6b`, `F #a2734a`, `w #f7f1e6`, `h #8d8a84`, `H #5f5b55`, `y #f2c230`, `p #e8a99c`, `n #6b4b3e`

```
..kk........kk..
.khhk......khhk.
.kHhhk....khhHk.
..kHhkkkkkkhHk..
...kkfffwfffkk..
kkkkffffwffffkkk
kppFffffwfffFppk
.kkkfykfwfkyfkk.
...kffffwffffk..
...kFfffwfffFk..
....kfwwwwwfk...
....kwnwwnwwk...
.....kwwwwwk....
.....kkwwwkk....
.......kwk......
........k.......
```

### Pride: the peacock (tint `#e5dbff`)
Palette: `k #2a1f17`, `t #2f9e44`, `T #69db7c`, `e #1864ab`, `o #fcc419`, `b #1c7ed6`, `B #74c0fc`, `c #1864ab`, `y #f59f00`, `l #868e96`, `w #ffffff`

```
...c.c..kkkkk...
...kck.kttottkk.
..kbbbkttoeotTtk
yykwkbktTtottoTk
..kbbkttoTttoeok
...kbktoeotTtotk
...kbkttotTtTttk
...kbbkTttoTtoek
..kbbbbkttoeottk
..kbBBbbkttottk.
..kbBBBbbkkkkk..
...kbBBbbbk.....
....kbbbbbk.....
.....kkkkk......
.....l...l......
....ll..ll......
```

---

## Appendix B: prompts for each layer

Placeholders for the title and details of the layer at each depth (depth 6 and beyond repeat the last pair):

1. "What's the thought?" / "Write it plainly, the way it first shows up."
2. "Why does it matter to you?" / "What makes this thought stick around?"
3. "What's underneath that?" / "Name the feeling or need below it."
4. "Where does it come from?" / "A memory, a belief, a habit?"
5. "What does it ask of you?" / "If you took it seriously, what would you do?"
6. "Go one layer deeper" / "What's still unsaid?"

## Appendix C: starter quotes (public domain)

- "Know thyself." (Inscription at Delphi)
- "The unexamined life is not worth living." (Socrates, in Plato's Apology)
- "Look within. Within is the fountain of good, and it will ever bubble up, if thou wilt ever dig." (Marcus Aurelius, tr. George Long)
- "A journey of a thousand miles begins with a single step." (Lao Tzu)
- "I went to the woods because I wished to live deliberately." (Henry David Thoreau, Walden)

## Appendix D: running it

```bash
npm install
npm start            # http://localhost:3000 (HOST 127.0.0.1)
npm run dev          # restarts on server changes
npm test             # API tests on an in-memory database
npm run db:reset     # delete the database file; the next start makes a fresh one
npm install --no-save esbuild && npm run build:demo   # demo/dist/index.html
```

Environment: `PORT` (3000), `HOST` (127.0.0.1; there is no login, so open it to a network only behind your own protection), `DB_PATH` (data/app.db), `SAMPLE_DATA` (true).
