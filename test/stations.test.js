import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BRAND_NAMES } from '../public/brand-names.js';
import { asOf, brandOf, cents, cityOf, comparePrices, sortStations, streetOf, tidy } from '../public/stations.js';

const station = (id, e5, distance, isOpen = true) => ({ id, e5, distance, isOpen });
const ids = (stations) => stations.map((s) => s.id).join(' ');

test('Preisvergleich zählt nur geöffnete Tankstellen mit Preis', () => {
  const stations = [
    station('weit', 1.749, 8),
    station('nah', 1.749, 2),
    station('mittel', 1.799, 1),
    station('teuer', 1.859, 1),
    station('zu', 1.609, 1, false),
    station('ohne', null, 1),
  ];
  const { best, average, level } = comparePrices(stations, 'e5');
  assert.equal(best.id, 'nah');
  assert.equal(average.toFixed(3), '1.789');
  assert.deepEqual(stations.map(level), ['cheap', 'cheap', '', 'dear', '', '']);
});

test('ein Cent mehr macht noch keine teure Tankstelle', () => {
  const stations = [station('a', 1.749, 1), station('b', 1.759, 1)];
  assert.deepEqual(stations.map(comparePrices(stations, 'e5').level), ['cheap', 'cheap']);
});

test('ohne geöffnete Tankstelle gibt es keine günstigste', () => {
  assert.equal(comparePrices([station('zu', 1.7, 1, false)], 'e5').best, null);
  assert.equal(comparePrices([], 'e5').best, null);
});

test('Sortierung: nach Preis stehen geschlossene hinten, nach Entfernung nicht', () => {
  const stations = [station('zu', 1.6, 1, false), station('ohne', null, 2), station('b', 1.8, 3), station('a', 1.7, 4)];
  assert.equal(ids(sortStations(stations, 'e5', 'price')), 'a b ohne zu');
  assert.equal(ids(sortStations(stations, 'e5', 'distance')), 'zu ohne b a');
});

test('bekannte Marken haben ein Logo, das es auch gibt', () => {
  const names = {
    ARAL: 'Aral', 'Shell Express': 'Shell', ESSO: 'Esso', JET: 'JET', Avia: 'AVIA', AGIP: 'Agip Eni', ENI: 'Agip Eni', OMV: 'OMV',
    ORLEN: 'ORLEN', STAR: 'star', Hem: 'HEM', Westfalen: 'Westfalen', TotalEnergies: 'TotalEnergies', TOTAL: 'TotalEnergies',
    Tamoil: 'Tamoil', Kaufland: 'Kaufland', GLOBUS: 'Globus', 'V-Markt': 'V-Markt', Edeka: 'EDEKA',
  };
  for (const [brand, name] of Object.entries(names)) {
    const found = brandOf({ brand });
    assert.equal(found.name, name);
    assert.ok(existsSync(new URL(`../public${found.logo}`, import.meta.url)), brand);
  }
});

test('Jede Schreibweise im Markenkatalog führt eindeutig zum Anzeigenamen und einem verfügbaren Bild oder Kürzel', () => {
  const seen = new Set();
  for (const [name, ...variants] of BRAND_NAMES) {
    const expected = brandOf({ brand: name });
    assert.equal(expected.name, name);
    if (expected.logo) assert.ok(existsSync(new URL('../public' + expected.logo, import.meta.url)), name);
    else assert.match(expected.initials, /^[\p{L}\d]{1,3}$/u, name);
    for (const spelling of [name, ...variants]) {
      const key = spelling.toLowerCase();
      assert.ok(!seen.has(key), 'Doppelter Eintrag ' + spelling);
      seen.add(key);
      assert.deepEqual(brandOf({ brand: ' ' + key + ' ' }), expected, spelling);
    }
  }
});

const moordorf = { country: 'DE', brand: 'Tankpoint', postCode: 26624, street: 'Auricher Str.', houseNumber: '100' };
const logoFiles = new Set([brandOf(moordorf).logo]);
for (const country of ['DE', 'AT', 'IT']) {
  for (const brand of BRAND_NAMES.flat()) {
    const { logo } = brandOf({ brand, country });
    if (logo) logoFiles.add(logo);
  }
}

