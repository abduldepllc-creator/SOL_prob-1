import "server-only";

import { createHash } from "node:crypto";
import { z } from "zod";

/**
 * Server-side environment, validated once. Never import this from client
 * components (the `server-only` import enforces that at build time).
 *
 * In development and test, missing secrets fall back to deterministic,
 * clearly-labelled development keys so the mock app runs out of the box.
 * In production every secret is required.
 */

const base64Key32 = z
  .string()
  .refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 bytes, base64 encoded");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATA_ADAPTER: z.enum(["mock", "supabase"]).default("mock"),
  MOCK_DB_PERSISTENCE: z.enum(["file", "memory"]).default("file"),
  MOCK_DB_PATH: z.string().min(1).default(".data/mock-db.json"),
  SESSION_SECRET: z.string().min(32).optional(),
  REFERENCE_NUMBER_ENCRYPTION_KEY: base64Key32.optional(),
  REFERENCE_NUMBER_HASH_KEY: base64Key32.optional(),
});

export interface ServerEnv {
  nodeEnv: "development" | "test" | "production";
  dataAdapter: "mock" | "supabase";
  mockDbPersistence: "file" | "memory";
  mockDbPath: string;
  sessionSecret: string;
  referenceEncryptionKey: Buffer;
  referenceHashKey: Buffer;
  usingDevelopmentSecrets: boolean;
}

function developmentKey(label: string): Buffer {
  // Deterministic and public — only acceptable for local mock data.
  return createHash("sha256").update(`bijliwise-development-only:${label}`).digest();
}

function isPlaceholder(value: string | undefined): boolean {
  return !value || value.startsWith("replace-with-");
}

let cached: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cached) return cached;

  const raw = { ...process.env };
  for (const key of ["SESSION_SECRET", "REFERENCE_NUMBER_ENCRYPTION_KEY", "REFERENCE_NUMBER_HASH_KEY"]) {
    if (isPlaceholder(raw[key])) delete raw[key];
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid server environment: ${issues}`);
  }
  const env = parsed.data;
  const isProduction = env.NODE_ENV === "production";
  const missing = (
    ["SESSION_SECRET", "REFERENCE_NUMBER_ENCRYPTION_KEY", "REFERENCE_NUMBER_HASH_KEY"] as const
  ).filter((key) => !env[key]);

  if (missing.length > 0 && isProduction) {
    throw new Error(
      `Missing required secrets: ${missing.join(", ")}. Run "npm run setup:env" or set them in the environment.`,
    );
  }
  if (missing.length > 0) {
    console.warn(
      `[bijliwise] Using development-only fallback secrets for: ${missing.join(", ")}. ` +
        `Run "npm run setup:env" to generate local secrets.`,
    );
  }

  cached = {
    nodeEnv: env.NODE_ENV,
    dataAdapter: env.DATA_ADAPTER,
    mockDbPersistence: env.MOCK_DB_PERSISTENCE,
    mockDbPath: env.MOCK_DB_PATH,
    sessionSecret: env.SESSION_SECRET ?? developmentKey("session").toString("base64url"),
    referenceEncryptionKey: env.REFERENCE_NUMBER_ENCRYPTION_KEY
      ? Buffer.from(env.REFERENCE_NUMBER_ENCRYPTION_KEY, "base64")
      : developmentKey("reference-encryption"),
    referenceHashKey: env.REFERENCE_NUMBER_HASH_KEY
      ? Buffer.from(env.REFERENCE_NUMBER_HASH_KEY, "base64")
      : developmentKey("reference-hash"),
    usingDevelopmentSecrets: missing.length > 0,
  };
  return cached;
}
