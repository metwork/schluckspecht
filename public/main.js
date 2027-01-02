import { advice } from './advice.js';
import { createChart } from './chart.js';
import { createComparison } from './compare.js';
import { $, el, icon } from './dom.js';
import { createHistoryLoader } from './history.js';
import { createHours, hoursContent } from './hours.js';
import { createMap, createStartMap } from './map.js';
import { addressLabel, currentPosition, HERE, LAST_SEEN, MAP_START, moved, POOR_ACCURACY, restoreLocation } from './position.js';
import { readRoute, stationLink, views } from './routes.js';
import { asOf, brandOf, comparePrices, countryOf, distanceKm, FUELS, FUELS_BY_COUNTRY, MAX_PLACES, REACH, sortStations, supports, tidy } from './stations.js';
import { pullToClose, pullToRefresh } from './touch.js';
import { createTrends } from './trend.js';
import { keepCopy, renew } from './update.js';
import { version } from './version.js';
import { bestStation, details, notice, placeItem, placeTile, row } from './views.js';

const MINUTE = 60_000;
const MAX_AGE = 5 * MINUTE;
const MAX_FAVORITES = 50;
const RADII = [2, 5, 10, 15, 25];
const SAVED_AREA = 0.2; // Kilometers for matching a favorite, independent of the routing origin.
const MAP_CENTER = 'Kartenausschnitt';
const TITLES = {
  list: 'Übersicht', map: 'Karte', compare: 'Clever tanken', favorites: 'Favoriten',
  search: 'Ort suchen', info: 'Hinweise', station: 'Tankstelle', pin: 'Karte', start: 'Auf Karte auswählen',
};
// The map sits next to the list above this breakpoint. See style.css.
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
    // The app can run without persistent storage in private browsing mode.
  }
}

const previous = load('settings', {});
const settings = {
  fuel: 'e5',
  radius: 10,
  sort: 'price',
  range: 'day',
  ...previous,
  ...restoreLocation(previous),
};
// Keep a separate gasoline preference for each country when crossing the border.
settings.atFuel ??= settings.fuel === 'diesel' ? 'diesel' : 'super95';
let fuel = settings.fuel;
let country = '';
let chosenFuel = null;
let listFilters;
let favorites = load('favorites', []);
// Older saved places inherit the previous global search radius.
let savedPlaces = load('places', []).map((place) => ({ radius: settings.radius, ...place }));
save('places', savedPlaces);

let route = readRoute(new URL(location.href), history.state?.view);
let view = visibleView();
const data = { list: null, favorites: null };
const scroll = { list: 0, favorites: 0, compare: 0 };
let error = null;
let requestId = 0;
// Count location changes so a late GPS response cannot override a newer selection.
let placeId = 0;
let waiting = settings.followLocation;
// Accuracy belongs to the current fix only. Never restore it with a saved location.
let lastFix = null;
let placeAddress = null;
let lookingUp = null;
let startMap;
let pendingPoint = null;
// The map highlights the cheapest station until the user picks one.
let selected = null;

const source = () => (view === 'favorites' ? 'favorites' : 'list');
const isFavorite = (s) => favorites.some((f) => f.id === s.id);
const isDialogOpen = () => Boolean(document.querySelector('dialog[open]'));
// Wait for location resolution before matching a saved place.
const savedPlace = () => waiting ? undefined : savedPlaces.find((place) =>
  distanceKm(place, settings.place) < (place.pinned || settings.place.pinned ? 0.001 : SAVED_AREA));
// Each saved place has its own radius. Use the default radius elsewhere.
const currentRadius = () => savedPlace()?.radius ?? settings.radius;
// Keep the price timestamp on each station. An open station may no longer be in the list.
function stations() {
  const { time, stale, stations: found = [] } = data[source()] ?? {};
  const showCountry = found.some((s) => s.country === 'AT');
  return found.filter((s) => !country || countryOf(s) === country)
    .map((s) => ({ time, stale, ...s, showCountry, distance: distanceKm(settings.place, s) }));
}

