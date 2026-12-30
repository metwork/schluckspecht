const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function report(rows) {
  const cards = rows.map(({ id, name, country, query, type, image, note }) => {
    const warnings = image ? [...image.warnings] : [];
    if (image && type === 'name') warnings.push('Namenssuche, Anbieter abgleichen');
    const info = image ? image.source + ' → 192 × 192 px · ' + image.bytes + ' Byte' : note ?? 'Noch offen';
    return `<article>
      <div><strong>${escape(name)} · ${escape(country)}</strong><br>${escape(query)} · ${escape(id)}</div>
      <div class="sizes">${image ? `<span><img src="${id}.png" width="42" alt=""></span><img src="${id}.png" width="22" alt="">` : '–'}</div>
      <div>${escape(info)}<br><b>${escape(warnings.join(' · '))}</b></div>
    </article>`;
  });
  return `<!doctype html>
<html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Logoprüfung · Schluckspecht</title>
<style>
body{background:#121415;color:#f6fafb;font:15px/1.5 system-ui;margin:2rem auto;max-width:920px;padding:0 12px}
article{border-top:1px solid #444;padding:14px 0;display:grid;align-items:center;gap:14px;grid-template-columns:1fr 100px 1.4fr}
b{color:#ffd05c}img{background:white;border-radius:50%;display:block}
.sizes{display:flex;align-items:center;gap:16px}.sizes span{position:relative}
span:after{content:'';position:absolute;bottom:-4px;right:-4px;width:10px;height:10px;border:2px solid #121415;background:#45c59c;border-radius:50%}
@media(max-width:620px){article{grid-template-columns:1fr 90px}article div:last-child{grid-column:1/-1}}
</style>
<h1>Logoprüfung</h1><p>${rows.filter(row => row.image).length} von ${rows.length} Marken mit Bildvorschlag aus Logo.dev. Bitte Zuordnung, Lesbarkeit bei 42 und 22 Pixeln und Nutzungsbedingungen vor der Übernahme prüfen.</p>
${cards.join('\n')}</html>`;
}
