import { readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';
import { createAustriaSearch } from './austria-search.js';
import { createCache } from './cache.js';
import { countries, inAustria } from './countries.js';
import { demoHistory, demoHours, demoPrices, demoStations } from './demo.js';
import { createLimit } from './limit.js';
import { extremes, RANGES, sections, timeFrame } from './public/history.js';
import { APP_PAGE } from './public/routes.js';
import { comparePrices, distanceKm, FUELS, REACH } from './public/stations.js';
import { version } from './public/version.js';
import { coordinates, createRouter, readTable } from './routing.js';

const PUBLIC_DIR = path.join(import.meta.dirname, 'public');
const TANKERKOENIG = 'https://creativecommons.tankerkoenig.de/json';
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const STATION_ID = /^[\w-]{1,40}$/;
const austrian = (id) => id.startsWith('at-');
const IDS_PER_REQUEST = 10; // Limit imposed by prices.php
const MAX_IDS = 50;
// Anyone can use the app without signing in. Cap outgoing requests per five minutes to protect the API
// quota. Opening hours have a separate allowance so price requests can still go through.
const MAX_REQUESTS = { prices: 30, hours: 15, places: 30 };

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
  // OpenStreetMap requires a Referer header for tile requests.
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Robots-Tag': 'noindex',
};

// The device caches a copy of the app. Prepend the current version and file list to public/sw.js.
const COPY_SCRIPT = '/sw.js';
const copied = readdirSync(PUBLIC_DIR, { recursive: true })
  .map((file) => `/${file.replaceAll(path.sep, '/')}`.replace('/index.html', '/'))
  .filter((file) => (file === '/' || TYPES[path.extname(file)]) && file !== COPY_SCRIPT);
const copyHead = `const version = ${JSON.stringify(version)};\nconst files = ${JSON.stringify(copied)};\nconst appPage = ${APP_PAGE};\n`;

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

async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new HttpError(415, 'JSON erwartet.');
  let body = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 2048) throw new HttpError(413, 'Die Anfrage ist zu groß.');
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new HttpError(400, 'Ungültiges JSON.');
  }
}

// Depending on the endpoint, missing prices arrive as null or false.
const price = (value) => (typeof value === 'number' && value > 0 ? value : null);
const prices = (source) => ({ e5: price(source.e5), e10: price(source.e10), diesel: price(source.diesel) });

