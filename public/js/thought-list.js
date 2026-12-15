// Searching and sorting for the All thoughts dialog. No DOM, so tests can run it in Node.
//
// Exports
//   SORTS                          [{ id, label }] in the order the sort select shows them
//   visibleThoughts(thoughts, query, sortId)   thoughts whose name contains the query (ignoring case and
//                                  outer spaces), sorted; the input is not changed

export const SORTS = [
  { id: 'recent', label: 'Recently changed' },
  { id: 'deep', label: 'Deepest first' },
  { id: 'oldest', label: 'Oldest first' },
];

const newestChange = (a, b) => b.updatedAt.localeCompare(a.updatedAt);

const compare = {
  recent: newestChange,
  deep: (a, b) => b.layerCount - a.layerCount || newestChange(a, b),
  oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
};

export function visibleThoughts(thoughts, query, sortId) {
  const needle = query.trim().toLowerCase();
  return thoughts.filter((thought) => thought.name.toLowerCase().includes(needle)).sort(compare[sortId]);
}
