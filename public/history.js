// Rechnen und Benennen rund um den Preisverlauf, ohne Zugriff auf die Seite.
// Ein Verlauf ist eine Liste von [von, bis, Preis] für eine Sorte. Der Server
// macht daraus die Abschnitte, die das Diagramm zeichnet.
const DAY = 86_400_000;

// Bis zu einer Woche zeigt eine Linie jeden Preis. Darüber wäre sie nur noch
// Gezappel, darum steht dort je Tag oder Woche (`span`) ein Balken.
export const RANGES = {
  day: { name: 'Tag', title: 'letzte 24 Stunden', days: 1 },
  week: { name: 'Woche', title: 'letzte 7 Tage', days: 7 },
  month: { name: 'Monat', title: 'Spanne je Tag', days: 30, span: 1 },
  year: { name: 'Jahr', title: 'Spanne je Woche', days: 364, span: 7 },
};

// Tipp, Diagramm und Favoriten teilen sich denselben Tagesverlauf pro Preisstand.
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

// Die Mitternacht davor, wahlweise ein paar Tage früher oder später
function midnight(time, days = 0) {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

// Der Tag reicht bis jetzt, alles Längere zeigt ganze Kalendertage bis heute Nacht.
export function timeFrame({ days }, now) {
  return days === 1 ? { from: now - DAY, to: now } : { from: midnight(now, 1 - days), to: midnight(now, 1) };
}

const within = (history, { from, to }) =>
  history.filter(([since, until]) => since < to && (until > from || since >= from));

// Die Abschnitte des Diagramms: jeder Preis einzeln oder die Spanne je Balken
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

// Der tiefste und der höchste Preis im Zeitraum, jeweils beim letzten Mal
export function extremes(history, frame) {
  const shown = within(history, frame);
  const last = (price) => shown.findLast((period) => period[2] === price);
  const prices = shown.map(([, , price]) => price);
  return { low: last(Math.min(...prices)), high: last(Math.max(...prices)) };
}

// Runde Preise für die Achse, höchstens sechs. Sie umfasst mindestens vier Cent,
// damit nicht schon ein Cent wie ein Preissprung aussieht.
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

// Beschriftung der Zeitachse: Uhrzeiten, Wochentage, Montage oder Monate. Mit `line`
// gehört eine Linie ins Diagramm, beim Tag an die Uhrzeit, bei der Woche zwischen die Tage.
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

// Wann ein Abschnitt galt: "Fr., 19:30 bis 21:15 Uhr", "Fr., 18. Dez." oder "12. Dez. bis 18. Dez."
export function periodText({ span }, { from, to }) {
  if (span === 1) return weekdayDate(from);
  if (span) return `${date(from)} bis ${date(midnight(to, -1))}`;
  if (clock(from) === clock(to) && to - from < DAY) return `${moment(from)} Uhr`;
  return `${moment(from)} bis ${midnight(from) === midnight(to) ? clock(to) : moment(to)} Uhr`;
}

// Wann es den tiefsten oder höchsten Preis gab
export function extremeText({ span }, [since, until], { from }) {
  if (span) return `am ${date(Math.max(since, from))}`;
  return since < from ? `bis ${moment(until)}` : `ab ${moment(since)}`;
}

export const startText = (time, now = Date.now()) =>
  `Aufgezeichnet ab ${midnight(time) === midnight(now) ? `heute, ${clock(time)} Uhr` : longDate(time)}`;
