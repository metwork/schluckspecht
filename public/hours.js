// Die Öffnungszeiten der angezeigten Tankstelle.
import { el } from './dom.js';

const DAY_RANGE = /\b(Mo|Di|Mi|Do|Fr|Sa|So)-(Mo|Di|Mi|Do|Fr|Sa|So)\b/g;
const daysText = (text) => {
  const clean = text.trim().replace(DAY_RANGE, '$1–$2').replace('ausser', 'außer');
  return clean.charAt(0).toUpperCase() + clean.slice(1);
};

// "06:00:00" bis "22:30:00" -> "06:00–22:30". Ein ganzer Tag endet um 00:00, 23:59 oder 24:00 Uhr.
function timeText({ start, end }) {
  const [from, to] = [start, end].map((time) => time.slice(0, 5));
  const untilMidnight = ['00:00', '23:59', '24:00'].includes(to);
  if (from === '00:00' && untilMidnight) return 'rund um die Uhr';
  return `${from}–${untilMidnight ? '24:00' : to}`;
}

// Eine Zeile je Gruppe von Tagen, mittags geschlossene Tankstellen haben mehrere Zeiten.
export function hoursRows({ wholeDay, openingTimes }) {
  if (wholeDay) return [['Täglich', 'rund um die Uhr']];
  const rows = new Map();
  for (const { text, ...times } of openingTimes) {
    const days = daysText(text);
    rows.set(days, [...(rows.get(days) ?? []), timeText(times)]);
  }
  return [...rows].map(([days, times]) => [days, times.join(', ')]);
}

// Ausnahmen kommen als fertiger Text: "24.12.2026, 14:00:00 - 26.12.2026, 23:59:00: geschlossen".
// Liegt der letzte Tag darin zurück, ist die Ausnahme vorbei. Das laufende Jahr ist klar.
export function hoursChanges({ overrides }, now = Date.now()) {
  const isOver = (text) => {
    const [, day, month, year] = [...text.matchAll(/(\d\d?)\.(\d\d?)\.(\d{4})/g)].at(-1) ?? [];
    return new Date(year, month - 1, Number(day) + 1) <= now; // ohne Datum nie
  };
  return overrides
    .filter((text) => !isOver(text))
    .map((text) => text.replace(/(\d\d:\d\d):\d\d/g, '$1').replaceAll(`.${new Date(now).getFullYear()}`, '.').replace(' - ', ' bis '));
}

export function hoursContent(hours) {
  const rows = hoursRows(hours);
  return el(
    'div',
    {},
    rows.length
      ? el('dl', {}, ...rows.map(([days, times]) => el('div', {}, el('dt', {}, days), el('dd', {}, times))))
      : el('p', {}, 'Keine Öffnungszeiten angegeben.'),
    ...hoursChanges(hours).map((text) => el('p', { class: 'change' }, text)),
  );
}

// Es gibt sie auf der Seite nur einmal, wie das Diagramm. Beim zweiten Öffnen einer
// Tankstelle stehen die bekannten Zeiten sofort da.
export function createHours(load) {
  const node = el('div', { class: 'hours-body' });
  const known = new Map();
  let shown;
  let asked;

  async function update(id) {
    asked = id;
    let next;
    try {
      next = hoursContent(await load({ id }));
      known.set(id, next);
    } catch (failure) {
      next = known.get(id) ?? el('p', {}, failure.message);
      // Beim nächsten Anlass wird es noch einmal versucht.
      if (asked === id) asked = null;
    }
    // Inzwischen kann eine andere Tankstelle offen sein.
    if (id === shown) node.replaceChildren(next);
  }

  return function show(id) {
    if (id !== shown) node.replaceChildren(...[known.get(id)].filter(Boolean));
    shown = id;
    if (id !== asked) update(id);
    return node;
  };
}
