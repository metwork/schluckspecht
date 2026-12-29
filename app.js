import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createCache } from './cache.js';
import { demoHistory, demoPrices, demoStations } from './demo.js';
import { createLimit } from './limit.js';
import { extremes, RANGES, sections, timeFrame } from './public/history.js';
import { FUELS, REACH } from './public/stations.js';
import { version } from './public/version.js';

const PUBLIC_DIR = path.join(import.meta.dirname, 'public');
const TANKERKOENIG = 'https://creativecommons.tankerkoenig.de/json';
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const STATION_ID = /^[\w-]{1,40}$/;
const IDS_PER_REQUEST = 10; // Grenze von prices.php
const MAX_IDS = 50;
// Die App ist ohne Anmeldung erreichbar. Mehr Abfragen je Dienst gehen in fünf
// Minuten nicht hinaus, damit niemand den API-Schlüssel aufbrauchen kann.
const MAX_REQUESTS = 30;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  // OpenStreetMap verlangt einen Referer für Kartenkacheln.
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Robots-Tag': 'noindex',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function numberParam(params, name, min, max) {
  const raw = params.get(name);
  const value = Number(raw);
  if (!raw || !Number.isFinite(value) || value < min || value > max) {
    throw new HttpError(400, `Ungültiger Wert für "${name}".`);
  }
  return value;
}

// Fehlende Preise kommen je nach Endpunkt als null oder false.
const price = (value) => (typeof value === 'number' && value > 0 ? value : null);
const prices = (source) => ({ e5: price(source.e5), e10: price(source.e10), diesel: price(source.diesel) });