// ---------- Rendering ----------
function renderFilters() {
  const result = data[source()];
  const regions = new Set(result?.stations.map(countryOf));
  for (const place of result?.cheapest?.values() ?? []) {
    for (const code of place.countries ?? ['DE']) regions.add(code);
  }
  if (!regions.size) for (const code of result?.countries ?? ['DE']) regions.add(code);

  const mixed = regions.size > 1;
  $('country').hidden = !mixed || view === 'favorites';
  if ($('country').hidden) country = '';
  for (const input of document.querySelectorAll('[name="country"]')) input.checked = country === input.value;

  const both = !country && mixed;
  const local = country || (mixed ? result.homeCountry : [...regions][0]) || 'DE';
  fuel = (both && chosenFuel) || (local === 'AT' ? settings.atFuel : settings.fuel);
  $('fuel').classList.toggle('mixed', both);
  for (const input of document.querySelectorAll('[name="fuel"]')) {
    input.parentElement.hidden = !both && !FUELS_BY_COUNTRY[local].includes(input.value);
    input.checked = input.value === fuel;
  }

  const coverage = $('coverage');
  const at = result?.stations.filter((s) => s.country === 'AT') ?? [];
  coverage.hidden = (!at.length && !result?.extending) || country === 'DE';
  const grade = fuel === 'diesel' ? 'diesel' : 'super95';
  const count = at.filter((s) => s[grade] != null).length;
  const summary = both && !['diesel', 'super95'].includes(fuel)
    ? 'Österreich meldet Super 95 ohne Unterscheidung nach E5 und E10.'
    : `Österreich · ${count} von ${at.length} Stationen mit Preis für ${FUELS[grade]}.`;
  let note = '';
  if (result?.extending) note = 'Weitere Stationen und Preise werden geladen …';
  else if (result?.coverage?.limited) note = 'Weitere Preisabfragen sind vorübergehend begrenzt.';
  else if (result?.coverage?.noCatalog) note = 'Zusätzliche Standorte sind gerade nicht verfügbar.';
  else if (count < at.length) note = 'E-Control zeigt nur ausgewählte Preise.';
  coverage.textContent = [at.length ? summary : '', note].filter(Boolean).join(' ');
  $('warning').textContent = result?.warning ?? '';
  $('warning').hidden = !result?.warning;
}

async function lookupAddress(place) {
  if (placeAddress || lookingUp === place || (!lastFix && !place.pinned)) return;
  lookingUp = place;
  const point = { lat: +place.lat.toFixed(5), lng: +place.lng.toFixed(5) };
  const result = await api('address', {}, 'POST', point).catch(() => null);
  // Ignore responses for a previous search or a GPS fix that is no longer active.
  if (lookingUp !== place) return;
  lookingUp = null;
  if (place !== settings.place || (!lastFix && !place.pinned)) return;
  placeAddress = result;
  if (view !== 'favorites') renderHead(data[source()]);
}

function renderHead(result) {
  const saved = savedPlace();
  const savedName = !settings.followLocation && saved?.name;
  const address = view === 'favorites' ? '' : addressLabel(placeAddress, settings.place, lastFix);
  const name = waiting ? HERE : savedName || address || settings.place.name;
  $('title').replaceChildren(
    view === 'favorites'
      ? 'Favoriten'
      : el('a', { href: '/search', 'data-route': '', 'aria-haspopup': 'dialog' },
        el('span', { class: name === address ? 'place-address' : '' }, name), icon('down')),
  );
  $('saved-address').hidden = !address || name === address;
  $('saved-address').textContent = address;
  $('save-place').hidden = waiting || view === 'favorites';
  $('save-place').classList.toggle('saved', Boolean(saved));
  $('save-place').title = saved ? 'Gemerkter Ort' : 'Ort merken';
  $('status').textContent = result ? asOf(result) : '';
  $('status').classList.toggle('stale', Boolean(result?.stale));
  const live = lastFix && view !== 'favorites';
  const accuracy = lastFix?.accuracy;
  const poor = accuracy == null || accuracy > POOR_ACCURACY;
  $('accuracy').hidden = !live;
  $('accuracy').classList.toggle('poor', poor);
  $('accuracy').textContent = !live ? '' : accuracy == null ? 'Genauigkeit unbekannt'
    : (poor ? 'Ungenaue Ortung' : 'Genauigkeit') + ' ± ' + accuracy.toLocaleString('de-DE') + ' m';
  $('demo').hidden = !result?.demo;
  $('radius').querySelector('span').textContent = `${currentRadius()} km`;
  $('radius').querySelector('select').value = currentRadius();
  // Each saved place displays its own radius on its tile in Favorites.
  $('radius').hidden = view === 'favorites';
}

