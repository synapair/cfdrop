import type { WorkerMessages } from "./en.ts";

export const es: WorkerMessages = {
  statusActiveBadge: "En funcionamiento",
  rootDesc: "Esta dirección aloja archivos compartidos con CF Drop. Para abrir uno, usa el enlace que te enviaron.",
  notFoundTitle: "404 No encontrado",
  notFoundDesc: "El archivo solicitado no existe o fue eliminado.",
  missingBodyDesc: "No se encontró el contenido del archivo en el almacenamiento.",
  expiredTitle: "Enlace expirado",
  expiredDesc: "Este enlace compartido ha expirado y ya no está disponible.",
  configErrorTitle: "Error de configuración",
  configErrorDesc: "AUTH_SECRET no está configurado. Vuelve a desplegar con cfdrop deploy.",
  authPageTitle: "Contraseña requerida",
  authHeading: "Protegido con contraseña",
  authDesc: "Introduce la contraseña para desbloquear y abrir este archivo.",
  authLabel: "Contraseña",
  authPlaceholder: "Introduce la contraseña",
  authSubmit: "Desbloquear archivo",
  authWrongPassword: "Contraseña incorrecta. Inténtalo de nuevo.",
  poweredBy: "Powered by CF Drop",
  madeBy: "Creado por",
};
