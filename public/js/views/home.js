// Home view (spec 3.3 to 3.6): the sample note, the ring with the centre mark, the quote, the symbol key,
// the loose-thoughts note, and the slots for the three panels.
//
// Exports
//   renderHome(main)   render into main; returns { destroy() }.
//
// Layout: .home-grid holds .area-ring, .area-left (Checklist, then Study and reading) and .area-right (Itinerary).
// Each panel is a <section class="panel …"> made here and filled by its component: mountX(el) -> { destroy() }.

import { h, plural } from '../util.js';
import { api } from '../api.js';
import { state, subscribe, setState, refreshThoughts, refreshStats, refreshDayThoughts } from '../store.js';
import { showError } from '../ui.js';
import { openAllThoughts, openSymbolSheet } from '../dialogs.js';
import { SYMBOLS } from '../../../shared/symbols.js';
import { medallionIcon, symbolLabel } from '../symbols.js';
import { mountRing } from '../components/ring.js';
import { centreMark } from '../components/centre-mark.js';
import { mountQuote } from '../components/quote.js';

// ---- panel slots (Task 4b) ------------------------------------------------------------------
// Task 4b: replace each stub below with an import of mountChecklist / mountReading / mountItinerary from
// ../components/checklist.js, reading.js and itinerary.js. Same call form: mountX(el) -> { destroy() }.

function panelStub(el, title) {
  el.append(h('h2', { class: 'panel-title', id: `${el.classList[1]}-title` }, title));
  return { destroy() {} };
}
const mountChecklist = (el) => panelStub(el, 'Checklist'); // Task 4b
const mountReading = (el) => panelStub(el, 'Study and reading'); // Task 4b
const mountItinerary = (el) => panelStub(el, 'Itinerary'); // Task 4b

const panel = (name) => h('section', { class: `panel ${name}`, 'aria-labelledby': `${name}-title` });

// ---- pieces ----------------------------------------------------------------------------------

function sampleNote() {
  const hide = h('button', { class: 'link-btn', type: 'button' }, 'Hide this note');
  hide.addEventListener('click', async () => {
    try {
      setState({ settings: await api.settings.update({ sampleData: false }) });
    } catch (error) {
      showError(error);
    }
  });
  return h(
    'div',
    { class: 'sample-note', role: 'note' },
    h('p', {}, 'You’re looking at sample entries so the screens have something to show. Erase them in Settings when you’re ready to start your own.'),
    hide,
  );
}

function symbolKey() {
  return h(
    'ul',
    { class: 'symbol-key', 'aria-label': 'The seven symbols' },
    SYMBOLS.map((symbol) =>
      h(
        'li',
        {},
        h('button', { class: 'symbol-chip', type: 'button', title: symbolLabel(symbol), onclick: () => openSymbolSheet(symbol.id) }, medallionIcon(symbol, 30), h('span', {}, symbol.name)),
      ),
    ),
  );
}

// ---- the view --------------------------------------------------------------------------------

export function renderHome(main) {
  const note = sampleNote();
  const ringArea = h('div', { class: 'area-ring' });
  const ring = mountRing(ringArea, { onPick: openSymbolSheet });
  ring.hub.append(centreMark());
  const quoteHost = h('div', { class: 'below-ring' });
  const quote = mountQuote(quoteHost);
  const looseNote = h('p', { class: 'ring-more' });
  ringArea.append(quoteHost, symbolKey(), looseNote);

  const checklistEl = panel('checklist');
  const readingEl = panel('reading');
  const itineraryEl = panel('itinerary');
  const panels = [mountChecklist(checklistEl), mountReading(readingEl), mountItinerary(itineraryEl)];

  main.append(
    h(
      'div',
      { class: 'home' },
      note,
      h(
        'div',
        { class: 'home-grid' },
        ringArea,
        h('div', { class: 'area-left' }, checklistEl, readingEl),
        h('div', { class: 'area-right' }, itineraryEl),
      ),
    ),
  );

  const showSampleNote = () => { note.hidden = !state.settings.sampleData; };
  function showLooseNote() {
    const loose = state.thoughts.filter((thought) => !thought.symbol).length;
    looseNote.hidden = !loose;
    looseNote.replaceChildren(
      `${loose === 1 ? '1 thought isn’t' : `${plural(loose, 'thought')} aren’t`} under a symbol yet. `,
      h('button', { class: 'link-btn', type: 'button', onclick: openAllThoughts }, 'See all thoughts'),
    );
  }

  const unsubscribe = subscribe((patch) => {
    if ('thoughts' in patch) {
      ring.update(state.thoughts);
      showLooseNote();
    }
    if ('quotes' in patch) quote.update(state.quotes);
    if ('settings' in patch) showSampleNote();
  });
  ring.update(state.thoughts);
  quote.update(state.quotes);
  showLooseNote();
  showSampleNote();

  // The data may have changed while you were away (a thought saved, a day written): refresh, then let a
  // just-created thought's symbol pop.
  let gone = false;
  Promise.all([refreshThoughts(), refreshStats(), refreshDayThoughts()])
    .then(() => { if (!gone) ring.playPending(); })
    .catch(showError);

  return {
    destroy() {
      gone = true;
      unsubscribe();
      ring.destroy();
      panels.forEach((p) => p.destroy());
    },
  };
}
