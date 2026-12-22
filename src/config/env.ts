import "server-only";

import { createHash } from "node:crypto";
import { z } from "zod";

import { KEY_ID_PATTERN, type Keyring } from "@/lib/security/reference-number-protector";

/**
 * Server-side environment. Never import this from client components (the
 * `server-only` import enforces that at build time).
 *
 * Validated at server startup (src/instrumentation.ts) and cached. In
 * production an invalid configuration stops the server before it serves a
 * request. In development and test, *missing* secrets fall back to
 * deterministic, publicly known development keys so the mock app runs out of
 * the box; secrets that are present are always validated strictly.
 *
 * Reference-number keys are keyrings: "kid:base64key[,kid:base64key...]".
 */

const SECRET_VARIABLES = [
  "SESSION_SECRET",
  "REFERENCE_NUMBER_ENCRYPTION_KEYS",
  "REFERENCE_NUMBER_HASH_KEYS",
] as const;

/** Pre-keyring variable names. Setting them is an error so they are never silently ignored. */
const LEGACY_VARIABLES = ["REFERENCE_NUMBER_ENCRYPTION_KEY", "REFERENCE_NUMBER_HASH_KEY"] as const;

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATA_ADAPTER: z.enum(["mock", "supabase"]).default("mock"),
  ALLOW_MOCK_ADAPTER_IN_PRODUCTION: z.enum(["true", "false"]).default("false"),
  MOCK_DB_PERSISTENCE: z.enum(["file", "memory"]).default("file"),
  MOCK_DB_PATH: z.string().min(1).default(".data/mock-db.json"),
  /** Mock adapter uploads folder (gitignored). */
  MOCK_UPLOADS_DIR: z.string().min(1).default(".data/uploads"),
  /** Days without a reading before the timeline flags missing data. */
  MISSING_READING_THRESHOLD_DAYS: z.coerce
    .number()
    .int("MISSING_READING_THRESHOLD_DAYS must be a whole number of days.")
    .min(1)
    .max(90)
    .default(10),
  SESSION_SECRET: z.string().optional(),
  REFERENCE_NUMBER_ENCRYPTION_KEYS: z.string().optional(),
  REFERENCE_NUMBER_ENCRYPTION_ACTIVE_KEY_ID: z.string().optional(),
  REFERENCE_NUMBER_HASH_KEYS: z.string().optional(),
  REFERENCE_NUMBER_HASH_ACTIVE_KEY_ID: z.string().optional(),
});

export interface ServerEnv {
  nodeEnv: "development" | "test" | "production";
  dataAdapter: "mock" | "supabase";
  /** True only when the mock adapter runs under NODE_ENV=production via the explicit override. */
  mockAdapterInProduction: boolean;
  mockDbPersistence: "file" | "memory";
  mockDbPath: string;
  mockUploadsDir: string;
  missingReadingThresholdDays: number;
  sessionSecret: string;
  referenceEncryptionKeyring: Keyring;
  referenceHashKeyring: Keyring;
  /** Names of secrets that fell back to the public development keys. */
  developmentSecrets: string[];
}

