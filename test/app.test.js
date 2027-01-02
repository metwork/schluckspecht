import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../app.js';
import { version } from '../public/version.js';
import { createRecorder } from '../recorder.js';

const KEY = 'geheimer-schluessel';
const LIST = '/api/stations?lat=49.4521&lng=11.0767&radius=10';
const WATCH = '/api/watch?lat=49.4521&lng=11.0767';
const MINUTE = 60_000;

async function start(t, options) {
  const server = createApp(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return async (path, method, headers, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, headers, body });
    const text = await response.text();
    return { status: response.status, headers: response.headers, text, json: () => JSON.parse(text) };
  };
}

function upstream(handler) {
  const calls = [];
  return {
    calls,
    fetch: async (url) => {
      calls.push(new URL(url));
      return handler(new URL(url), calls.length);
    },
  };
}
const station = { id: 'a', name: 'A', lat: 49.45, lng: 11.07, e5: 1.759, e10: false, diesel: null, isOpen: true };

test('Umkreissuche: eine Anfrage für alle Tankstellen, danach Cache', async (t) => {
  let time = 0;
  const many = Array.from({ length: 80 }, (_, i) => ({ ...station, id: `s${i}` }));
  const far = { ...station, id: 'weit', lat: 49.6 };
  const api = upstream(() => Response.json({ ok: true, stations: [...many, far] }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch, now: () => time });

  const first = await get(LIST);
  assert.equal(first.json().stations.length, 80);
  assert.equal(first.json().stations[0].e10, null);
  assert.ok(!first.text.includes(KEY));
  assert.equal(api.calls[0].searchParams.get('type'), 'all');
  assert.equal(api.calls[0].searchParams.get('rad'), '25');

  await get('/api/stations?lat=49.45211&lng=11.07671&radius=10');
  // Changing the radius also reuses the cached response.
  assert.equal((await get(LIST.replace('=10', '=25'))).json().stations.length, 81);
  assert.equal(api.calls.length, 1);
  time = 5 * 60_000;
  await get(LIST);
  assert.equal(api.calls.length, 2);
});

test('Öffnungsstatus bleibt unabhängig vom Preis und bei fehlender Angabe unbekannt', async (t) => {
  const api = upstream(() => Response.json({ ok: true, stations: [
    { ...station, id: 'zu', isOpen: false },
    { ...station, id: 'offen', e5: null },
    { ...station, id: 'unbekannt', isOpen: undefined },
  ] }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch });
  const { stations } = (await get(LIST)).json();
  assert.deepEqual(stations.map((s) => [s.isOpen, s.e5]), [[false, 1.759], [true, null], [null, 1.759]]);
});

test('gleichzeitige gleiche Anfragen werden zusammengefasst', async (t) => {
  const api = upstream(() => Response.json({ ok: true, stations: [station] }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch });
  await Promise.all([get(LIST), get(LIST), get(LIST)]);
  assert.equal(api.calls.length, 1);
});

test('zu einem gemerkten Ort gibt es je Sorte die günstigste', async (t) => {
  const stations = [
    { ...station, id: 'e5', e5: 1.7, e10: 1.69, diesel: null },
    { ...station, id: 'rest', e5: 1.75, e10: 1.6, diesel: 1.55 },
    { ...station, id: 'teuer', e5: 1.8, e10: 1.7, diesel: 1.6 },
    { ...station, id: 'zu', e5: 1.5, e10: 1.5, diesel: 1.5, isOpen: false },
    { ...station, id: 'weit', e5: 1.4, e10: 1.4, diesel: 1.4, lat: 49.6 },
  ];
  const api = upstream(() => Response.json({ ok: true, stations }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch });
  await get(LIST);
  const { stations: found, ...rest } = (await get(LIST.replace('stations', 'cheapest'))).json();
  assert.deepEqual(found.map((s) => s.id), ['e5', 'rest']);
  assert.deepEqual(Object.keys(rest), ['demo', 'time', 'stale']);
  assert.equal(api.calls.length, 1);
});

