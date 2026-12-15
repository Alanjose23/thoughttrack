// The pure parts of Your numbers (spec 4.3): the six tiles and the activity chart's geometry.
// No DOM here, so tests can run it in Node.
//
// Exports
//   formatCount(value, decimals = 0)   the number as the page shows it (locale grouping, fixed decimals)
//   cutName(name)                      the name cut to 34 characters: 33 and an ellipsis when longer
//   numberTiles(stats)                 [{ label, value, unit?, note }] for the six tiles
//   chartLayout(activity, width, height)  { baseline, tickY, bars } for the 14-day chart; each bar is
//                                      { index, count, isToday, showValue, left, width, top, centre }

import { plural, formatMinutes } from './util.js';

const NAME_LIMIT = 34;
const CHART_TOP = 20; // room for the value labels above the tallest bar
const CHART_BOTTOM = 22; // room for the tick labels under the axis
const MAX_BAR_WIDTH = 24;

export const formatCount = (value, decimals = 0) =>
  value.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

export const cutName = (name) => (name.length > NAME_LIMIT ? `${name.slice(0, NAME_LIMIT - 1).trimEnd()}…` : name);

function pagesNote({ reading, study }) {
  if (study?.minutesThisWeek) return `plus ${formatMinutes(study.minutesThisWeek)} of study`;
  return reading.booksFinished === 1 ? '1 book finished' : `${reading.booksFinished} books finished`;
}

export function numberTiles(stats) {
  const deepest = stats.layers.deepest;
  return [
    { label: 'Thoughts', value: stats.thoughts.total, note: `${stats.thoughts.newThisWeek} new in the last 7 days` },
    { label: 'Layers', value: stats.layers.total, note: `${formatCount(stats.layers.averageDepth, 1)} per thought on average` },
    {
      label: 'Deepest thought',
      value: deepest ? deepest.depth : 0,
      unit: deepest?.depth === 1 ? 'layer' : 'layers',
      note: deepest ? cutName(deepest.name) : 'Save a layer to start one growing',
    },
    { label: 'Tasks done today', value: stats.tasks.doneToday, note: `${stats.tasks.open} still open` },
    { label: 'Pages this week', value: stats.reading.pagesThisWeek, note: pagesNote(stats) },
    {
      label: 'Streak',
      value: stats.streak.current,
      unit: stats.streak.current === 1 ? 'day' : 'days',
      note: `Best run: ${plural(stats.streak.best, 'day')}`,
    },
  ];
}

export function chartLayout(activity, width, height) {
  const baseline = height - CHART_BOTTOM;
  const plotHeight = height - CHART_TOP - CHART_BOTTOM;
  const highest = Math.max(1, ...activity.map((day) => day.count));
  const slot = width / activity.length;
  const barWidth = Math.min(MAX_BAR_WIDTH, slot * 0.62);
  const tallest = activity.reduce((best, day, i) => (day.count > activity[best].count ? i : best), 0);
  const bars = activity.map(({ count }, index) => {
    const left = slot * index + (slot - barWidth) / 2;
    return {
      index,
      count,
      isToday: index === activity.length - 1,
      showValue: count > 0 && (index === activity.length - 1 || index === tallest),
      left,
      width: barWidth,
      top: baseline - (count / highest) * plotHeight,
      centre: slot * index + slot / 2,
    };
  });
  return { baseline, tickY: height - 5, bars };
}
