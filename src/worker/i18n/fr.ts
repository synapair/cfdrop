import type { WorkerMessages } from "./en.ts";

export const fr: WorkerMessages = {
  statusActiveBadge: "Diffusion Edge active",
  rootDesc:
    "Le Worker de fichiers statiques BYOA est actif sur Cloudflare Edge. Ouvrez directement une URL partagée.",
  notFoundTitle: "404 Introuvable",
  notFoundDesc: "Le fichier demandé n'existe pas ou a été supprimé.",
  missingBodyDesc: "Le contenu du fichier est introuvable dans le stockage.",
  expiredTitle: "Lien expiré",
  expiredDesc: "Ce lien partagé a expiré et n'est plus accessible.",
  configErrorTitle: "Erreur de configuration",
  configErrorDesc: "AUTH_SECRET n'est pas configuré. Veuillez redéployer avec cfdrop deploy.",
  authPageTitle: "Mot de passe requis",
  authHeading: "Protégé par mot de passe",
  authDesc: "Saisissez le mot de passe pour déverrouiller et consulter ce fichier.",
  authLabel: "Mot de passe",
  authPlaceholder: "Saisir le mot de passe",
  authSubmit: "Déverrouiller le fichier",
  authWrongPassword: "Mot de passe incorrect. Veuillez réessayer.",
  poweredBy: "Powered by CF Drop",
};
