/**
 * Web Crypto utilities shared across Node.js (22+), Bun, Browsers, and Cloudflare Workers.
 *
 * Password hashing uses PBKDF2-SHA256 with 100,000 iterations and a 16-byte random salt.
 * Note: 100,000 is the maximum iteration count supported by Cloudflare Workers Web Crypto API,
 * ensuring 100% compatibility between the CLI/Core uploader and the deployed Gateway Worker.
 */

export const PASSWORD_HASH_PREFIX = "pbkdf2_sha256";
export const PBKDF2_ITERATIONS = 100_000;
const SALT_LENGTH_BYTES = 16;
const DERIVED_KEY_LENGTH_BITS = 256;

const textEncoder = new TextEncoder();

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (input.length % 4)) % 4);
  return base64ToBytes(padded);
}

/**
 * Constant-time byte array comparison to prevent timing attacks.
 */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

/**
 * Hash a plaintext password into `pbkdf2_sha256$<iterations>$<saltB64>$<hashB64>`.
 */
export async function hashPassword(
  password: string,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<string> {
  if (!password) {
    throw new Error("Password must not be empty.");
  }

  const salt = new Uint8Array(SALT_LENGTH_BYTES);
  crypto.getRandomValues(salt);

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations,
    },
    keyMaterial,
    DERIVED_KEY_LENGTH_BITS,
  );

  const derivedBytes = new Uint8Array(derivedBits);
  return `${PASSWORD_HASH_PREFIX}$${iterations}$${bytesToBase64(salt)}$${bytesToBase64(derivedBytes)}`;
}

/**
 * Verify a plaintext password against a stored PBKDF2-SHA256 hash string.
 */
export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== PASSWORD_HASH_PREFIX) {
    return false;
  }

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations <= 0 || iterations > 1_000_000) {
    return false;
  }

  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = base64ToBytes(parts[2]!);
    expected = base64ToBytes(parts[3]!);
  } catch {
    return false;
  }

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt as BufferSource,
      iterations,
    },
    keyMaterial,
    expected.length * 8,
  );

  return timingSafeEqual(new Uint8Array(derivedBits), expected);
}

/**
 * Generate a cryptographically secure random hex/base64url secret (e.g. for Worker AUTH_SECRET).
 */
export function generateRandomSecret(byteLength: number = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}
