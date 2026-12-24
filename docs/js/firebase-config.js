// Zugangsdaten für Profile (Firebase), Fotos in Google Drive und Mitteilungen. Alles davon sind keine Geheimnisse: Den Schutz
// übernehmen firestore.rules, die Verschlüsselung und die bei Google eingetragenen Adressen.
// Solange ein Wert `null` ist, zeigt die App die zugehörige Funktion nicht an. Einrichtung: siehe README.

/** { apiKey, projectId, appId } der Web-App aus der Firebase-Konsole */
export const firebaseConfig = {
  apiKey: 'AIzaSyBmgdxaJrpFKOxCkyS_2IA1YPMTSmGOb8A',
  projectId: 'aquacalc-5b2ad',
  appId: '1:542424932515:web:0eddd265bc3a745d3b9f16',
};
/** OAuth-Client-ID vom Typ „Webanwendung“, endet auf .apps.googleusercontent.com */
export const driveClientId = '542424932515-moksnhgmkk42imree961943gf5cfdp16.apps.googleusercontent.com';
/** Adresse des Mitteilungsdienstes (push-service/) ohne Schrägstrich am Ende. Sie muss auch in der CSP von index.html stehen. */
export const pushUrl = 'https://aquacalc-push.florian-gabriel-c5c.workers.dev';
