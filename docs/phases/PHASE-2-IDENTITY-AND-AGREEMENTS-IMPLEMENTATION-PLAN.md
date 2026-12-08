# Phase 2 — Identity and Agreements: Implementation Plan

**Status:** Planning only. No runtime code, migrations, configuration, or deployment changes are made by this document.
**OD-01 alignment (8 December 2026):** the owner-approved V1 lifecycle and signing model is recorded in `docs/OWNER-DECISION-REGISTER.md` OD-01: both parties accept the same immutable version → **client** funds → **freelancer** submits → **client** separately signs approval → **freelancer** separately signs release/claim. This plan is updated only where OD-01 makes a requirement explicit; the Trustless Work role mapping remains subject to Testnet verification.
**Branch:** `workspace` (working tree includes the completed TASK A1 Phase 1 corrections, uncommitted at time of writing).
**Scope:** Privy‑DID‑canonical identity, verified‑email associations, recipient resolution, secure email invitations, immutable agreement versions, and separate per‑party acceptance records.
**Out of scope:** Trustless Work escrow execution (funding/approval/release/refund remain 501 stubs until the separate Testnet proof in `plan2.md` §6 passes), waitlist (explicitly **deferred by the product owner** — not MVP scope), in‑app chat, usernames/public directory, email/password authentication, marketplace, mainnet.

> Naming note: this document is “Phase 2” per the current task series. It corresponds to **§7 (Phase 3)** of `plan2.md`.

---

## 1. Current‑state findings (verified in source)

### 1.1 Two runtime paths that must stay behaviourally identical

| Concern | Local Express path | Cloudflare Worker path |
|---|---|---|
| Entry | `server.ts` → `createApiModule()` in `backend/src/index.ts`, Vite middleware in dev | `backend/src/worker/index.ts` → `createWorkerApiHandler()` in `backend/src/worker/app.ts` |
| Composition | `backend/src/index.ts`: file repositories, services, Express routers (`backend/src/routes/*`, `backend/src/controllers/*`) | `backend/src/worker/app.ts`: D1 repositories, same domain services, hand‑written switch router `backend/src/worker/router.ts` |
| Persistence | `FileAuthRepository` / `FileAgreementRepository` over `JsonFileStore` (`.data/*.json`, process‑local `KeyedOperationLock`, atomic temp‑file rename) | `D1AuthRepository` / `D1AgreementRepository` over D1, `db.batch()` with CAS on `agreements.version` + `last_update_token` fencing (migration `0002`) |
| Auth to API | TrustFlow opaque session (`tf-sess-…`, 32 random bytes, stored server‑side, TTL config) presented as Bearer; `middleware/auth.middleware.ts` | Same session model; `requireAuth()` in `worker/router.ts` via `AuthService.getUserFromBearerToken` |
| Static serving | Vite middleware (dev) / `dist` static + SPA fallback (prod Express) | `ASSETS` binding, `not_found_handling: "single-page-application"`, `run_worker_first: ["/api/*"]` (`wrangler.jsonc`) |

**Consequence for this plan:** every new endpoint needs **three** registrations kept in parity — Express route+controller, Worker router branch, and service method — plus **both** repository implementations (file + D1). Recent history (sessions, AI rate limits, update tokens) shows this parity is the main regression risk.

### 1.2 Privy authentication (frontend)

- `src/lib/auth/pollarPrivy.ts`: `createPrivyAdapter({ loginMethods: ["email", "google"] })` from `@pollar/privy-adapter`, only when `VITE_PRIVY_APP_ID` is present and non‑placeholder (`IS_PRIVY_CONFIGURED`).
- `src/App.tsx` (`PrivyAuthWrapper`): `@privy-io/react-auth` `usePrivy`/`useUser`/`useLinkAccount`; link bridge resolves email/Google linking callbacks into `AuthContext`.
- `src/lib/auth/AuthContext.tsx` + `src/lib/auth/privyLifecycle.ts` (`TrustFlowAuthController`): capabilities fetch, session restore (`GET /api/auth/me`), OTP send/verify and Google OAuth through the adapter, strict single‑embedded‑wallet extraction (`extractEmbeddedStellarWallet` rejects multiples/externals/inconsistent metadata), coalesced single 401 re‑sync per cycle, user‑switch epoch resets, `sync_failed` recovery state surfaced in `AuthModal`.
- `src/components/AuthModal.tsx`: Email‑code and Google tabs only — **no password flow exists**. Buttons disable when Privy is unconfigured; production without Privy shows “Authentication unavailable”. Dev sandbox entry is gated by backend capabilities.
- Account page (`src/components/NavigationShell.tsx`): renders linked email/Google methods from `privyUser.linkedAccounts` and offers `linkPrivyEmail`/`linkPrivyGoogle`; a Google profile email is never inferred to be an email‑OTP login.

### 1.3 Privy authentication (backend) and identity storage

