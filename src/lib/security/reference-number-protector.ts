import "server-only";

import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

import {
  normalizeReferenceNumber,
  referenceNumberLast4,
} from "@/domain/connections/reference-number";
import type { ProtectedReferenceNumber } from "@/domain/connections/types";

/**
 * Application-layer protection for consumer reference numbers.
 *
 * Ciphertext payload: "v1.<kid>.<iv>.<tag>.<ciphertext>" (base64url parts)
 *   - v1     payload format / algorithm: AES-256-GCM, 96-bit random IV,
 *            128-bit authentication tag (enforced on decrypt)
 *   - kid    id of the encryption key in the keyring, so keys can be rotated
 *            without losing access to older values
 *   - AAD    "bijliwise:reference-number:v1:<userId>:<connectionId>", so a
 *            ciphertext copied to another row or user fails to decrypt
 *
 * Fingerprint: HMAC-SHA256 (base64url, 43 chars) of the normalized value with
 * the active hash key; the key id is stored alongside it as
 * fingerprintKeyVersion. Used to detect duplicates without plaintext.
 *
 * The database only ever sees ciphertext, fingerprint, key version and the
 * last four characters. See docs/security.md for the rotation procedure.
 */

export interface Keyring {
  /** Key id used for new values. Must be present in `keys`. */
  activeKeyId: string;
  /** Every key that may still be needed to read existing values, by id. */
  keys: ReadonlyMap<string, Buffer>;
}

export interface ReferenceNumberContext {
  userId: string;
  connectionId: string;
}

export interface ReferenceNumberProtector {
  protect(rawReferenceNumber: string, context: ReferenceNumberContext): ProtectedReferenceNumber;
  reveal(ciphertext: string, context: ReferenceNumberContext): string;
  /**
   * Fingerprint of a raw reference number with a specific hash key version,
   * for comparing against a stored fingerprint without decrypting anything.
   * Null when that key version is no longer in the keyring.
   */
  fingerprintWith(rawReferenceNumber: string, keyVersion: string): string | null;
}

export const PAYLOAD_VERSION = "v1";
export const KEY_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

function decodeBase64Url(value: string, expectedBytes?: number): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Malformed reference number payload.");
  const bytes = Buffer.from(value, "base64url");
  // Reject non-canonical encodings (trailing bits) and wrong lengths.
  if (bytes.toString("base64url") !== value) throw new Error("Malformed reference number payload.");
  if (expectedBytes !== undefined && bytes.length !== expectedBytes) {
    throw new Error("Malformed reference number payload.");
  }
  return bytes;
}

function associatedData({ userId, connectionId }: ReferenceNumberContext): Buffer {
  if (!userId || !connectionId) throw new Error("Reference number context is required.");
  return Buffer.from(`bijliwise:reference-number:${PAYLOAD_VERSION}:${userId}:${connectionId}`, "utf8");
}

function checkKeyring(name: string, ring: Keyring): void {
  if (ring.keys.size === 0) throw new Error(`${name} keyring is empty.`);
  if (!ring.keys.has(ring.activeKeyId)) throw new Error(`${name} keyring has no key "${ring.activeKeyId}".`);
  for (const [kid, key] of ring.keys) {
    if (!KEY_ID_PATTERN.test(kid)) throw new Error(`${name} key id "${kid}" is invalid.`);
    if (key.length !== KEY_BYTES) throw new Error(`${name} key "${kid}" must be ${KEY_BYTES} bytes.`);
  }
}

export function createReferenceNumberProtector(keyrings: {
  encryption: Keyring;
  hashing: Keyring;
}): ReferenceNumberProtector {
  checkKeyring("Encryption", keyrings.encryption);
  checkKeyring("Hash", keyrings.hashing);
  for (const encryptionKey of keyrings.encryption.keys.values()) {
    for (const hashKey of keyrings.hashing.keys.values()) {
      if (encryptionKey.equals(hashKey)) {
        throw new Error("Encryption and hash keys must be different.");
      }
    }
  }

  const activeEncryptionKey = keyrings.encryption.keys.get(keyrings.encryption.activeKeyId)!;
  const activeHashKey = keyrings.hashing.keys.get(keyrings.hashing.activeKeyId)!;

  return {
    protect(raw, context) {
      const normalized = normalizeReferenceNumber(raw);
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", activeEncryptionKey, iv, { authTagLength: TAG_BYTES });
      cipher.setAAD(associatedData(context));
      const ciphertext = Buffer.concat([cipher.update(normalized, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return {
        ciphertext: [
          PAYLOAD_VERSION,
          keyrings.encryption.activeKeyId,
          iv.toString("base64url"),
          tag.toString("base64url"),
          ciphertext.toString("base64url"),
        ].join("."),
        fingerprint: createHmac("sha256", activeHashKey).update(normalized).digest("base64url"),
        fingerprintKeyVersion: keyrings.hashing.activeKeyId,
        last4: referenceNumberLast4(normalized),
      };
    },

    fingerprintWith(raw, keyVersion) {
      const key = keyrings.hashing.keys.get(keyVersion);
      if (!key) return null;
      return createHmac("sha256", key).update(normalizeReferenceNumber(raw)).digest("base64url");
    },

    reveal(payload, context) {
      const parts = payload.split(".");
      if (parts.length !== 5 || parts[0] !== PAYLOAD_VERSION) {
        throw new Error("Unsupported reference number payload.");
      }
      const [, kid, iv, tag, ciphertext] = parts;
      const key = keyrings.encryption.keys.get(kid);
      if (!key) throw new Error("Unknown reference number key id.");
      const decipher = createDecipheriv("aes-256-gcm", key, decodeBase64Url(iv, IV_BYTES), {
        authTagLength: TAG_BYTES,
      });
      decipher.setAAD(associatedData(context));
      decipher.setAuthTag(decodeBase64Url(tag, TAG_BYTES));
      return Buffer.concat([decipher.update(decodeBase64Url(ciphertext)), decipher.final()]).toString("utf8");
    },
  };
}
