import { createChart } from './chart.js';
import { $, el, icon } from './dom.js';
import { createMap } from './map.js';
import { comparePrices, distanceKm, FUELS, MAX_PLACES, sortStations, tidy } from './stations.js';
import { version } from './version.js';
import { bestStation, details, notice, placeItem, row } from './views.js';

const MAX_AGE = 5 * 60_000;
const MAX_FAVORITES = 50;
const RADII = [2, 5, 10, 15, 25];
// So heißen Orte, die nicht aus der Suche kommen.
const HERE = 'Mein Standort';
const MAP_CENTER = 'Kartenausschnitt';
// Ab dieser Breite steht die Karte neben der Liste, siehe style.css.
const wide = matchMedia('(min-width: 921px)');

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
  fuel: 'e5',
  radius: 10,
  sort: 'price',
  range: 'day',
  place: { name: 'Nürnberg', lat: 49.4521, lng: 11.0767 },
  ...load('settings', {}),
};
let favorites = load('favorites', []);
let savedPlaces = load('places', []);

let view = 'list'; // oder 'map' (nur auf dem Handy) oder 'favorites'
const data = { list: null, favorites: null };
const scroll = { list: 0, favorites: 0 };
let error = null;
let requestId = 0;
// Die Tankstelle auf der Karte, 'auto' steht für die günstigste.
let selected = 'auto';
// Die Tankstelle im Fenster, nur auf dem Handy
let opened = null;

const source = () => (view === 'favorites' ? 'favorites' : 'list');
const isFavorite = (s) => favorites.some((f) => f.id === s.id);
// Der eigene Standort ist jedes Mal etwas anders und trotzdem derselbe Ort.
const savedPlace = () => savedPlaces.find((place) => distanceKm(place, settings.place) < 0.2);
const stations = () => (data[source()]?.stations ?? []).map((s) => ({ ...s, distance: distanceKm(settings.place, s) }));

// ---------- Darstellung ----------
function renderHead(result) {
  const saved = savedPlace();
  const { name } = saved ?? settings.place;
  $('title').replaceChildren(
    view === 'favorites'
      ? 'Favoriten'
      : el('button', { type: 'button', 'aria-haspopup': 'dialog', onclick: openPlaceDialog }, el('span', {}, name), icon('down')),
  );
  $('save-place').classList.toggle('saved', Boolean(saved));
  $('save-place').title = saved ? 'Gemerkter Ort' : 'Ort merken';
  const parts = view === 'favorites' ? [] : [`${settings.radius} km Umkreis`];
  if (result) {
    const time = new Date(result.time).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    parts.push(result.stale ? `veraltet, von ${time} Uhr` : `Stand ${time} Uhr`);
  }
  $('status').textContent = parts.join(' · ');
  $('status').classList.toggle('stale', Boolean(result?.stale));
  $('demo').hidden = !result?.demo;
}

// Gemerkte Orte stehen in der Ortsauswahl und bei den Favoriten.
function renderPlaces() {
  for (const id of ['saved-places', 'favorite-places']) {
    $(id).replaceChildren(...savedPlaces.map((place) => placeItem('star', place.name, null, () => setPlace(place))));
  }
}

function heroContent(all, { best, average }) {
  const fuel = FUELS[settings.fuel];
  if (best) {
    return [
      view === 'favorites' ? 'Dein günstigster Favorit' : `${fuel} am günstigsten`,
      bestStation(best, { fuel: settings.fuel, average, onOpen: () => open(best) }),
    ];
  }
  if (error) return ['Das hat nicht geklappt', notice(error, 'Erneut versuchen', refresh)];
  if (!data[source()]) return ['Preise werden geladen …', []];
  if (all.length) return ['Gerade kein Preis', notice(`Keine geöffnete Tankstelle meldet einen Preis für ${fuel}.`)];
  if (view === 'favorites') {
    return ['Noch keine Tankstelle gemerkt', notice('Öffne eine Tankstelle und tippe auf „Merken“.', 'Tankstellen zeigen', () => setView('list'))];
  }
  const larger = RADII.find((radius) => radius > settings.radius);
  return [
    'Weit und breit nichts',
    notice(`Im Umkreis von ${settings.radius} km gibt es keine Tankstelle.`, larger && `Bis ${larger} km suchen`, () => setRadius(larger)),
  ];
}

