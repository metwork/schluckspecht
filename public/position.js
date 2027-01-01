export const HERE = 'Mein Standort';
export const LAST_SEEN = 'Letzter Standort';

// Ältere Einstellungen unterscheiden GPS und feste Orte nur an ihrem Namen.
export function restoreLocation({ place, followLocation }) {
  if (!place?.name || !Number.isFinite(place.lat) || !Number.isFinite(place.lng)) {
    return { place: { name: 'Nürnberg', lat: 49.4521, lng: 11.0767 }, followLocation: true };
  }
  return { place, followLocation: followLocation ?? [HERE, LAST_SEEN].includes(place.name) };
}

// Wo das Gerät gerade ist. Fehler tragen einen Text, der sagt, was zu tun ist.
const LOCKED = 'Der Standort ist gesperrt. Erlaub ihn in den Einstellungen oder such nach einem Ort.';
const UNKNOWN = 'Der Standort ließ sich nicht bestimmen. Such stattdessen nach einem Ort.';

export function currentPosition() {
  if (!window.isSecureContext || !navigator.geolocation) {
    return Promise.reject(new Error('Den Standort gibt der Browser nur über HTTPS frei. Such stattdessen nach einem Ort.'));
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
      ({ code }) => reject(new Error(code === 1 ? LOCKED : UNKNOWN)),
      { timeout: 10_000, maximumAge: 60_000 },
    );
  });
}
