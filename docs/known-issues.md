# Known issues and deferred items

These findings come from the Phase 1 security and architecture audit. They were deliberately
**not** fixed in the Phase 1 corrections. Each one has a target phase. The corrected items (C1,
I1, I2, I4, I5, I7, M1, M4, M7 and part of I6) are covered by regression tests and described in
[database.md](database.md) and [security.md](security.md).

## Deferred to Phase 5 (Supabase Auth and the Supabase adapter)

| Id | Issue | Plan |
|---|---|---|
| I3 | **No server-side session revocation (mock auth).** Signing out deletes the cookie, but a copied token stays valid until it expires (7 days). Tokens carry no random id (jti), so two tokens for the same user in the same second are identical. | Replaced by Supabase Auth sessions (refresh-token revocation) in Phase 5. Acceptable meanwhile because the mock adapter is refused in production. |
| M2 | Session cookie has no `__Host-` prefix. | Revisit with the Supabase Auth cookie configuration. |
| M3 | No rate limiting or lockout on sign-in. | Supabase Auth rate limits, plus app-level limits on server actions. |
| I6 (rest) | **Clients can write `electricity_connections` directly** through the API, so an owner could store a value that bypasses the app's encryption (the stricter CHECK now rejects plaintext and malformed payloads, but cannot prove a payload is genuine). | Remove INSERT/UPDATE on `electricity_connections` (and `meters`) from `authenticated`; route writes through the server or a single RPC, which also creates the first meter in the same transaction. |

Already done for I6: `profiles` UPDATE is limited to `full_name` and `phone`; `meters` INSERT and
UPDATE are column-limited; the ciphertext and fingerprint CHECKs are exact.

## Other remaining minor items (unscheduled)

| Id | Issue |
|---|---|
| M5 | The mock database validates only the shape of the file (arrays present, schema version), not each record. |
| M6 | `npm run setup:env` sets mode 0600 on `.env.local`, but on Windows that does not restrict ACLs. |
| M8 | `supabase/config.toml` and `supabase db push --include-seed` have not been validated with the Supabase CLI. |
| M9 | If the signup trigger fails, a user has no profile and the app offers no way to create one. |
| M10 | Fingerprint plus last four characters would allow brute-forcing a reference number (about 10¹⁰ guesses) if the hash key leaked. The hash key must be protected as strictly as the encryption key. |
| M11 | Demo credentials are shown whenever the mock adapter is active. This is intended for development; production refuses the mock adapter. |
| M12 | E2E tests run on the public development keys, because the Playwright web server sets no secrets. |
| Meters | Meter installation ranges may overlap when dates are missing (`installed_at` is nullable). Add an exclusion constraint once readings depend on dates. |
| Meters | The connection form corrects the active meter in place. Once readings exist, changing a meter's metering mode should be blocked in favour of a "replace meter" flow. |

## Needs a real Supabase environment to confirm

PGlite (`npm run db:verify`) emulates Supabase's roles, `auth.uid()` and default privileges, but
cannot prove the following:

- `supabase db reset` / `db push` on a fresh project, including `--include-seed`.
- Supabase's actual default privileges (the emulation follows the documented defaults).
- `auth.uid()` resolved from a real JWT (`request.jwt.claims`) through PostgREST.
- `handle_new_user` firing on a real `auth.users` insert during signup.
- That the keys in `supabase/config.toml` are valid.
- That `pgcrypto` and `btree_gist` install into the `extensions` schema.
- That the deferred constraint trigger (connection requires an active meter) works through the
  Phase 5 RPC.
- Storage bucket policies (future phases).