- `backend/src/services/auth.service.ts:authenticateWithPrivy`: requires `PRIVY_APP_ID` + `PRIVY_APP_SECRET`; verifies the Privy access token with `JwtVerifierService` (`backend/src/services/jwtVerifier.service.ts`: RS/ES allowlist, JWKS or PEM, `iss=privy.io`, `aud=appId`, exp/nbf ±30s); resolves/provisions the embedded Stellar wallet server‑side (§1.4); rejects a client‑supplied wallet that doesn’t match Privy’s; then `repo.upsertPrivyUser({ privySub, … })` and issues a TrustFlow session.
- `backend/src/services/privyClient.service.ts:getUser`: authoritative lookup of the Privy user; `extractVerifiedEmail` (§1.3 gap below) and strict embedded‑wallet inspection; identifies frozen accounts, imported/archived wallets, foreign owners.
- **Canonical key today:** both repositories look up users **only** by `(provider='privy', provider_subject=privySub)` — the Privy DID. `findUserByEmail` exists in the repository interface but is not used for login merging. **No email‑based auto‑merge occurs anywhere in current code (verified).**
- **Gap:** identity is a single mutable column. D1 `users.email` (migration `0001_init.sql`, non‑unique index only) is overwritten on each sync with `params.email ?? existing.email` (`d1Auth.repository.ts:486`, `auth.repository.ts:405`). `extractVerifiedEmail` returns the **first** verified address only (preferring `type=email`, falling back to verified OAuth emails, `privyClient.service.ts:102–125`). There is no verified‑email association table, no multi‑email support, and no record of *which* method verified an address or when.
- Legacy providers (`email_otp`/`google` in the provider enum) are retired surfaces: legacy OTP/Google routes are unmounted, address‑only wallet linking returns 410 (`LEGACY_WALLET_LINK_DISABLED`). Privy users are stored with `provider='privy'` regardless of login method, so the TrustFlow record cannot by itself distinguish email‑OTP from Google sign‑in — that distinction lives in Privy’s `linkedAccounts`.

### 1.4 Wallet association (already strong — preserve)

- Embedded Stellar wallet: reused if present; otherwise created server‑side via Privy REST with a durable lease/idempotency state machine (`privy_provisioning` table: `pending→submitted→completed|ambiguous→failed|manual_review`), post‑create authoritative re‑verification, ambiguity reconciliation, max‑attempt escalation.
- External wallets: server SEP‑53 challenge (5‑min TTL, canonical domain from validated `APP_ORIGIN`/`TRUSTED_ORIGINS`, never from `Host` headers), Ed25519 verification, single‑use consume token, atomic link in D1 (`consumeChallengeAndLinkWallet` batch) / locked in file store, global uniqueness of active wallet addresses, embedded wallet immutable, unlink blocked while referenced by a non‑terminal agreement.
- `user_wallets` (D1) / `UserWalletRecord[]` (file) already model verified wallet associations per internal user. This is the pattern the email‑association design should mirror.

### 1.5 Agreements today (the core gap)

Current record (`backend/src/types/backend.types.ts`, D1 `agreements` + `agreement_activity`):

- One mutable row: `terms_json`, `canonical_hash`, optimistic `version`, `payer_accepted`/`recipient_accepted` booleans, status, activity array. **No version snapshots, no acceptance records.**
- `createAgreement` (`agreement.service.ts`): creator must own payer or recipient **active wallet**; when status is `CREATED` (the only status the UI sends) the creator’s acceptance flag is set **implicitly at creation** — no explicit acceptance action, no ACCEPTED activity event for the creator.
- `acceptAgreement`: only from `CREATED`; role supplied by client but verified against the caller’s wallets; client must echo the server‑computed canonical hash; sets the boolean, appends one `ACCEPTED` activity entry (actor address + truncated hash in free text), bumps the fencing `version`. Both flags → `READY_FOR_FUNDING`.
- `requestChanges` pre‑funding: **rejects** term changes once either party has accepted (`TERMS_IMMUTABLE_AFTER_ACCEPTANCE`, 409). Before any acceptance it overwrites `terms_json` in place (old terms/hash lost) and resets both flags. This is the opposite of the required “new version + renewed acceptance”.
- `requestChanges` post‑submission (approver, `FULFILMENT_SUBMITTED`): returns status to `FUNDED` with a rejection reason — an unapproved rework path that plan2 flags as *not* inherited into V1.
- `FUNDED` is **unreachable via the API** (creation blocks financial statuses; fund endpoint is 501; the only transition into `FUNDED` is the rejection loop above), so fulfilment can never legitimately start. `DRAFT` is likewise a dead end (no `DRAFT→CREATED` transition; accept requires `CREATED`).
- Participants are **wallet addresses only** in terms (`payer`/`recipient`/`approver`). There is one `created_by_user_id` and no payer/recipient/approver user ids. Visibility (`listForUser`/`assertParticipant`) is computed by matching the caller’s wallet addresses (historical addresses count only for terminal agreements). The UI always sets approver = payer.
- Two different “versions” share one name: `terms.version` (inside the hashed terms, bumped only by pre‑acceptance edits) and `AgreementRecord.version` (optimistic‑concurrency fencing, bumped on **every** mutation including acceptance). Any new design must separate these explicitly.
- Frontend mirror: `src/types/agreement.ts` duplicates the shape (including an unused `Participant` helper type); `ConversationalWorkspace` pre‑fills sandbox Stellar contacts and a default Bob G‑address; `AgreementDetailRoom` shows wallet addresses and booleans (“Agreed/Pending”), sends `expectedVersion` + displayed hash on accept.

### 1.6 Hashing today

- `backend/src/services/hash.service.ts` and `src/lib/hash.ts`: deterministic lexicographic key sort + SHA‑256. It is **not** full RFC 8785 (numbers/unicode edge cases are home‑grown), but client and server implementations are mirror images and shared tests pin several cases.
- The hashed payload is the whole `AgreementTerms` object — including wallet addresses, `contractId`, `domain`, `network`, and `terms.version`. Any schema change to terms changes existing hashes; the new design must version the hash scheme explicitly (§4.4).

### 1.7 Invitations today

- **Absent.** No invitation table, service, route, mailer, or claim UI in either runtime. No email‑delivery configuration exists (`backend/src/config/runtime.config.ts` has Privy/AI/origin/session only; `TrustFlowWorkerEnv` declares no mail or Trustless Work bindings).
- Dead code: `src/lib/stellar/invite.ts` encodes agreement terms into an unsigned `?invite=<base64>` URL. It is imported nowhere and `App.tsx` ignores the parameter. **It must be deleted, never wired** (tamperable, no expiry/revocation/single‑use).

