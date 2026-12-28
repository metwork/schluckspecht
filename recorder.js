// Schreibt die Preise mit, denn Tankerkönig liefert keine alten: jede Antwort,
// die ohnehin hereinkommt, und regelmäßig die Gegenden, in denen gesucht wird.
import { DatabaseSync } from 'node:sqlite';
import { distanceKm } from './public/stations.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const KEEP = 366 * DAY;
// Kam länger keine Antwort, ist die Zeit dazwischen eine Lücke im Verlauf.
const GAP = 60 * MINUTE;

// Eine Gegend ist so groß wie die weiteste Umkreissuche bei Tankerkönig. Sie
// kostet eine Anfrage je Abfrage, egal wie viele Tankstellen darin liegen.
export const REACH = 25;
const INTERVAL = 15 * MINUTE;
const MAX_AREAS = 5;
const FORGET = 90 * DAY;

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
    CREATE TABLE IF NOT EXISTS areas (
      lat REAL, lng REAL, days INTEGER, used INTEGER, asked INTEGER,
      PRIMARY KEY (lat, lng)
    ) WITHOUT ROWID;
  `);
  const find = db.prepare('SELECT * FROM latest WHERE station = ?');
  const extend = db.prepare('UPDATE latest SET until = ? WHERE station = ?');
  const finish = db.prepare(
    'INSERT OR REPLACE INTO earlier SELECT station, since, ?, e5, e10, diesel FROM latest WHERE station = ?',
  );
  const begin = db.prepare('INSERT OR REPLACE INTO latest VALUES (?, ?, ?, ?, ?, ?)');
  let cleaned = 0;

  function record(stations) {
    const time = now();
    db.exec('BEGIN');
    try {
      for (const { id, e5, e10, diesel } of stations) {
        if (e5 == null && e10 == null && diesel == null) continue;
        const last = find.get(id);
        const seamless = last && time - last.until <= GAP;
        if (seamless && last.e5 === e5 && last.e10 === e10 && last.diesel === diesel) {
          extend.run(time, id);
          continue;
        }
        if (last) finish.run(seamless ? time : last.until, id);
        begin.run(id, time, time, e5, e10, diesel);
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

  // Merkt sich, wo gesucht wird, auf rund einen Kilometer genau. Liegt die Suche
  // in einer bekannten Gegend, zählt sie für diese. Bei einem großen Umkreis darf
  // am Rand etwas fehlen, sonst wäre jeder Standort eine neue Gegend.
  function watch(place, radius) {
    const time = now();
    const known = db
      .prepare('SELECT * FROM areas ORDER BY days DESC, used DESC')
      .all()
      .find((area) => distanceKm(area, place) <= Math.max(REACH - radius, 5));
    if (!known) {
      const [lat, lng] = [place.lat, place.lng].map((value) => Number(value.toFixed(2)));
      db.prepare('INSERT INTO areas VALUES (?, ?, 1, ?, 0)').run(lat, lng, time);
    } else if (Math.floor(known.used / DAY) < Math.floor(time / DAY)) {
      db.prepare('UPDATE areas SET days = days + 1, used = ? WHERE lat = ? AND lng = ?').run(time, known.lat, known.lng);
    }
  }

  // Die nächste Gegend, deren Preise fällig sind. Wo an den meisten Tagen gesucht
  // wurde, hat Vorrang, damit eine Reise nicht den Verlauf zu Hause unterbricht.
  function due() {
    const time = now();
    if (time - cleaned > DAY) {
      cleaned = time;
      db.prepare('DELETE FROM earlier WHERE until < ?').run(time - KEEP);
      db.prepare('DELETE FROM latest WHERE until < ?').run(time - KEEP);
      db.prepare('DELETE FROM areas WHERE used < ?').run(time - FORGET);
    }
    const area = db
      .prepare(
        `SELECT lat, lng FROM (SELECT * FROM areas ORDER BY days DESC, used DESC LIMIT ${MAX_AREAS})
         WHERE asked <= ? ORDER BY asked LIMIT 1`,
      )
      .get(time - INTERVAL);
    if (area) db.prepare('UPDATE areas SET asked = ? WHERE lat = ? AND lng = ?').run(time, area.lat, area.lng);
    return area;
  }

  return { record, read, watch, due, close: () => db.close() };
}
