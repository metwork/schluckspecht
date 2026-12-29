// Kleine Verläufe der letzten 24 Stunden für die gemerkten Tankstellen.
import { stepLine } from './chart.js';
import { el, svg } from './dom.js';

const HEIGHT = 40;
const EDGE = 5; // Platz für Linie und Punkt
const MIN_SPAN = 0.05; // Euro, sonst sähe schon ein Cent wie ein Preissprung aus.

function draw({ sections, low, high, from, to }) {
  const spare = Math.max(0, MIN_SPAN - (high[2] - low[2])) / 2;
  const [bottom, top] = [low[2] - spare, high[2] + spare];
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

// `time` ist der Stand der Preise: Mit neuen Preisen laden auch die Verläufe neu.
// Bis dahin bleiben die alten stehen.
export function createTrends(load) {
  const known = new Map();
  return function show(id, fuel, time) {
    const node = el('span', { class: 'trend', 'aria-hidden': 'true' });
    const fill = (history) => { if (history?.sections.length) node.replaceChildren(...draw(history)); };
    const key = `${id} ${fuel}`;
    const entry = known.get(key) ?? {};
    known.set(key, entry);
    fill(entry.history);
    if (entry.time !== time) {
      entry.time = time;
      // Ohne Verlauf bleibt der Platz leer.
      entry.request = load({ id, fuel, range: 'day' }).then((history) => (entry.history = history), () => null);
    }
    entry.request.then(fill);
    return node;
  };
}