### 1.8 Existing tests relevant to this plan

`counterparty-acceptance`, `frontend-privy-auth`, `milestone1-auth-wallet`, `phase1-security-and-lifecycle`, `phase2-remediation`, `cloudflare-worker-d1`, `landing-page-preview`. Coverage of Privy JWT/wallet provisioning, SEP‑53, 401 recovery, account linking, canonical hashing, and agreement authorization is extensive but **Privy is mocked throughout**; there are no invitation, version‑snapshot, or acceptance‑record tests because those features do not exist.

---

## 2. Proposed architecture

### 2.1 Principles (from product rules)

1. **Privy DID is the only canonical account key.** Internal `users.id` remains the application FK; `provider_subject` (the DID) is its unique anchor for Privy users. Email and wallet strings are never keys.
2. **Identifiers are associations, proven before use.** Verified emails and verified wallets attach to the DID‑anchored account; resolution only ever consults proven associations.
3. **Conflicts stop, never merge.** If an identifier is actively associated with a different DID, the flow halts with an explicit recovery path. No code path may union two `users` rows.
4. **Agreements are versioned snapshots; acceptance is evidence.** Terms live in immutable version rows; each party’s acceptance is its own append‑only record bound to (version id, hash, user id, DID, timestamp).
5. **Invitations are capabilities with a lifecycle**, delivered by a mail abstraction; delivery state is recorded but never treated as acceptance.
6. **One domain service, two transports, two stores.** New logic lives in services consumed by both Express controllers and the Worker router; new persistence is implemented in both D1 and file repositories or explicitly justified otherwise.

### 2.2 Component shape

```
Frontend (src/)
  App.tsx ── pathname /invite/:token ──► InvitationClaim ──► AuthModal (Privy) ──► claim API
  ConversationalWorkspace ──► recipient resolve API ──► Create (descriptor) ──► DetailRoom
  AgreementDetailRoom ──► accept(versionId, hash) / propose revision ──► API
        │  authenticatedFetch (TrustFlow session, existing AuthContext)
        ▼
API (both transports)
  Express: routes/* + controllers/*          Worker: worker/router.ts branches
        │  requireAuth (existing session)              │
        └──────────────► Services ◄────────────────────┘
        AuthService (unchanged core)      RecipientService (new)
        AgreementService (reworked)       InvitationService (new)
        PrivyClientService (plural emails) MailService (new, provider port)
        HashService (scheme v2)           RateLimit (extend D1 limiter pattern)
        │
        ├── D1 (Worker): users, user_emails, user_wallets, agreements,
        │                agreement_versions, agreement_acceptances, invitations,
        │                invitation_events, agreement_activity, sessions, …
        └── File (Express/dev): users.json, identities.json, agreements.json,
                                versions.json, acceptances.json, invitations.json, …
```

### 2.3 Key design decision: what the version hash covers

A version created for an **unregistered** email recipient cannot contain that person’s wallet address (they may not have linked one yet, and their DID doesn’t exist in TrustFlow until first login). Therefore the canonical snapshot must separate **commercial terms + party identity** from **execution parameters**:

- **Hashed snapshot (scheme v2):** title, description, amount, asset, deliverables, condition, cancellation terms, deadline, transaction type, payer user id + intended payer wallet (creator’s, known), recipient intended identifier (user id if already resolved, otherwise the normalised intended email), approver user id/address if resolved, network. Recipient **user id** is included once bound. The version’s deliverables/condition are the **frozen acceptance criteria** the client reviews the freelancer’s submission against (OD-01); a submission references the version it was made against, and post-funding edits are forbidden.
- **Execution parameters (not hashed, resolved at funding):** the actual Stellar addresses used for escrow (payer funded wallet, recipient designated wallet, approver signer), resolved from verified wallet associations at funding time and recorded against the funded version. Funding stays out of scope until the escrow proof, but the agreement must record *which version + hash* was funded.

**Binding rule:** claiming an invitation binds the recipient **user id** to the agreement. If the version was created with recipient‑user‑id = null and intended‑email set, binding the user id changes the roster — this is treated as a **system binding event recorded on the version row’s roster fields before first acceptance**, or, if any acceptance already exists, it forces a new version. To keep this tractable the plan (§7) requires: *a version may be accepted only when both party user ids are bound.* The creator creates v1 + invitation; the recipient claims (binding their user id, no commercial‑term change, hash recomputed only if scheme includes user id — therefore scheme v2 hashes the *intended email* for an unbound recipient and is **re‑issued as v2‑snapshot revision on claim if the hash would change**; simplest safe rule: **claim creates the first fully‑bound version automatically when the roster changes**). This must be pinned in implementation tests before frontend work.

---

## 3. Data model and migration plan

Forward‑only migrations in `backend/migrations/` (next numbers `0003`, `0004`, …; never edit applied `0001`/`0002`). File‑store equivalents are new JSON stores via the existing `JsonFileStore`, mirroring `FileAuthRepository`/`FileAgreementRepository` patterns. D1 is authoritative for the Worker; file store is dev/test only (single‑process constraint unchanged).

### 3.1 `user_emails` — verified email associations (new)

| Column | Notes |
|---|---|
| `id` PK, `user_id` FK→`users(id)` | Internal account anchored by Privy DID |
| `email_normalised` | Trimmed + lowercased; unique among active rows (partial unique index) |
| `email_display` | As presented by Privy |
| `source` | `email_otp` / `google_oauth` / `email` (Privy account types) |
| `verified_at`, `revoked_at` (null = active), `created_at`, `updated_at` | Reconciliation on each Privy sync |

