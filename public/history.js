// Price history calculations and labels independent of the DOM. Each fuel grade has a list of [from, to,
// price] intervals. The server converts them into chart sections.
const DAY = 86_400_000;

// Plot every price for up to a week. For longer periods, show the range as a bar per day or week
// (`span`).
export const RANGES = {
  day: { name: 'Tag', title: 'letzte 24 Stunden', days: 1 },
  week: { name: 'Woche', title: 'letzte 7 Tage', days: 7 },
  month: { name: 'Monat', title: 'Spanne je Tag', days: 30, span: 1 },
  year: { name: 'Jahr', title: 'Spanne je Woche', days: 364, span: 7 },
};

// Advice, charts and favorites share the daily history for a given price timestamp.
export function createHistoryLoader(load) {
  const days = new Map();
  return (params, time) => {
    if (params.range !== 'day') return load(params);
    const key = `${params.id} ${params.fuel} ${time}`;
    if (!days.has(key)) {
      if (days.size >= 100) days.delete(days.keys().next().value);
      const request = load(params);
      days.set(key, request);
      request.catch(() => days.delete(key));
    }
    return days.get(key);
  };
}

// Local midnight with an optional offset in days.
function midnight(time, days = 0) {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

// The daily view ends now. Longer ranges include whole calendar days through tonight.
export function timeFrame({ days }, now) {
  return days === 1 ? { from: now - DAY, to: now } : { from: midnight(now, 1 - days), to: midnight(now, 1) };
}

const within = (history, { from, to }) =>
  history.filter(([since, until]) => since < to && (until > from || since >= from));

// Return individual prices for lines or the price range for each bar.
export function sections(history, { span }, frame) {
  if (!span) {
    return within(history, frame).map(([since, until, price]) => ({
      from: Math.max(since, frame.from), to: Math.min(until, frame.to), low: price, high: price,
    }));
  }
  const bars = [];
  for (let from = frame.from; from < frame.to; from = midnight(from, span)) {
    const to = midnight(from, span);
    const prices = within(history, { from, to }).map(([, , price]) => price);
    if (prices.length) bars.push({ from, to, low: Math.min(...prices), high: Math.max(...prices) });
  }
  return bars;
}

// Use the latest occurrence of the lowest and highest prices in the interval.
export function extremes(history, frame) {
  const shown = within(history, frame);
  const last = (price) => shown.findLast((period) => period[2] === price);
  const prices = shown.map(([, , price]) => price);
  return { low: last(Math.min(...prices)), high: last(Math.max(...prices)) };
}

// Use at most six rounded axis ticks. Span at least four cents so a one-cent change stays in proportion.
export function priceTicks(shown) {
  const low = Math.min(...shown.map((s) => s.low)) * 100;
  const high = Math.max(...shown.map((s) => s.high)) * 100;
  const spare = Math.max(0, 4 - (high - low)) / 2;
  const count = (step) => Math.ceil((high + spare) / step) - Math.floor((low - spare) / step);
  const step = [1, 2, 5, 10, 20, 50].find((s) => count(s) <= 5) ?? 100;
  const first = Math.floor((low - spare) / step);
  return Array.from({ length: count(step) + 1 }, (_, i) => ((first + i) * step) / 100);
}

const format = (options) => {
  const { format: text } = new Intl.DateTimeFormat('de-DE', options);
  return text;
};
const clock = format({ hour: '2-digit', minute: '2-digit' });
const weekday = format({ weekday: 'short' });
const moment = format({ weekday: 'short', hour: '2-digit', minute: '2-digit' });
const date = format({ day: 'numeric', month: 'short' });
const weekdayDate = format({ weekday: 'short', day: 'numeric', month: 'short' });
const month = format({ month: 'short' });
const shortDate = format({ day: 'numeric', month: 'numeric' });
const longDate = format({ day: 'numeric', month: 'long' });

// Label hours, weekdays, Mondays or months. With `line`, draw a grid line at the hour in daily view or
// between days in weekly view.
export function timeTicks({ days }, { from, to }) {
  const ticks = [];
  for (let start = midnight(from); start < to; start = midnight(start, 1)) {
    const day = new Date(start);
    const at = (hour) => new Date(day).setHours(hour);
    if (days === 1) for (const hour of [0, 6, 12, 18]) ticks.push({ time: at(hour), text: clock(at(hour)), line: at(hour) });
    else if (days === 7) ticks.push({ time: at(12), text: weekday(start), line: start });
    else if (days === 30) day.getDay() === 1 && ticks.push({ time: at(12), text: shortDate(start) });
    else if (day.getDate() === 15 && day.getMonth() % 2 === 0) ticks.push({ time: start, text: month(start) });
  }
  return ticks.filter(({ time }) => time >= from && time <= to);
}

// Label a section with a time range, a single date or a date range.
export function periodText({ span }, { from, to }) {
  if (span === 1) return weekdayDate(from);
  if (span) return `${date(from)} bis ${date(midnight(to, -1))}`;
  if (clock(from) === clock(to) && to - from < DAY) return `${moment(from)} Uhr`;
  return `${moment(from)} bis ${midnight(from) === midnight(to) ? clock(to) : moment(to)} Uhr`;
}

// Indicate when the highest or lowest price applied.
export function extremeText({ span }, [since, until], { from }) {
  if (span) return `am ${date(Math.max(since, from))}`;
  return since < from ? `bis ${moment(until)}` : `ab ${moment(since)}`;
}

export const startText = (time, now = Date.now()) =>
  `Aufgezeichnet ab ${midnight(time) === midnight(now) ? `heute, ${clock(time)} Uhr` : longDate(time)}`;
