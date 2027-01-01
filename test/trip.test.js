import assert from 'node:assert/strict';
import { test } from 'node:test';
import { breakEven, candidates, choosePair, cost, DEFAULT_TRIP, tripSettings } from '../public/trip.js';

const avia = { id: 'a', isOpen: true, e10: 1.779, diesel: 1.659, lat: 49, lng: 11, distance: 3.9 };
const jet = { ...avia, id: 'b', e10: 1.799, distance: 1.5 };
const aral = { ...avia, id: 'c', e10: 1.789, distance: 2.2 };
const at = { ...avia, id: 'd', country: 'AT', super95: 1.679, diesel: 1.65 };
const routes = [{ out: 3750, back: 4050 }, { out: 1450, back: 1550 }];

test('der Vergleich berücksichtigt nur aktuelle Preise geöffneter Stationen derselben Sorte', () => {
  const others = [
    { isOpen: false }, { isOpen: null }, { e10: 0 }, { e10: null }, { e10: undefined },
    { stale: true }, { unavailable: true }, { lng: null }, { lat: NaN },
  ].map((change) => ({ ...avia, ...change }));
  assert.deepEqual(candidates([at, ...others, jet, avia], 'e10'), [avia, jet]);
  assert.deepEqual(candidates([at, avia], 'diesel'), [at, avia]);
  assert.deepEqual(candidates([at, avia], 'super95'), [at]);
});

test('Vorauswahl, freie Stationswahl und Wechsel bei fehlenden Preisen', () => {
  const list = candidates([jet, aral, avia], 'e10');
  assert.deepEqual(choosePair(list), [avia, jet]);
  assert.deepEqual(choosePair(list, ['c', 'a']), [aral, avia]);
  assert.deepEqual(choosePair(list, ['c', 'c']), [aral, jet]);
  assert.deepEqual(choosePair(list, ['x', 'a']), [avia, jet]);
  assert.deepEqual(choosePair([jet, avia]), [jet, avia]);
  assert.deepEqual(choosePair([avia]), [avia, undefined]);
});

test('beide Fahrtrichtungen gehen zum selben Referenzpreis in die centgenaue Summe ein', () => {
  const bills = (liters) => [avia, jet].map((s, i) => cost(s.e10, routes[i], { liters, consumption: 6.5 }, jet.e10));
  assert.deepEqual(bills(40), [
    { meters: 7800, fill: 7116, drive: 91, total: 7207 },
    { meters: 3000, fill: 7196, drive: 35, total: 7231 },
  ]);
  assert.equal(bills(20)[0].total - bills(20)[1].total, 16);
  assert.equal(bills(28)[0].total, bills(28)[1].total);
  assert.equal(bills(29)[1].total - bills(29)[0].total, 2);
  assert.equal(cost(1.779, routes[0], { liters: 40, consumption: 10 }, jet.e10).drive, 140);
  assert.deepEqual(cost(1.779, null, DEFAULT_TRIP, jet.e10), { fill: 7116 });
  assert.equal(cost(1.779, { out: 0, back: 0 }, DEFAULT_TRIP, jet.e10).total, 7116);
});

test('Schwelle für ganze Liter stimmt auch nach Cent-Rundung und bei vertauschter Reihenfolge', () => {
  assert.deepEqual(breakEven(avia.e10, jet.e10, 91, 35), { cheaper: 0, liters: 29 });
  assert.deepEqual(breakEven(jet.e10, avia.e10, 35, 91), { cheaper: 1, liters: 29 });
  assert.equal(breakEven(avia.e10, avia.e10, 91, 35), null);
  assert.equal(breakEven(avia.e10, jet.e10, 35, 35), null);
  assert.equal(breakEven(avia.e10, jet.e10, 35, 91), null);
  for (const price of [1.759, 1.777, 1.778, 1.784, 1.785, 1.798]) {
    const { liters } = breakEven(price, jet.e10, 91, 35);
    const cheaper = (n) => Math.round(price * 1000) * n;
    const saved = (n) => Math.round(1799 * n / 10) - Math.round(cheaper(n) / 10);
    assert.ok(saved(liters - 1) <= 56);
    for (let n = liters; n < liters + 20; n++) assert.ok(saved(n) > 56);
  }
});

test('gespeicherte Tankmenge und Verbrauch werden unabhängig geprüft', () => {
  assert.deepEqual(tripSettings({}), DEFAULT_TRIP);
  assert.deepEqual(tripSettings({ consumption: 7.3, liters: 47 }), { consumption: 7.3, liters: 47 });
  assert.deepEqual(tripSettings({ consumption: 0, liters: 80 }), { consumption: 6.5, liters: 80 });
  assert.deepEqual(tripSettings({ consumption: 4.1, liters: -10 }), { consumption: 4.1, liters: 40 });
  assert.deepEqual(tripSettings({ consumption: '7,3', liters: 82 }), DEFAULT_TRIP);
});