Rules: one active association per normalised email **globally**; an email arriving for a DID that maps to a different existing user → sync returns a typed conflict (`EMAIL_ALREADY_ASSOCIATED`) surfaced to the user, **no merge, no overwrite of the other account** (today’s sync would silently write the same email onto two `users` rows — this table closes that). `users.email` becomes a derived display/contact cache (most recent verified) and is deprecated as an identity source; resolution code must not read it.

File equivalent: `identities.json` keyed by association id with the same uniqueness enforced inside the store update (as `FileAuthRepository.upsertPrivyUser` does for wallets).

### 3.2 `agreements` — add participant binding (alter)

Add: `payer_user_id`, `recipient_user_id`, `approver_user_id` (nullable while unbound), `current_version_id` (FK→`agreement_versions`), `current_version_no`, `intended_recipient_email_normalised` (nullable, only while recipient unbound), `intended_recipient_wallet` (nullable, wallet‑descriptor invitations). Keep existing address columns as denormalised execution/display data, populated when resolved; deprecate their role in authorization (authorization moves to user ids, with wallet matching retained only as a transitional fallback during backfill — §3.6).

### 3.3 `agreement_versions` — immutable snapshots (new)

`id` PK (`agrv-…`), `agreement_id` FK, `version_no` (1‑based per agreement, unique with agreement_id), `snapshot_json` (canonical terms per §2.3), `canonical_hash`, `hash_scheme` (`v1` legacy / `v2`), `created_by_user_id`, `created_at`, `superseded_by_version_id` (nullable, set when a newer version is created — pointer only, row itself never edited). **No update/delete repository methods.** Defence‑in‑depth option: SQLite triggers aborting UPDATE/DELETE (D1 supports triggers); service+repository prohibition is the baseline, triggers are a hardening task (§11 T8).

### 3.4 `agreement_acceptances` — per‑party evidence (new)

`id` PK, `version_id` FK, `agreement_id` FK (denormalised for queries), `user_id` FK, `privy_did` (snapshot at acceptance), `role` (`PAYER`/`RECIPIENT`), `accepted_hash`, `accepted_at`, `request_id`/IP‑hash metadata where available. Unique `(version_id, user_id)`. Insert‑only repository. An acceptance is valid only for the version it references; readiness = acceptances exist for **both** party user ids on the **current** version.

### 3.5 `invitations` + `invitation_events` (new)

`invitations`: `id`, `agreement_id`, `version_id` (version at issue), `intended_email_normalised`, `intended_role`, `inviter_user_id`, `token_hash` (SHA‑256 of the opaque token; raw token never stored/logged), `status` (`pending|claimed|expired|revoked|superseded`), `delivery_status` (`queued|sent|delivered|bounced|failed|unknown`), `delivery_provider_id`, `expires_at`, `claimed_by_user_id`, `claimed_at`, `created_at`, `updated_at`. Partial unique index: one active (`pending`, unexpired) invitation per (agreement, intended email).

`invitation_events`: append‑only lifecycle log (`created`, `sent`, `delivered`, `bounced`, `opened`?, `claimed`, `expired`, `revoked`, `resent`, `claim_rejected_wrong_email`, …) with actor + timestamp — the invitation analogue of `agreement_activity`.

### 3.6 Backfill strategy (existing rows)

1. For every existing agreement: create version_no=1 snapshot from current `terms_json` with `hash_scheme='v1'` and its existing `canonical_hash` (do **not** recompute under v2 — preserves verifiability of anything already referenced).
2. Populate party user ids by matching current payer/recipient/approver addresses against active `user_wallets` (unique by construction). Unmatched parties stay null → those agreements require the counterparty to claim/bind before proceeding.
3. Acceptance records: synthesise **only** from existing `ACCEPTED` activity events where actor resolves to a user. Creator‑implicit flags with no ACCEPTED event get **no** record — affected agreements must collect explicit acceptances on the current version (front‑end copy: “re‑confirm terms”). Both‑flags‑true rows are **not** auto‑promoted to ready under the new rules until records exist.
4. `payer_accepted`/`recipient_accepted` columns retained read‑only during transition, dropped in a later migration once the UI/API no longer expose them.
5. File store: same backfill as a one‑time, idempotent transform inside the repositories (dev/test data is disposable; still implement deterministically for test fixtures).

### 3.7 Hash scheme v2

`hash.service.ts`: define canonical payload explicitly (field list, ordering, number/string normalisation, participant roster handling per §2.3), keep v1 verification for legacy rows, expose `computeVersionHash(snapshot, scheme)`. Client (`src/lib/hash.ts`) mirrors v2 only for display/pre‑check; **server hash is authoritative** everywhere (already true today). Pin with shared fixtures: same snapshot → same hash across JS/TS runtimes; any field mutation → different hash; roster‑binding changes handled per §2.3 rule.

---

## 4. API and authorization design

All endpoints below are added to **both** transports. Existing auth endpoints are unchanged except `/api/auth/me` gaining `identities` (verified emails + wallets) in its payload — additive, backwards compatible.

### 4.1 Recipient resolution

`POST /api/recipients/resolve` (authenticated, rate‑limited)
Body: `{ type: "email" | "stellar", value: string }` → validated formats (existing Stellar `StrKey` checks; email via strict syntax + normalisation).
Responses (enumeration‑safe shape): `{ outcome: "registered", partyHint }` (minimal: role‑agnostic “an account can be invited at this address” — no display name/avatar/email echo beyond what the caller typed), `{ outcome: "invitable_email" }`, `{ outcome: "blocked_unlinked_wallet" }` (pending §12 decision), `{ outcome: "invalid" }`.
Resolution consults **only**: active `user_emails` associations; active verified `user_wallets`. Never `users.email`, never unverified checks.

### 4.2 Invitation endpoints

