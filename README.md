# Spritfinder (Schweiz)

Einmal tippen, in Google Maps landen, losfahren. Keine Werbung, kein Konto, keine Abhängigkeiten.

- Findet den Standort per GPS
- Zeigt nur **geöffnete** Tankstellen mit dem gewählten Kraftstoff (Bleifrei 95 · Bleifrei 98 · Diesel) und dem aktuellen Preis in CHF – inklusive Alter der Preisangabe
- Sucht zuerst im Umkreis von **5 km**, erweitert bei Bedarf automatisch auf 10 → 25 → 50 km
- Sortierung nach Entfernung oder Preis, die **günstigste** ist markiert
- Ein Tipp auf die Tankstelle startet die Route in **Google Maps** (mit der Place-ID der Tankstelle)
- Läuft als Web-App (PWA) auf dem iPhone-Homescreen, im iOS-Look (Hell/Dunkel, Dynamic Type, Bottom Sheet, Pull-to-Refresh)
- Zeigt beim Start sofort den letzten Stand (auch ohne Netz) und aktualisiert im Hintergrund
- Verständliche Fehlermeldungen (falscher Key, API nicht aktiviert, Referrer-Beschränkung, kein Netz)

E10 wird in der Schweiz nicht verkauft; Standard ist Bleifrei 95.

## Datenquelle: Google Maps

Preise, Öffnungsstatus und Preis-Zeitstempel kommen aus der **Places API (New)** (`places:searchNearby`, Feld `fuelOptions`). Das sind dieselben Preise, die Google Maps anzeigt.

Einrichten:

