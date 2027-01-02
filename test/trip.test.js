import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BATCH_SIZE, candidates, cost, DEFAULT_TRIP, nextBatch, rankTrips, tripSettings, visibleBands, volumeLeaders } from '../public/trip.js';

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

test('gespeicherte Tankmenge und Verbrauch werden unabhängig geprüft', () => {
  assert.deepEqual(tripSettings({}), DEFAULT_TRIP);
  assert.deepEqual(tripSettings({ consumption: 7.3, liters: 47 }), { consumption: 7.3, liters: 47 });
  assert.deepEqual(tripSettings({ consumption: 0, liters: 80 }), { consumption: 6.5, liters: 60 });
  assert.deepEqual(tripSettings({ consumption: 4.1, liters: -10 }), { consumption: 4.1, liters: 40 });
  assert.deepEqual(tripSettings({ consumption: '7,3', liters: 82 }), DEFAULT_TRIP);
});

const rank = (liters, list = [avia, jet], routeFor = (s) => routes[[avia, jet].indexOf(s)]) =>
  rankTrips(list, 'e10', { ...DEFAULT_TRIP, liters }, routeFor);

test('Gesamtkosten bestimmen den ersten Platz, bei Gleichstand steht die kürzere Fahrt zuerst', () => {
  const result = rank(40);
  assert.equal(result.reference, jet.e10);
  assert.equal(result.best.station, avia);
  assert.equal(result.alternative.station, jet);
  assert.equal(result.alternative.total - result.best.total, 24);
  assert.equal(result.uncertain, false);
  assert.equal(rank(27).best.station, jet);
  assert.equal(rank(28).tie, true);
  assert.equal(rank(28).best.station, jet);
  assert.equal(rank(29).tie, false);
  assert.equal(rank(29).best.station, avia);
  const highUsage = rankTrips([jet, avia], 'e10', { liters: 40, consumption: 10 }, (s) => routes[s === avia ? 0 : 1]);
  assert.equal(highUsage.best.station, jet);
});

test('eine dritte Station kann gewinnen oder als kürzere Alternative bis 30 Cent Aufpreis dienen', () => {
  const ranked = (meters) => rank(40, [avia, aral, jet], (s) => {
    if (s === aral) return { out: meters, back: 0 };
    return routes[s === avia ? 0 : 1];
  });
  assert.equal(ranked(3200).best.station, aral);
  const runnerUp = { ...avia, id: 'later' };
  const make = (liters) => rank(liters, [avia, runnerUp, jet], (s) =>
    s === runnerUp ? { out: 8000, back: 0 } : routes[s === avia ? 0 : 1]);
  const result = make(43);
  assert.equal(result.ranked[1].station, runnerUp);
  assert.equal(result.alternative.total - result.best.total, 30);
  assert.equal(result.alternative.station, jet);
  assert.equal(make(44).alternative.station, runnerUp);
});

test('die Kurzfassung setzt dieselbe bestätigte Empfehlung bei jeder Tankmenge voraus', () => {
  const sameRoute = () => routes[1];
  const clear = rank(20, [avia, jet], sameRoute);
  assert.equal(volumeLeaders(clear).winner, avia);
  assert.equal(volumeLeaders(clear, true).winner, null);
  assert.equal(volumeLeaders(rank(20)).winner, null);
  const tie = rank(20, [avia, { ...jet, e10: avia.e10 }], sameRoute);
  assert.equal(volumeLeaders(tie).winner, tie.best.station);
  const missing = rank(20, [avia, jet], (s) => s === jet ? routes[1] : null);
  assert.equal(volumeLeaders(missing).winner, null);
  assert.equal(volumeLeaders(rank(20, [avia], () => null)).winner, null);
});

test('bei gleichen Gesamtkosten gehören 15 und 25 Liter zur Station mit der kürzeren Fahrt', () => {
  const shell = { ...jet, id: 'shell', e10: 1.999, meters: 714 };
  const esso = { ...avia, id: 'esso', e10: 1.959, meters: 5000 };
  const elan = { ...avia, id: 'elan', e10: 1.949, meters: 6790 };
  const calculate = (liters) => rankTrips([elan, esso, shell], 'e10', { liters, consumption: 7 },
    (s) => ({ out: s.meters, back: 0 }));
  for (const [liters, station, alternative, total] of [[15, shell, esso, 3009], [25, esso, elan, 4968]]) {
    const result = calculate(liters);
    assert.equal(result.best.station, station);
    assert.equal(result.best.total, total);
    assert.equal(result.alternative.station, alternative);
    assert.equal(result.alternative.total, total);
  }
  for (const liters of [10, 15, 20, 25, 60]) {
    assert.deepEqual(volumeLeaders(calculate(liters)).bands, [
      { start: 10, end: 15, station: shell, uncertain: false },
      { start: 16, end: 25, station: esso, uncertain: false },
      { start: 26, end: 60, station: elan, uncertain: false },
    ]);
  }
});

