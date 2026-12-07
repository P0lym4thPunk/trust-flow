> **Current V1 authority:** This document records an earlier architecture snapshot. It is useful for understanding the existing implementation, but it is not the current V1 product specification. For confirmed scope, release roles, identity/invitations, fee decisions, dependencies and execution gates, use [plan2.md](../../plan2.md) and [the Developer Playbook](../DEVELOPER_PLAYBOOK.md). Where this document conflicts with those current decisions, treat it as historical context and verify actual code before relying on it.

---

# Current V1 product and authority overlay (owner-approved 7 December 2026)

This section is the current product authority. It describes the required V1 behaviour; it does **not** claim that every capability below is already implemented.

- TrustFlow is one application for clients and freelancers. Either party can initiate an agreement. V1 has no chat, usernames, public directory or marketplace discovery.
- Privy DID is the canonical authenticated identity. Verified email addresses and verified embedded/linked Stellar wallet addresses are identifiers associated with one internal account. Do not silently merge accounts on a matching string.
- Authentication is Privy email OTP and Google sign-in. Actual configured-environment verification is still required.
- Email is the ordinary invitation and interaction method. Recipient lookup may accept a verified email or a Stellar address that resolves to a verified linked account. Invitations must be claimable only by the intended verified account.
- Both parties must accept the same immutable agreement version/hash. Pre-funding edits create a new version and reset acceptance. Funded terms cannot be edited; a change requires a supported cancellation/refund and a new agreement.
- The client signs approval. The freelancer separately signs release/claim to receive funds. These are two distinct participant actions. Do not implement a single client approve-and-release action or add a TrustFlow platform signing key.
- Trustless Work V1 on Stellar Testnet is the selected V1 escrow authority. `contracts/trustflow-escrow/` is a deferred prototype, not a second production authority.
- Agreed job value equals the escrow funding amount. No gross-up. The intended 1% platform fee and 0.3% protocol fee, if applicable, are deducted from escrow at release; the $500 example is $5 + $1.50 fees and $493.50 freelancer net. This is an owner-approved pricing model, not proof that the deployed Testnet contract distributes those fees as intended.
- Stellar network fees in XLM are separate and paid by the transaction signer unless sponsorship is proven.
- The founder is the initial human dispute reviewer. AI may organise or summarise evidence but cannot adjudicate, approve, or release funds. Do not promise automatic timeout refunds or automatic dispute resolution.
- No real-money or Mainnet operation is authorised by this architecture document.

The remainder of this file is a **Phase 1 implementation snapshot**. Its route tables, state transitions, runtime details and descriptions of current code must be read as observations from that implementation period, not as the complete V1 product contract. In particular, any older single-actor approval/release, post-funding request-change, timeout/refund, or fee-incidence description is superseded by the rules above and [plan2.md](../../plan2.md).

---

# Historical architecture snapshot (Phase 1)

## 1. High-Level System Overview

TrustFlow is a full-stack TypeScript web application built on **Express + Vite (React 19 + Tailwind CSS)** with a single consolidated backend mounted by `server.ts`.

```
Browser (React SPA: src/)
  ├── LandingPage, AuthModal, NavigationShell
  ├── ConversationalWorkspace (6-step creator + Ask TrustFlow AI draft/check)
  ├── AgreementListView & AgreementDetailRoom
  └── AuthContext (Bearer session token + Privy / Freighter / Dev Sandbox bridge)
         │
         ▼ HTTP /api/*
Express Server (server.ts -> mounts backend/src/index.ts)
  ├── /api/auth/*        -> AuthController -> AuthService + AuthRepository + JWKS/JWT Verifiers
  ├── /api/agreements/*  -> AgreementController -> AgreementService + AgreementStateMachine + AgreementRepository
  ├── /api/ai/*          -> AiController -> AiService (GEMINI_MODEL=gemini-3.8-flash + Deterministic Fallback)
  └── /api/escrow/*      -> EscrowController (Phase 2 integration boundary; returns 501 for unverified financial execution)
```

---

## 2. Backend Consolidation

Previously, `server.ts` contained duplicate inline stores and routes while `backend/src/**` existed disconnected from runtime. As of Phase 1:
- `server.ts` is the thin HTTP + Vite/static bootstrapper that instantiates the runtime dependencies (repositories rooted at `DATA_DIR`, auth service, agreement service) and mounts the unified router from `backend/src/index.ts` under `/api`.
- Domain logic, state-machine validation, canonical hashing, authentication, and AI configuration live exclusively inside `backend/src/`.
- Both runtime requests and integration tests invoke the exact same Express app factory (`createApiApp`) and service classes.

