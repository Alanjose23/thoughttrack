// The thought page (spec 4.1, 4.2; design D4, D6, D10): the name and meta line, the loops drawing, and the
// layer card, with the save model.
//
// Exports
//   renderThought(main, { id, symbol })   id: a thought's number, or null for a new thought; symbol: the symbol
//                                         id to build the first layer on (new thoughts only), or null.
//                                         Returns { destroy(), beforeLeave() }.
//
// Save model: nothing is written until you save. Every write goes through one promise queue, so saves never
// overlap, and leaving waits for the queue before it asks anything. ◇ saves the name, the core toggle and every
// changed layer; the spiral saves the open layer; Deeper saves the open layer and then opens the next one.
// The first save creates the thought and swaps the address for #thought-<id>.

import { h, autosize } from '../util.js';
import { api } from '../api.js';
import { state, setState, refreshThoughts } from '../store.js';
import { toast, showError, confirmDialog, openDialog, burst } from '../ui.js';
import { icons } from '../icons.js';
import { symbolById, SYMBOLS } from '../../../shared/symbols.js';
import { medallionIcon, symbolLabel } from '../symbols.js';
import { createSpiral } from '../components/spiral.js';
import { markNewThought } from '../components/ring.js';
import { replaceRoute, setPageTitle } from '../main.js';
import { promptsFor, hasWriting, newLayer, fromServer, layerChanged, markSaved, typedName, nameChanged, firstName, metaLine, deleteThoughtMessage } from '../thought-model.js';

const lastLayerKey = (id) => `inward:lastLayer:${id}`;

function rememberedLayer(id) {
  try {
    return Number(sessionStorage.getItem(lastLayerKey(id))) || null;
  } catch {
    return null; // storage can be off in private modes
  }
}

function remember(id, depth) {
  try {
    sessionStorage.setItem(lastLayerKey(id), String(depth));
  } catch {
    /* not worth a message */
  }
}

// Strip line breaks as they are typed or pasted.
function stripBreaks(field) {
  if (field.value.includes('\n')) field.value = field.value.replace(/\s*\n\s*/g, ' ');
}