test('Alle Logos sind zugeordnet und neue PNGs haben 192 × 192 Pixel und höchstens 10 KiB', () => {
  const dir = new URL('../public/brands/', import.meta.url);
  const files = readdirSync(dir).filter((file) => file.endsWith('.png'));
  assert.deepEqual([...logoFiles].sort(), files.map((file) => '/brands/' + file).sort());
  const legacy = new Set(['aral', 'avia', 'edeka', 'eni', 'esso', 'hem', 'jet', 'kaufland',
    'omv', 'orlen', 'shell', 'star', 'totalenergies', 'westfalen']);
  for (const file of files) {
    if (legacy.has(file.slice(0, -4))) continue;
    const png = readFileSync(new URL(file, dir));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', file);
    assert.equal(png.readUInt32BE(16), 192, file);
    assert.equal(png.readUInt32BE(20), 192, file);
    assert.ok(png.length <= 10 * 1024, file);
  }
});

test('Alle Bilder in den Bildnachweisen gehören zu den lokal eingebundenen Logos', () => {
  const html = readFileSync(new URL('../public/logos.html', import.meta.url), 'utf8');
  const images = [...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)];
  assert.ok(images.length);
  for (const [, src] of images) assert.ok(logoFiles.has(src), src);
});

test('Marken werden auch mit Betreiber, Ortszusatz und abweichender Schreibweise erkannt', () => {
  for (const [brand, expected, file] of [
    ['OIL! (Automatenstation)', 'OIL!', 'oil'], ['SUPOL Tank', 'Supol', 'supol'], ['bft Huber', 'bft', 'bft'],
    ['Raiffeisen-Tankstelle Detmold', 'Raiffeisen', 'raiffeisen'], ['Tankstelle Hoyer', 'Hoyer', 'hoyer'], ['Q 1', 'Q1', 'q1'],
    ['SB-TANK', 'SB Tank', 'sb-tank'], ['ED-Tankstelle', 'ED', 'ed'], ['Tankpool 24', 'tankpool24', 'tankpool24'],
    ['AS24', 'AS 24', 'as-24'], ['VR PLUS', 'VR PLUS Energie', 'vr-plus-energie'],
    ['Petrolgamma', 'Petrol Gamma', 'petrol-gamma'], ['bpetrol', 'B-Petrol', 'b-petrol'],
    ['BP Troppacher', 'BP', 'bp'], ['PITTL - Diesel Hi-Tech', 'PITTL'], ['AVANTI - Rum Siemensstraße 1', 'Avanti', 'avanti'],
    ['Unser Lagerhaus', 'Lagerhaus'], ['Lagerhaus Genol Altenberg', 'GENOL', 'genol'], ['TURMOEL Quick', 'Turmöl', 'turmoel'],
    ['HOFER DISKONT', 'HOFER Diskont', 'hofer-diskont'], ['DISK Tankstelle', 'DISK'], ['IQ Liefering Salzburg', 'iQ'],
    ['Api‑Ip', 'IP', 'ip'], ['Q8 Easy Milano', 'Q8 Easy'], ['DBCarburanti', 'DB Carburanti'], ['Dill’s', "Dill's", 'dills'],
    ['KEROPETROL', 'Keropetrol', 'keropetrol'], ['Vega Carburanti', 'Vega', 'vega'], ['Enilive & shop', 'Enilive'],
    ['Markant', 'Markant', 'markant'], ['Treibstoffparadies', 'Treibstoffparadies', 'treibstoffparadies'],
    ['Mr. Wash Autoservice AG', 'Mr. Wash', 'mr-wash'], ['RETITALIA', 'Retitalia', 'retitalia'],
  ]) {
    const result = brandOf({ brand });
    assert.equal(result.name, expected, brand);
    if (file) assert.equal(result.logo, `/brands/${file}.png`, brand);
    else assert.ok(result.initials && !result.logo, brand);
  }
  assert.equal(brandOf({ brand: 'Pompe Bianche', name: 'Q8' }).name, 'Q8');
  assert.equal(brandOf({ brand: 'Independent', name: 'Supol Tankstelle' }).logo, '/brands/supol.png');
  assert.equal(brandOf({ brand: 'Westpfahlen' }).logo, '/brands/westfalen.png');
});