---

## 3. Identity, Authentication & Wallet Boundary

TrustFlow strictly separates three distinct concerns:

1. **User Identity (`UserRecord`)**
   - Current accounts authenticate via Privy (`provider: "privy"`) or, strictly in non-production when `ALLOW_DEV_SANDBOX !== "false"`, development sandbox personas (`provider: "dev_sandbox"`). Historical legacy records remain isolated cleanly from active Privy subjects.
   - Authenticated by server-issued opaque **CSPRNG session tokens** (`32` random bytes, hex) stored in `AuthRepository` with expiration (`expiresAt`) and revocation (`POST /api/auth/logout`).
   - Provider credential verification:
     - **Privy Email OTP & Google OAuth**: Verified via `@pollar/privy-adapter` / `@privy-io/react-auth` on the frontend and cryptographic verification of Privy JWTs (`accessToken`) against Privy JWKS (`https://auth.privy.io/api/v1/apps/${PRIVY_APP_ID}/jwks.json`) or configured `PRIVY_VERIFICATION_KEY` on `POST /api/auth/privy-sync` (returns `503` if Privy is unconfigured). User identity `sub` comes strictly from the verified JWT, never an unverified request body.
     - **Development Sandbox (`ALLOW_DEV_SANDBOX`)**: Explicit test-only authentication (`POST /api/auth/sandbox`) allowed **only** when `NODE_ENV !== "production"` and `ALLOW_DEV_SANDBOX !== "false"` (default disabled in production). Issues a real CSPRNG session for one of the three isolated test personas (`Alice`, `Bob`, `Charlie`) marked `isSandbox: true`.

2. **Wallet Identity (`wallets`, `primaryWalletAddress`, `walletCustody`)**
   - TrustFlow **never** creates custodial Stellar keypairs on the server or handles raw user secret keys.
   - `walletCustody` can be `"privy_embedded"` (server-coordinated idempotent Privy embedded Stellar wallet), `"external_wallet"` (linked via `@creit.tech/stellar-wallets-kit` + single-use SEP-53 Ed25519 ownership challenge bound to `APP_ORIGIN`), `"dev_sandbox"` (non-production persona only), or `"none"`.
   - Direct address-only wallet linking (`POST /api/auth/wallet/link`) is permanently disabled (`410 LEGACY_WALLET_LINK_DISABLED`).

3. **Agreement Participation (`payer`, `recipient`, `approver`)**
   - Every `/api/agreements*` route requires a valid authenticated session (`401 Unauthorized` otherwise).
   - Agreement queries (`GET /api/agreements`, `GET /api/agreements/:id`) return only agreements where the authenticated caller matches `payer`, `recipient`, or `approver` (by `walletAddress` or `user.id`).
   - Transitions validate both **party membership** and **exact role** (`403 Forbidden` if unauthorized).

---

## 4. Agreement Lifecycle & State Machine (Phase 1)

### Canonical Hash & Term Immutability
- `terms` are canonicalized using RFC 8785 lexicographic JSON key sorting and hashed with SHA-256 (`canonicalHash`).
- `canonicalHash` is always computed and verified server-side on creation and every acceptance.
- Once either party accepts (`payerAccepted` or `recipientAccepted`), `terms` are **immutable** unless both parties are pre-acceptance/pre-funding and an explicit revision resets acceptance and increments `version`.

