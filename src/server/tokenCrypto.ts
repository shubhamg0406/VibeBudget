import crypto from "crypto";
import { HttpError } from "./http.js";

// Bank access tokens (Plaid and Teller) are encrypted before they are stored in the
// database, so a leaked database copy alone cannot be used to read a bank account.

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 16;

/**
 * Derive an encryption key from the user's UID and a server-side pepper.
 * This ensures each user has a unique encryption key, and the pepper
 * never leaves the server environment.
 */
const deriveKey = (uid: string): Buffer => {
  const pepper = process.env.PLAID_ENCRYPTION_PEPPER || "";
  if (!pepper) {
    throw new HttpError(503, "Bank connections are not enabled on this server. Set PLAID_ENCRYPTION_PEPPER to a long random value.");
  }
  // Use PBKDF2 to derive a 256-bit key
  return crypto.pbkdf2Sync(pepper, uid, 100_000, 32, "sha256");
};

/**
 * Encrypt a plaintext string using AES-256-GCM.
 * Returns a hex-encoded string: iv + authTag + ciphertext.
 */
export const encryptAccessToken = (plaintext: string, uid: string): string => {
  const key = deriveKey(uid);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  let encrypted = cipher.update(plaintext, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag().toString("hex");

  // Store as iv:authTag:ciphertext
  return `${iv.toString("hex")}:${authTag}:${encrypted}`;
};

/**
 * Decrypt a string that was encrypted with encryptAccessToken.
 */
export const decryptAccessToken = (encrypted: string, uid: string): string => {
  const parts = encrypted.split(":");
  if (parts.length !== 3) {
    throw new HttpError(400, "This bank connection is damaged. Disconnect it and connect again.");
  }

  const iv = Buffer.from(parts[0], "hex");
  const authTag = Buffer.from(parts[1], "hex");
  const ciphertext = parts[2];
  const key = deriveKey(uid);

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  try {
    return decipher.update(ciphertext, "hex", "utf8") + decipher.final("utf8");
  } catch {
    throw new HttpError(400, "This bank connection cannot be read any more. Disconnect it and connect again.");
  }
};