test('Bei mehrdeutigen Marken zählen Land und regionaler Name', () => {
  const logo = (country, brand) => brandOf({ country, brand }).logo;
  assert.equal(logo('DE', 'Access Tankstelle'), '/brands/access.png');
  assert.equal(logo('IT', 'Access'), undefined);
  assert.equal(logo('IT', 'ACTON 1Q'), '/brands/acton1q.png');
  assert.equal(logo('IT', 'Acton'), '/brands/acton1q.png');
  assert.equal(logo('DE', 'Acton1Q'), undefined);
  assert.equal(logo('DE', 'ELAN-Tankstelle'), '/brands/elan.png');
  assert.equal(logo('IT', 'Elan'), undefined);
  assert.equal(logo('DE', 'BK-Tankstelle'), '/brands/bk.png');
  assert.equal(logo('DE', 'BK Benzin Kontor AG'), '/brands/bk.png');
  assert.equal(logo('AT', 'BK'), undefined);
  assert.equal(logo('AT', 'DISK'), '/brands/disk.png');
  assert.equal(logo('AT', 'Gutmann Disk Tankstelle'), '/brands/disk.png');
  assert.equal(logo('AT', 'Diskont Tankstelle'), undefined);
  assert.equal(logo('AT', 'HOFER Diskont'), '/brands/hofer-diskont.png');
  assert.equal(logo('AT', 'IQ'), '/brands/iq.png');
  assert.equal(logo('AT', 'iQ Tankstelle Mayrhofen'), '/brands/iq.png');
  assert.equal(logo('AT', 'IQOS'), undefined);
  assert.equal(logo('AT', 'PINK - so pink, so clever'), '/brands/pink.png');
  assert.equal(logo('AT', 'Pink'), '/brands/pink.png');
  assert.equal(logo('AT', 'pink Tankstelle Eferding'), '/brands/pink.png');
  assert.equal(logo('AT', 'PINK – Traun'), '/brands/pink.png');
  assert.equal(logo('AT', 'Pink Elephant'), undefined);
  assert.equal(logo('DE', 'Pink'), undefined);
  assert.equal(logo('DE', 'SB‑Tanken'), '/brands/sb-tank.png');
  assert.equal(logo('AT', 'SB Tank'), undefined);
  assert.equal(logo('DE', 'PM'), '/brands/pm-de.png');
  assert.equal(logo(undefined, 'PM Pfennings'), '/brands/pm-de.png');
  assert.equal(logo('IT', 'PM'), undefined);
  assert.equal(logo('IT', 'AP'), '/brands/ap-it.png');
  assert.equal(logo('AT', 'AP'), undefined);
  assert.equal(logo('DE', 'Sprint'), '/brands/sprint.png');
  assert.equal(logo('AT', 'Sprint'), undefined);
  assert.equal(logo('AT', 'Unser Lagerhaus Villach'), '/brands/lagerhaus.png');
  assert.equal(logo('AT', 'Lagerhaus'), undefined);
  assert.equal(logo('AT', 'Lagerhaus Genol Altenberg'), '/brands/genol.png');
});

test('Lokale Logos bleiben auf den passenden Standort oder Betreiber begrenzt', () => {
  const logo = (changes) => brandOf({ ...moordorf, ...changes }).logo;
  assert.equal(logo({}), '/brands/tankpoint-moordorf.png');
  assert.equal(logo({ brand: 'Freie Tankstelle', name: 'tankpoint Tankstelle', street: 'Auricher Straße', houseNumber: 100 }),
    '/brands/tankpoint-moordorf.png');
  assert.equal(logo({ brand: 'Tank Point', postCode: '26624', street: 'AURICHER STRASSE 100', houseNumber: '' }),
    '/brands/tankpoint-moordorf.png');
  assert.equal(logo({ brand: 'SCORE', houseNumber: '96' }), '/brands/score.png');
  for (const changes of [{ country: 'AT' }, { street: 'Andere Straße' }, { houseNumber: '96' }, { postCode: 26625 }]) {
    assert.equal(logo(changes), undefined);
  }
  assert.equal(brandOf({ brand: 'Tankpoint' }).logo, undefined);
  assert.equal(brandOf({ brand: 'Roth', name: 'Tankstelle Adolf ROTH GmbH' }).logo, '/brands/roth-energie.png');
  assert.equal(brandOf({ brand: 'Roth', name: 'ROTH Energie' }).logo, '/brands/roth-energie.png');
  assert.equal(brandOf({ brand: 'Roth', name: 'Roth Station' }).logo, undefined);
  assert.equal(brandOf({ country: 'AT', brand: 'Roth', name: 'Roth Energie' }).logo, undefined);
});

