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
 * - Encryption: AES-256-GCM with a random 96-bit IV per value. The payload is
 *   versioned ("v1.") so keys/algorithms can be rotated later.
 * - Fingerprint: HMAC-SHA256 of the normalized value, used to detect
 *   duplicates without storing or comparing plaintext.
 *
 * The database only ever sees ciphertext, fingerprint and last four digits,
 * so neither a leaked mock file nor a database dump reveals the number.
 */
export interface ReferenceNumberProtector {
  protect(rawReferenceNumber: string): ProtectedReferenceNumber;
  fingerprint(rawReferenceNumber: string): string;
  reveal(ciphertext: string): string;
}

const VERSION = "v1";

export function createReferenceNumberProtector(keys: {
  encryptionKey: Buffer;
  hashKey: Buffer;
}): ReferenceNumberProtector {
  if (keys.encryptionKey.length !== 32 || keys.hashKey.length !== 32) {
    throw new Error("Reference number keys must be 32 bytes.");
  }

  function fingerprint(raw: string): string {
    return createHmac("sha256", keys.hashKey)
      .update(normalizeReferenceNumber(raw))
      .digest("base64url");
  }

  function encrypt(normalized: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", keys.encryptionKey, iv);
    const ciphertext = Buffer.concat([cipher.update(normalized, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
  }

  return {
    fingerprint,
    protect(raw) {
      const normalized = normalizeReferenceNumber(raw);
      return {
        ciphertext: encrypt(normalized),
        fingerprint: fingerprint(normalized),
        last4: referenceNumberLast4(normalized),
      };
    },
    reveal(payload) {
      const [version, iv, tag, ciphertext] = payload.split(".");
      if (version !== VERSION || !iv || !tag || !ciphertext) {
        throw new Error("Unsupported reference number payload.");
      }
      const decipher = createDecipheriv(
        "aes-256-gcm",
        keys.encryptionKey,
        Buffer.from(iv, "base64url"),
      );
      decipher.setAuthTag(Buffer.from(tag, "base64url"));
      return Buffer.concat([
        decipher.update(Buffer.from(ciphertext, "base64url")),
        decipher.final(),
      ]).toString("utf8");
    },
  };
}
