#!/usr/bin/env node
// Verifies supabase/migrations + supabase/seed.sql against a real PostgreSQL
// engine (PGlite, PostgreSQL compiled to WASM) — no Docker or Supabase account
// needed.
//
// 1. A stand-in for Supabase's `auth` schema and roles is created, INCLUDING
//    Supabase's default privileges: every new table/function in `public` is
//    granted to anon, authenticated and service_role. A self-test proves the
//    emulation works (a fresh table really is exposed).
// 2. Migrations are applied one at a time. After EVERY migration, no table
//    may be exposed: RLS must be on, anon/authenticated may hold only the
//    privileges on the allow-list below, and no SECURITY DEFINER function
//    may be executable by them.
// 3. The seed is applied twice (idempotency), then RLS, constraints and
//    triggers are exercised for two users.
//
// Usage: npm run db:verify
// This complements, but does not replace, `supabase db reset` on the real stack.
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";

const root = join(import.meta.dirname, "..");
const db = new PGlite({ extensions: { pgcrypto, btree_gist } });

let failures = 0;
const pass = (m) => console.log(`  PASS ${m}`);
const fail = (m) => { failures++; console.log(`  FAIL ${m}`); };
const check = (condition, okMessage, failMessage = okMessage) => (condition ? pass(okMessage) : fail(failMessage));

// --- Privilege allow-list (the intended end state) ----------------------------
// "PRIV" is a table-level privilege, "PRIV(column)" a column-level one.
const METER_COLUMNS = ["serial_number", "metering_mode", "multiplier", "installed_at", "removed_at"];
const BILL_COLUMNS = ["billing_month", "issue_date", "reading_date", "due_date", "units_billed", "amount_payable_paisa",
  "amount_after_due_date_paisa", "tariff_category_id", "field_sources"];
const cols = (priv, ...columns) => columns.map((c) => `${priv}(${c})`);
const ALLOWED = {
  providers: { anon: ["SELECT"], authenticated: ["SELECT"] },
  tariff_categories: { anon: ["SELECT"], authenticated: ["SELECT"] },
  profiles: { authenticated: ["SELECT", "UPDATE(full_name)", "UPDATE(phone)"] },
  electricity_connections: { authenticated: ["SELECT", "INSERT", "UPDATE", "DELETE"] },
  meters: {
    authenticated: [
      "SELECT",
      ...["connection_id", "user_id", ...METER_COLUMNS].map((c) => `INSERT(${c})`),
      ...METER_COLUMNS.map((c) => `UPDATE(${c})`),
    ],
  },
  // Phase 2. Readings and their values are append-only: no UPDATE or DELETE.
  meter_readings: {
    authenticated: ["SELECT", ...cols("INSERT", "id", "user_id", "connection_id", "meter_id", "read_at", "kind", "source", "status", "supersedes_id", "correction_reason", "notes")],
  },
  reading_register_values: {
    authenticated: ["SELECT", ...cols("INSERT", "reading_id", "user_id", "register", "value", "rolled_over", "dial_digits")],
  },
  bills: {
    authenticated: [
      "SELECT",
      "DELETE",
      ...cols("INSERT", "id", "user_id", "connection_id", ...BILL_COLUMNS, "entry_method"),
      ...cols("UPDATE", ...BILL_COLUMNS),
    ],
  },
  bill_register_readings: {
    authenticated: ["SELECT", "DELETE", ...cols("INSERT", "bill_id", "user_id", "register", "previous_reading", "current_reading")],
  },
  bill_line_items: {
    authenticated: ["SELECT", "DELETE", ...cols("INSERT", "bill_id", "user_id", "position", "type", "label", "amount_paisa")],
  },
  documents: {
    authenticated: [
      "SELECT",
      "DELETE",
      ...cols("INSERT", "id", "user_id", "connection_id", "kind", "mime_type", "byte_size", "storage_path", "bill_id", "reading_id"),
      ...cols("UPDATE", "bill_id", "reading_id"),
    ],
  },
  ocr_extractions: {
    authenticated: [
      "SELECT",
      ...cols("INSERT", "user_id", "bill_id", "document_id", "engine", "parser_id", "parser_tested_on_real_sample", "page_count", "duration_ms", "field_confidence", "reference_check"),
    ],
  },
  meter_setting_corrections: {
    authenticated: ["SELECT", ...cols("INSERT", "user_id", "connection_id", "meter_id", "setting", "new_value", "reason")],
  },
};
const CLIENT_ROLES = ["anon", "authenticated", "public"];

