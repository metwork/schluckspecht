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