function render() {
  const all = stations();
  const compared = comparePrices(all, settings.fuel);
  const { best, level } = compared;
  const others = sortStations(all.filter((s) => s !== best), settings.fuel, settings.sort);

  document.body.dataset.view = view;
  for (const button of document.querySelectorAll('nav button')) button.setAttribute('aria-current', String(button.dataset.view === view));
  renderHead(data[source()]);

  const [title, content] = heroContent(all, compared);
  $('hero').classList.toggle('notice', !best);
  $('hero-title').textContent = title;
  $('hero-body').replaceChildren(...content);

  $('others').hidden = !others.length;
  $('others-title').textContent = best ? `${others.length} weitere` : 'Alle Tankstellen';
  $('sort').hidden = others.length < 2;
  $('stations').replaceChildren(...others.map((s) => el('li', {}, stationRow(s, compared))));

  map.show({
    // Was vorn steht, behält bei Platzmangel sein Preisschild.
    stations: sortStations(all, settings.fuel, 'price'),
    place: settings.place,
    radius: settings.radius,
    whole: view === 'favorites',
    fuel: settings.fuel,
    level: (s) => (s === best ? 'top' : level(s)),
  });
  renderSelection();
}

const stationRow = (s, { best, level }) =>
  row(s, { fuel: settings.fuel, best, level, favorite: view !== 'favorites' && isFavorite(s), onOpen: () => open(s) });

const stationDetails = (s, onClose) =>
  details(s, {
    fuel: settings.fuel,
    favorite: isFavorite(s),
    chart: chart.show(s.id, settings.fuel, data[source()]?.time),
    onFavorite: () => toggleFavorite(s),
    onClose,
  });

// Die Tankstelle auf der Karte und das Fenster auf dem Handy
function renderSelection(reveal = false) {
  const all = stations();
  const compared = comparePrices(all, settings.fuel);
  // Aus den Favoriten entfernte Tankstellen fehlen in der Liste, bleiben aber offen.
  const current = (s) => s && (all.find((x) => x.id === s.id) ?? s);

  const automatic = selected === 'auto';
  const s = automatic ? compared.best : current(selected);
  // Neben der Liste steht die günstigste schon groß.
  const hidden = !s || (automatic && wide.matches);
  $('map-card').hidden = hidden;
  if (!hidden) $('map-card').replaceChildren(wide.matches ? stationDetails(s, () => select(null)) : stationRow(s, compared));
  map.select(s?.id ?? null, { reveal, covered: wide.matches ? $('map-card').offsetHeight : 0 });
  for (const button of $('stations').querySelectorAll('.row')) button.classList.toggle('active', !automatic && button.dataset.id === s?.id);

  if (opened) $('station-dialog').replaceChildren(stationDetails(current(opened), () => $('station-dialog').close()));
}

// ---------- Auswahl und Fenster ----------
function select(station) {
  selected = station;
  renderSelection(true);
}

function open(station) {
  if (wide.matches) return select(station);
  opened = station;
  renderSelection();
  $('station-dialog').showModal();
  $('station-dialog').querySelector('h2').focus();
}

function openPlaceDialog() {
  $('search-message').textContent = '';
  $('place-dialog').showModal();
  // Auf dem Handy würde die Tastatur sonst gleich den Umkreis verdecken.
  $(wide.matches ? 'query' : 'place-title').focus();
}

function openSaveDialog() {
  const saved = savedPlace();
  if (!saved && savedPlaces.length >= MAX_PLACES) {
    toast(`Mehr als ${MAX_PLACES} Orte sind nicht möglich.`);
    return;
  }
  const place = saved ?? settings.place;
  // Die nächste Tankstelle verrät, wie es dort heißt.
  const [nearest] = sortStations(stations(), settings.fuel, 'distance');
  $('save-title').textContent = saved ? 'Gemerkter Ort' : 'Ort merken';
  $('save-name').value = [HERE, MAP_CENTER].includes(place.name) ? tidy(nearest?.place) : place.name;
  $('save-button').textContent = saved ? 'Umbenennen' : 'Merken';
  $('save-form').onsubmit = (event) => {
    event.preventDefault();
    savePlace(place, $('save-name').value.trim() || place.name);
  };
  $('forget-place').hidden = !saved;
  $('forget-place').onclick = () => forgetPlace(place);
  $('save-dialog').showModal();
  if (wide.matches) $('save-name').select();
  else $('save-title').focus();
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 7000);
}

const chart = createChart({
  load: (params) => api('history', params),
  range: settings.range,
  onRange(range) { settings.range = range; save('settings', settings); },
});

