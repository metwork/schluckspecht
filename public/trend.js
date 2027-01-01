// Kleine Preisverläufe für den Tanktipp und die gemerkten Tankstellen.
import { stepLine } from './chart.js';
import { el, svg } from './dom.js';

const HEIGHT = 40;
const EDGE = 5; // Platz für Linie und Punkt
const MIN_SPAN = 0.05; // Euro, sonst sähe schon ein Cent wie ein Preissprung aus.

function draw({ sections, from, to }) {
  const values = sections.map((s) => s.low);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const spare = Math.max(0, MIN_SPAN - (high - low)) / 2;
  const [bottom, top] = [low - spare, high + spare];
  const x = (time) => ((time - from) / (to - from)) * 100;
  const y = (price) => EDGE + ((top - price) / (top - bottom)) * (HEIGHT - 2 * EDGE);
  // Die Fläche reicht unter jedem lückenlosen Stück der Linie bis zum Rand.
  const area = sections.map((s) => `M${x(s.from)} ${HEIGHT}V${y(s.low)}H${x(s.to)}V${HEIGHT}z`);
  const last = sections.at(-1);
  return [
    svg(
      'svg',
      { viewBox: `0 0 100 ${HEIGHT}`, preserveAspectRatio: 'none' },
      svg('path', { class: 'area', d: area.join('') }),
      svg('path', { d: stepLine(sections, x, y) }),
    ),
    el('b', { style: `left:${x(last.to)}%;top:${y(last.low)}px` }),
  ];
}

export function trendLine(history, duration) {
  const node = el('span', { class: 'trend', 'aria-hidden': 'true' });
  if (history) {
    const to = history.sections.at(-1).to;
    const from = to - duration;
    const sections = history.sections.filter((s) => s.to > from).map((s) => ({ ...s, from: Math.max(s.from, from) }));
    node.append(...draw({ sections, from, to }));
  }
  return node;
}

export function createTrends(load) {
  return function show(id, fuel, time) {
    const node = trendLine();
    load({ id, fuel, range: 'day' }, time).then((history) => {
      if (history.sections.length) node.append(...draw(history));
    }).catch(() => {}); // Ohne Verlauf bleibt der Platz leer.
    return node;
  };
}