// Show saved places in the location picker and their cheapest prices in Favorites.
function renderPlaces() {
  const choose = (place) => () => setPlace(place);
  $('saved-options').hidden = !savedPlaces.length;
  $('saved-places').replaceChildren(...savedPlaces.map((place) => placeItem('star', place.name, null, choose(place))));

  $('places-area').hidden = view !== 'favorites' || !savedPlaces.length;
  if ($('places-area').hidden) return;
  const cheapest = savedPlaces.map((place) => {
    const found = data.favorites?.cheapest.get(place)?.stations ?? [];
    return comparePrices(found.map((s) => ({ ...s, distance: distanceKm(place, s) })), fuel).best;
  });
  const priced = cheapest.filter(Boolean);
  const compared = priced.length > 1 ? comparePrices(priced, fuel) : {};
  const text = data.favorites ? 'Gerade kein Preis' : error ? '' : 'Preise werden geladen …';
  $('favorite-places').replaceChildren(
    ...savedPlaces.map((place, i) => placeTile(place, cheapest[i], { ...compared, fuel, text, onOpen: choose(place) })),
  );
}

function heroContent(all, { best, average }) {
  const name = FUELS[fuel];
  if (best) {
    return [
      view === 'favorites' ? 'Deine günstigste Tankstelle' :
        all.some((s) => s.country === 'AT') ? `${name} · günstigste Meldung` : `${name} am günstigsten`,
      bestStation(best, { fuel, average, place: settings.place }),
    ];
  }
  if (error) return ['Das hat nicht geklappt', notice(error, 'Erneut versuchen', refresh)];
  if (view === 'favorites' && !favorites.length) {
    return savedPlaces.length
      ? ['Und deine Tankstelle?', notice('Tippe in ihren Details auf „Merken“, dann steht sie hier mit Preis und Verlauf.', 'Zur Übersicht', '/')]
      : ['Noch keine Favoriten', notice('Orte merkst du dir mit dem Stern neben dem Namen, Tankstellen in ihren Details.', 'Zur Übersicht', '/')];
  }
  if (waiting && view !== 'favorites') {
    const last = settings.place.name === HERE ? 'Letzten Standort' : settings.place.name;
    return ['Standort wird bestimmt\u00a0…', notice('Gleich siehst du die Preise in deiner Nähe.', `${last} zeigen`, stayPut)];
  }
  if (!data[source()]) return ['Preise werden geladen\u00a0…', []];
  if (data[source()].extending) return ['Suche im Umkreis …', notice('Weitere Preise werden abgefragt.')];
  if (!all.length && data[source()].warning) return ['Keine Treffer verfügbar', notice('Die Suche ist unvollständig.', 'Erneut versuchen', refresh)];
  if (all.length) return ['Gerade kein Preis', notice(`Keine geöffnete Tankstelle meldet einen Preis für ${name}.`)];
  const larger = RADII.find((radius) => radius > currentRadius());
  return [
    'Weit und breit nichts',
    notice(`Im Umkreis von ${currentRadius()} km gibt es keine Tankstelle.`, larger && `Bis ${larger} km suchen`, () => setRadius(larger)),
  ];
}

function render() {
  renderFilters();
  const all = stations();
  const compared = comparePrices(all, fuel);
  const { best, level } = compared;
  const others = sortStations(all.filter((s) => s !== best), fuel, settings.sort);

  document.body.dataset.view = view;
  for (const link of document.querySelectorAll('nav a')) link.setAttribute('aria-current', link.dataset.view === view ? 'page' : 'false');
  const reveal = !selected && Boolean(route.id);
  resolveSelection(all);
  document.title = (selected ? brandOf(selected).name : TITLES[route.panel ?? route.view]) + ' · Schluckspecht';
  const isEmpty = view === 'favorites' && !favorites.length && !savedPlaces.length;
  renderHead(isEmpty ? null : data[source()]);
  renderPlaces();

  comparison.show({ view, all, best, fuel, place: settings.place, extending: data.list?.extending });
  const calculating = view === 'compare';
  $('hero').hidden = calculating && !$('comparison').hidden;
  $('others').hidden = calculating || !others.length;
  $('tip').hidden = view !== 'favorites' || !favorites.length || savedPlaces.length > 0;
  if ($('hero').hidden) return;
  const [title, content] = calculating && best
    ? ['Kein aktueller Preis', notice('Für den Vergleich fehlen aktuelle Preise oder Standorte.', 'Erneut versuchen', refresh)]
    : heroContent(all, compared);
  $('hero').classList.toggle('notice', calculating || !best);
  $('hero').classList.toggle('waiting', waiting && view !== 'favorites');
  $('hero-title').textContent = title;
  $('hero-body').replaceChildren(...content);
  const tip = !calculating && best && advice(best, fuel, loadHistory, compared);
  $('hero-advice').replaceChildren(...(tip ? [tip] : []));

  if (calculating) return;
  $('others-title').textContent = best ? `${others.length} weitere` : 'Alle Tankstellen';
  $('sort').hidden = others.length < 2;
  $('stations').replaceChildren(...others.map((s) => el('li', {}, stationRow(s, compared))));

  // The map needs a location before it can be centered.
  if (!waiting || view === 'favorites') {
    const outside = selected && !all.some((s) => s.id === selected.id);
    map.show({
      // Give earlier entries priority when price labels overlap.
      stations: outside ? [selected] : sortStations(all, fuel, 'price'),
      place: settings.place,
      radius: currentRadius(),
      whole: outside || view === 'favorites',
      fuel,
      level: (s) => (s === best ? 'top' : level(s)),
    });
  }
  renderSelection(all, compared, reveal);
}

