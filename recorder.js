// Schreibt die Preise mit, denn Tankerkönig liefert keine alten: jede Antwort,
// die ohnehin hereinkommt, und regelmäßig die Umgebung der gemerkten Orte.
import { DatabaseSync } from 'node:sqlite';
import { MAX_PLACES } from './public/stations.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const KEEP = 366 * DAY;
// Kam länger keine Antwort, ist die Zeit dazwischen eine Lücke im Verlauf.
const GAP = 60 * MINUTE;

// So oft ist ein gemerkter Ort an der Reihe, und so lange bleibt er bekannt,
// wenn ihn kein Gerät mehr meldet.
const INTERVAL = 15 * MINUTE;
const FORGET = 90 * DAY;

// Genauer als auf rund einen Kilometer muss der Server einen Ort nicht kennen.
const rounded = ({ lat, lng }) => [lat, lng].map((value) => Number(value.toFixed(2)));

export function createRecorder(file, now = Date.now) {
  const db = new DatabaseSync(file);
  // `latest` hält je Tankstelle den laufenden Zeitraum, `earlier` alle beendeten.
  // So ändert eine Abfrage ohne neue Preise nur wenige Seiten der Datei.
  db.exec(`
    PRAGMA temp_store = MEMORY; -- Der Container darf nur in seinen Datenordner schreiben.
    CREATE TABLE IF NOT EXISTS latest (
      station TEXT PRIMARY KEY, since INTEGER, until INTEGER, e5 REAL, e10 REAL, diesel REAL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS earlier (
      station TEXT, since INTEGER, until INTEGER, e5 REAL, e10 REAL, diesel REAL,
      PRIMARY KEY (station, since)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS places (
      lat REAL, lng REAL, used INTEGER, asked INTEGER,
      PRIMARY KEY (lat, lng)
    ) WITHOUT ROWID;
    DROP TABLE IF EXISTS areas; -- Am 28.12.2026 richtete es sich noch nach den Suchen.
  `);
  // Bestehende deutsche Verläufe behalten. Super 95 ist weder E5 noch E10.
  for (const table of ['latest', 'earlier']) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((column) => column.name === 'super95')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN super95 REAL`);
    }
  }
  const find = db.prepare('SELECT * FROM latest WHERE station = ?');
  const extend = db.prepare('UPDATE latest SET until = ? WHERE station = ?');
  const finish = db.prepare(
    'INSERT OR REPLACE INTO earlier SELECT station, since, ?, e5, e10, diesel, super95 FROM latest WHERE station = ?',
  );
  const begin = db.prepare('INSERT OR REPLACE INTO latest VALUES (?, ?, ?, ?, ?, ?, ?)');
  let cleaned = 0;

  function record(stations) {
    const time = now();
    db.exec('BEGIN');
    try {
      for (const { id, e5, e10, diesel, super95 = null } of stations) {
        const empty = e5 == null && e10 == null && diesel == null && super95 == null;
        // In Österreich können die Preise bei geöffneter Station aus der Auswahl
        // fallen. Dann beginnt eine Lücke, auch wenn beide Sorten fehlen.
        if (empty && !id.startsWith('at-')) continue;
        const last = find.get(id);
        if (empty && !last) continue;
        const seamless = last && time - last.until <= GAP;
        if (seamless && last.e5 === e5 && last.e10 === e10 && last.diesel === diesel && last.super95 === super95) {
          extend.run(time, id);
          continue;
        }
        if (last) finish.run(seamless ? time : last.until, id);
        begin.run(id, time, time, e5, e10, diesel, super95);
      }
      db.exec('COMMIT');
    } catch (error) {
      // Bei voller Platte hat SQLite schon von sich aus abgebrochen.
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }

  // Der Verlauf einer Sorte ab `from` als Liste von [von, bis, Preis].
  function read(station, fuel, from) {
    const rows = db
      .prepare(
        `SELECT since, until, ${fuel} AS price FROM earlier WHERE station = :station AND until >= :from
         UNION ALL SELECT since, until, ${fuel} FROM latest WHERE station = :station AND until >= :from
         ORDER BY since`,
      )
      .all({ station, from });
    const periods = [];
    for (const { since, until, price } of rows) {
      const last = periods.at(-1);
      if (price == null) continue;
      // Hier hat sich nur eine andere Sorte geändert.
      if (last?.[1] === since && last[2] === price) last[1] = until;
      else periods.push([since, until, price]);
    }
    return periods;
  }

  // Jedes Gerät meldet seine gemerkten Orte immer wieder, `used` ist das letzte Mal.
  // Sind es zu viele, bleiben die zuletzt gemeldeten.
  function watch(place) {
    db.prepare('INSERT INTO places VALUES (?, ?, ?, 0) ON CONFLICT DO UPDATE SET used = excluded.used').run(...rounded(place), now());
    db.exec(`DELETE FROM places WHERE (lat, lng) NOT IN (SELECT lat, lng FROM places ORDER BY used DESC LIMIT ${MAX_PLACES})`);
  }

  function unwatch(place) {
    db.prepare('DELETE FROM places WHERE lat = ? AND lng = ?').run(...rounded(place));
  }

  // Der nächste Ort, dessen Preise fällig sind
  function due() {
    const time = now();
    if (time - cleaned > DAY) {
      cleaned = time;
      db.prepare('DELETE FROM earlier WHERE until < ?').run(time - KEEP);
      db.prepare('DELETE FROM latest WHERE until < ?').run(time - KEEP);
      db.prepare('DELETE FROM places WHERE used < ?').run(time - FORGET);
    }
    const place = db.prepare('SELECT lat, lng FROM places WHERE asked <= ? ORDER BY asked LIMIT 1').get(time - INTERVAL);
    if (place) db.prepare('UPDATE places SET asked = ? WHERE lat = ? AND lng = ?').run(time, place.lat, place.lng);
    return place;
  }

  return { record, read, watch, unwatch, due, close: () => db.close() };
}