test('Öffnungszeiten: eine Anfrage je Tankstelle und Tag', async (t) => {
  let time = 0;
  const openingTimes = [{ text: 'Mo-Fr', start: '06:00:00', end: '22:00:00' }];
  const api = upstream(() => Response.json({ ok: true, station: { id: 'a', wholeDay: false, openingTimes, overrides: null, state: 'deBY' } }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch, now: () => time });

  assert.deepEqual((await get('/api/hours?id=a')).json(), { wholeDay: false, openingTimes, overrides: [] });
  assert.match(api.calls[0].pathname, /detail\.php$/);
  assert.equal(api.calls[0].searchParams.get('id'), 'a');
  time = 23 * 60 * MINUTE;
  await get('/api/hours?id=a');
  assert.equal(api.calls.length, 1);
  time = 24 * 60 * MINUTE;
  await get('/api/hours?id=a');
  assert.equal(api.calls.length, 2);
});

test('Öffnungszeiten nehmen den Preisen keine Abfragen weg', async (t) => {
  const api = upstream(() => Response.json({ ok: true, stations: [station], station: { wholeDay: true } }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch });
  for (let i = 0; i < 15; i++) assert.equal((await get(`/api/hours?id=s${i}`)).status, 200);
  assert.equal((await get('/api/hours?id=s15')).status, 503);
  assert.equal(api.calls.length, 15);
  for (let i = 0; i < 30; i++) assert.equal((await get(`/api/stations?lat=${40 + i / 10}&lng=11&radius=5`)).status, 200);
});

test('Preisabfrage teilt in 10er-Blöcke auf', async (t) => {
  const api = upstream((url) =>
    Response.json({ ok: true, prices: Object.fromEntries(url.searchParams.get('ids').split(',').map((id) => [id, { status: 'open', e5: 1.7, e10: false, diesel: 1.6 }])) }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch });
  const ids = Array.from({ length: 23 }, (_, i) => `id-${i}`);
  const body = (await get(`/api/prices?ids=${ids}`)).json();
  assert.equal(api.calls.length, 3);
  assert.equal(Object.keys(body.prices).length, 23);
  assert.deepEqual(body.prices['id-0'], { status: 'open', e5: 1.7, e10: null, diesel: 1.6 });
});

test('bei Ausfall gibt es alte Daten, ohne alte Daten eine Fehlermeldung', async (t) => {
  t.mock.method(console, 'error', () => {});
  let time = 0;
  const api = upstream((_, call) => {
    if (call === 1) return Response.json({ ok: true, stations: [station] });
    throw new TypeError('fetch failed');
  });
  const get = await start(t, { apiKey: KEY, fetch: api.fetch, now: () => time });
  await get(LIST);
  time = 6 * 60_000;
  const old = (await get(LIST)).json();
  assert.equal(old.stale, true);
  assert.equal(old.time, 0);
  assert.equal((await get('/api/stations?lat=50&lng=11&radius=5')).status, 502);
});

test('Fehlermeldungen verraten den Schlüssel nicht', async (t) => {
  const api = upstream(() => Response.json({ ok: false, message: `apikey ${KEY} ungültig` }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch });
  const response = await get(LIST);
  assert.equal(response.status, 502);
  assert.ok(!response.text.includes(KEY));
});

test('ungültige Eingaben werden abgelehnt', async (t) => {
  const get = await start(t);
  for (const path of ['/api/stations', '/api/stations?lat=49&lng=11&radius=26', '/api/stations?lat=x&lng=11&radius=5', '/api/cheapest?lat=49&lng=11&radius=26', '/api/prices?ids=', '/api/prices?ids=a%26b', '/api/hours', '/api/hours?id=a%27', '/api/places?q=', '/api/history', '/api/history?id=a&fuel=super&range=day', '/api/history?id=a&fuel=e5&range=constructor', '/api/history?id=a%27&fuel=e5&range=day', '/%E0']) {
    assert.equal((await get(path)).status, 400, path);
  }
  for (const method of ['POST', 'DELETE']) {
    for (const path of ['/api/watch', '/api/watch?lat=x&lng=11', '/api/watch?lat=49&lng=181']) {
      assert.equal((await get(path, method)).status, 400, `${method} ${path}`);
    }
    assert.equal((await get(LIST, method)).status, 405);
    assert.equal((await get('/', method)).status, 405);
  }
});

