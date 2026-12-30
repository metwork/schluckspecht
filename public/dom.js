// Kleine Bausteine der Oberfläche. Texte kommen immer über textContent in die
// Seite, weil Namen und Adressen aus fremden Daten stammen.
import { brandOf, initialsOf, priceText } from './stations.js';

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

export function svg(tag, props, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(props)) if (value) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

// Die Symbole stehen als <symbol> in index.html.
export const icon = (name) => svg('svg', { class: 'icon', 'aria-hidden': 'true' }, svg('use', { href: `#i-${name}` }));

// 1.739 -> "1,73" mit hochgestellter 9, wie am Preismast.
export function priceNode(value) {
  if (value == null) return el('span', { class: 'price' }, '–');
  const text = priceText(value);
  return el('span', { class: 'price', role: 'img', 'aria-label': `${text} Euro` }, text.slice(0, -1), el('sup', {}, text.slice(-1)));
}

export function logoNode(station) {
  const brand = brandOf(station);
  const node = el('span', { class: 'logo', 'aria-hidden': 'true' });
  if (brand.logo) {
    node.className = `logo image ${brand.shape}`.trim();
    node.append(el('img', {
      src: brand.logo, alt: '', loading: 'lazy',
      onerror() {
        node.className = 'logo';
        node.textContent = initialsOf(brand.name);
      },
    }));
  } else {
    node.textContent = brand.initials;
  }
  return node;
}