const stationRow = (s, { best, level }) =>
  row(s, {
    fuel,
    place: settings.place,
    best,
    level,
    favorite: view !== 'favorites' && isFavorite(s),
    trend: view === 'favorites' && !s.osm && supports(s, fuel) && trend(s.id, fuel, s.updated ?? s.time),
  });

function stationDetails(s, onClose) {
  const grade = supports(s, fuel) ? fuel : s.country === 'AT' ? 'super95' : settings.fuel;
  return details(s, {
    fuel: grade,
    place: settings.place,
    tip: advice(s, grade, loadHistory),
    favorite: isFavorite(s),
    hours: s.country === 'AT' ? el('div', { class: 'hours-body' }, hoursContent(s.hours)) : hours(s.id),
    chart: !s.osm && chart.show(s.id, grade, s.updated ?? s.time),
    onFavorite: () => toggleFavorite(s),
    onClose,
  });
}

// Selected station on the map and in the mobile dialog.
function renderSelection(all, compared, reveal) {
  // Keep details open when a station is removed from Favorites and disappears from the list.
  const s = selected ? all.find((x) => x.id === selected.id) ?? selected : compared.best;
  const hidden = !s || (wide.matches ? !selected : view !== 'map');
  $('map-card').hidden = hidden;
  if (!hidden) $('map-card').replaceChildren(wide.matches ? stationDetails(s, closePanel) : stationRow(s, compared));
  map.select(s?.id ?? null, { reveal, covered: wide.matches ? $('map-card').offsetHeight : 0 });
  for (const link of $('stations').querySelectorAll('.row')) link.classList.toggle('active', link.dataset.id === selected?.id);

  const dialog = $('station-dialog');
  if (selected && !wide.matches && route.panel === 'station') {
    dialog.replaceChildren(stationDetails(s, () => dialog.close()));
    if (!dialog.open) {
      dialog.showModal();
      dialog.querySelector('h2').focus();
    }
  } else dialog.close();
}

// ---------- Browser navigation ----------
// Wide screens already show the map alongside the list.
function visibleView() {
  return wide.matches && route.view === 'map' ? 'list' : route.view;
}

