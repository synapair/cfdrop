/**
 * Password verification and HMAC-SHA256 signed HttpOnly cookie helpers for CF Drop Worker.
 */

import {
  base64UrlToBytes,
  bytesToBase64Url,
  timingSafeEqual,
  verifyPassword,
} from "../shared/crypto.ts";

export { verifyPassword };

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface AuthTokenPayload {
  /** Slug this cookie unlocks (prevents cross-slug replay). */
  slug: string;
  /** Token expiration timestamp in epoch milliseconds. */
  exp: number;
  /** Short fingerprint of passwordHash so rotating a file's password invalidates old cookies. */
  v: string;
}

function getPasswordFingerprint(passwordHash: string): string {
  return passwordHash.slice(-12);
}

async function signHmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder.encode(message));
  return new Uint8Array(sig);
}

export async function createAuthToken(
  secret: string,
  slug: string,
  passwordHash: string,
  ttlSeconds: number,
): Promise<string> {
  const payload: AuthTokenPayload = {
    slug,
    exp: Date.now() + ttlSeconds * 1000,
    v: getPasswordFingerprint(passwordHash),
  };
  const payloadEncoded = bytesToBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const signature = await signHmacSha256(secret, payloadEncoded);
  return `${payloadEncoded}.${bytesToBase64Url(signature)}`;
}

export async function verifyAuthToken(
  secret: string,
  token: string,
  expectedSlug: string,
  expectedPasswordHash: string,
): Promise<boolean> {
  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0 || dotIndex !== token.lastIndexOf(".")) {
    return false;
  }

  const payloadEncoded = token.slice(0, dotIndex);
  const sigEncoded = token.slice(dotIndex + 1);
  if (!payloadEncoded || !sigEncoded) {
    return false;
  }

  let providedSig: Uint8Array;
  try {
    providedSig = base64UrlToBytes(sigEncoded);
  } catch {
    return false;
  }

  const expectedSig = await signHmacSha256(secret, payloadEncoded);
  if (!timingSafeEqual(providedSig, expectedSig)) {
    return false;
  }

  try {
    const payloadJson = textDecoder.decode(base64UrlToBytes(payloadEncoded));
    const payload = JSON.parse(payloadJson) as Partial<AuthTokenPayload>;
    return (
      payload.slug === expectedSlug &&
      typeof payload.exp === "number" &&
      payload.exp > Date.now() &&
      payload.v === getPasswordFingerprint(expectedPasswordHash)
    );
  } catch {
    return false;
  }
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) {
    return cookies;
  }
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const name = part.slice(0, eqIndex).trim();
    const value = part.slice(eqIndex + 1).trim();
    if (name) {
      cookies[name] = value;
    }
  }
  return cookies;
}

export function buildCookiePath(slug: string): string {
  const encodedSegments = slug
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `/${encodedSegments}`;
}
