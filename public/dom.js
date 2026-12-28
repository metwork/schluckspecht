// Kleine Bausteine der Oberfläche. Texte kommen immer über textContent in die
// Seite, weil Namen und Adressen aus fremden Daten stammen.
import { brandOf } from './stations.js';

export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value == null) continue;
    if (name === 'class') node.className = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value);
  }
  node.append(...children.filter((child) => child != null && child !== false));
  return node;
}

// Die Symbole stehen als <symbol> in index.html.
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

// 1.739 -> "1,73" mit hochgestellter 9, wie am Preismast.
export function priceNode(value) {
  if (value == null) return el('span', { class: 'price' }, '–');
  const text = value.toFixed(3).replace('.', ',');
  return el('span', { class: 'price', role: 'img', 'aria-label': `${text} Euro` }, text.slice(0, -1), el('sup', {}, text.slice(-1)));
}

export function logoNode(station) {
  const brand = brandOf(station);
  return brand.logo
    ? el('span', { class: `logo image ${brand.shape}`.trim() }, el('img', { src: brand.logo, alt: '', loading: 'lazy' }))
    : el('span', { class: 'logo', 'aria-hidden': 'true' }, brand.initials);
}