test('Dateien außerhalb von public sind nicht abrufbar', async (t) => {
  const get = await start(t);
  assert.equal((await get('/')).status, 200);
  for (const path of ['/.env', '/%2e%2e%2f.env', '/..%2fapp.js', '/..%2fpackage.json']) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test('direkte Browseraufrufe der internen Links liefern die App und lassen andere Pfade unverändert', async (t) => {
  const get = await start(t);
  const home = (await get('/')).text;
  for (const path of ['/map', '/compare', '/compare/start', '/favorites', '/search', '/info', '/station/at-75?lat=47.27&lng=11.39']) {
    const page = await get(path);
    assert.equal(page.status, 200);
    assert.equal(page.text, home);
    if (!path.includes('?')) assert.ok(home.includes(`href="${path}"`));
  }
  assert.notEqual((await get('/logos.html')).text, home);
  for (const path of ['/station/a/b', '/unknown', '/api/missing']) assert.equal((await get(path)).status, 404);
});

test('zur Kopie auf dem Gerät gehören alle Dateien der App', async (t) => {
  const get = await start(t);
  const script = await get('/sw.js');
  assert.equal(script.headers.get('Content-Type'), 'text/javascript; charset=utf-8');
  const [, name, list] = script.text.match(/^const version = (.*);\nconst files = (.*);\n/);
  assert.equal(JSON.parse(name), version);
  const files = JSON.parse(list);
  for (const file of [
    '/', '/main.js', '/routes.js', '/compare.js', '/trip.js', '/compare.css', '/style.css', '/vendor/leaflet.js', '/brand-names.js',
    '/brands/aral.png', '/brands/supol.png', '/logos.html',
  ]) assert.ok(files.includes(file), file);
  // The browser manages its own copy of the service worker.
  assert.ok(!files.includes('/sw.js'));
  for (const file of files) assert.equal((await get(file)).status, 200, file);
});

test('Texte kommen gepackt an, Bilder nicht', async (t) => {
  const get = await start(t);
  const encoding = async (path, accept = 'gzip, br') => (await get(path, 'GET', { 'Accept-Encoding': accept })).headers.get('Content-Encoding');
  assert.equal(await encoding('/'), 'gzip');
  assert.equal(await encoding(LIST), 'gzip');
  assert.equal(await encoding('/icon-192.png'), null);
  assert.equal(await encoding('/', 'identity'), null);
  assert.match((await get('/')).text, /^<!doctype html>/);
});

test('ohne Schlüssel: Beispieldaten, die in Liste und Preisabfrage übereinstimmen', async (t) => {
  const api = upstream(() => assert.fail('darf nichts abrufen'));
  const get = await start(t, { fetch: api.fetch });
  const list = (await get(LIST)).json();
  assert.equal(list.demo, true);
  assert.ok(list.stations.length > 10);
  const first = list.stations[0];
  const { prices } = (await get(`/api/prices?ids=${first.id}`)).json();
  assert.equal(prices[first.id].e5, first.e5);
  const { sections } = (await get(`/api/history?id=${first.id}&fuel=e5&range=week`)).json();
  assert.equal(sections.at(-1).low, first.e5);
  // A station currently closed cannot be open 24 hours a day.
  for (const { id, isOpen } of list.stations) {
    const { wholeDay, openingTimes } = (await get(`/api/hours?id=${id}`)).json();
    assert.ok(wholeDay ? isOpen : openingTimes.length, id);
  }
  assert.equal((await get(WATCH, 'POST')).status, 200);
  assert.equal((await get(WATCH, 'DELETE')).status, 200);
});

test('jede Antwort nennt die Version, auch eine Fehlermeldung', async (t) => {
  const get = await start(t);
  assert.equal((await get(LIST)).headers.get('X-Version'), version);
  assert.equal((await get('/api/stations')).headers.get('X-Version'), version);
});

test('Ortssuche liefert Name und Koordinaten', async (t) => {
  const api = upstream(() => Response.json([{ display_name: 'Fürth, Bayern, Deutschland', lat: '49.47', lon: '10.99' }]));
  const get = await start(t, { fetch: api.fetch });
  assert.deepEqual((await get('/api/places?q=F%C3%BCrth')).json().places, [{ name: 'Fürth, Bayern', lat: 49.47, lng: 10.99 }]);
});

const addressAt = (send, point) => send('/api/address', 'POST', { 'Content-Type': 'application/json' }, JSON.stringify(point));

test('die Standortadresse enthält nur Straße und Hausnummer und wird für gleiche Koordinaten wiederverwendet', async (t) => {
  const api = upstream(() => Response.json({
    lat: '49.45125', lon: '11.07678', display_name: 'Ungekürzte Adresse',
    address: { road: 'Beispielstraße', house_number: '12a', city: 'Nürnberg', postcode: '90402' },
  }));
  const send = await start(t, { apiKey: KEY, fetch: api.fetch });
  const point = { lat: 49.451234, lng: 11.076789, name: 'Privat', accuracy: 9 };
  const result = await Promise.all([addressAt(send, point), addressAt(send, point)]);
  result.push(await addressAt(send, { ...point, lat: 49.451231 }));
  for (const response of result) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(response.json(), { street: 'Beispielstraße', houseNumber: '12a' });
  }
  assert.equal(api.calls.length, 1);
  const [url] = api.calls;
  assert.equal(url.origin + url.pathname, 'https://nominatim.openstreetmap.org/reverse');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    lat: '49.45123', lon: '11.07679', zoom: '18', layer: 'address', addressdetails: '1', format: 'jsonv2', 'accept-language': 'de',
  });
});

