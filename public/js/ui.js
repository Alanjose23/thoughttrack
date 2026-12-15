// Dialogs, toasts, deferred delete with Undo, and the small feedback effects.
//
// Exports
//   openDialog({ title, wide = false, body, footer = [], focus, onClose })
//                      A NEW native <dialog> each time, opened modally. body: a Node or an array of Nodes;
//                      footer: an array of buttons. Escape, the × button and a click on the backdrop close it.
//                      Focus goes to `focus` (an element in the dialog) when given, else the first field in body,
//                      otherwise the first footer button; on close it returns to whatever had focus before.
//                      Returns { el, close }. onClose() runs after it closes.
//   confirmDialog({ title, message, confirmLabel, danger = false })
//                      Promise<boolean>: true only when the confirm button is pressed.
//   toast(message, { action, error = false })
//                      One toast at a time (a new one replaces the old); it shows above an open dialog too.
//                      action: { label, onClick } adds a button (such as Undo). Errors stay 7 s, others 5 s.
//   showError(error)   console.error it and show an error toast with its message.
//   deferredDelete({ message, remove, restore, commit })
//                      Delete with Undo: remove() takes the item off the screen now, a toast with Undo
//                      follows. Undo calls restore() (put the item back in its original place). When the
//                      toast ends, commit() makes the server call (a promise); if it fails, restore() runs and
//                      an error toast shows. Only one delete waits at a time: starting another commits the
//                      first at once.
//   flushDeletes()     commit the waiting delete now (the router calls this when you leave a page).
//                      Returns a promise that settles once the commit is done.
//   burst(el)          green rays from the centre of el, pinned to the page so a re-render can't cut them.
//   floatText(el, text) text that rises from el and fades (for "+15 min").
//                      Both effects do nothing under reduced motion.
//   field(label, control, hint?)  a form row: <label class="field"> with the label text, the control and an
//                      optional hint line.

import { h, reducedMotion } from './util.js';
import { icons } from './icons.js';
import { keepAlive } from './api.js';

// ---- dialogs ----------------------------------------------------------------------------------

let dialogCount = 0;

export function openDialog({ title, wide = false, body, footer = [], focus, onClose }) {
  const opener = document.activeElement;
  const titleId = `dialog-title-${++dialogCount}`;
  const dialog = h('dialog', { class: wide ? 'wide' : null, 'aria-labelledby': titleId });
  const bodyEl = h('div', { class: 'dialog-body' }, body);
  dialog.append(
    h(
      'div',
      { class: 'dialog-card' },
      h(
        'header',
        { class: 'dialog-head' },
        h('h2', { id: titleId }, title),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => dialog.close() }, icons.close()),
      ),
      bodyEl,
      footer.length ? h('footer', { class: 'dialog-foot' }, footer) : null,
    ),
    h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }),
  );

  // Only a press that starts and ends on the backdrop closes it, so selecting text and letting go outside doesn't.
  let pressedBackdrop = false;
  dialog.addEventListener('pointerdown', (event) => {
    pressedBackdrop = event.target === dialog;
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && pressedBackdrop) dialog.close();
  });
  dialog.addEventListener(
    'close',
    () => {
      dialog.remove();
      renderToast();
      if (opener?.isConnected) opener.focus();
      onClose?.();
    },
    { once: true },
  );

  document.body.append(dialog);
  dialog.showModal();
  renderToast();
  (focus ?? bodyEl.querySelector('input, textarea, select') ?? dialog.querySelector('.dialog-foot button'))?.focus();
  return { el: dialog, close: () => dialog.close() };
}