export function createApp({ apiKey = '', fetch = globalThis.fetch, now = Date.now, recorder } = {}) {
  const priceCache = createCache({ ttl: 5 * MINUTE, now });
  const placeCache = createCache({ ttl: DAY, now });
  const priceLimit = createLimit({ max: MAX_REQUESTS, span: 5 * MINUTE, now });
  const placeLimit = createLimit({ max: MAX_REQUESTS, span: 5 * MINUTE, now });

  async function getJson(url, service, allowed) {
    if (!allowed()) {
      throw new HttpError(503, 'Gerade kommen zu viele Abfragen. Versuch es in ein paar Minuten noch einmal.');
    }
    let response;
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': `schluckspecht/${version} (private use)` },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      // Nie die URL protokollieren, sie enthält den API-Schlüssel.
      console.error(`${service} nicht erreichbar: ${error.cause?.code ?? error.name}`);
      throw new HttpError(502, `${service} ist gerade nicht erreichbar.`);
    }
    if (response.status === 503 || response.status === 429) {
      throw new HttpError(503, `${service} nimmt gerade keine weiteren Anfragen an. Versuch es in ein paar Minuten noch einmal.`);
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      console.error(`${service} antwortet mit Status ${response.status}`);
      throw new HttpError(502, `${service} hat nicht wie erwartet geantwortet.`);
    }
    return data;
  }

  async function tankerkoenig(endpoint, params) {
    const query = new URLSearchParams({ ...params, apikey: apiKey });
    const data = await getJson(`${TANKERKOENIG}/${endpoint}?${query}`, 'Tankerkönig', priceLimit);
    if (!data.ok) {
      const message = String(data.message ?? 'unbekannter Fehler').replaceAll(apiKey, '***');
      throw new HttpError(502, `Tankerkönig meldet: ${message}`);
    }
    return data;
  }

  // Der Verlauf ist eine Zugabe. Lässt er sich nicht speichern, gibt es trotzdem Preise.
  function remember(write) {
    if (!recorder) return;
    try {
      write(recorder);
    } catch (error) {
      console.error(`Preisverlauf nicht gespeichert: ${error.message}`);
    }
  }

  async function findStations(lat, lng, radius) {
    const data = await tankerkoenig('list.php', { lat, lng, rad: radius, type: 'all', sort: 'dist' });
    const found = data.stations.map((s) => ({
      id: s.id,
      name: s.name,
      brand: s.brand,
      street: s.street,
      houseNumber: s.houseNumber,
      postCode: s.postCode,
      place: s.place,
      lat: s.lat,
      lng: s.lng,
      isOpen: Boolean(s.isOpen),
      ...prices(s),
    }));
    remember((r) => r.record(found));
    return found;
  }

  async function stations(params) {
    // Auf rund 100 m gerundet, damit kleine Bewegungen keine neue Anfrage auslösen.
    const lat = Number(numberParam(params, 'lat', -90, 90).toFixed(3));
    const lng = Number(numberParam(params, 'lng', -180, 180).toFixed(3));
    const radius = numberParam(params, 'radius', 1, REACH);
    if (!apiKey) return { demo: true, time: now(), stale: false, stations: demoStations(lat, lng, radius, now()) };

    const result = await priceCache(`list:${lat}:${lng}:${radius}`, () => findStations(lat, lng, radius));
    return { demo: false, time: result.time, stale: result.stale, stations: result.value };
  }

  async function pricesById(params) {
    const ids = [...new Set((params.get('ids') ?? '').split(',').filter(Boolean))].sort();
    if (!ids.length || ids.length > MAX_IDS || ids.some((id) => !STATION_ID.test(id))) {
      throw new HttpError(400, `Bitte 1 bis ${MAX_IDS} gültige Tankstellen angeben.`);
    }
    if (!apiKey) return { demo: true, time: now(), stale: false, prices: demoPrices(ids, now()) };

    const chunks = [];
    for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) chunks.push(ids.slice(i, i + IDS_PER_REQUEST).join(','));
    const results = await Promise.all(
      chunks.map((chunk) =>
        priceCache(`prices:${chunk}`, async () => {
          const data = await tankerkoenig('prices.php', { ids: chunk });
          const found = Object.entries(data.prices).map(([id, p]) => ({ id, status: p.status, ...prices(p) }));
          remember((r) => r.record(found));
          return Object.fromEntries(found.map(({ id, ...rest }) => [id, rest]));
        }),
      ),
    );
    return {
      demo: false,
      time: Math.min(...results.map((r) => r.time)),
      stale: results.some((r) => r.stale),
      prices: Object.assign({}, ...results.map((r) => r.value)),
    };
  }

  function checkRecorder() {
    if (!recorder) throw new HttpError(503, 'Der Server zeichnet gerade keine Preise auf.');
  }

  async function history(params) {
    const [id, fuel, name] = ['id', 'fuel', 'range'].map((key) => params.get(key) ?? '');
    if (!STATION_ID.test(id) || !Object.hasOwn(FUELS, fuel) || !Object.hasOwn(RANGES, name)) {
      throw new HttpError(400, 'Bitte eine gültige Tankstelle, Sorte und Zeitspanne angeben.');
    }
    if (apiKey) checkRecorder();
    const range = RANGES[name];
    const frame = timeFrame(range, now());
    const prices = apiKey ? recorder.read(id, fuel, frame.from) : demoHistory(id, fuel, frame.from, now());
    return { ...frame, start: prices[0]?.[0], sections: sections(prices, range, frame), ...extremes(prices, frame) };
  }

  // Die Umgebung gemerkter Orte fragt der Server von selbst ab. Wie sie heißen,
  // weiß nur der Browser: Ohne Anmeldung ließe sich das hier von überall lesen.
  const position = (params) => ({ lat: numberParam(params, 'lat', -90, 90), lng: numberParam(params, 'lng', -180, 180) });

  function watch(params) {
    const place = position(params);
    // Erfundene Preise muss niemand abfragen.
    if (!apiKey) return {};
    checkRecorder();
    recorder.watch(place);
    return {};
  }

  function unwatch(params) {
    const place = position(params);
    recorder?.unwatch(place);
    return {};
  }

  async function places(params) {
    const q = (params.get('q') ?? '').trim();
    if (q.length < 2 || q.length > 100) throw new HttpError(400, 'Bitte einen Ort oder eine Postleitzahl eingeben.');
    const query = new URLSearchParams({ q, format: 'jsonv2', countrycodes: 'de', limit: '5', 'accept-language': 'de' });
    const result = await placeCache(q.toLowerCase(), async () => {
      const data = await getJson(`${NOMINATIM}?${query}`, 'Die Ortssuche', placeLimit);
      // Gesucht wird nur in Deutschland, das muss nicht bei jedem Treffer stehen.
      return data.map((p) => ({ name: p.display_name.replace(/, Deutschland$/, ''), lat: Number(p.lat), lng: Number(p.lon) }));
    });
    return { places: result.value };
  }

  const routes = {
    'GET /api/stations': stations,
    'GET /api/prices': pricesById,
    'GET /api/history': history,
    'GET /api/places': places,
    'POST /api/watch': watch,
    'DELETE /api/watch': unwatch,
  };

  function sendJson(res, status, body) {
    res.writeHead(status, {
      ...HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      // Daran merkt eine noch offene Seite, dass es eine neuere gibt.
      'X-Version': version,
    });
    res.end(JSON.stringify(body));
  }

  async function sendFile(res, pathname) {
    const file = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
    const type = TYPES[path.extname(file)];
    if (!file.startsWith(PUBLIC_DIR + path.sep) || !type) throw new HttpError(404, 'Nicht gefunden.');
    const content = await readFile(file).catch(() => {
      throw new HttpError(404, 'Nicht gefunden.');
    });
    res.writeHead(200, { ...HEADERS, 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(content);
  }

  const server = http.createServer(async (req, res) => {
    try {
      let url;
      let pathname;
      try {
        url = new URL(req.url, 'http://localhost');
        pathname = decodeURIComponent(url.pathname);
      } catch {
        throw new HttpError(400, 'Ungültige Adresse.');
      }
      const route = `${req.method} ${pathname}`;
      if (Object.hasOwn(routes, route)) sendJson(res, 200, await routes[route](url.searchParams));
      else if (req.method === 'GET') await sendFile(res, pathname);
      else throw new HttpError(405, 'Das ist hier nicht möglich.');
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      sendJson(res, error.status ?? 500, { error: error instanceof HttpError ? error.message : 'Interner Fehler.' });
    }
  });

  if (apiKey && recorder) {
    // Jede Minute höchstens ein Ort, auch wenn niemand die App benutzt. Er kostet
    // eine Abfrage, egal wie viele Tankstellen es dort gibt.
    const timer = setInterval(async () => {
      try {
        const place = recorder.due();
        if (place) await findStations(place.lat, place.lng, REACH);
      } catch (error) {
        console.error(`Preisverlauf: ${error.message}`);
      }
    }, MINUTE);
    server.on('close', () => clearInterval(timer));
  }
  return server;
}