| Endpoint | Auth | Behaviour |
|---|---|---|
| `POST /api/invitations` | Inviter (agreement participant) | Creates invitation for agreement’s current version + intended email; token generated, hash stored, mail queued; returns invitation summary (no token) |
| `GET /api/invitations/:id` | Inviter or claimed recipient | Status/delivery summary |
| `GET /api/invitations/preview?token=…` | Public (no auth) | Safe minimal preview: inviter display name, agreement title/amount/asset, expiry. **No counterparty PII, no terms beyond summary.** Token looked up by hash; expired/revoked/superseded → generic unavailable state |
| `POST /api/invitations/claim` | Authenticated (Privy) | Body `{ token }`; server fresh‑fetches Privy user, requires intended email ∈ caller’s **verified associations** (synced in this request); atomically transitions `pending→claimed` (single winner under concurrency); binds recipient user id to agreement (roster rule §2.3); records event |
| `POST /api/invitations/:id/resend` | Inviter | Rotates token (old → `superseded`), new mail queued; does not change terms/version |
| `POST /api/invitations/:id/revoke` | Inviter | `pending→revoked`; cannot revoke after claim |
| `POST /api/mail/webhooks/:provider` | Provider signature/shared secret | Delivery/bounce events → `delivery_status` + events. Provider‑specific; no‑op/disabled until a provider is chosen |

Claim concurrency: D1 — conditional `UPDATE … WHERE status='pending' AND expires_at>now` batch (pattern of `consumeChallengeAndLinkWallet`); file — inside `JsonFileStore.update` with `KeyedOperationLock` on `invitation:<id>`.

### 4.3 Agreement endpoints (changes)

| Endpoint | Change |
|---|---|
| `POST /api/agreements` | Accepts recipient descriptor `{ type:"email", value }` \| `{ type:"stellar", value }` instead of requiring counterparty address in terms; creates agreement + **v1 snapshot (scheme v2)** + creator invitation when email/unregistered; **no implicit acceptance** — creator acceptance is a separate explicit `POST …/accept` by the creator on v1. Response includes `currentVersion {id, versionNo, hash, scheme}`, party binding state |
| `GET /api/agreements`, `GET /api/agreements/:id` | Visibility by party **user id** (wallet fallback only during backfill window); payload adds `versions` summary + `acceptances` (per‑party: user, role, versionId, hash, timestamp) replacing reliance on booleans (booleans may be derived server‑side during transition) |
| `POST /api/agreements/:id/accept` | Body `{ versionId, canonicalHash, expectedAgreementVersion }`; server verifies: caller is the bound party for that role, version is current, hash matches stored snapshot hash; inserts acceptance record (unique per user+version → replay‑safe 409 `ALREADY_ACCEPTED`); if both parties now accepted current version → status `READY_FOR_FUNDING` |
| `POST /api/agreements/:id/versions` (propose revision) | Pre‑funding only, party‑only; creates **new immutable version** from supplied updated commercial terms; prior acceptances stay on old version; current pointer moves; status returns to awaiting‑acceptance; counterparty notified via new invitation/notification event (mail re‑send is a manual resend in v1 of this plan — see §12) |
| `POST /api/agreements/:id/request-changes` | **Reworked:** pre‑funding = reason‑only message attached to current version (does not edit terms); the current post‑submission “return to FUNDED” branch is removed/gated pending the §12 decision |
| `…/fulfil`, `…/approve`, `…/cancel-*` | Authorization switches to party user ids; `DRAFT` handling per §7. App-level `approve` records only the client’s intent — it is not on-chain approval and never release (OD-01) |
| `…/fund`, `…/release`, `…/refund`, `/api/escrow/*` | **Unchanged: 501 stubs.** This plan adds only the funded‑lock guards (§7) so that when escrow lands, funded versions are already immutable |

### 4.4 Authorization matrix (summary)

- Create/invite/revise(cancel‑path)/resend/revoke: authenticated creator or bound party for that role; never a third party.
- Preview: token‑bearer only; rate‑limited; reveals summary only.
- Claim: authenticated caller whose synced verified emails include the intended email.
- Accept: bound party user (payer for `PAYER`, recipient for `RECIPIENT`) on the **current** version with matching hash. Approver is not an acceptor. Per OD-01 the **client is the V1 approver**; the approver identity is distinct from the acceptance roles, and the client never signs to receive funds.
- Read: bound parties (payer/recipient/approver user ids). Unbound invited email confers **no** read access until claim.
- Resolve: any authenticated user; rate‑limited; uniform response shapes.

Error vocabulary (new, typed `AppError` codes): `EMAIL_ALREADY_ASSOCIATED`, `IDENTITY_CONFLICT`, `RECIPIENT_INVALID`, `WALLET_NOT_LINKED_TO_ACCOUNT`, `INVITATION_NOT_FOUND` (generic for preview), `INVITATION_EXPIRED|REVOKED|ALREADY_CLAIMED|SUPERSEDED`, `INVITATION_EMAIL_MISMATCH`, `VERSION_SUPERSEDED`, `HASH_MISMATCH`, `ALREADY_ACCEPTED`, `TERMS_LOCKED_FUNDED`, `NOT_CURRENT_VERSION`.

---

## 5. Invitation lifecycle

```
        create                send ok                claim (verified email match)
  ─────────────► pending ─────────────► pending(delivered) ─────────────► claimed (terminal)
                   │  ▲                      │                              ▲
        resend ────┘  └─ supersede old       │ wrong-email claim            │ (single winner)
                   │                         ▼                              │
                   ├─► expires_at passes ─► expired (terminal)      claim_rejected events
                   └─► inviter revokes ───► revoked (terminal)
  delivery: queued → sent → delivered | bounced | failed (orthogonal to status)
```

