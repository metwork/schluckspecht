import { setTimeout as sleep } from 'node:timers/promises';
import { prepareLogo } from './image.js';

const endpoint = 'https://api.logo.dev/v2/brands/logo';
// Beim ersten Abruf einer Domain kann die Auflösung länger als 15 Sekunden dauern.
const timeout = 45_000;
const fatal = new Map([
  [401, 'Secret Key ungültig'],
  [402, 'API-Guthaben aufgebraucht'],
  [403, 'Zugriff verweigert'],
  [429, 'Anfragelimit erreicht'],
]);

async function readBytes(response, limit) {
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw new Error('Antwort zu groß');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Nur die API-Anfrage bekommt den Secret Key. Der zweite Aufruf nutzt allein
// die kurzlebige Download-URL aus der API, ohne Weiterleitungen.
export async function getLogo(target, key, request = fetch, wait = sleep) {
  const lookup = new URL(endpoint);
  lookup.searchParams.set(target.type, target.query);
  let response;
  for (let attempt = 0; attempt < 2; attempt++) {
    response = await request(lookup, {
      headers: { Authorization: 'Bearer ' + key },
      redirect: 'error', signal: AbortSignal.timeout(timeout),
    });
    if (response.status !== 429 || attempt) break;
    const seconds = Number(response.headers.get('Retry-After') ?? response.headers.get('RateLimit-Reset') ?? 3);
    if (!Number.isFinite(seconds) || seconds > 65) break;
    await response.body?.cancel();
    await wait(Math.max(1, seconds) * 1000);
  }
  const status = response.status;
  if (status !== 200) {
    await response.body?.cancel();
    if (status === 202) return { note: 'Wird indexiert, später erneut abrufen' };
    if (status === 404) return { note: 'Kein Treffer' };
    return { error: fatal.get(status) ?? 'API-Fehler ' + status, stop: fatal.has(status) };
  }

  const { data } = JSON.parse((await readBytes(response, 128 * 1024)).toString('utf8'));
  if (data?.status !== 'ready' || data.kind !== 'logo' || !data.url) {
    return { error: 'Keine verwendbare Logo-Antwort' };
  }
  const url = new URL(data.url);
  if (url.origin !== 'https://img.logo.dev' || !url.pathname.startsWith('/assets/') || url.username || url.password) {
    return { error: 'Unbekannte Download-Adresse' };
  }
  url.searchParams.set('format', 'png');
  url.searchParams.set('size', '512');
  url.searchParams.set('theme', 'light');
  const file = await request(url, { redirect: 'error', signal: AbortSignal.timeout(timeout) });
  if (file.status !== 200 || file.headers.get('content-type')?.split(';')[0] !== 'image/png') {
    await file.body?.cancel();
    return { error: 'PNG-Download fehlgeschlagen (HTTP ' + file.status + ')' };
  }

  const bytes = await readBytes(file, 4 * 1024 * 1024);
  try {
    const { png, warnings } = await prepareLogo(bytes, data.source);
    const { width, height, is_vector } = data.source;
    return { png, warnings, source: is_vector ? 'Vektorgrafik' : width + ' × ' + height + ' px' };
  } catch (error) {
    return { note: 'Abgelehnt · ' + error.message };
  }
}
