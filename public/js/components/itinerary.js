// The Itinerary panel (spec 3.10): Thinking (per day), Feeling (the day's entry count) and Willing (per week).
//
// Exports
//   mountItinerary(section)   fills the <section class="panel itinerary"> with its title and body and
//                             returns { destroy() }. destroy() saves any text still waiting for its 700 ms; so does
//                             closing the tab (pagehide), with a keepalive request.
//
// The day and its note live in the store (itineraryDay, note, dayThoughts). This panel never fetches
// the entries itself: Home refreshes dayThoughts when it opens, and this panel redraws when it arrives.

import { autosize, dayLabel, debounce, h, localDay, reducedMotion } from '../util.js';
import { shiftDay, weekStart } from '../../../shared/activity.js';
import { api, keepAlive } from '../api.js';
import { state, subscribe, setState, selectItineraryDay } from '../store.js';
import { icons } from '../icons.js';
import { showError } from '../ui.js';
import { entryNote, weekLabel } from '../panel-text.js';

// Text whose save failed, by 'name:day' ('willing:Monday', as that note belongs to the week), kept across visits to Home so a retry can find it.
const unsaved = new Map();

// A note field that saves 700 ms after typing stops. `name` is the note key ('thinking' or 'willing').
function noteField(name, { placeholder, label }) {
  const field = h('textarea', { class: 'note-field', rows: 1, 'data-autosize': true, maxlength: 20000, placeholder, 'aria-label': label });
  const saveState = h('span', { class: 'note-state', 'aria-live': 'polite' });
  const savedAtKey = name === 'willing' ? 'willingUpdatedAt' : 'updatedAt';
  let day = state.note.day; // the day this text will be saved under
  const keyFor = (d) => `${name}:${name === 'willing' ? weekStart(d) : d}`;
  let dirty = false;

  // Resolves true when the server has the text. A failed save leaves the field dirty so a later flush retries.
  const save = debounce(async () => {
    const target = day;
    const text = field.value;
    if (state.note.day === target) state.note[name] = text; // so coming back to Home before the answer shows what you typed
    try {
      const note = await api.notes.save(target, { [name]: text });
      dirty = field.value !== text;
      unsaved.delete(keyFor(target));
      if (target === state.itineraryDay) {
        setState({ note });
        if (!dirty) saveState.textContent = 'Saved';
      }
      return true;
    } catch (error) {
      unsaved.set(keyFor(target), text);
      saveState.textContent = 'Not saved yet';
      showError(error);
      return false;
    }
  }, 700);

  field.addEventListener('input', () => {
    dirty = true;
    saveState.textContent = 'Saving…';
    autosize(field);
    save();
  });

  return {
    el: h('label', { class: 'note' }, field, saveState),
    // Saves now if there is unsaved text. Resolves false when that save failed.
    flush: () => (dirty ? save.flush() : Promise.resolve(true)),
    setReadOnly: (readOnly) => { field.readOnly = readOnly; },
    // Show the loaded note, unless you are in the middle of typing in this field.
    render() {
      day = state.note.day;
      const lost = unsaved.get(keyFor(day)); // a save that failed as you left: show the text and try again
      if (lost !== undefined && !dirty) {
        field.value = lost;
        dirty = true;
        saveState.textContent = 'Not saved yet';
        save();
      }
      if (!dirty && document.activeElement !== field) field.value = state.note[name] ?? '';
      if (!dirty) saveState.textContent = state.note[savedAtKey] ? 'Saved' : '';
      requestAnimationFrame(() => autosize(field));
    },
  };
}

const faculty = (name, icon, title, headExtra, body) =>
  h('div', { class: 'faculty', dataset: { faculty: name } }, h('div', { class: 'faculty-head' }, h('span', { class: 'faculty-glyph' }, icon()), h('h3', {}, title), headExtra), body);

