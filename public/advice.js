// Der Tanktipp vergleicht dieselbe Sorte an derselben Station mit ihrem eigenen Verlauf.
import { el, icon } from './dom.js';
import { cents, countryOf, FUELS, priceText, supports } from './stations.js';
import { trendLine } from './trend.js';

const HOUR = 3_600_000;
const MAX_AGE = 10 * 60_000;

export function eligible(s, fuel, now) {
  return countryOf(s) === 'DE' && supports(s, fuel) && s.isOpen === true && !s.stale && !s.unavailable
    && s[fuel] > 0 && Math.abs(now - s.time) < MAX_AGE;
}

// Jede Minute zählt gleich viel. Lücken tragen weder zum Preis noch zur Dauer bei.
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
  // Auch eine gerade erst eingetroffene Meldung ohne Dauer ist der aktuelle Preis.
  if (!last) return { action: 'pending' };
  if (last.low !== price || to - last.to >= MAX_AGE) return null;
  const recent = mean(sections, last.to - 2 * HOUR);
  if (recent.duration < 2 * HOUR) return { action: 'pending' };

  const day = mean(sections, last.to - 24 * HOUR);
  const hours = day.duration >= 18 * HOUR ? 24 : 2;
  const average = hours === 24 ? day.price : recent.price;
  const previous = sections.findLast((s) => s.from <= last.to - HOUR);
  // Auf einen Zehntelcent runden, wie bei der Preisanzeige.
  const difference = Math.round((price - average) * 1000) / 1000;
  const change = Math.round((price - previous.low) * 1000) / 1000;
  let action = 'neutral';
  if (difference <= -0.02 || (difference <= -0.01 && change >= 0.01)) action = 'now';
  if (difference >= 0.02 || (difference >= 0.01 && change <= -0.01)) action = 'wait';
  return { action, difference, change, hours, average };
}

const titles = { now: 'Jetzt tanken', wait: 'Eher abwarten', neutral: 'Bei Bedarf tanken' };

function explain({ action, difference, change, hours, average }, fuel, history) {
  if (action === 'pending') {
    return [
      el('summary', {}, 'Tanktipp · Noch zu wenig Preisdaten', icon('down')),
      el('div', {}, 'Für einen Tipp brauchen wir zwei Stunden durchgehenden Preisverlauf. Rund um Orte, die du mit dem Stern merkst, ruft Schluckspecht alle 15 Minuten die Preise ab.'),
    ];
  }
  const comparison = difference === 0 ? 'Genau im' : `${cents(Math.abs(difference))}/l ${difference < 0 ? 'unter dem' : 'über dem'}`;
  const movement = change === 0 ? 'genauso viel wie' : `${cents(Math.abs(change))}/l ${change < 0 ? 'weniger' : 'mehr'} als`;
  const description = `${FUELS[fuel]} kostet hier ${movement} vor einer Stunde. `
    + `In den letzten ${hours} Stunden lag der Preis an dieser Tankstelle im Schnitt bei ${priceText(average)} €/l. `
    + 'Wann sich der Preis wieder ändert, ist offen.';
  return [
    el('summary', {},
      el('span', {}, el('strong', {}, titles[action]), el('small', {}, `${comparison} ${hours}-h-Schnitt`)),
      history && trendLine(history, hours * HOUR), icon('down')),
    el('div', {}, description),
  ];
}

export function advice(s, fuel, load, withTrend = false) {
  if (!eligible(s, fuel, Date.now())) return null;
  const node = el('details', { class: 'advice', 'aria-label': 'Tanktipp', 'data-until': s.time + MAX_AGE });
  load({ id: s.id, fuel, range: 'day' }, s.time).then((history) => {
    if (!node.isConnected || !eligible(s, fuel, Date.now())) return;
    const result = assess(history, s[fuel]);
    if (!result) return;
    node.dataset.action = result.action;
    node.append(...explain(result, fuel, withTrend && history));
  }).catch(() => {
    // Der Tipp ist optional. Bei einem Ausfall bleiben die aktuellen Preise sichtbar.
  });
  return node;
}