/** Current state of every public table: RLS flag and client-role privileges. */
async function inspectTables() {
  const { rows } = await db.query(`
    select c.relname as table_name, c.relrowsecurity as rls,
      coalesce((
        select json_agg(json_build_object(
          'role', case when x.grantee = 0 then 'public' else pg_get_userbyid(x.grantee) end,
          'priv', x.privilege_type))
        from aclexplode(c.relacl) x
      ), '[]'::json) as table_privs,
      coalesce((
        select json_agg(json_build_object(
          'role', case when x.grantee = 0 then 'public' else pg_get_userbyid(x.grantee) end,
          'priv', x.privilege_type || '(' || a.attname || ')'))
        from pg_attribute a, aclexplode(a.attacl) x
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attacl is not null
      ), '[]'::json) as column_privs
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
    order by 1`);
  return rows.map((r) => {
    const privileges = {};
    for (const { role, priv } of [...r.table_privs, ...r.column_privs]) {
      if (!CLIENT_ROLES.includes(role)) continue;
      (privileges[role] ??= new Set()).add(priv);
    }
    return { table: r.table_name, rls: r.rls, privileges };
  });
}

/** Problems that make any table or SECURITY DEFINER function reachable by clients. */
async function exposureProblems() {
  const problems = [];
  for (const { table, rls, privileges } of await inspectTables()) {
    if (!rls) problems.push(`${table}: row level security is disabled`);
    for (const [role, privs] of Object.entries(privileges)) {
      const allowed = new Set(ALLOWED[table]?.[role] ?? []);
      const extra = [...privs].filter((p) => !allowed.has(p));
      if (extra.length) problems.push(`${table}: ${role} holds ${extra.sort().join(", ")}`);
    }
  }
  const definer = await db.query(`
    select p.oid::regprocedure::text as fn,
      has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
      has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef`);
  for (const f of definer.rows) {
    if (f.anon || f.authenticated) problems.push(`SECURITY DEFINER ${f.fn} is executable by clients`);
  }
  return problems;
}

// --- Supabase stand-in, including default privileges ----------------------------
await db.exec(`
  create schema extensions;
  create schema auth;
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public, extensions to anon, authenticated, service_role;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  -- What Supabase does for objects created in public by the migration role:
  alter default privileges in schema public grant all on tables    to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

  -- Minimal stand-in for Supabase Storage (owned by Supabase in production).
  -- Only the bucket row, the policies and storage.foldername() can be checked
  -- here; the real Storage API must be tested on a Supabase project.
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean not null default false,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
    name text not null, owner uuid);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to anon, authenticated;
  grant select on storage.buckets to anon, authenticated;
  grant select, insert, update, delete on storage.objects to anon, authenticated; -- as on Supabase; policies decide
`);

// Self-test: under the emulated defaults a brand-new table IS exposed, so the
// per-migration checks below can actually detect a missing lock-down.
await db.exec(`create table public.exposure_self_test (id int)`);
const selfTest = await exposureProblems();
check(
  selfTest.some((p) => p.startsWith("exposure_self_test: row level security is disabled")) &&
    selfTest.some((p) => p.startsWith("exposure_self_test: anon holds")),
  "self-test: default privileges are emulated (a new table is exposed until locked down)",
  `self-test did not detect exposure: ${JSON.stringify(selfTest)}`,
);
await db.exec(`drop table public.exposure_self_test`);

// --- Migrations, one at a time, with an exposure check after each -----------------
const dir = join(root, "supabase", "migrations");
for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  try { await db.exec(readFileSync(join(dir, file), "utf8")); pass(`migration ${file}`); }
  catch (e) { fail(`migration ${file}: ${e.message}`); await db.close(); process.exit(1); }
  const problems = await exposureProblems();
  check(problems.length === 0, `after ${file}: no table or definer function exposed`, `after ${file}: ${problems.join("; ")}`);
}

// The final grants must be exactly the allow-list (not just a subset of it).
const finalState = await inspectTables();
for (const [table, roles] of Object.entries(ALLOWED)) {
  const actual = finalState.find((t) => t.table === table);
  for (const role of ["anon", "authenticated"]) {
    const want = [...(roles[role] ?? [])].sort().join(",");
    const got = [...(actual?.privileges[role] ?? [])].sort().join(",");
    check(want === got, `final privileges on ${table} for ${role} are exactly the allow-list`, `${table}/${role}: want [${want}] got [${got}]`);
  }
}

// --- Seed twice (idempotent) ---------------------------------------------------------
const seed = readFileSync(join(root, "supabase", "seed.sql"), "utf8");
await db.exec(seed); await db.exec(seed);
const counts = await db.query(`select (select count(*) from providers)::int p, (select count(*) from tariff_categories)::int c,
  (select count(*) from tariff_categories where code ~ 'TOU' or name ~* 'time of use')::int tou`);
check(counts.rows[0].p === 10 && counts.rows[0].c === 9, "seed is idempotent: 10 providers, 9 categories", `seed counts ${JSON.stringify(counts.rows[0])}`);
check(counts.rows[0].tou === 0, "no tariff category duplicates the time-of-use metering mode", "a TOU tariff category exists");

