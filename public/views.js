// Stateless station components receive all data through their arguments.
import { el, icon, logoNode, priceNode } from './dom.js';
import { googleMapsLink, stationLink } from './routes.js';
import { asOf, brandOf, cents, cityOf, countryOf, FUELS, FUELS_BY_COUNTRY, kilometers, streetOf, supports } from './stations.js';

function badge(s) {
  const country = countryOf(s);
  return el('span', { class: 'country', title: country === 'AT' ? 'Österreich' : 'Deutschland' }, country);
}

export function routeLink(s, place, compact = false) {
  const href = googleMapsLink(s, place);
  if (!href) return null;
  const target = [brandOf(s).name, streetOf(s) || cityOf(s)].filter(Boolean).join(', ');
  const label = 'Mit Google Maps zu ' + target + ' navigieren';
  return el('a', {
    class: compact ? 'maps-link' : 'primary maps-button',
    href, target: '_blank', rel: 'noopener noreferrer', title: label, 'aria-label': label,
  }, icon('route'), !compact && 'Google Maps');
}

// Show the cheapest station in the main card.
export function bestStation(s, { fuel, average, place }) {
  const saving = average == null ? 0 : Math.round((average - s[fuel]) * 100);
  return [
    priceNode(s[fuel]),
    // Text for the woodpecker's speech bubble.
    saving > 0 && el('p', { class: 'bubble', title: 'Vergleich mit allen geöffneten Tankstellen in der Liste' },
      `${saving} ct unter Ø der Liste`),
    el('p', { class: 'where' }, el('b', {}, brandOf(s).name), streetOf(s)),
    el('p', { class: 'facts' }, `${kilometers(s.distance)} entfernt`, s.showCountry && badge(s)),
    el('div', { class: 'actions' }, routeLink(s, place), el('a', { class: 'ghost', href: stationLink(s), 'data-route': '' }, 'Details')),
  ].filter(Boolean);
}

// Explain why no station is available.
export function notice(text, label, action) {
  const message = el('p', {}, text);
  if (!label) return [message];
  const control = typeof action === 'string'
    ? el('a', { class: 'primary', href: action, 'data-route': '' }, label)
    : el('button', { type: 'button', class: 'primary', onclick: action }, label);
  return [message, el('div', { class: 'actions' }, control)];
}

// A selectable search result or saved place.
export const placeItem = (symbol, name, address, onclick) =>
  el('li', {}, el('button', { type: 'button', onclick }, icon(symbol), el('span', {}, name, address && el('small', {}, address))));

// Price difference from the cheapest station. Zero means a tie.
function extra(s, fuel, best) {
  const difference = best && s?.isOpen && s[fuel] != null ? s[fuel] - best[fuel] : null;
  return difference != null && difference < 0.0005 ? 0 : difference;
}

// For a saved place in Favorites, `s` is the cheapest station within its radius and `best` is the
// cheapest across all saved places.
export function placeTile({ name, radius }, s, { fuel, best, text, onOpen }) {
  const difference = extra(s, fuel, best);
  const where = s ? [logoNode(s), el('span', {}, brandOf(s).name), ` · ${kilometers(s.distance)}`] : [el('span', {}, text)];
  return el(
    'li',
    {},
    el(
      'button',
      { type: 'button', class: 'place', onclick: onOpen },
      el('span', { class: 'name' }, icon('star'), el('span', {}, name), el('small', {}, `Umkreis ${radius} km`)),
      s && el('span', { class: 'cost' }, priceNode(s[fuel]), difference > 0 && el('small', {}, `+${cents(difference)}`)),
      el('small', { class: 'where' }, ...where),
    ),
  );
}

