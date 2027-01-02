import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addressLabel, currentPosition, HERE, LAST_SEEN, MAP_START, moved, restoreLocation } from '../public/position.js';

const city = { name: 'Bamberg', lat: 49.9, lng: 10.9 };

test('ein Kartenpunkt erhält eine Hausnummer auch ohne GPS, eine ungenaue Ortung nur die Straße', () => {
  const address = { street: 'Blumenstraße', houseNumber: '12a' };
  const pin = { ...city, pinned: true };
  assert.equal(addressLabel(address, pin, null), 'Blumenstraße 12a');
  assert.equal(addressLabel({ street: 'Hauptstraße' }, pin, null), 'Hauptstraße');
  assert.equal(addressLabel(null, pin, null), '');
  assert.equal(addressLabel(address, city, null), '');
  assert.equal(addressLabel(address, city, { accuracy: 50 }), 'Blumenstraße 12a');
  assert.equal(addressLabel(address, city, { accuracy: 51 }), 'Blumenstraße');
  assert.equal(addressLabel(address, city, { accuracy: null }), 'Blumenstraße');
});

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

test('eine neue Messung verlangt hohe Genauigkeit und liefert die Unsicherheit in Metern', async () => {
  const coords = { latitude: 49.452123, longitude: 11.076789, accuracy: 7.6 };
  const geolocation = {
    getCurrentPosition(resolve, reject, options) {
      assert.equal(options.enableHighAccuracy, true);
      assert.equal(options.maximumAge, 0);
      assert.ok(options.timeout > 0);
      resolve({ coords });
    },
  };
  const browser = { isSecureContext: true, navigator: { geolocation } };
  assert.deepEqual(await currentPosition(browser), { lat: coords.latitude, lng: coords.longitude, accuracy: 8 });
  coords.accuracy = NaN;
  assert.equal((await currentPosition(browser)).accuracy, null);
});

test('eine gesperrte oder fehlgeschlagene Messung liefert keine alte Genauigkeit', async () => {
  const geolocation = { getCurrentPosition: (resolve, reject) => reject({ code: 1 }) };
  const browser = { isSecureContext: true, navigator: { geolocation } };
  await assert.rejects(currentPosition(browser), /gesperrt/);
  geolocation.getCurrentPosition = (resolve, reject) => reject({ code: 3 });
  await assert.rejects(currentPosition(browser), /nicht bestimmen/);
  await assert.rejects(currentPosition({ ...browser, isSecureContext: false }), /HTTPS/);
});

test('ab zehn Metern wird der Startpunkt für die Fahrt aktualisiert', () => {
  assert.equal(moved(city, { ...city, lat: city.lat + 0.000089 }), false);
  assert.equal(moved(city, { ...city, lat: city.lat + 0.000091 }), true);
});

test('der manuell gesetzte Start wird als fester Ort wiederhergestellt', () => {
  const place = { name: MAP_START, lat: 49.45123, lng: 11.07123, pinned: true };
  assert.deepEqual(restoreLocation({ place }), { place, followLocation: false });
});
