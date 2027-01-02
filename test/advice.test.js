import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adviceText, assess, eligible } from '../public/advice.js';
import { RANGES, sections, timeFrame } from '../public/history.js';

const HOUR = 3_600_000;
const now = Date.parse('2027-01-01T12:15:00Z');
const station = { country: 'DE', isOpen: true, e5: 1.8, e10: 1.74, diesel: 1.7, time: now };

// Times are hours before the latest reading. Build daily sections as the server does, including a price
// change at the instant of the request.
function history(...periods) {
  const end = now - 1000;
  const frame = timeFrame(RANGES.day, now);
  const prices = periods.map(([from, to, price]) => [end - from * HOUR, end - to * HOUR, price]);
  return { ...frame, sections: sections(prices, RANGES.day, frame) };
}

test('Tipps nur für aktuelle Preise geöffneter deutscher Stationen, auch für alte Favoriten', () => {
  for (const grade of ['e5', 'e10', 'diesel']) {
    assert.ok(eligible(station, grade, now));
    assert.ok(eligible({ ...station, country: undefined }, grade, now));
  }
  for (const changes of [
    { country: 'AT' }, { isOpen: false }, { isOpen: null }, { stale: true }, { unavailable: true },
    { time: now - 600_000 }, { time: undefined }, { diesel: null }, { diesel: 0 },
  ]) assert.equal(eligible({ ...station, ...changes }, 'diesel', now), false);
  assert.equal(eligible(station, 'super95', now), false);
});

test('die Sprechblase enthält nur Empfehlung und Vergleich mit dem eigenen Preisverlauf', () => {
  const result = assess(history([23, 0, 1.936], [0, 0, 1.949]), 1.949);
  assert.deepEqual(adviceText(result, true), ['Bei Bedarf tanken', '1,3 ct/l über dem 24-h-Ø']);
  assert.deepEqual(adviceText(result), ['Bei Bedarf tanken', '1,3 ct/l über dem 24-h-Schnitt']);
  const short = assess(history([3, 0, 1.96], [0, 0, 1.93]), 1.93);
  assert.deepEqual(adviceText(short, true), ['Jetzt tanken', '3 ct/l unter dem 2-h-Ø']);
  assert.deepEqual(adviceText(assess(history(), 1.8), true), ['Noch kein Tipp', 'Zu wenig Preisdaten']);
});

test('der Tagesvergleich gewichtet nach Dauer und lässt frühere Lücken aus', () => {
  const result = assess(history([23, 8, 1.84], [5, 0, 1.8]), 1.8);
  assert.equal(result.action, 'now');
  assert.equal(result.hours, 24);
  assert.equal(result.difference, -0.03);
  assert.equal(result.change, 0);
  assert.ok(Math.abs(result.average - 1.83) < 1e-8);
});

test('ein gerade gemeldeter Preissprung zählt sofort, hat aber noch kein Gewicht im Schnitt', () => {
  const result = assess(history([23, 0, 1.8], [0, 0, 1.82]), 1.82);
  assert.equal(result.action, 'wait');
  assert.equal(result.change, 0.02);
  assert.equal(result.difference, 0.02);
  assert.equal(assess(history([23, 0, 1.8], [0, 0, 1.78]), 1.78).action, 'now');
});

test('bei weniger als 18 erfassten Stunden zählen nur die letzten zwei Stunden', () => {
  const result = assess(history([16, 2, 1.6], [2, 0.5, 1.84], [0.5, 0, 1.8]), 1.8);
  assert.equal(result.hours, 2);
  assert.equal(result.difference, -0.03);
  assert.equal(result.change, -0.04);
  assert.equal(result.action, 'now');
});

test('bei kleinen Abständen entscheidet auch die Entwicklung seit einer Stunde', () => {
  const tip = (before, previous, price) => assess(history([23, 1, before], [1, 0, previous], [0, 0, price]), price);
  assert.equal(tip(1.82, 1.79, 1.805).action, 'now');
  assert.equal(tip(1.78, 1.81, 1.795).action, 'wait');
  assert.equal(tip(1.82, 1.805, 1.805).action, 'neutral');
  assert.equal(tip(1.8, 1.8, 1.8).action, 'neutral');
});

test('zu wenig Verlauf oder eine Unterbrechung in den letzten zwei Stunden ergibt keinen Rat', () => {
  for (const data of [history(), history([0, 0, 1.8]), history([1.99, 0, 1.8]), history([23, 1.5, 1.87], [1.4, 0, 1.8])]) {
    assert.equal(assess(data, 1.8).action, 'pending');
  }
  assert.equal(assess(history([2, 0, 1.8]), 1.8).action, 'neutral');
});

test('ein veralteter oder abweichender letzter Preis unterdrückt den Tipp', () => {
  assert.equal(assess(history([23, 0.2, 1.8]), 1.8), null);
  assert.equal(assess(history([23, 0, 1.8]), 1.81), null);
});
