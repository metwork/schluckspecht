import { createChart } from './chart.js';
import { $, el, icon } from './dom.js';
import { createHours } from './hours.js';
import { createMap } from './map.js';
import { currentPosition } from './position.js';
import { asOf, comparePrices, distanceKm, FUELS, MAX_PLACES, sortStations, tidy } from './stations.js';
import { pullToClose, pullToRefresh } from './touch.js';
import { createTrends } from './trend.js';
import { keepCopy, renew } from './update.js';
import { version } from './version.js';
import { bestStation, details, notice, placeItem, placeTile, row } from './views.js';

const MINUTE = 60_000;
const MAX_AGE = 5 * MINUTE;
// Wer nach so langer Pause zurückkommt, fängt wieder am eigenen Standort an.
const NEW_VISIT = 30 * MINUTE;
const MAX_FAVORITES = 50;
const RADII = [2, 5, 10, 15, 25];
const SAME_PLACE = 0.2; // Kilometer, der eigene Standort schwankt.
// So heißen Orte, die nicht aus der Suche kommen.
const HERE = 'Mein Standort';
const LAST_SEEN = 'Letzter Standort';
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
// Orte aus älteren Versionen haben noch keinen Umkreis und behalten den, der bisher für alle galt.
let savedPlaces = load('places', []).map((place) => ({ radius: settings.radius, ...place }));
save('places', savedPlaces);

let view = 'list'; // oder 'map' (nur auf dem Handy) oder 'favorites'
const data = { list: null, favorites: null };
const scroll = { list: 0, favorites: 0 };
let error = null;
let requestId = 0;
// Zählt die Ortswechsel mit. So gilt ein Standort nicht mehr, wenn inzwischen ein Ort gewählt ist.
let placeId = 0;
// Am Anfang fehlt der Standort noch, dann gibt es nichts zu zeigen.
let waiting = true;
// Die Tankstelle auf der Karte, 'auto' steht für die günstigste.
let selected = 'auto';
// Die Tankstelle im Fenster, nur auf dem Handy
let opened = null;

const source = () => (view === 'favorites' ? 'favorites' : 'list');
const isFavorite = (s) => favorites.some((f) => f.id === s.id);
const isHere = () => [HERE, LAST_SEEN].includes(settings.place.name);
const isDialogOpen = () => Boolean(document.querySelector('dialog[open]'));
// Solange der Standort fehlt, steht noch kein Ort fest.
const savedPlace = () => (waiting ? undefined : savedPlaces.find((place) => distanceKm(place, settings.place) < SAME_PLACE));
// Jeder gemerkte Ort hat seinen eigenen Umkreis, überall sonst gilt der aus den Einstellungen.
const currentRadius = () => savedPlace()?.radius ?? settings.radius;
// Jede Tankstelle weiß, von wann ihr Preis ist. In den Details kann eine stehen, die
// gar nicht mehr zur Liste gehört.
function stations() {
  const { time, stale, stations: found = [] } = data[source()] ?? {};
  return found.map((s) => ({ time, stale, ...s, distance: distanceKm(settings.place, s) }));
}

// ---------- Darstellung ----------
function renderHead(result) {
  const saved = savedPlace();
  const name = waiting ? HERE : (saved ?? settings.place).name;
  $('title').replaceChildren(
    view === 'favorites'
      ? 'Favoriten'
      : el('button', { type: 'button', 'aria-haspopup': 'dialog', onclick: openPlaceDialog }, el('span', {}, name), icon('down')),
  );
  $('save-place').hidden = waiting || view === 'favorites';
  $('save-place').classList.toggle('saved', Boolean(saved));
  $('save-place').title = saved ? 'Gemerkter Ort' : 'Ort merken';
  $('status').textContent = result ? asOf(result) : '';
  $('status').classList.toggle('stale', Boolean(result?.stale));
  $('demo').hidden = !result?.demo;
  $('radius').querySelector('span').textContent = `${currentRadius()} km`;
  $('radius').querySelector('select').value = currentRadius();
  // Bei den Favoriten hat jeder Ort seinen eigenen, der steht auf der Kachel.
  $('radius').hidden = view === 'favorites';
}

