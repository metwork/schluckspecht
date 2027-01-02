import { $, el, icon, logoNode, priceNode } from './dom.js';
import { brandOf, cityOf, FUELS, kilometers, priceText, streetOf, supports } from './stations.js';
import { candidates, DEFAULT_TRIP, MAX_LITERS, MIN_LITERS, nextBatch, rankTrips, tripSettings, visibleBands, volumeLeaders } from './trip.js';
import { routeLink } from './views.js';

const DAY = 86_400_000;
const VISIBLE = 6;
const eur = (cents) => (cents / 100).toFixed(2).replace('.', ',') + ' €';
const money = (cents) => cents < 100 ? cents + ' Cent' : eur(cents);
const km = (meters) => meters < 100 ? meters + ' m' : kilometers(meters / 1000);
const address = (s) => streetOf(s) || cityOf(s);
const name = (s) => brandOf(s).name;
const point = (s) => [+s.lat.toFixed(5), +s.lng.toFixed(5)];
const key = (s) => point(s).join(',');
const fullName = (s) => [name(s), address(s)].filter(Boolean).join(' · ');
const short = (s, other) => name(s) === name(other) ? fullName(s) : name(s);
const fillLabel = (row, liters) => liters + ' l × ' + priceText(row.price) + ' €/l';
const driveLabel = (row) => 'Fahrt · ' + km(row.meters);

function stationName(s, caption) {
  return el('span', { class: 'trip-station', title: fullName(s) }, logoNode(s),
    el('span', {}, el('b', {}, name(s)), el('small', {}, [caption, address(s)].filter(Boolean).join(' · '))));
}

function excluded(s, fuel) {
  if (s.isOpen === false) return 'Geschlossen';
  if (!supports(s, fuel)) return 'Andere Sorte';
  if (!s[fuel] || s.unavailable) return 'Kein Preis';
  if (s.stale) return 'Veraltet';
  if (!s.isOpen) return 'Status unbekannt';
  return 'Kein Standort';
}

// Keep large lists of excluded stations out of the slider's render path.
function showGroup(id, title, rows, renderRow) {
  const group = $(id);
  group.hidden = !rows.length;
  group.querySelector('summary').replaceChildren(title, icon('down'));
  const contents = group.querySelector('ul');
  group.ontoggle = () => contents.replaceChildren(...(group.open ? rows.map(renderRow) : []));
  if (group.open) group.ontoggle();
}

function showWinner({ best, tie, uncertain, shorter, alternative }, liters, busy, place) {
  const title = $('compare-title');
  title.classList.toggle('pending', uncertain);
  $('trip-bills').hidden = !best;
  $('trip-alternative').hidden = !alternative;
  if (!best) {
    title.textContent = 'Clever tanken';
    $('trip-result').replaceChildren(el('strong', {}, busy ? 'Berechne Fahrstrecken …' : 'Keine Fahrstrecke verfügbar'),
      el('p', {}, 'Für den Gesamtpreis brauchen wir den Hin- und Rückweg.'));
    return;
  }
  title.replaceChildren(icon(uncertain ? 'clock' : 'check'),
    (uncertain ? 'Bisher am günstigsten' : 'Am günstigsten') + ' für ' + liters + ' Liter');
  $('trip-result').replaceChildren(stationName(best.station), el('strong', {}, eur(best.total)),
    el('p', {}, 'Inklusive Hin- und Rückfahrt'), routeLink(best.station, place));
  const part = (symbol, text, amount) => el('div', {}, icon(symbol),
    el('span', {}, el('small', {}, text), el('b', {}, eur(amount))));
  $('trip-bills').replaceChildren(part('pump', fillLabel(best, liters), best.fill),
    el('span', { 'aria-hidden': 'true' }, '+'), part('drive', driveLabel(best), best.drive));

  if (!alternative) return;
  const delta = alternative.total - best.total;
  const distance = best.meters - alternative.meters;
  const other = short(alternative.station, best.station);
  let heading = other + ' kostet ' + money(delta) + ' mehr';
  let caption = [fullName(alternative.station), km(alternative.meters) + ' gesamt'].join(' · ');
  if (tie) {
    const recommended = short(best.station, alternative.station);
    heading = recommended + ' und ' + other + ' kosten je ' + eur(best.total);
    caption = distance ? 'Zu ' + recommended + ' fährst du ' + km(-distance) + ' weniger.' : 'Beide Wege sind gleich lang.';
  } else if (shorter) {
    heading = km(distance) + ' kürzer für ' + money(delta) + ' mehr';
    caption = fullName(alternative.station) + ' · ' + eur(alternative.total);
  }
  $('trip-alternative').replaceChildren(el('span', {}, icon('drive')),
    el('span', {}, el('b', {}, heading), el('small', {}, caption)), icon('down'));
}

