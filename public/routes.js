// The server and service worker serve the app shell at these paths.
export const APP_PAGE = /^\/(?:map|compare(?:\/start)?|favorites|search|info|station\/[\w-]{1,40})?$/;
export const views = { list: '/', map: '/map', compare: '/compare', favorites: '/favorites' };

// Let Maps use the device's current location unless the user pinned an explicit start.
export function googleMapsLink(station, place) {
  const valid = ({ lat, lng }) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  if (!valid(station)) return null;
  const query = new URLSearchParams({
    api: '1', destination: [station.lat, station.lng].join(','), travelmode: 'driving', dir_action: 'navigate',
  });
  if (place?.pinned && valid(place)) query.set('origin', [place.lat.toFixed(5), place.lng.toFixed(5)].join(','));
  return 'https://www.google.com/maps/dir/?' + query;
}

export function stationLink(station, preview = false) {
  // Include only public station data. Keep the search point and device location private.
  const path = preview ? '/map' : '/station/' + encodeURIComponent(station.id);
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

// Only the current tab remembers the view from which a panel was opened.
export function readRoute({ pathname, searchParams }, parent) {
  const view = Object.hasOwn(views, parent) ? parent : 'list';
  if (pathname === '/search') return { view, panel: 'search' };
  if (pathname === '/info') return { view, panel: 'info' };
  if (pathname === '/compare/start') return { view: 'compare', panel: 'start' };
  if (pathname === '/compare') return { view: 'compare' };
  if (pathname === '/favorites') return { view: 'favorites' };
  const map = pathname === '/map';
  const id = map ? searchParams.get('station') : pathname.match(/^\/station\/([\w-]{1,40})$/)?.[1];
  if (id && /^[\w-]{1,40}$/.test(id)) {
    return { view: map ? 'map' : view, panel: map ? 'pin' : 'station', id, point: position(searchParams) };
  }
  return { view: map ? 'map' : 'list' };
}