- **Token:** ≥32 random bytes, URL‑safe; only SHA‑256 hash stored; preview/claim look up by hash; tokens never logged (strip from request logs; Worker/Express log lines must not include query strings for these routes).
- **Binding:** (agreementId, versionId, intended email, intended role, inviter user id, expiry). Claiming against a superseded version: if agreement has moved to a newer version, claim binds the user to the agreement and surfaces the **current** version for review — acceptance always targets current version explicitly.
- **Expiry:** proposed default 7 days (owner decision §12; must be < session‑independent usability window, > typical email delay). Expired/claimed/revoked tokens cannot be resurrected; resend issues a new token on the same invitation row lineage (new `token_hash`, status back to `pending`, event recorded) or a new row superseding the old — pick one in implementation (recommend new token on same row + `superseded` event; simpler audit).
- **Email delivery requirements (pre‑implementation gate):** choose provider + sending domain *before* T5 (§11). Required: SPF, DKIM, DMARC on the sending domain; bounce + complaint handling (suppression list); delivery/open events via signed webhook; provider acceptance recorded as `sent`, never `delivered`, and never as acceptance. `MailService` port: `sendInvitation({to, subject, text, html, invitationId})` with a no‑op/log‑only dev implementation for Express local + tests (must be visibly disabled in production if unconfigured, mirroring Privy fail‑closed behaviour — invitation creation returns 503 `MAIL_NOT_CONFIGURED` rather than pretending). Env names (Worker secrets, never committed): `MAIL_PROVIDER`, `MAIL_FROM`, provider API key. No values in this plan.

---

## 6. Frontend user journey

No router exists today (`src/App.tsx` state‑based views; SPA fallback serves any path). Add minimal pathname handling: on load, if path matches `/invite/:token`, render claim flow; after claim, route into the agreement detail view. Works under Worker `ASSETS` SPA fallback and Express prod fallback (`app.get("*")`); Vite dev middleware also falls back. No reactivity library change.

1. **Creator:** workspace step 1 counterparty becomes email‑or‑Stellar input → resolve API → states: “Account found — they can be invited” / “We’ll email an invitation” / “That wallet isn’t linked to an account yet” (per §12). Sandbox quick‑contacts are replaced or clearly labelled test fixtures (they currently pre‑fill real sandbox G‑addresses). Terms steps unchanged except fee copy (fixed in A1) and a pre‑acceptance fee/net summary on the review step.
2. **Creator accepts:** after create, detail room shows v1 roster (“You (payer) — not yet accepted”) with explicit **Accept version 1**; hash/version indicator visible; accepting records evidence (no more implicit flag).
3. **Recipient (unregistered):** opens mail → `/invite/:token` preview (title, amount, inviter name, expiry, “You’ll sign in to continue”) → Sign in (email code or Google, existing `AuthModal` returns to claim) → claim → lands on agreement review → explicit accept.
4. **Recipient (registered):** same link; claim recognises existing verified email, lands directly, agreement appears in their list via user id.
5. **Failure states (each with recovery copy):** wrong email signed in (“This invitation was for a different email — sign in with … or ask inviter to resend”), expired (resend), revoked (contact inviter), already claimed (sign in as claimer), superseded version (review current version), identity conflict (support path, no merge).
6. **Pre‑funding change:** either party proposes revision → new version banner (“Version 2 — previous acceptances no longer apply”), both must re‑accept. **Post‑funding:** no edit affordances at all; the change path explains dispute + human resolver distribution + new agreement if needed (no cancel endpoint or timeout refund is known in V1; refund outcome subject to Phase 3 E7).
7. Sandbox personas keep working: they are wallet‑bound dev accounts; email invitation flows are exercised in tests with stubbed Privy/mail, and sandbox mode remains disabled in production.

Frontend types: `src/types/agreement.ts` gains version/acceptance/participant‑binding types; booleans become derived/display‑only during transition.

---

## 7. Agreement lifecycle (proposed semantics)

Stored `status` values mostly reused; acceptance state is **derived from records**, not flags:

- `DRAFT`: creator has a working agreement; v1 may exist but counterparty uninvited/unbound. (Give `DRAFT` a real path: create‑as‑draft → invite/send transition, or fold draft into pre‑invitation local state. Decide in T3; current dead‑end must not be carried forward.)
- **Awaiting acceptance (derived, status `CREATED`):** invitation pending and/or acceptances incomplete on current version. Sub‑states shown to users: “Invitation sent”, “Waiting for [role] to accept v{n}”.
- `READY_FOR_FUNDING`: both party user ids have acceptance records on the current version with matching hash. **Not** “funded” — UI copy already says “Awaiting funding”. The client is the party who funds (OD‑01); the freelancer does not fund in the V1 journey.
- **OD-01 canonical lifecycle (application level):** `DRAFT → AWAITING_ACCEPTANCE → READY_TO_FUND → FUNDED / IN_PROGRESS → SUBMITTED → AWAITING_CLIENT_APPROVAL → APPROVED_AWAITING_FREELANCER_RELEASE → RELEASED`. The mapping to existing stored statuses is in `PHASE-2-3-ARCHITECTURE-RECONCILIATION.md` §9.2. `APPROVED_AWAITING_RELEASE` in older text is an alias for `APPROVED_AWAITING_FREELANCER_RELEASE`.
- `FUNDED` onwards: **funding freezes `current_version_id`** — from that moment no version creation, no terms mutation at service or repository layer (`TERMS_LOCKED_FUNDED` 409; D1 update statements for terms columns additionally guarded in repository by status check). Post-funding change is dispute + resolver distribution for the old agreement (no cancel endpoint or timeout refund is known in V1; the refund outcome is subject to Phase 3 E7) plus a brand‑new agreement (new id, v1).
- **Approval and release are separate authorizations (OD-01):** the client signs approval; only after verified approval may the freelancer sign release/claim. The approved state `APPROVED_AWAITING_FREELANCER_RELEASE` survives a failed release. Retry repeats only the release operation, keyed for idempotency, and must never repeat approval or produce a second payout.
- **Rejection and client non-response move no funds:** no automatic release, refund or cancellation follows from a rejection, silence or deadline. Any outcome requires the documented dispute/resolver path or a provider capability proven in the Phase 3 PoC.
- Terminal `CANCELLED` pre‑funding mutual logic unchanged (user‑id authorization).

