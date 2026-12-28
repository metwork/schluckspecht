// Erfundene Tankstellen, solange kein API-Schlüssel gesetzt ist.
// Jede Rasterzelle ergibt immer dieselbe Tankstelle, damit auch die
// Preisabfrage für Favoriten ohne Speicher funktioniert.
import { distanceKm } from './geo.js';

const CELL = 0.02;
const NAMES = ['Nord', 'Süd', 'Am Ring', 'Am Park', 'Bahnhof', 'Westtor', 'Osttor', 'Am Kanal'];

function random(row, col, salt) {
  const x = Math.sin(row * 127.1 + col * 311.7 + salt * 74.7) * 43758.5453;
  return x - Math.floor(x);
}

function stationAt(row, col) {
  const r = (salt) => random(row, col, salt);
  if (r(1) < 0.35) return null;
  const e5 = 1.739 + Math.floor(r(2) * 16) / 100;
  const price = (value) => Number(value.toFixed(3));
  return {
    id: `demo_${row}_${col}`,
    name: `Demo-Tankstelle ${NAMES[Math.floor(r(3) * NAMES.length)]}`,
    brand: 'Demo',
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

export function demoStations(lat, lng, radius) {
  const dLat = radius / 111;
  const dLng = radius / (111 * Math.cos((lat * Math.PI) / 180));
  const stations = [];
  for (let row = Math.floor((lat - dLat) / CELL); row <= (lat + dLat) / CELL; row++) {
    for (let col = Math.floor((lng - dLng) / CELL); col <= (lng + dLng) / CELL; col++) {
      const station = stationAt(row, col);
      if (station && distanceKm(lat, lng, station.lat, station.lng) <= radius) stations.push(station);
    }
  }
  return stations;
}

export function demoPrices(ids) {
  const prices = {};
  for (const id of ids) {
    const match = /^demo_(-?\d+)_(-?\d+)$/.exec(id);
    const station = match && stationAt(Number(match[1]), Number(match[2]));
    prices[id] = station
      ? { status: station.isOpen ? 'open' : 'closed', e5: station.e5, e10: station.e10, diesel: station.diesel }
      : { status: 'no prices' };
  }
  return prices;
}
