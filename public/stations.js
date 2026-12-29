// Rechnen und Benennen rund um Tankstellen, ohne Zugriff auf die Seite.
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
const BRANDS = [
  [/\baral\b/i, 'Aral', 'aral', 'fit'],
  [/\bshell\b/i, 'Shell', 'shell', 'fit'],
  [/\besso\b/i, 'Esso', 'esso'],
  [/\bjet\b/i, 'JET', 'jet'],
  [/\bavia\b/i, 'AVIA', 'avia', 'fit'],
  [/\b(agip|eni)\b/i, 'Agip Eni', 'eni'],
  [/\bomv\b/i, 'OMV', 'omv'],
  [/\borlen\b/i, 'ORLEN', 'orlen'],
  [/^star\b/i, 'star', 'star'],
  [/\bhem\b/i, 'HEM', 'hem'],
  [/\bwestfalen\b/i, 'Westfalen', 'westfalen'],
  [/\btotal(energies)?\b/i, 'TotalEnergies', 'totalenergies'],
  [/\btamoil\b/i, 'Tamoil', 'tamoil', 'fit'],
  [/\bkaufland\b/i, 'Kaufland', 'kaufland', 'square'],
  [/\bglobus\b/i, 'Globus', 'globus', 'square'],
  [/\bv-markt\b/i, 'V-Markt', 'v-markt', 'square'],
  [/\bedeka\b/i, 'EDEKA', 'edeka', 'square'],
];

// Steht statt einer Marke nur so etwas da, hilft der Name weiter.
const NO_BRAND = /^((freie )?tankstelle|sonstige)?$/i;

export function brandOf(station) {
  const brand = (station.brand ?? '').trim();
  const text = (NO_BRAND.test(brand) && station.name?.trim()) || brand;
  const known = BRANDS.find(([pattern]) => pattern.test(text));
  if (known) return { name: known[1], logo: `/brands/${known[2]}.png`, shape: known[3] ?? '' };
  const name = tidy(text) || 'Tankstelle';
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
