import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createRecorder } from '../recorder.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const HOME = { lat: 49.4521, lng: 11.0767 };
// Rund 111 km je Breitengrad
const north = (km) => ({ lat: HOME.lat + km / 111, lng: HOME.lng });

function start(t, file = ':memory:') {
  const clock = { time: 1000 * DAY };
  const recorder = createRecorder(file, () => clock.time);
  t.after(() => recorder.close());
  // Schreibt nach so vielen Minuten Preise mit, e10 und diesel fehlen meist.
  const after = (minutes, e5, e10 = null, diesel = null) => {
    clock.time += minutes * MINUTE;
    recorder.record([{ id: 'a', e5, e10, diesel }]);
  };
  // Der Verlauf in Minuten seit Beginn
  const read = (fuel = 'e5', from = 0) =>
    recorder.read('a', fuel, from).map(([since, until, price]) => [...[since, until].map((time) => (time - 1000 * DAY) / MINUTE), price]);
  return { ...recorder, clock, after, read };
}

test('gleiche Preise verlängern den Zeitraum, neue beginnen einen', (t) => {
  const { after, read } = start(t);
  after(0, 1.759);
  after(15, 1.759);
  after(15, 1.759);
  after(15, 1.739);
  after(15, 1.739);
  assert.deepEqual(read(), [[0, 45, 1.759], [45, 60, 1.739]]);
});

test('nach mehr als einer Stunde ohne Antwort bleibt eine Lücke', (t) => {
  const { after, read } = start(t);
  after(0, 1.759);
  after(60, 1.759);
  after(61, 1.759);
  after(10, 1.759);
  after(120, 1.699);
  assert.deepEqual(read(), [[0, 60, 1.759], [121, 131, 1.759], [251, 251, 1.699]]);
});

test('jede Sorte hat ihren eigenen Verlauf', (t) => {
  const { after, read } = start(t);
  after(0, 1.759, 1.699);
  after(15, 1.759, 1.689, 1.599);
  after(15, 1.759, 1.679, 1.599);
  assert.deepEqual(read('e5'), [[0, 30, 1.759]]);
  assert.deepEqual(read('e10'), [[0, 15, 1.699], [15, 30, 1.689], [30, 30, 1.679]]);
  assert.deepEqual(read('diesel'), [[15, 30, 1.599]]);
});

test('ohne Preise wird nichts geschrieben, geschlossene Tankstellen melden keine', (t) => {
  const { after, read } = start(t);
  after(0, 1.759);
  after(15, null);
  after(15, 1.759);
  assert.deepEqual(read(), [[0, 30, 1.759]]);
});

test('gelesen wird ab einem Zeitpunkt und nur die gefragte Tankstelle', (t) => {
  const { after, read, record, clock } = start(t);
  after(0, 1.759);
  after(15, 1.749);
  after(15, 1.739);
  record([{ id: 'b', e5: 1.5, e10: null, diesel: null }]);
  assert.deepEqual(read('e5', clock.time - 10 * MINUTE), [[15, 30, 1.749], [30, 30, 1.739]]);
});

test('der Verlauf übersteht einen Neustart', (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'schluckspecht-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = path.join(folder, 'preise.sqlite');
  const first = createRecorder(file, () => 1000 * DAY);
  first.record([{ id: 'a', e5: 1.759, e10: null, diesel: null }]);
  first.watch(HOME, 10);
  first.close();

  const { after, read, due } = start(t, file);
  after(15, 1.759);
  assert.deepEqual(read(), [[0, 15, 1.759]]);
  assert.deepEqual({ ...due() }, { lat: 49.45, lng: 11.08 });
});

test('eine Gegend ist alle 15 Minuten fällig', (t) => {
  const { watch, due, clock } = start(t);
  assert.equal(due(), undefined);
  watch(HOME, 10);
  assert.deepEqual({ ...due() }, { lat: 49.45, lng: 11.08 });
  clock.time += 14 * MINUTE;
  assert.equal(due(), undefined);
  clock.time += MINUTE;
  assert.ok(due());
});

test('eine Suche in der Nähe gehört zur bekannten Gegend', (t) => {
  const count = (...searches) => {
    const { watch, due } = start(t);
    for (const [km, radius] of searches) watch(north(km), radius);
    let areas = 0;
    while (due()) areas++;
    return areas;
  };
  assert.equal(count([0, 10], [14, 10]), 1);
  assert.equal(count([0, 10], [16, 10]), 2);
  assert.equal(count([0, 25], [4, 25]), 1);
  assert.equal(count([0, 25], [6, 25]), 2);
});

test('höchstens fünf Gegenden, die an den meisten Tagen genutzten zuerst', (t) => {
  const { watch, due, clock } = start(t);
  for (let day = 0; day < 3; day++) {
    watch(HOME, 10);
    clock.time += DAY;
  }
  for (let i = 1; i <= 7; i++) {
    clock.time += MINUTE;
    watch(north(i * 50), 10);
    // Mehrmals am selben Tag zählt nur einmal.
    watch(north(50), 10);
  }
  const lats = [];
  for (let area = due(); area; area = due()) lats.push(area.lat);
  assert.deepEqual(lats.sort(), [0, 200, 250, 300, 350].map((km) => Number(north(km).lat.toFixed(2))));
});

test('nach 90 Tagen ohne Suche ist eine Gegend vergessen, nach einem Jahr ein Preis', (t) => {
  const { watch, due, after, read, clock } = start(t);
  after(0, 1.759);
  after(15, 1.749);
  after(15, 1.749);
  watch(HOME, 10);
  clock.time += 89 * DAY;
  assert.ok(due());
  clock.time += 2 * DAY;
  assert.equal(due(), undefined);
  assert.equal(read().length, 2);
  clock.time += 276 * DAY;
  due();
  assert.deepEqual(read(), []);
});
