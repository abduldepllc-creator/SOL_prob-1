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
    expect(seed).not.toMatch(/insert into public\.(tariff_versions|tariff_slabs|electricity_connections|profiles)/i);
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

  it("enable row level security on every table they create", () => {
    const sql = files.map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    const tables = [...sql.matchAll(/create table (public\.\w+)/g)].map((m) => m[1]);
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) {
      expect(sql).toContain(`alter table ${table} enable row level security`);
    }
  });
});
