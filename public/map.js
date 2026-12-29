// Die Karte mit Preisschildern. Leaflet kommt als globales `L` aus vendor/.
import { el, priceNode } from './dom.js';
import { brandOf, countryOf } from './stations.js';

// So viel Platz braucht ein Preisschild. Was sich überlappt, wird zum Punkt.
const PIN_WIDTH = 60;
const PIN_HEIGHT = 32;

export function createMap(container, { onSelect, onMove }) {
  const map = L.map(container, { zoomControl: false, attributionControl: false }).setView([51.2, 10.4], 6);
  L.control.zoom({ position: 'topleft', zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(map);
  L.control.attribution({ position: 'topright', prefix: false }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  const area = L.circle([0, 0], { radius: 0, className: 'area', interactive: false }).addTo(map);
  const home = L.circleMarker([0, 0], { radius: 8, className: 'home', interactive: false }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  let pins = [];
  let selected = null;
  let shown = null;
  let frame = '';
  // Bewegt sich die Karte gerade, und wenn ja, von selbst?
  let moving = false;
  let own = false;
  // Stößt select() sie an, endet erst eine ältere Bewegung, bei Leaflet manchmal doppelt.
  let starting = false;

  const visible = () => container.clientWidth > 0;
  // Auf dem Handy schweben Sorten, Tankstelle und Menü über der Karte, hochkant
  // oben und unten, quer links. Siehe style.css.
  function padding() {
    if (container.clientWidth < document.documentElement.clientWidth) return { paddingTopLeft: [30, 40], paddingBottomRight: [30, 30] };
    if (innerHeight > 480) return { paddingTopLeft: [16, document.getElementById('country').hidden ? 90 : 136], paddingBottomRight: [16, 175] };
    return { paddingTopLeft: [350, 40], paddingBottomRight: [16, 16] };
  }

  // Die Mitte des Teils, den nichts verdeckt
  function center() {
    const { paddingTopLeft: [left, top], paddingBottomRight: [right, bottom] } = padding();
    const { x, y } = map.getSize();
    const { lat, lng } = map.containerPointToLatLng([(left + x - right) / 2, (top + y - bottom) / 2]).wrap();
    return { lat, lng };
  }

  function declutter() {
    const taken = [];
    // Das ausgewählte Schild hat Vorrang.
    for (const { id, marker } of pins.toSorted((a, b) => (b.id === selected) - (a.id === selected))) {
      const { x, y } = map.latLngToLayerPoint(marker.getLatLng());
      const free = !taken.some((t) => Math.abs(t.x - x) < PIN_WIDTH && Math.abs(t.y - y) < PIN_HEIGHT);
      marker.getElement().classList.toggle('dot', !free);
      // Punkte liegen unter den Schildern.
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
        : // Der Rand des Umkreises darf überstehen, sonst ist er auf dem Handy winzig.
          L.latLng(place.lat, place.lng).toBounds(radius * 1500);
    // War die Karte ausgeblendet, kennt Leaflet ihre Größe noch nicht.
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
    // `stations` kommt sortiert: Was vorn steht, behält bei Platzmangel sein Schild.
    // `whole` zeigt alle Tankstellen statt des Umkreises.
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
          // Dieselben Tankstellen stehen bedienbar in der Liste.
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

    // `reveal` rückt das Schild ins Bild, `covered` ist die Höhe, die unten zusätzlich verdeckt ist.
    select(id, { reveal = false, covered = 0 } = {}) {
      selected = id;
      for (const pin of pins) pin.marker.getElement().classList.toggle('selected', pin.id === id);
      declutter();
      const pin = reveal && visible() && pins.find((p) => p.id === id);
      if (!pin) return;
      // Der Ort liegt an der Spitze des Schilds, es ragt seitlich und nach oben darüber
      // hinaus. Links oben stehen neben der Liste noch die Knöpfe zum Vergrößern.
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