function navigate(href, replace = false) {
  const url = new URL(href, location.href);
  if (url.href === location.href) {
    if (!route.panel) scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  const next = readRoute(url, route.view);
  // Selecting another price marker replaces the current map selection.
  const swap = next.panel && next.panel === route.panel;
  const from = swap ? history.state?.from : location.pathname + location.search;
  const state = next.panel ? { view: next.view, from } : null;
  if (swap || replace) history.replaceState(state, '', url);
  else history.pushState(state, '', url);
  showRoute();
}

function closePanel() {
  // Direct links have no previous entry within the app.
  if (history.state?.from) history.back();
  else navigate(views[route.view], true);
}

function showRoute() {
  const before = view;
  route = readRoute(new URL(location.href), history.state?.view);
  view = visibleView();
  // Confirm from the parent search entry so Back does not reopen it after picking a point.
  if (pendingPoint) {
    const point = pendingPoint;
    pendingPoint = null;
    if (route.panel === 'search') return setPlace(point);
  }
  if (before !== view) {
    if (before !== 'map') scroll[before] = scrollY;
    if (view === 'favorites') {
      listFilters = { country, chosenFuel };
      country = '';
      chosenFuel = null;
    } else if (before === 'favorites' && listFilters) {
      ({ country, chosenFuel } = listFilters);
    }
    error = null;
  }
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  selected = null;
  render();
  if (before !== view) {
    scrollTo(0, scroll[view] ?? 0);
    const result = data[source()];
    if (Date.now() - (result?.time ?? 0) > MAX_AGE || (result?.coverage?.more && !result.extending)) refresh();
  }
  if (route.panel === 'search') openPlaceDialog();
  if (route.panel === 'start') openStartDialog();
  if (route.panel === 'info') $('info-dialog').showModal();
}

// Clear the old station URL when starting a new search.
function clearSelection() {
  selected = null;
  if (!route.panel && route.view === view) return;
  const path = views[view];
  const back = history.state?.from === path;
  route = { view };
  if (back) history.back();
  else history.replaceState(null, '', path);
}

// For stations outside the search radius, look up the area around their public coordinates.
async function findLinkedStation(request) {
  let station;
  if (request.point) {
    request.loading = true;
    const params = around(request.point, 1);
    if (request.id.startsWith('at-')) params.country = 'AT';
    if (!request.id.startsWith('at-osm-')) params.quick = 1;
    try {
      const result = await api('stations', params);
      if (route !== request) return;
      station = result.stations.find((s) => s.id === request.id);
      if (station) {
        selected = {
          time: result.time, stale: result.stale, ...station, origin: request.point,
          showCountry: true, distance: distanceKm(settings.place, station),
        };
        request.external = true;
      }
    } catch (failure) {
      // Keep the link available for a retry after a temporary failure.
      if (route === request) toast(failure.message);
      return;
    } finally {
      request.loading = false;
    }
  }
  if (station) render();
  else {
    toast('Die verlinkte Tankstelle wurde nicht gefunden.');
    navigate(views[route.view], true);
  }
}

function resolveSelection(all) {
  if (!route.id || selected || route.loading) return;
  selected = all.find((s) => s.id === route.id);
  if (selected) checkStation(selected);
  else if (error || (data[source()] && !data[source()].extending)) findLinkedStation(route);
}

function openPlaceDialog() {
  $('search-message').textContent = '';
  $('place-dialog').showModal();
  // On mobile, focusing the input immediately would hide saved places behind the keyboard.
  $(wide.matches ? 'query' : 'place-title').focus();
}

function openStartDialog() {
  const dialog = $('start-dialog');
  startMap?.remove();
  dialog.showModal();
  startMap = createStartMap($('start-map'), settings.place, lastFix, ({ lat, lng }) => {
    const valid = lat >= 45 && lat <= 56 && lng >= 5 && lng <= 18;
    $('start-confirm').disabled = !valid;
    $('start-coordinates').textContent = valid
      ? lat.toFixed(5) + '° N · ' + lng.toFixed(5) + '° E' : 'Außerhalb des Suchgebiets';
  });
  $('start-map').focus({ preventScroll: true });
}

function openSaveDialog() {
  const saved = savedPlace();
  if (!saved && savedPlaces.length >= MAX_PLACES) {
    toast(`Mehr als ${MAX_PLACES} Orte sind nicht möglich.`);
    return;
  }
  const place = saved ?? { ...settings.place, radius: settings.radius };
  // Suggest the pinned address, falling back to the town of the nearest station.
  const [nearest] = sortStations(stations(), fuel, 'distance');
  const suggestion = (place.pinned && addressLabel(placeAddress, place, lastFix)) || tidy(nearest?.place);
  $('save-title').textContent = saved ? 'Gemerkter Ort' : 'Ort merken';
  $('save-name').value = !saved && [HERE, LAST_SEEN, MAP_CENTER, MAP_START].includes(place.name) ? suggestion : place.name;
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

const loadHistory = createHistoryLoader((params) => api('history', params));
const chart = createChart({
  load: loadHistory,
  range: settings.range,
  onRange(range) { settings.range = range; save('settings', settings); },
});
const trend = createTrends(loadHistory);
const hours = createHours((params) => api('hours', params));
const comparison = createComparison({
  settings,
  store: () => save('settings', settings),
  load: (body) => api('distances', {}, 'POST', body),
});

const map = createMap($('map'), {
  onSelect(id) {
    const station = stations().find((s) => s.id === id);
    if (station) navigate(stationLink(station, !wide.matches));
  },
  onMove(center) {
    $('search-here').hidden = view === 'favorites' || distanceKm(center, settings.place) < currentRadius() / 2;
    $('search-here').onclick = () => setPlace({ name: MAP_CENTER, ...center });
  },
});

// ---------- Data ----------
async function api(path, params, method = 'GET', bodyData) {
  let response;
  try {
    const query = new URLSearchParams(params);
    response = await fetch(`/api/${path}${query.size ? '?' + query : ''}`, {
      method,
      ...(bodyData && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bodyData) }),
    });
  } catch {
    throw new Error('Keine Verbindung. Prüfe dein Internet und versuch es noch einmal.');
  }
  renew(response.headers.get('X-Version'), () => !isDialogOpen());
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'Die Preise ließen sich nicht laden.');
  return body;
}