export function renderThought(main, { id, symbol }) {
  let thought = null; // { id, name, savedName, symbol, createdAt, coreReached, savedCore, layers }
  let openDepth = 1;
  let closed = false;
  let skipGuard = false; // set once the thought is deleted: nothing left to protect
  let queue = Promise.resolve();
  let routeHash = location.hash; // the router rendered this view from it (so `#new-dragon` stays as typed)
  let deferredRoute = null; // the new address, when the thought was created while a leave was under way

  const page = h('div', { class: 'thought-page' }, h('p', { class: 'loading-note' }, 'Opening thought…'));
  main.append(page);

  const nameField = h('textarea', { class: 'thought-name', rows: 1, maxlength: 120, placeholder: 'Name of thought', 'aria-label': 'Name of this thought', 'data-autosize': true });
  const metaEl = h('p', { class: 'thought-meta' });
  const coreToggle = h('button', { class: 'toggle-btn', type: 'button', 'aria-pressed': 'false', title: 'Saved with ◇' });
  const cardSlot = h('div', { class: 'card-slot' });
  const deleteFoot = h('footer', { class: 'thought-foot' });
  const spiralCol = h('div', { class: 'spiral-col' });
  const spiral = createSpiral(spiralCol, { onSelect: (depth) => depth !== openDepth && open(depth) });

  // Elements of the open card, rebuilt with it.
  let ui = { saveState: null, hint: null, title: null, legend: null };

  const current = () => thought.layers[openDepth - 1];
  const depthOf = (layer) => thought.layers.indexOf(layer) + 1;
  const savedLayerCount = () => thought.layers.filter((layer) => layer.id != null).length;
  const isDirty = () => nameChanged(nameField.value, thought.savedName) || thought.coreReached !== thought.savedCore || thought.layers.some(layerChanged);
  const enqueue = (task) => (queue = queue.catch(() => {}).then(task));
  const showHint = (text) => { if (ui.hint) ui.hint.textContent = text; };
  const refreshList = () => refreshThoughts().catch(() => {}); // Home refreshes again when it opens

  // The thought sits under its first layer's symbol (the server does the same).
  const followFirstLayer = () => {
    if (thought.layers[0]?.symbol) thought.symbol = thought.layers[0].symbol;
  };

  // ---- the page's own parts -------------------------------------------------------------------

  function drawLoops() {
    spiral.update({
      layers: thought.layers.map((layer, index) => ({
        depth: index + 1,
        symbol: layer.symbol,
        title: layer.title,
        details: layer.details,
        isInsight: layer.isInsight,
        saved: layer.id != null,
      })),
      activeDepth: openDepth,
    });
  }

  function updateSaveState() {
    if (!ui.saveState) return;
    const layer = current();
    const changed = layerChanged(layer);
    ui.saveState.className = `save-state${changed ? ' unsaved' : ''}`;
    ui.saveState.textContent = changed ? 'Unsaved changes' : layer.id == null ? 'New layer' : 'Saved';
  }

  function updateMeta() {
    metaEl.textContent = metaLine({
      id: thought.id,
      symbol: thought.layers[0]?.symbol ?? thought.symbol,
      createdAt: thought.createdAt,
      savedLayers: savedLayerCount(),
      coreReached: thought.coreReached,
      nameUnsaved: thought.id != null && nameChanged(nameField.value, thought.savedName),
    });
    coreToggle.hidden = savedLayerCount() === 0;
    coreToggle.setAttribute('aria-pressed', String(thought.coreReached));
    coreToggle.replaceChildren(...(thought.coreReached ? [icons.check(16), 'Reached the core'] : ['Reached the core']));
  }

  function afterSave() {
    deleteFoot.hidden = thought.id == null;
    drawLoops();
    updateSaveState();
    updateMeta();
    setPageTitle(thought.name || 'New thought');
  }

  // ---- writing to the server (always inside the queue) ----------------------------------------

  // A written first layer goes up with the thought, so a failure can't leave a bare seed behind.
  // Resolves the first layer when it went up with the thought.
  async function ensureCreated() {
    if (thought.id != null) return null;
    const typed = nameField.value;
    const name = firstName(typed, thought.layers);
    const first = thought.layers[0];
    const layers = layerChanged(first) ? [{ title: first.title, details: first.details, symbol: first.symbol ?? null }] : [];
    const created = await api.thoughts.create({ name, symbol: first?.symbol ?? thought.symbol ?? null, layers });
    Object.assign(thought, { id: created.id, name, savedName: name, symbol: created.symbol, createdAt: created.createdAt });
    if (layers.length) {
      first.id = created.layers[0].id;
      markSaved(first, { ...layers[0], isInsight: false });
    }
    if (nameField.value === typed) { // not if you typed another name while this was in flight
      nameField.value = name;
      autosize(nameField);
    }
    remember(created.id, openDepth);
    markNewThought(created.symbol);
    const hash = `#thought-${created.id}`;
    if (location.hash === routeHash) {
      replaceRoute(hash);
      routeHash = hash;
    } else {
      deferredRoute = hash; // a leave is under way: don't fight the router over the address
    }
    return layers.length ? first : null;
  }

  async function persistName() {
    const name = typedName(nameField.value);
    if (name && name !== thought.savedName) {
      const updated = await api.thoughts.update(thought.id, { name });
      thought.name = thought.savedName = updated.name;
    }
    nameField.value = thought.name; // an emptied name goes back to the saved one
    autosize(nameField);
  }

  async function persistCore() {
    if (thought.coreReached === thought.savedCore) return;
    const wanted = thought.coreReached;
    const updated = await api.thoughts.update(thought.id, { coreReached: wanted });
    thought.savedCore = updated.coreReached;
  }

  // Resolves true when it added a new layer.
  async function persistLayer(layer) {
    const isNew = layer.id == null;
    const fields = { title: layer.title, details: layer.details, symbol: layer.symbol ?? null, isInsight: layer.isInsight };
    await ensureCreated(); // gives layer 1 its id when it creates the thought
    if (isNew) {
      if (layer.id == null) {
        const added = await api.thoughts.addLayer(thought.id, { title: fields.title, details: fields.details, symbol: fields.symbol });
        layer.id = added.id;
        markSaved(layer, { ...fields, isInsight: false });
      }
      if (fields.isInsight) { // the create and add calls don't take isInsight
        await api.layers.update(layer.id, { isInsight: true });
        markSaved(layer, fields);
      }
      return true;
    }
    if (layerChanged(layer)) {
      await api.layers.update(layer.id, fields);
      markSaved(layer, fields);
    }
    return false;
  }

  async function saveOpenLayer(button) {
    const layer = current();
    if (layer.id == null && !hasWriting(layer)) return showHint('Write something in this layer first, then save it.');
    button?.classList.add('spin');
    let added;
    try {
      added = await enqueue(() => persistLayer(layer));
    } catch (error) {
      button?.classList.remove('spin');
      throw error;
    }
    if (closed) return;
    afterSave();
    spiral.grow(depthOf(layer)); // every spiral save replays ring-grow (spec 7)
    toast(added ? `Layer ${depthOf(layer)} saved. The thought grew a ring.` : `Layer ${depthOf(layer)} saved.`);
    refreshList();
  }

  async function saveWholeThought(button) {
    const written = [];
    await enqueue(async () => {
      const born = await ensureCreated();
      if (born) written.push(born); // its ring still grows
      await persistName();
      await persistCore();
      for (const layer of thought.layers) {
        if (!layerChanged(layer)) continue;
        await persistLayer(layer);
        if (!written.includes(layer)) written.push(layer);
      }
    });
    if (closed) return;
    afterSave();
    written.forEach((layer) => spiral.grow(depthOf(layer)));
    burst(button);
    if (button) {
      button.classList.add('saved-flash');
      setTimeout(() => button.classList.remove('saved-flash'), 900);
    }
    toast('Thought saved.');
    refreshList();
  }

  async function goDeeper() {
    const layer = current();
    const isLast = openDepth === thought.layers.length;
    if (isLast && !hasWriting(layer)) {
      showHint('Write something in this layer first, then go deeper.');
      ui.title.focus();
      return;
    }
    const added = await enqueue(() => persistLayer(layer));
    if (closed) return;
    const depth = depthOf(layer);
    // Re-read after the await: a second quick click must not add a second draft.
    if (depth === thought.layers.length) thought.layers.push(newLayer(layer.symbol ?? thought.symbol ?? null));
    open(depth + 1, { focus: true });
    afterSave();
    if (added) spiral.grow(depth);
    refreshList();
  }

  async function deleteLayer() {
    const layer = current();
    const depth = openDepth;
    if (hasWriting(layer)) {
      const ok = await confirmDialog({ title: `Delete layer ${depth}?`, message: 'What you wrote in this layer will be gone, and its ring with it.', confirmLabel: 'Delete layer', danger: true });
      if (!ok) return;
    }
    await enqueue(async () => {
      if (layer.id != null) await api.layers.remove(layer.id); // read inside the queue: a save may have just given it an id
    });
    if (closed) return;
    thought.layers = thought.layers.filter((candidate) => candidate !== layer);
    if (!thought.layers.length) thought.layers.push(newLayer(thought.symbol));
    followFirstLayer();
    open(Math.min(depth, thought.layers.length));
    afterSave();
    toast('Layer deleted.');
    if (thought.id != null) refreshList();
  }

  async function deleteThought() {
    const ok = await confirmDialog({
      title: 'Delete this thought?',
      message: deleteThoughtMessage(thought.name, savedLayerCount()),
      confirmLabel: 'Delete thought',
      danger: true,
    });
    if (!ok) return;
    await enqueue(() => api.thoughts.remove(thought.id));
    setState({ thoughts: state.thoughts.filter((candidate) => candidate.id !== thought.id) });
    skipGuard = true;
    location.hash = '';
    toast('Thought deleted.');
  }

  // Errors from a click: show them and carry on.
  const guarded = (fn) => async (...args) => {
    try {
      await fn(...args);
    } catch (error) {
      showError(error);
    }
  };

  // ---- opening a layer: the card ---------------------------------------------------------------

  function pickSymbol(layer, symbolId, legend) {
    layer.symbol = symbolId;
    legend.textContent = `Built on ${symbolLabel(symbolById(symbolId))}`;
    if (depthOf(layer) === 1) followFirstLayer();
    drawLoops();
    spiral.pop(depthOf(layer));
    showHint('');
    updateSaveState();
    updateMeta();
  }

  function symbolPicker(layer) {
    const picked = symbolById(layer.symbol);
    const legend = h('legend', { class: 'symbol-pick-label' }, picked ? `Built on ${symbolLabel(picked)}` : 'What is this layer built on?');
    return h(
      'fieldset',
      { class: 'symbol-pick' },
      legend,
      h(
        'div',
        { class: 'symbol-options' },
        SYMBOLS.map((option) =>
          h(
            'label',
            { class: 'symbol-option', title: symbolLabel(option) },
            h('input', {
              type: 'radio',
              name: `layer-symbol-${depthOf(layer)}`,
              value: option.id,
              checked: layer.symbol === option.id,
              'aria-label': symbolLabel(option),
              onchange: () => pickSymbol(layer, option.id, legend),
            }),
            medallionIcon(option, 34),
          ),
        ),
      ),
    );
  }

  function insightToggle(layer) {
    const button = h('button', { class: 'toggle-btn push-right', type: 'button', 'aria-pressed': 'false' });
    const paint = () => {
      button.setAttribute('aria-pressed', String(layer.isInsight));
      button.replaceChildren(...(layer.isInsight ? [icons.check(16), 'Insight'] : ['Mark as insight']));
    };
    button.addEventListener('click', () => {
      layer.isInsight = !layer.isInsight;
      paint();
      drawLoops();
      updateSaveState();
    });
    paint();
    return button;
  }

  function buildCard({ direction = 0, focus = false } = {}) {
    const layer = current();
    const depth = openDepth;
    const behind = thought.layers.length - depth;
    const [titlePrompt, detailsPrompt] = promptsFor(depth);

    ui.hint = h('p', { class: 'card-hint', role: 'status' });
    ui.saveState = h('span', { class: 'save-state', 'aria-live': 'polite' });

    const edited = () => {
      showHint('');
      drawLoops();
      updateSaveState();
    };
    const title = h('textarea', { class: 'layer-title', rows: 1, value: layer.title, placeholder: titlePrompt, maxlength: 200, 'data-autosize': true, 'aria-label': `Layer ${depth}: the thought` });
    const details = h('textarea', { class: 'layer-details', rows: 5, value: layer.details, placeholder: detailsPrompt, maxlength: 20000, 'data-autosize': true, 'aria-label': `Layer ${depth}: details` });
    ui.title = title;
    title.addEventListener('input', () => {
      stripBreaks(title);
      layer.title = title.value;
      autosize(title);
      edited();
    });
    title.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        details.focus();
      }
    });
    details.addEventListener('input', () => {
      layer.details = details.value;
      autosize(details);
      edited();
    });

    const saveThought = h('button', { class: 'icon-btn save-thought', type: 'button', title: 'Save this thought', 'aria-label': 'Save this thought' }, icons.diamond(24));
    saveThought.addEventListener('click', guarded(() => saveWholeThought(saveThought)));
    const saveLayer = h('button', { class: 'icon-btn save-layer', type: 'button', title: 'Save this layer (Ctrl/⌘ + Enter)', 'aria-label': 'Save this layer' }, icons.spiral(24));
    saveLayer.addEventListener('click', guarded(() => saveOpenLayer(saveLayer)));
    saveLayer.addEventListener('animationend', () => saveLayer.classList.remove('spin'));
    details.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        saveLayer.click();
      }
    });

    const deeper = h('button', { class: 'deeper', type: 'button', title: behind ? `Save and go to layer ${depth + 1}` : `Save and start layer ${depth + 1}` }, icons.spiral(20), h('span', {}, 'Deeper'));
    deeper.addEventListener('click', guarded(goDeeper));
    const showDelete = layer.id != null || hasWriting(layer) || thought.layers.length > 1;

    const card = h(
      'article',
      { class: `layer-card${direction > 0 ? ' from-deeper' : direction < 0 ? ' from-shallower' : ''}`, 'aria-label': `Layer ${depth} of ${thought.layers.length}` },
      h('header', { class: 'layer-head' }, h('span', { class: 'layer-num' }, `Layer ${depth} of ${thought.layers.length}`), ui.saveState),
      symbolPicker(layer),
      h('div', { class: 'layer-row' }, title, saveThought),
      h('div', { class: 'layer-row align-top' }, details, saveLayer),
      ui.hint,
      h(
        'footer',
        { class: 'layer-foot' },
        deeper,
        depth > 1 ? h('button', { class: 'link-btn', type: 'button', onclick: () => open(depth - 1) }, `Back to layer ${depth - 1}`) : null,
        insightToggle(layer),
        showDelete
          ? h('button', { class: 'icon-btn quiet', type: 'button', title: 'Delete this layer', 'aria-label': 'Delete this layer', onclick: guarded(deleteLayer) }, icons.trash(18))
          : null,
      ),
      h('p', { class: 'card-legend' }, h('span', {}, icons.diamond(14), ' saves the whole thought'), h('span', {}, icons.spiral(14), ' saves this layer')),
    );
    const edges = Array.from({ length: Math.min(3, behind) }, (_, index) => h('div', { class: 'stack-edge', style: `--k:${index + 1}`, 'aria-hidden': 'true' }));
    cardSlot.replaceChildren(h('div', { class: 'stack', style: `--behind:${edges.length}` }, edges.reverse(), card));

    updateSaveState();
    requestAnimationFrame(() => {
      autosize(title);
      autosize(details);
    });
    if (focus) (layer.title ? details : title).focus({ preventScroll: true });
  }

  function open(depth, { focus = false } = {}) {
    const direction = Math.sign(depth - openDepth);
    openDepth = Math.max(1, Math.min(depth, thought.layers.length));
    if (thought.id != null) remember(thought.id, openDepth);
    drawLoops();
    updateMeta();
    buildCard({ direction, focus });
  }

  // ---- leaving ----------------------------------------------------------------------------------

  function askToSave() {
    return new Promise((resolve) => {
      let answer = false; // closing the dialog any other way keeps you here
      const discard = h('button', { class: 'btn ghost danger-text push-left', type: 'button', onclick: () => { answer = true; dialog.close(); } }, 'Discard changes');
      const keep = h('button', { class: 'btn ghost', type: 'button', onclick: () => dialog.close() }, 'Keep editing');
      const save = h('button', { class: 'btn primary', type: 'button' }, 'Save thought');
      save.addEventListener('click', async () => {
        save.disabled = discard.disabled = keep.disabled = true;
        try {
          await saveWholeThought();
          answer = true;
        } catch (error) {
          showError(error);
        }
        dialog.close();
      });
      const dialog = openDialog({
        title: 'Save before you go?',
        body: h('p', { class: 'dialog-text' }, 'Some of this thought isn’t saved yet.'),
        footer: [discard, keep, save],
        focus: keep, // a stray Space or Enter must not throw the writing away
        onClose: () => resolve(answer),
      });
    });
  }

  async function beforeLeave() {
    if (closed || skipGuard || !thought) return true;
    await queue.catch(() => {}); // going home waits for the last save
    const mayLeave = !isDirty() || (await askToSave());
    if (!mayLeave && deferredRoute) {
      replaceRoute(deferredRoute);
      routeHash = deferredRoute;
    }
    deferredRoute = null;
    return mayLeave;
  }

  const warnOnUnload = (event) => {
    if (thought && !closed && !skipGuard && isDirty()) {
      event.preventDefault();
      event.returnValue = '';
    }
  };
  window.addEventListener('beforeunload', warnOnUnload);

  // ---- building the page ------------------------------------------------------------------------

  function mount() {
    nameField.value = thought.name;
    nameField.addEventListener('input', () => {
      stripBreaks(nameField);
      autosize(nameField);
      updateMeta();
    });
    nameField.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (current().title) nameField.blur();
      else ui.title?.focus();
    });
    coreToggle.addEventListener('click', () => {
      thought.coreReached = !thought.coreReached;
      updateMeta();
    });
    deleteFoot.append(h('button', { class: 'btn ghost danger-text', type: 'button', onclick: guarded(deleteThought) }, icons.trash(16), h('span', {}, 'Delete thought')));
    deleteFoot.hidden = thought.id == null;

    page.replaceChildren(
      h('header', { class: 'thought-head' }, h('h1', { class: 'thought-title' }, nameField), h('div', { class: 'thought-meta-row' }, metaEl, coreToggle)),
      h('div', { class: 'thought-grid' }, spiralCol, h('div', { class: 'card-col' }, cardSlot)),
      deleteFoot,
    );
    requestAnimationFrame(() => autosize(nameField));
    setPageTitle(thought.name || 'New thought');
    drawLoops();
    updateMeta();
    buildCard();
    if (thought.id == null) nameField.focus();
  }

  async function load() {
    if (id == null) {
      const first = symbolById(symbol)?.id ?? null;
      thought = { id: null, name: '', savedName: '', symbol: first, createdAt: null, coreReached: false, savedCore: false, layers: [newLayer(first)] };
      return mount();
    }
    let data;
    try {
      data = await api.thoughts.get(id);
    } catch (error) {
      if (closed) return;
      page.replaceChildren(
        h('div', { class: 'missing' }, h('h1', {}, 'This thought isn’t here'), h('p', {}, error.message), h('a', { class: 'btn', href: '#' }, icons.back(), h('span', {}, 'Back to the ring'))),
      );
      return;
    }
    if (closed) return;
    thought = { id: data.id, name: data.name, savedName: data.name, symbol: data.symbol, createdAt: data.createdAt, coreReached: data.coreReached, savedCore: data.coreReached, layers: data.layers.map(fromServer) };
    if (!thought.layers.length) thought.layers.push(newLayer(thought.symbol));
    const remembered = rememberedLayer(thought.id);
    openDepth = remembered && remembered <= thought.layers.length ? remembered : thought.layers.length;
    mount();
  }
  load();

  return {
    beforeLeave,
    destroy() {
      closed = true;
      window.removeEventListener('beforeunload', warnOnUnload);
      spiral.destroy();
    },
  };
}