// --- Signup trigger creates profiles -------------------------------------------------
const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values
  ('${A}', 'a@test', '{"full_name":"User A"}'), ('${B}', 'b@test', '{}')`);
const profiles = await db.query(`select id, full_name from profiles order by id`);
check(profiles.rows.length === 2 && profiles.rows[0].full_name === "User A", "signup trigger creates profiles", "signup trigger");

/** Runs SQL in one transaction as a client role; deferred constraints are checked at commit. */
async function as(role, uid, sql) {
  await db.exec("begin");
  try {
    await db.exec(`set local role ${role}; select set_config('request.jwt.claim.sub', '${uid ?? ""}', true);`);
    const results = await db.exec(sql);
    await db.exec("commit");
    return results.at(-1)?.rows ?? [];
  } catch (e) {
    await db.exec("rollback").catch(() => undefined);
    throw e;
  }
}
const asUser = (uid, sql) => as("authenticated", uid, sql);
const expectError = async (label, fn, pattern) => {
  try { await fn(); fail(`${label} (no error)`); }
  catch (e) {
    const message = e.message.split("\n")[0];
    if (pattern && !pattern.test(message)) fail(`${label} -> unexpected error: ${message}`);
    else pass(`${label} -> ${message}`);
  }
};

// Valid protected values in the v1.<kid>.<iv>.<tag>.<ct> format.
const b64u = (n) => "A".repeat(n);
const CIPHERTEXT = `v1.k1.${b64u(16)}.${b64u(22)}.${b64u(20)}`;
const fingerprint = (seed) => seed.padEnd(43, "x").slice(0, 43);

const connectionSql = (id, uid, fp, { nick = "Home", ciphertext = CIPHERTEXT, fpLen } = {}) => `insert into electricity_connections
  (id, user_id, provider_id, tariff_category_id, nickname, reference_number_ciphertext, reference_number_fingerprint,
   reference_number_fingerprint_key_version, reference_number_last4, meter_type, sanctioned_load_kw)
  values ('${id}', '${uid}', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', '${nick}',
   '${ciphertext}', '${fpLen ? "x".repeat(fpLen) : fingerprint(fp)}', 'h1', '1234', 'single_phase', 5.5);`;
const meterSql = (connectionId, uid, extra = "") => `insert into meters (connection_id, user_id, metering_mode, multiplier${extra ? ", installed_at, removed_at" : ""})
  values ('${connectionId}', '${uid}', 'standard', 1${extra});`;
/** A connection is always created together with its first meter. */
const createConnection = (id, uid, fp, options) => connectionSql(id, uid, fp, options) + meterSql(id, uid);

// --- RLS + invariants: connections ----------------------------------------------------
const a1 = randomUUID();
await asUser(A, createConnection(a1, A, "fpA")); pass("owner can create a connection with its first meter (one transaction)");
await asUser(B, createConnection(randomUUID(), B, "fpB", { nick: "B home" }));
await expectError("a connection without an active meter is rejected at commit",
  () => asUser(A, connectionSql(randomUUID(), A, "fpNoMeter")), /must be created together with its active meter/);
const seenByA = await asUser(A, `select nickname from electricity_connections`);
check(seenByA.length === 1 && seenByA[0].nickname === "Home", "user A sees only own connections", `A sees ${JSON.stringify(seenByA)}`);
await expectError("cannot insert a connection for another user", () => asUser(A, createConnection(randomUUID(), B, "fpX")));
const upd = await asUser(B, `update electricity_connections set nickname = 'pwned' where id = '${a1}' returning id`);
check(upd.length === 0, "cannot update another user's connection", "cross-user update");
const del = await asUser(B, `delete from electricity_connections where id = '${a1}' returning id`);
check(del.length === 0, "cannot delete another user's connection", "cross-user delete");
await expectError("cannot transfer ownership via update", () => asUser(A, `update electricity_connections set user_id = '${B}' where id = '${a1}'`));
await expectError("duplicate reference fingerprint per user rejected", () => asUser(A, createConnection(randomUUID(), A, "fpA")));
await expectError("non-positive sanctioned load rejected", () => asUser(A, createConnection(randomUUID(), A, "fpZ").replace("5.5)", "0)")));
await expectError("blank nickname rejected", () => asUser(A, createConnection(randomUUID(), A, "fpY", { nick: "   " })));
const ok2 = await asUser(A, `update electricity_connections set status = 'inactive' where id = '${a1}' returning updated_at >= created_at as bumped`);
check(ok2[0]?.bumped === true, "owner can update; updated_at trigger ran", "owner update");

// --- Reference-number storage format --------------------------------------------------
for (const [label, ciphertext] of [
  ["plaintext in the ciphertext column", "v1.PLAINTEXT-0512345678901"],
  ["the old 4-part v1 payload", `v1.${b64u(16)}.${b64u(22)}.${b64u(20)}`],
  ["a truncated authentication tag", `v1.k1.${b64u(16)}.${b64u(6)}.${b64u(20)}`],
  ["an unknown payload version", `v2.k1.${b64u(16)}.${b64u(22)}.${b64u(20)}`],
]) {
  await expectError(`ciphertext CHECK rejects ${label}`, () => asUser(A, createConnection(randomUUID(), A, `fp-${label.length}`, { ciphertext })), /reference_ciphertext_format/);
}
await expectError("fingerprint CHECK rejects a value that is not 43 base64url chars",
  () => asUser(A, createConnection(randomUUID(), A, "", { fpLen: 64 })), /reference_fingerprint_format/);

// --- Meters ------------------------------------------------------------------------------
const meterOfA1 = (await asUser(A, `select id from meters where connection_id = '${a1}'`))[0]?.id;
check(Boolean(meterOfA1), "the first meter is stored with its connection", "first meter missing");
await expectError("only one active meter per connection", () => asUser(A, meterSql(a1, A)), /meters_one_active_per_connection/);
await asUser(A, `update meters set removed_at = '2026-06-30', installed_at = '2020-01-01' where id = '${meterOfA1}';` +
  meterSql(a1, A, `, '2026-06-30', null`));
const history = await asUser(A, `select count(*)::int n, count(*) filter (where removed_at is null)::int active from meters where connection_id = '${a1}'`);
check(history[0].n === 2 && history[0].active === 1, "meter replacement keeps history with exactly one active meter", `history ${JSON.stringify(history)}`);
await expectError("removed_at before installed_at rejected",
  () => asUser(A, `update meters set installed_at = '2026-07-01', removed_at = '2026-01-01' where id = '${meterOfA1}'`), /meters_removed_after_installed/);
await expectError("non-positive multiplier rejected",
  () => asUser(A, `update meters set multiplier = 0 where connection_id = '${a1}' and removed_at is null`), /meters_multiplier_positive/);
const b1 = (await asUser(B, `select id from electricity_connections`))[0].id;
// Past (removed) meters, so the one-active-meter index cannot be what rejects them.
const pastMeter = `, '2020-01-01', '2020-02-01'`;
await expectError("cannot attach a meter to another user's connection",
  () => asUser(A, meterSql(b1, A, pastMeter)), /meters_connection_owner_fk/);
await expectError("cannot create a meter owned by another user", () => asUser(A, meterSql(b1, B, pastMeter)), /row-level security/);
const meterSeenByB = await asUser(B, `select id from meters where connection_id = '${a1}'`);
check(meterSeenByB.length === 0, "user B cannot see user A's meters", "meter isolation");
const meterUpdByB = await asUser(B, `update meters set multiplier = 2 where connection_id = '${a1}' returning id`);
check(meterUpdByB.length === 0, "user B cannot update user A's meters", "meter cross update");
await expectError("cannot move a meter to another connection",
  () => asUser(A, `update meters set connection_id = '${b1}' where id = '${meterOfA1}'`), /permission denied/);
await expectError("cannot delete a meter directly (set removed_at instead)",
  () => asUser(A, `delete from meters where id = '${meterOfA1}'`), /permission denied/);
await expectError("cannot forge a meter's created_at",
  () => asUser(A, `insert into meters (connection_id, user_id, created_at) values ('${a1}', '${A}', '2000-01-01')`), /permission denied/);

// --- RLS: profiles + reference data -----------------------------------------------------
const pa = await asUser(A, `select id from profiles`);
check(pa.length === 1 && pa[0].id === A, "user sees only own profile", "profile isolation");
const pOwn = await asUser(A, `update profiles set full_name = 'Renamed', phone = '+92 300 1234567' where id = '${A}' returning full_name`);
check(pOwn[0]?.full_name === "Renamed", "owner can update full_name and phone", "owner profile update");
const pu = await asUser(A, `update profiles set full_name = 'x' where id = '${B}' returning id`);
check(pu.length === 0, "cannot update another profile", "profile cross update");
await expectError("cannot rewrite profiles.created_at", () => asUser(A, `update profiles set created_at = '2000-01-01' where id = '${A}'`), /permission denied/);
await expectError("cannot change profiles.id", () => asUser(A, `update profiles set id = '${B}' where id = '${A}'`), /permission denied/);
const ref = await asUser(A, `select count(*)::int n from providers`);
check(ref[0].n === 10, "authenticated can read providers", "provider read");
await expectError("authenticated cannot modify providers", () => asUser(A, `update providers set name = 'x'`), /permission denied/);
const anonProviders = await as("anon", null, `select count(*)::int n from providers`);
check(anonProviders[0].n === 10, "anon can read providers", "anon provider read");
for (const table of ["profiles", "electricity_connections", "meters"]) {
  await expectError(`anon cannot read ${table}`, () => as("anon", null, `select * from ${table}`), /permission denied/);
}

// =====================================================================================
// Phase 2: meter readings, setting corrections, replacement, bills, documents, OCR, storage
// =====================================================================================
const a2 = randomUUID();
await asUser(A, connectionSql(a2, A, "fpA2", { nick: "Readings" }) +
  `insert into meters (connection_id, user_id, metering_mode, multiplier, installed_at) values ('${a2}', '${A}', 'standard', 1, '2025-01-01');`);
const meterA2 = (await asUser(A, `select id from meters where connection_id = '${a2}'`))[0].id;
const meterB1 = (await asUser(B, `select id from meters where connection_id = '${b1}' and removed_at is null`))[0].id;

/** A reading and its register values in one transaction. */
const readingSql = (id, uid, connectionId, meterId, readAt, values, extra = {}) => {
  const columns = ["id", "user_id", "connection_id", "meter_id", "read_at", ...Object.keys(extra)];
  const vals = [id, uid, connectionId, meterId, readAt, ...Object.values(extra)].map((v) => (v === null ? "null" : `'${v}'`));
  const rows = values.map(([register, value, rolled = false, digits = null]) =>
    `('${id}', '${uid}', '${register}', ${value}, ${rolled}, ${digits ?? "null"})`);
  return `insert into meter_readings (${columns.join(", ")}) values (${vals.join(", ")});` +
    (rows.length ? `insert into reading_register_values (reading_id, user_id, register, value, rolled_over, dial_digits) values ${rows.join(", ")};` : "");
};
const r1 = randomUUID();
await asUser(A, readingSql(r1, A, a2, meterA2, "2026-01-05 10:00+05", [["total", 1000]]));
pass("owner can add a reading with its register values in one transaction");
await asUser(A, readingSql(randomUUID(), A, a2, meterA2, "2026-01-15 10:00+05", [["total", 1100]]));
await expectError("a reading without register values is rejected at commit",
  () => asUser(A, readingSql(randomUUID(), A, a2, meterA2, "2026-01-20 10:00+05", [])), /must have exactly the registers/);
await expectError("registers must match the metering mode (peak on a standard meter)",
  () => asUser(A, readingSql(randomUUID(), A, a2, meterA2, "2026-01-21 10:00+05", [["peak", 5]])), /must have exactly the registers/);
await expectError("register values cannot be appended to an existing reading",
  () => asUser(A, `insert into reading_register_values (reading_id, user_id, register, value) values ('${r1}', '${A}', 'peak', 1)`),
  /only be added together with their reading/);
await expectError("clients cannot update readings", () => asUser(A, `update meter_readings set notes = 'x' where id = '${r1}'`), /permission denied/);
await expectError("clients cannot delete readings", () => asUser(A, `delete from meter_readings where id = '${r1}'`), /permission denied/);
await expectError("clients cannot change register values",
  () => asUser(A, `update reading_register_values set value = 1 where reading_id = '${r1}'`), /permission denied/);
await expectError("even the table owner cannot update a reading", () => db.exec(`update meter_readings set notes = 'x' where id = '${r1}'`), /append-only/);
await expectError("even the table owner cannot delete a single reading", () => db.exec(`delete from meter_readings where id = '${r1}'`), /append-only/);
await expectError("future readings are rejected",
  () => asUser(A, readingSql(randomUUID(), A, a2, meterA2, new Date(Date.now() + 86_400_000).toISOString(), [["total", 1200]])), /future/);
await expectError("duplicate reading time on the same meter is rejected",
  () => asUser(A, readingSql(randomUUID(), A, a2, meterA2, "2026-01-05 10:00+05", [["total", 1001]])), /already has a reading/);
await expectError("readings before the meter was installed are rejected (Karachi date)",
  () => asUser(A, readingSql(randomUUID(), A, a2, meterA2, "2024-12-31 23:30+05", [["total", 1]])), /before the meter was installed/);
await asUser(A, readingSql(randomUUID(), A, a2, meterA2, "2025-01-01 00:30+05", [["total", 1]]));
pass("a reading just after Karachi midnight on the installation day is accepted");

const c1 = randomUUID();
await asUser(A, readingSql(c1, A, a2, meterA2, "2026-01-05 10:00+05", [["total", 1010]],
  { source: "correction", supersedes_id: r1, correction_reason: "Typo in the original reading" }));
const hist = await asUser(A, `select count(*)::int n from meter_readings where meter_id = '${meterA2}'`);
check(hist[0].n === 4, "a correction supersedes the original, which stays in history", `history ${JSON.stringify(hist)}`);
await expectError("a reading can only be superseded once",
  () => asUser(A, readingSql(randomUUID(), A, a2, meterA2, "2026-01-06 10:00+05", [["total", 1020]],
    { source: "correction", supersedes_id: r1, correction_reason: "again" })), /meter_readings_supersedes_once/);
await expectError("a correction needs a reason",
  () => asUser(A, readingSql(randomUUID(), A, a2, meterA2, "2026-01-05 10:00+05", [["total", 1020]],
    { source: "correction", supersedes_id: c1 })), /meter_readings_correction_shape/);
await expectError("cannot add a reading to another user's meter",
  () => asUser(A, readingSql(randomUUID(), A, a2, meterB1, "2026-02-01 10:00+05", [["total", 1]])), /meter_readings_meter_fk/);
await expectError("cannot add a reading for another user",
  () => asUser(A, readingSql(randomUUID(), B, b1, meterB1, "2026-02-01 10:00+05", [["total", 1]])), /row-level security/);
const readingsSeenByB = await asUser(B, `select id from meter_readings where connection_id = '${a2}'`);
const valuesSeenByB = await asUser(B, `select reading_id from reading_register_values where user_id = '${A}'`);
check(readingsSeenByB.length === 0 && valuesSeenByB.length === 0, "user B cannot see user A's readings or values", "reading isolation");

// Metering settings are locked once readings exist; corrections are recorded.
await expectError("multiplier is locked once the meter has readings",
  () => asUser(A, `update meters set multiplier = 2 where id = '${meterA2}'`), /locked once a meter has readings/);
await expectError("metering mode is locked once the meter has readings",
  () => asUser(A, `update meters set metering_mode = 'time_of_use' where id = '${meterA2}'`), /locked once a meter has readings/);
const serialOk = await asUser(A, `update meters set serial_number = 'SN-1' where id = '${meterA2}' returning id`);
check(serialOk.length === 1, "other meter fields stay editable", "serial update");
await asUser(A, `insert into meter_setting_corrections (user_id, connection_id, meter_id, setting, new_value, reason)
  values ('${A}', '${a2}', '${meterA2}', 'multiplier', '2', 'Multiplier was entered wrongly')`);
const corrected = await asUser(A, `select m.multiplier::text mult, c.old_value, c.new_value from meters m
  join meter_setting_corrections c on c.meter_id = m.id where m.id = '${meterA2}'`);
check(corrected[0]?.mult === "2.0000" && corrected[0]?.old_value === "1.0000" && corrected[0]?.new_value === "2",
  "a recorded correction updates the meter and keeps the old and new value", `correction ${JSON.stringify(corrected)}`);
await expectError("a correction to the same value is rejected",
  () => asUser(A, `insert into meter_setting_corrections (user_id, connection_id, meter_id, setting, new_value, reason)
    values ('${A}', '${a2}', '${meterA2}', 'multiplier', '2.0000', 'no change')`), /same as the current value/);
await expectError("clients cannot forge the old value of a correction",
  () => asUser(A, `insert into meter_setting_corrections (user_id, connection_id, meter_id, setting, old_value, new_value, reason)
    values ('${A}', '${a2}', '${meterA2}', 'multiplier', '9', '3', 'forged')`), /permission denied/);
await expectError("corrections are append-only",
  () => asUser(A, `update meter_setting_corrections set reason = 'x'`), /permission denied/);
await expectError("cannot correct another user's meter",
  () => asUser(A, `insert into meter_setting_corrections (user_id, connection_id, meter_id, setting, new_value, reason)
    values ('${A}', '${a2}', '${meterB1}', 'multiplier', '3', 'not mine')`), /meter not found/);

// Atomic meter replacement.
const replaceSql = (closing, opening = `[{"register":"peak","value":"0"},{"register":"off_peak","value":"0"}]`) =>
  `select public.replace_meter('${a2}', '${meterA2}', '2026-02-01 09:00+05', '${closing}', '2026-02-01',
    'NEW-TOU-1', 'time_of_use', 1, '2026-02-01 10:00+05', '${opening}', 'Meter changed by the provider') as id`;
await expectError("a failed replacement changes nothing (wrong closing registers)",
  () => asUser(A, replaceSql(`[{"register":"peak","value":"1200"}]`)), /must have exactly the registers/);
const afterFailed = await asUser(A, `select count(*)::int meters, count(*) filter (where removed_at is null and id = '${meterA2}')::int old_active
  from meters where connection_id = '${a2}'`);
check(afterFailed[0].meters === 1 && afterFailed[0].old_active === 1, "after a failed replacement the old meter is still the active one", JSON.stringify(afterFailed));
const replaced = await asUser(A, replaceSql(`[{"register":"total","value":"1200"}]`));
const meterState = await asUser(A, `select id, removed_at::text, metering_mode::text from meters where connection_id = '${a2}' order by created_at`);
const replacementReadings = await asUser(A, `select kind::text from meter_readings where connection_id = '${a2}' and source = 'meter_replacement' order by read_at`);
check(meterState.length === 2 && meterState[0].removed_at === "2026-02-01" && meterState[1].id === replaced[0].id &&
  meterState[1].metering_mode === "time_of_use" && replacementReadings.map((r) => r.kind).join() === "closing,opening",
  "replace_meter closes the old meter, saves the final and opening readings and starts the new meter in one call",
  `replacement ${JSON.stringify({ meterState, replacementReadings })}`);
await expectError("anon cannot call replace_meter", () => as("anon", null, replaceSql("[]")), /permission denied/);
await expectError("cannot replace another user's meter",
  () => asUser(B, replaceSql(`[{"register":"total","value":"1300"}]`)), /row-level security|not the active meter|violates/);

// Bills.
const bill1 = randomUUID();
const billSql = (id, uid, connectionId, month, extra = "") => `insert into bills (id, user_id, connection_id, billing_month, amount_payable_paisa, field_sources)
  values ('${id}', '${uid}', '${connectionId}', '${month}', 1642150, ${extra || `'{"amountPayable":"extracted"}'`});`;
await asUser(A, billSql(bill1, A, a2, "2026-01-01") +
  `insert into bill_register_readings (bill_id, user_id, register, previous_reading, current_reading) values ('${bill1}', '${A}', 'total', 10250, 10560);
   insert into bill_line_items (bill_id, user_id, position, type, label, amount_paisa) values
     ('${bill1}', '${A}', 0, 'energy', 'Cost of electricity', 1240000), ('${bill1}', '${A}', 1, 'credit', 'Relief', -5000);`);
pass("owner can add a bill with register readings and line items");
await expectError("one bill per connection and month", () => asUser(A, billSql(randomUUID(), A, a2, "2026-01-01")), /bills_connection_month_unique/);
await expectError("billing month must be the first day", () => asUser(A, billSql(randomUUID(), A, a2, "2026-02-15")), /bills_billing_month_first_day/);
await expectError("field sources accept only extracted/corrected/manual",
  () => asUser(A, billSql(randomUUID(), A, a2, "2026-03-01", `'{"amountPayable":"REFERENCE 0711234"}'`)), /bills_field_sources_shape/);
await expectError("field sources cannot hold large text",
  () => asUser(A, billSql(randomUUID(), A, a2, "2026-03-01", `'{"x${"y".repeat(1100)}":"manual"}'`)), /bills_field_sources_shape/);
await expectError("cannot add a bill to another user's connection", () => asUser(A, billSql(randomUUID(), A, b1, "2026-01-01")), /bills_connection_owner_fk/);
await expectError("cannot add line items to another user's bill",
  () => asUser(B, `insert into bill_line_items (bill_id, user_id, position, type, label, amount_paisa) values ('${bill1}', '${B}', 5, 'other', 'x', 1)`),
  /bill_line_items_bill_fk/);
const billSeenByB = await asUser(B, `select id from bills union all select bill_id from bill_line_items union all select bill_id from bill_register_readings`);
check(billSeenByB.length === 0, "user B cannot see user A's bills, line items or bill readings", "bill isolation");
const billUpdByB = await asUser(B, `update bills set amount_payable_paisa = 1 where id = '${bill1}' returning id`);
const billDelByB = await asUser(B, `delete from bills where id = '${bill1}' returning id`);
check(billUpdByB.length === 0 && billDelByB.length === 0, "user B cannot update or delete user A's bill", "bill cross write");
await expectError("cannot move a bill to another connection", () => asUser(A, `update bills set connection_id = '${a1}' where id = '${bill1}'`), /permission denied/);

// Documents.
const docSql = (id, uid, connectionId, { kind = "bill", folder = uid, bill = null, reading = null, mime = "application/pdf" } = {}) =>
  `insert into documents (id, user_id, connection_id, kind, mime_type, byte_size, storage_path, bill_id, reading_id)
   values ('${id}', '${uid}', '${connectionId}', '${kind}', '${mime}', 1024, '${folder}/${id}.${mime === "application/pdf" ? "pdf" : "jpg"}',
   ${bill ? `'${bill}'` : "null"}, ${reading ? `'${reading}'` : "null"});`;
const doc1 = randomUUID();
await asUser(A, docSql(doc1, A, a2, { bill: bill1 }));
pass("owner can add a document attached to own bill");
await expectError("document files must live in the owner's folder", () => asUser(A, docSql(randomUUID(), A, a2, { folder: B })), /documents_storage_path_owner/);
const bBill = randomUUID();
await asUser(B, billSql(bBill, B, b1, "2026-01-01"));
await expectError("cannot attach a document to another user's bill", () => asUser(A, docSql(randomUUID(), A, a2, { bill: bBill })), /documents_bill_fk/);
await expectError("cannot attach a photo to a reading of another connection",
  () => asUser(A, docSql(randomUUID(), A, a1, { kind: "meter_photo", reading: r1, mime: "image/jpeg" })), /documents_reading_fk/);
await expectError("a meter photo cannot be a PDF",
  () => asUser(A, docSql(randomUUID(), A, a2, { kind: "meter_photo", reading: r1 })), /documents_photo_is_image/);
const bill2 = randomUUID();
await asUser(A, billSql(bill2, A, a2, "2026-02-01"));
await expectError("a document cannot be moved to another bill", () => asUser(A, `update documents set bill_id = '${bill2}' where id = '${doc1}'`), /cannot be moved/);
const docSeenByB = await asUser(B, `select id from documents`);
check(docSeenByB.length === 0, "user B cannot see user A's documents", "document isolation");

// OCR extraction metadata.
const ocrSql = (uid, bill, confidence = `'{"amountPayable":0.92}'`) => `insert into ocr_extractions
  (user_id, bill_id, document_id, engine, parser_id, page_count, field_confidence, reference_check)
  values ('${uid}', '${bill}', '${doc1}', 'tesseract', 'generic', 1, ${confidence}, 'match');`;
await asUser(A, ocrSql(A, bill1));
pass("owner can record OCR extraction metadata");
await expectError("OCR metadata cannot hold text (only confidence numbers)",
  () => asUser(A, ocrSql(A, bill2, `'{"raw":"REFERENCE NO 07 11234 1234567"}'`)), /ocr_extractions_field_confidence_shape/);
await expectError("cannot record OCR metadata for another user's bill", () => asUser(B, ocrSql(B, bill2)), /ocr_extractions_bill_fk/);
const ocrColumns = await db.query(`select column_name from information_schema.columns where table_schema = 'public'
  and column_name ~* '(raw|ocr)_?text|full_text|content'`);
check(ocrColumns.rows.length === 0, "no column stores raw OCR text", `columns ${JSON.stringify(ocrColumns.rows)}`);

// Deleting a bill removes its line items, bill readings, documents and OCR metadata.
await asUser(A, `delete from bills where id = '${bill1}'`);
const billLeft = await asUser(A, `select (select count(*) from bill_line_items where bill_id = '${bill1}')::int li,
  (select count(*) from bill_register_readings where bill_id = '${bill1}')::int br,
  (select count(*) from documents where id = '${doc1}')::int d, (select count(*) from ocr_extractions where bill_id = '${bill1}')::int o`);
check(Object.values(billLeft[0]).every((n) => n === 0), "deleting a bill cascades to its line items, readings, documents and OCR metadata", JSON.stringify(billLeft));

// Storage bucket and policies (stand-in; see migration 0012).
const bucket = await db.query(`select public, file_size_limit from storage.buckets where id = 'bijliwise-documents'`);
check(bucket.rows[0]?.public === false && Number(bucket.rows[0]?.file_size_limit) === 10485760, "documents bucket is private with a 10 MB limit", JSON.stringify(bucket.rows));
await db.exec(`insert into storage.objects (bucket_id, name) values ('bijliwise-documents', '${A}/${randomUUID()}.pdf'), ('bijliwise-documents', '${B}/${randomUUID()}.pdf')`);
const objectsSeenByA = await asUser(A, `select name from storage.objects`);
check(objectsSeenByA.length === 1 && objectsSeenByA[0].name.startsWith(`${A}/`), "users see only storage objects in their own folder", JSON.stringify(objectsSeenByA));
await expectError("clients cannot upload directly to storage (server route only)",
  () => asUser(A, `insert into storage.objects (bucket_id, name) values ('bijliwise-documents', '${A}/x.pdf')`), /row-level security/);
const objectDelByA = await asUser(A, `delete from storage.objects where name like '${B}/%' returning name`);
check(objectDelByA.length === 0, "users cannot delete another user's storage objects", "storage cross delete");
const objectsSeenByAnon = await as("anon", null, `select name from storage.objects`);
check(objectsSeenByAnon.length === 0, "anon sees no storage objects", JSON.stringify(objectsSeenByAnon));

// Deleting a connection removes its append-only readings too (cascade is allowed).
await asUser(A, `delete from electricity_connections where id = '${a2}'`);
const connLeft = await db.query(`select (select count(*) from meter_readings where connection_id = '${a2}')::int r,
  (select count(*) from meter_setting_corrections where connection_id = '${a2}')::int c,
  (select count(*) from bills where connection_id = '${a2}')::int b`);
check(Object.values(connLeft.rows[0]).every((n) => n === 0), "deleting a connection cascades through readings, corrections and bills", JSON.stringify(connLeft.rows[0]));

// Data for the account-deletion cascade below.
const a3 = randomUUID();
await asUser(A, connectionSql(a3, A, "fpA3", { nick: "Cascade" }) + meterSql(a3, A));
const meterA3 = (await asUser(A, `select id from meters where connection_id = '${a3}'`))[0].id;
await asUser(A, readingSql(randomUUID(), A, a3, meterA3, "2026-03-01 10:00+05", [["total", 5]]) + billSql(randomUUID(), A, a3, "2026-03-01"));

// --- Cascade on account deletion ------------------------------------------------------------
await db.exec(`delete from auth.users where id = '${A}'`);
const left = await db.query(`select (select count(*) from profiles where id = '${A}')::int p,
  (select count(*) from electricity_connections where user_id = '${A}')::int c,
  (select count(*) from meters where user_id = '${A}')::int m,
  (select count(*) from meter_readings where user_id = '${A}')::int r,
  (select count(*) from reading_register_values where user_id = '${A}')::int v,
  (select count(*) from bills where user_id = '${A}')::int b`);
check(Object.values(left.rows[0]).every((n) => n === 0),
  "deleting auth user cascades to profile, connections, meters, readings and bills", `cascade ${JSON.stringify(left.rows[0])}`);

console.log(failures === 0 ? "\nALL SQL CHECKS PASSED" : `\n${failures} SQL CHECK(S) FAILED`);
await db.close();
process.exitCode = failures === 0 ? 0 : 1;