export function confirmDialog({ title, message, confirmLabel, danger = false }) {
  return new Promise((resolve) => {
    let confirmed = false;
    const { close } = openDialog({
      title,
      body: h('p', { class: 'dialog-text' }, message),
      footer: [
        h('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'Cancel'),
        h(
          'button',
          {
            class: `btn ${danger ? 'danger' : 'primary'}`,
            type: 'button',
            onclick: () => {
              confirmed = true;
              close();
            },
          },
          confirmLabel,
        ),
      ],
      onClose: () => resolve(confirmed),
    });
  });
}

// ---- toasts -----------------------------------------------------------------------------------

// A modal dialog makes everything outside it inert and paints over it, so while one is open the toast
// is shown in a live region inside the top-most dialog (each dialog carries an empty one), and moves
// back to #toast when the dialog closes.
let active = null; // { message, action, error, endsAt } while a toast is up
let shownIn = null;
let toastTimer;

function currentHost() {
  const dialogs = document.querySelectorAll('dialog[open]');
  return dialogs.length ? dialogs[dialogs.length - 1].querySelector(':scope > .toast') : document.getElementById('toast');
}

function hideToast() {
  clearTimeout(toastTimer);
  active = null;
  const el = shownIn;
  el?.classList.remove('show');
  // Empty the live region once it has faded, unless another toast arrived meanwhile.
  toastTimer = setTimeout(() => el && !el.classList.contains('show') && el.replaceChildren(), 300);
}

function renderToast() {
  const el = currentHost();
  if (shownIn && shownIn !== el) {
    shownIn.classList.remove('show');
    shownIn.replaceChildren();
  }
  shownIn = el;
  if (!active) return;
  const { message, action, error } = active;
  el.replaceChildren(
    h(
      'div',
      { class: `toast-card${error ? ' error' : ''}` },
      h('span', {}, message),
      action
        ? h('button', { class: 'toast-action', type: 'button', onclick: () => { hideToast(); action.onClick(); } }, action.label)
        : null,
    ),
  );
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, Math.max(0, active.endsAt - Date.now()));
}

export function toast(message, { action, error = false } = {}) {
  active = { message, action, error, endsAt: Date.now() + (error ? 7000 : 5000) };
  renderToast();
}

export function showError(error) {
  console.error(error);
  toast(error?.message ?? 'Something went wrong.', { error: true });
}

// ---- deferred delete --------------------------------------------------------------------------

let pending = null;

export function flushDeletes() {
  const item = pending;
  if (!item) return Promise.resolve();
  pending = null;
  clearTimeout(item.timer);
  return Promise.resolve()
    .then(item.commit)
    .catch((error) => {
      item.restore();
      showError(error);
    });
}

export function deferredDelete({ message, remove, restore, commit }) {
  flushDeletes();
  remove();
  const item = { commit, restore, timer: setTimeout(flushDeletes, 5000) };
  pending = item;
  toast(message, {
    action: {
      label: 'Undo',
      onClick: () => {
        clearTimeout(item.timer);
        if (pending === item) pending = null;
        restore();
      },
    },
  });
}

// keepalive lets the delete's request outlive the page.
window.addEventListener('pagehide', () => {
  keepAlive(true);
  flushDeletes();
});
window.addEventListener('pageshow', () => keepAlive(false)); // back from the bfcache

// ---- feedback effects -------------------------------------------------------------------------

// Pin an effect to the page at the element's centre, so a re-render of the element can't cut it short.
function pinTo(el, effect) {
  const box = el.getBoundingClientRect();
  effect.style.left = `${box.left + box.width / 2}px`;
  effect.style.top = `${box.top + box.height / 2}px`;
  document.body.append(effect);
}

export function burst(el) {
  if (reducedMotion() || !el?.isConnected) return;
  const rays = h(
    'span',
    { class: 'burst', 'aria-hidden': 'true' },
    Array.from({ length: 8 }, (_, i) => h('i', { style: `--a:${i * 45}deg` })),
  );
  pinTo(el, rays);
  setTimeout(() => rays.remove(), 800);
}

export function floatText(el, text) {
  if (reducedMotion() || !el?.isConnected) return;
  const label = h('span', { class: 'float-text', 'aria-hidden': 'true' }, text);
  pinTo(el, label);
  setTimeout(() => label.remove(), 900);
}

// ---- forms ------------------------------------------------------------------------------------

export function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);
}
