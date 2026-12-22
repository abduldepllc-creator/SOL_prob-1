#!/usr/bin/env node
// Deletes the local mock database file so the demo data is re-seeded on the
// next server start. Only touches files inside the project's .data directory.
import { existsSync, rmSync } from "node:fs";
import { relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dataDir = resolve(root, ".data");
const target = resolve(root, process.env.MOCK_DB_PATH ?? ".data/mock-db.json");

if (relative(dataDir, target).startsWith("..")) {
  console.error(`Refusing to delete ${target}: it is outside ${dataDir}.`);
  process.exit(1);
}

if (existsSync(target)) {
  rmSync(target);
  console.log(`Removed ${relative(root, target)}. Restart the dev server to re-seed demo data.`);
} else {
  console.log("No mock database file found — nothing to reset.");
}
