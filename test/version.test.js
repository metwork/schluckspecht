import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fingerprint } from '../public/version.js';
import { currentFingerprint, nextVersion } from '../scripts/build.js';

test('die Version gehört zum Programm, wie es ist', () => {
  assert.equal(currentFingerprint(), fingerprint, 'Das Programm hat sich geändert, eine neue Version vergibt „npm run build“.');
});

test('die Version ist der Tag der letzten Änderung, ab der zweiten mit Nummer', () => {
  assert.equal(nextVersion('2026.12.28-3', '2026.12.29'), '2026.12.29');
  assert.equal(nextVersion('2026.12.29', '2026.12.29'), '2026.12.29-2');
  assert.equal(nextVersion('2026.12.29-9', '2026.12.29'), '2026.12.29-10');
});
