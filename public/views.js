// Bausteine, die Tankstellen zeigen. Sie merken sich nichts, alles kommt als Argument.
import { el, icon, logoNode, priceNode } from './dom.js';
import { brandOf, cents, cityOf, FUELS, kilometers, streetOf } from './stations.js';

const button = (className, label, onclick) => el('button', { type: 'button', class: className, onclick }, label);

const routeLink = (s) =>
  el(
    'a',
    {
      class: 'primary',
      href: `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`,
      target: '_blank',
      rel: 'noopener',
      'aria-label': `Route zu ${[brandOf(s).name, streetOf(s)].filter(Boolean).join(', ')}`,
    },
    icon('route'),
    'Route',
  );

// Die große Karte zeigt die günstigste Tankstelle ...
export function bestStation(s, { fuel, average, onOpen }) {
  const saving = Math.round((average - s[fuel]) * 100);
  return [
    priceNode(s[fuel]),
    // Das sagt der Specht.
    saving > 0 && el('p', { class: 'bubble' }, `${saving} ct unterm Schnitt`),
    el('p', { class: 'where' }, el('b', {}, brandOf(s).name), streetOf(s)),
    el('p', { class: 'facts' }, `${kilometers(s.distance)} entfernt`),
    el('div', { class: 'actions' }, routeLink(s), button('ghost', 'Details', onOpen)),
  ].filter(Boolean);
}

// ... oder sagt, warum es keine gibt.
export const notice = (text, label, onclick) => [
  el('p', {}, text),
  ...(label ? [el('div', { class: 'actions' }, button('primary', label, onclick))] : []),
];

// Ein Ort zum Antippen, gefunden oder gemerkt
export const placeItem = (symbol, name, address, onclick) =>
  el('li', {}, el('button', { type: 'button', onclick }, icon(symbol), el('span', {}, name, address && el('small', {}, address))));

// Eine Zeile der Liste, auf dem Handy auch die Tankstelle auf der Karte.
export function row(s, { fuel, best, level, favorite, onOpen }) {
  const difference = best && s.isOpen && s[fuel] != null ? s[fuel] - best[fuel] : null;
  return el(
    'button',
    { type: 'button', class: s.isOpen ? 'row' : 'row closed', 'data-id': s.id, onclick: onOpen },
    logoNode(s),
    el(
      'span',
      { class: 'what' },
      el('span', { class: 'name' }, brandOf(s).name, favorite && icon('star')),
      el('small', {}, [!s.isOpen && 'geschlossen', kilometers(s.distance), streetOf(s)].filter(Boolean).join(' · ')),
    ),
    el(
      'span',
      { class: 'cost' },
      priceNode(s[fuel]),
      difference != null && el('small', { class: level(s) || null }, difference < 0.0005 ? 'am günstigsten' : `+${cents(difference)}`),
    ),
  );
}

// Alles zu einer Tankstelle, im Fenster und neben der Liste auf der Karte.
export function details(s, { fuel, favorite, chart, onFavorite, onClose }) {
  return el(
    'div',
    { class: 'station' },
    el(
      'div',
      { class: 'dialog-head' },
      logoNode(s),
      el('div', {}, el('h2', { tabindex: '-1' }, brandOf(s).name), el('p', {}, streetOf(s), streetOf(s) && ', ', el('span', {}, cityOf(s)))),
      el('button', { type: 'button', class: 'close', 'aria-label': 'Schließen', onclick: onClose }, icon('close')),
    ),
    el(
      'dl',
      { class: 'board' },
      ...Object.entries(FUELS).map(([key, name]) =>
        el('div', { class: key === fuel ? 'active' : null }, el('dt', {}, name), el('dd', {}, priceNode(s[key]))),
      ),
    ),
    el('p', { class: 'facts' }, `${kilometers(s.distance)} entfernt, ${s.isOpen ? 'jetzt geöffnet' : 'gerade geschlossen'}`),
    chart,
    el(
      'div',
      { class: 'actions' },
      routeLink(s),
      el(
        'button',
        { type: 'button', class: 'star', 'aria-pressed': String(favorite), onclick: onFavorite },
        icon('star'),
        favorite ? 'Gemerkt' : 'Merken',
      ),
    ),
  );
}
