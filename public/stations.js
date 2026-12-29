// Rechnen und Benennen rund um Tankstellen, ohne Zugriff auf die Seite.
import { BRAND_NAMES } from './brand-names.js';

export const FUELS = { e5: 'Super E5', e10: 'Super E10', super95: 'Super 95', diesel: 'Diesel' };
export const FUELS_BY_COUNTRY = { DE: ['e5', 'e10', 'diesel'], AT: ['super95', 'diesel'] };

// Ältere Favoriten haben kein Land und stammen immer von Tankerkönig.
export const countryOf = (s) => s.country ?? 'DE';
export const supports = (s, fuel) => FUELS_BY_COUNTRY[countryOf(s)].includes(fuel);

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const hasPrice = (station, fuel) => station.isOpen === true && station[fuel] != null;

// Geöffnete zuerst, dann nach Preis, bei gleichem Preis die nähere.
const byPrice = (fuel) => (a, b) =>
  hasPrice(b, fuel) - hasPrice(a, fuel) ||
  Number(a.isOpen === false) - Number(b.isOpen === false) ||
  (a[fuel] ?? Infinity) - (b[fuel] ?? Infinity) ||
  a.distance - b.distance;

export function sortStations(stations, fuel, order) {
  return stations.toSorted(order === 'distance' ? (a, b) => a.distance - b.distance : byPrice(fuel));
}

// Vergleicht alle geöffneten Tankstellen: die günstigste, der Durchschnitt und
// eine Funktion, die den Preis einer Tankstelle in die Spanne einordnet.
export function comparePrices(stations, fuel) {
  const open = stations.filter((s) => hasPrice(s, fuel)).sort(byPrice(fuel));
  if (!open.length) return { best: null, average: null, level: () => '' };
  const min = open[0][fuel];
  // Liegen alle dicht beieinander, ist keine davon teuer.
  const span = Math.max(open.at(-1)[fuel] - min, 0.06);
  return {
    best: open[0],
    // E-Control nennt vor allem die günstigen Preise. Der Schnitt wäre verzerrt.
    average: open.some((s) => s.country === 'AT') ? null : open.reduce((sum, s) => sum + s[fuel], 0) / open.length,
    level(station) {
      if (!hasPrice(station, fuel)) return '';
      const position = (station[fuel] - min) / span;
      return position <= 1 / 3 ? 'cheap' : position >= 2 / 3 ? 'dear' : '';
    },
  };
}

// Weiter reicht eine Umkreissuche bei Tankerkönig nicht.
export const REACH = 25;
// So viele gemerkte Orte fragt der Server regelmäßig ab.
export const MAX_PLACES = 10;

// Von wann Preise sind, an einem anderen Tag als heute mit Datum
export function asOf({ time, stale }, now = Date.now()) {
  const date = new Date(time);
  const today = date.toDateString() === new Date(now).toDateString();
  const day = today ? {} : { day: '2-digit', month: '2-digit' };
  const text = date.toLocaleString('de-DE', { ...day, hour: '2-digit', minute: '2-digit' });
  return stale ? `veraltet, von ${text} Uhr` : `Stand ${text} Uhr`;
}

