import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hoursChanges, hoursRows } from '../public/hours.js';

const times = (text, start, end) => ({ text, start: `${start}:00`, end: `${end}:00` });
const rows = (...openingTimes) => hoursRows({ wholeDay: false, openingTimes });

test('Öffnungszeiten stehen je Gruppe von Tagen in einer Zeile', () => {
  assert.deepEqual(rows(times('Mo-Fr', '06:00', '22:30'), times('Sonntag, Feiertag', '08:00', '20:00')), [
    ['Mo–Fr', '06:00–22:30'],
    ['Sonntag, Feiertag', '08:00–20:00'],
  ]);
  // Mittags geschlossen
  assert.deepEqual(rows(times('Mo-Fr', '07:00', '12:00'), times('Samstag', '08:00', '13:00'), times('Mo-Fr', '13:00', '18:30')), [
    ['Mo–Fr', '07:00–12:00, 13:00–18:30'],
    ['Samstag', '08:00–13:00'],
  ]);
  assert.deepEqual(rows(times('täglich ausser Sonn- und Feiertagen', '06:00', '20:00')), [['Täglich außer Sonn- und Feiertagen', '06:00–20:00']]);
  assert.deepEqual(rows(), []);
});

test('ein ganzer Tag heißt rund um die Uhr', () => {
  assert.deepEqual(hoursRows({ wholeDay: true, openingTimes: [] }), [['Täglich', 'rund um die Uhr']]);
  for (const end of ['00:00', '23:59', '24:00']) {
    assert.deepEqual(rows(times('täglich', '00:00', end)), [['Täglich', 'rund um die Uhr']], end);
    assert.deepEqual(rows(times('täglich', '06:00', end)), [['Täglich', '06:00–24:00']], end);
  }
});

test('Ausnahmen gelten bis zum Ende ihres letzten Tages', () => {
  const overrides = [
    '24.12.2026, 14:00:00 - 26.12.2026, 23:59:00: geschlossen',
    '31.12.2026, 16:00:00 - 01.01.2027, 23:59:00: geschlossen',
    'wegen Umbau geschlossen',
  ];
  const changes = (...day) => hoursChanges({ overrides }, new Date(...day).getTime());
  const christmas = '24.12., 14:00 bis 26.12., 23:59: geschlossen';
  const others = ['31.12., 16:00 bis 01.01.2027, 23:59: geschlossen', 'wegen Umbau geschlossen'];
  assert.deepEqual(changes(2026, 11, 26, 23, 59), [christmas, ...others]);
  assert.deepEqual(changes(2026, 11, 27), others);
  assert.deepEqual(changes(2027, 0, 1, 12), ['31.12.2026, 16:00 bis 01.01., 23:59: geschlossen', 'wegen Umbau geschlossen']);
  assert.deepEqual(changes(2027, 0, 2), ['wegen Umbau geschlossen']);
});
