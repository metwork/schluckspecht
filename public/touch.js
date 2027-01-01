// Touch gestures for mobile devices.

// On iPhone, pulling past the top makes `scrollY` negative. A long enough pull refreshes prices.
export function pullToRefresh(refresh) {
  // Safari needs a touch listener to apply :active styles to buttons.
  document.addEventListener('touchstart', () => {}, { passive: true });
  document.addEventListener('touchend', () => { if (scrollY < -60) refresh(); }, { passive: true });
}

// Dismiss the bottom sheet with a long drag or a quick downward flick.
export function pullToClose(sheet) {
  let start = null;
  let distance = 0;
  let speed = 0; // Pixels per millisecond
  let moved = 0; // Timestamp of the last movement

  function begin({ touches, target, timeStamp }) {
    if (distance) return; // Ignore additional fingers.
    // Leave chart interaction and scrolling back to the top of the sheet to their usual handlers.
    const free = touches.length === 1 && sheet.scrollTop <= 0 && !target.closest('.plot');
    start = free ? { x: touches[0].clientX, y: touches[0].clientY } : null;
    moved = timeStamp;
  }

  function pull(event) {
    if (!start) return;
    const [x, y] = [event.touches[0].clientX - start.x, event.touches[0].clientY - start.y];
    if (!distance && (y <= 0 || Math.abs(x) > y)) {
      start = null;
      return;
    }
    event.preventDefault();
    speed = (y - distance) / Math.max(event.timeStamp - moved, 1);
    moved = event.timeStamp;
    distance = Math.max(y, 1);
    sheet.style.transform = `translateY(${distance}px)`;
  }

  async function release({ timeStamp }) {
    if (!distance) return;
    const swung = speed > 0.4 && timeStamp - moved < 100;
    const leave = swung || distance > Math.min(140, sheet.offsetHeight / 3);
    const from = sheet.style.transform;
    sheet.style.transform = '';
    start = null;
    distance = 0;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frames = { transform: [from, leave ? 'translateY(100%)' : 'none'] };
    const slide = sheet.animate(frames, { duration: calm ? 0 : 180, easing: 'ease-out', fill: 'forwards' });
    await slide.finished;
    if (leave) sheet.close();
    slide.cancel();
  }

  sheet.addEventListener('touchstart', begin, { passive: true });
  sheet.addEventListener('touchmove', pull, { passive: false });
  sheet.addEventListener('touchend', release);
  sheet.addEventListener('touchcancel', release);
}
