import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { brandOf } from '../../public/stations.js';
import { targets } from './targets.js';

const root = resolve(import.meta.dirname, '../..');
const output = join(root, 'data/logo-check');
const { values } = parseArgs({ options: {
  fetch: { type: 'boolean' },
  only: { type: 'string' },
  limit: { type: 'string' },
} });
const limit = Number(values.limit ?? targets.length);
if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('--limit erwartet eine positive ganze Zahl.');
if (values.only && !targets.some(row => row.id === values.only)) throw new Error('Unbekannte Kennung für --only.');

// Auch bei einem späteren Lauf keine schon eingebauten Logos erneut abrufen.
const rows = targets.filter(row => !row.country.split('/').some(country => brandOf({ brand: row.name, country }).logo) &&
  !existsSync(join(root, 'public/brands', row.id + '.png')));
for (const row of rows) {
  const metadata = join(output, row.id + '.json');
  if (existsSync(metadata)) {
    const saved = JSON.parse(readFileSync(metadata, 'utf8'));
    if (saved.query !== row.query) continue;
    if (saved.note) row.note = saved.note;
    else if (existsSync(join(output, row.id + '.png'))) row.image = saved;
  }
}
const todo = rows.filter(row => !row.image && (!values.only || row.id === values.only)).slice(0, limit);
console.log(rows.length, 'offene Marken,', todo.length, 'ausgewählte Abfragen.');
if (!values.fetch) {
  for (const { id, country, type, query } of todo) console.log(id, country, type, query);
  console.log('Vorschau ohne API-Aufrufe. Zum Abrufen --fetch ergänzen.');
} else if (todo.length) {
  const env = join(root, '.env');
  if (existsSync(env)) process.loadEnvFile(env);
  const key = process.env.LOGO_DEV_SECRET_KEY?.trim();
  if (!/^sk_\S+$/.test(key ?? '')) {
    console.error('LOGO_DEV_SECRET_KEY fehlt oder ist kein Secret Key (sk_…).');
    process.exit(1);
  }
  const { getLogo } = await import('./api.js');
  mkdirSync(output, { recursive: true });
  for (const row of todo) {
    // Fremde Fehlermeldungen können temporäre URLs enthalten.
    const result = await getLogo(row, key).catch(() => ({ error: 'Netzwerk- oder Antwortfehler' }));
    if (result.png) {
      row.image = { query: row.query, source: result.source, warnings: result.warnings, bytes: result.png.length };
      writeFileSync(join(output, row.id + '.png'), result.png);
    }
    row.note = result.error ?? result.note;
    const saved = row.image ?? { query: row.query, note: row.note };
    writeFileSync(join(output, row.id + '.json'), JSON.stringify(saved, null, 2));
    console.log(row.id, row.note ?? 'Vorlage gespeichert');
    if (result.error) process.exitCode = 1;
    if (result.stop) break;
  }
}

if (existsSync(output)) {
  const { report } = await import('./report.js');
  // Die Suche nach Namen liefert gelegentlich dasselbe Logo für mehrere Anbieter.
  const groups = new Map();
  for (const row of rows.filter(row => row.image)) {
    const png = readFileSync(join(output, row.id + '.png'), 'base64');
    if (!groups.has(png)) groups.set(png, []);
    groups.get(png).push(row);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (const row of group) {
      const others = group.filter(other => other !== row).map(other => other.id);
      row.image.warnings.push('Dasselbe Bild auch bei ' + others.join(', '));
    }
  }
  const file = join(output, 'index.html');
  writeFileSync(file, report(rows));
  console.log('Sichtprüfung', file);
}
