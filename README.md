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
| `docs/js/reef.js` | Weitere Wasserwerte, Messgeräte (z. B. Hanna HI736), Umrechnungen, Salz- und Nährstoffrechner, Aufgaben |
| `docs/js/tools.js` | Formulare und Ergebnisse der Rechner-Seite |
| `docs/js/icp.js` | ICP-Berichte lesen (PDF, CSV, Text) und bewerten |
| `docs/js/species.js` | Artenkatalog mit eigenen Kurztexten und Hinweisen |
| `docs/js/photos.js` | Fotos in der IndexedDB, Angaben und Markierungen für den Abgleich |
| `docs/js/viewer.js` | Fotos groß ansehen, zoomen und zwei Aufnahmen vergleichen |
| `docs/js/exif.js` | Aufnahmetag aus dem Foto lesen |
| `docs/js/demo-photos.js` | Gezeichnete Beispielfotos für die Demo |
| `docs/vendor/pdfjs/` | pdf.js 4.10.38 (Apache-2.0), wird erst beim Einlesen eines PDFs geladen |
| `docs/js/store.js` | Lokaler Speicher, Zusammenführen von Ständen |
| `docs/js/tanks.js` | Mehrere Aquarien: je eigener Speicherstand, Sicherung und Einlesen |
| `docs/js/legacy.js` | Übernahme der alten Tabs KH, CA, Setup |
| `docs/js/gas.js`, `sync.js` | Apps Script fürs eigene Google Sheet und der Abgleich damit |
| `docs/js/push.js` | Mitteilungen: Anmeldung dieses Geräts beim Mitteilungsdienst |
| `docs/js/i18n.js`, `en.js`, `species.en.js` | Sprachen, englische Texte |
| `docs/js/app.js`, `chart.js` | Oberfläche |

Neue Dateien müssen in die Liste in `docs/sw.js`, sonst fehlen sie offline.

`app.py`, `requirements.txt` und `.devcontainer/` gehören zur alten Streamlit-Fassung und können
weg, sobald die Daten übernommen sind.

## Sprachen

AquaCalc richtet sich nach der Sprache des Geräts: Deutsch, sonst Englisch. Umstellen lässt es sich im Setup und beim
ersten Start; die Wahl gilt für das Gerät. Selbst Eingegebenes wird nicht übersetzt.

Im Code steht der deutsche Text als ``t`Neues Aquarium` ``. Er ist der Schlüssel zur englischen Fassung in `en.js`,
Werte heißen dort `{0}`, `{1}`. `npm test` meldet fehlende und überflüssige Übersetzungen. Mitteilungen kommen auf
Englisch, sobald im Sheet die aktuelle Fassung des Skripts läuft.

## Rechnung

`Verbrauch = Pumpe + Einzelgaben − Wertänderung × ml pro Einheit`, zwischen den letzten zwei
Messtagen. Einzelgaben gelten als nach der Messung des Tages gegeben.

Einmalgaben mit Reinsalzen folgen aus den Molmassen, Salinität und Leitfähigkeit aus UNESCO EOS-80 und
PSS-78. Wasserwechsel stehen im Logbuch, gehen aber nicht in den Verbrauch ein; die App weist darauf hin.

Fotos: Die Angaben stehen beim Abgleich im Tab `App_Fotos`, die Bilder in einem Ordner in Google Drive. Sie
reisen einzeln (`photoput`, `photoget`), nachdem `sync` die Listen verglichen hat. Antwortet `sync` ohne
`photos`, läuft im Sheet noch die ältere Fassung des Skripts, und nur die Einträge gleichen sich ab.

Mitteilungen: Jedes Gerät meldet sich mit einem eigenen Schlüsselpaar bei Web Push an und gibt die Anmeldung beim
Abgleich an das Skript (`remind`). Dort prüft `erinnern` stündlich die fälligen Aufgaben und verschickt die Mitteilung
selbst, verschlüsselt nach RFC 8291 und unterschrieben nach RFC 8292. Apps Script kennt weder P-256 noch AES-GCM, deshalb
stehen beide in `gas.js`. Am iPhone geht es ab iOS 16.4 und nur vom Home-Bildschirm aus.

Tiere, Aufgaben und Notizen tragen ihren Text in `data`. Beim Abgleich reist er in der Spalte `param`,
damit ein schon eingerichtetes Apps Script nicht erneuert werden muss.
