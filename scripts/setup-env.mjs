#!/usr/bin/env node
// Creates .env.local from .env.example with freshly generated local secrets.
// Refuses to overwrite an existing .env.local.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const target = resolve(root, ".env.local");
const template = resolve(root, ".env.example");

if (existsSync(target)) {
  console.log(".env.local already exists — leaving it unchanged.");
  process.exit(0);
}

const generated = {
  SESSION_SECRET: randomBytes(48).toString("base64url"),
  REFERENCE_NUMBER_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  REFERENCE_NUMBER_HASH_KEY: randomBytes(32).toString("base64"),
};

const output = readFileSync(template, "utf8")
  .split(/\r?\n/)
  .map((line) => {
    const key = line.split("=")[0];
    return key in generated ? `${key}=${generated[key]}` : line;
  })
  .join("\n");

writeFileSync(target, output, { encoding: "utf8", flag: "wx" });
console.log("Created .env.local with new local secrets (mock adapter).");
