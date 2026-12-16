// The demo's storage over localStorage (key thought-tracker-demo-v4, D2), apart from the shim so a test can drive it.
export const KEY = 'thought-tracker-demo-v4';

// `ls` is a localStorage; `onFail()` runs once, the first time data can't be kept there.
export function createStorage(ls, onFail) {
  // If writing fails (quota, private mode) the data lives on in memory for this tab and the user is told once.
  let fallback = null;
  let pinned = false; // unreadable data could not be set aside: never write over it, keep to memory
  let warned = false;
  const keep = (data) => {
    fallback = data;
    if (!warned) {
      warned = true;
      onFail();
    }
  };
  return {
    load() {
      if (fallback) return structuredClone(fallback);
      let raw = null;
      try {
        raw = ls.getItem(KEY);
        return JSON.parse(raw);
      } catch {
        return raw; // unreadable text: the mock keeps it aside (quarantine) before it seeds
      }
    },
    // The stamp keeps a second corruption from overwriting the first copy.
    quarantine(value) {
      try {
        ls.setItem(`${KEY}-corrupt-${new Date().toISOString()}`, typeof value === 'string' ? value : JSON.stringify(value));
      } catch {
        pinned = true;
      }
    },
    save(data) {
      if (!pinned) {
        try {
          ls.setItem(KEY, JSON.stringify(data));
          fallback = null;
          return;
        } catch {} // falls through to keep it in memory
      }
      keep(data);
    },
  };
}