// The server polls prices near saved places while a device continues reporting them.
const reportPlaces = () => Promise.all(savedPlaces.map(({ lat, lng }) => api('watch', { lat, lng }, 'POST')));

const around = ({ lat, lng }, radius) => ({ lat, lng, radius });

async function fetchGermanFavorites(saved) {
  const { prices, ...rest } = await api('prices', { ids: saved.map((f) => f.id).join(',') });
  return {
    ...rest,
    stations: saved.map((f) => {
      const { status, ...values } = { e5: null, e10: null, diesel: null, ...prices[f.id] };
      return { ...f, ...values, isOpen: status === 'open' ? true : status === 'closed' ? false : null };
    }),
  };
}

// A local search may omit a grade that the station reports. Always match by station ID.
async function atStation(s) {
  const result = await api('stations', { ...around(s, 1), country: 'AT', quick: 1 });
  return result.stations.find((station) => station.id === s.id);
}

async function checkStation(s) {
  if (s.country !== 'AT' || s.osm || s.checked || (s.diesel != null && s.super95 != null)) return;
  const result = data[source()];
  const fresh = await atStation(s).catch(() => null);
  if (!fresh || result !== data[source()]) return;
  const row = result.stations.find((station) => station.id === s.id);
  if (!row) return;
  Object.assign(row, fresh, { unavailable: false });
  render();
}

async function fetchAustrianFavorites(saved) {
  const { stations, ...rest } = await api('stations', { ...around(saved[0].origin, REACH), country: 'AT', quick: 1 });
  const favorites = await Promise.all(saved.map(async (f) => {
    if (f.osm) return f;
    let current = stations.find((s) => s.id === f.id);
    if (!current?.checked && (current?.diesel == null || current?.super95 == null)) {
      current = await atStation(f).catch(() => null) ?? current;
    }
    return { origin: f.origin, ...(current ?? unavailable(f)) };
  }));
  return { ...rest, stations: favorites };
}

function unavailable(f) {
  return { ...f, isOpen: null, unavailable: true, e5: null, e10: null, super95: null, diesel: null };
}