Version concurrency stays on the existing fencing (`expectedVersion` + D1 CAS/`last_update_token`; file store version check) — renamed in API payloads to avoid confusion with `version_no` (e.g. `expectedAgreementVersion`).

---

## 8. Security considerations

- **No merging, ever:** email association sync, claim binding, and wallet linking all stop on conflict with typed errors. Add a regression test per path asserting the untouched account is byte‑identical.
- **Enumeration:** resolve + preview endpoints rate‑limited (reuse the D1 limiter pattern from AI: per‑actor window counts in D1; file‑store counter for Express), uniform payload shapes, no existence timing oracle beyond unavoidable network variance.
- **Token hygiene:** hash‑only storage, single‑use atomic claim, resend rotation, expiry; strip invite URLs from logs/analytics; `Referrer-Policy` consideration for claim page links (no external assets on claim page that could leak the token via Referer).
- **Acceptance integrity:** server‑computed hash only; client‑echoed hash is a consistency check, never trusted; acceptance binds (user id, DID snapshot, version id, hash, timestamp) — DID snapshot protects audit if Privy linking later changes display data.
- **Session:** existing TrustFlow token in `localStorage` is a pre‑existing XSS surface; out of scope to redesign here, but claim/accept actions must not introduce new token‑in‑URL patterns. Flag for a later hardening task.
- **PII minimisation:** intended‑email normalisation stored for pending invitations is necessary PII; previews must not echo other users’ emails; resolve responses must not echo the queried email back beyond the caller’s own input.
- **Canonicalisation:** hash v2 must be fuzz‑pinned (field order, unicode, decimal strings kept as strings — amount remains a validated decimal string ≤7dp, as today).
- **Audit:** invitation events + existing `agreement_activity` (extended with `VERSION_CREATED`/`ACCEPTANCE_RECORDED` types referencing version ids) give both parties a complete trail without chat.

---

## 9. Test strategy

Run order unchanged: `bun install --frozen-lockfile → bun run lint → bun run build → bun run test` (build first; Worker bundle test reads `dist/`). Zero‑test invocations are failures (plan2 §14).

| Layer | Suite (new/extended) | Key cases |
|---|---|---|
| Privy client | extend `phase1-security-and-lifecycle` | plural verified emails incl. Google‑only, email‑only, both, unverified ignored, frozen user |
| Identity sync | extend `milestone1-auth-wallet` + new `identity-associations` | add/revoke associations; same email different DID → conflict, no merge, other row unchanged; sync idempotent; sandbox excluded |
| Repositories (parity) | new tests per repo impl | D1 (Miniflare/test DB) + file (mkdtemp) run the **same** contract cases: association uniqueness, version insert‑only, acceptance unique(user,version), invitation claim single‑winner under concurrency, resend supersedes |
| Recipient resolution | new `recipient-resolution` | registered email / unregistered email / linked wallet / unlinked wallet / unverified email never resolves / invalid formats / normalisation (case, whitespace) / rate limit |
| Invitations | new `invitation-lifecycle` | full matrix: create→preview→claim (registered + unregistered), wrong email, expired, revoked, resend rotation, already‑claimed replay, concurrent claim ×2 (one wins), claim does not mutate terms, token hash‑only storage, mail unconfigured → 503 |
| Versions & acceptance | new `agreement-versions` | create v1 no implicit acceptance; explicit accepts by both → ready; edit pre‑funding → v2, v1 acceptances inert; stale‑hash/version rejection; funded‑mutation attempts via every route → 409/501; backfill fixture (legacy booleans without ACCEPTED events require re‑acceptance) |
| HTTP parity | extend `cloudflare-worker-d1` + Express suites | every new endpoint exercised through both transports with identical expectations |
| Frontend | extend `frontend-privy-auth`/`landing` style suites | claim state machine, resolve outcomes rendering, version banner, accept gating; manual: keyboard + 320px pass recorded as evidence (not unit‑testable) |
| Live gate | manual checklist (T9) | real Privy app: email OTP + Google sign‑in, embedded wallet, link both methods on one DID, invitation claim with a second real mailbox — recorded before any “live” claim |

---

## 10. Incremental implementation tasks

