// The pure parts of the thought page: what a layer is, when it counts as changed, and the wording.
// No DOM here, so tests can run it in Node.
//
// A layer in the page is { id (null until saved), title, details, symbol (id or null), isInsight,
// saved: { title, details, symbol, isInsight } | null }. `saved` is what the server holds.
//
// Exports
//   PROMPTS, promptsFor(depth)      the [title, details] placeholders for a depth (spec appendix B; 6 repeats)
//   hasWriting(layer)               a title or details beyond spaces
//   newLayer(symbol)                an empty draft built on `symbol`
//   fromServer(layer)               a saved layer from an API layer
//   layerChanged(layer)             a saved layer differs from the server's copy; a draft has writing
//   markSaved(layer, fields)        record `fields` ({ title, details, symbol, isInsight }) as what the server holds
//   typedName(text)                 the name as it would be saved (trimmed)
//   nameChanged(typed, savedName)   the typed name is non-empty and differs from the saved one
//   firstName(typed, layers)        the name a new thought is created with
//   metaLine(info)                  the line under the name (spec 4.1, 4.2, D6)
//   deleteThoughtMessage(name, savedLayerCount)

import { plural, monthDay } from './util.js';
import { symbolById } from '../../shared/symbols.js';

export const PROMPTS = [
  ['What’s the thought?', 'Write it plainly, the way it first shows up.'],
  ['Why does it matter to you?', 'What makes this thought stick around?'],
  ['What’s underneath that?', 'Name the feeling or need below it.'],
  ['Where does it come from?', 'A memory, a belief, a habit?'],
  ['What does it ask of you?', 'If you took it seriously, what would you do?'],
  ['Go one layer deeper', 'What’s still unsaid?'],
];

export const promptsFor = (depth) => PROMPTS[Math.min(Math.max(depth, 1), PROMPTS.length) - 1];

export const hasWriting = (layer) => !!(layer.title.trim() || layer.details.trim());

export const newLayer = (symbol = null) => ({ id: null, title: '', details: '', symbol, isInsight: false, saved: null });

export const fromServer = (layer) => {
  const fields = { title: layer.title, details: layer.details, symbol: layer.symbol ?? null, isInsight: !!layer.isInsight };
  return { id: layer.id, ...fields, saved: { ...fields } };
};

export function layerChanged(layer) {
  if (!layer.saved) return hasWriting(layer);
  const { saved } = layer;
  return layer.title !== saved.title || layer.details !== saved.details || (layer.symbol ?? null) !== saved.symbol || layer.isInsight !== saved.isInsight;
}

export function markSaved(layer, fields) {
  layer.saved = { title: fields.title, details: fields.details, symbol: fields.symbol ?? null, isInsight: fields.isInsight };
}

export const typedName = (text) => text.trim();

export const nameChanged = (typed, savedName) => !!typedName(typed) && typedName(typed) !== (savedName ?? '');

export const firstName = (typed, layers) => typedName(typed) || layers[0]?.title.slice(0, 120).trim() || 'Untitled thought';

export function metaLine({ id, symbol, createdAt, savedLayers, coreReached, nameUnsaved }) {
  const on = symbolById(symbol)?.name;
  if (id == null) return `A new seed${on ? ` on ${on}` : ''}. Name it, write the first layer, then save with ◇ or the spiral.`;
  const layers = savedLayers ? plural(savedLayers, 'layer') : 'Just a seed so far';
  return `${layers}${on ? `, started on ${on}` : ''}. Started ${monthDay(createdAt)}.${coreReached ? ' Reached the core.' : ''}${nameUnsaved ? ' Name not saved yet.' : ''}`;
}

export const deleteThoughtMessage = (name, savedLayerCount) =>
  `“${name}” and ${savedLayerCount === 0 ? 'its seed' : savedLayerCount === 1 ? 'its layer' : `all ${savedLayerCount} layers`} will be deleted. This can’t be undone.`;
