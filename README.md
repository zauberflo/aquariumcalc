# AquaCalc

Riffaquarium im Griff: Wasserwerte, Dosierung, Aufgaben, Tiere und Fotos in einer App. Kostenlos, läuft im Browser,
lässt sich auf dem Homescreen installieren und funktioniert offline.

**[App öffnen](https://zauberflo.github.io/aquariumcalc/docs/)** · [Mit Beispieldaten ansehen](https://zauberflo.github.io/aquariumcalc/docs/?demo)

- **Dosierung:** berechnet aus den Messungen den Verbrauch und die Tagesdosis. Je Aquarium wählbar: gleiche Mengen (z. B. Oceamo Duo), jede Lösung einzeln mit Magnesium (z. B. Balling Light), eine Lösung für alles (z. B. All-For-Reef), dazu oder allein Kalkreaktor oder Kalkwasser. Zeigt auch, wie stark die Dosierung die Salinität hebt und wie viel Beckenwasser dafür gegen Osmosewasser zu tauschen ist.
- **Anpassungen:** nach jeder Messung auf Wunsch gleich festhalten, was du geändert hast. Das Logbuch zeigt Messwert, Anpassung und die nächste Messung zusammen.
- **Wasserwerte:** Verlauf von KH, Calcium, Magnesium, Nitrat, Phosphat, Salinität, Temperatur und pH.
- **ICP-Analysen:** Laborberichte als PDF, CSV oder Text einlesen und Element für Element vergleichen.
- **Rechner:** Werte anheben, Salz und Wasserwechsel, Nährstoffe, Einheiten.
- **Aufgaben:** mit Mitteilungen, auch wenn die App geschlossen ist.
- **Geräte:** nach Herstellern angelegt (Reef Factory, GHL, Red Sea, Neptune und andere), Messwerte auf Wunsch automatisch über Home Assistant.
- **Beleuchtung:** Einstellungen der Leuchten hinterlegen, aus der Exportdatei (Reef Flare Pro, EcoTech und AquaIllumination) oder von Hand. Mehrere Leuchten mit derselben Einstellung stehen gemeinsam.
- **Tiere und Fotos:** Besatz mit Artenkatalog, Korallenwachstum im Fotovergleich.
- **Mehrere Aquarien**, jedes mit eigenen Daten.
- **Anordnung:** Abschnitte auf „Heute“, im Verlauf und unter „Becken“ verschieben oder ausblenden.
- **Hilfe:** Schritt für Schritt, mit Hinweis auf den nächsten Schritt.
- **Deutsch und Englisch.**

Ohne Anmeldung bleiben alle Einträge auf dem Gerät. Wer mehrere Geräte nutzt, kann freiwillig dazunehmen:

- **Profil** (E-Mail und Passwort): sichert alle Aquarien verschlüsselt und gleicht sie ab.
- **Google Drive:** legt Fotos im eigenen Drive ab.

*AquaCalc is a free reef tank app in German and English: water parameters, dosing, ICP reports, reminders, livestock and photos. It works offline and without an account.*

## Entwicklung

Die App liegt in `docs/` und braucht keinen Build-Schritt. Profil und Google Drive laufen über Google, Mitteilungen über
einen kleinen Dienst bei Cloudflare. Ohne beide funktioniert alles andere weiter.

- **Veröffentlichen:** GitHub Pages aus `main`, Ordner `/ (root)`. `index.html` leitet zur App in `docs/` weiter.
- **Lokal starten:** `npm start`, dann <http://localhost:8080>. Mit `?demo` gibt es Beispieldaten.
- **Tests:** `npm test` (Node 22, keine Abhängigkeiten).

| Datei | Aufgabe |
|---|---|
| `docs/js/calc.js` | Rechenlogik, reine Funktionen |
| `docs/js/dosing.js` | Dosiersysteme zur Auswahl, Bedarf nach Herstellerangaben mit Quelle |
| `docs/js/reef.js` | Weitere Wasserwerte, Messgeräte (z. B. Hanna HI736), Umrechnungen, Salz- und Nährstoffrechner, Aufgaben |
| `docs/js/tools.js` | Formulare und Ergebnisse der Rechner-Seite |
| `docs/js/icp.js` | ICP-Berichte lesen (PDF, CSV, Text) und bewerten |
| `docs/js/lights.js` | Leuchteneinstellungen: Exportdateien lesen, Tagesverlauf |
| `docs/js/species.js` | Artenkatalog mit eigenen Kurztexten und Hinweisen |
| `docs/js/species-pictures.js`, `docs/species/` | Mini-Bilder der Arten von iNaturalist mit Urheber und Lizenz (CC0, CC BY, CC BY-SA) |
| `docs/js/photos.js` | Fotos in der IndexedDB, Angaben und Markierungen für den Abgleich |
| `docs/js/viewer.js` | Fotos groß ansehen, zoomen und zwei Aufnahmen vergleichen |
| `docs/js/exif.js` | Aufnahmetag aus dem Foto lesen |
| `docs/js/demo-photos.js` | Gezeichnete Beispielfotos für die Demo |
| `docs/vendor/pdfjs/` | pdf.js 4.10.38 (Apache-2.0), wird erst beim Einlesen eines PDFs geladen |
| `docs/js/store.js` | Lokaler Speicher, Zusammenführen von Ständen |
| `docs/js/layout.js` | Reihenfolge und Sichtbarkeit der Abschnitte je Seite |
| `docs/js/tanks.js` | Mehrere Aquarien: je eigener Speicherstand, Sicherung und Einlesen |
| `docs/js/legacy.js` | Übernahme der alten Tabs KH, CA, Setup |
| `docs/js/sheet.js` | Abschied vom früheren Abgleich über ein Google Sheet: ein letztes Mal abholen, dann trennen |
| `docs/js/push.js`, `webpush.js` | Mitteilungen: Anmeldung und Abgleich mit dem Dienst, Zeitplan und Verschlüsselung |
| `docs/js/devices.js`, `feed.js` | Geräte nach Herstellern, Vorlagen für Home Assistant, Messwerte abholen |
| `push-service/` | Dienst bei Cloudflare: Mitteilungen und Messwerte von Geräten |
| `docs/js/help.js`, `help.en.js` | Hilfe: Themen mit Schritten, deutsch und englisch |
| `docs/js/i18n.js`, `en.js`, `species.en.js` | Sprachen, englische Texte |
| `docs/js/account.js`, `cloud.js`, `crypt.js` | Profil über Firebase, verschlüsselte Sicherung und Abgleich aller Aquarien |
| `docs/js/drive.js` | Fotos im eigenen Google Drive |
| `docs/js/account-ui.js` | Oberfläche zu Profil und Google Drive |
| `docs/js/firebase-config.js` | Zugangsdaten für beides, `null` blendet die Funktion aus |
| `docs/datenschutz.html`, `privacy.html` | Datenschutzerklärung |
| `firestore.rules` | Zugriffsregeln der Datenbank |
| `docs/js/app.js`, `chart.js` | Oberfläche |

Neue Dateien müssen in die Liste in `docs/sw.js`, sonst fehlen sie offline.

`app.py`, `requirements.txt` und `.devcontainer/` gehören zur alten Streamlit-Fassung und können
weg, sobald die Daten übernommen sind.

## Sprachen

AquaCalc richtet sich nach der Sprache des Geräts: Deutsch, sonst Englisch. Umstellen lässt es sich im Setup und beim
ersten Start; die Wahl gilt für das Gerät. Selbst Eingegebenes wird nicht übersetzt.

Im Code steht der deutsche Text als ``t`Neues Aquarium` ``. Er ist der Schlüssel zur englischen Fassung in `en.js`,
Werte heißen dort `{0}`, `{1}`. `npm test` meldet fehlende und überflüssige Übersetzungen. Mitteilungen
kommen in der Sprache des Geräts, ihre Texte stehen in `webpush.js`.

Die Hilfe nennt Knöpfe beim Namen. Wer eine Beschriftung in der App ändert, muss sie in `help.js` und `help.en.js` nachziehen; `npm test` meldet sonst einen Fehler.

## Rechnung

`Verbrauch = Pumpe + Einzelgaben − Wertänderung × ml pro Einheit`, zwischen den letzten zwei
Messtagen, bei Magnesium über bis zu 28 Tage. Einzelgaben gelten als nach der Messung des Tages gegeben.

Kalkreaktor und Kalkwasser laufen als Grundversorgung mit: Der berechnete Verbrauch ist dann das, was daneben noch fehlt.
Nach einem Wechsel des Dosiersystems oder einer Umstellung des Reaktors zählen nur Messungen ab diesem Tag.
Der Hinweis „Ungleich dosiert“ vergleicht die Mengen der letzten 30 Tage. Zurücksetzen (`balanceSince`) lässt diesen Vergleich am nächsten Tag neu beginnen, ohne Einträge oder Verbrauch zu ändern.
Der Reaktor liefert `Auslauf (l/Tag) × (KH im Auslauf − KH im Becken) ÷ Volumen`, dazu etwa 7,2 mg/l Calcium je dKH.

Salinität: Von der Dosierung bleiben je dKH 8,2 mg/l Natrium, je mg/l Calcium 1,8 mg/l und je mg/l Magnesium 2,9 mg/l
Chlorid im Wasser. Dosiert ein System auch die übrigen Meersalze mit, gilt der Faktor 1,5. Das entspricht der Angabe von
Oceamo (8,7 Liter Beckenwasser je Liter Duo durch Osmosewasser ersetzen).

Einmalgaben mit Reinsalzen folgen aus den Molmassen, Salinität und Leitfähigkeit aus UNESCO EOS-80 und
PSS-78. Spindeln rechnen mit der Wassertemperatur und der Ausdehnung des Glases (0,0025 % je °C) ab ihrer Eichtemperatur,
bei Dichte ohne Angabe 25 °C. Wasserwechsel mit Salzwasser stehen im Logbuch, gehen aber nicht in den Verbrauch ein; die App weist darauf hin.
Ein Tausch gegen Osmosewasser senkt alle Werte um `Liter ÷ Volumen`. Die App zeigt die errechnete Salinität als Zusatz zur Messung und zieht
die Verdünnung von KH, Calcium und Magnesium vom Verbrauch ab.

Früheres Google Sheet: Geräte, die noch damit verbunden sind, holen beim Öffnen Einträge, Einstellungen und fehlende Fotos, melden
dort ihre Mitteilungen ab und trennen sich. Klappt das nicht, bleibt die Verbindung, und das Setup zeigt eine Karte dazu.
Neu verbinden lässt sich ein Sheet nicht mehr. `tests/sheet-script.js` enthält die letzte Fassung des Skripts für die Tests.

Mitteilungen: Jedes Gerät berechnet für bis zu 60 fällige Tage im Voraus, was es melden soll, verschlüsselt das nach RFC 8291
und gibt es an den Dienst in `push-service/`. Der verschickt es zur richtigen Minute und kann es nicht lesen. Geräte desselben
Profils teilen sich einen Raum, dessen Kennung aus dem Schlüssel des Profils abgeleitet ist, und schreiben auch füreinander.
Am iPhone geht es ab iOS 16.4 und nur vom Home-Bildschirm aus.

Geräte: Thermo Control und Reef Flare (laufendes Programm) von Reef Factory und ProfiLux 4 von GHL fragt `direct.js` im WLAN selbst ab, nur an privaten
Adressen. `scan` probiert auf Tippen alle Adressen des eigenen Netzes und fragt nur, welches Gerät dort ist. Programme der Reef Flare kann AquaCalc auch ändern (`writeProgram`): nur nach einer Rückfrage, nur wenn die Leuchte noch so eingestellt ist wie gezeigt,
und mit Kontrolle danach. Die Nachrichten sind von der Webseite der Leuchte mitgelesen, an echten Leuchten ist das Ändern nicht geprüft. Das Auslesen geht in Chrome nach einer Rückfrage („Local Network Access“), in Safari nach allem, was bekannt ist, nicht. Die Abfrage des ProfiLux ist nach der
Beschreibung gebaut und an keinem echten Gerät geprüft. Für alle anderen Geräte und Browser sendet Home Assistant die Werte an
`POST /v1/values/<Schlüssel>` in `push-service/`, z. B. `{"temp": 25.3}` (auch `ph`, `sal`, `kh`, `ca`, `mg`). Der Dienst fasst je Stunde
zusammen und behält 40 Tage. Temperatur, pH und Salinität kommen als Tagesmittel zu den Messwerten, für heute laufend aktualisiert, und überschreiben nie Eigenes.
KH, Calcium und Magnesium steuern die Dosierung und werden nur auf Tippen eingetragen. Neue Hersteller kommen in `MAKERS` in `devices.js`.

Tiere, Aufgaben und Notizen tragen ihren Text in `data`.

## Profile einrichten (Firebase)

Der kostenlose Spark-Tarif genügt, eine Zahlungsart ist nicht nötig.

1. Auf [console.firebase.google.com](https://console.firebase.google.com) ein eigenes Projekt für AquaCalc anlegen, ohne Google Analytics.
2. **Firestore Database** anlegen: Standard-Edition, Standort `europe-west3` (Frankfurt), Produktionsmodus. Der Standort lässt sich später nicht ändern.
3. Im Reiter **Regeln** den Inhalt von `firestore.rules` einfügen und veröffentlichen.
4. **Authentication** starten und die Anmeldemethode **E-Mail-Adresse/Passwort** aktivieren (ohne E-Mail-Link).
5. In den Projekteinstellungen unter **Meine Apps** eine Web-App registrieren (ohne Hosting) und `apiKey`, `projectId` und `appId` in `docs/js/firebase-config.js` eintragen.

Je Aquarium liegt ein verschlüsselter Datensatz unter `vaults/<Kennung>/tanks`. Der Schlüssel steht in `profiles/<uid>`, damit
„Passwort vergessen“ funktioniert. Wer das Firebase-Projekt verwaltet, kann die Sicherungen deshalb technisch lesen. So steht es auch in der Datenschutzerklärung.
Fotos sind nicht dabei.

## Google Drive für Fotos einrichten

1. In der [Google Cloud Console](https://console.cloud.google.com) dasselbe Projekt wählen und die **Google Drive API** aktivieren.
2. Unter **Google Auth Platform** Name, Support-E-Mail und Zielgruppe **Extern** eintragen, dazu die Adresse der App und der Datenschutzerklärung. Als Bereich nur `…/auth/drive.file` wählen.
3. Einen **Client** vom Typ Webanwendung anlegen, autorisierte Weiterleitungs-URI: `https://zauberflo.github.io/aquariumcalc/docs/`.
4. Die App veröffentlichen, sonst können sich nur eingetragene Testnutzer verbinden.
5. Die Client-ID in `docs/js/firebase-config.js` als `driveClientId` eintragen.

Ohne eigenen Server gibt Google den Zugang nur für etwa eine Stunde. Danach braucht es einen Tipp in der App.
Google rät von diesem Weg ab und empfiehlt den Code-Ablauf, der aber einen Server mit einem Geheimnis voraussetzt.

## Mitteilungsdienst einrichten (Cloudflare)

Der kostenlose Tarif genügt, eine Zahlungsart ist nicht nötig. Er bricht bei zu viel Last ab, statt etwas zu berechnen.

1. Datenbank anlegen, der Rechtsraum lässt sich später nicht ändern: `npx wrangler d1 create aquacalc-push --jurisdiction eu`
2. Die ausgegebene `database_id` in `push-service/wrangler.toml` eintragen.
3. In `push-service/`: `npx wrangler deploy`
4. Die Adresse als `pushUrl` in `docs/js/firebase-config.js` und in der CSP von `docs/index.html` eintragen.

Tabellen und Schlüsselpaar legt der Dienst beim ersten Aufruf selbst an. Geht die Datenbank verloren, müssen alle ihre Mitteilungen neu einschalten.

## Emulatoren

`npx firebase-tools@14 emulators:start --project demo-aqua` startet Firestore und Anmeldung lokal (`firebase.json`). Dazu in `firebase-config.js` vorübergehend
`{ apiKey: 'x', projectId: 'demo-aqua', emulator: 8181, authEmulator: 9099 }` eintragen und beide Ports in der CSP von `docs/index.html` erlauben.
