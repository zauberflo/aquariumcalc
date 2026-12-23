# AquaCalc

App für Riffaquarien: berechnet aus KH- und Calcium-Messungen den Verbrauch und die
gemeinsame Tagesdosis für Zwei-Komponenten-Lösungen (Oceamo Duo). Läuft im Browser, lässt sich
auf dem Homescreen installieren und funktioniert offline.

Die App liegt in `docs/` und braucht weder Server noch Build-Schritt.

- **Veröffentlichen:** GitHub Pages aus `main`, Ordner `/ (root)`. `index.html` leitet zur App in `docs/` weiter.
- **Lokal starten:** `npm start`, dann <http://localhost:8080>. Mit `?demo` gibt es Beispieldaten.
- **Tests:** `npm test` (Node 22, keine Abhängigkeiten).

| Datei | Aufgabe |
|---|---|
| `docs/js/calc.js` | Rechenlogik, reine Funktionen |
| `docs/js/store.js` | Lokaler Speicher, Zusammenführen von Ständen |
| `docs/js/legacy.js` | Übernahme der alten Tabs KH, CA, Setup |
| `docs/js/gas.js`, `sync.js` | Apps Script fürs eigene Google Sheet und der Abgleich damit |
| `docs/js/app.js`, `chart.js` | Oberfläche |

Neue Dateien müssen in die Liste in `docs/sw.js`, sonst fehlen sie offline.

`app.py`, `requirements.txt` und `.devcontainer/` gehören zur alten Streamlit-Fassung und können
weg, sobald die Daten übernommen sind.

## Rechnung

`Verbrauch = Pumpe + Einzelgaben − Wertänderung × ml pro Einheit`, zwischen den letzten zwei
Messtagen. Einzelgaben gelten als nach der Messung des Tages gegeben.