const map = createMap($('map'), {
  onSelect: (id) => select(stations().find((s) => s.id === id)),
  onMove(center) {
    $('search-here').hidden = view === 'favorites' || distanceKm(center, settings.place) < settings.radius / 2;
    $('search-here').onclick = () => setPlace({ name: MAP_CENTER, ...center });
  },
});

// ---------- Daten ----------
async function api(path, params, method = 'GET') {
  let response;
  try {
    response = await fetch(`/api/${path}?${new URLSearchParams(params)}`, { method });
  } catch {
    throw new Error('Keine Verbindung. Prüfe dein Internet und versuch es noch einmal.');
  }
  renew(response.headers.get('X-Version'));
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'Die Preise ließen sich nicht laden.');
  return body;
}

// Die App bleibt auf dem Handy lange offen. Läuft auf dem Server inzwischen eine
// andere Version, lädt sie sich neu, für jede nur einmal.
function renew(served) {
  if (!served || served === version || document.querySelector('dialog[open]')) return;
  try {
    if (sessionStorage.getItem('renewed') === served) return;
    sessionStorage.setItem('renewed', served);
  } catch {
    return;
  }
  location.reload();
}

// Der Server fragt die Preise gemerkter Orte ab, solange sie ihm ein Gerät meldet.
const reportPlaces = () => Promise.all(savedPlaces.map(({ lat, lng }) => api('watch', { lat, lng }, 'POST')));

async function fetchFavorites() {
  if (!favorites.length) return { time: Date.now(), stale: false, stations: [] };
  const { prices, ...rest } = await api('prices', { ids: favorites.map((f) => f.id).join(',') });
  return {
    ...rest,
    stations: favorites.map((f) => {
      const { status, ...values } = { e5: null, e10: null, diesel: null, ...prices[f.id] };
      return { ...f, ...values, isOpen: status === 'open' };
    }),
  };
}

async function refresh() {
  const id = ++requestId;
  const target = source();
  $('refresh').disabled = true;
  toast('');
  if (error) {
    error = null;
    render();
  }
  reportPlaces().catch(() => {});
  try {
    const { lat, lng } = settings.place;
    const result = target === 'favorites' ? await fetchFavorites() : await api('stations', { lat, lng, radius: settings.radius });
    if (id !== requestId) return;
    data[target] = result;
    if (view === 'map' && !result.stations.length) toast(`Im Umkreis von ${settings.radius} km gibt es keine Tankstelle.`);
  } catch (failure) {
    if (id !== requestId) return;
    // Mit alten Preisen bleibt die Liste stehen, sonst steht der Fehler an ihrer Stelle.
    if (!data[target] && target === source()) error = failure.message;
    if (data[target] || view === 'map') toast(failure.message);
  }
  $('refresh').disabled = false;
  render();
}

function toggleFavorite(s) {
  if (isFavorite(s)) {
    favorites = favorites.filter((f) => f.id !== s.id);
  } else if (favorites.length >= MAX_FAVORITES) {
    toast(`Mehr als ${MAX_FAVORITES} Favoriten sind nicht möglich.`);
    return;
  } else {
    const { id, name, brand, street, houseNumber, postCode, place, lat, lng } = s;
    favorites = [...favorites, { id, name, brand, street, houseNumber, postCode, place, lat, lng }];
  }
  save('favorites', favorites);
  if (view === 'favorites') {
    const { stations: shown } = data.favorites;
    data.favorites.stations = isFavorite(s) ? [...shown, s] : shown.filter((f) => f.id !== s.id);
  } else {
    data.favorites = null;
  }
  render();
  // Der Knopf wurde neu gezeichnet und soll den Fokus behalten.
  $(opened ? 'station-dialog' : 'map-card').querySelector('.star')?.focus();
}

function storePlaces(places) {
  savedPlaces = places;
  save('places', savedPlaces);
  renderPlaces();
  render();
}

async function savePlace(place, name) {
  $('save-dialog').close();
  const named = { ...place, name };
  storePlaces(savedPlaces.includes(place) ? savedPlaces.map((p) => (p === place ? named : p)) : [...savedPlaces, named]);
  try {
    await reportPlaces();
  } catch {
    toast('Gemerkt, aber der Server zeichnet die Preise dort gerade nicht auf.');
  }
}

async function forgetPlace(place) {
  $('save-dialog').close();
  try {
    await api('watch', { lat: place.lat, lng: place.lng }, 'DELETE');
  } catch (failure) {
    toast(failure.message);
    return;
  }
  storePlaces(savedPlaces.filter((p) => p !== place));
  // Der Server kennt Orte nur ungefähr, ein Nachbar kann derselbe gewesen sein.
  reportPlaces().catch(() => {});
}