export class InvalidServerEnvError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid server configuration:\n  - ${problems.join("\n  - ")}`);
    this.name = "InvalidServerEnvError";
  }
}

const DEVELOPMENT_KEY_ID = "dev";

/** Deterministic and public — only acceptable for local mock data. */
export function developmentKey(label: string): Buffer {
  return createHash("sha256").update(`bijliwise-development-only:${label}`).digest();
}

const DEVELOPMENT_KEYS = [
  developmentKey("session"),
  developmentKey("reference-encryption"),
  developmentKey("reference-hash"),
];

function isPlaceholder(value: string | undefined): boolean {
  return !value || value.trim() === "" || value.startsWith("replace-with-");
}

/** Strict, canonical standard base64 (with padding) — no whitespace, no base64url, no junk. */
export function decodeStrictBase64(value: string): Buffer | null {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4 !== 0) return null;
  const bytes = Buffer.from(value, "base64");
  return bytes.toString("base64") === value ? bytes : null;
}

/**
 * Rejects keys that are obviously not random: few distinct bytes (e.g. all
 * zeros), a constant-step sequence (0,1,2,...), or a public development key.
 */
export function trivialKeyReason(key: Buffer): string | null {
  if (new Set(key).size < 16) return "has too few distinct bytes to be random";
  const step = (key[1] - key[0] + 256) % 256;
  if (key.every((byte, i) => i === 0 || (byte - key[i - 1] + 256) % 256 === step)) {
    return "is a predictable byte sequence";
  }
  if (DEVELOPMENT_KEYS.some((dev) => dev.equals(key))) return "is a public development key";
  return null;
}

function parseKeyring(
  variable: string,
  value: string,
  activeKeyId: string | undefined,
  problems: string[],
): Keyring | null {
  const keys = new Map<string, Buffer>();
  const before = problems.length;
  for (const entry of value.split(",")) {
    const separator = entry.indexOf(":");
    const kid = separator === -1 ? "" : entry.slice(0, separator).trim();
    const encoded = separator === -1 ? "" : entry.slice(separator + 1).trim();
    if (!KEY_ID_PATTERN.test(kid)) {
      problems.push(`${variable}: each entry must be "<key-id>:<base64 key>" with a lowercase key id (a-z, 0-9, _ or -).`);
      continue;
    }
    if (keys.has(kid)) {
      problems.push(`${variable}: key id "${kid}" appears more than once.`);
      continue;
    }
    const key = decodeStrictBase64(encoded);
    if (!key || key.length !== 32) {
      problems.push(`${variable}: key "${kid}" must be exactly 32 bytes in canonical base64 (44 characters ending in "=").`);
      continue;
    }
    const trivial = trivialKeyReason(key);
    if (trivial) {
      problems.push(`${variable}: key "${kid}" ${trivial}. Generate one with "npm run setup:env".`);
      continue;
    }
    if ([...keys.values()].some((other) => other.equals(key))) {
      problems.push(`${variable}: key "${kid}" duplicates another key in the same keyring.`);
      continue;
    }
    keys.set(kid, key);
  }

  if (problems.length > before) return null;
  const active = activeKeyId?.trim() || (keys.size === 1 ? [...keys.keys()][0] : undefined);
  if (!active) {
    problems.push(`${variable}: set the matching *_ACTIVE_KEY_ID when the keyring has more than one key.`);
    return null;
  }
  if (!keys.has(active)) {
    problems.push(`${variable}: active key id "${active}" is not in the keyring.`);
    return null;
  }
  return { activeKeyId: active, keys };
}

function developmentKeyring(label: string): Keyring {
  return { activeKeyId: DEVELOPMENT_KEY_ID, keys: new Map([[DEVELOPMENT_KEY_ID, developmentKey(label)]]) };
}

/**
 * Pure parser (no caching, no logging) so every rule can be unit tested.
 * Throws InvalidServerEnvError listing every problem at once.
 */
export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const raw: Record<string, string | undefined> = { ...source };
  for (const key of SECRET_VARIABLES) if (isPlaceholder(raw[key])) delete raw[key];

  const problems: string[] = [];
  for (const legacy of LEGACY_VARIABLES) {
    if (!isPlaceholder(raw[legacy])) {
      problems.push(
        `${legacy} is no longer supported; use ${legacy}S ("<key-id>:<base64 key>"). ` +
          `Back up .env.local and run "npm run setup:env -- --force" to regenerate it.`,
      );
    }
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new InvalidServerEnvError([
      ...problems,
      ...parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    ]);
  }
  const env = parsed.data;
  const isProduction = env.NODE_ENV === "production";

  // --- Adapter ----------------------------------------------------------------
  if (env.DATA_ADAPTER === "supabase") {
    problems.push("DATA_ADAPTER=supabase is not available until Phase 5; use DATA_ADAPTER=mock.");
  }
  const mockAdapterInProduction = isProduction && env.DATA_ADAPTER === "mock";
  if (mockAdapterInProduction && env.ALLOW_MOCK_ADAPTER_IN_PRODUCTION !== "true") {
    problems.push(
      "DATA_ADAPTER=mock is refused in production: it enables demo sign-in and stores data in a local file. " +
        "For a local production-build test only, set ALLOW_MOCK_ADAPTER_IN_PRODUCTION=true (never on a deployment).",
    );
  }

  // --- Secrets ----------------------------------------------------------------
  const missing = SECRET_VARIABLES.filter((key) => !env[key]);
  if (isProduction && missing.length > 0) {
    problems.push(`Missing required secrets: ${missing.join(", ")}. Generate them with "npm run setup:env".`);
  }

  let sessionSecret = developmentKey("session").toString("base64url");
  if (env.SESSION_SECRET) {
    sessionSecret = env.SESSION_SECRET;
    if (sessionSecret.length < 32) problems.push("SESSION_SECRET must be at least 32 characters.");
    else if (new Set(sessionSecret).size < 10) problems.push("SESSION_SECRET is too repetitive to be random.");
  }

  const encryption = env.REFERENCE_NUMBER_ENCRYPTION_KEYS
    ? parseKeyring(
        "REFERENCE_NUMBER_ENCRYPTION_KEYS",
        env.REFERENCE_NUMBER_ENCRYPTION_KEYS,
        env.REFERENCE_NUMBER_ENCRYPTION_ACTIVE_KEY_ID,
        problems,
      )
    : developmentKeyring("reference-encryption");
  const hashing = env.REFERENCE_NUMBER_HASH_KEYS
    ? parseKeyring(
        "REFERENCE_NUMBER_HASH_KEYS",
        env.REFERENCE_NUMBER_HASH_KEYS,
        env.REFERENCE_NUMBER_HASH_ACTIVE_KEY_ID,
        problems,
      )
    : developmentKeyring("reference-hash");

  if (encryption && hashing) {
    const shared = [...encryption.keys.values()].some((e) => [...hashing.keys.values()].some((h) => e.equals(h)));
    if (shared) problems.push("Encryption and hash keys must be different keys.");
    const allKeys = [...encryption.keys.values(), ...hashing.keys.values()];
    if (allKeys.some((key) => key.toString("base64") === sessionSecret || key.toString("base64url") === sessionSecret)) {
      problems.push("SESSION_SECRET must not reuse a reference-number key.");
    }
  }

  if (problems.length > 0 || !encryption || !hashing) throw new InvalidServerEnvError(problems);

  return {
    nodeEnv: env.NODE_ENV,
    dataAdapter: env.DATA_ADAPTER,
    mockAdapterInProduction,
    mockDbPersistence: env.MOCK_DB_PERSISTENCE,
    mockDbPath: env.MOCK_DB_PATH,
    mockUploadsDir: env.MOCK_UPLOADS_DIR,
    missingReadingThresholdDays: env.MISSING_READING_THRESHOLD_DAYS,
    sessionSecret,
    referenceEncryptionKeyring: encryption,
    referenceHashKeyring: hashing,
    developmentSecrets: missing,
  };
}

let cached: ServerEnv | null = null;

/** Validated, cached server environment. Throws InvalidServerEnvError when invalid. */
export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  const env = parseServerEnv(process.env);
  if (env.developmentSecrets.length > 0) {
    console.warn(
      `[bijliwise] Using PUBLIC development-only keys for: ${env.developmentSecrets.join(", ")}. ` +
        `They are fine for local demo data only. Run "npm run setup:env" to generate private local keys.`,
    );
  }
  cached = env;
  return cached;
}