export const priceText = (euros) => euros.toFixed(3).replace('.', ',');
export const cents = (euros) => `${(euros * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} ct`;
export const kilometers = (km) =>
  `${km.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;

// Marken mit eigenem Bild in brands/. Randvolle ("fit") und eckige Logos
// ("square") brauchen Abstand, damit der runde Rahmen nichts abschneidet.
const LOGOS = [
  [/\baral\b/i, 'Aral', 'aral', 'fit'],
  [/\bshell\b/i, 'Shell', 'shell', 'fit'],
  [/\besso\b/i, 'Esso', 'esso'],
  [/\bjet\b(?![\s-]*a[\s-]*1\b)/i, 'JET', 'jet'],
  [/\bavia\b/i, 'AVIA', 'avia', 'fit'],
  [/\b(agip(?![ -]+ip\b)|eni)\b/i, 'Agip Eni', 'eni'],
  [/\bomv\b/i, 'OMV', 'omv'],
  [/\borlen\b/i, 'ORLEN', 'orlen'],
  [/^star\b(?![ -]+oil\b)/i, 'star', 'star'],
  [/\bhem\b/i, 'HEM', 'hem'],
  [/\bwestfalen\b/i, 'Westfalen', 'westfalen'],
  [/\btotal(energies)?\b(?![ -]+erg\b)/i, 'TotalEnergies', 'totalenergies'],
  [/\btamoil\b/i, 'Tamoil', 'tamoil', 'fit'],
  [/\bkaufland\b/i, 'Kaufland', 'kaufland', 'square'],
  [/\bglobus\b/i, 'Globus', 'globus', 'square'],
  [/\bv-markt\b/i, 'V-Markt', 'v-markt', 'square'],
  [/\bedeka\b/i, 'EDEKA', 'edeka', 'square'],
];

// Satzzeichen wie das Ausrufezeichen in OIL! oder das Plus in B+ gehören zur Marke.
const brandKey = (text) => text.normalize('NFC').trim().toLowerCase()
  .replace(/[‐‑‒–—−]/g, '-').replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
const names = new Map();
for (const row of BRAND_NAMES) {
  for (const variant of row) names.set(brandKey(variant), row[0]);
}

// Bei diesen Ketten hängt vor allem E-Control oft den Ort oder den Betreiber
// an. Kurze, mehrdeutige Wörter wie ED, GO, T oder Oil nur genau zuordnen.
const withLocation = new Set([
  '123tanken.at', 'Agip-Ip', 'Avanti', 'BayWa', 'bft', 'BP', 'CLASSIC', 'DISK', 'Enilive',
  'GENOL', 'Greenline', 'HOFER Diskont', 'Hoyer', 'iQ', 'Lagerhaus', 'OIL!', 'PITTL',
  'Q1', 'Q8', 'Q8 Easy', 'Raiffeisen', 'Raiffeisen Westfalen', 'SCORE', 'SOCAR', 'Som/Omv',
  'Star Oil', 'Supol', 'tankpool24', 'TotalErg', 'Turmöl', 'VR PLUS Energie', 'ZG Raiffeisen',
]);
// „Q8 Easy“ vor „Q8“ und „Lagerhaus Genol“ vor „Lagerhaus“ prüfen.
const prefixes = [...names].filter(([, name]) => withLocation.has(name))
  .sort(([a], [b]) => b.length - a.length);

function catalogName(text) {
  const key = brandKey(text);
  if (names.has(key)) return names.get(key);
  const site = key.replace(/^(?:sb[ -])?tankstelle\s+(?:am\s+)?/, '');
  const base = site.replace(/[ -]+(?:sb[ -])?(?:tankstellen?|tankautomat|automatenstation|station|tanken|tank)$/, '');
  return names.get(site) ?? names.get(base) ??
    prefixes.find(([prefix]) => site.startsWith(prefix) && /[\s,;/(-]/.test(site[prefix.length]))?.[1];
}

// Ist nur eine Sammelbezeichnung angegeben, hilft der Stationsname weiter.
const NO_BRAND = /^(?:(?:freie )?tankstelle|frei|freie|sonstige|independent|indipendente|pompe bianche|pompa bianca|bandiera non selezionata|no[ _]brand|noname|none)?$/i;

export function brandOf(station) {
  const brand = (station.brand ?? '').trim();
  const text = (NO_BRAND.test(brand) && station.name?.trim()) || brand;
  // Vollständige Namen wie „Total Erg“ haben Vorrang vor den Logos für
  // einzelne Wörter. Ohne hinterlegtes Bild wird keine Bild-URL erzeugt.
  const match = catalogName(text);
  const logo = LOGOS.find(([pattern, name]) => match ? match === name : pattern.test(text));
  if (logo) return { name: logo[1], logo: `/brands/${logo[2]}.png`, shape: logo[3] ?? '' };
  const name = match || tidy(text) || 'Tankstelle';
  const words = name.match(/[\p{L}\d]+/gu) ?? ['T'];
  const initials = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, words[0].length > 3 ? 2 : 3);
  return { name, initials: initials.toUpperCase() };
}

// Viele Adressen sind durchgehend groß geschrieben: "FÜRTHER STR." -> "Fürther Str."
const SMALL_WORDS = new Set(['am', 'an', 'auf', 'bei', 'dem', 'den', 'der', 'die', 'im', 'in', 'ob', 'und', 'vor', 'von', 'zu', 'zum', 'zur']);
export function tidy(text) {
  const clean = (text ?? '').trim().replace(/\s+/g, ' ');
  // Aus "ß" würde beim Vergleich "SS".
  const letters = (clean.match(/[^\P{L}ß]/gu) ?? []).join('');
  // Kürzel wie "BFT" oder "OIL!" bleiben, wie sie sind.
  if (letters !== letters.toUpperCase() || letters.length <= 3) return clean;
  return clean
    .toLowerCase()
    .replace(/\p{L}+/gu, (word, at) => (at && SMALL_WORDS.has(word) ? word : word[0].toUpperCase() + word.slice(1)));
}

export const streetOf = (s) => [tidy(s.street), (s.houseNumber ?? '').trim()].filter(Boolean).join(' ');
export const cityOf = (s) =>
  [s.postCode && String(s.postCode).padStart(s.country === 'AT' ? 4 : 5, '0'), tidy(s.place)].filter(Boolean).join(' ');