function explanation(row, best, liters) {
  const line = (label, amount) => el('div', {}, label, el('b', {}, eur(amount)));
  const diff = (n) => n === 0 ? 'gleich viel' : money(Math.abs(n)) + (n > 0 ? ' mehr' : ' weniger');
  const note = row === best ? 'Günstigste berechnete Tankfüllung inklusive Hin- und Rückfahrt.'
    : 'Gegenüber ' + short(best.station, row.station) + ' zahlst du an der Säule ' + diff(row.fill - best.fill)
      + ' und für die Fahrt ' + diff(row.drive - best.drive) + '.';
  return el('div', { class: 'trip-explainer' }, el('strong', {}, fullName(row.station)),
    line(fillLabel(row, liters), row.fill), line(driveLabel(row), row.drive), el('p', {}, note));
}

function showPeriods({ bands, winner }, liters, select, expanded) {
  const periods = $('trip-periods');
  $('trip-leader').hidden = !winner;
  $('trip-ranges').hidden = !!winner || !bands[0].station;
  if (winner) {
    $('trip-leader').replaceChildren(icon('bulb'), el('span', { title: fullName(winner) },
      el('strong', {}, name(winner)), ' ist unsere Empfehlung für alle Tankmengen.'));
  }
  if ($('trip-ranges').hidden) {
    periods.replaceChildren();
    return;
  }
  const compact = visibleBands(bands, liters);
  const visible = expanded ? bands : compact;
  const more = $('trip-periods-more');
  more.hidden = compact.length === bands.length;
  more.setAttribute('aria-expanded', expanded);
  more.querySelector('span').textContent = expanded ? 'Weniger anzeigen' : 'Alle anzeigen';
  $('trip-period-note').hidden = !visible.some((band) => band.uncertain);
  const focused = periods.contains(document.activeElement) ? Number(document.activeElement.value) : null;
  periods.replaceChildren(...visible.map(({ start, end, station, uncertain }) => {
    const amount = Math.max(start, Math.min(end, liters));
    const range = start + (start === end ? '' : '–' + end) + ' l';
    const label = fullName(station);
    return el('button', { type: 'button', value: amount, 'aria-pressed': amount === liters, title: label,
      'aria-label': range + (uncertain ? ' · vorläufig' : '') + ' · ' + label, onclick: () => select(amount) },
    el('small', {}, range, uncertain && icon('clock')),
    el('span', {}, name(station), amount === liters && icon('check')));
  }));
  if (focused != null) {
    const index = visible.findIndex(({ start, end }) => start <= focused && focused <= end);
    periods.children[index]?.focus({ preventScroll: true });
  }
}