### Allowed Phase 1 Transitions
| Endpoint | Allowed From | Caller Role | Next State / Effect |
| --- | --- | --- | --- |
| `POST /api/agreements` | *(new)* | `PAYER` or `RECIPIENT` (not self-payment) | `DRAFT` or `CREATED`; server computes `canonicalHash`, initializes `version: 1` |
| `POST /api/agreements/:id/accept` | `CREATED` | `PAYER` or `RECIPIENT` (matching role) | Sets acceptance flag + verifies `canonicalHash`; transitions to `READY_FOR_FUNDING` when both accepted |
| `POST /api/agreements/:id/request-changes` | `DRAFT`, `CREATED` (or `FULFILMENT_SUBMITTED` if funded) | Participant (`PAYER`/`RECIPIENT` pre-funding; `APPROVER` post-funding) | Pre-funding: updates draft terms/increments `version` & resets acceptance (`CREATED`); Post-funding: returns `FULFILMENT_SUBMITTED` → `FUNDED` with `rejectionReason` |
| `POST /api/agreements/:id/fulfil` | `FUNDED` | `RECIPIENT` only | Transitions `FUNDED` → `FULFILMENT_SUBMITTED` |
| `POST /api/agreements/:id/approve` | `FULFILMENT_SUBMITTED` | `APPROVER` only | Transitions `FULFILMENT_SUBMITTED` → `APPROVED` |
| `POST /api/agreements/:id/cancel-request` | Active non-terminal | `PAYER` or `RECIPIENT` | Sets `cancelRequest` (`REQUESTED_BY_PAYER` / `REQUESTED_BY_RECIPIENT`) |
| `POST /api/agreements/:id/cancel-withdraw` | Active with `cancelRequest` | Original requester only | Resets `cancelRequest` → `NONE` |
| `POST /api/agreements/:id/cancel-confirm` | Pre-funding (`DRAFT`, `CREATED`, `READY_FOR_FUNDING`) with `cancelRequest` | Counterparty only | Transitions to `CANCELLED` (post-funding refund requires Phase 2 on-chain execution → `501`) |
| `POST /api/agreements/:id/fund` / `release` / `refund` | Any | Any | **Blocked in Phase 1 (`501 Not Implemented`)** until Trustless Work V1 on-chain verification is integrated in Phase 2 |

Optimistic concurrency is enforced via `expectedVersion` (if provided) and repository write locking, returning `409 Conflict` on stale updates.

---

## 5. Persistence, Concurrency & Deployment Boundaries

- `FileAgreementRepository` and `FileAuthRepository` accept an explicit `dataDir` path (default `process.env.DATA_DIR || path.resolve(process.cwd(), ".data")`).
- All per-file writes go through a process-local promise queue + atomic temp-file write + rename (`fs.writeFileSync` + `fs.renameSync`) to prevent partial writes.
- Cross-store critical sections (such as external wallet SEP-53 challenge verification + global uniqueness linking, and wallet unlink vs. agreement creation) are serialized in-process via `KeyedOperationLock` (`backend/src/repositories/operationLock.ts`).
- **Single-process constraint:** TrustFlow currently supports strictly **one Node.js process/instance** with a persistent `DATA_DIR` volume. Multiple replicas or Node cluster workers must not share `.data/*.json` files; horizontal scaling requires a later migration to a transactional database. See `docs/DEPLOYMENT_AND_WALLETS.md` for full operational constraints and the external Stellar wallet capability matrix.
- Automated tests instantiate repositories and Express apps against `fs.mkdtempSync(path.join(os.tmpdir(), "trustflow-test-"))` and clean up after execution — guaranteeing `.data/*.json` is never polluted by test runs.

---

## 6. AI Assistant Architecture & Privacy Model

- **Development model vs Runtime model**:
  - Development in Google AI Studio Build Mode uses **Gemini 4 Hydrogen** (build environment only; not invoked by application code).
  - TrustFlow application runtime uses **Gemini 3.8 Flash** (`GEMINI_MODEL=gemini-3.8-flash` in centralized server configuration).
- **Server-side only**: `GEMINI_API_KEY` is read strictly on the server and never exposed to Vite (`VITE_*`) or frontend bundles.
- **No silent model substitution**: If `gemini-3.8-flash` is unavailable or `GEMINI_API_KEY` is unset, TrustFlow never substitutes another model silently. It falls back to a deterministic rules engine (`fallbackDraft` / `fallbackCheck`) which returns `CLARIFICATION_REQUIRED` whenever prompt details (amount, deliverable scope) are missing or ambiguous.
- **Controls, Quotas & Privacy**:
  - Free-tier usage is subject to Google AI Studio Gemini API rate and quota limits (not unlimited).
  - Server enforces per-client/user request rate limiting (`AI_RATE_LIMIT_MAX` per window), input character caps (`AI_MAX_INPUT_CHARS`), `maxOutputTokens` caps (`AI_MAX_OUTPUT_TOKENS`), and strict timeouts (`AI_TIMEOUT_MS`).
  - Inputs sent to Gemini are sanitized to strip email addresses, Stellar public keys (`G...`), and extraneous personal identifiers before model invocation. Free-tier API prompts may be subject to Google's free-tier data-use terms, so sensitive PII/financial secrets must never be forwarded.
