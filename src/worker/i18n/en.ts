/**
 * Canonical English (en) message catalog for CF Drop Worker edge HTML pages.
 * All 7 supported locales implement `WorkerMessages`.
 */

export const en = {
  statusActiveBadge: "Edge Delivery Active",
  rootDesc:
    "BYOA static file delivery worker is running on Cloudflare Edge. Open a shared file URL directly to access it.",
  notFoundTitle: "404 Not Found",
  notFoundDesc: "The requested file does not exist or has been deleted.",
  missingBodyDesc: "The file payload could not be found in storage.",
  expiredTitle: "Link Expired",
  expiredDesc: "This shared link has expired and is no longer accessible.",
  configErrorTitle: "Configuration Error",
  configErrorDesc: "AUTH_SECRET is not configured on this worker. Please redeploy with cfdrop deploy.",
  authPageTitle: "Password Required",
  authHeading: "Password Protected",
  authDesc: "Enter the access password to unlock and view this file.",
  authLabel: "Password",
  authPlaceholder: "Enter access password",
  authSubmit: "Unlock File",
  authWrongPassword: "Incorrect password. Please try again.",
  poweredBy: "Powered by CF Drop",
} as const;

export type WorkerMessageKey = keyof typeof en;
export type WorkerMessages = Record<WorkerMessageKey, string>;
