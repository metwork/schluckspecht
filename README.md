# Schluckspecht

Spritpreise in der Umgebung, für den Eigengebrauch: Umkreissuche bis 25 km, Super E5, Super E10 und Diesel, Liste, Karte und Favoriten.

## Starten

Benötigt wird [Node.js](https://nodejs.org) ab Version 20.12. Weitere Pakete müssen nicht installiert werden.

```bash
npm start
```

Danach läuft die App auf <http://localhost:3000>. Ohne API-Schlüssel zeigt sie erfundene Beispieldaten.

## Echte Preise

1. Kostenlosen API-Schlüssel auf <https://creativecommons.tankerkoenig.de> anfordern.
2. `.env.example` nach `.env` kopieren und den Schlüssel bei `TANKERKOENIG_API_KEY` eintragen.
3. App neu starten.

`.env` wird von Git ignoriert. Der Schlüssel bleibt auf dem Server und wird nie an den Browser geschickt.

## Mit Docker hinter Caddy

Für den Zugriff von unterwegs läuft die App als Container, und ein Caddy auf einem anderen Rechner oder in einem anderen Container leitet an sie weiter.

1. `.env.example` nach `.env` kopieren und `APP_PASSWORD` und den API-Schlüssel eintragen. Ist Port 3000 schon belegt, auch `PORT` ändern.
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

Der Port ist damit im Heimnetz offen, aber durch die Anmeldung geschützt. Im Router gehören nur die Ports 80 und 443 von Caddy freigegeben, nicht dieser.

Aktualisieren:

```bash
git pull --ff-only
```

```bash
docker compose up -d --build
```

Eine Anmeldung gilt 30 Tage pro Gerät und übersteht Neustarts. Ein neues `APP_PASSWORD` meldet alle Geräte ab. Nach fünf Fehlversuchen verdoppelt sich die Wartezeit mit jedem weiteren, bis 15 Minuten.

„Mein Standort“ funktioniert im Browser nur über HTTPS oder localhost, die Ortssuche immer.

## Gut zu wissen

- Gleiche Abfragen gehen höchstens alle 5 Minuten an Tankerkönig, dazwischen kommt die Antwort aus dem Zwischenspeicher.
- Langes Drücken (oder Rechtsklick) auf die Karte sucht rund um diesen Punkt.
- Favoriten und Einstellungen liegen im Browser und gelten nur für das jeweilige Gerät.
- Tests: `npm test`

## Datenquellen

- Preise: [Tankerkönig](https://creativecommons.tankerkoenig.de) / MTS-K
- Karte und Ortssuche: © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende
- Kartenanzeige: [Leaflet](https://leafletjs.com) (liegt in `public/vendor`)