function searchAgain() {
  save('settings', settings);
  $('search-here').hidden = true;
  data.list = null;
  error = null;
  selected = 'auto';
  scroll.list = 0;
  if (view === 'favorites') view = 'list';
  if (view === 'list') scrollTo(0, 0);
  render();
  refresh();
}

function setPlace(place) {
  settings.place = place;
  $('place-dialog').close();
  searchAgain();
}

function setRadius(radius) {
  settings.radius = radius;
  for (const input of document.querySelectorAll('[name="radius"]')) input.checked = Number(input.value) === radius;
  searchAgain();
}

function setView(next) {
  if (next === view) return scrollTo({ top: 0, behavior: 'smooth' });
  if (view !== 'map') scroll[view] = scrollY;
  view = next;
  selected = 'auto';
  error = null;
  render();
  scrollTo(0, scroll[view] ?? 0);
  if (Date.now() - (data[source()]?.time ?? 0) > MAX_AGE) refresh();
}

function locate() {
  const report = (text) => ($('place-dialog').open ? ($('search-message').textContent = text) : toast(text));
  if (!window.isSecureContext || !navigator.geolocation) {
    report('Den Standort gibt der Browser nur über HTTPS frei. Such stattdessen nach einem Ort.');
    return;
  }
  const buttons = [$('locate'), $('locate-here')];
  for (const button of buttons) button.disabled = true;
  const done = () => { for (const button of buttons) button.disabled = false; };
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      done();
      setPlace({ name: HERE, lat: coords.latitude, lng: coords.longitude });
    },
    (failure) => {
      done();
      report(
        failure.code === 1
          ? 'Der Standort ist gesperrt. Erlaub ihn im Browser oder such nach einem Ort.'
          : 'Der Standort ließ sich nicht bestimmen. Such stattdessen nach einem Ort.',
      );
    },
    { timeout: 10_000, maximumAge: 60_000 },
  );
}

async function searchPlace(event) {
  event.preventDefault();
  $('search-message').textContent = '';
  let places = [];
  try {
    ({ places } = await api('places', { q: $('query').value }));
    if (!places.length) $('search-message').textContent = 'Diesen Ort habe ich nicht gefunden.';
  } catch (failure) {
    $('search-message').textContent = failure.message;
  }
  $('places').replaceChildren(
    ...places.map((place) => {
      const [name, ...rest] = place.name.split(', ');
      return placeItem('pin', name, rest.join(', '), () => {
        $('query').value = '';
        $('places').replaceChildren();
        setPlace({ ...place, name });
      });
    }),
  );
}

// ---------- Bedienung ----------
for (const [name, change] of [
  ['fuel', (value) => { settings.fuel = value; selected = 'auto'; }],
  ['sort', (value) => { settings.sort = value; }],
]) {
  for (const input of document.querySelectorAll(`[name="${name}"]`)) {
    input.checked = input.value === settings[name];
    input.addEventListener('change', () => { change(input.value); save('settings', settings); render(); });
  }
}
for (const input of document.querySelectorAll('[name="radius"]')) {
  input.checked = Number(input.value) === settings.radius;
  input.addEventListener('change', () => setRadius(Number(input.value)));
  // Ein Tipp schließt das Fenster. Mit den Pfeiltasten (detail 0) bleibt es offen.
  input.addEventListener('click', (event) => { if (event.detail) $('place-dialog').close(); });
}
for (const button of document.querySelectorAll('nav button')) button.addEventListener('click', () => setView(button.dataset.view));
$('refresh').addEventListener('click', refresh);
$('locate').addEventListener('click', locate);
$('locate-here').addEventListener('click', locate);
$('open-search').addEventListener('click', openPlaceDialog);
$('search').addEventListener('submit', searchPlace);
$('save-place').addEventListener('click', openSaveDialog);

for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
  // Ein Tipp neben das Fenster schließt es.
  dialog.addEventListener('click', (event) => {
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    const inside = event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom;
    if (event.target === dialog && !inside) dialog.close();
  });
}
$('station-dialog').addEventListener('close', () => { opened = null; });

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - (data[source()]?.time ?? 0) > MAX_AGE) refresh();
});
wide.addEventListener('change', () => {
  if (wide.matches && view === 'map') view = 'list';
  $('station-dialog').close();
  render();
});

$('version').textContent = `Version ${version}`;
renderPlaces();
render();
refresh();
