// Generate sample stations when no API key is configured. Each grid cell yields a consistent station and
// hourly price so favorites and history work without storage.
import { distanceKm } from './public/stations.js';

const CELL = 0.02;
const HOUR = 3_600_000;
const BRANDS = ['Zapfhahn', 'Literweise', 'Tropfen', 'Kanister', 'Reserve', 'Volle Pulle'];
// Price in cents above the evening low for each hour of the day.
const DAILY = [6, 6, 6, 5, 5, 11, 10, 9, 7, 6, 5, 9, 12, 9, 7, 5, 4, 7, 5, 3, 1, 0, 3, 6];

function random(row, col, salt) {
  const x = Math.sin(row * 127.1 + col * 311.7 + salt * 74.7) * 43758.5453;
  return x - Math.floor(x);
}

function stationAt(row, col, time) {
  const r = (salt) => random(row, col, salt);
  if (r(1) < 0.35) return null;
  const hour = Math.floor(time / HOUR);
  const day = Math.floor(hour / 24);
  const season = Math.round(4 * Math.sin(day / 7) + 6 * Math.sin(day / 50) + 2 * random(row, col + day, 10));
  const e5 = 1.679 + (Math.floor(r(2) * 12) + DAILY[(hour + Math.floor(r(11) * 3)) % 24] + season) / 100;
  const price = (value) => Number(value.toFixed(3));
  const brand = BRANDS[Math.floor(r(3) * BRANDS.length)];
  return {
    id: `demo_${row}_${col}`,
    name: brand,
    brand,
    street: 'Beispielstraße',
    houseNumber: String(1 + Math.floor(r(4) * 120)),
    postCode: null,
    place: 'Beispielort',
    lat: (row + r(5)) * CELL,
    lng: (col + r(6)) * CELL,
    e5: price(e5),
    e10: r(7) < 0.05 ? null : price(e5 - 0.06),
    diesel: price(e5 - 0.1 + Math.floor(r(8) * 5) / 100),
    isOpen: r(9) > 0.12,
  };
}

export function demoStations(lat, lng, radius, time) {
  const dLat = radius / 111;
  const dLng = radius / (111 * Math.cos((lat * Math.PI) / 180));
  const stations = [];
  for (let row = Math.floor((lat - dLat) / CELL); row <= (lat + dLat) / CELL; row++) {
    for (let col = Math.floor((lng - dLng) / CELL); col <= (lng + dLng) / CELL; col++) {
      const station = stationAt(row, col, time);
      if (station && distanceKm({ lat, lng }, station) <= radius) stations.push(station);
    }
  }
  return stations;
}

function stationById(id, time) {
  const match = /^demo_(-?\d+)_(-?\d+)$/.exec(id);
  return match && stationAt(Number(match[1]), Number(match[2]), time);
}

export function demoPrices(ids, time) {
  const prices = {};
  for (const id of ids) {
    const station = stationById(id, time);
    prices[id] = station
      ? { status: station.isOpen ? 'open' : 'closed', e5: station.e5, e10: station.e10, diesel: station.diesel }
      : { status: 'no prices' };
  }
  return prices;
}

// Match the Tankerkönig response for a single station.
export function demoHours(id) {
  if (stationById(id, 0)?.isOpen && id.at(-1) % 3 === 0) return { wholeDay: true, openingTimes: [], overrides: [] };
  const time = (text, start, end) => ({ text, start: `${start}:00`, end: `${end}:00` });
  return {
    wholeDay: false,
    openingTimes: [time('Mo-Fr', '06:00', '22:00'), time('Samstag', '07:00', '22:00'), time('Sonntag, Feiertag', '08:00', '20:00')],
    overrides: [],
  };
}

// Match recorder.read with [from, to, price] intervals, merging equal prices.
export function demoHistory(id, fuel, from, to) {
  const periods = [];
  for (let time = Math.floor(from / HOUR) * HOUR; time < to; time += HOUR) {
    const price = stationById(id, time)?.[fuel];
    if (price == null) return [];
    const until = Math.min(time + HOUR, to);
    const last = periods.at(-1);
    if (last?.[2] === price) last[1] = until;
    else periods.push([time, until, price]);
  }
  return periods;
}
