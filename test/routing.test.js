import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../app.js';
import { BATCH_SIZE } from '../public/trip.js';
import { coordinates, createRouter, readTable } from '../routing.js';

const sample = { origin: [49.4521, 11.0767], destinations: [[49.45, 11.069], [49.44, 11.102]] };
const matrix = { code: 'Ok', distances: [[0, 887.3, 4714.9], [887.3, 0, 3620.9], [4634.5, 3842.8, 0]] };
const trips = [{ out: 887, back: 887 }, { out: 4715, back: 4635 }];

async function start(t, options) {
  const server = createApp(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  return (body) => fetch(base + '/api/distances', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

test('die Routenabfrage rundet den Start, bündelt parallele Anfragen und enthält keine Fahrzeugdaten', async (t) => {
  const requests = [];
  const post = await start(t, {
    router: 'https://routes.example.org/osrm/',
    fetch: async (url, options) => {
      requests.push(url);
      assert.match(options.headers['User-Agent'], /schluckspecht/);
      return Response.json(matrix);
    },
  });
  const result = await Promise.all([post(sample), post({ ...sample, consumption: 9.5 }), post(sample)]);
  for (const response of result) assert.deepEqual(await response.json(), { trips });
  await post({ ...sample, origin: [49.452101, 11.076702] });
  await post({ ...sample, origin: [49.452206, 11.076804] });
  assert.deepEqual(requests, [
    'https://routes.example.org/osrm/table/v1/driving/11.0767,49.4521;11.069,49.45;11.102,49.44?annotations=distance',
    'https://routes.example.org/osrm/table/v1/driving/11.0768,49.45221;11.069,49.45;11.102,49.44?annotations=distance',
  ]);
});

test('ungültige, zu große oder zu weite Anfragen erreichen den Routendienst nicht', async (t) => {
  let calls = 0;
  const post = await start(t, { fetch: async () => { calls++; return Response.json(matrix); } });
  for (const bad of [null, {}, { ...sample, origin: [0, 0] }, { ...sample, origin: [49, '11'] },
    { ...sample, destinations: [] }, { ...sample, destinations: [[49, 14]] },
    { ...sample, destinations: Array(BATCH_SIZE + 1).fill(sample.origin) }]) {
    assert.equal((await post(bad)).status, 400);
  }
  assert.equal((await post('x'.repeat(2048))).status, 413);
  assert.equal(calls, 0);
});

test('fehlende Wege, unpassende Straßen und Fehler werden nie als 0 km ausgegeben', async (t) => {
  assert.deepEqual(readTable(matrix, 2), trips);
  assert.equal(readTable({ code: 'Error' }, 2), null);
  assert.deepEqual(readTable({ ...matrix, distances: [[0, 5, 4714.9], [null, 0, 1], matrix.distances[2]] }, 2), [null, trips[1]]);
  assert.deepEqual(readTable({ ...matrix, sources: [2, 350, 15].map((distance) => ({ distance })) }, 2), [null, trips[1]]);
  const post = await start(t, { fetch: async () => Response.json({ code: 'Ok', distances: [] }) });
  assert.equal((await post(sample)).status, 502);
});

test('die Routenabfrage hat ihr eigenes Budget mit maximal zehn neuen Anfragen pro Minute', async () => {
  let time = 0;
  const request = createRouter({ base: 'https://routing.example.org', now: () => time, request: async () => trips, busy: () => Error('limit') });
  const key = coordinates(sample);
  for (let i = 0; i < 10; i++) {
    await request(key + i);
    time += 1100;
  }
  await assert.rejects(request(key + 'next'), /limit/);
  assert.deepEqual((await request(key + '0')).value, trips);
  time += 60_000;
  assert.deepEqual((await request(key + 'next')).value, trips);
});
