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

## Auf dem Handy nutzen

Mit `HOST=0.0.0.0` in `.env` ist die App im Heimnetz unter `http://<IP des Rechners>:3000` erreichbar. „Mein Standort“ funktioniert im Browser nur über HTTPS oder localhost, die Ortssuche immer.

Die App hat keine Anmeldung. Stelle sie deshalb nicht ungeschützt ins Internet, sonst können Fremde dein Abfragekontingent verbrauchen.

## Gut zu wissen

- Gleiche Abfragen gehen höchstens alle 5 Minuten an Tankerkönig, dazwischen kommt die Antwort aus dem Zwischenspeicher.
- Langes Drücken (oder Rechtsklick) auf die Karte sucht rund um diesen Punkt.
- Favoriten und Einstellungen liegen im Browser und gelten nur für das jeweilige Gerät.
- Tests: `npm test`

## Datenquellen

- Preise: [Tankerkönig](https://creativecommons.tankerkoenig.de) / MTS-K
- Karte und Ortssuche: © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende
- Kartenanzeige: [Leaflet](https://leafletjs.com) (liegt in `public/vendor`)
