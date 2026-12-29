// Gesten, wie man sie von Apps auf dem iPhone kennt.

// Dort lässt sich die Seite über ihren Anfang hinaus ziehen, `scrollY` ist dann
// negativ. Wer weit genug zieht, lädt neu.
export function pullToRefresh(refresh) {
  // Erst wenn jemand auf Berührungen hört, zeigt Safari gedrückte Knöpfe (:active).
  document.addEventListener('touchstart', () => {}, { passive: true });
  document.addEventListener('touchend', () => { if (scrollY < -60) refresh(); }, { passive: true });
}

// Ein Fenster am unteren Rand lässt sich nach unten wegziehen, weit oder mit Schwung.
export function pullToClose(sheet) {
  let start = null;
  let distance = 0;
  let speed = 0; // Pixel je Millisekunde
  let moved = 0; // Zeitpunkt der letzten Bewegung

  function begin({ touches, target, timeStamp }) {
    if (distance) return; // Ein zweiter Finger ändert nichts.
    // Im Diagramm zeigt der Finger auf einen Preis, und gescrollte Fenster scrollen zurück.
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
