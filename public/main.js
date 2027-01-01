import { advice } from './advice.js';
import { createChart } from './chart.js';
import { $, el, icon } from './dom.js';
import { createHistoryLoader } from './history.js';
import { createHours, hoursContent } from './hours.js';
import { createMap } from './map.js';
import { currentPosition, HERE, LAST_SEEN, restoreLocation } from './position.js';
import { asOf, comparePrices, countryOf, distanceKm, FUELS, FUELS_BY_COUNTRY, MAX_PLACES, REACH, sortStations, supports, tidy } from './stations.js';
import { pullToClose, pullToRefresh } from './touch.js';
import { createTrends } from './trend.js';
import { keepCopy, renew } from './update.js';
import { version } from './version.js';
import { bestStation, details, notice, placeItem, placeTile, row } from './views.js';

const MINUTE = 60_000;
const MAX_AGE = 5 * MINUTE;
const MAX_FAVORITES = 50;
const RADII = [2, 5, 10, 15, 25];
const SAME_PLACE = 0.2; // Kilometer, der eigene Standort schwankt.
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

const previous = load('settings', {});
const settings = {
  fuel: 'e5',
  radius: 10,
  sort: 'price',
  range: 'day',
  ...previous,
  ...restoreLocation(previous),
};
// Die bevorzugte Benzinsorte bleibt beim Grenzübertritt je Land erhalten.
settings.atFuel ??= settings.fuel === 'diesel' ? 'diesel' : 'super95';
let fuel = settings.fuel;
let country = '';
let chosenFuel = null;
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
let waiting = settings.followLocation;
// Die Tankstelle auf der Karte, 'auto' steht für die günstigste.
let selected = 'auto';
// Die Tankstelle im Fenster, nur auf dem Handy
let opened = null;

const source = () => (view === 'favorites' ? 'favorites' : 'list');
const isFavorite = (s) => favorites.some((f) => f.id === s.id);
const isDialogOpen = () => Boolean(document.querySelector('dialog[open]'));
// Solange der Standort fehlt, steht noch kein Ort fest.
const savedPlace = () => (waiting ? undefined : savedPlaces.find((place) => distanceKm(place, settings.place) < SAME_PLACE));
// Jeder gemerkte Ort hat seinen eigenen Umkreis, überall sonst gilt der aus den Einstellungen.
const currentRadius = () => savedPlace()?.radius ?? settings.radius;
// Jede Tankstelle weiß, von wann ihr Preis ist. In den Details kann eine stehen, die
// gar nicht mehr zur Liste gehört.
function stations() {
  const { time, stale, stations: found = [] } = data[source()] ?? {};
  const showCountry = found.some((s) => s.country === 'AT');
  return found.filter((s) => !country || countryOf(s) === country)
    .map((s) => ({ time, stale, ...s, showCountry, distance: distanceKm(settings.place, s) }));
}

// ---------- Darstellung ----------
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

function renderHead(result) {
  const saved = savedPlace();
  const place = settings.followLocation ? settings.place : saved ?? settings.place;
  const name = waiting ? HERE : place.name;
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
      bestStation(best, { fuel, average, onOpen: () => open(best) }),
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
  for (const button of document.querySelectorAll('nav button')) button.setAttribute('aria-current', String(button.dataset.view === view));
  const isEmpty = view === 'favorites' && !favorites.length && !savedPlaces.length;
  renderHead(isEmpty ? null : data[source()]);
  renderPlaces();

  const [title, content] = heroContent(all, compared);
  $('hero').classList.toggle('notice', !best);
  $('hero').classList.toggle('waiting', waiting && view !== 'favorites');
  $('hero-title').textContent = title;
  $('hero-body').replaceChildren(...content);
  const tip = best && advice(best, fuel, loadHistory, true);
  $('hero-advice').replaceChildren(...(tip ? [tip] : []));

  $('others').hidden = !others.length;
  $('others-title').textContent = best ? `${others.length} weitere` : 'Alle Tankstellen';
  $('sort').hidden = others.length < 2;
  $('stations').replaceChildren(...others.map((s) => el('li', {}, stationRow(s, compared))));
  $('tip').hidden = view !== 'favorites' || !favorites.length || savedPlaces.length > 0;

  // Ohne Standort hat die Karte noch keine Mitte.
  if (!waiting || view === 'favorites') {
    map.show({
      // Was vorn steht, behält bei Platzmangel sein Preisschild.
      stations: sortStations(all, fuel, 'price'),
      place: settings.place,
      radius: currentRadius(),
      whole: view === 'favorites',
      fuel,
      level: (s) => (s === best ? 'top' : level(s)),
    });
  }
  renderSelection();
}

