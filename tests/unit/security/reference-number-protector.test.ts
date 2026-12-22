import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { createReferenceNumberProtector, type Keyring } from "@/lib/security/reference-number-protector";

import { createTestProtector, TEST_ENCRYPTION_KEY, TEST_HASH_KEY } from "../../support/test-repositories";

const OWNER = { userId: "11111111-0000-4000-8000-000000000001", connectionId: "e1111111-0000-4000-8000-000000000001" };

const ring = (activeKeyId: string, entries: Record<string, Buffer>): Keyring => ({
  activeKeyId,
  keys: new Map(Object.entries(entries)),
});
const key = (seed: number) => Buffer.from(Array.from({ length: 32 }, (_, i) => (i * seed + 1) % 256));

/** The ciphertext CHECK regex, read from the migration so code and SQL cannot drift apart. */
function sqlCiphertextPattern(): RegExp {
  const sql = readFileSync(
    join(__dirname, "..", "..", "..", "supabase", "migrations", "20261223000400_electricity_connections.sql"),
    "utf8",
  );
  const match = sql.match(/reference_number_ciphertext ~\s+'([^']+)'/);
  if (!match) throw new Error("ciphertext CHECK not found");
  return new RegExp(match[1]);
}

describe("reference number protector", () => {
  const protector = createTestProtector();

  it("encrypts with a random IV and decrypts back to the normalized value", () => {
    const a = protector.protect("12 34567 1234567", OWNER);
    const b = protector.protect("12 34567 1234567", OWNER);
    expect(a.ciphertext).not.toBe(b.ciphertext);
    expect(a.ciphertext).not.toContain("1234567");
    expect(protector.reveal(a.ciphertext, OWNER)).toBe("12345671234567");
    expect(a.last4).toBe("4567");
  });

  it("uses the v1.<kid>.<iv>.<tag>.<ciphertext> payload accepted by the SQL CHECK", () => {
    const pattern = sqlCiphertextPattern();
    for (const raw of ["123456", "1".repeat(24), "05 12345 6789012 U"]) {
      const { ciphertext } = protector.protect(raw, OWNER);
      const [version, kid, iv, tag] = ciphertext.split(".");
      expect([version, kid]).toEqual(["v1", "t1"]);
      expect(Buffer.from(iv, "base64url")).toHaveLength(12);
      expect(Buffer.from(tag, "base64url")).toHaveLength(16);
      expect(ciphertext).toMatch(pattern);
    }
  });

  it("produces a versioned fingerprint regardless of formatting", () => {
    const a = protector.protect("12-34567-1234567", OWNER);
    const b = protector.protect("12 34567 1234567", { userId: "someone", connectionId: "else" });
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.fingerprintKeyVersion).toBe("h1");
    expect(protector.protect("12 34567 1234568", OWNER).fingerprint).not.toBe(a.fingerprint);
  });

  it("rejects tampered ciphertext", () => {
    const parts = protector.protect("12345678901234", OWNER).ciphertext.split(".");
    parts[4] = Buffer.from("tampered!!").toString("base64url");
    expect(() => protector.reveal(parts.join("."), OWNER)).toThrow();
  });

  // Audit I1: a truncated GCM tag used to be accepted.
  it("requires a full 16-byte authentication tag", () => {
    const emitWarning = vi.spyOn(process, "emitWarning");
    const parts = protector.protect("12345678901234", OWNER).ciphertext.split(".");
    const tag = Buffer.from(parts[3], "base64url");
    for (const bad of [tag.subarray(0, 4), tag.subarray(0, 12), Buffer.concat([tag, Buffer.from([0])])]) {
      const forged = [...parts.slice(0, 3), bad.toString("base64url"), parts[4]].join(".");
      expect(() => protector.reveal(forged, OWNER)).toThrow("Malformed reference number payload.");
    }
    expect(emitWarning).not.toHaveBeenCalled();
  });

  it("rejects non-canonical base64url parts and the old 4-part payload", () => {
    const parts = protector.protect("12345678901234", OWNER).ciphertext.split(".");
    expect(() => protector.reveal([...parts.slice(0, 2), `${parts[2]}=`, ...parts.slice(3)].join("."), OWNER)).toThrow();
    expect(() => protector.reveal(["v1", ...parts.slice(2)].join("."), OWNER)).toThrow("Unsupported");
  });

  // Audit M1: ciphertext is bound to its owner and connection (AAD).
  it("cannot decrypt a ciphertext moved to another user or connection", () => {
    const { ciphertext } = protector.protect("12345678901234", OWNER);
    expect(() => protector.reveal(ciphertext, { ...OWNER, userId: "22222222-0000-4000-8000-000000000002" })).toThrow();
    expect(() => protector.reveal(ciphertext, { ...OWNER, connectionId: "e2222222-0000-4000-8000-000000000002" })).toThrow();
    expect(() => protector.protect("12345678901234", { userId: "", connectionId: "x" })).toThrow();
  });

  // Audit I2: a keyring allows rotation without losing older values.
  it("decrypts values written with an older key after rotation", () => {
    const hashing = ring("h1", { h1: TEST_HASH_KEY });
    const before = createReferenceNumberProtector({ encryption: ring("k1", { k1: key(3) }), hashing });
    const after = createReferenceNumberProtector({ encryption: ring("k2", { k1: key(3), k2: key(5) }), hashing });
    const old = before.protect("12345678901234", OWNER);
    const fresh = after.protect("12345678901234", OWNER);
    expect(old.ciphertext.split(".")[1]).toBe("k1");
    expect(fresh.ciphertext.split(".")[1]).toBe("k2");
    expect(after.reveal(old.ciphertext, OWNER)).toBe("12345678901234");

    const retired = createReferenceNumberProtector({ encryption: ring("k2", { k2: key(5) }), hashing });
    expect(() => retired.reveal(old.ciphertext, OWNER)).toThrow("Unknown reference number key id.");
  });

  it("validates keyrings", () => {
    const hashing = ring("h1", { h1: TEST_HASH_KEY });
    const make = (encryption: Keyring, hash = hashing) => () => createReferenceNumberProtector({ encryption, hashing: hash });
    expect(make(ring("k1", {}))).toThrow("empty");
    expect(make(ring("k9", { k1: key(3) }))).toThrow('no key "k9"');
    expect(make(ring("k1", { k1: Buffer.alloc(31, 1) }))).toThrow("32 bytes");
    expect(make(ring("K.1", { "K.1": key(3) }))).toThrow("invalid");
    expect(make(ring("k1", { k1: TEST_ENCRYPTION_KEY }), ring("h1", { h1: TEST_ENCRYPTION_KEY }))).toThrow(
      "Encryption and hash keys must be different.",
    );
  });
});
