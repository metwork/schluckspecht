// The app starts from its local cache in sw.js and may stay open for a long time. When the server
// reports a different version, fetch it and reload the page.
import { version } from './version.js';

const { serviceWorker } = navigator; // Unavailable in insecure contexts.
const STATES = ['installing', 'installed', 'activating', 'activated'];

export function keepCopy() {
  serviceWorker?.register('/sw.js').catch(() => {});
}

// Wait for the new cache to be ready. A missing file prevents installation.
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
  // A simple reload is enough when there is no active worker.
  if (!registration?.active) return null;
  await registration.update();
  const next = registration.installing ?? registration.waiting;
  if (next) await reached(next, 'installed');
  return next;
}

let running = false;

// Use `isFree` to avoid interrupting the user. Attempt each version only once per tab to prevent reload
// loops.
export async function renew(served, isFree) {
  if (!served || served === version || running || !isFree()) return;
  running = true;
  try {
    if (sessionStorage.getItem('renewed') === served) return;
    const next = await fetchCopy();
    // If the user is busy now, try again on the next server response.
    if (!isFree()) return;
    sessionStorage.setItem('renewed', served);
    next?.postMessage('übernehmen');
    if (next) await reached(next, 'activated');
    location.reload();
  } catch {
    // Keep the current page running if the network or storage is unavailable.
  } finally {
    running = false;
  }
}