export function mountItinerary(section) {
  const dayText = h('span', { class: 'day-label', 'aria-live': 'polite' });
  const backToToday = h('button', { class: 'link-btn', type: 'button', onclick: () => goToDay(localDay()) }, 'Back to today');
  const thinking = noteField('thinking', { placeholder: 'A thought for the day…', label: 'Thinking, for this day' });
  const willing = noteField('willing', { placeholder: 'Describe what you’ll do this week…', label: 'Willing, for this week' });
  const count = h('span', { class: 'entry-number' });
  const countNote = h('span', { class: 'entry-note' });
  const week = h('span', { class: 'faculty-week' });
  const faculties = h(
    'div',
    { class: 'faculties' },
    faculty('thinking', icons.thinking, 'Thinking', null, thinking.el),
    faculty('feeling', icons.feeling, 'Feeling', null, h('p', { class: 'entry-count', 'aria-live': 'polite' }, count, countNote)),
    faculty('willing', icons.willing, 'Willing', week, willing.el),
  );
  section.append(
    h('h2', { class: 'panel-title', id: 'itinerary-title' }, 'Itinerary'),
    h(
      'div',
      { class: 'panel-body' },
      h(
        'div',
        { class: 'day-nav' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Previous day', onclick: () => goToDay(shiftDay(state.itineraryDay, -1)) }, icons.chevronLeft()),
        dayText,
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Next day', onclick: () => goToDay(shiftDay(state.itineraryDay, 1)) }, icons.chevronRight()),
      ),
      faculties,
      backToToday,
    ),
  );

  function setLoading(loading) {
    faculties.classList.toggle('loading', loading);
    thinking.setReadOnly(loading);
    willing.setReadOnly(loading);
  }

  async function goToDay(day) {
    if (day === state.itineraryDay) return;
    setLoading(true); // read-only first, so nothing is typed after the save below
    // Save before leaving (the next day's Willing may share this week's note). If it fails, stay and keep the text.
    const saved = await Promise.all([thinking.flush(), willing.flush()]);
    if (saved.includes(false)) return setLoading(false);
    const forwards = day > state.itineraryDay;
    faculties.classList.remove('slide-next', 'slide-prev');
    void faculties.offsetWidth; // restart the slide
    faculties.classList.add(forwards ? 'slide-next' : 'slide-prev');
    try {
      await selectItineraryDay(day);
    } catch (error) {
      if (state.itineraryDay === day) setState({ itineraryDay: state.note.day });
      showError(error);
    }
    if (state.note.day === state.itineraryDay) setLoading(false);
  }

  function paintDay() {
    dayText.textContent = dayLabel(state.itineraryDay);
    backToToday.hidden = state.itineraryDay === localDay();
    week.textContent = weekLabel(state.itineraryDay);
  }

  // The count belongs to the entries that arrived, so it is redrawn with them and bumps when it changes.
  let shownCount = null;
  function paintCount() {
    const entries = state.dayThoughts.length;
    count.textContent = String(entries);
    countNote.textContent = entryNote(entries, state.itineraryDay);
    if (shownCount !== null && entries !== shownCount && !reducedMotion()) {
      count.classList.remove('bump');
      void count.offsetWidth;
      count.classList.add('bump');
    }
    shownCount = entries;
  }

  const unsubscribe = subscribe((patch) => {
    if ('itineraryDay' in patch) paintDay();
    if ('note' in patch) {
      thinking.render();
      willing.render();
    }
    if ('dayThoughts' in patch) paintCount();
  });
  paintDay();
  thinking.render();
  willing.render();
  paintCount();

  // Closing the tab within the 700 ms of typing must not lose the text; keepalive lets the save outlive the page.
  const flushAll = () => { thinking.flush(); willing.flush(); };
  const onPageHide = () => { keepAlive(true); flushAll(); };
  window.addEventListener('pagehide', onPageHide);

  return {
    destroy() {
      unsubscribe();
      window.removeEventListener('pagehide', onPageHide);
      flushAll();
    },
  };
}
