#!/usr/bin/env node
// Verifies supabase/migrations + supabase/seed.sql against a real PostgreSQL
// engine (PGlite, PostgreSQL compiled to WASM) — no Docker or Supabase account
// needed. A minimal stand-in for Supabase's `auth` schema and roles is created
// first, then every migration is applied in order, the seed is applied twice
// (idempotency) and Row Level Security is exercised for two users.
//
// Usage: npm run db:verify
// This complements, but does not replace, `supabase db reset` on the real stack.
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

// --- Supabase stand-in ------------------------------------------------------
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
`);

// --- Migrations, in order ---------------------------------------------------
const dir = join(root, "supabase", "migrations");
for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  try { await db.exec(readFileSync(join(dir, file), "utf8")); pass(`migration ${file}`); }
  catch (e) { fail(`migration ${file}: ${e.message}`); await db.close(); process.exit(1); }
}

// --- Seed twice (idempotent) ---------------------------------------------------
const seed = readFileSync(join(root, "supabase", "seed.sql"), "utf8");
await db.exec(seed); await db.exec(seed);
const counts = await db.query(`select (select count(*) from providers)::int p, (select count(*) from tariff_categories)::int c`);
check(counts.rows[0].p === 10 && counts.rows[0].c === 10, "seed is idempotent: 10 providers, 10 categories", `seed counts ${JSON.stringify(counts.rows[0])}`);

// --- Signup trigger creates profiles ------------------------------------------
const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values
  ('${A}', 'a@test', '{"full_name":"User A"}'), ('${B}', 'b@test', '{}')`);
const profiles = await db.query(`select id, full_name from profiles order by id`);
check(profiles.rows.length === 2 && profiles.rows[0].full_name === "User A", "signup trigger creates profiles", "signup trigger");

const asUser = async (uid, sql) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await db.query(sql); } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); }
};
const expectError = async (label, fn) => { try { await fn(); fail(`${label} (no error)`); } catch (e) { pass(`${label} -> ${e.message.split("\n")[0]}`); } };

const conn = (uid, fp, nick = "Home") => `insert into electricity_connections
  (user_id, provider_id, tariff_category_id, nickname, reference_number_ciphertext, reference_number_fingerprint, reference_number_last4, meter_type, sanctioned_load_kw)
  values ('${uid}', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', '${nick}', 'v1.iv.tag.ct', '${fp.padEnd(43, "x")}', '1234', 'single_phase', 5.5) returning id`;

// --- RLS: connections -------------------------------------------------------------
const a1 = (await asUser(A, conn(A, "fpA"))).rows[0].id; pass("owner can insert own connection");
await asUser(B, conn(B, "fpB", "B home"));
const seenByA = await asUser(A, `select nickname from electricity_connections`);
check(seenByA.rows.length === 1 && seenByA.rows[0].nickname === "Home", "user A sees only own connections", `A sees ${JSON.stringify(seenByA.rows)}`);
await expectError("cannot insert a connection for another user", () => asUser(A, conn(B, "fpX")));
const upd = await asUser(B, `update electricity_connections set nickname = 'pwned' where id = '${a1}' returning id`);
check(upd.rows.length === 0, "cannot update another user's connection", "cross-user update");
const del = await asUser(B, `delete from electricity_connections where id = '${a1}' returning id`);
check(del.rows.length === 0, "cannot delete another user's connection", "cross-user delete");
await expectError("cannot transfer ownership via update", () => asUser(A, `update electricity_connections set user_id = '${B}' where id = '${a1}'`));
await expectError("duplicate reference fingerprint per user rejected", () => asUser(A, conn(A, "fpA")));
await expectError("non-positive sanctioned load rejected", () => asUser(A, conn(A, "fpZ").replace("5.5)", "0)")));
await expectError("blank nickname rejected", () => asUser(A, conn(A, "fpY", "   ")));
const ok2 = await asUser(A, `update electricity_connections set status = 'inactive' where id = '${a1}' returning updated_at > created_at as bumped`);
check(ok2.rows[0]?.bumped !== undefined, "owner can update; updated_at trigger ran", "owner update");

// --- RLS: profiles + reference data ------------------------------------------------
const pa = await asUser(A, `select id from profiles`);
check(pa.rows.length === 1 && pa.rows[0].id === A, "user sees only own profile", "profile isolation");
const pu = await asUser(A, `update profiles set full_name = 'x' where id = '${B}' returning id`);
check(pu.rows.length === 0, "cannot update another profile", "profile cross update");
const ref = await asUser(A, `select count(*)::int n from providers`);
check(ref.rows[0].n === 10, "authenticated can read providers", "provider read");
await expectError("authenticated cannot modify providers", () => asUser(A, `update providers set name = 'x'`));
await db.exec(`set role anon`);
const anonConn = await db.query(`select count(*)::int n from providers`);
check(anonConn.rows[0].n === 10, "anon can read providers", "anon provider read");
await expectError("anon cannot read connections", () => db.query(`select * from electricity_connections`));
await db.exec(`reset role`);

// --- Cascade on account deletion ------------------------------------------------
await db.exec(`delete from auth.users where id = '${A}'`);
const left = await db.query(`select (select count(*) from profiles where id = '${A}')::int p, (select count(*) from electricity_connections where user_id = '${A}')::int c`);
check(left.rows[0].p === 0 && left.rows[0].c === 0, "deleting auth user cascades to profile and connections", "cascade");

console.log(failures === 0 ? "\nALL SQL CHECKS PASSED" : `\n${failures} SQL CHECK(S) FAILED`);
await db.close();
process.exitCode = failures === 0 ? 0 : 1;
