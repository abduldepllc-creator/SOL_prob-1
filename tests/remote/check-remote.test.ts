import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { APPROVED_TARIFF_DATA } from "@/data/reference/approved-tariffs";

/**
 * Read-only checks against the REAL development Supabase database (Phase 5A,
 * step 1). Run on purpose with `npm run db:check-remote`; never in CI.
 *
 * - Reads the connection string from SUPABASE_DEV_DB_URL in .env.local (git
 *   ignored). The value is never printed.
 * - Refuses to run unless the connection is to the project the CLI is linked
 *   to (supabase/.temp/project-ref), and that ref equals SUPABASE_DEV_PROJECT_REF.
 * - Everything runs in ONE transaction that is rolled back at the end. The
 *   only rows written (a draft tariff version) are synthetic and never kept.
 */

const root = join(__dirname, "..", "..");

function localEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  let text: string;
  try {
    text = readFileSync(join(root, ".env.local"), "utf8");
  } catch {
    return undefined;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && m[1] === name) return m[2].replace(/^["']|["']$/g, "");
  }
  return undefined;
}

/** The .env.example placeholders ("your-dev-project-ref", ...) count as not set. */
const configured = (value: string | undefined) => (value && !value.includes("your-") ? value : undefined);

const url = configured(localEnv("SUPABASE_DEV_DB_URL"));
const devRef = configured(localEnv("SUPABASE_DEV_PROJECT_REF"));
let linkedRef: string | undefined;
try {
  linkedRef = readFileSync(join(root, "supabase", ".temp", "project-ref"), "utf8").trim();
} catch {
  linkedRef = undefined;
}

/** Tables the migrations create (read from the files, so a new table is never missed). */
const EXPECTED_TABLES = readdirSync(join(root, "supabase", "migrations"))
  .filter((f) => f.endsWith(".sql"))
  .flatMap((f) => [...readFileSync(join(root, "supabase", "migrations", f), "utf8").matchAll(/create table public\.(\w+)/g)].map((m) => m[1]))
  .sort();

const TARIFF_TABLES = [
  "tariff_sources",
  "tariff_versions",
  "tariff_charges",
  "tariff_adjustments",
  "tariff_adjustment_providers",
  "tax_rules",
  "tax_rule_provider_exclusions",
  "tariff_peak_periods",
];
const REFERENCE_TABLES = ["providers", "tariff_categories", ...TARIFF_TABLES];
const USER_TABLES = EXPECTED_TABLES.filter((t) => !REFERENCE_TABLES.includes(t));

/** Exact decimal text without trailing zeros ("28.9100" -> "28.91", "300.00" -> "300"). */
const dec = (v: string | null | undefined) => (v === null || v === undefined ? null : v.includes(".") ? v.replace(/0+$/, "").replace(/\.$/, "") : v);

const run = Boolean(url && devRef && linkedRef);