test('Plätze, Fußgängerzonen und fehlende oder entfernte Hausnummern werden unterschieden', async (t) => {
  let time = 0;
  const answers = [
    { lat: '52.5162699', lon: '13.3777034', address: { square: 'Pariser Platz', house_number: '1' } },
    { address: { pedestrian: 'Hauptstraße' } },
    { lat: '52.528', lon: '13.378', address: { road: 'Hauptstraße', house_number: '13' } },
    { address: { city: 'Berlin', house_number: '3' } },
    { error: 'Unable to geocode' },
  ];
  const api = upstream(() => Response.json(answers.shift()));
  const send = await start(t, { now: () => time, fetch: api.fetch });
  for (const [street, houseNumber] of [['Pariser Platz', '1'], ['Hauptstraße', ''], ['Hauptstraße', ''], ['', ''], ['', '']]) {
    const response = await addressAt(send, { lat: 52.51627, lng: 13.3777 + time / 1e6 });
    assert.deepEqual(response.json(), { street, houseNumber });
    time += 1500;
  }
});

test('ungültige GPS-Koordinaten und Anfrageformate erreichen die Ortssuche nicht', async (t) => {
  const api = upstream(() => Response.json({}));
  const send = await start(t, { fetch: api.fetch });
  for (const point of [null, {}, { lat: 49, lng: '11' }, { lat: 100, lng: 11 }, { lat: 49, lng: null }]) {
    assert.equal((await addressAt(send, point)).status, 400);
  }
  assert.equal((await send('/api/address', 'POST')).status, 415);
  assert.equal((await addressAt(send, 'x'.repeat(2048))).status, 413);
  assert.equal(api.calls.length, 0);
});

test('Adresse und Ortssuche teilen sich das Anfragelimit, Fehler lassen sich erneut versuchen', async (t) => {
  let time = 0;
  const api = upstream((url, n) => {
    if (n === 1) return new Response('', { status: 429 });
    return Response.json(url.pathname === '/search' ? [] : { address: { road: 'Kaiserstraße' } });
  });
  const send = await start(t, { now: () => time, fetch: api.fetch });
  const point = { lat: 49.45123, lng: 11.07679 };
  assert.equal((await addressAt(send, point)).status, 503);
  time += 1000;
  assert.equal((await addressAt(send, point)).json().street, 'Kaiserstraße');
  for (let i = 0; i < 28; i++) {
    time += 1000;
    assert.equal((await send('/api/places?q=Stadt' + i)).status, 200);
  }
  assert.equal((await addressAt(send, { ...point, lat: 49.45 })).status, 503);
  assert.equal((await addressAt(send, point)).status, 200);
  assert.equal(api.calls.length, 30);
});

