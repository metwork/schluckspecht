// Lässt höchstens `max` Aufrufe je Zeitspanne zu.
export function createLimit({ max, span, now = Date.now }) {
  let times = [];
  return function allowed() {
    times = times.filter((time) => now() - time < span);
    if (times.length >= max) return false;
    times.push(now());
    return true;
  };
}
