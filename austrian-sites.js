// Zweite Quelle nur für Standorte. Die landesweite Abfrage enthält weder den
// Suchort noch gespeicherte Favoriten. Die Daten bleiben außerhalb von public/.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { version } from './public/version.js';

const WEEK = 7 * 86_400_000;
const QUERY = '[out:json][timeout:60];area["ISO3166-1"="AT"]["admin_level"="2"]->.at;nwr["amenity"="fuel"](area.at);out center;';
const URL = 'https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(QUERY);

export function parseSites(data) {
  if (data.remark || !Array.isArray(data.elements)) throw new Error('Unvollständige OpenStreetMap-Antwort.');
  const sites = [];
  for (const element of data.elements) {
    const tags = element.tags ?? {};
    if (tags.amenity !== 'fuel' || ['private', 'no', 'permit', 'military'].includes(tags.access)) continue;
    if (tags['fuel:diesel'] === 'no' && tags['fuel:octane_95'] === 'no') continue;
    if ((tags['fuel:LH2'] === 'yes' || tags['fuel:hydrogen'] === 'yes') &&
        tags['fuel:diesel'] !== 'yes' && tags['fuel:octane_95'] !== 'yes') continue;
    const { lat, lon: lng } = element.center ?? element;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isSafeInteger(element.id)) continue;
    if (!['node', 'way', 'relation'].includes(element.type)) continue;
    sites.push({
      id: `at-osm-${element.type}-${element.id}`, country: 'AT', osm: true, lat, lng,
      name: tags.name || tags.brand || tags.operator || 'Tankstelle', brand: tags.brand ?? '',
      street: tags['addr:street'] ?? '', houseNumber: tags['addr:housenumber'] ?? '',
      postCode: tags['addr:postcode'] ?? '', place: tags['addr:city'] ?? '',
      isOpen: tags.opening_hours === '24/7' ? true : null,
      hours: { wholeDay: tags.opening_hours === '24/7', openingTimes: [], overrides: [] },
      e5: null, e10: null, super95: null, diesel: null,
    });
  }
  if (!sites.length) throw new Error('Leere OpenStreetMap-Antwort.');
  return sites;
}

export function createSites(dir, request = globalThis.fetch, now = Date.now) {
  const file = join(dir, 'austria-osm.json');
  let saved;
  let running;
  let retry = 0;
  async function load() {
    if (!saved) {
      try {
        const data = JSON.parse(await readFile(file, 'utf8'));
        if (data?.sites?.length && Array.isArray(data.sites) && Number.isFinite(data.time)) saved = data;
      } catch {
        // Beim ersten Start ist der Speicher noch leer.
      }
    }
    if (saved && now() - saved.time < WEEK) return saved.sites;
    if (now() < retry) return saved?.sites ?? [];
    retry = now() + 60 * 60_000;
    try {
      const response = await request(URL, {
        headers: { 'User-Agent': `Schluckspecht/${version} (github.com/metwork/schluckspecht)` },
        signal: AbortSignal.timeout(65_000),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const sites = parseSites(await response.json());
      saved = { time: now(), sites };
      await mkdir(dir, { recursive: true });
      await writeFile(file + '.tmp', JSON.stringify(saved));
      await rename(file + '.tmp', file);
    } catch (error) {
      console.error('Österreichische Standorte konnten nicht aktualisiert werden:', error.message);
    }
    return saved?.sites ?? [];
  }
  return () => {
    if (!running) {
      if (saved && now() - saved.time < WEEK) return Promise.resolve(saved.sites);
      // Bei einem langsamen Download kann die Suche mit den bekannten
      // Stationen weiterlaufen. Der Download füllt den Cache im Hintergrund.
      const loaded = load().finally(() => { running = null; });
      const fallback = wait(3000, null, { ref: false }).then(() => saved?.sites ?? []);
      running = Promise.race([loaded, fallback]);
    }
    return running;
  };
}