test('die Kurzansicht zeigt höchstens vier Bereiche und immer die gewählte Tankmenge', () => {
  const bands = Array.from({ length: 7 }, (_, i) => ({ start: 10 + i * 7, end: i === 6 ? 60 : 16 + i * 7 }));
  for (let liters = 10; liters <= 60; liters++) {
    const visible = visibleBands(bands, liters);
    assert.equal(visible.length, 4);
    assert.ok(visible.some(({ start, end }) => start <= liters && liters <= end));
  }
  assert.deepEqual(visibleBands(bands.slice(0, 3), 15), bands.slice(0, 3));
  assert.equal(bands.length, 7);
});

test('die Empfehlungen decken alle 51 Literwerte ab und stimmen mit der Rangliste überein', () => {
  const { bands, needed } = volumeLeaders(rank(30));
  assert.deepEqual(bands, [
    { start: 10, end: 28, station: jet, uncertain: false },
    { start: 29, end: 60, station: avia, uncertain: false },
  ]);
  assert.equal(needed.size, 0);
  const changing = [avia, jet, aral];
  const routeFor = (s) => s === aral ? { out: 5000, back: 0 } : routes[s === avia ? 0 : 1];
  const ranges = volumeLeaders(rank(40, changing, routeFor)).bands;
  assert.ok(ranges.some((part) => part.station === aral));
  for (let liters = 10; liters <= 60; liters++) {
    const { best } = rank(liters, changing, routeFor);
    const matches = ranges.filter((part) => part.start <= liters && part.end >= liters);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].station, best.station);
  }
});

test('fehlende Fahrstrecken erzeugen keinen Gesamtpreis und keine automatische Wiederholung', () => {
  const none = rank(40, [avia, jet], (s) => s === avia ? null : { out: 111, back: null });
  assert.equal(none.best, undefined);
  assert.equal(none.uncertain, true);
  assert.equal(none.unranked.length, 2);
  assert.deepEqual(nextBatch(none), []);
  assert.deepEqual(volumeLeaders(none).bands, [{ start: 10, end: 60, station: undefined, uncertain: true }]);
  assert.equal(rank(10, []).best, undefined);
  const partial = rank(40, [avia, jet], (s) => s === avia ? null : routes[1]);
  assert.equal(partial.best.station, jet);
  assert.equal(partial.uncertain, true);
  assert.equal(partial.alternative, undefined);
  assert.equal(partial.unranked[0].total, undefined);
});

test('nur ein strikt höherer Tankpreis schließt einen fehlenden Weg für Platz 1 aus', () => {
  const routeFor = (s) => s === avia ? routes[0] : undefined;
  const incomplete = rank(45, [avia, jet], routeFor);
  assert.equal(incomplete.uncertain, true);
  assert.deepEqual(nextBatch(incomplete), [jet]);
  const known = rank(46, [avia, jet], routeFor);
  assert.equal(known.uncertain, false);
  assert.deepEqual(nextBatch(known), []);
  const { bands, needed } = volumeLeaders(known);
  assert.deepEqual(bands, [{ start: 10, end: 60, station: avia, uncertain: true }]);
  assert.deepEqual(nextBatch(known, { needed }), [jet]);
  assert.deepEqual(nextBatch(known, { all: true }), [jet]);
  assert.deepEqual(nextBatch(known, { top: 6 }), [jet]);
  const equal = rank(20, [avia, jet], (s) => s === avia ? { out: 3400, back: 0 } : undefined);
  assert.equal(equal.best.total, equal.unranked[0].fill);
  assert.equal(equal.uncertain, true);
  assert.deepEqual(nextBatch(equal), [jet]);
});

test('die Vorschau lädt zwei Ziele, danach folgen begrenzte Pakete ohne doppelte Abfragen', () => {
  const list = Array.from({ length: 28 }, (_, i) => ({ ...avia, id: String(i), distance: 28 - i }));
  const fetched = new Set();
  const current = () => rank(30, list, (s) => fetched.has(s) ? routes[1] : undefined);
  const preview = nextBatch(current(), { preview: true });
  assert.deepEqual(preview, [list[0], list.at(-1)]);
  preview.forEach((s) => fetched.add(s));
  for (const n of [BATCH_SIZE, BATCH_SIZE, 6, 0]) {
    const batch = nextBatch(current());
    assert.equal(batch.length, n);
    for (const s of batch) {
      assert.equal(fetched.has(s), false);
      fetched.add(s);
    }
  }
  assert.equal(current().uncertain, false);
  assert.equal(current().ranked.length, list.length);
});
