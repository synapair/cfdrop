/**
 * A sign-in of the hosted web app that is waiting for Cloudflare's answer, kept in localStorage.
 * Written before the browser leaves for Cloudflare, answered by the callback page, and read once
 * when the app loads again. sessionStorage would not do: phones may restart the app in between.
 */

export const PENDING_SIGN_IN_KEY = "cfdrop.hosted.sign-in.v1";
const MAX_AGE_MS = 10 * 60_000;

export interface PendingSignIn {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  /** Path of the page to go back to. */
  returnTo: string;
  startedAt: number;
  /** Added by the callback page. */
  answer?: { code?: string; error?: string };
}

export function savePendingSignIn(pending: PendingSignIn): void {
  window.localStorage.setItem(PENDING_SIGN_IN_KEY, JSON.stringify(pending));
}

export function clearPendingSignIn(): void {
  window.localStorage.removeItem(PENDING_SIGN_IN_KEY);
}

/** The answered sign-in, if there is one. It can only be taken once. */
export function takeAnsweredSignIn(now: number = Date.now()): PendingSignIn | null {
  try {
    const pending = JSON.parse(
      window.localStorage.getItem(PENDING_SIGN_IN_KEY) ?? "null",
    ) as PendingSignIn | null;
    if (!pending?.answer) return null;
    clearPendingSignIn();
    return now - pending.startedAt < MAX_AGE_MS ? pending : null;
  } catch {
    return null;
  }
}
