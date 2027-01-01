import { $, el, icon, logoNode, priceNode } from './dom.js';
import { brandOf, cityOf, FUELS, kilometers, priceText, sortStations, streetOf, supports } from './stations.js';
import { BATCH_SIZE, breakEven, candidates, choosePair, cost, DEFAULT_TRIP, tripSettings } from './trip.js';

const DAY = 86_400_000;
const eur = (cents) => (cents / 100).toFixed(2).replace('.', ',') + ' €';
const km = (meters) => kilometers(meters / 1000);
const address = (s) => streetOf(s) || cityOf(s);
const name = (s) => brandOf(s).name;
const point = (s) => [+s.lat.toFixed(5), +s.lng.toFixed(5)];
const key = (s) => point(s).join(',');
const short = (s, other) => name(s) === name(other) ? [name(s), address(s)].filter(Boolean).join(' · ') : name(s);

function stationName(s, caption) {
  return el('span', { class: 'trip-station' }, logoNode(s),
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

function summary([a, b], [first, second], liters) {
  const count = 'Bei ' + liters + ' l ';
  const other = short(b, a);
  if (first.total == null || second.total == null) {
    const diff = second.fill - first.fill;
    return diff ? count + 'an der Säule ' + eur(diff) + ' günstiger als ' + other + '. Fahrtkosten offen.'
      : 'Gleicher Literpreis wie bei ' + other + '. Fahrtkosten vergleichen.';
  }
  const saving = second.total - first.total;
  if (!saving) return count + 'inklusive Fahrt gleich teuer wie ' + other + '.';
  return count + 'inklusive Fahrt ' + eur(Math.abs(saving)) + (saving > 0 ? ' günstiger' : ' teurer') + ' als ' + other + '.';
}

function threshold([a, b], [first, second], fuel) {
  const crossing = breakEven(a[fuel], b[fuel], first.drive, second.drive);
  if (crossing) {
    const [far, near] = crossing.cheaper ? [b, a] : [a, b];
    return [el('strong', {}, 'Ab ' + crossing.liters + (crossing.liters === 1 ? ' Liter ' : ' Litern ')),
      'ist ' + short(far, near) + ' inklusive Fahrt günstiger als ' + short(near, far) + '.'];
  }
  if (first.drive === second.drive && a[fuel] === b[fuel]) return ['Beide Stationen kosten bei jeder Tankmenge gleich viel.'];
  if (first.drive === second.drive) return ['Bei gleichen Fahrtkosten entscheidet der Literpreis.'];
  if (a[fuel] === b[fuel]) return ['Bei gleichem Literpreis entscheidet die kürzere Fahrt.'];
  return ['Die kürzere Fahrt hat auch den günstigeren Literpreis.'];
}

function showResult(pair, bills, fuel, loading) {
  const result = $('trip-result');
  const hint = $('threshold');
  const [a, b] = pair;
  const [first, second] = bills;
  if (!b || bills.some((bill) => bill.total == null)) {
    const title = !b ? 'Eine Station mit Preis' : loading ? 'Fahrstrecken werden berechnet …' : 'Fahrstrecke fehlt';
    result.replaceChildren(el('strong', {}, title),
      el('p', {}, b ? 'Für den Vergleich brauchen wir beide Fahrstrecken.' : 'Vergrößere den Umkreis oder wechsle die Sorte.'));
    hint.hidden = true;
    return;
  }
  const saving = second.total - first.total;
  const [winner, other] = saving > 0 ? pair : [b, a];
  const difference = (first.meters - second.meters) * (saving > 0 ? 1 : -1);
  result.replaceChildren(
    el('strong', {}, saving ? 'Bei ' + short(winner, other) + ' sparst du' : 'Beide kosten je'),
    el('b', {}, eur(saving ? Math.abs(saving) : first.total)),
    el('p', {}, !saving ? 'Inklusive Hin- und Rückfahrt.' :
      difference ? 'Du fährst ' + km(Math.abs(difference)) + (difference > 0 ? ' mehr' : ' weniger') + ' als zu ' + short(other, winner) + '.'
        : 'Gleiche Strecke wie zu ' + short(other, winner) + '.'),
  );
  hint.hidden = false;
  hint.replaceChildren(...threshold(pair, bills, fuel));
}

function showBills(pair, bills, fuel, liters) {
  const line = (label, value, className) => el('tr', { class: className }, el('td', {}, label),
    ...pair.map((s, i) => el('td', {}, value(s, bills[i]))));
  const better = Math.min(...bills.map((bill) => bill.total));
  $('trip-bills').replaceChildren(
    line('Literpreis', (s) => priceNode(s[fuel])),
    line(liters + ' Liter', (s, bill) => eur(bill.fill)),
    line('Hin & zurück', (s, bill) => bill.meters == null ? '–' : km(bill.meters)),
    line('Fahrtkosten', (s, bill) => bill.drive == null ? '–' : '+ ' + eur(bill.drive)),
    line('Gesamt', (s, bill) => bill.total == null ? '–' :
      el('b', { class: bills.length === 2 && bill.total === better && bills[0].total !== bills[1].total ? 'winner' : null }, eur(bill.total)), 'trip-total'),
  );
}

// Keep the comparison independent of the map and its station selection.
export function createComparison({ settings, store, load }) {
  Object.assign(settings, tripSettings(settings));
  let sort = ['total', 'price', 'distance'].includes(settings.tripSort) ? settings.tripSort : 'total';
  let origin, view, list, fuel, reference, timer, frame;
  let routes = new Map();
  let selected = [];
  let loading = false;
  let failure = '';
  let failed = [];
  const trip = (s) => routes.get(key(s))?.route;
  const bill = (s) => cost(s[fuel], trip(s), settings, reference);
  const pair = () => choosePair(list, view === 'compare' ? selected : []).filter(Boolean);

  function picker(s, index) {
    const cell = $(index ? 'choice-b' : 'choice-a');
    if (!s) {
      cell.replaceChildren();
      return;
    }
    const select = el('select', { 'aria-label': 'Tankstelle ' + (index ? 'B' : 'A') + ' wählen' },
      ...list.map((station) => el('option', { value: station.id },
        [name(station), address(station), cityOf(station), priceText(station[fuel]) + ' €/l'].filter(Boolean).join(' · '))));
    select.value = s.id;
    select.onchange = () => {
      changePair(index, select.value);
      cell.querySelector('select').focus({ preventScroll: true });
    };
    cell.replaceChildren(el('label', { class: 'trip-choice' }, logoNode(s), el('span', {}, name(s)), icon('down'), select),
      el('small', { title: address(s) }, address(s)));
  }

  function changePair(index, id) {
    const ids = pair().map((s) => s.id);
    if (ids[1 - index] === id) ids.reverse();
    else ids[index] = id;
    selected = ids;
    failure = '';
    failed = [];
    display(true);
    schedule();
  }

  function stationList(chosen) {
    const rows = list.map((s) => ({ s, ...bill(s) }));
    if (sort === 'distance') rows.sort((a, b) => (a.meters ?? Infinity) - (b.meters ?? Infinity) || a.s.distance - b.s.distance);
    if (sort === 'total') rows.sort((a, b) => (a.total ?? Infinity) - (b.total ?? Infinity));
    const known = rows.filter((s) => s.total != null);
    $('trip-count').textContent = list.length === 1 ? '1 Tankstelle' : list.length + ' Tankstellen';
    $('trip-note').textContent = (list.length > 1 ? 'Wähle die zweite Tankstelle aus der Liste. ' : '')
      + known.length + ' von ' + list.length + ' mit Fahrstrecke.';
    const current = new Map(chosen.map((s, i) => [s.id, i ? 'B' : 'A']));
    const totals = chosen.map((s) => bill(s).total);
    const winner = totals.length === 2 && totals[0] !== totals[1] ? Math.min(...totals) : null;
    $('trip-rows').replaceChildren(...rows.map(({ s, meters, total }) => {
      const label = current.get(s.id);
      const caption = meters == null ? kilometers(s.distance) + ' Luftlinie' : km(meters) + ' gesamt';
      const text = total == null ? (routes.has(key(s)) ? 'Kein Weg' : '–') : eur(total);
      const costNode = el('span', { class: 'trip-cost' }, text, label && el('small', {}, 'Station ' + label));
      return el('li', {}, el('button', {
        type: 'button', class: label && total === winner ? 'trip-line winner' : 'trip-line',
        'data-choice': label, 'data-id': s.id, disabled: label ? '' : null,
      }, stationName(s, caption), priceNode(s[fuel]), costNode));
    }));
    $('trip-more').hidden = !list.some((s) => !routes.has(key(s))) || Boolean(failure);
    $('trip-more').disabled = loading;
    $('trip-more').textContent = loading ? 'Berechne Fahrstrecken …' : 'Weitere Strecken berechnen';
  }

  function display(rebuild = false) {
    if (!list?.length || (view !== 'compare' && view !== 'list')) return;
    const chosen = pair();
    const bills = chosen.map(bill);
    if (view === 'list') {
      if (chosen.length === 2) $('compare-hint').textContent = summary(chosen, bills, settings.liters);
      return;
    }
    $('amount').textContent = settings.liters + ' l';
    $('liters').setAttribute('aria-valuetext', settings.liters + ' Liter');
    if (rebuild) {
      picker(chosen[0], 0);
      picker(chosen[1], 1);
    }
    const pending = chosen.some((s) => !routes.has(key(s))) && !failure;
    showResult(chosen, bills, fuel, pending);
    showBills(chosen, bills, fuel, settings.liters);
    // Keep the slider responsive even in dense cities.
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => stationList(chosen));
    $('trip-formula').textContent = 'Wir rechnen ab dem gewählten Suchort mit Hin- und Rückweg auf der Straße. '
      + 'Für beide Fahrten bewerten wir den verbrauchten Kraftstoff mit ' + priceText(reference)
      + ' €/l, dem Preis der nach Luftlinie nächsten geöffneten Station mit Preis für ' + FUELS[fuel]
      + '. Tankfüllung und Fahrtkosten runden wir einzeln auf Cent. Zeit und Verschleiß bleiben außen vor.';
    const missing = chosen.filter((s) => routes.has(key(s)) && !trip(s));
    const warning = failure || (missing.length ? 'Für mindestens eine Station fehlt eine befahrbare Route.' : '');
    $('trip-error').hidden = !warning || loading;
    if (warning) $('trip-error').replaceChildren(warning, el('button', {
      type: 'button', class: 'ghost', onclick: () => {
        for (const s of missing) routes.delete(key(s));
        schedule(failed);
      },
    }, 'Erneut versuchen'));
  }

  // Load a small matrix on demand. Prioritize both selections, then low prices and short distances.
  function schedule(extra = []) {
    clearTimeout(timer);
    if ((view !== 'list' && view !== 'compare') || !list.length) return;
    const targets = [...new Set([...pair(), ...extra])].filter((s) => !routes.has(key(s))).slice(0, BATCH_SIZE);
    if (!targets.length || loading) return;
    const cache = routes;
    timer = setTimeout(async () => {
      loading = true;
      failure = '';
      display();
      try {
        const { trips } = await load({ origin, destinations: targets.map(point) });
        if (cache !== routes) return;
        targets.forEach((s, i) => cache.set(key(s), { route: trips[i], time: Date.now() }));
        failed = [];
      } catch (error) {
        if (cache !== routes) return;
        failure = error.message;
        failed = targets;
      } finally {
        if (cache === routes) {
          loading = false;
          display();
          if (!failure) schedule();
        }
      }
    }, 180);
  }

  function resetPair() { selected = []; }

  function show(state) {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    view = state.view;
    fuel = state.fuel;
    const start = [+state.place.lat.toFixed(3), +state.place.lng.toFixed(3)];
    if (String(start) !== String(origin)) {
      origin = start;
      routes = new Map();
      loading = false;
      resetPair();
    }
    for (const [k, item] of routes) if (Date.now() - item.time >= DAY) routes.delete(k);
    const calculating = view === 'compare';
    if (!calculating && view !== 'list') {
      $('comparison').hidden = $('compare-link').hidden = true;
      return;
    }
    list = candidates(state.all, fuel);
    $('comparison').hidden = !calculating || !list.length;
    $('compare-link').hidden = view !== 'list' || list.length < 2 || list[0]?.id !== state.best?.id;
    if (!list.length) return;
    const nearest = sortStations(list, fuel, 'distance');
    reference = nearest[0][fuel];
    failure = '';
    failed = [];
    if (calculating) {
      const included = new Set(list);
      const rest = state.all.filter((s) => !included.has(s));
      const group = $('trip-excluded');
      group.hidden = !rest.length;
      group.querySelector('summary').textContent = rest.length + ' weitere außerhalb des Vergleichs';
      group.querySelector('ul').replaceChildren(...rest.map((s) => el('li', {},
        stationName(s, kilometers(s.distance)), el('small', {}, excluded(s, fuel)))));
    }
    display(true);
    if (state.extending) return;
    if (calculating) schedule(nearest.slice(0, BATCH_SIZE).flatMap((s, i) => [s, list[i]]));
    else if (!$('compare-link').hidden) schedule();
  }

  $('trip-rows').onclick = (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    changePair(1, button.dataset.id);
    if (matchMedia('(max-width: 920px)').matches) $('comparison').scrollIntoView({ block: 'start' });
  };
  $('trip-more').onclick = () => schedule(list);
  $('trip-sort').value = sort;
  $('trip-sort').onchange = (event) => {
    settings.tripSort = sort = event.target.value;
    store();
    display();
  };
  $('quantities').replaceChildren(...Array.from({ length: 8 }, (_, i) => {
    const liters = 10 * (i + 1);
    return el('button', { type: 'button', 'aria-label': liters + ' Liter', onclick: () => {
      $('liters').value = liters;
      $('liters').oninput();
    } }, liters);
  }));
  function restore() {
    $('liters').value = settings.liters;
    $('consumption').value = settings.consumption.toFixed(1).replace('.', ',');
    $('consumption').removeAttribute('aria-invalid');
    $('trip-invalid').hidden = true;
  }
  restore();
  $('liters').oninput = () => {
    settings.liters = $('liters').valueAsNumber;
    store();
    display();
  };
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
  $('consumption').onblur = restore;
  $('trip-reset').onclick = () => {
    Object.assign(settings, DEFAULT_TRIP);
    store();
    restore();
    resetPair();
    display(true);
    schedule();
  };
  return { show, resetPair };
}