export function createComparison({ settings, store, load }) {
  Object.assign(settings, tripSettings(settings));
  let origin, view, fuel, extending, timer, expanded;
  let routes = new Map();
  const retry = new Set();
  let list = [];
  let loading = false;
  let failure = '';
  let showAll = false;
  let showAllBands = false;

  function showRows(rank, busy) {
    const { ranked, unranked, best, uncertain, alternative } = rank;
    const count = $('trip-count');
    count.classList.toggle('pending', !!unranked.length || extending);
    count.replaceChildren(icon(unranked.length || extending ? 'clock' : 'check'),
      ranked.length + ' von ' + list.length + (list.length === 1 ? ' Strecke' : ' Strecken'));
    let note = 'Aufpreis gegenüber Platz 1 · Tippe auf eine Zeile für die Rechnung.';
    if (busy) note = uncertain ? 'Die Rangliste ist vorläufig. Wir prüfen weitere Strecken.' : 'Platz 1 steht fest. Wir prüfen weitere Strecken.';
    else if (uncertain) note = best ? 'Fahrstrecken fehlen. Platz 1 kann sich noch ändern.' : 'Ohne vollständige Fahrtstrecken ist keine Rangliste möglich.';
    else if (unranked.length) note = 'Stationen ohne Fahrstrecke sind schon ohne Fahrt teurer als Platz 1.';
    $('trip-note').textContent = note;
    const rows = $('trip-rows');
    const focused = rows.contains(document.activeElement) && document.activeElement.closest('li')?.dataset.id;
    const visible = showAll ? ranked : ranked.slice(0, VISIBLE);
    rows.replaceChildren(...visible.map((row, i) => {
      const first = row === best;
      const label = first ? (uncertain ? 'Bisher vorn' : 'Empfohlen') : row.total > best.total ? '+' + eur(row.total - best.total) : '';
      const open = expanded === row.station.id;
      const control = el('button', { class: 'trip-line', type: 'button', 'aria-expanded': open,
        'aria-controls': 'bill-' + i, onclick: () => {
          expanded = open ? undefined : row.station.id;
          showRows(rank, busy);
        } }, el('span', { class: 'trip-place' }, i + 1), stationName(row.station, km(row.meters)), priceNode(row.price),
      el('span', { class: 'trip-cost' }, el('b', {}, eur(row.total)), label && el('small', {}, label)), icon('down'));
      const detail = el('div', { id: 'bill-' + i, hidden: open ? null : '' }, open && explanation(row, best, settings.liters));
      return el('li', { class: first ? 'first' : null, 'data-id': row.station.id },
        control, routeLink(row.station, settings.place, true), detail);
    }));
    const findRow = (id) => [...rows.children].find((item) => item.dataset.id === id)?.firstElementChild;
    if (focused) findRow(focused)?.focus({ preventScroll: true });
    $('trip-alternative').onclick = () => {
      if (!alternative) return;
      expanded = alternative.station.id;
      if (!visible.includes(alternative)) showAll = true;
      display();
      const target = findRow(expanded);
      target.focus({ preventScroll: true });
      target.parentElement.scrollIntoView({ block: 'center' });
    };
    const more = $('trip-all');
    more.hidden = !ranked.length || (ranked.length <= VISIBLE && (list.length <= VISIBLE || unranked.every((row) => row.attempted)));
    more.setAttribute('aria-expanded', showAll);
    more.replaceChildren(showAll ? 'Weniger anzeigen' : 'Alle ' + list.length + ' Stationen anzeigen', icon('down'));
    const n = unranked.length;
    showGroup('trip-missing', n + (n === 1 ? ' Station' : ' Stationen') + ' ohne Fahrstrecke', unranked,
      (row) => el('li', {}, stationName(row.station, priceText(row.price) + ' €/l'),
        el('small', {}, row.attempted ? 'Keine Route' : best && row.fill > best.total ? 'Schon ohne Fahrt teurer' : 'Strecke offen'),
        routeLink(row.station, settings.place, true)));
  }

  function display() {
    clearTimeout(timer);
    const preview = view === 'list';
    if (!list.length || (preview ? $('compare-link').hidden : view !== 'compare')) return;
    const rank = rankTrips(list, fuel, settings, (s) => routes.get(key(s))?.route);
    if (extending) rank.uncertain = true;
    const periods = preview ? null : volumeLeaders(rank, extending);
    const canLoad = !extending && !failure && !loading && (!preview || !list.some((s) => routes.has(key(s))));
    const needed = periods?.needed ?? new Set();
    if (retry.size) for (const s of list) if (retry.has(key(s))) needed.add(s);
    const targets = canLoad ? nextBatch(rank, { preview, top: VISIBLE, all: showAll, needed }) : [];
    if (targets.length) timer = setTimeout(() => fetchRoutes(targets), 180);
    if (preview) {
      $('compare-hint').textContent = settings.liters + ' l mit Fahrt · ' + (rank.best
        ? (rank.uncertain ? 'Bisher ' : '') + name(rank.best.station) + ' für ' + eur(rank.best.total)
        : 'Gesamtkosten ansehen');
      return;
    }
    const busy = extending || loading || targets.length > 0;
    showWinner(rank, settings.liters, busy, settings.place);
    showRows(rank, busy);
    showPeriods(periods, settings.liters, selectLiters, showAllBands);
    $('trip-formula').textContent = 'Wir addieren zur Tankfüllung die Spritkosten für Hin- und Rückfahrt ab dem gewählten Suchort. '
      + 'Für alle Fahrten gilt derselbe Preis von ' + priceText(rank.reference) + ' €/l für ' + FUELS[fuel]
      + ' an der nach Luftlinie nächsten geöffneten Station mit Preis. Wir runden beide Beträge einzeln auf Cent. '
      + 'Zeit, Maut und Verschleiß bleiben außen vor. Bei Gleichstand steht die kürzere Fahrt zuerst.';
    const missing = rank.unranked.filter((row) => row.attempted);
    const warning = failure || (missing.length ? 'Für einzelne Stationen fehlt eine befahrbare Route.' : '');
    $('trip-error').hidden = !warning || busy;
    if (warning) $('trip-error').replaceChildren(warning, el('button', {
      type: 'button', class: 'ghost', onclick: () => {
        for (const { station } of missing) {
          routes.delete(key(station));
          retry.add(key(station));
        }
        failure = '';
        display();
      },
    }, 'Erneut versuchen'));
  }

  // Cache by destination for the current origin. A late response cannot overwrite a new origin.
  async function fetchRoutes(targets) {
    const cache = routes;
    const unique = new Map(targets.map((s) => [key(s), point(s)]));
    loading = true;
    try {
      const { trips } = await load({ origin, destinations: [...unique.values()] });
      if (cache !== routes) return;
      [...unique.keys()].forEach((k, i) => {
        cache.set(k, { route: trips[i] ?? null, time: Date.now() });
        retry.delete(k);
      });
    } catch (error) {
      if (cache === routes && list.some((s) => unique.has(key(s)))) failure = error.message;
    } finally {
      if (cache === routes) {
        loading = false;
        display();
      }
    }
  }

  function show(state) {
    const start = point(state.place);
    if (String(start) !== String(origin)) {
      origin = start;
      routes = new Map();
      retry.clear();
      loading = false;
      failure = '';
      expanded = undefined;
      showAll = false;
      showAllBands = false;
    }
    if (fuel !== state.fuel || view !== state.view) showAllBands = false;
    if (fuel !== state.fuel || view !== state.view || !list.length) failure = '';
    view = state.view;
    fuel = state.fuel;
    extending = !!state.extending;
    for (const [k, item] of routes) if (Date.now() - item.time >= DAY) routes.delete(k);
    list = view === 'compare' || view === 'list' ? candidates(state.all, fuel) : [];
    $('comparison').hidden = view !== 'compare' || !list.length;
    $('compare-link').hidden = view !== 'list' || !list.length || !state.best;
    if (!$('comparison').hidden) {
      const included = new Set(list);
      const rest = state.all.filter((s) => !included.has(s));
      showGroup('trip-excluded', rest.length + ' außerhalb der Rangliste', rest, (s) => el('li', {},
        stationName(s, kilometers(s.distance) + ' Luftlinie'), el('small', {}, excluded(s, fuel)), routeLink(s, settings.place, true)));
    }
    display();
  }

  function selectLiters(liters) {
    settings.liters = liters;
    store();
    showAmount();
    display();
  }

  function showAmount() {
    const { liters } = settings;
    $('liters').value = liters;
    $('liters').setAttribute('aria-valuetext', liters + ' Liter');
    $('liters').style.setProperty('--pos', (liters - MIN_LITERS) / (MAX_LITERS - MIN_LITERS) * 100 + '%');
    $('amount').textContent = liters + ' l';
    for (const tick of $('quantities').children) tick.setAttribute('aria-pressed', Number(tick.value) === liters);
  }

  function restoreConsumption() {
    $('consumption').value = settings.consumption.toFixed(1).replace('.', ',');
    $('consumption').removeAttribute('aria-invalid');
    $('trip-invalid').hidden = true;
  }

  $('trip-all').onclick = () => {
    showAll = !showAll;
    display();
  };
  $('trip-periods-more').onclick = () => {
    showAllBands = !showAllBands;
    display();
  };
  for (let n = MIN_LITERS; n <= MAX_LITERS; n += 5) {
    $('quantities').append(el('button', { type: 'button', value: n, 'aria-label': n + ' Liter', onclick: () => selectLiters(n) }, n));
  }
  showAmount();
  restoreConsumption();
  $('liters').oninput = () => selectLiters($('liters').valueAsNumber);
  $('consumption').oninput = () => {
    const input = $('consumption');
    const value = Number(input.value.replace(',', '.'));
    const valid = /^\d{1,2}([.,]\d?)?$/.test(input.value) && value >= 1 && value <= 40;
    input.setAttribute('aria-invalid', !valid);
    $('trip-invalid').hidden = valid;
    if (!valid) return;
    settings.consumption = value;
    store();
    display();
  };
  $('consumption').onblur = restoreConsumption;
  $('trip-reset').onclick = () => {
    Object.assign(settings, DEFAULT_TRIP);
    store();
    showAmount();
    restoreConsumption();
    display();
  };
  return { show };
}
