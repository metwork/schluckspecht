// Compare the selected fuel grade with its own price history at the same station.
import { el, icon } from './dom.js';
import { cents, countryOf, FUELS, priceText, supports } from './stations.js';
import { trendLine } from './trend.js';

const HOUR = 3_600_000;
const MAX_AGE = 10 * 60_000;

export function eligible(s, fuel, now) {
  return countryOf(s) === 'DE' && supports(s, fuel) && s.isOpen === true && !s.stale && !s.unavailable
    && s[fuel] > 0 && Math.abs(now - s.time) < MAX_AGE;
}

// Weight each minute equally. Gaps contribute neither cost nor duration.
function mean(sections, from) {
  let duration = 0;
  let sum = 0;
  for (const section of sections) {
    const length = Math.max(0, section.to - Math.max(from, section.from));
    duration += length;
    sum += length * section.low;
  }
  return { duration, price: duration ? sum / duration : null };
}

export function assess({ sections, to }, price) {
  const last = sections.at(-1);
  // A new reading is the current price even if its interval has zero duration.
  if (!last) return { action: 'pending' };
  if (last.low !== price || to - last.to >= MAX_AGE) return null;
  const recent = mean(sections, last.to - 2 * HOUR);
  if (recent.duration < 2 * HOUR) return { action: 'pending' };

  const day = mean(sections, last.to - 24 * HOUR);
  const hours = day.duration >= 18 * HOUR ? 24 : 2;
  const average = hours === 24 ? day.price : recent.price;
  const previous = sections.findLast((s) => s.from <= last.to - HOUR);
  // Round to a tenth of a cent, matching the price display.
  const difference = Math.round((price - average) * 1000) / 1000;
  const change = Math.round((price - previous.low) * 1000) / 1000;
  let action = 'neutral';
  if (difference <= -0.02 || (difference <= -0.01 && change >= 0.01)) action = 'now';
  if (difference >= 0.02 || (difference >= 0.01 && change <= -0.01)) action = 'wait';
  return { action, difference, change, hours, average };
}

const titles = { now: 'Jetzt tanken', wait: 'Eher abwarten', neutral: 'Bei Bedarf tanken' };

// Compare the station with the current list separately from its own historical average.
export function listComparison(price, average) {
  if (average == null) return '';
  const saving = Math.round((average - price) * 1000) / 1000;
  return saving > 0 ? `Der Preis liegt ${cents(saving)}/l unter dem Schnitt der geöffneten Tankstellen in der Liste.` : '';
}

function explain({ action, difference, change, hours, average }, fuel, history, overview) {
  const summary = (title, text) => el('summary', { class: overview ? 'bubble' : null },
    el('span', {}, el('strong', {}, title), el('small', {}, text)), icon('down'));
  const comparison = overview && listComparison(overview.best[fuel], overview.average);
  if (action === 'pending') {
    return [
      summary('Noch kein Tipp', 'Zu wenig Preisdaten'),
      el('div', {}, 'Für einen Tipp brauchen wir zwei Stunden durchgehenden Preisverlauf. Rund um Orte, die du mit dem Stern merkst, ruft Schluckspecht alle 15 Minuten die Preise ab. ', comparison),
    ];
  }
  const delta = difference === 0 ? 'Genau im' : `${cents(Math.abs(difference))}/l ${difference < 0 ? 'unter dem' : 'über dem'}`;
  const movement = change === 0 ? 'genauso viel wie' : `${cents(Math.abs(change))}/l ${change < 0 ? 'weniger' : 'mehr'} als`;
  const description = `${FUELS[fuel]} kostet hier ${movement} vor einer Stunde. `;
  const trend = overview && el('div', { class: 'advice-history' },
    el('span', {}, el('strong', {}, `Preise der letzten ${hours} Stunden`), el('small', {}, `Ø ${priceText(average)} €/l an dieser Station`)),
    trendLine(history, hours * HOUR));
  return [
    summary(titles[action], `${delta} ${hours}-h-${overview ? 'Ø' : 'Schnitt'}`),
    el('div', {}, trend, description, overview ? comparison :
      `In den letzten ${hours} Stunden lag der Preis an dieser Tankstelle im Schnitt bei ${priceText(average)} €/l. Wann sich der Preis wieder ändert, ist offen.`),
  ];
}

export function advice(s, fuel, load, overview) {
  if (!eligible(s, fuel, Date.now())) return null;
  const node = el('details', { class: 'advice', 'aria-label': 'Tanktipp', 'data-until': s.time + MAX_AGE });
  load({ id: s.id, fuel, range: 'day' }, s.time).then((history) => {
    if (!node.isConnected || !eligible(s, fuel, Date.now())) return;
    const result = assess(history, s[fuel]);
    if (!result) return;
    node.dataset.action = result.action;
    node.append(...explain(result, fuel, history, overview));
  }).catch(() => {
    // Advice is optional. Keep current prices visible if the history request fails.
  });
  return node;
}
