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

// --- Cascade on account deletion ------------------------------------------------------------
await db.exec(`delete from auth.users where id = '${A}'`);
const left = await db.query(`select (select count(*) from profiles where id = '${A}')::int p,
  (select count(*) from electricity_connections where user_id = '${A}')::int c,
  (select count(*) from meters where user_id = '${A}')::int m`);
check(left.rows[0].p === 0 && left.rows[0].c === 0 && left.rows[0].m === 0,
  "deleting auth user cascades to profile, connections and meters", `cascade ${JSON.stringify(left.rows[0])}`);

console.log(failures === 0 ? "\nALL SQL CHECKS PASSED" : `\n${failures} SQL CHECK(S) FAILED`);
await db.close();
process.exitCode = failures === 0 ? 0 : 1;