test('mehr als 30 Abfragen in fünf Minuten gehen nicht hinaus', async (t) => {
  let time = 0;
  const api = upstream(() => Response.json({ ok: true, stations: [station] }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch, now: () => time });
  const place = (i) => `/api/stations?lat=${40 + i / 10}&lng=11&radius=5`;

  await get(LIST);
  time = 60_000;
  for (let i = 1; i < 30; i++) assert.equal((await get(place(i))).status, 200);
  assert.equal((await get(place(30))).status, 503);
  assert.equal(api.calls.length, 30);

  // One request becomes available five minutes after the first call. Once used, known locations fall
  // back to cached prices.
  time = 5 * 60_000;
  assert.equal((await get(place(30))).status, 200);
  assert.equal((await get(LIST)).json().stale, true);
  assert.equal(api.calls.length, 31);
});

test('der Verlauf entsteht aus Umkreissuche und Favoriten', async (t) => {
  let time = 1000 * 24 * 60 * MINUTE;
  const begin = time;
  const recorder = createRecorder(':memory:', () => time);
  const api = upstream((url) =>
    Response.json({ ok: true, stations: [station], prices: { a: url.searchParams.has('ids') && { status: 'open', e5: 1.739, e10: false, diesel: false } } }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch, now: () => time, recorder });
  const history = async (range) => (await get(`/api/history?id=a&fuel=e5&range=${range}`)).json();

  assert.deepEqual((await history('day')).sections, []);
  await get(LIST);
  time += 20 * MINUTE;
  await get('/api/prices?ids=a');
  time += 10 * MINUTE;
  await get(LIST);
  time += MINUTE;

  const day = await history('day');
  assert.equal(day.to, time);
  assert.equal(day.start, begin);
  assert.deepEqual(day.sections, [
    { from: begin, to: begin + 20 * MINUTE, low: 1.759, high: 1.759 },
    { from: begin + 20 * MINUTE, to: begin + 30 * MINUTE, low: 1.739, high: 1.739 },
    { from: begin + 30 * MINUTE, to: begin + 30 * MINUTE, low: 1.759, high: 1.759 },
  ]);
  assert.equal(day.low[2], 1.739);
  assert.equal(day.high[2], 1.759);
  const { low, high } = (await history('year')).sections.at(-1);
  assert.deepEqual([low, high], [1.739, 1.759]);
});

test('gemerkte Orte fragt der Server alle 15 Minuten von selbst ab', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let time = 0;
  const recorder = createRecorder(':memory:', () => time);
  const api = upstream(() => Response.json({ ok: true, stations: [station] }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch, now: () => time, recorder });
  const wait = (minutes) => {
    for (let i = 0; i < minutes; i++) {
      time += MINUTE;
      t.mock.timers.tick(MINUTE);
    }
  };

  // A search alone does not trigger polling.
  await get(LIST);
  wait(30);
  assert.equal(api.calls.length, 1);
  assert.equal((await get(WATCH, 'POST')).status, 200);
  wait(46);
  assert.equal(api.calls.length, 1 + 4);
  const { searchParams } = api.calls.at(-1);
  assert.deepEqual(['lat', 'lng', 'rad'].map((name) => searchParams.get(name)), ['49.45', '11.08', '25']);
  assert.equal((await get(WATCH, 'DELETE')).status, 200);
  wait(60);
  assert.equal(api.calls.length, 1 + 4);
});

test('ohne Aufzeichnung gibt es trotzdem Preise', async (t) => {
  t.mock.method(console, 'error', () => {});
  const api = upstream(() => Response.json({ ok: true, stations: [station] }));
  const fail = () => { throw new Error('Platte voll'); };
  const broken = await start(t, { apiKey: KEY, fetch: api.fetch, recorder: { record: fail, watch: fail, due: fail, read: fail } });
  assert.equal((await broken(LIST)).json().stations.length, 1);
  assert.equal((await broken(WATCH, 'POST')).status, 500);

  const none = await start(t, { apiKey: KEY, fetch: api.fetch });
  assert.equal((await none(LIST)).json().stations.length, 1);
  for (const request of [['/api/history?id=a&fuel=e5&range=day'], [WATCH, 'POST']]) {
    const response = await none(...request);
    assert.equal(response.status, 503);
    assert.match(response.text, /zeichnet gerade keine Preise auf/);
  }
  // Removing a saved place is always allowed.
  assert.equal((await none(WATCH, 'DELETE')).status, 200);
});

const VIENNA = '/api/stations?lat=48.208&lng=16.373&radius=10';
const BORDER = '/api/stations?lat=47.841&lng=12.981&radius=10';

