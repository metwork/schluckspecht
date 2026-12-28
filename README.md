# Schluckspecht

Spritpreise in der Umgebung, für den Eigengebrauch: Umkreissuche bis 25 km, Super E5, Super E10 und Diesel, Liste, Karte, Favoriten und Preisverlauf.

## Starten

Benötigt wird [Node.js](https://nodejs.org) ab Version 22.16. Weitere Pakete müssen nicht installiert werden.

```bash
npm start
```

Danach läuft die App auf <http://localhost:3000>. Ohne API-Schlüssel zeigt sie erfundene Beispieldaten.

## Echte Preise

1. Kostenlosen API-Schlüssel auf <https://creativecommons.tankerkoenig.de> anfordern.
2. `.env.example` nach `.env` kopieren und den Schlüssel bei `TANKERKOENIG_API_KEY` eintragen.
3. App neu starten.

`.env` wird von Git ignoriert. Der Schlüssel bleibt auf dem Server und wird nie an den Browser geschickt.

## Preisverlauf

Jede Tankstelle zeigt ihren Preisverlauf für Tag, Woche, Monat und Jahr. Tankerkönig liefert keine alten Preise, darum schreibt der Server selbst mit, sobald ein API-Schlüssel eingetragen ist. Der Verlauf beginnt also mit der ersten Suche.

- Im Umkreis von 25 km um die gesuchten Orte fragt der Server alle 15 Minuten nach, auch wenn niemand die App benutzt. Das kostet je Gegend eine Abfrage, egal wie viele Tankstellen darin liegen.
- Das gilt für höchstens fünf Gegenden. Vorrang haben die, in denen an den meisten Tagen gesucht wurde. Nach 90 Tagen ohne Suche ist eine Gegend vergessen.
- Gesuchte Orte merkt sich der Server nur auf etwa einen Kilometer genau.
- Preise bleiben ein Jahr gespeichert. Bei 250 Tankstellen und 20 Preisänderungen am Tag sind das rund 170 MB.

Mit Docker liegen die Preise im Volume `preise`. Es entsteht beim ersten Start von selbst und bleibt beim Aktualisieren erhalten, `docker compose down -v` würde es löschen. Ohne Docker liegen sie im Ordner `data`.

## Mit Docker hinter Caddy

Für den Zugriff von unterwegs läuft die App als Container, und ein Caddy auf einem anderen Rechner oder in einem anderen Container leitet an sie weiter.

1. `.env.example` nach `.env` kopieren und den API-Schlüssel eintragen. Ist Port 3000 schon belegt, auch `PORT` ändern.
2. Container starten:

   ```bash
   docker compose up -d --build
   ```

3. Diesen Block mit der IP-Adresse des Docker-Rechners in die Caddyfile aufnehmen und Caddy neu laden:

   ```caddyfile
   schluckspecht.example.org {
       reverse_proxy 192.168.1.10:3000
   }
   ```

Im Router gehören nur die Ports 80 und 443 von Caddy freigegeben, nicht dieser.

Die App hat keine Anmeldung: Wer die Adresse kennt, kann sie benutzen. Damit niemand den API-Schlüssel aufbraucht, gehen in fünf Minuten höchstens 30 Abfragen an Tankerkönig hinaus. Suchmaschinen sind gebeten, die Seite nicht aufzunehmen.

Aktualisieren:

```bash
git pull --ff-only
```

```bash
docker compose up -d --build
```

„Mein Standort“ funktioniert im Browser nur über HTTPS oder localhost, die Ortssuche immer.

## Gut zu wissen

- Gleiche Abfragen gehen höchstens alle 5 Minuten an Tankerkönig, dazwischen kommt die Antwort aus dem Zwischenspeicher.
- Ort und Umkreis ändert ein Tipp auf den Ortsnamen. Wer die Karte verschiebt, kann dort mit „Hier suchen“ weitersuchen.
- Grün und Rot vergleichen die Preise aller geladenen, geöffneten Tankstellen. Punkte auf der Karte zeigen beim Vergrößern ihren Preis.
- Favoriten und Einstellungen liegen im Browser und gelten nur für das jeweilige Gerät.
- Tests: `npm test`

## Datenquellen

- Preise: [Tankerkönig](https://creativecommons.tankerkoenig.de) / MTS-K
- Karte und Ortssuche: © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende
- Kartenanzeige: [Leaflet](https://leafletjs.com) (liegt in `public/vendor`)
- Namen und Logos der Tankstellen gehören ihren jeweiligen Inhabern.
