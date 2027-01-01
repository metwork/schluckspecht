// Small price charts for fuel recommendations and saved stations.
import { stepLine } from './chart.js';
import { el, svg } from './dom.js';

const HEIGHT = 40;
const EDGE = 5; // Space for the line and dot
const MIN_SPAN = 0.05; // Euros. Keep a one-cent change in proportion.

function draw({ sections, from, to }) {
  const values = sections.map((s) => s.low);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const spare = Math.max(0, MIN_SPAN - (high - low)) / 2;
  const [bottom, top] = [low - spare, high + spare];
  const x = (time) => ((time - from) / (to - from)) * 100;
  const y = (price) => EDGE + ((top - price) / (top - bottom)) * (HEIGHT - 2 * EDGE);
  // Fill the area below each continuous line segment down to the bottom edge.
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
    }).catch(() => {}); // Leave the space blank if history is unavailable.
    return node;
  };
}
