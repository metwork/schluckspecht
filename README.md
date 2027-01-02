# Schluckspecht

Spritpreise in Deutschland und Österreich für den Eigengebrauch. Die App hat eine Umkreissuche bis 25 km, Liste, Karte, Favoriten, Öffnungszeiten und Preisverlauf.

## Starten

Benötigt wird [Node.js](https://nodejs.org) ab Version 22.16. Weitere Pakete müssen nicht installiert werden.

```bash
npm start
```

Danach läuft die App auf <http://localhost:3000>. Ohne Tankerkönig-Schlüssel gibt es in Deutschland Beispieldaten. Österreich funktioniert unabhängig vom deutschen Schlüssel. Bei einer gemeinsamen Suche werden die Beispieldaten ausgeblendet.

## Deutsche Preise

1. Kostenlosen API-Schlüssel auf <https://creativecommons.tankerkoenig.de> anfordern.
2. `.env.example` nach `.env` kopieren und den Schlüssel bei `TANKERKOENIG_API_KEY` eintragen.
3. App neu starten.

`.env` wird von Git ignoriert. Der Schlüssel bleibt auf dem Server und wird nie an den Browser geschickt.

## Österreich und Grenzgebiet

Die Ortssuche findet Adressen und Postleitzahlen in beiden Ländern. Auch bei GPS und „Hier suchen“ prüft der Server anhand vereinfachter Landesgrenzen, welche Dienste für den Suchkreis infrage kommen. Die Entfernung zur Tankstelle entscheidet, ob sie in der Liste steht. Gibt es Treffer in beiden Ländern, kannst du zwischen „Alle“, „Deutschland“ und „Österreich“ wechseln.

- Diesel lässt sich gemeinsam vergleichen. E-Control nennt für Super 95 keinen Ethanolanteil. Deshalb sind Super 95, E5 und E10 getrennte Sorten. Die App merkt sich die Sortenauswahl je Land.
- Die erste Liste zeigt die Treffer am Suchpunkt. Anschließend sucht die App an weiteren Tankstellen im gewählten Umkreis nach fehlenden Diesel- und Super-95-Preisen. Die Entfernung bezieht sich immer auf den ursprünglichen Suchpunkt. Oben siehst du, wie viele österreichische Stationen einen Preis für die gewählte Sorte haben.
- E-Control liefert pro Suchpunkt und Sorte bis zu zehn nahe Tankstellen und üblicherweise die fünf günstigsten Preise, bei Gleichstand auch mehr. Selbst direkt an der Tankstelle kann der Preis fehlen. Die Gesamtliste und die Preise können daher unvollständig bleiben. Ein Strich steht für eine fehlende Meldung. Beim Vergleich mit österreichischen Preisen entfällt der Durchschnitt.
- Für weitere Standorte lädt der Server bei Bedarf den österreichischen Tankstellenbestand von OpenStreetMap über die Overpass API und speichert ihn eine Woche in `austria-osm.json` im Datenordner. Die Abfrage enthält keine persönlichen Suchorte. Bei einem Ausfall verwendet die App den letzten Bestand oder sucht nur mit E-Control.
- Der Zusatz „Standort“ kennzeichnet Einträge aus OpenStreetMap ohne zugeordnete Preismeldung. Im Umkreis von 75 m um einen vorhandenen Eintrag blendet die App zusätzliche Standortmarkierungen aus. Preise und Verläufe führt sie ausschließlich anhand der E-Control-ID zusammen.
- Bei österreichischen Favoriten merkt sich der Browser auch den ursprünglichen Suchpunkt auf drei Nachkommastellen gerundet. Beim Öffnen der Favoriten oder der Stationsdetails prüft die App fehlende Preise zusätzlich am Stationsstandort. Fehlt die Station in der Auswahl, bleiben Adresse und Route verfügbar.
- Die Anbindung setzt eine entsprechende Erlaubnis voraus. E-Control gibt den [Spritpreisrechner laut FAQ](https://www.e-control.at/spritpreisrechner) nicht allgemein für Drittangebote frei. Die Schnittstelle kann sich ändern.

## Preisverlauf

Tankstellen mit Preisdaten zeigen ihren Preisverlauf für Tag, Woche, Monat und Jahr. Der Server zeichnet echte Preise ab der ersten Abfrage auf. Fehlt bei E-Control eine Preismeldung, kann der Verlauf Lücken haben. Vorhandene deutsche Verläufe bleiben beim Update erhalten.

- Der Stern neben dem Ortsnamen merkt sich einen Ort als Favorit, höchstens zehn sind möglich. Um gemerkte Orte fragt der Server alle 15 Minuten die Preise ab, immer bis 25 km und auch dann, wenn niemand die App benutzt. Pro Ort braucht der Server für Deutschland eine Abfrage und für Österreich zwei.
- An allen anderen Orten zeichnet er nur auf, was beim Benutzen der App geladen wird. Der Verlauf hat dort also Lücken.
- Die Orte selbst speichert der Browser. Der Server hebt nur ihre auf etwa einen Kilometer gerundete Lage auf, ohne Namen. Nach 90 Tagen, in denen kein Gerät mit diesem Ort die App geöffnet hat, fragt er ihn nicht mehr ab.
- Preise bleiben ein Jahr gespeichert. Bei 250 Tankstellen und 20 Preisänderungen am Tag sind das rund 170 MB.

Mit Docker liegen die Preise im Volume `preise`. Es entsteht beim ersten Start von selbst und bleibt beim Aktualisieren erhalten, `docker compose down -v` würde es löschen. Ohne Docker liegen sie im Ordner `data`.

## Tanktipp für Deutschland

Steht eine deutsche Tankstelle oben in der Übersicht oder bei den Favoriten, zeigt der Specht in seiner Sprechblase die Empfehlung und den Abstand zum bisherigen Durchschnittspreis dieser Station. Tippe auf die Sprechblase, um den Preisverlauf, den Durchschnitt und die Veränderung seit der letzten Stunde zu sehen. Bei einer Ersparnis siehst du dort auch den Vergleich mit den aktuell geöffneten Tankstellen der Liste, sofern der Listenschnitt verfügbar ist. Der Tanktipp bleibt auch in den Stationsdetails abrufbar.

Für die Empfehlung zählt der bisherige Verlauf derselben Sorte an dieser Station. Jede aufgezeichnete Minute hat das gleiche Gewicht. Sind mindestens 18 der letzten 24 Stunden erfasst, gilt der Schnitt dieser Aufzeichnungen. Sonst zählen die letzten zwei Stunden. Diese beiden Stunden müssen in jedem Fall lückenlos vorliegen.

- **Jetzt tanken** erscheint ab 2 ct/l unter dem Schnitt. Steigt der Preis gegenüber vor einer Stunde um mindestens 1 ct/l, genügt schon 1 ct/l unter dem Schnitt.
- **Eher abwarten** erscheint ab 2 ct/l über dem Schnitt. Fällt der Preis gegenüber vor einer Stunde um mindestens 1 ct/l, genügt schon 1 ct/l über dem Schnitt.
- **Bei Bedarf tanken** erscheint in allen anderen Fällen mit ausreichenden Daten.

Die nächste Preisänderung lässt sich damit nicht vorhersagen. Es gibt keine feste Uhrzeit. Der Tipp entfällt bei geschlossenen Stationen, fehlenden oder veralteten Preisen und wenn der aktuelle Preis vom letzten Eintrag im Verlauf abweicht. Nach zehn Minuten läuft er ab. Für Österreich liefert E-Control nur eine Auswahl an Preisen, daher gibt es dort keinen Tanktipp.

## Clever tanken

Unter „Clever tanken“ (`/compare`) findest du die günstigste Tankstelle für deine Tankmenge inklusive Hin- und Rückfahrt. Die Übersicht verlinkt über „Rangliste“ direkt dorthin. Die ersten sechs Plätze sind sofort sichtbar, weitere kannst du einblenden. Eine Zeile öffnet die Rechnung mit Tankfüllung, Fahrtkosten und dem Unterschied zu Platz 1. Gibt es für höchstens 30 Cent mehr eine kürzere Fahrt, zeigt die App die günstigste dieser Alternativen an. Bei gleichen Gesamtkosten teilen sich die Stationen einen Platz und die kürzere Fahrt steht zuerst.

Wähle zwischen 10 und 60 Litern in Einerschritten oder tippe auf einen der 5er-Werte. Direkt unter dem Regler zeigt „Platz 1 nach Tankmenge“, bei welchen Mengen eine Station oder mehrere gemeinsam vorn liegen. Der aktuelle Bereich ist hervorgehoben. Ein Tipp auf einen anderen Bereich wählt den nächstgelegenen Wert darin. Gewinnt dieselbe Station bei allen Mengen eindeutig, genügt eine kurze Zeile.

Der Browser merkt sich Tankmenge und Verbrauch auf diesem Gerät. Unter der Rangliste kannst du „So rechnen wir“ aufklappen und die Werte auf 40 Liter und 6,5 l/100 km zurücksetzen. Ältere Einstellungen über 60 Liter werden auf 60 Liter begrenzt. Die Quellen und den Link „Kartenfehler melden“ findest du im Seitenfuß, Details zum Routendienst und den Lizenzen unter „Hinweise“.

Die Rangliste berücksichtigt geöffnete Stationen mit aktuellem Preis für die gewählte Sorte. In Österreich fehlen je nach Abfrage Preise. Bei Diesel lassen sich auch Stationen beiderseits der Grenze vergleichen. Der Suchort ist der Ausgangspunkt für die Fahrt. Bei einem Ort oder einer Postleitzahl entspricht er dem Suchtreffer. Für die Fahrt von deiner aktuellen Position wählst du „Mein Standort“.

Über die Lupe oder den Ortsnamen öffnest du „Wo willst du tanken?“. Wähle dort „Auf Karte auswählen“ und tippe auf den gewünschten Punkt oder verschiebe die Karte unter der Markierung. Die Pfeiltasten funktionieren ebenfalls. Der blaue Kreis zeigt bei aktiver Ortung die vom Gerät gemeldete Genauigkeit. „Zurücksetzen“ zentriert die Karte wieder auf den bisherigen Ort. „Ort übernehmen“ legt den Punkt für die Umkreissuche und die Fahrtkosten fest. Mit dem Stern kannst du ihn als Favoriten speichern. Über „Mein Standort“ aktivierst du wieder die Ortung.

Der Rechner addiert zur Tankfüllung die Spritkosten einer eigenen Hin- und Rückfahrt. Für den verfahrenen Sprit gilt ein einheitlicher Literpreis von der nach Luftlinie nächsten geöffneten Station mit Preis. Tankfüllung und Fahrtkosten werden einzeln auf Cent gerundet. Zeit, Maut und Verschleiß bleiben unberücksichtigt.

### Fahrstrecken und Datenschutz

Die Übersicht zeigt die Preise sofort und fragt im Hintergrund bis zu zwei Strecken für die Vorschau ab. „Clever tanken“ berechnet die Fahrstrecken in Gruppen von bis zu zehn Zielen. Die App beginnt mit günstigen und nahen Stationen. Wenn die Tankfüllung allein schon mehr kostet als die sechstgünstigste berechnete Summe, kann sie die Strecke überspringen. Bei geöffneten Tankmengenbereichen prüft die App zusätzlich alle Mengen von 10 bis 60 Litern und lädt dafür benötigte Strecken nach. Die Bereiche sind anfangs geöffnet. Beim Einblenden aller Stationen lädt die App die übrigen Strecken nach.

Ohne vollständigen Hin- und Rückweg bleibt die Summe offen. Luftlinien gehen nie als Straßenkilometer in die Kosten ein. Solange eine fehlende Strecke Platz 1 ändern oder zu einem Gleichstand führen kann, ist die Empfehlung als vorläufig gekennzeichnet.

Für die Vorschau und die Rangliste übergibt der Server Start und Ziel mit jeweils fünf Nachkommastellen an einen OSRM-Routendienst. Die reine Preissuche bei den Anbietern verwendet weiterhin drei Nachkommastellen. Dieser berechnet beide Richtungen getrennt. Es handelt sich um geplante Straßenrouten ohne Live-Verkehr. Der Server hält die Strecken für 24 Stunden im Arbeitsspeicher. Tankmenge und Verbrauch bleiben auf dem Gerät.

„Google Maps“ und die Navigationspfeile öffnen die Autoroute zur gewählten Station. Erst beim Öffnen erhält Google Maps den Zielpunkt sowie einen gegebenenfalls manuell gesetzten Kartenpunkt. Bei „Mein Standort“ und normalen Ortssuchen lässt Schluckspecht das Startfeld frei, damit Maps den Gerätestandort nutzen kann. Je nach Gerät, Standortfreigabe und Entfernung zum Startpunkt startet die Navigation oder es erscheint eine Routenvorschau. Die Strecke kann von der OSRM-Berechnung abweichen.

- Standardmäßig ist für den privaten Einsatz [routing.openstreetmap.de](https://routing.openstreetmap.de/about.html) von FOSSGIS eingestellt. Der Dienst protokolliert die Abfragen und garantiert keine Verfügbarkeit. Die [Nutzungsbedingungen](https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/) verlangen eine erreichbare Kontaktadresse des Betreibers. Trage dafür in der `.env` bei `ROUTING_CONTACT` eine zur Veröffentlichung bestimmte E-Mail-Adresse ein. Die App zeigt sie unter „Hinweise“ an.
- Alternativ kannst du mit `OSRM_URL` deinen eigenen OSRM-Server für Autos angeben, beispielsweise `http://osrm:5000`. Benötigt wird die Table-API mit `annotations=distance`. Für den Standarddienst ist kein API-Schlüssel erforderlich.
- Die Instanz begrenzt neue Streckenabfragen auf eine pro Sekunde, zehn pro Minute und 1.000 in 24 Stunden. Gleiche Anfragen teilen sich das Ergebnis. Nach Änderungen an der Konfiguration den Server neu starten.

## Mit Docker hinter Caddy

Für den Zugriff von unterwegs läuft die App als Container, und ein Caddy auf einem anderen Rechner oder in einem anderen Container leitet an sie weiter.

1. `.env.example` nach `.env` kopieren und den API-Schlüssel eintragen. Für den Routendienst `ROUTING_CONTACT` oder einen eigenen Server unter `OSRM_URL` konfigurieren. Ist Port 3000 schon belegt, auch `PORT` ändern.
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

Die App hat keine Anmeldung. Wer die Adresse kennt, kann sie benutzen. In fünf Minuten gehen höchstens 30 Abfragen nach Preisen und 15 nach Öffnungszeiten an Tankerkönig sowie 30 Abfragen an E-Control hinaus. Davon verwendet der Server höchstens 20 für die automatische Erweiterung der österreichischen Suche. So bleiben Abfragen für Ortswechsel, Favoriten und Stationsdetails übrig. Suchmaschinen sind gebeten, die Seite nicht aufzunehmen.

Aktualisieren:

```bash
git pull --ff-only
```

```bash
docker compose up -d --build
```

Eine noch geöffnete App lädt sich danach von selbst neu. Welche Version läuft, steht ganz unten in der App.

## Auf dem iPhone

Vom Home-Bildschirm startet Schluckspecht wie eine App, ohne die Leisten von Safari. Dafür muss die Adresse mit `https://` beginnen.

1. Adresse in Safari öffnen.
2. Auf „Teilen“ tippen, dann auf „Zum Home-Bildschirm“.

- Die App auf dem Home-Bildschirm hat einen eigenen Speicher. Favoriten, die schon in Safari gemerkt sind, fehlen dort und müssen neu gemerkt werden.
- Sie startet aus einer Kopie auf dem Gerät, darum sofort und auch bei schlechtem Netz. Preise kommen immer vom Server. Gibt es eine neue Version, erneuert sich die Kopie von selbst.
- Nach unten ziehen lädt die Preise neu. Das Fenster mit den Details lässt sich nach unten wegziehen.

## Links im Browser

Die Übersicht liegt unter `/`, die Karte unter `/map`, „Clever tanken“ unter `/compare` und die Favoriten unter `/favorites`. Die Ortssuche öffnet sich unter `/search`, die Kartenauswahl unter `/search/map` und die Quellenhinweise unter `/info`. Auf großen Bildschirmen stehen Karte und Übersicht nebeneinander. Die Browserpfeile führen dich zurück und wieder vorwärts.

Über „Details“ oder eine Tankstellenzeile kannst du den Link zu einer Station kopieren und in einem neuen Tab öffnen. Die Adresse `/station/<ID>` enthält zusätzlich die gerundeten Koordinaten der Tankstelle. So kann Schluckspecht sie auch außerhalb des aktuellen Umkreises finden. Der zuletzt gewählte Suchort bleibt erhalten. GPS-Position, Suchbegriffe und persönliche Favoriten bleiben aus der Adresse heraus. Ein geteilter Favoritenlink öffnet die Favoriten des jeweiligen Browsers.

## Gut zu wissen

- Schluckspecht merkt sich die letzte Ortswahl in diesem Browser, auch nach einem Neustart oder einer längeren Pause. Das gilt für Suchtreffer, übernommene Kartenpunkte, gemerkte Orte und „Hier suchen“ auf der Karte.
- Beim ersten Besuch und nach der Wahl von „Mein Standort“ fragt die App beim Öffnen die aktuelle Position ab. Dafür braucht der Browser deine Erlaubnis und HTTPS oder localhost. Falls die Ortung scheitert, zeigt die App den letzten Standort oder beim ersten Start Nürnberg. Beim erneuten Öffnen versucht sie die Ortung wieder.
- Bei „Mein Standort“ fordert die App bei jeder Ortung eine frische Position mit hoher Genauigkeit an, auch beim Aktualisieren der Preise über den Pfeil. Nach 15 Sekunden läuft die Anfrage ab. Das Gerät bestimmt die erreichbare Genauigkeit. Bei einer Abweichung von mindestens zehn Metern vom bisherigen Startpunkt berechnet die App die Fahrstrecken neu. Das Standort-Symbol übernimmt die neue Position auch bei kleineren Abständen.
- Die Meterangabe neben dem Preisstand zeigt die vom Browser geschätzte Genauigkeit der letzten erfolgreichen Messung. Bei mehr als 50 Metern erscheint „Ungenaue Ortung“. Bei einer fehlenden Angabe ist die Genauigkeit unbekannt. Die App speichert diese Messgenauigkeit nur für die laufende Sitzung.
- Bei „Mein Standort“ erscheint in der Übersicht und in „Clever tanken“ die nahegelegene Straße. Die Hausnummer erscheint, wenn die gemeldete Genauigkeit höchstens 50 m beträgt und der gefundene Adresspunkt höchstens 50 m entfernt liegt. Ohne Straßentreffer bleibt „Mein Standort“ stehen. Für die Fahrt gilt weiter der gemessene Startpunkt.
- Auch für übernommene Kartenpunkte erscheint die nahegelegene Straße mit Hausnummer, sofern der Adresspunkt höchstens 50 m entfernt liegt. Ohne Straßentreffer erscheint „Kartenpunkt“. Bei einem selbst benannten Favoriten steht die Adresse unter seinem Namen. Für die Fahrt gilt immer der gewählte Punkt.
- Für die Adresse fragt der Server Nominatim von OpenStreetMap mit den auf fünf Nachkommastellen gerundeten Koordinaten ab. Der Server hält die Ergebnisse bis zu 24 Stunden im Arbeitsspeicher. Ortssuche und Adressabfrage teilen sich das Limit von einer Anfrage pro Sekunde und 30 Anfragen in fünf Minuten. Der Browser speichert die gefundene Adresse nur dann dauerhaft, wenn du sie als Namen eines Favoriten übernimmst.
- Der Umkreis steht neben der Sorte. Jeder gemerkte Ort hat seinen eigenen, überall sonst gilt der zuletzt gewählte. Bei den Favoriten steht zu jedem Ort der günstigste Preis in seinem Umkreis.
- „Stand 14:32 Uhr“ gibt die Abrufzeit der Preise an. Bei mehreren Quellen steht oben der älteste Abruf, in den Details der jeweilige Stand.
- Der Punkt am Tankstellenlogo zeigt den gemeldeten Öffnungsstatus. Grün bedeutet geöffnet, Rot bedeutet geschlossen. Bei geschlossenen Stationen steht zusätzlich „Geschlossen“ unter dem Preis. Ein graues Fragezeichen bedeutet, dass die Angabe fehlt.
- Der Server speichert die Ergebnisse der Preissuche fünf Minuten zwischen. Die Öffnungszeiten kommen bei E-Control gleich mit, bei Tankerkönig separat einmal am Tag.
- Grün und Rot vergleichen die Preise aller geladenen, geöffneten Tankstellen. Punkte auf der Karte zeigen beim Vergrößern ihren Preis.
- Favoriten, also Tankstellen und Orte, und Einstellungen liegen im Browser und gelten nur für das jeweilige Gerät.

## Markennamen

Liste, Karte, Details und Favoriten verwenden denselben lokalen [Markenkatalog](public/brand-names.js). Er enthält auch italienische Namen für die spätere Anbindung. Die Preissuche unterstützt weiterhin Deutschland und Österreich.

Pro Zeile steht der Anzeigename zuerst, danach folgen alternative Schreibweisen. Bei „Api-Ip“ zeigt die App beispielsweise „IP“. Ortszusätze werden nur für ausgewählte Marken abgetrennt. Bei Sammelbezeichnungen wie „Freie Tankstelle“ verwendet die App den Stationsnamen.

Die App lädt Logos ausschließlich aus [public/brands/](public/brands/). Fehlt ein Bild oder lässt es sich nicht laden, erscheint das Kürzel. Die Zuordnung in [LOGOS](public/stations.js) verwendet den Anzeigenamen aus dem Katalog. So bekommen ähnliche Marken wie „Q8“ und „Q8 Easy“ jeweils nur ihr eigenes Bild.

Bei regionalen oder mehrdeutigen Marken prüft `logoFile` zusätzlich das Land und bei Bedarf die Stationsdaten. Das deutsche SB-Tank-Logo setzt eine ausdrückliche Markenangabe voraus. Das Logo von Tankpoint Moordorf gilt nur für die Auricher Straße 100 in 26624 Südbrookmerland. Für „Roth“ in Deutschland muss der Stationsname auf Adolf Roth oder Roth Energie verweisen.

### Logos ergänzen

1. Die aktuelle Marke und die Nutzungsbedingungen der Vorlage prüfen. Eine Vektordatei oder ein Rasterbild mit mindestens 128 Pixeln an der langen Seite verwenden.
2. Das Motiv proportional auf transparentem Grund platzieren. Als optimiertes PNG mit 192 × 192 Pixeln und höchstens 10 KiB speichern. Rund beschnitten auf weißem Grund bei 42 Pixeln mit Statuspunkt und bei 22 Pixeln ohne Punkt prüfen.
3. Den Anzeigenamen mit dem Dateinamen ohne Endung in `LOGOS` eintragen. Standortgebundene Logos in `logoFile` zuordnen und in [den Tests](test/stations.test.js) mit einer passenden und einer abweichenden Station prüfen. Angaben zu Urheber, Lizenz, Quelle und Änderungen für Bilder mit Nachweispflicht in den [Bildnachweisen](public/logos.html) ergänzen.
4. `npm run build` und `npm test` ausführen. Die App speichert die neuen Bilder beim nächsten Update auch für den Offlinebetrieb.

### Weitere Logos mit Logo.dev prüfen

`node scripts/logos/import.js` zeigt die geplanten Abfragen aus der [Suchliste](scripts/logos/targets.js) ohne Netzwerkzugriff an. Eingebaute Logos und bereits gespeicherte Treffer werden übersprungen.

Für den [Download](https://www.logo.dev/docs/platform/self-hosting) einmalig `npm ci --prefix scripts/logos` ausführen und den Secret Key von Logo.dev als `LOGO_DEV_SECRET_KEY` in der lokalen `.env` oder als Umgebungsvariable setzen. Nur das optionale Skript benötigt diesen Schlüssel. Vor dem Abruf die [Kosten pro Abfrage](https://www.logo.dev/docs/platform/credits) prüfen. Auch für eine gefundene Marke ohne Bild können Credits anfallen.

```bash
node scripts/logos/import.js --fetch --only=tankpool24
node scripts/logos/import.js --fetch --limit=3
node scripts/logos/import.js --fetch
```

Die drei Beispiele laden eine bestimmte Marke, bis zu drei oder alle offenen Treffer. Das Skript prüft die Originalgröße und die Sichtbarkeit auf Weiß und erzeugt PNGs nach den Vorgaben oben. `data/logo-check/index.html` zeigt die Vorschläge in beiden Anzeigegrößen und markiert identische Bilder bei verschiedenen Anbietern. Der Ordner bleibt lokal und wird von Git ignoriert.

Vor der Übernahme die Marke, das Land, die Lesbarkeit und die Nutzungsbedingungen prüfen. Gerade bei Namenssuchen kann der Treffer zu einem anderen Anbieter gehören. „GO“ und „PM“ haben in Deutschland und Italien jeweils unterschiedliche Betreiber. Geeignete Dateien nach `public/brands/` kopieren und wie unter [Logos ergänzen](#logos-ergänzen) eintragen. Die Skripttests laufen mit `npm --prefix scripts/logos test` ohne API-Zugriff.

## Entwickeln

Die Version ist der Tag der letzten Änderung, ab der zweiten am selben Tag mit laufender Nummer, zum Beispiel `2026.12.29-2`. Nach einer Änderung am Programm vergibt dieser Befehl eine neue. `public/version.js` gehört dann mit in den Commit.

```bash
npm run build
```

Die Tests schlagen fehl, wenn das vergessen wurde:

```bash
npm test
```

Der Browser startet die App aus seiner Kopie, auch auf localhost. Damit er jede Änderung sofort zeigt, in den Entwicklertools von Chrome unter „Application“, „Service workers“ die Option „Bypass for network“ einschalten.

## Datenquellen

- Deutsche Preise von [Tankerkönig](https://creativecommons.tankerkoenig.de) / MTS-K
- Österreichische Preise vom [E-Control Spritpreisrechner](https://www.spritpreisrechner.at/)
- Vereinfachte Landesgrenzen aus [Natural Earth](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/) (Public Domain)
- Karte, Ortssuche und zusätzliche Standorte in Österreich von © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkenden (ODbL)
- Markenkatalog vom 29.12.2026 mit aufbereiteten Daten von © [OpenStreetMap-Mitwirkenden](https://www.openstreetmap.org/copyright) über die Overpass API ([ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)) und dem italienischen [Ministero delle Imprese e del Made in Italy](https://www.mimit.gov.it/it/open-data/elenco-dataset/carburanti-prezzi-praticati-e-anagrafica-degli-impianti) (Feld „Bandiera“, Auszug vom 28.12.2026, [IODL 2.0](https://www.dati.gov.it/iodl/2.0/)). Die abgeleitete Markendatenbank steht unter ODbL 1.0.
- Schreibweisen mit dem [Name Suggestion Index](https://github.com/osmlab/name-suggestion-index/blob/main/data/brands/amenity/fuel.json), [clever-tanken](https://www.clever-tanken.de/marken) und Beispielen aus der E-Control-Suche abgeglichen.
- Kartenanzeige: [Leaflet](https://leafletjs.com) (liegt in `public/vendor`)
- Namen und Logos der Tankstellen gehören ihren jeweiligen Inhabern.
