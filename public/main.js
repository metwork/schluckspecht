const $ = (id) => document.getElementById(id);
const FUEL = { e5: 'Super E5', e10: 'Super E10', diesel: 'Diesel' };
const MAX_AGE = 5 * 60_000;
const MAX_FAVORITES = 50;

function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Privater Modus: Die App läuft trotzdem, merkt sich aber nichts.
  }
}

const settings = {
  fuel: 'e5', radius: 10, sort: 'price',
  place: { name: 'Nürnberg', lat: 49.4521, lng: 11.0767 },
  ...load('settings', {}),
};
let favorites = load('favorites', []);
let view = 'list';
let data = { list: null, favorites: null };
let activeId = null;
let requestId = 0;
let mapFrame = '';

// ---------- Hilfen ----------
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

// 1.739 -> "1,73" mit hochgestellter 9, wie an der Tankstelle.
function priceNode(value) {
  if (value == null) return el('div', 'price none', 'kein Preis');
  const text = value.toFixed(3).replace('.', ',');
  const node = el('div', 'price', text.slice(0, -1));
  node.append(el('sup', '', text.slice(-1)));
  return node;
}

function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

async function api(path, params) {
  let response;
  try {
    response = await fetch(`/api/${path}?${new URLSearchParams(params)}`);
  } catch {
    throw new Error('Keine Verbindung zum Server der App.');
  }
  if (response.status === 401) location.assign('/login');
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'Die Anfrage ist fehlgeschlagen.');
  return body;
}

function showMessage(text) {
  $('message').textContent = text ?? '';
  $('message').hidden = !text;
}

// ---------- Karte ----------
const map = L.map('map').setView([settings.place.lat, settings.place.lng], 12);
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende',
}).addTo(map);
const markers = L.layerGroup().addTo(map);
const home = L.circleMarker([0, 0], { radius: 8, color: '#fff', weight: 3, fillColor: '#175a94', fillOpacity: 1 }).addTo(map);
new ResizeObserver(() => { map.invalidateSize(); fitMap(); }).observe($('map'));

map.on('contextmenu', (event) => {
  const { lat, lng } = event.latlng.wrap();
  setPlace({ name: 'Punkt auf der Karte', lat, lng });
});

function fitMap() {
  const stations = view === 'favorites' ? current() : [];
  const frame = JSON.stringify([view === 'favorites', settings.place, settings.radius, stations.map((s) => s.id)]);
  if (frame === mapFrame || !$('map').clientWidth) return;
  mapFrame = frame;
  map.invalidateSize({ animate: false }); // war auf dem Handy bis eben ausgeblendet
  const bounds = stations.length
    ? L.latLngBounds(stations.map((s) => [s.lat, s.lng]))
    : L.latLng(settings.place.lat, settings.place.lng).toBounds(settings.radius * 2000);
  map.fitBounds(bounds, { maxZoom: 14, padding: stations.length ? [40, 40] : [0, 0], animate: false });
}

// ---------- Darstellung ----------
function current() {
  const result = data[view === 'favorites' ? 'favorites' : 'list'];
  if (!result) return [];
  const fuel = settings.fuel;
  const byDistance = (a, b) => a.distance - b.distance;
  const byPrice = (a, b) => (a[fuel] ?? Infinity) - (b[fuel] ?? Infinity) || byDistance(a, b);
  return result.stations
    .map((s) => ({ ...s, distance: distanceKm(settings.place, s) }))
    .sort((a, b) =>
      settings.sort === 'distance' ? byDistance(a, b) : b.isOpen - a.isOpen || (a[fuel] == null) - (b[fuel] == null) || byPrice(a, b));
}

