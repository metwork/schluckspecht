import assert from 'node:assert/strict';
import { test } from 'node:test';

// Use local midnight in Berlin regardless of where the tests run. Set the time zone before importing the
// module.
process.env.TZ = 'Europe/Berlin';
const { createHistoryLoader, extremes, extremeText, periodText, priceTicks, RANGES, sections, startText, timeFrame, timeTicks } = await import('../public/history.js');

const { day, week, month, year } = RANGES;
const at = (text) => new Date(text).getTime();
const NOW = at('2026-12-28T14:30');
const texts = (ticks) => ticks.map((tick) => tick.text).join(' ');
const clean = (text) => text.replace(/\s/g, ' ');

test('der Tag reicht bis jetzt, alles andere zeigt ganze Tage', () => {
  assert.deepEqual(timeFrame(day, NOW), { from: at('2026-12-27T14:30'), to: NOW });
  assert.deepEqual(timeFrame(week, NOW), { from: at('2026-12-22T00:00'), to: at('2026-12-29T00:00') });
  assert.deepEqual(timeFrame(month, NOW), { from: at('2026-11-29T00:00'), to: at('2026-12-29T00:00') });
  // Span both daylight saving transitions.
  assert.deepEqual(timeFrame(year, NOW), { from: at('2025-12-30T00:00'), to: at('2026-12-29T00:00') });
});

test('Tag und Woche zeigen jeden Preis, auf den Ausschnitt beschnitten', () => {
  const frame = { from: 100, to: 200 };
  const history = [[0, 100, 1.9], [50, 120, 1.7], [120, 150, 1.8], [180, 250, 1.6]];
  assert.deepEqual(sections(history, day, frame), [
    { from: 100, to: 120, low: 1.7, high: 1.7 },
    { from: 120, to: 150, low: 1.8, high: 1.8 },
    { from: 180, to: 200, low: 1.6, high: 1.6 },
  ]);
});

test('Monat und Jahr zeigen die Spanne je Tag und Woche', () => {
  const history = [
    [at('2026-12-26T08:00'), at('2026-12-27T00:00'), 1.8],
    // A price spanning midnight applies to both days.
    [at('2026-12-27T00:00'), at('2026-12-28T06:00'), 1.7],
    [at('2026-12-28T06:00'), at('2026-12-28T06:00'), 1.9],
  ];
  const days = sections(history, month, timeFrame(month, NOW));
  assert.deepEqual(days.map(({ low, high }) => [low, high]), [[1.8, 1.8], [1.7, 1.7], [1.7, 1.9]]);
  assert.deepEqual([days[0].from, days[2].to], [at('2026-12-26T00:00'), at('2026-12-29T00:00')]);

  const weeks = sections(history, year, timeFrame(year, NOW));
  assert.deepEqual(weeks, [{ from: at('2026-12-22T00:00'), to: at('2026-12-29T00:00'), low: 1.7, high: 1.9 }]);
});

test('ein Jahr hat 52 Balken, auch mit Zeitumstellung', () => {
  const frame = timeFrame(year, NOW);
  const bars = sections([[0, NOW, 1.7]], year, frame);
  assert.equal(bars.length, 52);
  assert.ok(bars.every((bar, i) => new Date(bar.from).getHours() === 0 && bar.to === (bars[i + 1]?.from ?? frame.to)));
});

test('tiefster und höchster Preis, jeweils beim letzten Mal', () => {
  const history = [[0, 10, 1.5], [10, 20, 1.8], [20, 30, 1.6], [30, 40, 1.8], [40, 50, 1.6], [50, 60, 1.7]];
  assert.deepEqual(extremes(history, { from: 15, to: 60 }), { low: [40, 50, 1.6], high: [30, 40, 1.8] });
  assert.deepEqual(extremes([], { from: 0, to: 60 }), { low: undefined, high: undefined });
});

