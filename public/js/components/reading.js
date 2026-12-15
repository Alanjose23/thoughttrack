// The Study and reading panel (spec 3.9): subjects you study, books you read, and the book dialog.
//
// Exports
//   mountReading(section)   fills the <section class="panel reading"> with its title and body and
//                           returns { destroy() }.
//
// Subject rows update in place (so "+15 min" can be pressed again without losing focus). The book
// list is drawn from the server's answer, because progress can finish a book or move it between groups.

import { h, monthDay, wrapField } from '../util.js';
import { api } from '../api.js';
import { state, subscribe, setState, refreshStats } from '../store.js';
import { icons } from '../icons.js';
import { confirmDialog, deferredDelete, field, floatText, openDialog, showError, toast } from '../ui.js';
import { readingMeta, sortReadings, studyMeta, subjectMeta } from '../panel-text.js';

const addButton = (label) => h('button', { class: 'btn small', type: 'submit' }, icons.plus(16), h('span', {}, label));

export function mountReading(section) {
  const studyMetaEl = h('p', { class: 'group-meta' });
  const subjectList = h('ul', { class: 'subjects', 'aria-label': 'Subjects you’re studying' });
  const subjectInput = h('input', { class: 'add-input', placeholder: 'Add a subject to study', 'aria-label': 'New subject to study', maxlength: 120, autocomplete: 'off' });
  const subjectForm = h('form', { class: 'add-row' }, subjectInput, addButton('Add'));
  const bookMetaEl = h('p', { class: 'group-meta' });
  const books = h('div', { class: 'books' });
  section.append(
    h('h2', { class: 'panel-title', id: 'reading-title' }, 'Study and reading'),
    h(
      'div',
      { class: 'panel-body' },
      h('div', { class: 'group', role: 'group', 'aria-labelledby': 'study-title' }, h('div', { class: 'group-head' }, h('h3', { id: 'study-title' }, 'Study'), studyMetaEl), subjectList, subjectForm),
      h(
        'div',
        { class: 'group', role: 'group', 'aria-labelledby': 'books-title' },
        h('div', { class: 'group-head' }, h('h3', { id: 'books-title' }, 'Reading'), bookMetaEl),
        books,
        h('button', { class: 'btn small ghost', type: 'button', onclick: () => openBookDialog() }, icons.plus(16), h('span', {}, 'Add a book')),
      ),
    ),
  );

  // ---- study ----------------------------------------------------------------------------------

  function subjectRow(subject) {
    const li = h('li', { class: 'subject' });
    const meta = h('span', { class: 'subject-meta' });
    const log = h('button', { class: 'btn small', type: 'button', onclick: (event) => logMinutes(event.currentTarget) }, '+15 min');
    const remove = h('button', { class: 'icon-btn quiet', type: 'button', onclick: () => removeSubject(subject) }, icons.close(16));
    function paint() {
      meta.textContent = subjectMeta(subject);
      log.setAttribute('aria-label', `Log 15 minutes of ${subject.name}`);
      remove.setAttribute('aria-label', `Remove subject: ${subject.name}`);
    }
    async function logMinutes(button) {
      floatText(button, '+15 min');
      try {
        Object.assign(subject, await api.subjects.logMinutes(subject.id, 15));
        paint();
        refreshStats().catch(showError);
      } catch (error) {
        showError(error);
      }
    }
    async function rename(name) {
      try {
        Object.assign(subject, await api.subjects.update(subject.id, { name }));
        paint();
      } catch (error) {
        showError(error);
        renderSubjects();
      }
    }
    li.append(h('div', { class: 'subject-main' }, wrapField({ value: subject.name, label: 'Subject', max: 120, className: 'subject-name', onCommit: rename }), meta), log, remove);
    paint();
    return li;
  }

  function renderSubjects() {
    subjectList.replaceChildren(...(state.subjects.length ? state.subjects.map(subjectRow) : [h('li', { class: 'empty-note' }, 'Enter a subject you want to study.')]));
  }

  function removeSubject(subject) {
    const index = state.subjects.indexOf(subject);
    deferredDelete({
      message: 'Subject removed. Time you logged still counts.',
      remove: () => setState({ subjects: state.subjects.filter((s) => s !== subject) }),
      restore: () => {
        const subjects = [...state.subjects];
        subjects.splice(Math.min(index, subjects.length), 0, subject);
        setState({ subjects });
      },
      commit: () => api.subjects.remove(subject.id),
    });
  }

  subjectForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = subjectInput.value.trim();
    if (!name) return subjectInput.focus();
    try {
      const subject = await api.subjects.create(name);
      subjectInput.value = '';
      setState({ subjects: [subject, ...state.subjects] });
      subjectList.firstElementChild?.classList.add('arrive');
    } catch (error) {
      showError(error);
    }
  });

  // ---- reading --------------------------------------------------------------------------------

  async function changeBook(book, request) {
    try {
      const updated = await request();
      setState({ readings: sortReadings(state.readings.map((r) => (r.id === book.id ? updated : r))) });
      refreshStats().catch(showError);
    } catch (error) {
      showError(error);
      renderBooks(); // put the page field back to what is saved
    }
  }

  function bookHead(book, extra) {
    return h(
      'div',
      { class: 'book-head' },
      h('div', { class: 'book-name' }, h('p', { class: 'book-title' }, book.title), book.author ? h('p', { class: 'book-author' }, book.author) : null),
      extra,
      h('button', { class: 'icon-btn quiet', type: 'button', 'aria-label': `Edit ${book.title}`, onclick: () => openBookDialog(book) }, icons.more()),
    );
  }

  function currentBook(book) {
    const known = book.totalPages != null;
    const percent = known ? Math.round((book.currentPage / book.totalPages) * 100) : null;
    const page = h('input', { type: 'number', class: 'page-input', min: 0, max: book.totalPages ?? 20000, value: book.currentPage, inputmode: 'numeric', 'aria-label': `Current page in ${book.title}`, dataset: { focus: `page-${book.id}` } });
    page.addEventListener('change', () => {
      const value = Number(page.value);
      if (page.value === '' || !Number.isInteger(value) || value < 0) page.value = book.currentPage;
      else if (value !== book.currentPage) changeBook(book, () => api.readings.update(book.id, { currentPage: value }));
    });
    page.addEventListener('keydown', (event) => event.key === 'Enter' && page.blur());
    return h(
      'article',
      { class: 'book' },
      bookHead(book),
      known
        ? h('div', { class: 'meter', role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': book.totalPages, 'aria-valuenow': book.currentPage, 'aria-label': `${book.title} progress` }, h('span', { style: `width:${percent}%` }))
        : null,
      h(
        'div',
        { class: 'book-progress' },
        h('label', { class: 'page-field' }, h('span', {}, 'Page'), page, known ? h('span', { class: 'of' }, `of ${book.totalPages}`) : null),
        known ? h('span', { class: 'pct' }, `${percent}%`) : null,
        h(
          'button',
          {
            class: 'btn small',
            type: 'button',
            'aria-label': `Log 10 pages of ${book.title}`,
            dataset: { focus: `log-${book.id}` },
            onclick: (event) => {
              floatText(event.currentTarget, '+10');
              changeBook(book, () => api.readings.logPages(book.id, 10));
            },
          },
          '+10',
        ),
      ),
    );
  }

  let finishedOpen = false; // survives a redraw
  function renderBooks() {
    const focused = books.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    const all = sortReadings(state.readings);
    const reading = all.filter((b) => b.status === 'reading');
    const queued = all.filter((b) => b.status === 'to-read');
    const finished = all.filter((b) => b.status === 'finished');
    books.replaceChildren(
      ...(all.length
        ? [
            reading.length ? h('div', { class: 'books-current' }, reading.map(currentBook)) : null,
            queued.length
              ? h(
                  'ul',
                  { class: 'queue', 'aria-label': 'Want to read' },
                  queued.map((book) =>
                    h('li', {}, bookHead(book, h('button', { class: 'btn small ghost', type: 'button', onclick: () => changeBook(book, () => api.readings.update(book.id, { status: 'reading' })) }, 'Start'))),
                  ),
                )
              : null,
            finished.length
              ? h(
                  'details',
                  { class: 'finished', open: finishedOpen, ontoggle: (event) => { finishedOpen = event.target.open; } },
                  h('summary', {}, `Finished (${finished.length})`),
                  h('ul', {}, finished.map((book) => h('li', {}, bookHead(book, book.finishedAt ? h('span', { class: 'book-when' }, monthDay(book.finishedAt)) : null)))),
                )
              : null,
          ].filter(Boolean)
        : [h('p', { class: 'empty-note' }, 'Add what you’re reading and log pages as you go.')]),
    );
    if (focused) books.querySelector(`[data-focus="${focused}"]`)?.focus();
  }

  // ---- the book dialog --------------------------------------------------------------------------

  function openBookDialog(book = null) {
    const title = h('input', { value: book?.title ?? '', maxlength: 200, required: true, autocomplete: 'off' });
    const author = h('input', { value: book?.author ?? '', maxlength: 120, autocomplete: 'off' });
    const totalPages = h('input', { type: 'number', min: 1, max: 20000, inputmode: 'numeric', value: book?.totalPages ?? '' });
    const currentPage = h('input', { type: 'number', min: 0, max: 20000, inputmode: 'numeric', value: book?.currentPage ?? 0 });
    const status = h('select', {}, [['reading', 'Reading now'], ['to-read', 'Want to read'], ['finished', 'Finished']].filter(([value]) => book || value !== 'finished').map(([value, label]) => h('option', { value }, label)));
    status.value = book?.status ?? 'reading';
    const form = h(
      'form',
      { class: 'form', id: 'book-form' },
      field('Title', title),
      field('Author', author),
      h('div', { class: 'field-row' }, field('Total pages', totalPages, 'Leave empty if you don’t know.'), book ? field('Current page', currentPage) : null),
      field('Status', status),
    );

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const fields = {
        title: title.value.trim(),
        author: author.value.trim(),
        totalPages: totalPages.value === '' ? null : Number(totalPages.value),
        status: status.value,
        ...(book && { currentPage: Number(currentPage.value || 0) }),
      };
      try {
        if (!book) {
          const created = await api.readings.create(fields);
          setState({ readings: sortReadings([created, ...state.readings]) });
        } else {
          // Only what changed: sending an unchanged page along with a new status would make the server
          // finish the book again.
          const changes = Object.fromEntries(Object.entries(fields).filter(([key, value]) => value !== book[key]));
          if (Object.keys(changes).length) {
            const updated = await api.readings.update(book.id, changes);
            setState({ readings: sortReadings(state.readings.map((r) => (r.id === book.id ? updated : r))) });
          }
        }
        refreshStats().catch(showError);
        dialog.close();
      } catch (error) {
        showError(error);
      }
    });

    async function removeBook() {
      dialog.close();
      const confirmed = await confirmDialog({
        title: 'Remove this book?',
        message: `“${book.title}” and its page progress will be removed. Pages you already logged still count in your numbers.`,
        confirmLabel: 'Remove book',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await api.readings.remove(book.id);
        setState({ readings: state.readings.filter((r) => r.id !== book.id) });
        toast('Book removed.');
      } catch (error) {
        showError(error);
      }
    }

    const dialog = openDialog({
      title: book ? 'Edit book' : 'Add a book',
      body: form,
      footer: [
        book ? h('button', { class: 'btn ghost danger-text push-left', type: 'button', onclick: removeBook }, icons.trash(16), h('span', {}, 'Remove')) : null,
        h('button', { class: 'btn ghost', type: 'button', onclick: () => dialog.close() }, 'Cancel'),
        h('button', { class: 'btn primary', type: 'submit', form: 'book-form' }, book ? 'Save book' : 'Add book'),
      ].filter(Boolean),
    });
  }

  // ---- panel -------------------------------------------------------------------------------------

  function paintMeta() {
    studyMetaEl.textContent = studyMeta(state.stats);
    bookMetaEl.textContent = readingMeta(state.stats);
  }

  const unsubscribe = subscribe((patch) => {
    if ('readings' in patch) renderBooks();
    if ('subjects' in patch) renderSubjects();
    if ('stats' in patch) paintMeta();
  });
  renderBooks();
  renderSubjects();
  paintMeta();
  return { destroy: unsubscribe };
}