// Günstiges und teures Drittel der Preisspanne unter den offenen Tankstellen.
function priceLevels(stations) {
  const values = stations.filter((s) => s.isOpen && s[settings.fuel] != null).map((s) => s[settings.fuel]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return (s) => {
    const value = s[settings.fuel];
    if (!s.isOpen || value == null || max - min < 0.005) return '';
    const position = (value - min) / (max - min);
    return position <= 1 / 3 ? 'cheap' : position >= 2 / 3 ? 'dear' : '';
  };
}

const address = (s) =>
  [[s.street, s.houseNumber].filter(Boolean).join(' '),
    [s.postCode && String(s.postCode).padStart(5, '0'), s.place].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const label = (s) => s.brand || s.name || 'Tankstelle';
const isFavorite = (id) => favorites.some((f) => f.id === id);

function routeLink(s) {
  const link = el('a', '', 'Route');
  link.href = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`;
  link.target = '_blank';
  link.rel = 'noopener';
  link.setAttribute('aria-label', `Route zu ${label(s)}, ${address(s)}`);
  return link;
}

function stationInfo(s) {
  const info = el('div', 'info');
  info.append(el('div', 'name', s.brand === 'Demo' ? s.name : label(s)), el('div', 'address', address(s)));
  const meta = el('div', 'meta');
  const distance = `${s.distance.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
  meta.append(`${distance}, ${s.isOpen ? 'geöffnet' : 'geschlossen'}  `, routeLink(s));
  info.append(meta);
  return info;
}

function render() {
  const isFavorites = view === 'favorites';
  const result = data[isFavorites ? 'favorites' : 'list'];
  const stations = current();
  const level = priceLevels(stations);

  document.body.dataset.view = view;
  for (const button of document.querySelectorAll('nav button')) button.setAttribute('aria-current', button.dataset.view === view);
  $('heading').textContent = isFavorites ? `${FUEL[settings.fuel]}: deine Favoriten` : `${FUEL[settings.fuel]}: ${settings.place.name}`;
  $('demo').hidden = !result?.demo;

  if (result) {
    const time = new Date(result.time).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const count = stations.length === 1 ? '1 Tankstelle' : `${stations.length} Tankstellen`;
    $('status').textContent = `${count}, Stand ${time} Uhr${result.stale ? ' (veraltet, Tankerkönig antwortet gerade nicht)' : ''}`;
  }

  $('stations').replaceChildren(...stations.map((s) => {
    const item = el('li', [s.isOpen ? '' : 'closed', s.id === activeId ? 'active' : ''].join(' ').trim());
    item.dataset.id = s.id;
    const price = priceNode(s[settings.fuel]);
    if (level(s)) price.classList.add(level(s));
    const star = el('button', 'star', isFavorite(s.id) ? '★' : '☆');
    star.type = 'button';
    star.setAttribute('aria-pressed', isFavorite(s.id));
    star.setAttribute('aria-label', `${label(s)}, ${address(s)} als Favorit`);
    star.addEventListener('click', () => toggleFavorite(s));
    item.append(price, stationInfo(s), star);
    return item;
  }));
  if (result && !stations.length) {
    $('stations').append(el('div', 'empty', isFavorites
      ? 'Noch keine Favoriten. Tippe in der Liste auf den Stern einer Tankstelle.'
      : 'Keine Tankstellen gefunden. Wähle einen größeren Umkreis.'));
  }

  markers.clearLayers();
  home.setLatLng([settings.place.lat, settings.place.lng]);
  // Günstige zuletzt, damit sie oben liegen.
  for (const s of [...stations].reverse()) {
    const value = s[settings.fuel];
    const pin = el('span', '', value == null ? '–' : value.toFixed(3).replace('.', ','));
    const popup = el('div');
    popup.append(priceNode(value), stationInfo(s));
    const cheap = level(s) === 'cheap';
    L.marker([s.lat, s.lng], {
      icon: L.divIcon({ className: `pin ${s.isOpen ? level(s) : 'closed'}`, html: pin, iconSize: null }),
      title: label(s), zIndexOffset: cheap ? 1000 : 0,
    }).bindPopup(popup, { offset: [0, -16] }).on('click', () => highlight(s.id)).addTo(markers);
  }
  fitMap();
}

function highlight(id) {
  activeId = id;
  for (const item of $('stations').children) {
    item.classList.toggle('active', item.dataset.id === id);
    if (item.dataset.id === id) item.scrollIntoView({ block: 'nearest' });
  }
}

// ---------- Daten ----------
async function refresh() {
  const id = ++requestId;
  const target = view === 'favorites' ? 'favorites' : 'list';
  $('status').textContent = 'Preise werden geladen …';
  try {
    let result;
    if (target === 'list') {
      const { lat, lng } = settings.place;
      result = await api('stations', { lat, lng, radius: settings.radius });
    } else if (!favorites.length) {
      result = { time: Date.now(), stale: false, stations: [] };
    } else {
      const response = await api('prices', { ids: favorites.map((f) => f.id).join(',') });
      const none = { status: 'no prices', e5: null, e10: null, diesel: null };
      result = {
        ...response,
        stations: favorites.map((f) => {
          const { status, ...prices } = { ...none, ...response.prices[f.id] };
          return { ...f, ...prices, isOpen: status === 'open' };
        }),
      };
    }
    if (id !== requestId) return;
    data[target] = result;
    showMessage();
  } catch (error) {
    if (id !== requestId) return;
    $('status').textContent = '';
    showMessage(error.message);
  }
  render();
}

function toggleFavorite(s) {
  if (isFavorite(s.id)) {
    favorites = favorites.filter((f) => f.id !== s.id);
  } else if (favorites.length >= MAX_FAVORITES) {
    showMessage(`Mehr als ${MAX_FAVORITES} Favoriten sind nicht möglich.`);
    return;
  } else {
    const { id, name, brand, street, houseNumber, postCode, place, lat, lng } = s;
    favorites = [...favorites, { id, name, brand, street, houseNumber, postCode, place, lat, lng }];
  }
  save('favorites', favorites);
  if (data.favorites) data.favorites.stations = data.favorites.stations.filter((f) => isFavorite(f.id));
  render();
}

function setPlace(place) {
  settings.place = place;
  save('settings', settings);
  $('places').hidden = true;
  data.list = null;
  if (view === 'favorites') view = 'list';
  render();
  refresh();
}

// ---------- Bedienung ----------
$('search').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const { places } = await api('places', { q: $('query').value });
    showMessage(places.length ? null : 'Diesen Ort habe ich nicht gefunden.');
    $('places').replaceChildren(...places.map((place) => {
      const button = el('button', '', place.name);
      button.type = 'button';
      button.addEventListener('click', () => {
        $('query').value = '';
        setPlace({ ...place, name: place.name.split(',')[0] });
      });
      const item = el('li');
      item.append(button);
      return item;
    }));
    $('places').hidden = !places.length;
  } catch (error) {
    showMessage(error.message);
  }
});
$('query').addEventListener('input', () => { $('places').hidden = true; });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') $('places').hidden = true; });

