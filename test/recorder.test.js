import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createRecorder } from '../recorder.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const HOME = { lat: 49.4521, lng: 11.0767 };
// Approximately 111 km per degree of latitude
const north = (km) => ({ lat: HOME.lat + km / 111, lng: HOME.lng });
// The server stores positions at this precision.
const lat = (km) => Number(north(km).lat.toFixed(2));

function start(t, file = ':memory:') {
  const clock = { time: 1000 * DAY };
  const recorder = createRecorder(file, () => clock.time);
  t.after(() => recorder.close());
  // Latitudes of all places currently due for a refresh.
  const allDue = () => {
    const found = [];
    for (let place = recorder.due(); place; place = recorder.due()) found.push(place.lat);
    return found;
  };
  // Record prices after the given number of minutes. Most entries omit E10 and diesel.
  const after = (minutes, e5, e10 = null, diesel = null) => {
    clock.time += minutes * MINUTE;
    recorder.record([{ id: 'a', e5, e10, diesel }]);
  };
  // History in minutes since the start of the test.
  const read = (fuel = 'e5', from = 0) =>
    recorder.read('a', fuel, from).map(([since, until, price]) => [...[since, until].map((time) => (time - 1000 * DAY) / MINUTE), price]);
  return { ...recorder, clock, allDue, after, read };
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

function tempFile(t) {
  const folder = mkdtempSync(path.join(tmpdir(), 'schluckspecht-'));
  t.after(() => rmSync(folder, { recursive: true }));
  return path.join(folder, 'preise.sqlite');
}

test('Verlauf und gemerkte Orte überstehen einen Neustart', (t) => {
  const file = tempFile(t);
  const first = createRecorder(file, () => 1000 * DAY);
  first.record([{ id: 'a', e5: 1.759, e10: null, diesel: null }]);
  first.watch(HOME);
  first.close();

  const { after, read, due } = start(t, file);
  after(15, 1.759);
  assert.deepEqual(read(), [[0, 15, 1.759]]);
  assert.deepEqual({ ...due() }, { lat: 49.45, lng: 11.08 });
});

test('eine Datei der ersten Fassung behält ihren Verlauf, gesuchte Gegenden verschwinden', (t) => {
  const file = tempFile(t);
  const db = new DatabaseSync(file);
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE earlier (
      station TEXT, since INTEGER, until INTEGER, e5 REAL, e10 REAL, diesel REAL,
      PRIMARY KEY (station, since)
    ) WITHOUT ROWID;
    INSERT INTO earlier VALUES ('a', ${1000 * DAY}, ${1000 * DAY + 5 * MINUTE}, 1.759, NULL, NULL);
    CREATE TABLE areas (lat REAL, lng REAL, days INTEGER, used INTEGER, asked INTEGER, PRIMARY KEY (lat, lng)) WITHOUT ROWID;
  `);

  const { read } = start(t, file);
  assert.deepEqual(read(), [[0, 5, 1.759]]);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  assert.deepEqual(tables.map(({ name }) => name), ['earlier', 'latest', 'places']);
});

test('ein gemerkter Ort ist alle 15 Minuten fällig', (t) => {
  const { watch, unwatch, due, allDue, clock } = start(t);
  assert.equal(due(), undefined);
  watch(HOME);
  assert.deepEqual({ ...due() }, { lat: 49.45, lng: 11.08 });
  clock.time += 14 * MINUTE;
  watch(HOME);
  watch(north(50));
  assert.deepEqual(allDue(), [lat(50)]);
  clock.time += MINUTE;
  assert.deepEqual(allDue(), [lat(0)]);
  // Poll the place that has waited the longest first.
  clock.time += 15 * MINUTE;
  assert.deepEqual(allDue(), [lat(50), lat(0)]);
  clock.time += 15 * MINUTE;
  unwatch(HOME);
  assert.deepEqual(allDue(), [lat(50)]);
});

test('dicht beieinander sind zwei Orte für den Server einer', (t) => {
  const { watch, allDue } = start(t);
  watch(HOME);
  watch(north(0.2));
  watch(north(2));
  assert.deepEqual(allDue(), [lat(0), lat(2)]);
});

test('höchstens zehn Orte, die zuletzt gemeldeten', (t) => {
  const { watch, allDue, clock } = start(t);
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 10, 11]) {
    clock.time += MINUTE;
    watch(north(i * 50));
  }
  assert.deepEqual(allDue().sort(), [0, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => lat(i * 50)));
});

test('nach 90 Tagen ohne Meldung ist ein Ort vergessen, nach einem Jahr ein Preis', (t) => {
  const { watch, due, after, read, clock } = start(t);
  after(0, 1.759);
  after(15, 1.749);
  after(15, 1.749);
  watch(HOME);
  clock.time += 89 * DAY;
  assert.ok(due());
  clock.time += 2 * DAY;
  assert.equal(due(), undefined);
  assert.equal(read().length, 2);
  clock.time += 276 * DAY;
  due();
  assert.deepEqual(read(), []);
});

test('fehlende österreichische Preise hinterlassen Lücken, auch wenn beide Sorten fehlen', (t) => {
  let time = 0;
  const recorder = createRecorder(':memory:', () => time);
  t.after(() => recorder.close());
  function save(super95, diesel) {
    recorder.record([{ id: 'at-1', e5: null, e10: null, diesel, super95 }]);
    time += MINUTE;
  }
  save(1.7, 1.6);
  save(null, 1.6);
  save(null, null);
  save(1.7, 1.6);
  assert.deepEqual(recorder.read('at-1', 'super95', 0), [[0, MINUTE, 1.7], [3 * MINUTE, 3 * MINUTE, 1.7]]);
  assert.deepEqual(recorder.read('at-1', 'diesel', 0), [[0, 2 * MINUTE, 1.6], [3 * MINUTE, 3 * MINUTE, 1.6]]);
  assert.deepEqual(recorder.read('at-1', 'e5', 0), []);
});