export function createApp({ apiKey = '', fetch = globalThis.fetch, now = Date.now, recorder, sites = async () => [], router, contact } = {}) {
  const priceCache = createCache({ ttl: 5 * MINUTE, now });
  const placeCache = createCache({ ttl: DAY, now });
  const hoursCache = createCache({ ttl: DAY, now });
  const austriaLimit = createLimit({ max: 30, span: 5 * MINUTE, now });
  const [priceLimit, hoursLimit, placeLimit] = ['prices', 'hours', 'places'].map((name) =>
    createLimit({ max: MAX_REQUESTS[name], span: 5 * MINUTE, now }),
  );

  async function getJson(url, service, allowed) {
    if (allowed && !allowed()) {
      throw new HttpError(503, 'Gerade kommen zu viele Abfragen. Versuch es in ein paar Minuten noch einmal.');
    }
    let response;
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': `schluckspecht/${version} (private use; https://github.com/metwork/schluckspecht)` },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      // Never log the URL. It contains the API key.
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

  const routeTable = createRouter({
    base: router, now,
    busy: () => new HttpError(429, 'Zu viele Streckenabfragen. Bitte in einer Minute erneut versuchen.'),
    async request(url, count) {
      const table = await getJson(url, 'Der Routendienst');
      const trips = readTable(table, count);
      if (!trips || !trips.some(Boolean)) throw new HttpError(502, 'Keine passende Fahrstrecke gefunden.');
      return trips;
    },
  });

  async function distances(params, req) {
    const body = await readJson(req);
    let key;
    try {
      key = coordinates(body);
    } catch {
      throw new HttpError(400, 'Ungültige Streckenabfrage.');
    }
    const { value, stale } = await routeTable(key);
    if (stale) throw new HttpError(503, 'Die Fahrstrecken sind gerade nicht verfügbar.');
    return { trips: value };
  }

  async function tankerkoenig(endpoint, params, allowed = priceLimit) {
    const query = new URLSearchParams({ ...params, apikey: apiKey });
    const data = await getJson(`${TANKERKOENIG}/${endpoint}?${query}`, 'Tankerkönig', allowed);
    if (!data.ok) {
      const message = String(data.message ?? 'unbekannter Fehler').replaceAll(apiKey, '***');
      throw new HttpError(502, `Tankerkönig meldet: ${message}`);
    }
    return data;
  }

  // Keep serving prices even if recording their history fails.
  function remember(write) {
    if (!recorder) return;
    try {
      write(recorder);
    } catch (error) {
      console.error(`Preisverlauf nicht gespeichert: ${error.message}`);
    }
  }

  async function findGermany({ lat, lng }) {
    const data = await tankerkoenig('list.php', { lat, lng, rad: REACH, type: 'all', sort: 'dist' });
    const found = data.stations.map((s) => ({
      id: s.id,
      country: 'DE',
      name: s.name,
      brand: s.brand,
      street: s.street,
      houseNumber: s.houseNumber,
      postCode: s.postCode,
      place: s.place,
      lat: s.lat,
      lng: s.lng,
      isOpen: typeof s.isOpen === 'boolean' ? s.isOpen : null,
      ...prices(s),
    }));
    remember((r) => r.record(found));
    return { stations: found, missing: [] };
  }

  const findAustria = createAustriaSearch({
    now, sites,
    request: (url) => getJson(url, 'E-Control', austriaLimit),
    record: (stations) => remember((r) => r.record(stations)),
  });

  // If one provider fails, keep results from the other side of the border. Austrian favorites also use
  // their original search point.
  async function nearby(place, radius, onlyAustria, options) {
    const { lat, lng } = place;
    const { de, at } = countries(place, radius);
    const key = `list:${lat}:${lng}`;
    const requests = new Map();
    if (de && !onlyAustria && apiKey) requests.set('DE', priceCache(key, () => findGermany(place)));
    if (at) requests.set('AT', findAustria(place, radius, options));
    if (!requests.size) {
      if (onlyAustria) throw new HttpError(400, 'Der Suchort liegt außerhalb von Österreich und der Grenzregion.');
      // Never mix sample German prices with real Austrian prices.
      const time = now();
      const stations = demoStations(lat, lng, radius, time).map((s) => ({ ...s, distance: distanceKm(place, s) }));
      return { demo: true, time, stale: false, stations };
    }

    const results = await Promise.allSettled(requests.values());
    if (results.every((r) => r.status === 'rejected')) throw results[0].reason;
    const found = [];
    const warnings = [];
    if (de && !apiKey && !onlyAustria) warnings.push('Deutsche Preise fehlen ohne Tankerkönig-Schlüssel.');
    let time = now();
    let stale = false;
    let coverage;
    for (const [i, country] of [...requests.keys()].entries()) {
      const result = results[i];
      if (result.status === 'rejected') {
        warnings.push(`${country === 'AT' ? 'E-Control' : 'Tankerkönig'} ist gerade nicht erreichbar.`);
        continue;
      }
      const source = result.value;
      if (country === 'AT' && !source.stale && !source.value.offline) {
        const { more, limited, noCatalog } = source.value;
        coverage = { more, limited, noCatalog };
      }
      time = Math.min(time, source.time);
      stale ||= source.stale;
      if (source.value.offline) warnings.push('E-Control ist gerade nicht erreichbar. Es fehlen aktuelle Preise.');
      else for (const fuel of source.value.missing) warnings.push(`E-Control liefert gerade keine Daten für ${FUELS[fuel]}.`);
      for (const station of source.value.stations) {
        const distance = distanceKm(place, station);
        if (distance <= radius) {
          time = Math.min(time, station.time ?? source.time);
          found.push({ ...station, distance, time: station.time ?? source.time, stale: source.stale });
        }
      }
    }
    return {
      demo: false, time, stale, stations: found,
      ...(at && { countries: [...requests.keys()], homeCountry: inAustria(place) ? 'AT' : 'DE' }),
      ...(coverage && { coverage }),
      ...(warnings.length && { warning: warnings.join(' ') }),
    };
  }

  async function stations(params) {
    // Round to roughly 100 m so small movements do not trigger another request.
    const lat = Number(numberParam(params, 'lat', -90, 90).toFixed(3));
    const lng = Number(numberParam(params, 'lng', -180, 180).toFixed(3));
    const radius = numberParam(params, 'radius', 1, REACH);
    return nearby({ lat, lng }, radius, params.get('country') === 'AT', {
      quick: params.get('quick') === '1',
      preferred: params.get('fuel') === 'super95' ? 'super95' : 'diesel',
    });
  }

  // Saved places only need the cheapest station for each fuel grade.
  async function cheapest(params) {
    const { stations: found, ...rest } = await stations(params);
    const best = Object.keys(FUELS).map((fuel) => comparePrices(found, fuel).best);
    return { ...rest, stations: [...new Set(best)].filter(Boolean) };
  }

  async function pricesById(params) {
    const ids = [...new Set((params.get('ids') ?? '').split(',').filter(Boolean))].sort();
    if (!ids.length || ids.length > MAX_IDS || ids.some((id) => !STATION_ID.test(id) || austrian(id))) {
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

  // Opening hours change infrequently and require a separate request per station. Fetch them at most
  // once a day.
  async function hours(params) {
    const id = params.get('id') ?? '';
    if (!STATION_ID.test(id) || austrian(id)) throw new HttpError(400, 'Bitte eine gültige deutsche Tankstelle angeben.');
    if (!apiKey) return demoHours(id);
    const { value } = await hoursCache(id, async () => {
      const { station } = await tankerkoenig('detail.php', { id }, hoursLimit);
      return {
        wholeDay: Boolean(station?.wholeDay),
        openingTimes: station?.openingTimes ?? [],
        overrides: station?.overrides ?? [],
      };
    });
    return value;
  }

  function checkRecorder() {
    if (!recorder) throw new HttpError(503, 'Der Server zeichnet gerade keine Preise auf.');
  }

  async function history(params) {
    const [id, fuel, name] = ['id', 'fuel', 'range'].map((key) => params.get(key) ?? '');
    if (!STATION_ID.test(id) || !Object.hasOwn(FUELS, fuel) || !Object.hasOwn(RANGES, name)) {
      throw new HttpError(400, 'Bitte eine gültige Tankstelle, Sorte und Zeitspanne angeben.');
    }
    const real = apiKey || austrian(id);
    if (real) checkRecorder();
    const range = RANGES[name];
    const frame = timeFrame(range, now());
    const prices = real ? recorder.read(id, fuel, frame.from) : demoHistory(id, fuel, frame.from, now());
    return { ...frame, start: prices[0]?.[0], sections: sections(prices, range, frame), ...extremes(prices, frame) };
  }

  // The server polls the areas around saved places. Keep their names in the browser because the server
  // is accessible without authentication.
  const position = (params) => ({ lat: numberParam(params, 'lat', -90, 90), lng: numberParam(params, 'lng', -180, 180) });

  function watch(params) {
    const place = position(params);
    // Sample prices need no polling.
    if (!apiKey && !countries(place, REACH).at) return {};
    checkRecorder();
    recorder.watch(place);
    return {};
  }

  function unwatch(params) {
    const place = position(params);
    recorder?.unwatch(place);
    return {};
  }

  // Forward and reverse lookups share Nominatim's one-request-per-second budget.
  let nextLookup = 0;
  async function geocode(endpoint, params) {
    const start = now();
    const wait = Math.max(0, nextLookup - start);
    if (wait > 2000 || !placeLimit()) throw new HttpError(503, 'Die Ortssuche ist ausgelastet. Bitte später erneut versuchen.');
    nextLookup = start + wait + 1000;
    if (wait) await delay(wait);
    const query = new URLSearchParams({ ...params, format: 'jsonv2', 'accept-language': 'de' });
    return getJson(`${NOMINATIM}/${endpoint}?${query}`, 'Die Ortssuche');
  }

  async function places(params) {
    const q = (params.get('q') ?? '').trim();
    if (q.length < 2 || q.length > 100) throw new HttpError(400, 'Bitte einen Ort oder eine Postleitzahl eingeben.');
    const result = await placeCache('search:' + q.toLowerCase(), async () => {
      const data = await geocode('search', { q, countrycodes: 'de,at', limit: '5' });
      // Keep Austria in the display name to distinguish places with the same name.
      return data.map((p) => ({ name: p.display_name.replace(/, Deutschland$/, ''), lat: Number(p.lat), lng: Number(p.lon) }));
    });
    return { places: result.value };
  }

  async function address(params, req) {
    const { lat, lng } = await readJson(req) ?? {};
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 45 || lat > 56 || lng < 5 || lng > 18) {
      throw new HttpError(400, 'Ungültiger Standort.');
    }
    const point = { lat: lat.toFixed(5), lon: lng.toFixed(5) };
    const result = await placeCache(`reverse:${point.lat}:${point.lon}`, async () => {
      const data = await geocode('reverse', { ...point, zoom: '18', layer: 'address', addressdetails: '1' });
      const fields = data.address ?? {};
      const street = [fields.road, fields.square, fields.pedestrian, fields.street, fields.footway, fields.path]
        .find((s) => typeof s === 'string' && s.trim())?.trim();
      if (!street) return { street: '', houseNumber: '' };
      // The service returns a nearby mapped object. Avoid attributing a distant building to the user.
      const distance = distanceKm({ lat, lng }, { lat: Number(data.lat), lng: Number(data.lon) });
      const houseNumber = distance <= 0.05 && typeof fields.house_number === 'string' ? fields.house_number.trim() : '';
      return { street, houseNumber };
    });
    return result.value;
  }

  const routes = {
    'GET /api/stations': stations,
    'GET /api/cheapest': cheapest,
    'GET /api/prices': pricesById,
    'GET /api/history': history,
    'GET /api/hours': hours,
    'GET /api/places': places,
    'POST /api/address': address,
    'POST /api/distances': distances,
    'POST /api/watch': watch,
    'DELETE /api/watch': unwatch,
  };

  function send(req, res, status, headers, body) {
    // Compress text to save mobile bandwidth. Images are already compressed.
    const packed = /\bgzip\b/.test(req.headers['accept-encoding']) && !headers['Content-Type'].startsWith('image/');
    res.writeHead(status, { ...HEADERS, ...headers, Vary: 'Accept-Encoding', ...(packed && { 'Content-Encoding': 'gzip' }) });
    res.end(packed ? gzipSync(body) : body);
  }

  function sendJson(req, res, status, body) {
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      // An open tab uses this header to detect a newer version.
      'X-Version': version,
    };
    send(req, res, status, headers, JSON.stringify(body));
  }

  async function sendFile(req, res, pathname) {
    const file = path.join(PUBLIC_DIR, APP_PAGE.test(pathname) ? 'index.html' : pathname);
    const type = TYPES[path.extname(file)];
    if (!file.startsWith(PUBLIC_DIR + path.sep) || !type) throw new HttpError(404, 'Nicht gefunden.');
    const content = await readFile(file).catch(() => {
      throw new HttpError(404, 'Nicht gefunden.');
    });
    let body = pathname === COPY_SCRIPT ? copyHead + content : content;
    if (type === TYPES['.html'] && contact && /^[\w.+-]+@[\w.-]+\.[a-z]+$/i.test(contact)) {
      body = content.toString().replace('<!-- operator -->', `<dt>Kontakt</dt><dd><a href="mailto:${contact}">${contact}</a></dd>`);
    }
    send(req, res, 200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }, body);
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
      if (Object.hasOwn(routes, route)) sendJson(req, res, 200, await routes[route](url.searchParams, req));
      else if (req.method === 'GET') await sendFile(req, res, pathname);
      else throw new HttpError(405, 'Das ist hier nicht möglich.');
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      sendJson(req, res, error.status ?? 500, { error: error instanceof HttpError ? error.message : 'Interner Fehler.' });
    }
  });

  if (recorder) {
    // Poll at most one place per minute. Germany needs one request, Austria one each for Super 95 and
    // diesel.
    const timer = setInterval(async () => {
      try {
        const place = recorder.due();
        if (place) {
          const { de, at } = countries(place, REACH);
          await Promise.all([de && apiKey && findGermany(place), at && findAustria(place, REACH, { background: true })]);
        }
      } catch (error) {
        console.error(`Preisverlauf: ${error.message}`);
      }
    }, MINUTE);
    server.on('close', () => clearInterval(timer));
  }
  return server;
}
