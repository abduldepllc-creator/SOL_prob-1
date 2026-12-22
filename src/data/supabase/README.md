# Supabase adapter (Phase 5)

This folder will contain the Supabase implementation of the interfaces in
`src/data/repositories/`. It is intentionally empty in Phase 1.

Plan:

- `@supabase/ssr` server client (cookies) for repositories; the browser client only for auth UI.
- `SupabaseAuthRepository` delegates to Supabase Auth; `proxy.ts` refreshes the session.
- Row ↔ domain mapping (`snake_case` columns ↔ `camelCase` types); `numeric` columns stay strings.
- Postgres errors mapped to `Result` codes: `23505` → `CONFLICT`, `23503` → `VALIDATION`,
  no row / invalid uuid → `NOT_FOUND`.
- Types generated with `supabase gen types typescript`.
- The service-role client lives in a `server-only` module and is used only for admin tasks
  (e.g. account deletion).
- Enable with `DATA_ADAPTER=supabase` by adding a `case` in `src/data/index.ts`; the same
  repository test suite should run against both adapters.
