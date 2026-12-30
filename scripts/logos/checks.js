import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { BRAND_NAMES } from '../../public/brand-names.js';
import { getLogo } from './api.js';
import { prepareLogo } from './image.js';
import { report } from './report.js';
import { targets } from './targets.js';

const key = 'sk_test';
const target = targets.find(row => row.id === 'tankpool24');
const logo = readFileSync(new URL('../../public/brands/markant.png', import.meta.url));
const source = { width: 192, height: 192, is_vector: false };
const download = 'https://img.logo.dev/assets/short-lived';
const ready = (url = download) => Response.json({ data: { status: 'ready', kind: 'logo', source, url } });

test('Jede Abfrage gehört zum Katalog und hat einen eigenen sicheren Dateinamen', () => {
  const names = new Set(BRAND_NAMES.map(([name]) => name));
  assert.equal(new Set(targets.map(row => row.id)).size, targets.length);
  for (const { id, name, query } of targets) {
    assert.match(id, /^[a-z0-9-]+$/);
    assert.ok(names.has(name), name);
    assert.ok(query.trim());
  }
});

test('Nur die API erhält das Secret. Das PNG passt in den Logokreis.', async () => {
  let calls = 0;
  const result = await getLogo(target, key, async (url, options) => {
    assert.equal(options.redirect, 'error');
    if (++calls === 1) {
      assert.equal(url.href, 'https://api.logo.dev/v2/brands/logo?domain=tankpool24.eu');
      assert.equal(options.headers.Authorization, 'Bearer ' + key);
      return ready();
    }
    assert.equal(url.origin + url.pathname, download);
    assert.equal(url.searchParams.get('format'), 'png');
    assert.equal(options.headers, undefined);
    return new Response(logo, { headers: { 'Content-Type': 'image/png' } });
  });
  assert.equal(calls, 2);
  assert.ok(result.png.length <= 10240);
  const { width, height, format } = await sharp(result.png).metadata();
  assert.deepEqual([width, height, format], [192, 192, 'png']);
  const html = report([{ ...target, image: { ...result, bytes: result.png.length } }]);
  assert.match(html, /width="42"/);
  assert.match(html, /width="22"/);
  assert.ok(!html.includes(key) && !html.includes('short-lived'));
});

test('Ein Größenparameter rettet kein zu kleines Original. Leere Bilder fallen durch.', async () => {
  await assert.rejects(prepareLogo(logo, { ...source, width: 64, height: 64 }), /128/);
  const empty = await sharp({ create: { width: 256, height: 256, channels: 4, background: '#ffffff00' } }).png().toBuffer();
  await assert.rejects(prepareLogo(empty, source), /kein Motiv/);
  await assert.rejects(prepareLogo(Buffer.from('kein PNG'), source));
  const result = await prepareLogo(logo, { ...source, width: 12, height: 12, is_vector: true });
  assert.ok(result.png);
});

test('Helle Motive mit wenig Kontrast in der kleinen Ansicht werden markiert', async () => {
  const pale = await sharp({ create: { width: 192, height: 192, channels: 3, background: '#dedede' } }).png().toBuffer();
  const result = await prepareLogo(pale, source);
  assert.ok(result.warnings.includes('Bei 22 px kaum sichtbar'));
});

test('Unerwartete Download-Adressen und HTML statt PNG werden nicht übernommen', async () => {
  const response = await getLogo(target, key, async () => ready('https://img.logo.dev.example/assets/bad'));
  assert.match(response.error, /Download-Adresse/);
  const invalid = await getLogo(target, key, async url => url.hostname === 'api.logo.dev' ? ready() : new Response('<html>'));
  assert.match(invalid.error, /Download fehlgeschlagen/);
});

test('Anfragen nach Namen, ausstehende Indexierung, fehlende Bilder und Guthaben', async () => {
  const row = targets.find(t => t.name === 'B+');
  for (const status of [202, 404, 401, 402, 403]) {
    const result = await getLogo(row, key, async url => {
      assert.equal(url.searchParams.get('name'), 'B+ Carburanti');
      return new Response(null, { status });
    });
    if ([202, 404].includes(status)) assert.ok(result.note);
    else assert.ok(result.stop);
    assert.equal(result.png, undefined);
  }
});

test('Bei einer Drosselung die Wartezeit beachten und höchstens einmal wiederholen', async () => {
  let calls = 0;
  const waits = [];
  const result = await getLogo(target, key, async () => {
    calls++;
    return new Response(null, { status: 429, headers: { 'Retry-After': '4' } });
  }, delay => waits.push(delay));
  assert.deepEqual(waits, [4000]);
  assert.equal(calls, 2);
  assert.ok(result.stop);
});