// Gemerkte Orte stehen in der Ortsauswahl und mit dem günstigsten Preis bei den Favoriten.
function renderPlaces() {
  const choose = (place) => () => setPlace(place);
  $('saved-places').replaceChildren(...savedPlaces.map((place) => placeItem('star', place.name, null, choose(place))));

  $('places-area').hidden = view !== 'favorites' || !savedPlaces.length;
  if ($('places-area').hidden) return;
  const cheapest = savedPlaces.map((place) => {
    const found = data.favorites?.cheapest.get(place)?.stations ?? [];
    return comparePrices(found.map((s) => ({ ...s, distance: distanceKm(place, s) })), settings.fuel).best;
  });
  const priced = cheapest.filter(Boolean);
  const compared = priced.length > 1 ? comparePrices(priced, settings.fuel) : {};
  const text = data.favorites ? 'Gerade kein Preis' : error ? '' : 'Preise werden geladen …';
  $('favorite-places').replaceChildren(
    ...savedPlaces.map((place, i) => placeTile(place, cheapest[i], { ...compared, fuel: settings.fuel, text, onOpen: choose(place) })),
  );
}

function heroContent(all, { best, average }) {
  const fuel = FUELS[settings.fuel];
  if (best) {
    return [
      view === 'favorites' ? 'Deine günstigste Tankstelle' : `${fuel} am günstigsten`,
      bestStation(best, { fuel: settings.fuel, average, onOpen: () => open(best) }),
    ];
  }
  if (error) return ['Das hat nicht geklappt', notice(error, 'Erneut versuchen', refresh)];
  if (view === 'favorites' && !favorites.length) {
    return savedPlaces.length
      ? ['Und deine Tankstelle?', notice('Tippe in ihren Details auf „Merken“, dann steht sie hier mit Preis und Verlauf.', 'Zur Übersicht', () => setView('list'))]
      : ['Noch keine Favoriten', notice('Orte merkst du dir mit dem Stern neben dem Namen, Tankstellen in ihren Details.', 'Zur Übersicht', () => setView('list'))];
  }
  if (waiting && view !== 'favorites') {
    const last = settings.place.name === HERE ? 'Letzten Standort' : settings.place.name;
    return ['Standort wird bestimmt\u00a0…', notice('Gleich siehst du die Preise in deiner Nähe.', `${last} zeigen`, stayPut)];
  }
  if (!data[source()]) return ['Preise werden geladen\u00a0…', []];
  if (all.length) return ['Gerade kein Preis', notice(`Keine geöffnete Tankstelle meldet einen Preis für ${fuel}.`)];
  const larger = RADII.find((radius) => radius > currentRadius());
  return [
    'Weit und breit nichts',
    notice(`Im Umkreis von ${currentRadius()} km gibt es keine Tankstelle.`, larger && `Bis ${larger} km suchen`, () => setRadius(larger)),
  ];
}

function render() {
  const all = stations();
  const compared = comparePrices(all, settings.fuel);
  const { best, level } = compared;
  const others = sortStations(all.filter((s) => s !== best), settings.fuel, settings.sort);

  document.body.dataset.view = view;
  for (const button of document.querySelectorAll('nav button')) button.setAttribute('aria-current', String(button.dataset.view === view));
  const isEmpty = view === 'favorites' && !favorites.length && !savedPlaces.length;
  renderHead(isEmpty ? null : data[source()]);
  renderPlaces();

  const [title, content] = heroContent(all, compared);
  $('hero').classList.toggle('notice', !best);
  $('hero').classList.toggle('waiting', waiting && view !== 'favorites');
  $('hero-title').textContent = title;
  $('hero-body').replaceChildren(...content);

  $('others').hidden = !others.length;
  $('others-title').textContent = best ? `${others.length} weitere` : 'Alle Tankstellen';
  $('sort').hidden = others.length < 2;
  $('stations').replaceChildren(...others.map((s) => el('li', {}, stationRow(s, compared))));
  $('tip').hidden = view !== 'favorites' || !favorites.length || savedPlaces.length > 0;

  // Ohne Standort hat die Karte noch keine Mitte.
  if (!waiting || view === 'favorites') {
    map.show({
      // Was vorn steht, behält bei Platzmangel sein Preisschild.
      stations: sortStations(all, settings.fuel, 'price'),
      place: settings.place,
      radius: currentRadius(),
      whole: view === 'favorites',
      fuel: settings.fuel,
      level: (s) => (s === best ? 'top' : level(s)),
    });
  }
  renderSelection();
}

