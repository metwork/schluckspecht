import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';
import { createSites } from './austrian-sites.js';
import { createRecorder } from './recorder.js';

const envFile = path.join(import.meta.dirname, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const apiKey = (process.env.TANKERKOENIG_API_KEY ?? '').trim();
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const dataDir = process.env.DATA_DIR || path.join(import.meta.dirname, 'data');

function openRecorder() {
  try {
    mkdirSync(dataDir, { recursive: true });
    return createRecorder(path.join(dataDir, 'preise.sqlite'));
  } catch (error) {
    console.error(`Kein Preisverlauf, der Ordner ${dataDir} ist nicht nutzbar: ${error.message}`);
  }
}

// Österreich liefert auch ohne deutschen API-Schlüssel echte Preise.
createApp({ apiKey, recorder: openRecorder(), sites: createSites(dataDir) }).listen(port, host, () => {
  console.log(`Schluckspecht läuft auf http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
  if (!apiKey) console.log('Kein TANKERKOENIG_API_KEY gesetzt. In Deutschland laufen Beispieldaten, in Österreich echte Preise.');
});

// Als erster Prozess im Container beendet sich Node sonst nicht von selbst.
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));
