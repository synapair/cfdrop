import type { WorkerMessages } from "./en.ts";

export const de: WorkerMessages = {
  statusActiveBadge: "Edge-Auslieferung aktiv",
  rootDesc:
    "Der BYOA-Worker für statische Dateien läuft auf Cloudflare Edge. Öffne direkt eine geteilte Datei-URL.",
  notFoundTitle: "404 Nicht gefunden",
  notFoundDesc: "Die angeforderte Datei existiert nicht oder wurde gelöscht.",
  missingBodyDesc: "Der Dateiinhalt wurde im Speicher nicht gefunden.",
  expiredTitle: "Link abgelaufen",
  expiredDesc: "Dieser geteilte Link ist abgelaufen und nicht mehr erreichbar.",
  configErrorTitle: "Konfigurationsfehler",
  configErrorDesc: "AUTH_SECRET ist nicht konfiguriert. Bitte mit cfdrop deploy erneut deployen.",
  authPageTitle: "Passwort erforderlich",
  authHeading: "Passwortgeschützt",
  authDesc: "Gib das Passwort ein, um diese Datei freizuschalten und anzuzeigen.",
  authLabel: "Passwort",
  authPlaceholder: "Passwort eingeben",
  authSubmit: "Datei entsperren",
  authWrongPassword: "Falsches Passwort. Bitte erneut versuchen.",
  poweredBy: "Powered by CF Drop",
};
