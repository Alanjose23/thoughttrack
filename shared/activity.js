// Day maths for the numbers (spec 8.2). Days are 'YYYY-MM-DD' strings; weeks are named by their Monday.
// Exports:
//   dayFormatter(tz)  -> (dateOrIso) => 'YYYY-MM-DD' in that IANA zone (UTC if the zone is invalid)
//   shiftDay(day, n)  -> the day n days later (n may be negative)
//   weekStart(day)    -> the Monday of that day's week
//   summarizeActivity(events, { tz, days = 14, now = new Date() })
//       events: [{ kind, amount, createdAt }]
//       -> { today, activity: [{ day, count }] (oldest first), streak: { current, best },
//            weekSum(kind) (sum of amounts over today and the 6 days before it) }

export function dayFormatter(tz) {
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' });
  }
  return (date) => formatter.format(new Date(date));
}

export function shiftDay(day, n) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

export function weekStart(day) {
  const sinceMonday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return shiftDay(day, -sinceMonday);
}

export function summarizeActivity(events, { tz, days = 14, now = new Date() }) {
  const dayOf = dayFormatter(tz);
  const today = dayOf(now);

  const counts = new Map();
  const sums = new Map(); // kind -> Map(day -> amount)
  for (const event of events) {
    const day = dayOf(event.createdAt);
    if (event.amount > 0) counts.set(day, (counts.get(day) ?? 0) + 1);
    const byDay = sums.get(event.kind) ?? new Map();
    byDay.set(day, (byDay.get(day) ?? 0) + event.amount);
    sums.set(event.kind, byDay);
  }

  const activity = Array.from({ length: days }, (_, i) => {
    const day = shiftDay(today, i - (days - 1));
    return { day, count: counts.get(day) ?? 0 };
  });

  // Longest run of consecutive active days (best), and the run ending today or yesterday (current).
  let best = 0;
  for (const day of counts.keys()) {
    if (counts.has(shiftDay(day, -1))) continue; // not the start of a run
    let length = 0;
    while (counts.has(shiftDay(day, length))) length++;
    best = Math.max(best, length);
  }
  let current = 0;
  let cursor = counts.has(today) ? today : shiftDay(today, -1);
  while (counts.has(cursor)) {
    current++;
    cursor = shiftDay(cursor, -1);
  }

  const weekSum = (kind) => {
    const byDay = sums.get(kind);
    if (!byDay) return 0;
    let total = 0;
    for (let i = 0; i < 7; i++) total += byDay.get(shiftDay(today, -i)) ?? 0;
    return total;
  };

  return { today, activity, streak: { current, best }, weekSum };
}
