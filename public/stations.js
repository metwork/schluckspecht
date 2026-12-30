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

// Der Anzeigename aus dem Katalog bestimmt die Bilddatei. Dadurch
// bekommen z. B. „Q8 Easy“ und „Raiffeisen Westfalen“ kein fremdes Logo.
const LOGOS = new Map([
  ['4.0', '4-0'],
  ['7Sette', '7sette'],
  ['AF Petroli', 'af-petroli'],
  ['Agip Eni', 'eni'],
  ['Ala', 'ala'],
  ['Allguth', 'allguth'],
  ['Aquila', 'aquila'],
  ['Aral', 'aral'],
  ['AS 24', 'as-24'],
  ['Auchan', 'auchan'],
  ['Avanti', 'avanti'],
  ['AVEX', 'avex'],
  ['AVIA', 'avia'],
  ['AZZALINI ENERGIE', 'azzalini-energie'],
  ['B-Petrol', 'b-petrol'],
  ['Bavaria Petrol', 'bavaria-petrol'],
  ['BayWa', 'baywa'],
  ['Beneco', 'beneco'],
  ['Benza', 'benza'],
  ['Beyfin', 'beyfin'],
  ['bft', 'bft'],
  ['Bianco Carburanti', 'bianco-carburanti'],
  ['Bogoni', 'bogoni'],
  ['BP', 'bp'],
  ['Calpam', 'calpam'],
  ['Camer', 'camer'],
  ['Camer Petroleum', 'camer'],
  ['Centro Calor', 'centro-calor'],
  ['CLASSIC', 'classic'],
  ['COIL', 'coil'],
  ['CONAD', 'conad'],
  ['Costantin', 'costantin'],
  ["Dill's", 'dills'],
  ['Economysrl', 'economysrl'],
  ['ED', 'ed'],
  ['EDEKA', 'edeka'],
  ['Edison metano', 'edison'],
  ['Edra Energia', 'edra-energia'],
  ['Ego', 'ego'],
  ['ELO', 'elo'],
  ['Enercoop', 'enercoop'],
  ['Energas', 'energas'],
  ['Energyca', 'energyca'],
  ['Enerpetroli', 'enerpetroli'],
  ['EOS', 'eos'],
  ['Esso', 'esso'],
  ['Europam', 'europam'],
  ['F. Leitner', 'f-leitner'],
  ['famila Tank', 'famila'],
  ['Felta', 'felta'],
  ['Fiamma 2000', 'fiamma-2000'],
  ['Firmin', 'firmin'],
  ['GAN', 'gan'],
  ['Gaveg', 'gaveg'],
  ['GENOL', 'genol'],
  ['Gep carburanti', 'gep-carburanti'],
  ['Giap', 'giap'],
  ['Globus', 'globus'],
  ['GNP', 'gnp'],
  ['Greenline', 'greenline'],
  ['GS energie', 'gs-energie'],
  ['Gulf', 'gulf'],
  ['H2 Mobility', 'h2-mobility'],
  ['HEM', 'hem'],
  ['HERM', 'herm'],
  ['HOFER Diskont', 'hofer-diskont'],
  ['Honsel', 'honsel'],
  ['Hoyer', 'hoyer'],
  ['Iblea Petroli', 'iblea-petroli'],
  ['ICM', 'icm'],
  ['IP', 'ip'],
  ['Iper Station', 'iper-station'],
  ['ISOLA GAS', 'isola-gas'],
  ['JET', 'jet'],
  ['Kaufland', 'kaufland'],
  ['Keropetrol', 'keropetrol'],
  ['Kerotris', 'kerotris'],
  ['Kostner', 'kostner'],
  ['Loro', 'loro'],
  ['Lukoil', 'lukoil'],
  ['M1', 'm1'],
  ['Markant', 'markant'],
  ['Menga petroli', 'menga-petroli'],
  ['Moro', 'moro'],
  ['Mr. Wash', 'mr-wash'],
  ['MTB', 'mtb'],
  ['Mundorf', 'mundorf'],
  ['Noaloil', 'noaloil'],
  ['Nobile Oil', 'nobile-oil'],
  ['NORDOEL', 'nordoel'],
  ['OIL!', 'oil'],
  ['OK energie', 'ok-energie'],
  ['OMV', 'omv'],
  ['ORLEN', 'orlen'],
  ['Petrol Company', 'petrol-company'],
  ['Petrol Gamma', 'petrol-gamma'],
  ['PETROLITALIA', 'petrolitalia'],
  ['Q1', 'q1'],
  ['Q8', 'q8'],
  ['Quattro Petroli', 'quattro-petroli'],
  ['Raiffeisen', 'raiffeisen'],
  ['RAN', 'ran'],
  ['Repsol', 'repsol'],
  ['Retitalia', 'retitalia'],
  ['Roth Energie', 'roth-energie'],
  ['Rumpold', 'rumpold'],
  ['SACOM', 'sacom'],
  ['San Marco Petroli', 'san-marco-petroli'],
  ['Schillhorn', 'schillhorn'],
  ['SCORE', 'score'],
  ['Shell', 'shell'],
  ['Sia Fuel', 'sia-fuel'],
  ['Simonetti Petroli', 'simonetti-petroli'],
  ['Smaf', 'smaf'],
  ['SOCAR', 'socar'],
  ['Socogas', 'socogas'],
  ['Sommese Petroli', 'sommese-petroli'],
  ['SP Energia Siciliana', 'sp-energia-siciliana'],
  ['star', 'star'],
  ['Supol', 'supol'],
  ['Tamoil', 'tamoil'],
  ['tankpool24', 'tankpool24'],
  ['TAS', 'tas'],
  ['team', 'team'],
  ['TinQ', 'tinq'],
  ['Toil', 'toil'],
  ['TotalEnergies', 'totalenergies'],
  ['Treibstoffparadies', 'treibstoffparadies'],
  ['Turmöl', 'turmoel'],
  ['V-Markt', 'v-markt'],
  ['Vega', 'vega'],
  ['Verbio', 'verbio'],
  ['VR PLUS Energie', 'vr-plus-energie'],
  ['VULCAN', 'vulcan'],
  ['Walther', 'walther'],
  ['Westfalen', 'westfalen'],
  ['ZG Raiffeisen', 'zg-raiffeisen'],
]);