test('die Preisachse hat runde Schritte und umfasst alle Preise', () => {
  const ticks = (low, high) => priceTicks([{ low, high }]);
  assert.deepEqual(ticks(1.689, 1.689), [1.66, 1.67, 1.68, 1.69, 1.7, 1.71]);
  assert.deepEqual(ticks(1.659, 1.779), [1.65, 1.7, 1.75, 1.8]);
  assert.deepEqual(ticks(1.569, 1.779), [1.55, 1.6, 1.65, 1.7, 1.75, 1.8]);
  assert.deepEqual(ticks(1.459, 1.779), [1.4, 1.5, 1.6, 1.7, 1.8]);
  for (let low = 1.009; low < 2.5; low += 0.013) {
    for (const span of [0, 0.01, 0.035, 0.05, 0.11, 0.26, 0.52, 1.4]) {
      const list = ticks(low, low + span);
      assert.ok(list[0] <= low && list.at(-1) >= low + span && list.length <= 6, `${low} + ${span}: ${list}`);
    }
  }
});

test('die Zeitachse nennt Uhrzeiten, Wochentage, Montage und Monate', () => {
  const ticks = (range) => timeTicks(range, timeFrame(range, NOW));
  assert.equal(texts(ticks(day)), '18:00 00:00 06:00 12:00');
  assert.equal(texts(ticks(week)), 'Di Mi Do Fr Sa So Mo');
  assert.equal(texts(ticks(month)), '30.11. 7.12. 14.12. 21.12. 28.12.');
  assert.equal(texts(ticks(year)), 'Jan Mär Mai Jul Sep Nov');
  assert.deepEqual(ticks(week).map(({ line }) => new Date(line).getHours()), Array(7).fill(0));
});

test('Zeiträume in Worten', () => {
  const period = (range, from, to) => clean(periodText(range, { from: at(from), to: at(to) }));
  assert.equal(period(day, '2026-12-28T06:15', '2026-12-28T09:00'), 'Mo., 06:15 bis 09:00 Uhr');
  assert.equal(period(week, '2026-12-27T22:00', '2026-12-28T06:15'), 'So., 22:00 bis Mo., 06:15 Uhr');
  assert.equal(period(day, '2026-12-28T06:15', '2026-12-28T06:15'), 'Mo., 06:15 Uhr');
  assert.equal(period(month, '2026-12-28T00:00', '2026-12-29T00:00'), 'Mo., 28. Dez.');
  assert.equal(period(year, '2026-12-22T00:00', '2026-12-29T00:00'), '22. Dez. bis 28. Dez.');
});

test('wann der tiefste oder höchste Preis galt', () => {
  const frame = { from: at('2026-12-27T14:30'), to: NOW };
  const extreme = (range, since, until) => clean(extremeText(range, [at(since), at(until), 1.7], frame));
  assert.equal(extreme(day, '2026-12-28T06:15', '2026-12-28T09:00'), 'ab Mo., 06:15');
  assert.equal(extreme(day, '2026-12-27T12:00', '2026-12-27T18:00'), 'bis So., 18:00');
  assert.equal(extreme(month, '2026-12-28T06:15', '2026-12-28T09:00'), 'am 28. Dez.');
  assert.equal(extreme(month, '2026-12-20T06:15', '2026-12-28T09:00'), 'am 27. Dez.');
});

test('seit wann aufgezeichnet wird', () => {
  assert.equal(clean(startText(at('2026-12-28T09:05'), NOW)), 'Aufgezeichnet ab heute, 09:05 Uhr');
  assert.equal(clean(startText(at('2026-12-27T09:05'), NOW)), 'Aufgezeichnet ab 27. Dezember');
});

test('Tipp und Diagramm teilen nur den Tagesverlauf derselben Station, Sorte und Abrufzeit', async () => {
  let calls = 0;
  const load = createHistoryLoader(async () => ++calls);
  const params = { id: 'a', fuel: 'diesel', range: 'day' };
  const pending = load(params, NOW);
  assert.equal(load(params, NOW), pending);
  assert.equal(await pending, 1);
  assert.equal(await load(params, NOW), 1);
  assert.equal(await load({ ...params, fuel: 'e5' }, NOW), 2);
  assert.equal(await load({ ...params, id: 'b' }, NOW), 3);
  assert.equal(await load({ ...params, range: 'week' }, NOW), 4);
  assert.equal(await load(params, NOW + 1), 5);
});

test('nach einem Fehler kann der Tagesverlauf erneut geladen werden', async () => {
  let calls = 0;
  const load = createHistoryLoader(async () => {
    if (++calls === 1) throw new Error('offline');
    return 'online';
  });
  const params = { id: 'a', fuel: 'e10', range: 'day' };
  await assert.rejects(load(params, NOW), /offline/);
  assert.equal(await load(params, NOW), 'online');
});
