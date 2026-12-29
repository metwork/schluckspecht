// Die App startet aus ihrer Kopie auf dem Gerät, siehe sw.js, und bleibt dort lange offen.
// Nennt der Server eine andere Version, holt der Browser sie, und die Seite lädt sich neu.
import { version } from './version.js';

const { serviceWorker } = navigator; // fehlt ohne HTTPS
const STATES = ['installing', 'installed', 'activating', 'activated'];

export function keepCopy() {
  serviceWorker?.register('/sw.js').catch(() => {});
}

// Wartet, bis die neue Kopie so weit ist. Fehlt ihr eine Datei, gibt der Browser sie auf.
const reached = (copy, state) =>
  new Promise((resolve, reject) => {
    const check = () => {
      if (copy.state === 'redundant') reject(new Error('Die neue Version ließ sich nicht laden.'));
      else if (STATES.indexOf(copy.state) >= STATES.indexOf(state)) resolve();
    };
    copy.addEventListener('statechange', check);
    check();
  });

async function fetchCopy() {
  const registration = await serviceWorker?.getRegistration();
  // Ohne Kopie genügt es, die Seite neu zu laden.
  if (!registration?.active) return null;
  await registration.update();
  const next = registration.installing ?? registration.waiting;
  if (next) await reached(next, 'installed');
  return next;
}

let running = false;

// `isFree` sagt, ob das Neuladen gerade nicht stört. Jede Version bekommt je Tab nur
// einen Versuch, damit sich die Seite nie im Kreis lädt.
export async function renew(served, isFree) {
  if (!served || served === version || running || !isFree()) return;
  running = true;
  try {
    if (sessionStorage.getItem('renewed') === served) return;
    const next = await fetchCopy();
    // Stört es inzwischen, klappt es bei der nächsten Antwort des Servers.
    if (!isFree()) return;
    sessionStorage.setItem('renewed', served);
    next?.postMessage('übernehmen');
    if (next) await reached(next, 'activated');
    location.reload();
  } catch {
    // Ohne Verbindung oder Speicher läuft die Seite weiter, wie sie ist.
  } finally {
    running = false;
  }
}