describe.skipIf(!run)("development Supabase database (read-only, rolled back)", () => {
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false }, application_name: "bijliwise-check-remote" });

  /** Runs a statement that must fail, inside a savepoint, and returns the error message. */
  async function mustFail(sql: string, params: unknown[] = []): Promise<string> {
    await client.query("savepoint expect_error");
    try {
      await client.query(sql, params);
    } catch (error) {
      await client.query("rollback to savepoint expect_error");
      return (error as Error).message;
    }
    await client.query("rollback to savepoint expect_error");
    throw new Error(`Expected an error from: ${sql.slice(0, 120)}`);
  }

  async function asRole(role: "anon" | "authenticated", fn: () => Promise<void>) {
    await client.query("savepoint as_role");
    const sub = role === "authenticated" ? "00000000-0000-4000-8000-00000000c0de" : null;
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sub ? { sub, role } : { role })]);
    await client.query(`set local role ${role}`);
    try {
      await fn();
    } finally {
      await client.query("rollback to savepoint as_role");
    }
  }

  beforeAll(async () => {
    // Refuse anything but the linked development project.
    expect(linkedRef, "CLI must be linked to the development project").toBe(devRef);
    expect(url!.includes(devRef!), "SUPABASE_DEV_DB_URL must point at the development project").toBe(true);
    await client.connect();
    await client.query("begin");
  });

  afterAll(async () => {
    await client.query("rollback").catch(() => undefined);
    await client.end().catch(() => undefined);
  });

  it("has every table the migrations create, with Row Level Security on for every table", async () => {
    const { rows } = await client.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' order by 1`,
    );
    const names = rows.map((r) => r.relname);
    for (const t of EXPECTED_TABLES) expect(names, `table ${t}`).toContain(t);
    const extra = names.filter((n) => !EXPECTED_TABLES.includes(n));
    expect(extra, "tables not created by our migrations").toEqual([]);
    const off = rows.filter((r) => !r.relrowsecurity).map((r) => r.relname);
    expect(off, "tables without RLS").toEqual([]);
  });

  it("has applied every migration file, in order", async () => {
    const files = readdirSync(join(root, "supabase", "migrations"))
      .filter((f) => f.endsWith(".sql"))
      .map((f) => f.slice(0, 14));
    const { rows } = await client.query<{ version: string }>(`select version from supabase_migrations.schema_migrations order by version`);
    expect(rows.map((r) => r.version)).toEqual(files);
  });

  it("lets a visitor who is not logged in read no user data (no privilege, and a read is refused)", async () => {
    for (const t of USER_TABLES) {
      const { rows } = await client.query<{ ok: boolean }>(`select has_table_privilege('anon', $1, 'SELECT') ok`, [`public.${t}`]);
      expect(rows[0].ok, `anon SELECT on ${t}`).toBe(false);
    }
    await asRole("anon", async () => {
      for (const t of USER_TABLES) expect(await mustFail(`select 1 from public.${t} limit 1`), t).toMatch(/permission denied/);
      for (const t of TARIFF_TABLES) expect(await mustFail(`select 1 from public.${t} limit 1`), t).toMatch(/permission denied/);
      const { rows } = await client.query(`select 1 from storage.objects where bucket_id = 'bijliwise-documents' limit 1`).catch(() => ({ rows: [] }));
      expect(rows).toEqual([]);
    });
  });

  it("lets signed-in users read approved tariff rows only, and never write them", async () => {
    // A synthetic DRAFT version (rolled back) on an existing approved source.
    const source = APPROVED_TARIFF_DATA!.sources[0].id;
    await client.query(
      `insert into public.tariff_versions (id, code, provider_id, tariff_category_id, source_id, effective_from, effective_to, effective_from_basis)
       values ('00000000-0000-4000-8000-0000000d4af7', 'CHECK-DRAFT', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', $1, '2040-01-01', '2040-02-01', 'stated')`,
      [source],
    );
    await asRole("authenticated", async () => {
      const { rows } = await client.query<{ code: string; status: string }>(`select code, status from public.tariff_versions`);
      expect(rows.length).toBe(24);
      expect(rows.every((r) => r.status === "approved")).toBe(true);
      expect(rows.some((r) => r.code === "CHECK-DRAFT")).toBe(false);
      expect(await mustFail(`update public.tariff_versions set notes = 'x'`)).toMatch(/permission denied/);
      expect(await mustFail(`insert into public.tariff_sources (id, title, url, issuer, checked_on) values (gen_random_uuid(), 't', 'https://x.example', 'x', '2026-12-24')`)).toMatch(
        /permission denied/,
      );
      expect(await mustFail(`delete from public.tariff_charges`)).toMatch(/permission denied/);
    });
  });

  it("keeps approved rows frozen, even for the database owner", async () => {
    const v = APPROVED_TARIFF_DATA!.versions[0];
    expect(await mustFail(`update public.tariff_versions set effective_to = '2030-01-01' where id = $1`, [v.id])).toMatch(/approved|frozen/i);
    expect(await mustFail(`update public.tariff_charges set energy_rate = 1 where id = $1`, [v.charges[0].id])).toMatch(/approved|frozen/i);
    expect(await mustFail(`delete from public.tariff_versions where id = $1`, [v.id])).toMatch(/approved|frozen|violates/i);
    const a = APPROVED_TARIFF_DATA!.adjustments[0];
    expect(await mustFail(`update public.tariff_adjustments set rate = 9 where id = $1`, [a.id])).toMatch(/approved|frozen/i);
  });

  it("holds exactly the approved tariff rows of src/data/reference/approved-tariffs.ts, by count and value", async () => {
    const d = APPROVED_TARIFF_DATA!;
    const q = async <T,>(sql: string) => (await client.query<T & Record<string, unknown>>(sql)).rows;

    const sources = await q<Record<string, string | null>>(
      `select id::text, title, url, issuer, notification_number, notification_date::text, checked_on::text from public.tariff_sources order by id`,
    );
    expect(sources).toEqual(
      [...d.sources]
        .sort((x, y) => x.id.localeCompare(y.id))
        .map((s) => ({ id: s.id, title: s.title, url: s.url, issuer: s.issuer, notification_number: s.notificationNumber, notification_date: s.notificationDate, checked_on: s.checkedOn })),
    );

    const versions = await q<Record<string, string | null>>(
      `select id::text, code, provider_id::text, tariff_category_id::text, source_id::text, effective_from::text, effective_to::text, effective_from_basis,
              effective_from_uncertain_until::text, minimum_charge_single_phase::text m1, minimum_charge_three_phase::text m3, notes, status,
              to_char(approved_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') approved_at, approved_by,
              replaces_version_id::text, replaces_version_code
         from public.tariff_versions order by id`,
    );
    expect(versions).toEqual(
      [...d.versions]
        .sort((x, y) => x.id.localeCompare(y.id))
        .map((v) => ({
          id: v.id,
          code: v.code,
          provider_id: v.providerId,
          tariff_category_id: v.tariffCategoryId,
          source_id: v.sourceId,
          effective_from: v.effectiveFrom,
          effective_to: v.effectiveTo,
          effective_from_basis: v.effectiveFromBasis,
          effective_from_uncertain_until: v.effectiveFromUncertainUntil,
          m1: v.minimumChargeSinglePhase,
          m3: v.minimumChargeThreePhase,
          notes: v.notes,
          status: v.status,
          approved_at: v.approvedAt,
          approved_by: v.approvedBy,
          replaces_version_id: v.replacesVersionId,
          replaces_version_code: v.replacesVersionCode,
        })),
    );

    const charges = (
      await q<Record<string, string | null>>(
        `select id::text, version_id::text, rate_class, register, slab_method, from_units::text, to_units::text, energy_rate::text,
                fixed_charge::text, fixed_charge_basis, billing_demand_share::text, source_page
           from public.tariff_charges order by id`,
      )
    ).map((c) => ({ ...c, from_units: dec(c.from_units), to_units: dec(c.to_units), energy_rate: dec(c.energy_rate), fixed_charge: dec(c.fixed_charge), billing_demand_share: dec(c.billing_demand_share) }));
    const localCharges = d.versions
      .flatMap((v) =>
        v.charges.map((c) => ({
          id: c.id,
          version_id: v.id,
          rate_class: c.rateClass,
          register: c.register,
          slab_method: c.slabMethod,
          from_units: dec(c.fromUnits),
          to_units: dec(c.toUnits),
          energy_rate: dec(c.energyRate),
          fixed_charge: dec(c.fixedCharge),
          fixed_charge_basis: c.fixedChargeBasis,
          billing_demand_share: dec(c.billingDemandShare),
          source_page: c.sourcePage,
        })),
      )
      .sort((x, y) => x.id.localeCompare(y.id));
    expect(charges.length).toBe(314);
    expect(charges).toEqual(localCharges);

    const adjustments = (
      await q<Record<string, unknown>>(
        `select id::text, code, kind, source_id::text, rate::text, to_char(billing_month_from, 'YYYY-MM') mf, to_char(billing_month_to, 'YYYY-MM') mt,
                exemptions::text[] ex, unconfirmed_exemptions::text[] ux, notes, status,
                array(select provider_id::text from public.tariff_adjustment_providers p where p.adjustment_id = a.id order by 1) providers
           from public.tariff_adjustments a order by id`,
      )
    ).map((a) => ({ ...a, rate: dec(a.rate as string), ex: [...(a.ex as string[])].sort(), ux: [...(a.ux as string[])].sort() }));
    expect(adjustments).toEqual(
      [...d.adjustments]
        .sort((x, y) => x.id.localeCompare(y.id))
        .map((a) => ({
          id: a.id,
          code: a.code,
          kind: a.kind,
          source_id: a.sourceId,
          rate: dec(a.rate),
          mf: a.billingMonthFrom,
          mt: a.billingMonthTo,
          ex: [...a.exemptions].sort(),
          ux: [...a.unconfirmedExemptions].sort(),
          notes: a.notes,
          status: a.status,
          providers: [...a.providerIds].sort(),
        })),
    );

    const taxRules = (
      await q<Record<string, unknown>>(
        `select id::text, code, name, treatment, rate_percent::text rp, note_threshold::text nt, source_id::text, effective_from::text, effective_to::text, notes, status,
                array(select provider_id::text || '|' || reason from public.tax_rule_provider_exclusions e where e.tax_rule_id = t.id order by 1) excluded
           from public.tax_rules t order by id`,
      )
    ).map((t) => ({ ...t, rp: dec(t.rp as string), nt: dec(t.nt as string) }));
    expect(taxRules).toEqual(
      [...d.taxRules]
        .sort((x, y) => x.id.localeCompare(y.id))
        .map((t) => ({
          id: t.id,
          code: t.code,
          name: t.name,
          treatment: t.treatment,
          rp: dec(t.ratePercent),
          nt: dec(t.noteThreshold),
          source_id: t.sourceId,
          effective_from: t.effectiveFrom,
          effective_to: t.effectiveTo,
          notes: t.notes,
          status: t.status,
          excluded: t.excludedProviders.map((e) => `${e.providerId}|${e.reason}`).sort(),
        })),
    );

    const [{ n }] = await q<{ n: number }>(`select count(*)::int n from public.tariff_peak_periods`);
    expect(n).toBe(0);
  });

  it("holds no user data (synthetic checks only; the app still uses the mock adapter)", async () => {
    for (const t of USER_TABLES) {
      const { rows } = await client.query<{ n: number }>(`select count(*)::int n from public.${t}`);
      expect(rows[0].n, t).toBe(0);
    }
  });
});

// Run on purpose, so "nothing was checked" must not look like a pass.
describe.skipIf(run)("development Supabase database", () => {
  it("is configured (otherwise NOTHING was checked)", () => {
    const missing = [
      !url && "SUPABASE_DEV_DB_URL in .env.local",
      !devRef && "SUPABASE_DEV_PROJECT_REF in .env.local",
      !linkedRef && "the CLI link (npx supabase link --project-ref <dev ref>)",
    ].filter(Boolean);
    expect.fail(`Not configured, nothing was checked. Missing: ${missing.join("; ")}. See docs/new-machine-setup.md.`);
  });
});
