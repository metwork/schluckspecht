// Vergibt nach einer Änderung am Programm eine neue Version: den heutigen Tag, ab der
// zweiten Änderung am selben Tag mit laufender Nummer. Ob sich seit der letzten etwas
// geändert hat, zeigt der Fingerabdruck der Dateien.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fingerprint, version } from '../public/version.js';

const ROOT = path.join(import.meta.dirname, '..');
const FILE = 'public/version.js';
// Was in den Container kommt, siehe .dockerignore
const PROGRAM = /\.(css|html|js|json|png|svg|txt|webmanifest)$/;

const read = (file) => readFileSync(path.join(ROOT, file), 'latin1');

export function currentFingerprint() {
  const inPublic = readdirSync(path.join(ROOT, 'public'), { recursive: true });
  const files = [...readdirSync(ROOT), ...inPublic.map((name) => `public/${name.replaceAll('\\', '/')}`)];
  const hash = createHash('sha256');
  for (const file of files.filter((name) => PROGRAM.test(name) && name !== FILE).sort()) {
    // Unter Windows kann Git die Zeilenenden umwandeln, das ist keine Änderung.
    hash.update(file).update(read(file).replaceAll('\r\n', '\n'));
  }
  return hash.digest('hex').slice(0, 12);
}

export function nextVersion(last, today) {
  const [day, number = 1] = last.split('-');
  return day === today ? `${day}-${Number(number) + 1}` : today;
}

// Die Tests brauchen nur die Funktionen.
if (realpathSync(process.argv[1]) === import.meta.filename) {
  const current = currentFingerprint();
  if (current === fingerprint) {
    console.log(`Keine Änderung, es bleibt bei Version ${version}.`);
  } else {
    const today = new Date().toLocaleDateString('sv', { timeZone: 'Europe/Berlin' }).replaceAll('-', '.');
    const next = nextVersion(version, today);
    const text = read(FILE).replace(`'${version}'`, `'${next}'`).replace(`'${fingerprint}'`, `'${current}'`);
    writeFileSync(path.join(ROOT, FILE), text, 'latin1');
    console.log(`Neue Version ${next}`);
  }
}
