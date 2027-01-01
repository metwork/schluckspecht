// Server und Service Worker liefern für diese Adressen die Startseite der App.
export const APP_PAGE = /^\/(?:karte|favoriten|suche|hinweise|tankstelle\/[\w-]{1,40})?$/;
export const views = { list: '/', map: '/karte', favorites: '/favoriten' };

export function stationLink(station, preview = false) {
  // Nur öffentliche Stationsdaten. Suchort und Benutzerposition bleiben privat.
  const path = preview ? '/karte' : '/tankstelle/' + encodeURIComponent(station.id);
  const query = new URLSearchParams();
  if (preview) query.set('station', station.id);
  if (Number.isFinite(station.lat) && Number.isFinite(station.lng)) {
    query.set('lat', station.lat.toFixed(3));
    query.set('lng', station.lng.toFixed(3));
  }
  return query.size ? path + '?' + query : path;
}

function position(query) {
  const values = ['lat', 'lng'].map((key) => query.get(key));
  if (values.some((value) => !value?.trim())) return null;
  const [lat, lng] = values.map(Number);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

// Bei einem Fenster merkt sich nur der aktuelle Tab, von wo es geöffnet wurde.
export function readRoute({ pathname, searchParams }, parent) {
  const view = Object.hasOwn(views, parent) ? parent : 'list';
  if (pathname === '/suche') return { view, panel: 'search' };
  if (pathname === '/hinweise') return { view, panel: 'info' };
  if (pathname === '/favoriten') return { view: 'favorites' };
  const map = pathname === '/karte';
  const id = map ? searchParams.get('station') : pathname.match(/^\/tankstelle\/([\w-]{1,40})$/)?.[1];
  if (id && /^[\w-]{1,40}$/.test(id)) {
    return { view: map ? 'map' : view, panel: map ? 'pin' : 'station', id, point: position(searchParams) };
  }
  return { view: map ? 'map' : 'list' };
}