const stationRow = (s, { best, level }) =>
  row(s, {
    fuel: settings.fuel,
    best,
    level,
    favorite: view !== 'favorites' && isFavorite(s),
    trend: view === 'favorites' && trend(s.id, settings.fuel, s.time),
    onOpen: () => open(s),
  });

const stationDetails = (s, onClose) =>
  details(s, {
    fuel: settings.fuel,
    favorite: isFavorite(s),
    hours: hours(s.id),
    chart: chart.show(s.id, settings.fuel, s.time),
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
  // Neben der Liste steht die günstigste schon groß, auf dem Handy gehört sie zur Karte.
  const hidden = !s || (wide.matches ? automatic : view !== 'map');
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
  // Auf dem Handy würde die Tastatur sonst gleich die gemerkten Orte verdecken.
  $(wide.matches ? 'query' : 'place-title').focus();
}

function openSaveDialog() {
  const saved = savedPlace();
  if (!saved && savedPlaces.length >= MAX_PLACES) {
    toast(`Mehr als ${MAX_PLACES} Orte sind nicht möglich.`);
    return;
  }
  const place = saved ?? { ...settings.place, radius: settings.radius };
  // Die nächste Tankstelle verrät, wie es dort heißt.
  const [nearest] = sortStations(stations(), settings.fuel, 'distance');
  $('save-title').textContent = saved ? 'Gemerkter Ort' : 'Ort merken';
  $('save-name').value = [HERE, LAST_SEEN, MAP_CENTER].includes(place.name) ? tidy(nearest?.place) : place.name;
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

const loadHistory = (params) => api('history', params);
const chart = createChart({
  load: loadHistory,
  range: settings.range,
  onRange(range) { settings.range = range; save('settings', settings); },
});
const trend = createTrends(loadHistory);
const hours = createHours((params) => api('hours', params));

const map = createMap($('map'), {
  onSelect: (id) => select(stations().find((s) => s.id === id)),
  onMove(center) {
    $('search-here').hidden = view === 'favorites' || distanceKm(center, settings.place) < currentRadius() / 2;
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
  renew(response.headers.get('X-Version'), () => !isDialogOpen());
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'Die Preise ließen sich nicht laden.');
  return body;
}

// Der Server fragt die Preise gemerkter Orte ab, solange sie ihm ein Gerät meldet.
const reportPlaces = () => Promise.all(savedPlaces.map(({ lat, lng }) => api('watch', { lat, lng }, 'POST')));

const around = ({ lat, lng }, radius) => ({ lat, lng, radius });

async function fetchSavedStations() {
  const { prices, ...rest } = await api('prices', { ids: favorites.map((f) => f.id).join(',') });
  return {
    ...rest,
    stations: favorites.map((f) => {
      const { status, ...values } = { e5: null, e10: null, diesel: null, ...prices[f.id] };
      return { ...f, ...values, isOpen: status === 'open' };
    }),
  };
}

// Die gemerkten Tankstellen und zu jedem gemerkten Ort die günstigsten. Klappt ein
// Ort nicht, fehlt auf seiner Kachel der Preis, der Rest steht trotzdem da.
async function fetchFavorites() {
  let failure;
  const places = savedPlaces.map(async (place) => [place, await api('cheapest', around(place, place.radius)).catch((e) => { failure = e; })]);
  const own = favorites.length ? await fetchSavedStations() : null;
  const cheapest = new Map((await Promise.all(places)).filter(([, result]) => result));
  const results = [own, ...cheapest.values()].filter(Boolean);
  if (!results.length && failure) throw failure;
  return {
    demo: results.some((r) => r.demo),
    time: Math.min(Date.now(), ...results.map((r) => r.time)),
    stale: results.some((r) => r.stale),
    stations: (own?.stations ?? []).map((s) => ({ ...s, time: own.time, stale: own.stale })),
    cheapest,
  };
}

async function refresh() {
  if (waiting && source() === 'list') return;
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
    const result = target === 'favorites' ? await fetchFavorites() : await api('stations', around(settings.place, currentRadius()));
    if (id !== requestId) return;
    data[target] = result;
    if (view === 'map' && !result.stations.length) toast(`Im Umkreis von ${currentRadius()} km gibt es keine Tankstelle.`);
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
  data.favorites = null;
}

async function savePlace(place, name) {
  $('save-dialog').close();
  const named = { ...place, name };
  storePlaces(savedPlaces.includes(place) ? savedPlaces.map((p) => (p === place ? named : p)) : [...savedPlaces, named]);
  render();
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
  const before = currentRadius();
  storePlaces(savedPlaces.filter((p) => p !== place));
  if (currentRadius() === before) render();
  else searchAgain();
  // Der Server kennt Orte nur ungefähr, ein Nachbar kann derselbe gewesen sein.
  reportPlaces().catch(() => {});
}

// Nach einem Wechsel von Ort oder Umkreis
function searchAgain() {
  save('settings', settings);
  $('search-here').hidden = true;
  data.list = null;
  error = null;
  selected = 'auto';
  scroll.list = 0;
  if (view === 'list') scrollTo(0, 0);
  render();
  refresh();
}

function changePlace(place) {
  stopLocating();
  settings.place = place;
  searchAgain();
}

// Einen gewählten Ort zeigt die Liste, auch von den Favoriten aus.
function setPlace(place) {
  if (view === 'favorites') {
    scroll.favorites = scrollY;
    view = 'list';
  }
  $('place-dialog').close();
  changePlace(place);
}

function setRadius(radius) {
  const saved = savedPlace();
  if (saved) storePlaces(savedPlaces.map((p) => (p === saved ? { ...p, radius } : p)));
  else settings.radius = radius;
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

function setLocating(active) {
  for (const id of ['refresh', 'locate', 'locate-here']) $(id).disabled = active;
}

function stopLocating() {
  placeId++;
  waiting = false;
  setLocating(false);
}

// Ohne Standort gilt der Ort vom letzten Mal.
function stayPut() {
  stopLocating();
  if (settings.place.name === HERE) settings.place = { ...settings.place, name: LAST_SEEN };
  render();
  refresh();
}

// Sucht dort, wo das Gerät gerade ist. `asked` heißt, jemand hat darauf getippt: Dann
// zeigt es die Liste, sonst bleibt die Ansicht, wie sie ist.
async function follow(asked) {
  const id = ++placeId;
  setLocating(true);
  const here = await currentPosition().catch((failure) => failure);
  if (id !== placeId) return;
  setLocating(false);

  if (here instanceof Error) {
    if (waiting || !asked) stayPut();
    if ($('place-dialog').open) $('search-message').textContent = here.message;
    else toast(here.message);
  } else if (asked) {
    setPlace({ name: HERE, ...here });
  } else if (waiting || settings.place.name !== HERE || distanceKm(here, settings.place) > SAME_PLACE) {
    changePlace({ name: HERE, ...here });
  } else {
    refresh();
  }
}

// Am eigenen Standort gehört zum Aktualisieren auch, wo der inzwischen ist.
const refreshHere = () => (isHere() ? follow() : refresh());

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
const radius = $('radius').querySelector('select');
radius.replaceChildren(...RADII.map((km) => el('option', { value: km }, `${km} km`)));
radius.addEventListener('change', () => setRadius(Number(radius.value)));
for (const button of document.querySelectorAll('nav button')) button.addEventListener('click', () => setView(button.dataset.view));
$('refresh').addEventListener('click', refreshHere);
$('locate').addEventListener('click', () => follow(true));
$('locate-here').addEventListener('click', () => follow(true));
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
pullToClose($('station-dialog'));
pullToRefresh(refreshHere);

let hiddenSince = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenSince = Date.now();
    return;
  }
  if (Date.now() - (data[source()]?.time ?? 0) <= MAX_AGE) return;
  // Einen selbst gewählten Ort verdrängt der Standort erst nach einer längeren Pause.
  const isNewVisit = Date.now() - hiddenSince > NEW_VISIT;
  if (!isDialogOpen() && (waiting || isNewVisit || isHere())) follow();
  else refresh();
});
window.addEventListener('online', () => { if (error) refresh(); });
wide.addEventListener('change', () => {
  if (wide.matches && view === 'map') view = 'list';
  $('station-dialog').close();
  render();
});

$('version').textContent = `Version ${version}`;
render();
follow();
keepCopy();