// Load saved stations and the cheapest stations for each saved place. If one place fails, leave its
// price blank and keep the remaining results.
async function fetchFavorites() {
  let failure;
  const places = savedPlaces.map(async (place) => [place, await api('cheapest', { ...around(place, place.radius), quick: 1 }).catch((e) => { failure = e; })]);
  const groups = new Map();
  for (const f of favorites) {
    const key = f.country === 'AT' ? `${f.origin.lat}:${f.origin.lng}` : 'DE';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  const own = await Promise.all([...groups.entries()].map(async ([key, saved]) => {
    try {
      return await (key === 'DE' ? fetchGermanFavorites(saved) : fetchAustrianFavorites(saved));
    } catch (error) {
      return { time: Date.now(), warning: error.message, stations: saved.map(unavailable) };
    }
  }));
  const cheapest = new Map((await Promise.all(places)).filter(([, result]) => result));
  const results = [...own, ...cheapest.values()];
  if (!results.length && failure) throw failure;
  // Never compare sample and real prices in Favorites.
  const mixedDemo = results.some((r) => r.demo) && results.some((r) => !r.demo && r.stations.some((s) => s.country === 'AT'));
  if (mixedDemo) {
    for (const result of results) if (result.demo) result.stations = [];
  }
  const warnings = new Set(results.map((r) => r.warning).filter(Boolean));
  if (failure) warnings.add(failure.message);
  if (mixedDemo) warnings.add('Deutsche Beispieldaten sind neben echten Preisen ausgeblendet.');
  return {
    demo: !mixedDemo && results.some((r) => r.demo),
    warning: [...warnings].join(' '),
    time: Math.min(Date.now(), ...results.map((r) => r.time)),
    stale: results.some((r) => r.stale),
    stations: own.flatMap((r) => r.stations.map((s) => ({ time: r.time, stale: r.stale, ...s }))),
    cheapest,
  };
}

async function refresh() {
  if (waiting && source() === 'list') return;
  lookupAddress(settings.place);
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
    const params = around(settings.place, currentRadius());
    const result = target === 'favorites' ? await fetchFavorites() : await api('stations', { ...params, quick: 1 });
    if (id !== requestId) return;
    data[target] = result;
    if (result.coverage) {
      result.extending = true;
      try {
        do {
          render();
          const next = await api('stations', { ...params, country: 'AT', fuel });
          if (id !== requestId) return;
          result.stations = [...result.stations.filter((s) => s.country !== 'AT'), ...next.stations];
          result.coverage = next.coverage;
          result.stale ||= next.stale;
          result.time = Math.min(result.time, next.time);
          if (next.warning && !result.warning?.includes(next.warning)) {
            result.warning = [result.warning, next.warning].filter(Boolean).join(' ');
          }
        } while (result.coverage?.more && !document.hidden && target === source());
      } finally {
        result.extending = false;
      }
    }
    if (view === 'map' && !result.stations.length) toast(`Im Umkreis von ${currentRadius()} km gibt es keine Tankstelle.`);
  } catch (failure) {
    if (id !== requestId) return;
    // Keep previous prices visible when available. Otherwise, show the error in place of the list.
    if (!data[target] && target === source()) error = failure.message;
    if (data[target] || view === 'map') toast(failure.message);
  }
  $('refresh').disabled = false;
  // Refresh prices for linked stations outside the search radius too.
  if (target === source() && route.external && !route.loading) {
    const current = stations().find((s) => s.id === route.id);
    if (current) {
      selected = current;
      route.external = false;
    } else findLinkedStation(route);
  }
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
    const entry = { id, name, brand, street, houseNumber, postCode, place, lat, lng };
    if (s.country === 'AT') {
      entry.country = 'AT';
      entry.hours = s.hours;
      if (s.osm) entry.osm = true;
      entry.origin = s.origin ?? {
        lat: Number(settings.place.lat.toFixed(3)), lng: Number(settings.place.lng.toFixed(3)),
      };
    }
    favorites = [...favorites, entry];
  }
  save('favorites', favorites);
  if (view === 'favorites' && data.favorites) {
    const { stations: shown } = data.favorites;
    data.favorites.stations = isFavorite(s) ? [...shown, s] : shown.filter((f) => f.id !== s.id);
  } else {
    data.favorites = null;
  }
  render();
  // Restore focus after rebuilding the button.
  const container = $('station-dialog').open ? $('station-dialog') : $('map-card');
  container.querySelector('.star')?.focus();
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
  // The server rounds locations, so a nearby place may have shared this entry.
  reportPlaces().catch(() => {});
}

// Run a fresh search when the location or radius changes.
function searchAgain() {
  save('settings', settings);
  $('search-here').hidden = true;
  data.list = null;
  error = null;
  scroll.list = 0;
  scroll.compare = 0;
  if (view === 'list' || view === 'compare') scrollTo(0, 0);
  render();
  refresh();
}

function changePlace(place, followLocation = false) {
  stopLocating();
  placeAddress = null;
  if (!followLocation) lastFix = null;
  listFilters = null;
  country = '';
  chosenFuel = null;
  settings.place = place;
  settings.followLocation = followLocation;
  searchAgain();
}

// Show a selected place in the list even when the user chose it from Favorites.
function setPlace(place, followLocation = false) {
  if (view === 'favorites') {
    scroll.favorites = scrollY;
    view = 'list';
    if (!route.panel) {
      history.pushState(null, '', views.list);
      route = { view };
    }
  }
  clearSelection();
  $('query').value = '';
  $('places').replaceChildren();
  $('place-dialog').close();
  $('start-dialog').close();
  changePlace(place, followLocation);
}

function setRadius(radius) {
  clearSelection();
  const saved = savedPlace();
  if (saved) storePlaces(savedPlaces.map((p) => (p === saved ? { ...p, radius } : p)));
  else settings.radius = radius;
  searchAgain();
}

function setLocating(active) {
  for (const id of ['refresh', 'locate', 'locate-here']) $(id).disabled = active;
}

