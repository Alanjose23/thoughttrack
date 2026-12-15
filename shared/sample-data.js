// The starter content for a new database and for the demo (spec 8.4). Plain data, no database or DOM.
// Exports: STARTER_QUOTES; sampleData(now = new Date()) -> {
//   appName, thoughts, layers (flat, each with thoughtIndex), tasks, notes, weekNotes, subjects, readings,
//   events: [{ kind, type, index, amount, createdAt }] where type/index point into the list of that name
//   (thought, layer, task, subject, reading) }
// Everything is placed relative to `now`, over the last three weeks, between 11:00 and 14:00 local time. A narrow
// midday band keeps each event on the same calendar day for a viewer whose time zone is up to ~10 hours away.
// The events give a current streak of 5 days and a best of 6.
import { weekStart } from './activity.js';

// The quotes every new database and the demo start with: [text, author].
export const STARTER_QUOTES = [
  ['Know thyself.', 'Inscription at Delphi'],
  ['The unexamined life is not worth living.', 'Socrates, in Plato’s Apology'],
  ['Look within. Within is the fountain of good, and it will ever bubble up, if thou wilt ever dig.', 'Marcus Aurelius, tr. George Long'],
  ['A journey of a thousand miles begins with a single step.', 'Lao Tzu'],
  ['I went to the woods because I wished to live deliberately.', 'Henry David Thoreau, Walden'],
];

// Each layer is [daysAgo, title, details, isInsight?]; `symbols` is the symbol of each layer (default: the thought's).
const THOUGHTS = [
  {
    name: 'Needing to be the one who knows', symbol: 'pride', core: false,
    symbols: ['pride', 'pride', 'pride', 'envy', 'pride', 'wrath', 'pride'],
    layers: [
      [19, 'I correct people', 'Even small slips in meetings. I hear myself doing it and can’t stop.'],
      [18, 'It feels like helping', 'I call it accuracy. It’s also about being seen as the sharp one.'],
      [17, 'Being right is what I bring', 'If I’m not the one who knows, I’m not sure why I’m in the room.'],
      [13, 'Where did I learn that?', 'School rewarded the quick answer, and so did dinner at home.'],
      [10, 'Not knowing is allowed', 'The people I trust most say “I’m not sure” without flinching.', true],
      [7, 'Ask before I correct', 'One honest question first, then see if the correction still matters.'],
      [4, 'Quieter, and better', 'Two meetings without correcting anyone. Nobody missed it.'],
    ],
  },
  {
    name: 'Her good news stung', symbol: 'envy', core: false, symbols: ['envy', 'sloth'],
    layers: [
      [16, 'I smiled and felt sick', 'A friend’s book deal. I said congratulations and meant half of it.'],
      [15, 'It isn’t about her', 'She has something I’ve wanted and haven’t worked for.'],
    ],
  },
  {
    name: 'Why I keep putting off the big project', symbol: 'sloth', core: true, symbols: ['sloth', 'sloth', 'pride', 'sloth'],
    layers: [
      [12, 'I keep postponing it', 'Every morning I plan to start. By evening it’s still untouched.'],
      [9, 'It feels too big to begin', 'There’s no obvious first step, so every step feels like the wrong one.'],
      [6, 'I’m afraid it won’t be good', 'If I never start, it stays perfect in my head.', true],
      [2, 'Start small, on purpose', 'Thirty rough minutes a day. Quality is a later layer, not the first one.'],
    ],
  },
  {
    name: 'Filling up on news before breakfast', symbol: 'gluttony', core: false,
    layers: [
      [4, 'Mornings feel crowded', 'Phone first, then coffee, and I’m full of other people’s noise before I’ve begun.'],
      [4, 'Quiet before input', 'Ten minutes of reading or writing before any screen.', true],
    ],
  },
  {
    name: 'Snapping at small things', symbol: 'wrath', core: false,
    layers: [
      [3, 'I bit his head off', 'He asked where the keys were and I answered as if he’d accused me.'],
      [1, 'It’s never the keys', 'By evening I’m carrying the whole day, and anything small tips it over.'],
      [0, '', ''],
    ],
  },
  {
    name: 'Keeping things I never use', symbol: 'avarice', core: false,
    layers: [
      [1, 'The cupboard of maybe-someday', 'Cables, jars, a bread maker. I keep them just in case.'],
      [1, 'Letting go feels like losing', 'As if having less would make me less safe.'],
    ],
  },
];

const SUBJECTS = [
  { name: 'Goethe’s way of looking at plants', added: 9, log: [[8, 30], [6, 45], [2, 30], [0, 15]] },
  { name: 'Drawing from observation', added: 15, log: [[13, 20], [10, 20], [3, 25]] },
];

