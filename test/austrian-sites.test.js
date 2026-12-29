import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createSites, parseSites } from '../austrian-sites.js';

const point = { lat: 47.26, lon: 11.39 };
const node = { id: 1, type: 'node', ...point, tags: { amenity: 'fuel', brand: 'OMV' } };
const way = {
  id: 1, type: 'way', center: point,
  tags: { amenity: 'fuel', 'addr:street': 'Weg', 'addr:housenumber': '3a', opening_hours: '24/7' },
};

test('Österreichische OSM-Punkte und Flächen haben eigene IDs und keine erfundenen Preise', () => {
  const sites = parseSites({ elements: [
    node, way, { ...way, center: {} }, { ...node, id: null },
    ...[{ access: 'private' }, { amenity: 'parking' }, { 'fuel:hydrogen': 'yes' },
      { 'fuel:diesel': 'no', 'fuel:octane_95': 'no' }].map((tags) => ({ ...node, tags: { ...node.tags, ...tags } })),
  ] });
  assert.deepEqual(sites.map((s) => s.id), ['at-osm-node-1', 'at-osm-way-1']);
  assert.ok(sites.every((s) => s.country === 'AT' && s.osm && s.diesel === null && s.super95 === null));
  assert.equal(sites[0].isOpen, null);
  assert.equal(sites[1].isOpen, true);
  assert.equal(sites[1].street, 'Weg');
  assert.equal(sites[1].houseNumber, '3a');
  assert.equal(sites[1].lng, point.lon);
  assert.throws(() => parseSites({ elements: [node], remark: 'timeout' }));
  assert.throws(() => parseSites({ elements: [] }));
});

test('Nur eine landesweite OSM-Abfrage je Woche, auch nach Neustart und bei parallelen Suchen', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'schluckspecht-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let time = 0;
  const calls = [];
  const request = async (url) => {
    calls.push(new URL(url));
    if (calls.length === 2) return new Response('', { status: 503 });
    return Response.json({ elements: [calls.length === 1 ? node : way] });
  };
  const sites = createSites(dir, request, () => time);
  const [a, b] = await Promise.all([sites(), sites()]);
  assert.deepEqual(a, b);
  assert.equal(a[0].id, 'at-osm-node-1');
  assert.equal(calls.length, 1);
  assert.match(calls[0].searchParams.get('data'), /ISO3166-1"="AT/);
  const restarted = createSites(dir, request, () => time);
  assert.deepEqual(await restarted(), a);
  assert.equal(calls.length, 1);
  time += 7 * 86_400_000;
  assert.deepEqual(await restarted(), a);
  assert.deepEqual(await restarted(), a);
  assert.equal(calls.length, 2);
  time += 3_600_000;
  assert.equal((await restarted())[0].id, 'at-osm-way-1');
  assert.equal(calls.length, 3);
});