| # | Task | Depends on | Main files |
|---|---|---|---|
| T0 | Migrations `0003_user_identities`: `user_emails` table + backfill from `users.email` (mark `source='legacy_sync'`, `verified_at` from Privy‑verified provenance only where known — otherwise require re‑verification on next sync; safer: backfill as *unverified pending* and let next sync confirm) | — | `backend/migrations/0003_*.sql` |
| T1 | Plural verified‑email extraction + association sync in `AuthService.authenticateWithPrivy`; conflict‑typed errors; `/me` payload gains identities | T0, live‑verification findings (P2‑0) recommended first | `privyClient.service.ts`, `auth.service.ts`, `repositories/{auth,d1Auth}.repository.ts`, `types/backend.types.ts`, `privyLifecycle.ts` (types) |
| T2 | Recipient resolution service + endpoint (both transports), rate limiting | T1 | new `services/recipient.service.ts`, `routes/`, `worker/router.ts`, `worker/app.ts` |
| T3 | Agreement participant binding + create‑with‑descriptor; remove implicit creator acceptance; fix `DRAFT` semantics; approver‑user resolution | T1, T2 | `agreement.service.ts`, both agreement repos, migrations `0004` (participant columns), `ConversationalWorkspace.tsx` |
| T4 | Immutable versions + acceptance records + hash scheme v2 + backfill (§3.3–3.7); revision endpoint; funded‑lock guards; remove/gate post‑submission rework branch | T3 | migrations, `hash.service.ts`, `agreement.service.ts`, repos, `DetailRoom`, tests |
| T5 | Invitations + mail port (provider decision gate §5) + claim binding to roster (needs §2.3 roster rule pinned) | T1, T3, T4, provider/domain | new services/repos/routes, `App.tsx` claim route, delete `src/lib/stellar/invite.ts` |
| T6 | Frontend journeys (§6) incl. sandbox‑contact replacement, invitation states, re‑acceptance prompts for backfilled rows | T2–T5 APIs | `src/components/*`, `src/types/agreement.ts`, `agreementStatus.ts` |
| T7 | Parity & security hardening pass: rate limits on resolve/preview/claim, log token stripping, authz matrix tests both transports | T2, T5 | routers/controllers, `runtime.config.ts` (env names), tests |
| T8 | (Optional hardening) D1 triggers denying UPDATE/DELETE on versions/acceptances; drop legacy boolean columns in `0006` | T4 (+ backend version in prod) | migrations |
| T9 | Live Privy + mailbox verification checklist; update playbook/plan2 checklists with evidence | T1, T5 | docs only |

Each task lands with its tests (§9) and both‑transport parity; no task may claim completion on mocked evidence alone where a live gate is listed.

---

## 11. Acceptance criteria (Phase exit gate)

- [ ] Privy DID is the sole canonical key; email/wallet are associations only. Email asserted as identity appears nowhere in resolution, claim, or authorization code paths.
- [ ] Same email on two DIDs → explicit conflict everywhere (sync, claim, resolve); **zero** automatic merges (regression‑tested).
- [ ] Email OTP and Google both verified live (T9 evidence) or the unsupported method is disabled and disclosed.
- [ ] Recipient resolvable by verified email and by actively‑linked wallet; unlinked wallet handled per decided rule (§12.1), never presented as a registered person.
- [ ] Invitation lifecycle complete: create, mail delivery states, preview, claim (registered + unregistered), expiry, revoke, resend‑rotates, single‑winner claim, wrong‑email/conflict failures with recovery copy.
- [ ] Both parties explicitly accept the **same current version**; acceptances are separate immutable records; creator acceptance is explicit.
- [ ] Pre‑funding edit → new version, prior acceptances inert, re‑acceptance required. Post‑funding terms immutable at service **and** repository layers; the only known post‑funding change path is dispute + resolver distribution (no cancel endpoint or timeout refund in V1; refund outcome subject to Phase 3 E7).
- [ ] Client approval and freelancer release are separately authorized (OD‑01). A failed release preserves `APPROVED_AWAITING_FREELANCER_RELEASE`; retry cannot repeat approval or create a second payout. Rejection, client silence and deadline expiry move no funds automatically.
- [ ] Hash integrity: tampered terms/hash/versionId rejected; legacy v1 hashes still verify; v2 fixtures pinned cross‑runtime.
- [ ] Both Express and Worker paths pass the same contract suites; D1/file parity demonstrated.
- [ ] No chat, usernames, directory, or email/password introduced. Waitlist remains absent (deferred).

---

## 12. Unresolved product decisions

1. **Wallet‑only recipient with no account** (plan2 §12.1): block + invite‑by‑email (simpler, recommended default) vs pending wallet‑participant flow. Needed before T2/T3 coding of that branch.
2. **Invitation expiry** default (proposed 7 days) and activity of superseded‑version claims (§4.2): announce current version vs re‑issue — proposed: bind user, force review of current version.
3. **Hash roster rule** (§2.3): confirm “claim that changes roster → auto‑new‑version” vs “hash excludes roster binding, binding recorded separately”. Technical, but affects acceptance evidence semantics — implementation lead recommendation: roster‑change‑creates‑version (simpler audit).
4. ~~**Approver semantics:** today approver ≡ payer in UI. Confirm approver is always the payer in V1, or allow distinct approver user (affects participant binding).~~ **Resolved at the product level by OD‑01 (8 Dec 2026): the client is the V1 approver.** The wallet-level question (must the approver wallet equal the funder wallet?) remains for Testnet verification.
5. **Post‑funding revision loop:** remove the existing `FULFILMENT_SUBMITTED → FUNDED` request‑changes path, or replace with an approved off‑platform revision convention/dispute entry (plan2 §5.1/§14). Must be decided before T4 removes/gates it.
6. **Mail provider + sending domain** (SPF/DKIM/DMARC, bounce/suppression/webhook signing) and who owns domain DNS — external lead time; gates T5.
7. **Email normalisation:** trim+lowercase only, or also dot/plus‑address collapsing? (Recommendation: trim+lowercase only; collapsing risks mis‑delivery to the wrong mailbox.)
8. **Multiple verified emails cap** and which is primary for notifications (recommend: all Privy‑verified associated; notification address = most recent verified; claim accepts any associated).
9. **`DRAFT` semantics:** keep with send/invite transition, or drop stored DRAFT and treat pre‑invitation as client‑local state (recommend T3 decision; current dead end must go).
10. **Backfill re‑acceptance comms:** agreements with creator‑implicit flags will demand explicit re‑acceptance — confirm acceptable for existing testnet data vs treating current data as disposable.

---

*End of plan. Implementation begins only on explicit instruction, task by task (T0→T9), preserving the existing Privy integration except where §1.3/§3 defects are proven above.*
