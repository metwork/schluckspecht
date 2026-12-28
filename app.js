import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createAuth } from './auth.js';
import { createCache } from './cache.js';
import { demoPrices, demoStations } from './demo.js';

const PUBLIC_DIR = path.join(import.meta.dirname, 'public');
const LOGIN_PAGE = path.join(import.meta.dirname, 'login.html');
const TANKERKOENIG = 'https://creativecommons.tankerkoenig.de/json';
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const MINUTE = 60_000;
const IDS_PER_REQUEST = 10; // Grenze von prices.php
const MAX_IDS = 50;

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
    "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  // OpenStreetMap verlangt einen Referer für Kartenkacheln.
  'Referrer-Policy': 'strict-origin-when-cross-origin',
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

export function createApp({ apiKey = '', password = '', fetch = globalThis.fetch, now = Date.now } = {}) {
  const auth = password ? createAuth({ password, now }) : null;
  const priceCache = createCache({ ttl: 5 * MINUTE, now });
  const placeCache = createCache({ ttl: 24 * 60 * MINUTE, now });

  async function getJson(url, service) {
    let response;
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'schluckspecht/1.0 (private use)' },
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
    const data = await getJson(`${TANKERKOENIG}/${endpoint}?${query}`, 'Tankerkönig');
    if (!data.ok) {
      const message = String(data.message ?? 'unbekannter Fehler').replaceAll(apiKey, '***');
      throw new HttpError(502, `Tankerkönig meldet: ${message}`);
    }
    return data;
  }

  async function stations(params) {
    // Auf rund 100 m gerundet, damit kleine Bewegungen keine neue Anfrage auslösen.
    const lat = Number(numberParam(params, 'lat', -90, 90).toFixed(3));
    const lng = Number(numberParam(params, 'lng', -180, 180).toFixed(3));
    const radius = numberParam(params, 'radius', 1, 25);
    if (!apiKey) return { demo: true, time: now(), stale: false, stations: demoStations(lat, lng, radius) };

    const result = await priceCache(`list:${lat}:${lng}:${radius}`, async () => {
      const data = await tankerkoenig('list.php', { lat, lng, rad: radius, type: 'all', sort: 'dist' });
      return data.stations.map((s) => ({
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
    });
    return { demo: false, time: result.time, stale: result.stale, stations: result.value };
  }

  async function pricesById(params) {
    const ids = [...new Set((params.get('ids') ?? '').split(',').filter(Boolean))].sort();
    if (!ids.length || ids.length > MAX_IDS || ids.some((id) => !/^[\w-]{1,40}$/.test(id))) {
      throw new HttpError(400, `Bitte 1 bis ${MAX_IDS} gültige Tankstellen angeben.`);
    }
    if (!apiKey) return { demo: true, time: now(), stale: false, prices: demoPrices(ids) };

    const chunks = [];
    for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) chunks.push(ids.slice(i, i + IDS_PER_REQUEST).join(','));
    const results = await Promise.all(
      chunks.map((chunk) =>
        priceCache(`prices:${chunk}`, async () => {
          const data = await tankerkoenig('prices.php', { ids: chunk });
          return Object.fromEntries(
            Object.entries(data.prices).map(([id, p]) => [id, { status: p.status, ...prices(p) }]),
          );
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

  async function places(params) {
    const q = (params.get('q') ?? '').trim();
    if (q.length < 2 || q.length > 100) throw new HttpError(400, 'Bitte einen Ort oder eine Postleitzahl eingeben.');
    const query = new URLSearchParams({ q, format: 'jsonv2', countrycodes: 'de', limit: '5', 'accept-language': 'de' });
    const result = await placeCache(q.toLowerCase(), async () => {
      const data = await getJson(`${NOMINATIM}?${query}`, 'Die Ortssuche');
      return data.map((p) => ({ name: p.display_name, lat: Number(p.lat), lng: Number(p.lon) }));
    });
    return { places: result.value };
  }

  const routes = { '/api/stations': stations, '/api/prices': pricesById, '/api/places': places };

  function sendJson(res, status, body) {
    res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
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

  async function sendLogin(res, status, error = '') {
    const page = await readFile(LOGIN_PAGE, 'utf8');
    res.writeHead(status, { ...HEADERS, 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' });
    res.end(page.replace('<!--error-->', error));
  }

  function redirect(res, location, headers = {}) {
    res.writeHead(303, { ...HEADERS, ...headers, Location: location, 'Cache-Control': 'no-store' });
    res.end();
  }

  async function login(req, res) {
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) {
      body += chunk;
      if (body.length > 2000) throw new HttpError(413, 'Die Anfrage ist zu groß.');
    }
    const secure = req.headers['x-forwarded-proto'] === 'https';
    const result = auth.login(new URLSearchParams(body).get('password') ?? '', secure);
    if (result.error) await sendLogin(res, result.status, result.error);
    else redirect(res, '/', { 'Set-Cookie': result.cookie });
  }

  return http.createServer(async (req, res) => {
    try {
      if (auth && req.method === 'POST' && req.url === '/login') return await login(req, res);
      if (req.method !== 'GET') throw new HttpError(405, 'Nur GET ist erlaubt.');
      let url;
      let pathname;
      try {
        url = new URL(req.url, 'http://localhost');
        pathname = decodeURIComponent(url.pathname);
      } catch {
        throw new HttpError(400, 'Ungültige Adresse.');
      }
      // Skripte, Stile und Icons sind nicht geheim, sie stehen auch im Repository.
      if (pathname === '/login') {
        if (!auth || auth.signedIn(req)) return redirect(res, '/');
        return await sendLogin(res, 200);
      }
      if (auth && !auth.signedIn(req)) {
        if (pathname.startsWith('/api/')) throw new HttpError(401, 'Bitte neu anmelden.');
        if (pathname === '/' || pathname === '/index.html') return redirect(res, '/login');
      }
      if (Object.hasOwn(routes, pathname)) sendJson(res, 200, await routes[pathname](url.searchParams));
      else await sendFile(res, pathname);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      sendJson(res, error.status ?? 500, { error: error instanceof HttpError ? error.message : 'Interner Fehler.' });
    }
  });
}
