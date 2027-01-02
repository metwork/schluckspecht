// Price markers on the map. Leaflet exposes the global `L` from vendor/.
import { el, priceNode } from './dom.js';
import { brandOf, countryOf } from './stations.js';

// Reserve this much space for each price label. Collapse overlapping labels to dots.
const PIN_WIDTH = 60;
const PIN_HEIGHT = 32;

function baseMap(container, options = {}) {
  const map = L.map(container, { zoomControl: false, attributionControl: false, ...options });
  L.control.zoom({ position: 'topleft', zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(map);
  L.control.attribution({ position: 'topright', prefix: false }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  return map;
}

// Keep the tip of the pin fixed at the center during touch, mouse and keyboard panning.
export function createStartMap(container, place, fix, onMove) {
  const map = baseMap(container, { minZoom: 5, doubleClickZoom: false, keyboardPanDelta: 30 });
  const initial = [place.lat, place.lng];
  const zoom = place.pinned || fix ? 18 : 16;
  // A short pan snaps to whole pixels and can change the last coordinate digit.
  const reset = () => map.setView(initial, zoom, { reset: true });
  const center = () => {
    const { lat, lng } = map.getCenter().wrap();
    return { lat: +lat.toFixed(5), lng: +lng.toFixed(5) };
  };
  if (fix) {
    // The latest measurement can be a few meters away from the unchanged routing origin.
    if (fix.accuracy != null) {
      L.circle(fix, { radius: fix.accuracy, className: 'accuracy-area', interactive: false }).addTo(map);
    }
    L.circleMarker(fix, { radius: 6, className: 'home', interactive: false }).addTo(map);
  }
  map.on('click', (event) => map.setView(event.latlng, map.getZoom(), { animate: false }));
  map.on('moveend', () => onMove(center()));
  reset();
  return { center, reset, remove: () => map.remove() };
}

export function createMap(container, { onSelect, onMove }) {
  const map = baseMap(container).setView([51.2, 10.4], 6);

  const area = L.circle([0, 0], { radius: 0, className: 'area', interactive: false }).addTo(map);
  const home = L.circleMarker([0, 0], { radius: 8, className: 'home', interactive: false }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  let pins = [];
  let selected = null;
  let shown = null;
  let frame = '';
  // Track map movement and whether the app initiated it.
  let moving = false;
  let own = false;
  // When select() starts a new movement, Leaflet may finish the previous one twice.
  let starting = false;

  const visible = () => container.clientWidth > 0;
  // On mobile, allow for fuel controls, station details and navigation over the map. They sit at the top
  // and bottom in portrait and on the left in landscape. See style.css.
  function padding() {
    if (container.clientWidth < document.documentElement.clientWidth) return { paddingTopLeft: [30, 40], paddingBottomRight: [30, 30] };
    if (innerHeight > 480) return { paddingTopLeft: [16, document.getElementById('country').hidden ? 90 : 136], paddingBottomRight: [16, 175] };
    return { paddingTopLeft: [350, 40], paddingBottomRight: [16, 16] };
  }

  // Center of the unobstructed area.
  function center() {
    const { paddingTopLeft: [left, top], paddingBottomRight: [right, bottom] } = padding();
    const { x, y } = map.getSize();
    const { lat, lng } = map.containerPointToLatLng([(left + x - right) / 2, (top + y - bottom) / 2]).wrap();
    return { lat, lng };
  }

  function declutter() {
    const taken = [];
    // Give the selected price label priority.
    for (const { id, marker } of pins.toSorted((a, b) => (b.id === selected) - (a.id === selected))) {
      const { x, y } = map.latLngToLayerPoint(marker.getLatLng());
      const free = !taken.some((t) => Math.abs(t.x - x) < PIN_WIDTH && Math.abs(t.y - y) < PIN_HEIGHT);
      marker.getElement().classList.toggle('dot', !free);
      // Layer dots below price labels.
      marker.setZIndexOffset(id === selected ? 20_000 : free ? 10_000 : 0);
      if (free) taken.push({ x, y });
    }
  }

  function fit() {
    if (!shown || !visible()) return;
    const { stations, place, radius, whole } = shown;
    const next = JSON.stringify([place.lat, place.lng, radius, whole && stations.map((s) => s.id).sort()]);
    if (next === frame) return;
    frame = next;
    const bounds =
      whole && stations.length
        ? L.latLngBounds(stations.map((s) => [s.lat, s.lng]))
        : // Let the search circle extend beyond the screen so it stays legible on mobile.
          L.latLng(place.lat, place.lng).toBounds(radius * 1500);
    // Leaflet needs to recalculate the size after the map becomes visible.
    map.invalidateSize({ animate: false });
    map.fitBounds(bounds, { maxZoom: 14, animate: false, ...padding() });
  }

  map.on('zoomend', declutter);
  map.on('movestart', () => { moving = true; });
  map.on('moveend', () => {
    if (visible() && !own) onMove(center());
    moving = false;
    own = starting;
  });
  new ResizeObserver(() => visible() && map.invalidateSize({ animate: false })).observe(container);

  return {
    // Earlier entries in the sorted `stations` list have priority when labels overlap. Use `whole` to
    // fit all stations instead of the search radius.
    show(next) {
      shown = next;
      const { stations, place, radius, whole, fuel, level } = next;
      layer.clearLayers();
      pins = stations.map((s) => {
        const marker = L.marker([s.lat, s.lng], {
          icon: L.divIcon({
            className: `pin ${s.isOpen === false ? 'closed' : level(s)}`.trim(),
            html: el('span', {}, s[fuel] == null ? el('b', {}, countryOf(s)) : priceNode(s[fuel])),
            iconSize: null,
          }),
          title: `${brandOf(s).name} · ${countryOf(s)}`,
          // The same stations are keyboard accessible in the list.
          keyboard: false,
        });
        marker.on('click', () => onSelect(s.id)).addTo(layer);
        return { id: s.id, marker };
      });
      home.setLatLng([place.lat, place.lng]);
      area.setLatLng([place.lat, place.lng]).setRadius(whole ? 0 : radius * 1000);
      fit();
      this.select(selected);
    },

    // Use `reveal` to bring the marker into view. The extra height obscured at the bottom is `covered`.
    select(id, { reveal = false, covered = 0 } = {}) {
      selected = id;
      for (const pin of pins) pin.marker.getElement().classList.toggle('selected', pin.id === id);
      declutter();
      const pin = reveal && visible() && pins.find((p) => p.id === id);
      if (!pin) return;
      // The tip marks the location. Leave space above and on either side for the label, and at the top
      // left for the zoom controls on desktop.
      const { paddingTopLeft: [left, top], paddingBottomRight: [right, bottom] } = padding();
      own = starting = true;
      map.panInside(pin.marker.getLatLng(), {
        paddingTopLeft: [left + 62, top + 24],
        paddingBottomRight: [right + 26, bottom + covered],
      });
      starting = false;
      own = moving;
    },
  };
}
