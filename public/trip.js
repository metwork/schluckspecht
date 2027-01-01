import { sortStations, supports } from './stations.js';

export const BATCH_SIZE = 10;
export const DEFAULT_TRIP = { liters: 40, consumption: 6.5 };
export function tripSettings({ liters, consumption }) {
  return {
    liters: Number.isInteger(liters) && liters >= 10 && liters <= 80 ? liters : DEFAULT_TRIP.liters,
    consumption: Number.isFinite(consumption) && consumption >= 1 && consumption <= 40
      && Number.isInteger(consumption * 10) ? consumption : DEFAULT_TRIP.consumption,
  };
}

export function candidates(all, fuel) {
  return sortStations(all.filter((s) => s.isOpen === true && !s.stale && !s.unavailable
    && supports(s, fuel) && Number.isFinite(s[fuel]) && s[fuel] > 0
    && Number.isFinite(s.lat) && Number.isFinite(s.lng)), fuel, 'price');
}

// Compare the best posted price with a nearby alternative. If it is already nearest,
// compare it with the second lowest posted price. Preserve explicit choices by ID.
export function choosePair(list, ids = []) {
  const first = list.find((s) => s.id === ids[0]) ?? list[0];
  const nearest = sortStations(list, null, 'distance')[0];
  const second = list.find((s) => s !== first && s.id === ids[1])
    ?? (nearest !== first ? nearest : list.find((s) => s !== first));
  return [first, second];
}

const mills = (price) => Math.round(price * 1000);

// Round each bill to cents. Price the consumed fuel at the same rate for every trip.
export function cost(price, route, { liters, consumption }, reference) {
  const fill = Math.round(liters * mills(price) / 10);
  if (!route) return { fill };
  const meters = route.out + route.back;
  const drive = Math.round(meters * Math.round(consumption * 10) * mills(reference) / 10_000_000);
  return { meters, fill, drive, total: fill + drive };
}

// Use the same cent rounding as the two displayed bills. Prices can differ by only 0.001 €/l.
// Past the exact break-even point plus one cent the longer trip stays cheaper even after rounding.
export function breakEven(priceA, priceB, driveA, driveB) {
  const difference = mills(priceB) - mills(priceA);
  if (driveA === driveB || difference * (driveA - driveB) <= 0) return null;
  const cheaper = difference > 0 ? 0 : 1;
  const extra = Math.abs(driveA - driveB);
  const low = Math.min(mills(priceA), mills(priceB));
  const high = low + Math.abs(difference);
  let liters = Math.ceil((extra + 1) * 10 / (high - low));
  while (Math.round((liters - 1) * high / 10) - Math.round((liters - 1) * low / 10) > extra) liters--;
  return { cheaper, liters };
}
