import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchAustria } from '../austria.js';
import { countries, inAustria } from '../countries.js';
import { cityOf, comparePrices, supports } from '../public/stations.js';

test('Suchkreis statt Staatsangehörigkeit des Mittelpunkts entscheidet über die Dienste', () => {
  const germany = { de: true, at: false };
  const austria = { de: false, at: true };
  const border = { de: true, at: true };
  const salzburg = { lat: 47.8, lng: 13.04 };
  const freilassing = { lat: 47.841, lng: 12.981 };
  assert.deepEqual(countries({ lat: 48.14, lng: 11.58 }, 25), germany);
  assert.deepEqual(countries({ lat: 48.21, lng: 16.37 }, 25), austria);
  assert.deepEqual(countries({ lat: 47.269, lng: 11.404 }, 10), austria);
  assert.deepEqual(countries({ lat: 47.5, lng: 9.74 }, 10), border);
  assert.deepEqual(countries({ lat: 48.57, lng: 13.45 }, 10), border);
  assert.deepEqual(countries(salzburg, 2), austria);
  assert.deepEqual(countries(salzburg, 10), border);
  assert.deepEqual(countries(freilassing, 10), border);
  assert.equal(inAustria(salzburg), true);
  assert.equal(inAustria(freilassing), false);
});

const place = { lat: 48.208, lng: 16.373 };
const at = (id, fuelType, amount, open = true) => ({
  id, name: 'Tankstelle ' + id, open,
  location: { latitude: 48.21, longitude: 16.37, postalCode: '1010', city: 'Wien', address: 'Weg 1' },
  prices: amount == null ? [] : [{ fuelType, amount }],
  openingHours: [{ day: 'MO', label: 'Montag', from: '06:00', to: '22:00' }],
});

test('je Sorte andere Reihenfolge, leere Preise und fehlende Stationen', async () => {
  const { stations, missing } = await fetchAustria(place, async (url) => {
    const params = new URL(url).searchParams;
    assert.equal(params.get('includeClosed'), 'true');
    assert.equal(params.get('longitude'), '16.373');
    const type = params.get('fuelType');
    return type === 'SUP'
      ? [at(1, type, 1.65), at(2, type, 0), at(3, type, null), at(5, type, 1.45, false)]
      : [at(2, type, 1.72), at(1, type, 1.8), at(4, type, 1.74)];
  });
  assert.deepEqual(missing, []);
  assert.equal(stations.length, 5);
  const [first, second, third] = stations;
  assert.equal(first.id, 'at-1');
  assert.equal(first.country, 'AT');
  assert.equal(cityOf(first), '1010 Wien');
  assert.deepEqual(first.hours.openingTimes, [{ text: 'Montag', start: '06:00', end: '22:00' }]);
  assert.deepEqual([first.super95, first.diesel, first.e5, first.e10], [1.65, 1.8, null, null]);
  assert.deepEqual([second.super95, second.diesel, third.super95, third.diesel], [null, 1.72, null, null]);
  assert.equal(supports(first, 'e5'), false);
  assert.equal(supports(first, 'super95'), true);
  assert.equal(supports({ id: 'alter-favorit' }, 'e10'), true);
  assert.equal(comparePrices(stations, 'super95').best.id, 'at-1');
  assert.equal(comparePrices(stations, 'diesel').best.id, 'at-2');
  assert.equal(comparePrices(stations, 'diesel').average, null);
  assert.equal(comparePrices(stations, 'e5').best, null);
});

test('Ausfall einer Sorte lässt die andere stehen', async () => {
  const { stations, missing } = await fetchAustria(place, async (url) => {
    if (url.includes('SUP')) throw new Error('Ausfall');
    return [at(2, 'DIE', 1.71)];
  });
  assert.deepEqual(missing, ['super95']);
  assert.equal(stations[0].super95, null);
  assert.equal(stations[0].diesel, 1.71);
});

test('gleiche Öffnungszeiten werden gebündelt, Feiertag und Ruhetag bleiben getrennt', async () => {
  const openingHours = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag', 'Feiertag']
    .map((label, i) => ({ day: label.slice(0, 2).toUpperCase(), label, from: i === 6 ? '00:00' : '06:00', to: i === 6 ? '00:00' : '22:00' }));
  const result = await fetchAustria(place, async () => [{ ...at(1, 'SUP', 1.65), openingHours }]);
  assert.deepEqual(result.stations[0].hours.openingTimes.map((row) => row.text), ['Mo-Sa', 'Feiertag']);
});
