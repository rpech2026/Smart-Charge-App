# Lade-App

Web-App fürs Handy: Ladesäulen in Deutschland finden, filtern und Kosten mit dem eigenen
Vertrag bei smart charge@street berechnen. Kein Angebot von smart, DCS oder IONITY.

## Was sie kann

- Karte und Liste rund um den eigenen Standort, einen Ort oder den Kartenausschnitt
- Sortieren nach Entfernung, bekanntem Preis oder Ladezeit
- Filter: nur Schnelllader, nur IONITY, Umkreis
- IONITY-Kosten mit Vertrag und Paket. Der Preis ist unter „Tarif“ änderbar.
- Eigene Preise je Station eintragen, Stationen merken, Navigation starten

## Was sie noch nicht kann

- **Live-Belegung und Preise ohne Vertrag.** Die App zeigt „Keine Live-Daten“ und „Preis unbekannt“.
  Der Anschluss ist in `live.js` vorbereitet, eine Datenquelle fehlt noch.
- Routenplanung und Reservierung.
- Erkennen, ob eine Säule die smart-Ladekarte annimmt. Das steht nicht im Register.

## Aufbau

Statische Dateien ohne Build-Schritt. `npm start` (Python 3) zeigt die App unter http://localhost:8080,
`npm test` prüft Rechenlogik und Datenumwandlung (Node 22).

| Datei | Inhalt |
| --- | --- |
| `app.js` | Anzeige, Karte, Bedienung |
| `logik.js` | Preise, Ladezeit, Suche, Entfernung |
| `live.js` | Anschluss für Live-Daten |
| `daten/` | Standorte in Kacheln von 0,5 Grad, dazu IONITY, Orte und Stand |
| `werkzeuge/register-umwandeln.mjs` | erzeugt `daten/` |

### Standorte aktualisieren

CSV von der [Bundesnetzagentur](https://www.bundesnetzagentur.de/ladeinfrastruktur) laden, dann:

    node werkzeuge/register-umwandeln.mjs Ladesaeulenregister_BNetzA_JJJJ-MM-TT.csv

## Quellen und Lizenzen

- Standorte: Ladesäulenregister der Bundesnetzagentur, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de),
  zusammengefasst. Die Lizenz ist aus Sekundärquellen übernommen, vor einer größeren Veröffentlichung prüfen.
- Kartenbild: OpenStreetMap-Mitwirkende, geladen von tile.openstreetmap.org
  ([Nutzungsregeln](https://operations.osmfoundation.org/policies/tiles/), keine Verfügbarkeitszusage)
- Leaflet (BSD-2-Clause) und Barlow (OFL) liegen mit Lizenztext unter `vendor/`
