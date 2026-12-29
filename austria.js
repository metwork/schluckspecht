// E-Control liefert je Sorte eine eigene Liste. Reihenfolge und Treffer können
// sich unterscheiden, und auch eine Tankstelle ohne Preis gehört auf die Karte.
const SEARCH = 'https://api.e-control.at/sprit/1.0/search/gas-stations/by-address';
const TYPES = { SUP: 'super95', DIE: 'diesel' };

function hours(entries) {
  const times = (entries ?? []).filter(({ label, from, to }) => label && from && to && from !== to);
  const wholeDay = new Set(times.map((h) => h.day)).size === 8 && times.every(
    ({ from, to }) => from === '00:00' && ['23:59', '24:00'].includes(to),
  );
  // Gleiche Zeiten an aufeinanderfolgenden Wochentagen zusammenfassen.
  // Feiertage und Tage mit mehreren Zeitfenstern bleiben einzeln stehen.
  const openingTimes = [];
  const days = ['MO', 'DI', 'MI', 'DO', 'FR', 'SA', 'SO'];
  for (let i = 0; i < times.length; i++) {
    const first = times[i];
    let text = first.label;
    while (i + 1 < times.length) {
      const current = times[i];
      const next = times[i + 1];
      const day = days.indexOf(current.day);
      if (day < 0 || day === 6 || days[day + 1] !== next.day ||
          next.from !== first.from || next.to !== first.to ||
          times[i - 1]?.day === current.day || times[i + 2]?.day === next.day) break;
      text = first.label.slice(0, 2) + '-' + next.label.slice(0, 2);
      i++;
    }
    openingTimes.push({ text, start: first.from, end: first.to });
  }
  return { wholeDay, openingTimes, overrides: [] };
}

function station(s) {
  const { address, postalCode, city, latitude, longitude } = s.location ?? {};
  if (!/^\d{1,20}$/.test(s.id) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return {
    id: 'at-' + s.id, country: 'AT',
    name: s.name, brand: s.name, street: address, houseNumber: '', postCode: postalCode, place: city,
    lat: latitude, lng: longitude,
    isOpen: typeof s.open === 'boolean' ? s.open : null,
    hours: hours(s.openingHours),
    e5: null, e10: null, super95: null, diesel: null,
  };
}

export async function fetchAustria({ lat, lng }, request, fuel) {
  const types = Object.keys(TYPES).filter((type) => !fuel || TYPES[type] === fuel);
  const responses = await Promise.allSettled(types.map(async (fuelType) => {
    const params = new URLSearchParams({ latitude: lat, longitude: lng, fuelType, includeClosed: true });
    const data = await request(`${SEARCH}?${params}`);
    if (!Array.isArray(data)) throw new Error('Unerwartete Antwort von E-Control.');
    return data;
  }));
  if (responses.every((r) => r.status === 'rejected')) throw responses[0].reason;

  const found = new Map();
  const missing = [];
  for (const [index, response] of responses.entries()) {
    const type = types[index];
    const fuel = TYPES[type];
    if (response.status === 'rejected') {
      missing.push(fuel);
      continue;
    }
    for (const s of response.value) {
      if (!s) continue;
      const current = found.get('at-' + s.id) ?? station(s);
      if (!current) continue;
      const amount = s.prices?.find((p) => p.fuelType === type)?.amount;
      if (Number.isFinite(amount) && amount > 0) current[fuel] = amount;
      found.set(current.id, current);
    }
  }
  return { stations: [...found.values()], missing };
}
