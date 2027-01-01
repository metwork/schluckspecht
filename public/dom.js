// Small UI components. Insert external station names and addresses as plain text.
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

// The SVG symbols are defined in index.html.
export const icon = (name) => svg('svg', { class: 'icon', 'aria-hidden': 'true' }, svg('use', { href: `#i-${name}` }));

// Display 1.739 as "1,73" with a superscript 9, like a station price sign.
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