// log: [daysAgo, pages]
const READINGS = [
  { title: 'Meditations', author: 'Marcus Aurelius', totalPages: 254, status: 'reading', added: 14, log: [[13, 20], [10, 18], [9, 14], [7, 12], [6, 10], [4, 16], [2, 12], [1, 10]] },
  { title: 'Walden', author: 'Henry David Thoreau', totalPages: 352, status: 'reading', added: 3, log: [[3, 18], [0, 28]] },
  { title: 'Siddhartha', author: 'Hermann Hesse', totalPages: 152, status: 'to-read', added: 2, log: [] },
  { title: 'Letters to a Young Poet', author: 'Rainer Maria Rilke', totalPages: 128, status: 'finished', added: 21, log: [[20, 40], [18, 44], [8, 44]] },
];

export function sampleData(now = new Date()) {
  let clamped = 0;
  // Local time `daysAgo` days back; anything that would fall after `now` is placed just before it.
  const at = (daysAgo, hour = 9, minute = 0) => {
    const date = new Date(now);
    date.setDate(date.getDate() - daysAgo);
    date.setHours(hour, minute, 0, 0);
    return (date > now ? new Date(now.getTime() - 60000 * (5 + clamped++)) : date).toISOString();
  };
  const today = now.toLocaleDateString('en-CA');

  const thoughts = [];
  const layers = [];
  const events = [];
  THOUGHTS.forEach((thought, index) => {
    const times = thought.layers.map(([daysAgo], i) => at(daysAgo, 11 + (i % 3), 15 + index * 7));
    thoughts.push({ name: thought.name, symbol: thought.symbol, coreReached: thought.core, createdAt: times[0], updatedAt: times.at(-1) });
    events.push({ kind: 'thought_created', type: 'thought', index, amount: 1, createdAt: times[0] });
    thought.layers.forEach(([, title, details, isInsight = false], i) => {
      const layerIndex = layers.length;
      layers.push({ thoughtIndex: index, depth: i + 1, title, details, symbol: thought.symbols?.[i] ?? thought.symbol, isInsight, createdAt: times[i], updatedAt: times[i] });
      // The first layer comes with the thought, so only the others count as added.
      if (i > 0) events.push({ kind: 'layer_added', type: 'layer', index: layerIndex, amount: 1, createdAt: times[i] });
      if (isInsight) events.push({ kind: 'insight_marked', type: 'layer', index: layerIndex, amount: 1, createdAt: times[i] });
    });
    if (thought.core) events.push({ kind: 'core_reached', type: 'thought', index, amount: 1, createdAt: times.at(-1) });
  });

  const tasks = [
    { text: 'Write for 30 minutes on the project', doneAt: at(0, 12, 40) },
    { text: 'Reply to Sam about Saturday', doneAt: null },
    { text: 'Walk before lunch', doneAt: at(0, 12, 55) },
    { text: 'Water the plants', doneAt: null },
  ].map((task, index) => {
    if (task.doneAt) events.push({ kind: 'task_done', type: 'task', index, amount: 1, createdAt: task.doneAt });
    return { text: task.text, done: task.doneAt !== null, doneAt: task.doneAt, createdAt: at(1, 12, 30) };
  });

  const subjects = SUBJECTS.map((subject, index) => {
    for (const [daysAgo, minutes] of subject.log) events.push({ kind: 'study_logged', type: 'subject', index, amount: minutes, createdAt: at(daysAgo, 12, 40) });
    return {
      name: subject.name,
      minutesTotal: subject.log.reduce((sum, [, minutes]) => sum + minutes, 0),
      status: 'studying',
      createdAt: at(subject.added, 11, 0),
      updatedAt: at(subject.log.at(-1)[0], 12, 40),
    };
  });

  const readings = READINGS.map((book, index) => {
    for (const [daysAgo, pages] of book.log) events.push({ kind: 'pages_read', type: 'reading', index, amount: pages, createdAt: at(daysAgo, 12, 10) });
    const lastRead = book.log.at(-1)?.[0];
    const finishedAt = book.status === 'finished' ? at(lastRead, 12, 20) : null;
    if (finishedAt) events.push({ kind: 'book_finished', type: 'reading', index, amount: 1, createdAt: finishedAt });
    return {
      title: book.title,
      author: book.author,
      totalPages: book.totalPages,
      currentPage: book.log.reduce((sum, [, pages]) => sum + pages, 0),
      status: book.status,
      finishedAt,
      createdAt: at(book.added, 11, 0),
      updatedAt: finishedAt ?? (lastRead === undefined ? at(book.added, 11, 0) : at(lastRead, 12, 10)),
    };
  });

  return {
    appName: 'Inward',
    thoughts,
    layers,
    tasks,
    notes: [{ day: today, thinking: 'What if the big project is really three smaller ones?\nStart with the part I already understand.', updatedAt: at(0, 12, 20) }],
    weekNotes: [{ week: weekStart(today), willing: 'Thirty minutes on the project each day, a walk before screens, and one honest no.', updatedAt: at(0, 12, 25) }],
    subjects,
    readings,
    events,
  };
}
