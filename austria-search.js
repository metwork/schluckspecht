import { fetchAustria } from './austria.js';
import { createCache } from './cache.js';
import { createLimit } from './limit.js';
import { distanceKm, REACH } from './public/stations.js';

const TTL = 5 * 60_000;
const FUELS = ['super95', 'diesel'];
const point = (s) => ({ lat: Number(s.lat.toFixed(3)), lng: Number(s.lng.toFixed(3)) });
const key = (s) => `${s.lat}:${s.lng}`;

// OSM points help locate stations. Hide an extra point near an E-Control station. Never assign prices
// based on proximity.
function addSites(stations, sites) {
  const result = [...stations];
  for (const site of sites) {
    if (!result.some((s) => distanceKm(s, site) < 0.075)) result.push(site);
  }
  return result;
}

// Fill missing grades at known stations first. Then pick a point with as many uncovered neighbors as
// possible. Use the second concurrent request for a different area.
function nextPoints(stations, fuel, tried) {
  const candidates = stations.filter((s) => s[fuel] == null && !tried(s, fuel));
  const other = fuel === 'diesel' ? 'super95' : 'diesel';
  const ranked = candidates.map((s) => {
    let score = s[other] != null && !s.osm ? 4 : 0;
    for (const t of candidates) {
      if (Math.abs(t.lat - s.lat) > 0.03 || Math.abs(t.lng - s.lng) > 0.05) continue;
      const d = distanceKm(s, t);
      if (d < 3) score += (t.osm ? 2 : 1) / (1 + d);
    }
    return { s, score };
  }).sort((a, b) => b.score - a.score);
  if (!ranked.length) return [];
  const first = candidates.find((s) => s[other] != null && !s.osm) ?? ranked[0].s;
  const second = ranked.find(({ s }) => distanceKm(first, s) > 2);
  return second ? [first, second.s] : [first];
}

export function createAustriaSearch({ now, request, sites, record }) {
  const centers = createCache({ ttl: TTL, now });
  const expanding = new Map();
  const attempts = new Map();
  const observations = new Map();
  // Reserve part of the quota for changes of location and station details.
  const allowExtra = createLimit({ max: 20, span: TTL, now });
  let pauseUntil = 0;

  function prune() {
    const cutoff = now() - TTL;
    for (const [id, entry] of observations) if (entry.time <= cutoff) observations.delete(id);
    for (const [id, time] of attempts) if (time <= cutoff) attempts.delete(id);
  }

  function current(entry) {
    const station = { ...entry.station };
    const times = [entry.time];
    for (const fuel of FUELS) {
      const reading = entry[fuel];
      if (reading && now() - reading.time < TTL) {
        station[fuel] = reading.price;
        times.push(reading.time);
      } else station[fuel] = null;
    }
    const checked = FUELS.every((fuel) => station[fuel] != null || tried(station, fuel));
    return { ...station, time: Math.min(...times), updated: entry.time, checked };
  }

  // Diesel and gasoline have separate timestamps. A missing price in another result set must not erase a
  // recent observation.
  function observe(stations) {
    const time = now();
    const rows = [];
    for (const station of stations) {
      const entry = { ...observations.get(station.id), time, station };
      for (const fuel of FUELS) {
        if (station[fuel] != null) entry[fuel] = { price: station[fuel], time };
      }
      observations.set(station.id, entry);
      rows.push(current(entry));
    }
    record(rows);
  }

  async function center(place) {
    const result = await fetchAustria(place, request);
    result.stations = result.stations.filter((s) => distanceKm(place, s) <= REACH);
    observe(result.stations);
    for (const fuel of FUELS) {
      if (!result.missing.includes(fuel)) attempts.set(key(place) + fuel, now());
    }
    if (result.missing.length) pauseUntil = now() + TTL;
    return result;
  }

  const tried = (s, fuel) => attempts.has(key(point(s)) + fuel);
  async function supplement(s, fuel) {
    const place = point(s);
    if (tried(s, fuel) || !allowExtra()) return false;
    attempts.set(key(place) + fuel, now());
    try {
      const result = await fetchAustria(place, request, fuel);
      observe(result.stations.filter((t) => distanceKm(place, t) <= REACH));
      return true;
    } catch {
      // Stop sending requests after a network failure or rate limit.
      attempts.delete(key(place) + fuel);
      pauseUntil = now() + TTL;
      return false;
    }
  }

  async function expand(base, inside, nearby, preferred) {
    const catalog = await sites();
    const local = catalog.filter(inside);
    const list = () => addSites(nearby(), local);
    let stations = list();
    let limited = false;
    const other = preferred === 'diesel' ? 'super95' : 'diesel';
    // Load in small batches so the first results appear quickly. The browser can stop when the location
    // changes, and favorites can reuse the results.
    for (const order of [[preferred, other], [other, preferred]]) {
      const fuel = order.find((f) => !base.value.missing.includes(f) && stations.some((s) => s[f] == null && !tried(s, f)));
      if (!fuel) break;
      if (now() < pauseUntil) { limited = true; break; }
      const points = nextPoints(stations, fuel, tried);
      const done = await Promise.all(points.map((s) => supplement(s, fuel)));
      stations = list();
      if (done.includes(false)) { limited = true; break; }
    }
    const more = !limited && stations.some((s) => FUELS.some((f) =>
      !base.value.missing.includes(f) && s[f] == null && !tried(s, f)));
    return {
      ...base,
      value: { ...base.value, stations, more, limited, noCatalog: !catalog.length },
    };
  }

  return async function search(place, radius, { quick, preferred = 'diesel', background } = {}) {
    prune();
    const inside = (s) => distanceKm(place, s) <= radius;
    const nearby = () => [...observations.values()].filter((e) => inside(e.station)).map(current);
    let base;
    try {
      base = await centers(key(place), () => center(place));
    } catch (error) {
      if (background) throw error;
      const local = (await sites()).filter(inside);
      const stations = addSites(nearby(), local);
      if (!stations.length) throw error;
      return { time: now(), stale: false, value: { stations, missing: FUELS, offline: true } };
    }
    if (background) return base;
    if (base.stale) {
      const local = (await sites()).filter(inside);
      const stations = addSites(base.value.stations.filter(inside), local);
      return { ...base, value: { ...base.value, stations } };
    }
    if (quick) return { ...base, value: { ...base.value, stations: nearby() } };

    // Devices at the same location share an in-flight batch.
    const area = key(place) + ':' + radius;
    if (!expanding.has(area)) {
      expanding.set(area, expand(base, inside, nearby, preferred).finally(() => expanding.delete(area)));
    }
    return expanding.get(area);
  };
}
