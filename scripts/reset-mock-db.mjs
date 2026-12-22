#!/usr/bin/env node
// Deletes the local mock database file so fresh demo data is seeded on the
// next server start. Use it after changing the mock data format or the
// reference-number keys, or when the server reports a corrupt mock database.
// Stop the dev server first: the mock database is single-process only.
// Only touches files inside the project's .data directory.
import { existsSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dataDir = resolve(root, ".data");
const target = resolve(root, process.env.MOCK_DB_PATH ?? ".data/mock-db.json");

if (relative(dataDir, target).startsWith("..")) {
  console.error(`Refusing to delete ${target}: it is outside ${dataDir}.`);
  process.exit(1);
}

let removed = 0;
if (existsSync(target)) {
  rmSync(target);
  removed++;
}
// Leftover temp files from interrupted writes.
if (existsSync(dirname(target))) {
  for (const name of readdirSync(dirname(target))) {
    if (name.startsWith(`${basename(target)}.`) && name.endsWith(".tmp")) {
      rmSync(resolve(dirname(target), name));
      removed++;
    }
  }
}

console.log(
  removed > 0
    ? `Removed ${relative(root, target)}. Start the dev server to re-seed demo data.`
    : "No mock database file found — nothing to reset.",
);