// Reuse list rows for the mobile map card. In Favorites, shorten the text and move the address to its
// own line to make room for the chart.
export function row(s, { fuel, best, level, favorite, trend, place }) {
  const difference = extra(s, fuel, best);
  const closed = s.isOpen === false;
  const status = closed ? 'Geschlossen' : s.isOpen ? 'Geöffnet' : 'Öffnungsstatus unbekannt';
  const same = trend ? 'günstig' : 'am günstigsten';
  const address = streetOf(s) || cityOf(s);
  const distance = kilometers(s.distance);
  const lines = trend ? [address, distance] : [[distance, address].filter(Boolean).join(' · ')];
  const alternative = s.country === 'AT' ? 'Super 95' : 'E5 / E10';
  const station = el(
    'a',
    { href: stationLink(s), 'data-route': '', class: closed ? 'row closed' : 'row', 'data-id': s.id },
    el('span', { class: 'row-logo', title: status },
      logoNode(s),
      el('span', {
        class: s.isOpen == null ? 'status-dot unknown' : 'status-dot',
        role: 'img', 'aria-label': status, 'aria-hidden': closed || null,
      }, s.isOpen == null && '?'),
    ),
    el(
      'span',
      { class: 'what' },
      el('span', { class: 'name' }, el('span', { class: 'brand-name' }, brandOf(s).name), s.showCountry && badge(s), favorite && icon('star')),
      ...lines.map((line) => el('small', {}, line)),
    ),
    trend,
    el(
      'span',
      { class: 'cost' },
      priceNode(s[fuel]),
      s.osm && supports(s, fuel) && el('small', {}, 'Standort'),
      difference != null && el('small', { class: level(s) || null }, difference ? `+${cents(difference)}` : same),
      !supports(s, fuel) && el('small', {}, alternative),
      closed && el('small', { class: 'closed-label' }, status),
    ),
  );
  return el('div', { class: 'station-row' }, station, routeLink(s, place, true));
}

// Station details for the mobile dialog and desktop map card.
export function details(s, { fuel, tip, favorite, hours, chart, onFavorite, onClose, place }) {
  return el(
    'div',
    { class: s.osm ? 'station location-only' : 'station' },
    el(
      'div',
      { class: 'dialog-head' },
      logoNode(s),
      el('div', {}, el('h2', { tabindex: '-1' }, brandOf(s).name),
        el('p', {}, streetOf(s), streetOf(s) && cityOf(s) && ', ', el('span', {}, cityOf(s), s.showCountry && badge(s)))),
      el('button', { type: 'button', class: 'close', 'aria-label': 'Schließen', onclick: onClose }, icon('close')),
    ),
    !s.osm && el(
      'dl',
      { class: 'board' },
      ...FUELS_BY_COUNTRY[countryOf(s)].map((key) =>
        el('div', { class: key === fuel ? 'active' : null }, el('dt', {}, FUELS[key]), el('dd', {}, priceNode(s[key]))),
      ),
    ),
    el('div', {},
      el('p', { class: s.stale ? 'facts stale' : 'facts' },
        el('span', {}, s.osm ? 'Nur Standort' : s.unavailable ? 'Keine aktuelle Meldung' : asOf(s)),
        el('span', {}, `${kilometers(s.distance)} entfernt`)),
      tip,
    ),
    s.osm && el('p', { class: 'source' },
      el('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, '© OpenStreetMap-Mitwirkende'),
      ' · Zu diesem Standort ist keine eindeutige Preismeldung verfügbar.'),
    !s.osm && s.country === 'AT' && el('p', { class: 'source' },
      el('a', { href: 'https://www.spritpreisrechner.at/', target: '_blank', rel: 'noopener' }, 'E-Control'),
      ' · ', s.super95 == null || s.diesel == null ? 'Ein Strich bedeutet, dass kein Preis vorliegt.' : 'Spritpreisrechner Österreich'),
    el(
      'section',
      { class: 'hours', 'aria-label': 'Öffnungszeiten' },
      el('h3', {}, 'Öffnungszeiten'),
      s.isOpen != null && el('p', { class: s.isOpen ? 'state open' : 'state' }, s.isOpen ? 'jetzt geöffnet' : 'gerade geschlossen'),
      hours,
    ),
    chart,
    el(
      'div',
      { class: 'actions' },
      routeLink(s, place),
      el(
        'button',
        { type: 'button', class: 'star', 'aria-pressed': String(favorite), onclick: onFavorite },
        icon('star'),
        favorite ? 'Gemerkt' : 'Merken',
      ),
    ),
  );
}
