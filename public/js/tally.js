// How much has been built on each symbol (spec 3.4). A thought summary is { symbol, layerCount,
// layerSymbols: { symbolId: layers } } from the API.
//
// Exports
//   layersOn(thought, symbolId)   layers of this thought built on the symbol, plus (for the thought's own
//                                 symbol) the layers that carry no symbol of their own.
//   symbolTallies(thoughts)       Map symbolId -> { thoughts, layers }: thoughts = how many start on it,
//                                 layers = how many are built on it. Symbols with neither are absent.

export function layersOn(thought, symbolId) {
  const bySymbol = thought.layerSymbols ?? {};
  const unassigned = thought.layerCount - Object.values(bySymbol).reduce((sum, n) => sum + n, 0);
  return (bySymbol[symbolId] ?? 0) + (thought.symbol === symbolId ? Math.max(0, unassigned) : 0);
}

export function symbolTallies(thoughts) {
  const tallies = new Map();
  const tally = (id) => tallies.get(id) ?? tallies.set(id, { thoughts: 0, layers: 0 }).get(id);
  for (const thought of thoughts) {
    if (thought.symbol) tally(thought.symbol).thoughts += 1;
    for (const id of new Set([thought.symbol, ...Object.keys(thought.layerSymbols ?? {})])) {
      if (id) tally(id).layers += layersOn(thought, id);
    }
  }
  return tallies;
}
