// Zugangsdaten für Profile (Firebase) und Fotos in Google Drive. Beides sind keine Geheimnisse: Den Schutz
// übernehmen firestore.rules, die Verschlüsselung und die bei Google eingetragenen Adressen.
// Solange ein Wert `null` ist, zeigt die App die zugehörige Funktion nicht an. Einrichtung: siehe README.

/** { apiKey, projectId, appId } der Web-App aus der Firebase-Konsole */
export const firebaseConfig = null;
/** OAuth-Client-ID vom Typ „Webanwendung“, endet auf .apps.googleusercontent.com */
export const driveClientId = null;
