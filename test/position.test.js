import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HERE, LAST_SEEN, restoreLocation } from '../public/position.js';

const city = { name: 'Bamberg', lat: 49.9, lng: 10.9 };

test('beim ersten Besuch und bei unbrauchbaren Koordinaten startet die Standortsuche', () => {
  for (const settings of [{}, { place: null }, { place: { name: 'Ort', lat: null }, followLocation: false }]) {
    const { place, followLocation } = restoreLocation(settings);
    assert.equal(followLocation, true);
    assert.equal(place.name, 'Nürnberg');
  }
});

test('frühere Suchen, gemerkte Orte und Kartenausschnitte bleiben ohne GPS erhalten', () => {
  for (const name of ['Bamberg', 'Zuhause', 'Kartenausschnitt']) {
    const place = { ...city, name };
    assert.deepEqual(restoreLocation({ place }), { place, followLocation: false });
  }
});

test('alte GPS-Einstellungen und der letzte Standort bei fehlender Freigabe lösen eine neue Ortung aus', () => {
  for (const name of [HERE, LAST_SEEN]) {
    const place = { ...city, name };
    assert.deepEqual(restoreLocation({ place }), { place, followLocation: true });
  }
});

test('die gespeicherte Wahl hat Vorrang vor dem Namen des Orts', () => {
  assert.equal(restoreLocation({ place: { ...city, name: HERE }, followLocation: false }).followLocation, false);
  assert.equal(restoreLocation({ place: city, followLocation: true }).followLocation, true);
});