function austrianStation(url, id = 42, lat = 48.21, lng = 16.37) {
  const fuelType = url.searchParams.get('fuelType');
  return {
    id, name: 'Test', open: true, location: { latitude: lat, longitude: lng },
    prices: [{ fuelType, amount: fuelType === 'DIE' ? 1.61 : 1.73 }],
  };
}

test('ohne deutschen Schlüssel gibt es in Wien echte Preise, Favoriten, Verlauf und Cache', async (t) => {
  let time = 1000 * 24 * 60 * MINUTE;
  const recorder = createRecorder(':memory:', () => time);
  t.after(() => recorder.close());
  const api = upstream((url) => Response.json([austrianStation(url), austrianStation(url, 43, 48.32)]));
  const get = await start(t, { recorder, fetch: api.fetch, now: () => time });
  const result = (await get(VIENNA)).json();
  assert.equal(result.demo, false);
  assert.equal(result.homeCountry, 'AT');
  assert.deepEqual(result.countries, ['AT']);
  assert.equal(result.stations.length, 1);
  assert.equal(result.stations[0].super95, 1.73);
  assert.equal((await get(VIENNA.replace('=10', '=25') + '&country=AT')).json().stations.length, 2);
  assert.equal((await get(VIENNA.replace('stations', 'cheapest'))).json().stations[0].id, 'at-42');
  time += MINUTE;
  const history = (await get('/api/history?id=at-42&fuel=super95&range=day')).json();
  assert.equal(history.sections[0].low, 1.73);
  assert.equal(api.calls.length, 2);
  assert.ok(api.calls.every((url) => url.hostname === 'api.e-control.at'));
  assert.equal((await get('/api/watch?lat=48.208&lng=16.373', 'POST')).status, 200);
  assert.equal(recorder.due().lat, 48.21);
});

test('Grenzsuche vergleicht Diesel und hält Benzinsorten und Zugangsdaten getrennt', async (t) => {
  const api = upstream((url) => url.hostname === 'api.e-control.at'
    ? Response.json([austrianStation(url, 1, 47.835, 13)])
    : Response.json({ ok: true, stations: [{ ...station, lat: 47.84, lng: 12.98, diesel: 1.71 }] }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch });
  const result = (await get(BORDER)).json();
  assert.deepEqual(result.countries, ['DE', 'AT']);
  assert.deepEqual(result.stations.map((s) => s.country), ['DE', 'AT']);
  assert.equal(result.homeCountry, 'DE');
  const best = (await get(BORDER.replace('stations', 'cheapest'))).json();
  assert.deepEqual(best.stations.map((s) => s.id), ['a', 'at-1']);
  assert.equal((await get(BORDER + '&country=AT')).json().stations.length, 1);
  assert.equal((await get('/api/prices?ids=at-1')).status, 400);
  assert.equal((await get('/api/hours?id=at-1')).status, 400);
  assert.equal(api.calls.length, 3);
  assert.ok(api.calls.filter((u) => u.hostname === 'api.e-control.at').every((url) => !url.href.includes(KEY)));
});

test('Grenzsuche bleibt bei Ausfall eines Landes verwendbar, ohne Schlüssel keine Demo-Preise daneben', async (t) => {
  for (const failed of ['AT', 'DE', 'ohne Schlüssel']) {
    const api = upstream((url) => {
      const country = url.hostname === 'api.e-control.at' ? 'AT' : 'DE';
      if (country === failed) return new Response('', { status: 503 });
      return country === 'AT'
        ? Response.json([austrianStation(url, 1, 47.835, 13)])
        : Response.json({ ok: true, stations: [{ ...station, lat: 47.84, lng: 12.98 }] });
    });
    const get = await start(t, { apiKey: failed === 'ohne Schlüssel' ? '' : KEY, fetch: api.fetch });
    const { stations, warning, demo } = (await get(BORDER)).json();
    assert.equal(demo, false);
    assert.ok(warning);
    assert.deepEqual(stations.map((s) => s.country), [failed === 'AT' ? 'DE' : 'AT']);
  }
});

