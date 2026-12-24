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
    expect(seed).not.toMatch(
      /insert into public\.(tariff_sources|tariff_versions|tariff_charges|tariff_adjustments|tariff_adjustment_providers|tax_rules|tax_rule_provider_exclusions|tariff_slabs|electricity_connections|meters|profiles)/i,
    );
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

  // Only the owner-approved rates migration (round 5) may load tariff rows. Its
  // content is generated from src/data/reference/approved-tariffs.ts and
  // checked in tests/unit/data/approved-tariffs-migration.test.ts. A later
  // approved tariff needs its own new file, added here deliberately.
  const RATE_MIGRATIONS = ["20261226000200_approved_tariffs_2026.sql"];

  it("load tariff rates only in the approved rates migrations", () => {
    for (const file of RATE_MIGRATIONS) expect(files, file).toContain(file);
    for (const file of files.filter((f) => !RATE_MIGRATIONS.includes(f))) {
      const sql = readFileSync(join(dir, file), "utf8");
      expect(sql, file).not.toMatch(/insert into public\.(tariff_sources|tariff_versions|tariff_charges|tariff_adjustments|tariff_adjustment_providers|tax_rules|tax_rule_provider_exclusions)\b/i);
    }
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

  // Every migration must be listed above, so a new one cannot escape the check.
  it("lists every migration file as frozen", () => {
    expect(files.slice().sort()).toEqual(Object.keys(FROZEN_MIGRATIONS).sort());
  });
});

const FROZEN_MIGRATIONS = {
  "20261223000100_extensions_and_utilities.sql": "5049eab7556a45ffd33ebe1e9b8ba9c5281b9d486c9a0f08774e382bccfe35e5",
  "20261223000200_profiles.sql": "f38ebcf1b99eb8caa7a0ce38870adceb016be82b05f1765add634c6110e338a8",
  "20261223000300_reference_data.sql": "94616f57bea57a5abe845503675eb92f549fbe338a9cfae8ed62e658686b0b73",
  "20261223000400_electricity_connections.sql": "a1c4a9249307d2fb5e401a8f088b61dae1da97fd504aa8fc652c87327b7eb286",
  "20261223000500_row_level_security.sql": "5bd420083441db58f982bcdcf76167bedd7cb2fcb91b6b678ea0ee7adb3829e3",
  "20261223000600_meters.sql": "9c035294245153e087acca30f7d5757e7ce7d47e4dc5a14266e3a288c9968cd4",
  "20261223000700_meter_readings.sql": "9078dc32b073ba0fe33b5597780b27a3fee688cecbb3e02be7ec775d75356f5b",
  "20261223000800_bills.sql": "be1c9252c5514edcee5495396d107e5e62ab03d9ed6e35b7d3be44cdd17c8bd4",
  "20261223000900_documents.sql": "3c307820ed973f8d153576ff0d23f83ae0f868743b88af9b91a0ecdf4625425f",
  "20261223001000_ocr_extractions.sql": "5b1cac899547f8ae4788126fb00117af290498ce040179bafc2b4dd3c72c171e",
  "20261223001100_meter_setting_corrections.sql": "933555dec95b10b8287a41d32dbc7e1f464fdcefc85464631d35aadd8ecc850b",
  "20261223001200_storage.sql": "00dc84522db86e660121d83db51f8fda33becafca8b0a5f2d1df946117ebf97a",
  // Phase 3
  "20261224000100_meter_periods_no_overlap.sql": "4be25712baf8577f819f28fdbf295835f98c83c93078083bab07badd2e187786",
  "20261224000200_reference_data_and_tariff_status.sql": "186d0c6e79d3ef7a1953b4aaff58c3d1aa3a1e5cbb9ab3d937a70482cf2b602d",
  "20261224000300_tariff_reference.sql": "e79601f0d8484b1df0bbec4cbab0f74bb4438ea567ea5f131618c4dc937b8dcb",
  "20261224000400_tariff_uncertain_start_and_peak_periods.sql": "8e2fa31dc1e4ce4bf032677e83bcc4c87a8562e5ea7d0f4dab136306d90df5da",
  "20261225000100_unit_budgets.sql": "cf6be19969602e3b06da78e71545da83f98d624857d07b615de60bebf497c66b",
  "20261226000100_tariff_replacement_and_next_reading_dates.sql": "a97646e6d92c0c53082463a414f0014b57cf8b4b5eb0af05797371541882e751",
  "20261226000200_approved_tariffs_2026.sql": "d70439e065f7d5fb796ac85044698141d7ee2b0aa4d0052be2c1cb4856e4c602",
  "20261227000100_next_reading_date_user_start.sql": "f47e08ba0fa624e313b75ffb51120cd029f41332250763fb1bd439e6a9ac553e",
  // Phase 4A
  "20261228000100_bill_reading_estimated.sql": "c6b1eacaeb9066288b6266e9929d301abe2636d80e48ec640741a11bf2e168a3",
  // Phase 4C
  "20261229000100_alert_dismissals.sql": "d7df4799a4f6a25551fdce7fb2b995db11ba0dbc18ee941284cbbd24d5c01ff7",
};
