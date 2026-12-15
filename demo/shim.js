// Installs the mock API in the browser: same-origin /api/* fetches are answered from localStorage (key
// thought-tracker-demo-v4, D2). Bundled before the app so it is in place when the app first calls fetch.
import { toast } from '../public/js/ui.js';
import { createMockApi } from './mock-api.js';

const KEY = 'thought-tracker-demo-v4';
const MAX_BODY = 1024 * 1024; // as the server's express.json limit

// If writing fails (quota, private mode) the data lives on in memory for this tab and the user is told once.
let fallback = null;
let warned = false;
const storage = {
  load() {
    if (fallback) return structuredClone(fallback);
    let raw = null;
    try {
      raw = localStorage.getItem(KEY);
      return JSON.parse(raw);
    } catch {
      return raw; // unreadable text: the mock keeps it aside (quarantine) before it seeds
    }
  },
  quarantine(value) {
    try {
      localStorage.setItem(`${KEY}-corrupt`, typeof value === 'string' ? value : JSON.stringify(value));
    } catch {} // the browser refuses to store; nothing more to do
  },
  save(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      fallback = null;
    } catch {
      fallback = data;
      if (!warned) {
        warned = true;
        toast('Couldn’t save in this browser. Your changes will last until you close the tab.', { error: true });
      }
    }
  },
};

const handle = createMockApi(storage);
const realFetch = window.fetch.bind(window);
const reply = ({ status, body }) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const invalid = (status, message) => reply({ status, body: { error: { message } } });

window.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
  // Not url.origin: it reads "null" for file: pages, which would also match other file: URLs.
  if (url.protocol !== location.protocol || url.host !== location.host || !url.pathname.startsWith('/api/')) return realFetch(input, init);

  let body;
  if (init.body !== undefined && init.body !== null && init.body !== '') {
    try {
      if (init.body.length > MAX_BODY) return invalid(413, 'The request body is too large (1 MB at most).');
      body = JSON.parse(init.body);
      if (body === null || typeof body !== 'object') throw new Error('not an object');
    } catch {
      return invalid(400, 'The request body must be valid JSON.');
    }
  }
  return reply(handle((init.method ?? 'GET').toUpperCase(), url.pathname, Object.fromEntries(url.searchParams), body));
};
