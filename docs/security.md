# BijliWise security notes

This page covers how secrets are configured and validated, how consumer reference numbers are
protected, and how to rotate keys. Deferred items are listed in [known-issues.md](known-issues.md).

## Secrets and configuration

All settings are validated **once, at server startup**, by `src/instrumentation.ts` →
`src/server/register-node.ts` → `src/server/startup.ts` (`parseServerEnv` in
`src/config/env.ts`). Every problem is listed at once, and secret values are never printed.

| Environment | Invalid configuration |
|---|---|
| production (`next start`) | Logs the problems and **exits the process** before any request is served |
| development | Throws, so the error appears in the terminal and the error overlay |
| `next build` | Not checked: runtime secrets are not needed to build |

Rules:

- **Required in production:** `SESSION_SECRET`, `REFERENCE_NUMBER_ENCRYPTION_KEYS`,
  `REFERENCE_NUMBER_HASH_KEYS`. Template placeholders (`replace-with-…`) count as missing.
- **Keys:** each must be exactly 32 bytes in **canonical standard base64** (44 characters ending
  in `=`). base64url, missing padding, whitespace and non-canonical encodings are rejected.
- **Trivial keys are rejected**:
  - fewer than 16 distinct bytes (for example all zeros);
  - a constant-step sequence (0, 1, 2, …);
  - a built-in development key.
- **Separation:** every encryption key must differ from every hash key. Keys within a keyring must
  differ, and the session secret must not reuse a key.
- **Session secret:** at least 32 characters and not repetitive.
- **Adapters:**
  - `DATA_ADAPTER=supabase` is refused until Phase 5.
  - `DATA_ADAPTER=mock` is refused in production unless `ALLOW_MOCK_ADAPTER_IN_PRODUCTION=true`.
  - **That override exists only for testing a production build on your own machine. Never set
    it on a deployment.** It would enable demo sign-in and keep data in a local file. When it is
    set, a warning is logged at startup.
- **Legacy names:** `REFERENCE_NUMBER_ENCRYPTION_KEY` and `REFERENCE_NUMBER_HASH_KEY` (single
  keys) are refused rather than silently ignored.

### Development keys

When a secret is **missing** outside production, the app falls back to development keys derived
from a fixed string (`developmentKey()` in `src/config/env.ts`) and logs a warning. **These keys
are public**: anyone with the source can compute them. They are for local demo data only.

- `npm run setup:env` generates private keys for your machine in `.env.local`. It refuses to
  overwrite an existing file unless you pass `--force`, which backs up the old file first.
- **Development keys must never be reused elsewhere.** That covers both the built-in fallbacks
  and the keys in your `.env.local`. Never copy them to CI, preview, staging or production.
  Generate separate secrets for every environment. Production rejects the built-in keys outright.

## Consumer reference numbers

The plaintext number never reaches storage, logs or the browser. Storage (mock JSON and SQL
alike) keeps:

| Field | Content |
|---|---|
| `reference_number_ciphertext` | `v1.<kid>.<iv>.<tag>.<ciphertext>`, base64url parts |
| `reference_number_fingerprint` | HMAC-SHA256 of the normalized number, base64url (43 chars) |
| `reference_number_fingerprint_key_version` | id of the HMAC key that produced the fingerprint |
| `reference_number_last4` | last four characters, for `•••• •••• XXXX` display |

Encryption (`src/lib/security/reference-number-protector.ts`):

- AES-256-GCM, with a random 96-bit IV for every value.
- **128-bit authentication tag, enforced on decrypt.** `authTagLength: 16` is set, and a tag of
  any other length is rejected before decryption.
- `kid` names the key in the encryption keyring, so older values stay readable after rotation.
- **Additional authenticated data:** `bijliwise:reference-number:v1:<userId>:<connectionId>`.
  A ciphertext copied to another row or another user fails authentication. The service
  therefore chooses the connection id *before* inserting.
- The SQL `CHECK` on `reference_number_ciphertext` accepts only this format, with exact IV and
  tag lengths. Plaintext and the old 4-part payload are rejected.

Duplicate detection compares fingerprints for the same user. The fingerprint uses the *active*
hash key, so a fingerprint made with another key never matches (see rotation below).

### Key rotation procedure

There is no re-encryption job yet; it will be built before real user data exists (Phase 5).
Until then, rotate as follows.

**Encryption key** (old values stay readable throughout):

1. Generate a key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
2. Add it to the keyring under a new id, and keep the old key:
   `REFERENCE_NUMBER_ENCRYPTION_KEYS=k20261223:<old>,k20270601:<new>`.
3. Set `REFERENCE_NUMBER_ENCRYPTION_ACTIVE_KEY_ID=k20270601` and restart. New values use the new
   key; existing values still decrypt with the old one.
4. When the re-encryption job exists, run it, so that every row decrypts with its old `kid` and
   is re-encrypted with the active key. Only then remove the old key from the keyring.
   Removing a key that is still in use makes those values unreadable.

**Hash (fingerprint) key** (duplicate detection must not break):

1. Add the new key to `REFERENCE_NUMBER_HASH_KEYS` but **keep the old key active**.
2. Re-fingerprint every row with the new key: decrypt, normalize, HMAC, then store the
   fingerprint together with the new key id in `reference_number_fingerprint_key_version`.
   This needs the re-encryption job's tooling.
3. Switch `REFERENCE_NUMBER_HASH_ACTIVE_KEY_ID` to the new key, then remove the old key.

Switching the active hash key *without* step 2 means new numbers are no longer recognized as
duplicates of older rows. Rows whose `fingerprint_key_version` is not the active key show how far
the backfill has progressed.

**Local development:** simply run `npm run setup:env -- --force` and `npm run mock:reset`, because
demo data is disposable.

## Sessions (mock adapter)

Phase 1 sessions are stateless, HMAC-signed cookies (HttpOnly, SameSite=Lax, Secure in
production). Signing out deletes the cookie but **does not revoke the token on the server**. This
is acceptable only because the mock adapter is development-only and refused in production.
Server-side revocation arrives with Supabase Auth in Phase 5 (see [known-issues.md](known-issues.md)).