const stationRow = (s, { best, level }) =>
  row(s, {
    fuel,
    best,
    level,
    favorite: view !== 'favorites' && isFavorite(s),
    trend: view === 'favorites' && !s.osm && supports(s, fuel) && trend(s.id, fuel, s.updated ?? s.time),
    onOpen: () => open(s),
  });

function stationDetails(s, onClose) {
  const grade = supports(s, fuel) ? fuel : s.country === 'AT' ? 'super95' : settings.fuel;
  return details(s, {
    fuel: grade,
    tip: advice(s, grade, loadHistory),
    favorite: isFavorite(s),
    hours: s.country === 'AT' ? el('div', { class: 'hours-body' }, hoursContent(s.hours)) : hours(s.id),
    chart: !s.osm && chart.show(s.id, grade, s.updated ?? s.time),
    onFavorite: () => toggleFavorite(s),
    onClose,
  });
}

// Die Tankstelle auf der Karte und das Fenster auf dem Handy
function renderSelection(reveal = false) {
  const all = stations();
  const compared = comparePrices(all, fuel);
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
  if (station) checkStation(station);
}

function open(station) {
  if (wide.matches) return select(station);
  opened = station;
  renderSelection();
  $('station-dialog').showModal();
  $('station-dialog').querySelector('h2').focus();
  checkStation(station);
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
  const [nearest] = sortStations(stations(), fuel, 'distance');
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

const loadHistory = createHistoryLoader((params) => api('history', params));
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

// In der Auswahl am Suchort kann genau die Sorte fehlen, für die die
// Station selbst eine Meldung liefert. Immer über die ID zuordnen.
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

// Die gemerkten Tankstellen und zu jedem gemerkten Ort die günstigsten. Klappt ein
// Ort nicht, fehlt auf seiner Kachel der Preis, der Rest steht trotzdem da.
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
  // Auch in den Favoriten nie Beispielpreise und echte Preise vergleichen.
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

function changePlace(place, followLocation = false) {
  stopLocating();
  country = '';
  chosenFuel = null;
  settings.place = place;
  settings.followLocation = followLocation;
  searchAgain();
}

// Einen gewählten Ort zeigt die Liste, auch von den Favoriten aus.
function setPlace(place, followLocation = false) {
  if (view === 'favorites') {
    scroll.favorites = scrollY;
    view = 'list';
  }
  $('place-dialog').close();
  changePlace(place, followLocation);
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
  if (next === 'favorites' || view === 'favorites') { country = ''; chosenFuel = null; }
  view = next;
  selected = 'auto';
  error = null;
  render();
  scrollTo(0, scroll[view] ?? 0);
  const result = data[source()];
  if (Date.now() - (result?.time ?? 0) > MAX_AGE || (result?.coverage?.more && !result.extending)) refresh();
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
    setPlace({ name: HERE, ...here }, true);
  } else if (waiting || settings.place.name !== HERE || distanceKm(here, settings.place) > SAME_PLACE) {
    changePlace({ name: HERE, ...here }, true);
  } else {
    refresh();
  }
}

// Am eigenen Standort gehört zum Aktualisieren auch, wo der inzwischen ist.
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
  ['fuel', (value) => {
    chosenFuel = value;
    if (value !== 'super95') settings.fuel = value;
    if (value === 'super95' || value === 'diesel') settings.atFuel = value;
    selected = 'auto';
  }],
  ['country', (value) => { country = value; chosenFuel = null; selected = 'auto'; }],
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

// Auch auf einer lange geöffneten Seite keine veralteten Tanktipps stehen lassen.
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
  if (wide.matches && view === 'map') view = 'list';
  $('station-dialog').close();
  render();
});

$('show-info').addEventListener('click', () => $('info-dialog').showModal());
$('version').textContent = `Version ${version}`;
render();
refreshHere();
keepCopy();
