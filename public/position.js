import { distanceKm } from './stations.js';

export const HERE = 'Mein Standort';
export const LAST_SEEN = 'Letzter Standort';
export const MAP_START = 'Kartenpunkt';
export const POOR_ACCURACY = 50; // Meters

// The server already checks the distance to the address. GPS adds measurement uncertainty.
export function addressLabel(address, place, fix) {
  if (!address?.street || (!place.pinned && !fix)) return '';
  const precise = place.pinned || (fix.accuracy != null && fix.accuracy <= POOR_ACCURACY);
  return precise && address.houseNumber ? address.street + ' ' + address.houseNumber : address.street;
}

// Compare against the last routing origin so small steps accumulate.
export const moved = (origin, fix) => distanceKm(origin, fix) * 1000 >= 10;

// Older settings only distinguished GPS from fixed places by name.
export function restoreLocation({ place, followLocation }) {
  if (!place?.name || !Number.isFinite(place.lat) || !Number.isFinite(place.lng)) {
    return { place: { name: 'Nürnberg', lat: 49.4521, lng: 11.0767 }, followLocation: true };
  }
  return { place, followLocation: followLocation ?? [HERE, LAST_SEEN].includes(place.name) };
}

// Request the device location and provide actionable error messages.
const LOCKED = 'Der Standort ist gesperrt. Erlaub ihn in den Einstellungen oder such nach einem Ort.';
const UNKNOWN = 'Der Standort ließ sich nicht bestimmen. Such stattdessen nach einem Ort.';

export function currentPosition({ isSecureContext, navigator } = window) {
  if (!isSecureContext || !navigator.geolocation) {
    return Promise.reject(new Error('Den Standort gibt der Browser nur über HTTPS frei. Such stattdessen nach einem Ort.'));
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        lat: coords.latitude,
        lng: coords.longitude,
        accuracy: Number.isFinite(coords.accuracy) && coords.accuracy >= 0 ? Math.ceil(coords.accuracy) : null,
      }),
      ({ code }) => reject(new Error(code === 1 ? LOCKED : UNKNOWN)),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    );
  });
}