$('locate').addEventListener('click', () => {
  if (!window.isSecureContext || !navigator.geolocation) {
    showMessage('Der Browser gibt den Standort nur über HTTPS oder localhost frei. Suche stattdessen nach einem Ort.');
    return;
  }
  $('locate').disabled = true;
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      $('locate').disabled = false;
      setPlace({ name: 'Mein Standort', lat: coords.latitude, lng: coords.longitude });
    },
    (error) => {
      $('locate').disabled = false;
      showMessage(error.code === 1
        ? 'Der Standortzugriff ist gesperrt. Erlaube ihn im Browser oder suche nach einem Ort.'
        : 'Der Standort ließ sich nicht bestimmen. Suche stattdessen nach einem Ort.');
    },
    { timeout: 10_000, maximumAge: 60_000 },
  );
});

for (const radio of document.querySelectorAll('[name="fuel"]')) {
  radio.checked = radio.value === settings.fuel;
  radio.addEventListener('change', () => { settings.fuel = radio.value; save('settings', settings); render(); });
}
$('radius').value = settings.radius;
$('radius').addEventListener('change', () => {
  settings.radius = Number($('radius').value);
  setPlace(settings.place);
});
$('sort').value = settings.sort;
$('sort').addEventListener('change', () => { settings.sort = $('sort').value; save('settings', settings); render(); });
$('refresh').addEventListener('click', refresh);

for (const button of document.querySelectorAll('nav button')) {
  button.addEventListener('click', () => {
    view = button.dataset.view;
    render();
    if (view === 'favorites' || !data.list) refresh();
  });
}

document.addEventListener('visibilitychange', () => {
  const result = data[view === 'favorites' ? 'favorites' : 'list'];
  if (!document.hidden && Date.now() - (result?.time ?? 0) > MAX_AGE) refresh();
});

render();
refresh();