test('E-Control hat ein eigenes Limit und liefert bei Ausfall den letzten Stand', async (t) => {
  let time = 0;
  const api = upstream((url, call) => {
    if (url.hostname !== 'api.e-control.at') return Response.json({ ok: true, stations: [station] });
    if (call > 2) return new Response('', { status: 503 });
    return Response.json([austrianStation(url)]);
  });
  const get = await start(t, { apiKey: KEY, fetch: api.fetch, now: () => time });
  await get(VIENNA);
  time += 6 * MINUTE;
  const old = (await get(VIENNA)).json();
  assert.equal(old.stale, true);
  assert.equal(old.stations[0].time, 0);
  for (let i = 0; i < 16; i++) await get(VIENNA.replace('16.373', String(16.4 + i / 100)));
  assert.equal(api.calls.length, 32);
  assert.equal((await get(LIST)).status, 200);
});

test('Ortsnamen und Postleitzahlen werden in beiden Ländern gesucht', async (t) => {
  const api = upstream(() => Response.json([{ display_name: 'Salzburg, Österreich', lat: '47.8', lon: '13.04' }]));
  const get = await start(t, { fetch: api.fetch });
  assert.equal((await get('/api/places?q=5020')).json().places[0].name, 'Salzburg, Österreich');
  assert.equal(api.calls[0].searchParams.get('countrycodes'), 'de,at');
});

test('Österreich ergänzt die fehlende Sorte über die Stations-ID und behält den ursprünglichen Umkreis', async (t) => {
  let time = 1000 * 24 * 60 * MINUTE;
  const recorder = createRecorder(':memory:', () => time);
  t.after(() => recorder.close());
  const api = upstream((url) => {
    const params = url.searchParams;
    if (params.get('latitude') === '48.208') {
      return Response.json(params.get('fuelType') === 'SUP' ? [austrianStation(url)] : []);
    }
    // Two adjacent stations and one more result outside the search radius.
    const rows = [austrianStation(url, 43, 48.2101), austrianStation(url, 44, 48.32)];
    if (params.get('fuelType') === 'DIE') rows.push(austrianStation(url));
    return Response.json(rows);
  });
  const get = await start(t, { recorder, fetch: api.fetch, now: () => time });
  const initial = (await get(VIENNA + '&quick=1')).json();
  assert.equal(initial.stations[0].super95, 1.73);
  assert.equal(initial.stations[0].diesel, null);
  assert.equal(api.calls.length, 2);
  time += MINUTE;
  const result = (await get(VIENNA + '&country=AT&fuel=diesel')).json();
  assert.equal(result.coverage.more, false);
  assert.equal(result.stations.length, 2);
  assert.deepEqual(result.stations.map((s) => [s.id, s.super95, s.diesel]), [['at-42', 1.73, 1.61], ['at-43', 1.73, 1.61]]);
  assert.equal(result.stations[0].distance, initial.stations[0].distance);
  assert.equal(result.stations[0].time, initial.time);
  assert.equal(result.stations[0].updated, time);
  assert.equal(api.calls[2].searchParams.get('fuelType'), 'DIE');
  assert.equal(api.calls[2].searchParams.get('latitude'), '48.21');
  assert.equal((await get(VIENNA + '&quick=1')).json().stations[0].diesel, 1.61);
  await get(VIENNA);
  assert.equal(api.calls.length, 4);
  time += MINUTE;
  const history = (await get('/api/history?id=at-42&fuel=diesel&range=day')).json();
  assert.equal(history.sections[0].low, 1.61);
});

test('Österreich nutzt Standorte außerhalb der ersten Treffer und überträgt keinen Nachbarpreis', async (t) => {
  const sites = async () => [
    { id: 'at-osm-way-1', osm: true, country: 'AT', lat: 48.25, lng: 16.37 },
    { id: 'at-osm-way-2', osm: true, country: 'AT', lat: 48.32, lng: 16.37 },
  ];
  const api = upstream((url) => {
    if (url.searchParams.get('latitude') === '48.208') return Response.json([]);
    const id = url.searchParams.get('fuelType') === 'SUP' ? 100 : 101;
    return Response.json([austrianStation(url, id, 48.25)]);
  });
  const get = await start(t, { sites, fetch: api.fetch });
  const { stations, coverage } = (await get(VIENNA + '&fuel=super95')).json();
  assert.equal(api.calls[2].searchParams.get('fuelType'), 'SUP');
  assert.deepEqual(stations.map((s) => [s.id, s.super95, s.diesel]), [['at-100', 1.73, null], ['at-101', null, 1.61]]);
  assert.ok(stations.every((s) => s.checked));
  assert.deepEqual(coverage, { more: false, limited: false, noCatalog: false });
  await get(VIENNA);
  assert.equal(api.calls.length, 4);
});