1. In der [Google Cloud Console](https://console.cloud.google.com) ein Projekt anlegen, **Places API (New)** aktivieren, Abrechnung hinterlegen (Google gewährt ein monatliches Gratiskontingent; `fuelOptions` gehört zu einer höheren Preisstufe – Kosten im Blick behalten und ein Budget-Limit setzen).
2. API-Key erstellen und **beschränken**: Anwendungsbeschränkung *HTTP-Referrer* auf die Adresse, unter der die App liegt, und API-Beschränkung auf *Places API (New)*. Der Key steckt im Browser und ist sonst für jeden einsehbar.
3. In der App unter ⚙ eintragen. Der Key bleibt im `localStorage` des Geräts.

Grenzen:

- Nearby Search liefert **maximal 20 Treffer**, nach Entfernung sortiert. In dichten Gebieten kann eine Tankstelle mit Preis ausserhalb der 20 nächsten liegen und fehlt dann.
- Google zeigt nicht für jede Tankstelle einen Preis. Ohne Preis wird eine Station nicht gelistet.
- Fehlt der Öffnungsstatus, wird die Station gelistet und mit «Öffnungszeiten unbekannt» vermerkt.

Unter ⚙ gibt es ausserdem **Demo-Daten** zum Ausprobieren ohne Key (auch via `?demo`).

## TV-Dashboard (Samsung Frame)

`https://acortese-wq.github.io/TankApp/tv.html`

Ein Bildschirm für die Wand: alle drei Sorten nebeneinander, gross genug für 3–4 m Abstand.

- **Fester Ort** statt GPS (der TV hat keinen Standort): Ort/Adresse eingeben (Google sucht die Koordinaten) oder direkt Koordinaten wie `46.85, 9.53`
- Je Sorte: **günstigster Preis** mit Tankstelle, Adresse, Entfernung und Alter der Preisangabe, dazu Durchschnitt, Preisspanne, Anzahl geöffneter Tankstellen und die nächsten drei Angebote mit Abstand in Rappen
- **Preisverlauf 7 Tage** (günstigster Preis) – wird auf dem TV selbst gesammelt, solange das Dashboard läuft
- **Automatische Aktualisierung** alle 30/60/120/240 Minuten, optional **Nachtpause 23–5 Uhr**; nur **eine** Google-Abfrage pro Aktualisierung (alle Sorten auf einmal). Ist im Umkreis gar nichts zu finden, wird automatisch erweitert
- Zeigt nach einem Neustart sofort den letzten Stand; bei Fehlern bleibt der letzte Stand (abgedunkelt) mit Hinweis stehen
- Quer- und Hochformat, Bedienung mit der Fernbedienung (Zurück-Taste schliesst die Einstellungen)

Einrichten am Samsung Frame:

1. TV-Browser öffnen (Apps › **Internet**) und die Adresse oben aufrufen.
2. Unter **Einstellungen** Ort, Umkreis, Intervall und den Google-Key eintragen → Speichern. Tipp: Mit der **SmartThings-App** lässt sich die Handy-Tastatur zum Tippen verwenden. Alternativ alles per Link: `tv.html#key=AIza…&ort=Chur&radius=10&interval=60` (oder `&lat=46.85&lng=9.53` statt `ort`).
3. Seite als Lesezeichen speichern.
4. Damit der TV nicht abschaltet: Einstellungen › Allgemein › **Eco-Lösung** › *Auto-Aus* ausschalten bzw. verlängern; ggf. Bildschirmschoner (*Autom. Schutzzeit*) anpassen.

Hinweise:

- Der Key ist derselbe wie für die iPhone-App (gleiche Referrer-Beschränkung `…/TankApp/*`).
- **Kosten:** Jede Aktualisierung ist eine Places-Abfrage der höheren Preisstufe (`fuelOptions`). 60 Minuten mit Nachtpause ≈ 18 Abfragen/Tag ≈ 550/Monat, plus die Abfragen der iPhone-App. Gratiskontingent und Budget-Limit in der Google Cloud Console prüfen.
- Benötigt einen aktuellen TV-Browser (Chromium-basiert, Samsung ab Modelljahr ca. 2021). Ältere Browser zeigen einen Hinweis.
- Im **Art-Modus** läuft der Browser nicht; das Dashboard ist für den TV-Betrieb gedacht. Nach dem Einschalten wird eine verpasste Aktualisierung nachgeholt.
- Demo ohne Key: `tv.html?demo`

## Lokal starten

```sh
npm start        # http://localhost:8080
npm test         # Unit-Tests der Logik (node:test, keine Dependencies)
```

Die Standortabfrage funktioniert nur über **HTTPS** oder `localhost`.

## Aufs iPhone

Die App wird über **GitHub Pages** ausgeliefert (HTTPS, nötig für den Standort):

`https://acortese-wq.github.io/TankApp/`

1. In Safari öffnen → Teilen → **Zum Home-Bildschirm**.
2. App vom Homescreen starten, Standort erlauben.
3. Der Einrichtungsassistent führt durch die Google-Einrichtung (Key erstellen, einfügen, verbinden). Danach ist alles erledigt.

Hinweis: Safari und die Homescreen-App haben **getrennte Speicher**. Den Key also in der Homescreen-App einfügen, nicht in Safari.

## Deployment (GitHub Pages)

`.github/workflows/pages.yml` führt bei jedem Pull Request die Tests aus und veröffentlicht bei jedem Push auf `main` automatisch. Der Cache-Name des Service Workers wird pro Commit gesetzt, Updates kommen so von selbst auf dem iPhone an.

Einmalig im Repository: **Settings → Pages → Source: GitHub Actions**.

## Aufbau

| Datei | Inhalt |
|---|---|
| `core.js` | reine Logik: Distanz, Normalisierung der Places-Antwort, Filter, Sortierung, Maps-Link, Kennzahlen/Verlauf fürs TV |
| `providers.js` | Google-Places-Abfrage, Ortssuche (Text Search), Demo-Daten, Cache der Rohdaten |
| `app.js` | UI, Standort, Radius-Erweiterung, Einstellungen |
| `tv.html`, `tv.css`, `tv.js` | TV-Dashboard (Samsung Frame): fester Ort, alle Sorten, Auto-Aktualisierung, Verlauf |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA-Hülle (nur die App-Dateien werden gecacht, Preise nie) |
