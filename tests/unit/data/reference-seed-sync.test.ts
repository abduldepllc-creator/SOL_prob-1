import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PROVIDERS } from "@/data/reference/providers";
import { TARIFF_CATEGORIES } from "@/data/reference/tariff-categories";

const root = join(__dirname, "..", "..", "..");
const seed = readFileSync(join(root, "supabase", "seed.sql"), "utf8");

describe("supabase/seed.sql matches the mock reference data", () => {
  it.each(PROVIDERS.map((p) => [p.code, p] as const))("provider %s", (_code, p) => {
    expect(seed).toContain(`'${p.id}', '${p.code}',`);
    expect(seed).toContain(`'${p.name}'`);
  });

  it.each(TARIFF_CATEGORIES.map((c) => [c.code, c] as const))("tariff category %s", (_code, c) => {
    expect(seed).toMatch(new RegExp(`'${c.id}', '${c.code}',\\s+'${c.name}'`));
    expect(seed).toContain(`'${c.sector}'`);
  });

  it("contains no tariff rates or user data", () => {
    expect(seed).not.toMatch(/insert into public\.(tariff_versions|tariff_slabs|electricity_connections|meters|profiles)/i);
  });

  // Audit I7: time-of-use is the meter's metering mode, never a tariff category.
  it("has no tariff category that duplicates the time-of-use metering mode", () => {
    for (const c of TARIFF_CATEGORIES) {
      expect(`${c.code} ${c.name} ${c.description}`).not.toMatch(/\bTOU\b|time[ -]of[ -]use|peak/i);
    }
    const seedStatements = seed.replace(/--.*$/gm, "");
    expect(seedStatements).not.toMatch(/_TOU'|time of use|peak/i);
    expect(TARIFF_CATEGORIES.some((c) => c.id === "c1000000-0000-4000-8000-000000000005")).toBe(false);
  });
});

describe("supabase/migrations", () => {
  const dir = join(root, "supabase", "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql"));

  it("are named <14-digit timestamp>_<snake_case>.sql and strictly ordered", () => {
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(file).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
    const versions = files.map((f) => f.slice(0, 14));
    expect([...versions].sort()).toEqual(versions);
    expect(new Set(versions).size).toBe(versions.length);
  });

  // Audit C1: RLS on and default grants revoked in the SAME migration that
  // creates the table (db:verify checks the effect after every migration).
  it("lock down every table in the migration that creates it", () => {
    let tables = 0;
    for (const file of files) {
      const sql = readFileSync(join(dir, file), "utf8");
      for (const [, table] of sql.matchAll(/create table (public\.\w+)/g)) {
        tables++;
        expect(sql, file).toContain(`alter table ${table} enable row level security;`);
        expect(sql, file).toContain(`revoke all on ${table} from anon, authenticated;`);
      }
    }
    expect(tables).toBeGreaterThan(0);
  });

  // These migrations are frozen: any later schema change needs a NEW file.
  // If this test fails, revert the edit and add a migration instead.
  it("are not edited after being frozen", () => {
    const FROZEN: Record<string, string> = FROZEN_MIGRATIONS;
    for (const [file, hash] of Object.entries(FROZEN)) {
      const content = readFileSync(join(dir, file), "utf8").replace(/\r\n/g, "\n");
      expect(createHash("sha256").update(content).digest("hex"), file).toBe(hash);
    }
  });
});

const FROZEN_MIGRATIONS = {
  "20261223000100_extensions_and_utilities.sql": "5049eab7556a45ffd33ebe1e9b8ba9c5281b9d486c9a0f08774e382bccfe35e5",
  "20261223000200_profiles.sql": "f38ebcf1b99eb8caa7a0ce38870adceb016be82b05f1765add634c6110e338a8",
  "20261223000300_reference_data.sql": "94616f57bea57a5abe845503675eb92f549fbe338a9cfae8ed62e658686b0b73",
  "20261223000400_electricity_connections.sql": "a1c4a9249307d2fb5e401a8f088b61dae1da97fd504aa8fc652c87327b7eb286",
  "20261223000500_row_level_security.sql": "5bd420083441db58f982bcdcf76167bedd7cb2fcb91b6b678ea0ee7adb3829e3",
  "20261223000600_meters.sql": "9c035294245153e087acca30f7d5757e7ce7d47e4dc5a14266e3a288c9968cd4",
};
