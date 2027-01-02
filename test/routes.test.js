import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_PAGE, googleMapsLink, readRoute, stationLink, views } from '../public/routes.js';

const url = (path) => new URL(path, 'https://example.org');

test('jede Hauptansicht hat eine eigene Adresse, die ohne gespeicherten Zustand funktioniert', () => {
  for (const [view, path] of Object.entries(views)) {
    assert.ok(APP_PAGE.test(path));
    assert.deepEqual(readRoute(url(path)), { view });
  }
  assert.deepEqual(readRoute(url('/search')), { view: 'list', panel: 'search' });
  assert.deepEqual(readRoute(url('/info'), 'favorites'), { view: 'favorites', panel: 'info' });
  assert.deepEqual(readRoute(url('/search'), 'constructor'), { view: 'list', panel: 'search' });
});

test('die Kartenauswahl behält die Ausgangsansicht der Ortssuche bei', () => {
  assert.ok(APP_PAGE.test('/search/map'));
  assert.deepEqual(readRoute(url('/search/map')), { view: 'list', panel: 'start' });
  for (const view of Object.keys(views)) {
    const search = readRoute(url('/search'), view);
    assert.deepEqual(readRoute(url('/search/map'), search.view), { view, panel: 'start' });
  }
});

test('Google Maps startet die Autonavigation ohne die GPS-Koordinaten im Link', () => {
  const station = { lat: 47.26673, lng: 11.39827 };
  const place = { lat: 47.271234, lng: 11.399998 };
  const link = new URL(googleMapsLink(station, place));
  assert.equal(link.origin + link.pathname, 'https://www.google.com/maps/dir/');
  assert.deepEqual(Object.fromEntries(link.searchParams), {
    api: '1', destination: '47.26673,11.39827', travelmode: 'driving', dir_action: 'navigate',
  });
  const pinned = new URL(googleMapsLink(station, { ...place, pinned: true }));
  assert.equal(pinned.searchParams.get('origin'), '47.27123,11.40000');
  assert.equal(googleMapsLink({ ...station, lng: null }), null);
});

test('Stationslinks enthalten nur die ID und die gerundete Lage der Tankstelle', () => {
  for (const id of ['7f09e4ab-4b2a-4a2c-8e99-97ecba242a41', 'demo_215_6', 'at-713', 'at-osm-node-31760']) {
    const s = { id, lat: 47.26673, lng: 11.39827, name: 'Beispiel', origin: { lat: 48, lng: 12 } };
    const link = stationLink(s);
    assert.equal(link, `/station/${id}?lat=47.267&lng=11.398`);
    assert.ok(APP_PAGE.test(url(link).pathname));
    const point = { lat: 47.267, lng: 11.398 };
    assert.deepEqual(readRoute(url(link)), { view: 'list', panel: 'station', id, point });
    assert.deepEqual(readRoute(url(link), 'favorites'), { view: 'favorites', panel: 'station', id, point });
    const preview = stationLink(s, true);
    assert.equal(preview, `/map?station=${id}&lat=47.267&lng=11.398`);
    assert.deepEqual(readRoute(url(preview)), { view: 'map', panel: 'pin', id, point });
  }
});

test('fehlende und unzulässige Koordinaten lösen keine zusätzliche Umkreissuche aus', () => {
  for (const query of ['', 'lat=47', 'lat=47&lng=', 'lat=NaN&lng=11', 'lat=91&lng=11', 'lat=47&lng=-181']) {
    assert.equal(readRoute(url('/station/at-7?' + query)).point, null);
  }
  assert.deepEqual(readRoute(url('/map?station=foo%2Fbar')), { view: 'map' });
});

test('fremde Adressen, API und Dateien bleiben von der Navigation ausgenommen', () => {
  for (const path of ['/logos.html', '/api/places', '/unknown', '/station/', '/station/a/b', '/station/..', '/station/' + 'a'.repeat(41)]) {
    assert.equal(APP_PAGE.test(path), false, path);
  }
});
