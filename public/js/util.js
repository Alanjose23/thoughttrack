// Small helpers shared by every module. Nothing here touches the DOM at import time, so the
// pure helpers can be unit-tested in Node.
//
// Elements
//   h(tag, attrs?, ...children)      HTML element. Strings become text nodes (never parsed as HTML);
//                                    children may be nested arrays; null, undefined and false are skipped.
//                                    attrs: class, dataset {…}, value, checked, onclick-style handlers
//                                    (any "on…" function), others become attributes; null, undefined and
//                                    false skip the attribute, true sets an empty one.
//   s(tag, attrs?, ...children)      the same for SVG elements.
//   clear(el)                        remove all children; returns el.
// Text
//   plural(n, one, many = one + 's') "1 thought", "3 layers".
//   formatMinutes(min)               "45 min", "1 h", "1 h 30 min".
// Dates (a "day" is a local 'YYYY-MM-DD' string; for day maths use shiftDay and weekStart from shared/activity.js)
//   localDay(date = new Date())      the local 'YYYY-MM-DD' of a Date.
//   dayLabel(day, today = localDay())  "Today", "Yesterday", "Tomorrow" or "Wed, Nov 18".
//   longDate(date = new Date())      "Sunday, November 22".
//   shortDate(date = new Date())     "Sun, Nov 22".
//   monthDay(value)                  "Nov 18" from a day string, a Date or an ISO timestamp.
//   viewerTimeZone()                 the browser's IANA time zone (sent as `tz` to the API), 'UTC' if unknown.
// Behaviour
//   reducedMotion()                  true when the device asks for reduced motion.
//   debounce(fn, ms)                 debounced fn with .flush(...args) (run now) and .cancel().
//   autosize(textarea)               fallback height fit for browsers without `field-sizing: content`.
//   autosizeAll(root = document)     autosize every textarea[data-autosize] under root.
//   wrapField({ value, label, max = 200, className, placeholder, onInput, onCommit, onEnter, onEscape })
//                                    a one-line textarea that grows and wraps. Line breaks are stripped
//                                    (typing and pasting). onInput(value) on every edit. On change the
//                                    trimmed text goes to onCommit(text) when it is non-empty and different
//                                    from the current value; an empty field goes back to the old text.
//                                    Enter calls onEnter(event) (default: blur, which commits); Escape calls
//                                    onEscape(event) (default: restore the text and blur).
//                                    Returns the textarea.

const SVG_NS = 'http://www.w3.org/2000/svg';

function addChildren(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

function setAttributes(el, attrs, { html }) {
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value == null || value === false) continue;
    if (name.startsWith('on') && typeof value === 'function') el.addEventListener(name.slice(2), value);
    else if (html && name === 'class') el.className = value;
    else if (html && name === 'dataset') Object.assign(el.dataset, value);
    else if (html && name === 'value') el.value = value;
    else if (html && name === 'checked') el.checked = Boolean(value);
    else el.setAttribute(name, value === true ? '' : value);
  }
}

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  setAttributes(el, attrs, { html: true });
  addChildren(el, children);
  return el;
}

export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  setAttributes(el, attrs, { html: false });
  addChildren(el, children);
  return el;
}

export function clear(el) {
  el.replaceChildren();
  return el;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function formatMinutes(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

const pad = (n) => String(n).padStart(2, '0');

export const localDay = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// Noon, so a daylight-saving shift can never move the date.
function dayToDate(day) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, 12);
}

export function dayLabel(day, today = localDay()) {
  const [year, month, date] = today.split('-').map(Number);
  const neighbour = (n) => localDay(new Date(year, month - 1, date + n));
  if (day === today) return 'Today';
  if (day === neighbour(-1)) return 'Yesterday';
  if (day === neighbour(1)) return 'Tomorrow';
  return dayToDate(day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export const longDate = (date = new Date()) =>
  date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

export const shortDate = (date = new Date()) =>
  date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export function monthDay(value) {
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? dayToDate(value) : new Date(value);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const viewerTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function debounce(fn, ms) {
  let timer;
  const debounced = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
  debounced.flush = (...args) => {
    clearTimeout(timer);
    return fn(...args);
  };
  debounced.cancel = () => clearTimeout(timer);
  return debounced;
}

const nativeAutosize = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');

export function autosize(textarea) {
  if (nativeAutosize || !textarea.isConnected) return;
  textarea.style.height = 'auto';
  textarea.style.height = `${textarea.scrollHeight}px`;
}

export function autosizeAll(root = document) {
  root.querySelectorAll('textarea[data-autosize]').forEach(autosize);
}

if (typeof window !== 'undefined') {
  let timer;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => autosizeAll(), 150);
  });
}

export function wrapField({ value, label, max = 200, className, placeholder, onInput, onCommit, onEnter, onEscape }) {
  let saved = value;
  const field = h('textarea', {
    class: className,
    rows: 1,
    maxlength: max,
    placeholder,
    'aria-label': label,
    'data-autosize': true,
  });
  field.value = value;
  field.addEventListener('input', () => {
    if (field.value.includes('\n')) field.value = field.value.replace(/\s*\n\s*/g, ' ');
    autosize(field);
    onInput?.(field.value);
  });
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (onEnter) onEnter(event);
      else field.blur();
    } else if (event.key === 'Escape') {
      if (onEscape) onEscape(event);
      else {
        field.value = saved;
        field.blur();
      }
    }
  });
  field.addEventListener('change', () => {
    const text = field.value.trim();
    if (!text) {
      field.value = saved;
      autosize(field);
    } else if (text !== saved) {
      saved = text;
      field.value = text;
      onCommit?.(text);
    }
  });
  requestAnimationFrame(() => autosize(field));
  return field;
}
