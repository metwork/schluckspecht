import sharp from 'sharp';

const SIZE = 192;
const WHITE = '#fff';

// Für den weißen Logokreis den tatsächlichen Bildinhalt vermessen. Die äußeren
// Pixel sind häufig schon weiß oder transparent, teils mit viel Rand auf einer Seite.
function measure(data, width, height) {
  let left = width, top = height, right = -1, bottom = -1;
  let ink = 0;
  for (let i = 0; i < width * height; i++) {
    const offset = 3 * i;
    if (Math.min(data[offset], data[offset + 1], data[offset + 2]) > 231) continue;
    const x = i % width;
    const y = Math.floor(i / width);
    left = Math.min(x, left);
    top = Math.min(y, top);
    right = Math.max(x, right);
    bottom = Math.max(y, bottom);
    ink++;
  }
  if (!ink) throw new Error('Auf Weiß ist kein Motiv sichtbar.');
  return { left, top, width: right - left + 1, height: bottom - top + 1, ink };
}

// Auf weißem Grund prüfen, ohne eine von der API hochskalierte Datei als
// Nachweis für die Größe der ursprünglichen Rastergrafik zu akzeptieren.
export async function prepareLogo(bytes, source) {
  if (!source || !Number.isInteger(source.width) || !Number.isInteger(source.height) ||
      source.width <= 0 || source.height <= 0) throw new Error('Originalmaße fehlen.');
  if (source.is_vector !== true && Math.max(source.width, source.height) < 128) {
    throw new Error('Original kleiner als 128 Pixel.');
  }

  const options = { limitInputPixels: 16_000_000, failOn: 'error' };
  const meta = await sharp(bytes, options).metadata();
  if (meta.format !== 'png' || meta.pages > 1 || Math.max(meta.width, meta.height) < 128) {
    throw new Error('Kein ausreichend großes statisches PNG.');
  }
  const { data, info } = await sharp(bytes, options).toColourspace('srgb').flatten({ background: WHITE })
    .raw().toBuffer({ resolveWithObject: true });
  const { ink, ...box } = measure(data, info.width, info.height);
  const { width, height } = box;
  const warnings = [];
  if (ink < width * height * 0.06) warnings.push('Wenig sichtbare Fläche');
  if (Math.max(width / height, height / width) > 4) warnings.push('Sehr schmales Motiv');

  // Der Rahmen hat 42 px Durchmesser, der Statuspunkt 14 px bei (39, 39).
  // Die Diagonale des Motivs muss in den verbleibenden Kreis passen.
  const scale = Math.min(1, 166 / Math.hypot(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  if (Math.max(w, h) < 100) warnings.push('Großer Rand im Original');
  const top = Math.floor((SIZE - h) / 2);
  const left = Math.floor((SIZE - w) / 2);
  const image = sharp(bytes, options).toColourspace('srgb').extract(box).resize(w, h, { fit: 'fill' }).extend({
    top, left, bottom: SIZE - h - top, right: SIZE - w - left, background: '#ffffff00',
  });

  for (const colours of [256, 128, 64, 32, 16]) {
    const png = await image.clone().png({ palette: true, colours, dither: 0, compressionLevel: 9 }).toBuffer();
    if (png.length > 10 * 1024) continue;
    // Auch nach der Farbreduktion muss in der kleinen Ansicht etwas sichtbar sein.
    const small = await sharp(png).resize(22).flatten({ background: WHITE }).raw().toBuffer();
    const visible = measure(small, 22, 22).ink;
    let contrast = 0;
    for (let i = 0; i < small.length; i += 3) {
      if (Math.min(small[i], small[i + 1], small[i + 2]) < 165) contrast++;
    }
    if (visible < 12 || contrast < 6) warnings.push('Bei 22 px kaum sichtbar');
    if (colours < 64) warnings.push('Starke Farbreduktion');
    return { png, warnings };
  }
  throw new Error('Das PNG bleibt größer als 10 KiB.');
}
