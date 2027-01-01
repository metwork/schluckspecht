import { setTimeout as delay } from 'node:timers/promises';
import { createCache } from './cache.js';
import { createLimit } from './limit.js';
import { distanceKm, REACH } from './public/stations.js';
import { BATCH_SIZE } from './public/trip.js';

export const DEFAULT_ROUTER = 'https://routing.openstreetmap.de/routed-car';
const MINUTE = 60_000;
const invalid = () => new Error('Ungültige Streckenabfrage.');

function point(input, digits) {
  if (!Array.isArray(input) || input.length !== 2 || !input.every(Number.isFinite)) throw invalid();
  const [lat, lng] = input.map((v) => Number(v.toFixed(digits)));
  if (lat < 45 || lat > 56 || lng < 5 || lng > 18) throw invalid();
  return { lat, lng };
}

// API point order is latitude, longitude. OSRM expects longitude first.
export function coordinates({ origin, destinations } = {}) {
  const start = point(origin, 3);
  if (!Array.isArray(destinations) || !destinations.length || destinations.length > BATCH_SIZE) throw invalid();
  const ends = destinations.map((p) => point(p, 5));
  if (ends.some((end) => distanceKm(start, end) > REACH + 0.2)) throw invalid();
  return [start, ...ends].map(({ lat, lng }) => [lng, lat].join(',')).join(';');
}

// OSRM reports meters. One-way streets can make the return trip a different length.
export function readTable(data, count) {
  const valid = (v) => Number.isFinite(v) && v >= 0;
  if (data?.code !== 'Ok' || !Array.isArray(data.distances) || data.distances.length !== count + 1) return null;
  const snapped = (i) => [data.sources, data.destinations].every((points) =>
    !points || (valid(points[i]?.distance) && points[i].distance <= 300));
  return Array.from({ length: count }, (_, n) => {
    const i = n + 1;
    const out = data.distances[0]?.[i];
    const back = data.distances[i]?.[0];
    if (!snapped(0) || !snapped(i) || !valid(out) || !valid(back)) return null;
    return { out: Math.round(out), back: Math.round(back) };
  });
}

// Share the server's request budget across all browsers. Do not retain coordinates on disk.
export function createRouter({ base = DEFAULT_ROUTER, now, request, busy }) {
  const cached = createCache({ ttl: 24 * 60 * MINUTE, now });
  const allowed = createLimit({ max: 10, span: MINUTE, now });
  const daily = createLimit({ max: 1000, span: 24 * 60 * MINUTE, now });
  let ready = Promise.resolve();
  let pending = 0;
  let next = 0;
  return (key) => cached(key, async () => {
    if (pending >= 3 || !allowed() || !daily()) throw busy();
    pending++;
    const run = ready.then(async () => {
      if (next > now()) await delay(next - now());
      next = now() + 1000;
      const url = base.replace(/\/+$/, '') + '/table/v1/driving/' + key + '?annotations=distance';
      return request(url, key.split(';').length - 1);
    }).finally(() => { pending--; });
    ready = run.catch(() => {});
    return run;
  });
}
