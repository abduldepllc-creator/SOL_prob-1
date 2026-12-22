import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { decodeStrictBase64, developmentKey, InvalidServerEnvError, parseServerEnv } from "@/config/env";

const randomKey = () => randomBytes(32).toString("base64");

function validSecrets() {
  return {
    SESSION_SECRET: randomBytes(48).toString("base64url"),
    REFERENCE_NUMBER_ENCRYPTION_KEYS: `k1:${randomKey()}`,
    REFERENCE_NUMBER_HASH_KEYS: `h1:${randomKey()}`,
  };
}

function problemsOf(env: Record<string, string | undefined>): string[] {
  try {
    parseServerEnv(env);
    return [];
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidServerEnvError);
    return (error as InvalidServerEnvError).problems;
  }
}

const production = { NODE_ENV: "production", ALLOW_MOCK_ADAPTER_IN_PRODUCTION: "true" };

describe("server environment — development", () => {
  it("falls back to public development keys only for missing secrets", () => {
    const env = parseServerEnv({ NODE_ENV: "development" });
    expect(env.developmentSecrets).toEqual(["SESSION_SECRET", "REFERENCE_NUMBER_ENCRYPTION_KEYS", "REFERENCE_NUMBER_HASH_KEYS"]);
    expect(env.referenceEncryptionKeyring.activeKeyId).toBe("dev");
    expect(env.mockAdapterInProduction).toBe(false);
  });

  it("treats template placeholders as missing", () => {
    const env = parseServerEnv({
      NODE_ENV: "development",
      SESSION_SECRET: "replace-with-a-long-random-string-of-at-least-32-characters",
      REFERENCE_NUMBER_ENCRYPTION_KEYS: "replace-with-keyid-colon-base64-key",
      REFERENCE_NUMBER_HASH_KEYS: "replace-with-keyid-colon-base64-key",
    });
    expect(env.developmentSecrets).toHaveLength(3);
  });

  it("still validates secrets that are present", () => {
    expect(problemsOf({ NODE_ENV: "development", REFERENCE_NUMBER_HASH_KEYS: `h1:${Buffer.alloc(32).toString("base64")}` })).toHaveLength(1);
  });

  it("refuses the pre-keyring variable names instead of ignoring them", () => {
    const problems = problemsOf({ NODE_ENV: "development", REFERENCE_NUMBER_ENCRYPTION_KEY: randomKey() });
    expect(problems.join()).toMatch(/REFERENCE_NUMBER_ENCRYPTION_KEY is no longer supported/);
  });
});