test('Ähnliche Namen bekommen kein fremdes Logo und kurze Marken verdrängen keine Stationsnamen', () => {
  for (const brand of [
    'Total Erg', 'Star Oil', 'Agip-Ip', 'Som/Omv', 'Jet A-1', 'AVGAS, MOGAS, JET A1',
    'Raiffeisen Westfalen', 'Q8 Easy', 'General Oil', 'Supolstadt', 'teamwork', 'BNC ex Retitalia',
  ]) {
    assert.equal(brandOf({ brand }).logo, undefined, brand);
  }
  for (const brand of ['', 'Freie Tankstelle', 'SB', 'SB-Tankstelle', 'SB Tankautomat']) {
    assert.equal(brandOf({ country: 'DE', brand, name: 'SB Tank' }).logo, undefined, brand);
  }
  for (const name of ['GO West', 'ED Müller', 'Oiland', 'BPunkt', 'Diskont', 'Oil Italia', 'Supolstadt']) {
    assert.equal(brandOf({ name }).name, name);
  }
  assert.equal(brandOf({ name: 'Q8 Easy' }).name, 'Q8 Easy');
  assert.equal(brandOf({ brand: 'Supol', name: 'Shell' }).name, 'Supol');
});

test('andere Tankstellen bekommen Name und Kürzel', () => {
  assert.deepEqual(brandOf({ brand: 'BC', name: 'BC Huber' }), { name: 'BC', initials: 'BC' });
  assert.deepEqual(brandOf({ brand: 'Lagerhaus' }), { name: 'Lagerhaus', initials: 'LA' });
  assert.deepEqual(brandOf({ brand: 'Freie Tankstelle', name: 'TANKHOF MÜLLER' }), { name: 'Tankhof Müller', initials: 'TM' });
  assert.deepEqual(brandOf({ brand: '', name: '' }), { name: 'Tankstelle', initials: 'TA' });
  // Avoid matching “Jettingen” to JET or “Startank” to star.
  assert.equal(brandOf({ brand: 'Startank' }).logo, undefined);
  assert.equal(brandOf({ brand: '', name: 'Tankstelle Jettingen' }).logo, undefined);
});

test('groß geschriebene Adressen werden lesbar', () => {
  assert.equal(tidy('ÄUßERE BAYREUTHER STR.'), 'Äußere Bayreuther Str.');
  assert.equal(tidy('ROTHENBURG  OB DER TAUBER'), 'Rothenburg ob der Tauber');
  assert.equal(tidy('B 8'), 'B 8');
  assert.equal(tidy(null), '');
  assert.equal(streetOf({ street: 'AM STADTPARK', houseNumber: ' 12 ' }), 'Am Stadtpark 12');
  assert.equal(streetOf({ street: '', houseNumber: null }), '');
  assert.equal(cityOf({ postCode: 1067, place: 'DRESDEN' }), '01067 Dresden');
  assert.equal(cityOf({ postCode: null, place: 'Beispielort' }), 'Beispielort');
});

test('Preisunterschiede in Cent', () => {
  assert.equal(cents(1.759 - 1.749), '1 ct');
  assert.equal(cents(0.005), '0,5 ct');
});

test('von wann Preise sind, an einem anderen Tag mit Datum', () => {
  const time = new Date(2026, 11, 29, 14, 32).getTime();
  assert.equal(asOf({ time, stale: false }, time + 60_000), 'Stand 14:32 Uhr');
  assert.equal(asOf({ time, stale: true }, time + 60_000), 'veraltet, von 14:32 Uhr');
  assert.equal(asOf({ time, stale: false }, new Date(2026, 11, 30, 0, 5).getTime()), 'Stand 29.12., 14:32 Uhr');
});
