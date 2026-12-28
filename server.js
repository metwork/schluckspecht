import { existsSync } from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';

const envFile = path.join(import.meta.dirname, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const apiKey = (process.env.TANKERKOENIG_API_KEY ?? '').trim();
const password = process.env.APP_PASSWORD ?? '';
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';

createApp({ apiKey, password }).listen(port, host, () => {
  console.log(`Schluckspecht läuft auf http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
  if (!apiKey) console.log('Kein TANKERKOENIG_API_KEY gesetzt: Es werden erfundene Beispieldaten angezeigt.');
  if (!password) console.log('Kein APP_PASSWORD gesetzt: Die App ist ohne Anmeldung erreichbar.');
});

// Als erster Prozess im Container beendet sich Node sonst nicht von selbst.
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));