function stopLocating() {
  placeId++;
  waiting = false;
  setLocating(false);
}

// Fall back to the last location when geolocation fails.
function stayPut() {
  stopLocating();
  lastFix = null;
  placeAddress = null;
  if (settings.place.name === HERE) settings.place = { ...settings.place, name: LAST_SEEN };
  render();
  refresh();
}

// Find the device's current position. Set `asked` for an explicit request to switch to the list.
// Automatic updates preserve the current view.
async function follow(asked) {
  const id = ++placeId;
  setLocating(true);
  const here = await currentPosition().catch((failure) => failure);
  if (id !== placeId) return;
  setLocating(false);

  if (here instanceof Error) {
    if (waiting || !asked || settings.followLocation) stayPut();
    if ($('place-dialog').open) $('search-message').textContent = here.message;
    else toast(here.message);
    return;
  }
  lastFix = here;
  const place = { name: HERE, lat: here.lat, lng: here.lng };
  if (asked) setPlace(place, true);
  else if (waiting || settings.place.name !== HERE || moved(settings.place, here)) changePlace(place, true);
  else {
    renderHead(data[source()]);
    refresh();
  }
}

// In GPS mode, refresh the device location along with prices.
const refreshHere = () => (settings.followLocation ? follow() : refresh());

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
      return placeItem('pin', name, rest.join(', '), () => setPlace({ ...place, name }));
    }),
  );
}

// ---------- Event handlers ----------
for (const [name, change] of [
  ['fuel', (value) => {
    chosenFuel = value;
    if (view === 'favorites' && listFilters) listFilters.chosenFuel = value;
    if (value !== 'super95') settings.fuel = value;
    if (value === 'super95' || value === 'diesel') settings.atFuel = value;
    clearSelection();
  }],
  ['country', (value) => { country = value; chosenFuel = null; clearSelection(); }],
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
history.scrollRestoration = 'manual';
window.addEventListener('popstate', showRoute);
document.addEventListener('click', (event) => {
  const link = event.target.closest('a[data-route]');
  // Leave new tabs, the context menu and copying links to the browser.
  if (!link || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (link.id === 'compare-link') {
    scroll.compare = 0;
  }
  navigate(link.href);
});
$('refresh').addEventListener('click', refreshHere);
$('locate').addEventListener('click', () => follow(true));
$('locate-here').addEventListener('click', () => follow(true));
$('start-reset').addEventListener('click', () => startMap.reset());
$('start-confirm').addEventListener('click', () => {
  const point = { name: MAP_START, pinned: true, ...startMap.center() };
  if (history.state?.from !== '/search') return setPlace(point);
  pendingPoint = point;
  $('start-confirm').disabled = true;
  history.back();
});
$('start-dialog').addEventListener('close', () => {
  if ($('start-dialog').open) return;
  startMap?.remove();
  startMap = null;
});
$('search').addEventListener('submit', searchPlace);
$('save-place').addEventListener('click', openSaveDialog);

for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
  // Close the dialog when the user taps outside it.
  dialog.addEventListener('click', (event) => {
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    const inside = event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom;
    if (event.target === dialog && !inside) dialog.close();
  });
}
for (const [id, panel] of [['station-dialog', 'station'], ['place-dialog', 'search'], ['info-dialog', 'info'], ['start-dialog', 'start']]) {
  $(id).addEventListener('close', () => {
    if (!$(id).open && route.panel === panel && !(panel === 'station' && wide.matches)) closePanel();
  });
}
pullToClose($('station-dialog'));
pullToRefresh(refreshHere);

// Expire old recommendations even when the page stays open.
function removeExpiredAdvice() {
  for (const tip of document.querySelectorAll('.advice')) {
    if (Date.now() >= Number(tip.dataset.until)) tip.remove();
  }
}
setInterval(removeExpiredAdvice, MINUTE);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  removeExpiredAdvice();
  const result = data[source()];
  if (Date.now() - (result?.time ?? 0) <= MAX_AGE) {
    if (result?.coverage?.more && !result.extending) refresh();
    return;
  }
  if (!isDialogOpen() && settings.followLocation) follow();
  else refresh();
});
window.addEventListener('online', () => { if (error) refresh(); });
wide.addEventListener('change', () => {
  view = visibleView();
  render();
});

$('version').textContent = `Version ${version}`;
showRoute();
refreshHere();
keepCopy();