// Gleichlautende Markennamen können je nach Land zu anderen Betreibern gehören.
// „Unser Lagerhaus“ bezeichnet nur einen Teil der österreichischen Lagerhäuser.
function logoFile(name, text, station) {
  const country = countryOf(station);
  if (country === 'DE') {
    if (name === 'Access') return 'access';
    if (name === 'BK' || name === 'BK Benzin-Kontor AG' || name === 'BK Benzin Kontor AP') return 'bk';
    if (name === 'Elan') return 'elan';
    if (name === 'PM' || name === 'PM Pfennings' || name === 'PM Pfennigs') return 'pm-de';
    if (name === 'Roth' && /\b(?:adolf roth|roth[ -]energie)\b/.test(brandKey(station.name ?? ''))) return 'roth-energie';
    // „SB“ im Stationsnamen beschreibt häufig nur die Selbstbedienung.
    if (name === 'SB Tank' && names.get(brandKey(station.brand ?? '')) === name) return 'sb-tank';
    if (name === 'Sprint') return 'sprint';
    // Das Motiv trägt den Ortsnamen. Andere Tankpoints haben eigene Betreiber.
    if (name === 'Tankpoint' && String(station.postCode) === '26624' &&
        /^auricher str(?:\.?|aße|asse) 100$/i.test(streetOf(station))) return 'tankpoint-moordorf';
  }
  if (country === 'IT') {
    if (name === 'Acton1Q' || name === 'Acton') return 'acton1q';
    if (name === 'AP') return 'ap-it';
  }
  if (country === 'AT') {
    if (name === 'DISK' || name === 'Gutmann Disk Tankstelle') return 'disk';
    if (name === 'iQ') return 'iq';
    if (name === 'Lagerhaus' && /\bunser lagerhaus\b/.test(brandKey(text))) return 'lagerhaus';
    if (name === 'Pink') return 'pink';
  }
  return LOGOS.get(name);
}

// Einige ältere Bilddateien haben keinen eigenen Rand für den runden Rahmen.
const padding = new Map([
  ['aral', 'fit'],
  ['shell', 'fit'],
  ['avia', 'fit'],
  ['kaufland', 'square'],
  ['edeka', 'square'],
]);

// Nur bei diesen Marken suchen wir auch im Freitext, falls im Katalog
// kein Eintrag passt. Kurze Namen wie „team“ wären zu mehrdeutig.
const inText = [
  [/\baral\b/i, 'Aral'],
  [/\bshell\b/i, 'Shell'],
  [/\besso\b/i, 'Esso'],
  [/\bjet\b(?![\s-]*a[\s-]*1\b)/i, 'JET'],
  [/\bavia\b/i, 'AVIA'],
  [/\b(agip(?![ -]+ip\b)|eni)\b/i, 'Agip Eni'],
  [/\bomv\b/i, 'OMV'],
  [/\borlen\b/i, 'ORLEN'],
  [/^star\b(?![ -]+oil\b)/i, 'star'],
  [/\bhem\b/i, 'HEM'],
  [/\bwestfalen\b/i, 'Westfalen'],
  [/\btotal(energies)?\b(?![ -]+erg\b)/i, 'TotalEnergies'],
  [/\btamoil\b/i, 'Tamoil'],
  [/\bkaufland\b/i, 'Kaufland'],
  [/\bglobus\b/i, 'Globus'],
  [/\bv-markt\b/i, 'V-Markt'],
  [/\bedeka\b/i, 'EDEKA'],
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

function catalogName(text, country) {
  const key = brandKey(text);
  if (names.has(key)) return names.get(key);
  const site = key.replace(/^(?:sb[ -])?tankstelle\s+(?:am\s+)?/, '');
  if (country === 'AT' && /^pink(?:[ -]+tankstellen?\b|\s*[-(]|,)/.test(site)) return 'Pink';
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
  const match = catalogName(text, countryOf(station)) ?? inText.find(([pattern]) => pattern.test(text))?.[1];
  const file = logoFile(match, text, station);
  if (file) return { name: match, logo: `/brands/${file}.png`, shape: padding.get(file) ?? '' };
  const name = match || tidy(text) || 'Tankstelle';
  return { name, initials: initialsOf(name) };
}

export function initialsOf(name) {
  const words = name.match(/[\p{L}\d]+/gu) ?? ['T'];
  const initials = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, words[0].length > 3 ? 2 : 3);
  return initials.toUpperCase();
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

export const streetOf = (s) => [tidy(s.street), String(s.houseNumber ?? '').trim()].filter(Boolean).join(' ');
export const cityOf = (s) =>
  [s.postCode && String(s.postCode).padStart(s.country === 'AT' ? 4 : 5, '0'), tidy(s.place)].filter(Boolean).join(' ');