test('Bei Ortswechsel verfällt jede österreichische Sorte fünf Minuten nach ihrer eigenen Meldung', async (t) => {
  let time = 0;
  const api = upstream((url) => {
    const params = url.searchParams;
    const fuel = params.get('longitude') === '16.373' ? 'SUP' : 'DIE';
    return Response.json(params.get('fuelType') === fuel ? [austrianStation(url)] : []);
  });
  const get = await start(t, { fetch: api.fetch, now: () => time });
  const quick = VIENNA + '&quick=1';
  await get(quick);
  time += 4 * MINUTE;
  const next = quick.replace('16.373', '16.374');
  assert.equal((await get(next)).json().stations[0].super95, 1.73);
  time += MINUTE;
  const fresh = (await get(next)).json().stations[0];
  assert.equal(fresh.diesel, 1.61);
  assert.equal(fresh.super95, null);
  assert.equal(fresh.time, 4 * MINUTE);
  assert.equal(api.calls.length, 4);
});

test('Zusatzsuche hält bei Drosselung an und behält die bisherigen Treffer', async (t) => {
  const api = upstream((url, call) => call > 2 ? new Response('', { status: 429 })
    : Response.json(call === 1 ? [austrianStation(url)] : []));
  const get = await start(t, { fetch: api.fetch });
  for (let i = 0; i < 2; i++) {
    const result = (await get(VIENNA)).json();
    assert.equal(result.coverage.limited, true);
    assert.equal(result.coverage.more, false);
    assert.equal(result.stations[0].super95, 1.73);
    assert.equal(result.stations[0].diesel, null);
  }
  assert.equal(api.calls.length, 3);
});

test('Die erweiterte Suche lässt Abfragen für andere Orte frei und startet nach fünf Minuten wieder', async (t) => {
  let time = 0;
  const sites = async () => Array.from({ length: 30 }, (_, i) =>
    ({ id: 'at-osm-node-' + i, osm: true, country: 'AT', lat: 48.2 + i / 500, lng: 16.37 }));
  const api = upstream(() => Response.json([]));
  const get = await start(t, { sites, fetch: api.fetch, now: () => time });
  let result;
  for (let i = 0; i < 15; i++) {
    result = (await get(VIENNA)).json();
    if (!result.coverage.more) break;
  }
  assert.ok(result.coverage.limited);
  assert.equal(result.stations.length, 30);
  assert.equal(api.calls.length, 22);
  await get(VIENNA.replace('16.373', '16.38') + '&quick=1');
  assert.equal(api.calls.length, 24);
  time += 5 * MINUTE;
  assert.equal((await get(VIENNA)).json().coverage.more, true);
  assert.ok(api.calls.length > 26);
});

test('Bei Ausfall von E-Control sind reine Standorte gekennzeichnet und kommen ohne Preis zurück', async (t) => {
  const api = upstream(() => new Response('', { status: 503 }));
  const site = { id: 'at-osm-node-1', country: 'AT', osm: true, lat: 48.21, lng: 16.37, diesel: null, super95: null };
  const get = await start(t, { fetch: api.fetch, sites: async () => [site] });
  const result = (await get(VIENNA)).json();
  assert.equal(result.stations[0].osm, true);
  assert.equal(result.stations[0].diesel, null);
  assert.match(result.warning, /E-Control/);
  assert.equal(result.coverage, undefined);
  assert.equal(api.calls.length, 2);
});

test('Parallele Geräte bekommen die gleichen österreichischen Nachmeldungen', async (t) => {
  const api = upstream(async (url, call) => {
    if (call === 2) return Response.json([]);
    if (call > 2) await new Promise((resolve) => setTimeout(resolve, 50));
    return Response.json([austrianStation(url)]);
  });
  const get = await start(t, { fetch: api.fetch });
  const searches = await Promise.all([get(VIENNA), get(VIENNA)]);
  assert.deepEqual(searches.map((r) => r.json().stations[0].diesel), [1.61, 1.61]);
  assert.equal(api.calls.length, 3);
});
