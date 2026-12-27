// Texte der Hilfe. Regeln: ein Schritt, eine Handlung, keine Fachwörter.
// „…“ steht für Beschriftungen in der App und wird fett, {plus} und {setup} zeigen das Symbol aus der App.
// `go` ist der Knopf unter den Schritten: Beschriftung und data-Angaben für `actions` in app.js.
// Englisch in help.en.js. `npm test` prüft, ob es jede Beschriftung in beiden Sprachen wirklich gibt.
import { t } from './i18n.js';

const show = (to, tab) => ({ act: 'show', to, ...(tab && { tab }) });

export const TOPICS = [
  { name: t`Erste Schritte`, items: [
    { key: 'start', title: t`Ich fange neu an`,
      steps: [
        t`Gib deinem Aquarium einen Namen und trag ein, wie viel Liter Wasser wirklich drin sind.`,
        t`Öffne oben das Setup {setup} und tippe auf „Dosiersystem wählen“. Such dort die Lösungen aus, die du verwendest.`,
        t`Trag ein, wie viel deine Dosierpumpe jetzt am Tag gibt: Tippe auf das Plus {plus} und dann auf „Pumpe“.`,
        t`Miss KH und Calcium und trag beide Werte über das Plus {plus} ein.`,
        t`Miss nach ein paar Tagen noch einmal. Ab der zweiten Messung sagt dir AquaCalc, wie viel du dosieren solltest.`,
      ],
      note: t`Du brauchst dafür kein Konto. Alles bleibt auf deinem Gerät.`,
      go: [t`Zur Seite „Heute“`, show('today')] },
    { key: 'app', title: t`Ich will AquaCalc als App auf dem Handy`,
      steps: [
        t`iPhone: Öffne AquaCalc in Safari. Tippe auf „Teilen“ und dann auf „Zum Home-Bildschirm“.`,
        t`Android: Öffne AquaCalc in Chrome. Tippe oben rechts auf die drei Punkte und dann auf „App installieren“ oder „Zum Startbildschirm hinzufügen“.`,
        t`Öffne AquaCalc ab jetzt immer über das neue Symbol.`,
      ],
      note: t`Am iPhone ist die neue App zuerst leer. Hast du schon Daten in Safari? Leg dort zuerst ein Profil an und melde dich dann in der App damit an.` },
    { key: 'aquarien', title: t`Ich habe noch ein Aquarium`,
      steps: [
        t`Öffne „Becken“ und tippe auf „Weiteres Aquarium anlegen“.`,
        t`Gib Namen und Liter ein. Lösungen und Wunschwerte kannst du vom jetzigen Aquarium übernehmen.`,
        t`Zum Wechseln tippst du ganz oben auf den Namen des Aquariums.`,
      ],
      go: [t`Weiteres Aquarium anlegen`, { act: 'tankedit' }] },
  ] },
  { name: t`Messen und dosieren`, items: [
    { key: 'messen', title: t`Ich habe gemessen`,
      steps: [
        t`Tippe auf das Plus {plus}.`,
        t`Trag deine Werte ein. Was du nicht gemessen hast, lässt du leer.`,
        t`Zeigt dein Messgerät eine andere Einheit? Tippe neben dem Namen auf die Einheit und wähle dein Gerät. AquaCalc rechnet dann um.`,
        t`Fehlt ein Wert? Weiter unten stehen unter „Weitere Werte“ alle anderen.`,
        t`Tippe auf „Speichern“.`,
      ],
      note: t`Miss KH möglichst immer zur gleichen Tageszeit, denn sie schwankt über den Tag.`,
      go: [t`Messung eintragen`, { act: 'add' }] },
    { key: 'dosis', title: t`Wie viel soll ich dosieren?`,
      steps: [
        t`Öffne „Heute“. Ganz oben auf der blauen Karte steht deine Tagesdosis.`,
        t`Steht dort noch keine Menge? Dann sagt dir die Karte, was noch fehlt.`,
        t`Stell zuerst deine Dosierpumpe auf die neue Menge ein.`,
        t`Tippe danach auf den Knopf auf der blauen Karte. Dann rechnet AquaCalc mit der neuen Dosis weiter.`,
        t`Wie die Menge zustande kommt, siehst du weiter unten bei KH und Calcium unter „Rechenweg“.`,
      ],
      note: t`AquaCalc steuert deine Pumpe nicht. Umstellen musst du sie selbst.`,
      go: [t`Tagesdosis ansehen`, show('today')] },
    { key: 'niedrig', title: t`Ein Wert ist zu niedrig`,
      steps: [
        t`KH und Calcium: Öffne „Heute“. Auf der Karte des Wertes steht, wie viel du heute einmalig geben kannst.`,
        t`Hast du die Menge gegeben? Tippe dort auf den Knopf zum Buchen, damit AquaCalc sie mitrechnet.`,
        t`Magnesium oder ein Pulver statt deiner Lösung: Öffne „Rechner“ und tippe auf „Anheben“.`,
        t`Nitrat und Phosphat: Öffne „Rechner“ und tippe auf „Nährstoffe“.`,
      ],
      note: t`Heb einen Wert langsam an. AquaCalc teilt größere Mengen auf mehrere Tage auf.`,
      go: [t`Zum Rechner`, show('calc')] },
    { key: 'farben', title: t`Was bedeuten die Farben?`,
      steps: [
        t`Grün: Der Wert liegt im empfohlenen Bereich.`,
        t`Gelb: Der Wert liegt knapp daneben. Behalte ihn im Auge.`,
        t`Rot: Der Wert liegt deutlich daneben. Miss am besten noch einmal nach.`,
        t`Der kleine Strich in der Skala zeigt deinen Wunschwert.`,
        t`Tippe unter „Heute“ auf einen Wert, dann siehst du seinen Verlauf.`,
      ],
      note: t`Eigene Bereiche stellst du im Setup {setup} bei „Weitere Werte“ unter „Bereiche anpassen“ ein.`,
      go: [t`Meine Werte ansehen`, show('today')] },
    { key: 'system', title: t`Ich nehme andere Lösungen oder einen Kalkreaktor`,
      steps: [
        t`Öffne das Setup {setup} und tippe auf „Dosiersystem wählen“.`,
        t`Tippe auf dein System. Ist es nicht dabei, nimm „Andere Lösungen, einzeln dosiert“.`,
        t`Vergleiche den Bedarf mit deiner Packung.`,
        t`Hast du auch einen Kalkreaktor oder Kalkwasser? Wähle es bei „Läuft zusätzlich“ aus.`,
        t`Tippe auf „Speichern“.`,
      ],
      note: t`Danach braucht AquaCalc zwei neue Messungen, bis es wieder eine Dosis empfiehlt.`,
      go: [t`Dosiersystem wählen`, { act: 'system' }] },
    { key: 'falsch', title: t`Ich habe mich vertippt`,
      steps: [
        t`Keine Sorge, das lässt sich ändern.`,
        t`Öffne „Verlauf“ und tippe auf „Logbuch“.`,
        t`Tippe auf den falschen Eintrag.`,
        t`Ändere, was nicht stimmt, und tippe auf „Speichern“. Soll er ganz weg, tippe auf „Eintrag löschen“.`,
        t`Doch nicht löschen? Unten erscheint ein paar Sekunden lang „Rückgängig“.`,
      ],
      go: [t`Zum Logbuch`, show('history', 'log')] },
    { key: 'icp', title: t`Ich habe einen ICP-Bericht vom Labor`,
      steps: [
        t`Speichere den Bericht als PDF oder CSV auf deinem Gerät.`,
        t`Öffne „Verlauf“, tippe auf „ICP“ und dann auf „Berichte einlesen“.`,
        t`Tippe auf „PDF oder CSV auswählen“. Du kannst mehrere Berichte auf einmal nehmen.`,
        t`Vergleiche die erkannten Werte mit dem Bericht und tippe auf „Speichern“.`,
      ],
      note: t`KH und Calcium aus dem Bericht ändern deine Dosis nicht. Dafür zählen nur deine eigenen Messungen.`,
      go: [t`ICP-Berichte einlesen`, { act: 'icpnew' }] },
  ] },
  { name: t`Rund ums Becken`, items: [
    { key: 'aufgaben', title: t`Ich will an etwas erinnert werden`,
      steps: [
        t`Öffne „Becken“ und tippe auf „Aufgabe anlegen“.`,
        t`Schreib hinein, was zu tun ist, zum Beispiel Wasserwechsel, und nach wie vielen Tagen es wieder dran ist.`,
        t`Tippe bei den Aufgaben auf „Mitteilungen“ und dann auf „Einschalten“. Dann meldet sich dein Handy, auch wenn AquaCalc zu ist.`,
        t`Hast du die Aufgabe gemacht, tippe auf „Erledigt“. Der nächste Termin kommt von selbst.`,
      ],
      note: t`Am iPhone gibt es Mitteilungen nur, wenn AquaCalc auf dem Home-Bildschirm liegt.`,
      go: [t`Aufgabe anlegen`, { act: 'task' }] },
    { key: 'tiere', title: t`Ich will Tiere und Korallen eintragen`,
      steps: [
        t`Öffne „Becken“ und tippe auf „Tier eintragen“.`,
        t`Tippe den Namen ein. Kennt AquaCalc die Art, zeigt es dir danach Tipps zur Pflege.`,
        t`Mach mit „Foto hinzufügen“ gleich ein Bild dazu.`,
        t`Tippe auf „Speichern“.`,
        t`Noch unsicher, was passt? Im „Artenkatalog“ steht, wie groß das Becken sein soll und wer sich nicht verträgt.`,
      ],
      go: [t`Tier eintragen`, { act: 'animal' }] },
    { key: 'wachstum', title: t`Ich will sehen, wie meine Koralle wächst`,
      steps: [
        t`Trag die Koralle zuerst unter „Becken“ als Tier ein.`,
        t`Tippe auf die Koralle und dann auf „Foto hinzufügen“.`,
        t`Mach alle paar Wochen ein neues Foto, immer von derselben Stelle aus.`,
        t`Ab dem zweiten Foto von einem anderen Tag stehen beide unter „Wachstum der Korallen“. Tippe darauf, um sie groß zu vergleichen.`,
      ],
      go: [t`Zum Becken`, show('tank')] },
    { key: 'licht', title: t`Ich will mir meine Lichteinstellung merken`,
      steps: [
        t`Reef Flare: Leg die Leuchte unter „Becken“ mit ihrer IP-Adresse als Gerät an und tippe in Chrome auf „Programm im WLAN auslesen“. Dann entfallen die nächsten drei Schritte.`,
        t`Andere Leuchte oder iPhone: Speichere die Einstellung in der App deiner Leuchte als Datei, falls das geht.`,
        t`Öffne „Becken“ und tippe bei der Beleuchtung auf „Einstellung hinterlegen“.`,
        t`Tippe auf „Exportdatei auswählen“. Hast du keine Datei, nimm „Von Hand eintragen“.`,
        t`Laufen mehrere Leuchten gleich, wähle bei „Gilt für“ alle aus.`,
        t`Prüfe die Werte und tippe auf „Speichern“.`,
      ],
      go: [t`Einstellung hinterlegen`, { act: 'lightnew' }] },
    { key: 'adresse', title: t`AquaCalc findet mein Gerät nicht mehr`,
      steps: [
        t`Meist hat der Router dem Gerät eine neue IP-Adresse gegeben. Öffne AquaCalc in Chrome am Computer oder an Android, im selben WLAN wie das Gerät.`,
        t`Tippe unter „Becken“ auf „Geräte im WLAN suchen“ und dann auf „Suchen“.`,
        t`Prüfe, welche Adresse zu welchem Gerät gehört, und tippe auf „Adressen übernehmen“.`,
      ],
      note: t`Damit es nicht wieder passiert, gib dem Gerät im Router eine feste IP-Adresse.`,
      go: [t`Geräte im WLAN suchen`, { act: 'gadgetfind' }] },
    { key: 'programme', title: t`Ich will das Programm meiner Reef Flare ändern`,
      steps: [
        t`Leg die Leuchte unter „Becken“ mit ihrer IP-Adresse als Gerät an. Öffne AquaCalc in Chrome am Computer oder an Android, im selben WLAN wie die Leuchte. Am iPhone geht es nicht.`,
        t`Tippe auf die Leuchte und dann auf „Programme der Leuchte ändern“.`,
        t`Wähle bei „Auch ändern“ weitere Leuchten, die gleich laufen sollen.`,
        t`Tippe in der Kurve auf einen Punkt und stell darunter Uhrzeit und Kanäle ein. Du kannst Punkte auch ziehen, mit „Punkt hinzufügen“ ergänzen und mit „Punkt löschen“ entfernen. Tippe dann auf „Weiter zur Rückfrage“.`,
        t`Du kannst auch ein anderes Programm antippen oder „Programm kopieren“ und „Neues Programm“ nehmen.`,
        t`Prüfe bei der Rückfrage alt und neu. Erst mit deinem Ja wird die Leuchte geändert.`,
      ],
      note: t`Ändere Licht in kleinen Schritten, sonst können Korallen Schaden nehmen. Mit „Zurück zum vorherigen Stand“ machst du die letzte Änderung rückgängig.`,
      go: [t`Zum Becken`, show('tank')] },
    { key: 'geraete', title: t`Mein Messgerät soll Werte selbst eintragen`,
      steps: [
        t`Öffne „Becken“ und tippe auf „Gerät anlegen“.`,
        t`Wähle den Hersteller, trag das Gerät ein und tippe auf „Speichern“.`,
        t`Thermo Control oder ProfiLux 4: Trag beim Gerät auch die IP-Adresse ein. Tippe dann in Chrome auf „Jetzt im WLAN auslesen“ und erlaube den Zugriff.`,
        t`Anderes Gerät oder iPhone: Tippe auf „Messwerte über Home Assistant holen“ und folge den Schritten dort. Home Assistant ist ein Programm, das bei dir zu Hause läuft und deine Geräte ausliest.`,
      ],
      note: t`Geht beides nicht, kannst du deine Geräte trotzdem anlegen. Die Werte trägst du dann selbst ein.`,
      go: [t`Gerät anlegen`, { act: 'gadgetnew' }] },
  ] },
  { name: t`Deine Daten`, items: [
    { key: 'sichern', title: t`Meine Daten sollen nie verloren gehen`,
      steps: [
        t`Öffne das Setup {setup} und tippe auf „Profil anlegen“.`,
        t`Gib deine E-Mail-Adresse und ein Passwort ein.`,
        t`Du bekommst eine E-Mail. Tippe dort auf den Link, erst dann wird gesichert.`,
        t`Fotos sichert das Profil nicht mit. Tippe dafür im Setup auf „Mit Google Drive verbinden“.`,
        t`Lieber ohne Profil? Tippe im Setup ab und zu auf „Sicherung speichern“ und heb die Datei gut auf. Darin sind auch die Fotos.`,
      ],
      go: [t`Zum Setup`, show('more')] },
    { key: 'geraetewechsel', title: t`Ich will AquaCalc auf mehreren Geräten`,
      steps: [
        t`Leg auf dem ersten Gerät im Setup {setup} ein Profil an und bestätige die E-Mail.`,
        t`Öffne AquaCalc auf dem anderen Gerät und tippe im Setup auf „Anmelden“.`,
        t`Nimm dieselbe E-Mail-Adresse und dasselbe Passwort. Deine Aquarien erscheinen von selbst.`,
        t`Für die Fotos tippst du auf beiden Geräten auf „Mit Google Drive verbinden“.`,
      ],
      go: [t`Zum Setup`, show('more')] },
    { key: 'weg', title: t`Meine Daten sind weg`,
      steps: [
        t`Hast du AquaCalc sonst woanders geöffnet, in einem anderen Browser oder über das Symbol auf dem Home-Bildschirm? Dann schau dort nach.`,
        t`Hast du mehrere Aquarien? Tippe ganz oben auf den Namen und wähle das richtige aus.`,
        t`Hast du ein Profil? Öffne das Setup {setup} und tippe auf „Anmelden“.`,
        t`Hast du eine Sicherung gespeichert? Tippe im Setup auf „Datei einlesen“ und wähle sie aus.`,
      ],
      go: [t`Zum Setup`, show('more')] },
  ] },
];

export const topic = (key) => TOPICS.flatMap((g) => g.items).find((x) => x.key === key);

/** Zerlegt einen Text in Stücke: Klartext, Beschriftung (deutsche oder englische Anführungszeichen) oder Symbol. */
export const pieces = (text) => text.split(/(\u201e[^\u201c]+\u201c|\u201c[^\u201d]+\u201d|\{[a-z]+\})/).filter(Boolean).map((s) =>
  (/[\u201e\u201c]/.test(s[0]) ? { label: s } : s[0] === '{' ? { icon: s.slice(1, -1) } : { text: s }));