describe("server environment — production (audit I4)", () => {
  it("accepts strong, distinct secrets", () => {
    const env = parseServerEnv({ ...production, ...validSecrets() });
    expect(env.developmentSecrets).toEqual([]);
    expect(env.mockAdapterInProduction).toBe(true);
  });

  it("requires every secret", () => {
    expect(problemsOf({ ...production }).join()).toMatch(
      /Missing required secrets: SESSION_SECRET, REFERENCE_NUMBER_ENCRYPTION_KEYS, REFERENCE_NUMBER_HASH_KEYS/,
    );
  });

  it("refuses the mock adapter unless explicitly overridden", () => {
    const secrets = validSecrets();
    expect(problemsOf({ NODE_ENV: "production", ...secrets }).join()).toMatch(/DATA_ADAPTER=mock is refused in production/);
    expect(problemsOf({ NODE_ENV: "production", ALLOW_MOCK_ADAPTER_IN_PRODUCTION: "false", ...secrets })).toHaveLength(1);
    expect(problemsOf({ NODE_ENV: "production", ALLOW_MOCK_ADAPTER_IN_PRODUCTION: "yes", ...secrets })).not.toEqual([]);
  });

  it("refuses the Supabase adapter until Phase 5", () => {
    expect(problemsOf({ NODE_ENV: "production", DATA_ADAPTER: "supabase", ...validSecrets() }).join()).toMatch(/Phase 5/);
  });

  it.each([
    ["all-zero", Buffer.alloc(32).toString("base64")],
    ["one repeated byte", Buffer.alloc(32, 0x41).toString("base64")],
    ["a counting sequence", Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString("base64")],
    ["the public development key", developmentKey("reference-hash").toString("base64")],
  ])("rejects a trivial key: %s", (_label, trivial) => {
    expect(problemsOf({ ...production, ...validSecrets(), REFERENCE_NUMBER_HASH_KEYS: `h1:${trivial}` }).join()).toMatch(/key "h1"/);
  });

  it("requires strict canonical base64 of exactly 32 bytes", () => {
    const good = randomBytes(32);
    const variants = [
      good.toString("base64url"), // base64url alphabet / no padding
      good.toString("base64").replace("=", ""), // missing padding
      ` ${good.toString("base64")}x`, // junk
      randomBytes(31).toString("base64"), // wrong length
      `${good.toString("base64").slice(0, 42)}B=`, // non-canonical trailing bits (audit P17)
    ];
    for (const value of variants) {
      expect(problemsOf({ ...production, ...validSecrets(), REFERENCE_NUMBER_ENCRYPTION_KEYS: `k1:${value}` })).not.toEqual([]);
    }
    expect(decodeStrictBase64(good.toString("base64"))?.equals(good)).toBe(true);
  });

  it("requires different encryption and HMAC keys", () => {
    const shared = randomKey();
    const problems = problemsOf({
      ...production,
      ...validSecrets(),
      REFERENCE_NUMBER_ENCRYPTION_KEYS: `k1:${shared}`,
      REFERENCE_NUMBER_HASH_KEYS: `h1:${shared}`,
    });
    expect(problems).toContain("Encryption and hash keys must be different keys.");
  });

  it("validates keyring structure and the active key id", () => {
    const base = { ...production, ...validSecrets() };
    const [a, b] = [randomKey(), randomKey()];
    expect(problemsOf({ ...base, REFERENCE_NUMBER_ENCRYPTION_KEYS: `k1:${a},k2:${b}` }).join()).toMatch(/ACTIVE_KEY_ID/);
    expect(problemsOf({ ...base, REFERENCE_NUMBER_ENCRYPTION_KEYS: `k1:${a},k2:${b}`, REFERENCE_NUMBER_ENCRYPTION_ACTIVE_KEY_ID: "k3" }).join()).toMatch(/"k3" is not in the keyring/);
    expect(problemsOf({ ...base, REFERENCE_NUMBER_ENCRYPTION_KEYS: `k1:${a},k1:${b}` }).join()).toMatch(/more than once/);
    expect(problemsOf({ ...base, REFERENCE_NUMBER_ENCRYPTION_KEYS: `K1:${a}` }).join()).toMatch(/lowercase key id/);
    expect(problemsOf({ ...base, REFERENCE_NUMBER_ENCRYPTION_KEYS: `k1:${a},k2:${a}`, REFERENCE_NUMBER_ENCRYPTION_ACTIVE_KEY_ID: "k2" }).join()).toMatch(/duplicates another key/);
    const rotated = parseServerEnv({ ...base, REFERENCE_NUMBER_ENCRYPTION_KEYS: `k1:${a},k2:${b}`, REFERENCE_NUMBER_ENCRYPTION_ACTIVE_KEY_ID: "k2" });
    expect(rotated.referenceEncryptionKeyring.activeKeyId).toBe("k2");
    expect([...rotated.referenceEncryptionKeyring.keys.keys()]).toEqual(["k1", "k2"]);
  });

  it("rejects short or repetitive session secrets", () => {
    expect(problemsOf({ ...production, ...validSecrets(), SESSION_SECRET: "short" }).join()).toMatch(/at least 32/);
    expect(problemsOf({ ...production, ...validSecrets(), SESSION_SECRET: "ab".repeat(20) }).join()).toMatch(/repetitive/);
  });

  it("never echoes secret values in error messages", () => {
    const leaked = randomBytes(32).toString("base64url");
    const secrets = { ...validSecrets(), REFERENCE_NUMBER_ENCRYPTION_KEYS: `k1:${leaked}` };
    const problems = problemsOf({ NODE_ENV: "production", ...secrets });
    expect(problems.join("\n")).not.toContain(leaked);
    expect(problems.join("\n")).not.toContain(secrets.REFERENCE_NUMBER_HASH_KEYS.slice(3));
  });
});
