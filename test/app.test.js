import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../app.js';

const KEY = 'geheimer-schluessel';
const LIST = '/api/stations?lat=49.4521&lng=11.0767&radius=10';

async function start(t, options) {
  const server = createApp(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return async (path, init) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { redirect: 'manual', ...init });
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
  const api = upstream(() => Response.json({ ok: true, stations: many }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch, now: () => time });

  const first = await get(LIST);
  assert.equal(first.json().stations.length, 80);
  assert.equal(first.json().stations[0].e10, null);
  assert.ok(!first.text.includes(KEY));
  assert.equal(api.calls[0].searchParams.get('type'), 'all');
  assert.equal(api.calls[0].searchParams.get('rad'), '10');

  await get('/api/stations?lat=49.45211&lng=11.07671&radius=10');
  assert.equal(api.calls.length, 1);
  time = 5 * 60_000;
  await get(LIST);
  assert.equal(api.calls.length, 2);
});

test('gleichzeitige gleiche Anfragen werden zusammengefasst', async (t) => {
  const api = upstream(() => Response.json({ ok: true, stations: [station] }));
  const get = await start(t, { apiKey: KEY, fetch: api.fetch });
  await Promise.all([get(LIST), get(LIST), get(LIST)]);
  assert.equal(api.calls.length, 1);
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
  for (const path of ['/api/stations', '/api/stations?lat=49&lng=11&radius=26', '/api/stations?lat=x&lng=11&radius=5', '/api/prices?ids=', '/api/prices?ids=a%26b', '/api/places?q=', '/%E0']) {
    assert.equal((await get(path)).status, 400, path);
  }
});

test('Dateien außerhalb von public sind nicht abrufbar', async (t) => {
  const get = await start(t);
  assert.equal((await get('/')).status, 200);
  for (const path of ['/.env', '/%2e%2e%2f.env', '/..%2fapp.js', '/..%2fpackage.json']) {
    assert.equal((await get(path)).status, 404, path);
  }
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
});

test('Ortssuche liefert Name und Koordinaten', async (t) => {
  const api = upstream(() => Response.json([{ display_name: 'Fürth, Bayern', lat: '49.47', lon: '10.99' }]));
  const get = await start(t, { fetch: api.fetch });
  assert.deepEqual((await get('/api/places?q=F%C3%BCrth')).json().places, [{ name: 'Fürth, Bayern', lat: 49.47, lng: 10.99 }]);
});

const PASSWORD = 'ein langes Passwort';
const signIn = (get, password, headers) =>
  get('/login', { method: 'POST', body: new URLSearchParams({ password }), headers });

test('mit Passwort ist ohne Anmeldung nichts abrufbar', async (t) => {
  const get = await start(t, { password: PASSWORD });
  for (const path of [LIST, '/api/prices?ids=a', '/api/places?q=Berlin', '/%61pi/stations?lat=49&lng=11&radius=5']) {
    assert.equal((await get(path)).status, 401, path);
  }
  assert.equal((await get('/')).headers.get('location'), '/login');
  assert.equal((await get('/login')).status, 200);
  assert.equal((await get('/manifest.webmanifest')).status, 200);
});

test('Anmeldung gilt 30 Tage, auch nach einem Neustart, aber nicht mit neuem Passwort', async (t) => {
  let time = Date.now();
  const now = () => time;
  const get = await start(t, { password: PASSWORD, now });
  const response = await signIn(get, PASSWORD, { 'X-Forwarded-Proto': 'https' });
  assert.equal(response.status, 303);
  const setCookie = response.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly; SameSite=Lax; Max-Age=2592000; Secure/);
  const cookie = setCookie.split(';')[0];
  const init = { headers: { cookie } };
  assert.equal((await get(LIST, init)).status, 200);

  const restarted = await start(t, { password: PASSWORD, now });
  assert.equal((await restarted(LIST, init)).status, 200);
  const changed = await start(t, { password: 'ein anderes Passwort', now });
  assert.equal((await changed(LIST, init)).status, 401);

  const later = cookie.replace(/=\d+/, `=${time + 1e12}`);
  assert.equal((await get(LIST, { headers: { cookie: later } })).status, 401);
  time += 30 * 24 * 60 * 60_000;
  assert.equal((await get(LIST, init)).status, 401);
});

test('Fehlversuche werden gebremst', async (t) => {
  let time = 0;
  const get = await start(t, { password: PASSWORD, now: () => time });
  for (let i = 0; i < 5; i++) assert.equal((await signIn(get, 'falsch')).status, 403);
  assert.equal((await signIn(get, PASSWORD)).status, 429);
  time = 1000;
  assert.equal((await signIn(get, PASSWORD)).status, 303);
});

test('zu kurze Passwörter werden abgelehnt', () => {
  assert.throws(() => createApp({ password: 'kurz' }), /mindestens 12 Zeichen/);
});
