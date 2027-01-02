import { sortStations, supports } from './stations.js';

export const BATCH_SIZE = 10;
export const MIN_LITERS = 10;
export const MAX_LITERS = 60;
export const DEFAULT_TRIP = { liters: 40, consumption: 6.5 };
export function tripSettings({ liters, consumption }) {
  return {
    // Migrate saved values from the previous 10–80 liter slider.
    liters: Number.isInteger(liters) && liters >= MIN_LITERS && liters <= 80
      ? Math.min(liters, MAX_LITERS) : DEFAULT_TRIP.liters,
    consumption: Number.isFinite(consumption) && consumption >= 1 && consumption <= 40
      && Number.isInteger(consumption * 10) ? consumption : DEFAULT_TRIP.consumption,
  };
}

export function candidates(all, fuel) {
  return sortStations(all.filter((s) => s.isOpen === true && !s.stale && !s.unavailable
    && supports(s, fuel) && Number.isFinite(s[fuel]) && s[fuel] > 0
    && Number.isFinite(s.lat) && Number.isFinite(s.lng)), fuel, 'price');
}

const mills = (price) => Math.round(price * 1000);
const fillCost = (price, liters) => Math.round(liters * mills(price) / 10);
const byRoute = (a, b) => a.meters - b.meters || a.station.id.localeCompare(b.station.id);

// Round each bill to cents. Price the consumed fuel at the same rate for every trip.
export function cost(price, route, { liters, consumption }, reference) {
  const fill = fillCost(price, liters);
  if (!route || ![route.out, route.back].every((v) => Number.isFinite(v) && v >= 0)) return { fill };
  const meters = route.out + route.back;
  const drive = Math.round(meters * Math.round(consumption * 10) * mills(reference) / 10_000_000);
  return { meters, fill, drive, total: fill + drive };
}

// A missing route may change the result even at equal fill cost (a zero-cost drive is possible).
export function rankTrips(list, fuel, settings, routeFor) {
  const reference = list.reduce((near, s) => !near || s.distance < near.distance ? s : near, null)?.[fuel];
  const ranked = [];
  const unranked = [];
  for (const station of list) {
    const price = station[fuel];
    const route = routeFor(station);
    const bill = cost(price, route, settings, reference);
    const row = { station, price, ...bill };
    if (bill.total == null) unranked.push({ ...row, attempted: route !== undefined });
    else ranked.push(row);
  }
  ranked.sort((a, b) => a.total - b.total || byRoute(a, b));
  const best = ranked[0];
  const uncertain = unranked.some((row) => !best || row.fill <= best.total);
  const tie = ranked.length > 1 && ranked[1].total === best.total;
  const shorter = !tie && ranked.find((row) => row.meters < best.meters && row.total - best.total <= 30);
  return { ranked, unranked, best, uncertain, tie, shorter, alternative: shorter || ranked[1], reference };
}

// The rows are sorted for the selected volume. Resolve ties again for each liter on the slider.
export function volumeLeaders({ ranked, unranked }, extending = false) {
  const bands = [];
  const needed = new Set();
  for (let liters = MIN_LITERS; liters <= MAX_LITERS; liters++) {
    let minimum = Infinity;
    let best;
    for (const row of ranked) {
      const total = fillCost(row.price, liters) + row.drive;
      if (!best || total < minimum || (total === minimum && byRoute(row, best) < 0)) {
        minimum = total;
        best = row;
      }
    }
    let uncertain = extending;
    for (const row of unranked) {
      if (fillCost(row.price, liters) > minimum) continue;
      uncertain = true;
      if (!row.attempted) needed.add(row.station);
    }
    const station = best?.station;
    const last = bands.at(-1);
    if (last && last.station === station) {
      last.end = liters;
      last.uncertain ||= uncertain;
    } else bands.push({ start: liters, end: liters, station, uncertain });
  }
  // Only collapse the entire range once every volume is confirmed.
  const [first] = bands;
  const winner = bands.length === 1 && !first.uncertain ? first.station ?? null : null;
  return { bands, needed, winner };
}

// Limit the displayed ranges only after evaluating every station and volume.
export function visibleBands(bands, liters) {
  const limit = 4;
  if (bands.length <= limit) return bands;
  const selected = bands.findIndex(({ end }) => liters <= end);
  const start = Math.max(0, selected - limit + 1);
  return bands.slice(start, start + limit);
}

// Interleave low posted prices and nearby stations to get a useful upper bound quickly.
// The overview only previews two stations. The ranking continues until no challenger is left.
export function nextBatch({ ranked, unranked }, { all = false, needed, preview = false, top = 1 } = {}) {
  const limit = ranked[top - 1]?.total ?? Infinity;
  const pending = unranked.filter((row) => !row.attempted
    && (all || row.fill <= limit || needed?.has(row.station)));
  const nearby = pending.toSorted((a, b) => a.station.distance - b.station.distance);
  const targets = new Set();
  for (let i = 0; i < pending.length && targets.size < BATCH_SIZE; i++) {
    targets.add(pending[i].station);
    targets.add(nearby[i].station);
  }
  return [...targets].slice(0, preview ? 2 : BATCH_SIZE);
}
