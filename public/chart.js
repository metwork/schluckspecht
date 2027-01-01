// Der Preisverlauf einer Tankstelle als Diagramm. Es gibt auf der Seite nur eins,
// das zur jeweils angezeigten Tankstelle wandert.
import { el, priceNode, svg } from './dom.js';
import { extremeText, periodText, priceTicks, RANGES, startText, timeTicks } from './history.js';
import { FUELS, priceText } from './stations.js';

// Höhe der Zeichenfläche in Pixeln, wie .plot in style.css. Die Breite passt sich an.
const HEIGHT = 132;

// Die Linie springt beim neuen Preis und setzt nach einer Lücke neu an.
export const stepLine = (sections, x, y) =>
  sections.map((s, i) => `${s.from === sections[i - 1]?.to ? 'V' : `M${x(s.from)} `}${y(s.low)}H${x(s.to) + 0.01}`).join('');

function plot({ sections, start, from, to }, range, onPoint) {
  const prices = priceTicks(sections);
  const times = timeTicks(range, { from, to });
  const [bottom, top] = [prices[0], prices.at(-1)];
  const x = (time) => ((time - from) / (to - from)) * 100;
  const y = (price) => ((top - price) / (top - bottom)) * HEIGHT;

  const grid = [
    ...prices.map((price) => `M0 ${y(price)}H100`),
    ...times.filter(({ line }) => line).map(({ line }) => `M${x(line)} 0V${HEIGHT}`),
  ];
  // Die runden Enden der Balken treffen den Preis, statt über ihn hinauszuragen.
  const width = range.span === 7 ? 3.5 : 6;
  const bars = () =>
    sections.map((s) => {
      const half = Math.min(width, y(s.low) - y(s.high)) / 2;
      return `M${x((s.from + s.to) / 2)} ${y(s.high) + half}V${y(s.low) - half + 0.01}`;
    }).join('');

  const cursor = el('i', { class: 'cursor' });
  const latest = sections.length - 1;
  const free = x(sections[0].from);
  const node = el(
    'div',
    { class: 'plot', tabindex: '0', role: 'slider', 'aria-label': 'Preis im Zeitraum', 'aria-valuemin': '0', 'aria-valuemax': String(latest) },
    cursor,
    svg(
      'svg',
      { viewBox: `0 0 100 ${HEIGHT}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
      svg('path', { class: 'grid', d: grid.join('') }),
      svg('path', { d: range.span ? bars() : stepLine(sections, x, y), style: range.span && `stroke-width:${width}` }),
    ),
    ...prices.map((price) =>
      el('small', { style: `top:${y(price)}px` }, price.toLocaleString('de-DE', { minimumFractionDigits: 2 })),
    ),
    ...times.map(({ time, text }) => el('span', { style: `left:${x(time)}%` }, text)),
    !range.span && el('b', { style: `left:${x(sections[latest].to)}%;top:${y(sections[latest].low)}px` }),
    // Solange noch viel frei ist, steht dort, seit wann mitgeschrieben wird.
    free > 45 && el('p', { style: `left:${free / 2}%;max-width:${free}%` }, startText(start)),
  );

  let at;
  function point(index) {
    at = index;
    const section = sections[at];
    cursor.hidden = !section;
    if (section) cursor.style.cssText = `left:${x(section.from)}%;width:${x(section.to) - x(section.from)}%`;
    node.setAttribute('aria-valuenow', String(at ?? latest));
    node.setAttribute('aria-valuetext', onPoint(section));
  }
  function follow(event) {
    const { left, width: full } = node.getBoundingClientRect();
    const time = from + ((event.clientX - left) / full) * (to - from);
    const distance = (s) => Math.max(s.from - time, time - s.to, 0);
    point(sections.reduce((best, s, i) => (distance(s) < distance(sections[best]) ? i : best), 0));
  }
  function move(event) {
    // Die Maus kann den Preis schon wieder weggenommen haben.
    const now = at ?? latest;
    const next = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, Home: 0, End: latest }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    point(Math.min(Math.max(next, 0), latest));
  }
  node.addEventListener('pointerdown', follow);
  node.addEventListener('pointermove', follow);
  // Nach dem Loslassen des Fingers bleibt der Preis zum Ablesen stehen.
  node.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse') point(); });
  node.addEventListener('focus', () => point(at ?? latest));
  node.addEventListener('blur', () => point());
  node.addEventListener('keydown', move);
  point();
  return node;
}

const empty = (text) => [el('p', { class: 'empty' }, text)];

// Die Überschrift wird beim Zeigen zum Preis, darunter stehen Diagramm, Tief und Hoch.
function content(history, fuel, range) {
  const { sections, low, high } = history;
  if (!sections.length) return empty('Für diesen Zeitraum sind keine Preise aufgezeichnet.');

  const readout = el('p', { class: 'readout' });
  function show(section) {
    if (!section) {
      const title = `${FUELS[fuel]}, ${range.title}`;
      readout.replaceChildren(title);
      return title;
    }
    const prices = [...new Set([section.low, section.high])];
    const when = periodText(range, section);
    readout.replaceChildren(...prices.flatMap((price, i) => [i ? ' bis ' : '', priceNode(price)]), el('span', {}, when));
    return `${prices.map(priceText).join(' bis ')} Euro, ${when}`;
  }
  const extreme = (name, period) =>
    el('div', {}, el('dt', {}, name), el('dd', {}, priceNode(period[2]), el('span', {}, extremeText(range, period, history))));
  return [
    readout,
    plot(history, range, show),
    low[2] < high[2] ? el('dl', { class: 'extremes' }, extreme('Tiefster Preis', low), extreme('Höchster Preis', high)) : '',
  ];
}

export function createChart({ load, range, onRange }) {
  const body = el('div', { class: 'chart-body' });
  let shown = {};
  let wanted = '';

  const choice = ([key, { name }]) =>
    el('label', {}, el('input', { type: 'radio', name: 'range', value: key, checked: key === range ? '' : null, onchange: () => choose(key) }), name);
  const node = el(
    'section',
    { class: 'chart', 'aria-label': 'Preisverlauf' },
    el(
      'div',
      { class: 'chart-head' },
      el('h3', {}, 'Preisverlauf'),
      el('fieldset', { class: 'segments small' }, el('legend', { class: 'sr' }, 'Zeitraum'), ...Object.entries(RANGES).map(choice)),
    ),
    body,
  );

  function choose(key) {
    range = key;
    onRange(key);
    update();
  }

  async function update() {
    const request = { id: shown.id, fuel: shown.fuel, range };
    const key = JSON.stringify([request, shown.time]);
    if (key === wanted) return;
    wanted = key;
    node.setAttribute('aria-busy', 'true');
    let next;
    let failed = false;
    try {
      next = content(await load(request, shown.time), request.fuel, RANGES[request.range]);
    } catch (failure) {
      next = empty(failure.message);
      failed = true;
    }
    // Inzwischen kann etwas anderes gefragt sein.
    if (key !== wanted) return;
    // Beim nächsten Anlass wird es noch einmal versucht.
    if (failed) wanted = '';
    body.replaceChildren(...next);
    node.removeAttribute('aria-busy');
  }

  return {
    // `time` ist der Stand der Preise: Mit neuen Preisen lädt auch der Verlauf neu.
    // Bis dahin bleibt der alte stehen, aber nie der einer anderen Tankstelle.
    show(id, fuel, time) {
      if (id !== shown.id || fuel !== shown.fuel) body.replaceChildren();
      shown = { id, fuel, time };
      update();
      return node;
    },
  };
}
