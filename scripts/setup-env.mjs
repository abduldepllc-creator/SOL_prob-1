#!/usr/bin/env node
// Creates .env.local from .env.example with freshly generated, private local
// secrets. Refuses to overwrite an existing .env.local unless --force is
// given, in which case the old file is first copied to .env.local.backup-<ts>.
//
// Generated secrets are for THIS machine only. Never copy them to another
// environment (CI, preview, production): generate new ones there.
import { randomBytes } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const target = resolve(root, ".env.local");
const template = resolve(root, ".env.example");
const force = process.argv.includes("--force");

if (existsSync(target)) {
  if (!force) {
    console.log('.env.local already exists — leaving it unchanged. Use "npm run setup:env -- --force" to regenerate it.');
    process.exit(0);
  }
  const backup = `${target}.backup-${Date.now()}`;
  copyFileSync(target, backup);
  console.log(`Backed up the existing .env.local to ${backup}.`);
}

const encryptionKeyId = `k${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`;
const hashKeyId = `h${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`;

const generated = {
  SESSION_SECRET: randomBytes(48).toString("base64url"),
  REFERENCE_NUMBER_ENCRYPTION_KEYS: `${encryptionKeyId}:${randomBytes(32).toString("base64")}`,
  REFERENCE_NUMBER_ENCRYPTION_ACTIVE_KEY_ID: encryptionKeyId,
  REFERENCE_NUMBER_HASH_KEYS: `${hashKeyId}:${randomBytes(32).toString("base64")}`,
  REFERENCE_NUMBER_HASH_ACTIVE_KEY_ID: hashKeyId,
};

const output = readFileSync(template, "utf8")
  .split(/\r?\n/)
  .map((line) => {
    const key = line.split("=")[0];
    return key in generated ? `${key}=${generated[key]}` : line;
  })
  .join("\n");

writeFileSync(target, output, { encoding: "utf8", flag: force ? "w" : "wx", mode: 0o600 });
try {
  chmodSync(target, 0o600); // owner read/write only (no effect on Windows ACLs)
} catch {
  // Not supported on every file system.
}
console.log("Created .env.local with new private local secrets (mock adapter).");
if (force) console.log('Existing mock data was encrypted with the old keys: run "npm run mock:reset".');
