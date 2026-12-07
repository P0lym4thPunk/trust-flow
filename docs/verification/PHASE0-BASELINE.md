# Phase 0 — Baseline Audit Record

**Audit date:** 2026-12-07  
**Repository:** `P0lym4thPunk/trust-flow`  
**Working branch:** `workspace`  
**Default/production branch:** `main`  
**Code baseline:** `d78975eb4c5f9e4be73f4c13e950955c71c0c906`  
**Current documentation head at report creation:** `2f37721bdb55df184e3d28a895d5bebf04d46773`  
**Status:** Remote source inspection substantially completed; local lint/test/build execution remains unverified.

This report records observed repository facts, not intended future behaviour. Follow [plan2.md](../../plan2.md) for the ordered work and acceptance criteria.

---

## 1. Repository and branch baseline

- Public GitHub repository: `P0lym4thPunk/trust-flow`.
- Default branch: `main`.
- Working branch: `workspace`.
- The code baseline before this documentation work was commit `d78975e` (Privy-only auth refactor).
- The plan and playbook were added to `workspace`; no source application files were changed in this documentation pass.
- Both `main` and `workspace` currently have branch protection disabled, with no required status checks. This is recorded as a governance risk only; repository protection settings were not changed.
- No root `README.md` was present in the inspected root listing.
- No `.github/workflows/` directory was present in the inspected root listing, so no repository CI workflow was found in that location.
- The repository contains `bun.lock` and `package.json`; no npm lockfile appeared in the root listing. The canonical install/package-manager convention is not yet documented and should be settled before onboarding contributors. Do not create a second lockfile casually.
- `package.json` scripts:
  - `dev`: `tsx server.ts`
  - `dev:cf`: `vite --port 3000`
  - `lint`: `tsc --noEmit`
  - `test`: `tsx --test tests/**/*.test.ts`
  - `build`: `npm run build:client`
  - `build:client`: `vite build`
  - D1 migration scripts exist for local and remote targets.

## 2. Runtime architecture observed

### Local runtime

- `server.ts` creates an Express server, loads dotenv, mounts the API module from `backend/src/index.ts` under `/api`, and mounts Vite middleware in non-production mode.
- `backend/src/index.ts` composes the Express services and routes.
- The local runtime defaults to `FileAuthRepository` and `FileAgreementRepository`, rooted at `DATA_DIR` (default `.data`).
- JSON file writes are serialized within the process. The operation lock is also process-local. Existing deployment documentation warns that this persistence model is single-process only.

### Worker runtime

- Worker entry: `backend/src/worker/index.ts`.
- Worker composition: `backend/src/worker/app.ts`.
- Worker router: `backend/src/worker/router.ts`.
- The Worker uses D1 repositories when the `DB` binding exists.
- `wrangler.jsonc` currently names the Worker `trustflow-testnet`, uses D1 binding `DB` for database `trustflow-testnet`, and points at Stellar Testnet Horizon.
- Existing deployment documentation and earlier live-worker notes have contained naming/origin discrepancies. Cloudflare control-plane reconciliation remains deferred as instructed.
- Worker environment types do not currently declare a dedicated `TRUSTLESS_WORK_API_KEY` binding. The current Trustless Work adapter has a `process.env` fallback, which needs an explicit Worker-safe binding design before integration.

## 3. Authentication and identity findings

- `src/lib/auth/pollarPrivy.ts` configures the Pollar Privy adapter with `loginMethods: ["email", "google"]`.
- `src/components/AuthModal.tsx` exposes email OTP and Google sign-in through the Privy lifecycle.
- `src/lib/auth/privyLifecycle.ts` contains email OTP, Google OAuth, Privy identity synchronisation, account linking and wallet lifecycle logic.
- Backend authentication is composed through `AuthService`, `JwtVerifierService`, and `PrivyClientService`.
- D1 schema includes `users`, `user_wallets`, `sessions`, `privy_provisioning`, and `wallet_challenges`.
- `users` has one `email` field and `provider_subject`; there is no separate verified-email association table in the current migration set.
- `user_wallets` models linked wallets, including verification method and active/unlinked state.
- Google is configured as a frontend Privy login method in source. Actual login against the configured Privy app/environment has not been performed in this audit.
- Email invitations and invitation-claim records are not present in the current migration set.

**Implication:** The current code has meaningful Privy identity and wallet foundations, but it does not yet implement the full confirmed V1 identity alias and email-invitation model.

## 4. Agreement and persistence findings

- Agreement service: `backend/src/services/agreement.service.ts`.
- Local and D1 agreement repositories exist.
- Current terms are canonicalised and hashed; the agreement record carries a current `version`, `canonicalHash`, payer/recipient acceptance flags and activity history.
- Current status model includes `DRAFT`, `CREATED`, `READY_FOR_FUNDING`, `FUNDED`, `FULFILMENT_SUBMITTED`, `APPROVED`, `RELEASED`, `REFUNDED`, `CANCELLED`, and `DISPUTED`.
- The current D1 schema has an `agreements` table and `agreement_activity`, but no dedicated immutable agreement-version or per-party acceptance-record tables.
- The current agreement table has `created_by_user_id`; participant relationship resolution is not yet the complete internal-account model required by V1.
- There are no invitation, waitlist, or dispute-evidence tables in the inspected migrations.
- `READY_FOR_FUNDING` is reached after both acceptance flags are true; user-facing language should explain that funding is still outstanding.
- Current service logic includes post-funding fulfilment/request-changes behaviour that must be reviewed against the confirmed V1 rule: funded agreement terms are immutable and cannot be edited.

## 5. Escrow and transaction findings

- `backend/src/adapters/trustlessWork.adapter.ts` currently exposes a parameter interface and configuration check, but `prepareEscrowCreation()` and `verifyEscrowState()` return `501 PHASE_2_REQUIRED`.
- `backend/src/controllers/escrow.controller.ts` returns `501` for escrow execution operations.
- `GET /api/escrow/tx/:hash/verify` uses `StellarRpcAdapter` to query Horizon for a transaction. This is not a complete Trustless Work escrow implementation.
- No Trustless Work funding, approval, freelancer release, fee distribution, refund or dispute transaction was proven in this audit.
- The custom Soroban implementation exists under `contracts/trustflow-escrow/`, but it is not the selected V1 escrow authority. Keep it deferred unless the owner changes scope.

## 6. Frontend findings relevant to Phase 1

- `LandingPage.tsx` contains an illustrative four-stage agreement preview. It shows a single happy path, includes a placeholder title (“Product UI & Landing Page”), and does not yet provide the requested swipeable success/failure card-stack preview.
- The landing-page preview does not show the complete agreed fee/net breakdown.
- The landing-page copy and accordion content require review against the current fee and dispute decisions.
- `AgreementDetailRoom.tsx` currently displays “Platform fee 1% (paid by funder)”, which conflicts with the confirmed fee model where the 1% platform fee and applicable 0.3% protocol fee are deducted from escrow on release.
- The agreement detail UI still presents participant wallet addresses as prominent identifiers. This is not yet the confirmed email-first recipient interaction.
- The UI needs explicit failure and recovery states, not just successful progress states.

No frontend files were changed in this audit.

## 7. Tracked local data

The tracked `.data/` directory currently contains:

- A synthetic sandbox agreement record.
- A synthetic sandbox user record.
- An empty sessions record.

The inspected records are labelled as development sandbox data; no private keys or secret credentials were found in those files. The agreement/user fixture includes public-looking Stellar test addresses and a sandbox email identity. Do not treat this as real user data.

**Risk:** `.data` is also the default local runtime persistence directory, and it is currently tracked by Git. Future local activity could write real user data into a tracked directory. Decide whether to remove the runtime directory from Git and preserve fixtures separately. Do not rewrite Git history or delete data until fixture usage and history are reviewed.

The root `.gitignore` currently ignores `.env*` except `.env.example`, build output, Wrangler state, logs and databases, but does not ignore `.data/`.

## 8. Existing documentation conflicts

The following documents existed before this playbook:

- `docs/architecture/ARCHITECTURE.md`
- `docs/architecture/DECISIONS.md`
- `docs/architecture/ROADMAP.md`
- `docs/phases/PHASE-1.md`
- `backend/README.md`
- `docs/DEPLOYMENT_AND_WALLETS.md`
- `docs/CLOUDFLARE_MIGRATION.md`

Some are useful historical records, but their current guidance is not fully aligned:

- Some architecture/backend README text describes approval and release as one approver action.
- Some deployment/roadmap text describes timeout-triggered refund behaviour not established for the selected Trustless Work V1 model.
- Historical Phase 1 docs refer to legacy standalone Email OTP and Google authentication environment variables; the current frontend routes those methods through Privy.
- Existing UI text describes the 1% platform fee as paid by the funder, contrary to the current owner decision.
- Some docs describe the custom contract or Cloudflare Worker without distinguishing prototype/deployment documentation from the selected V1 Trustless Work boundary.

Preserve historical implementation records. Reconcile current operational guidance rather than deleting history.

## 9. Vercel deployment guard

- Vercel project `trust-flow` is linked to this GitHub repository.
- The initial `plan2.md` commit `f7e7a927` automatically created one Vercel deployment for branch `workspace`. Vercel returned state `READY`, target `null` (preview), with no production target.
- The production deployment observed in history was tied to `main` at code commit `d78975e`.
- After the first preview appeared, the project was updated with `previewDeploymentsDisabled: true`.
- Subsequent commits adding `docs/DEVELOPER_PLAYBOOK.md` and updating `plan2.md` did not create additional workspace deployments. Deployment history still shows only the original preview.
- No production deployment was triggered by the documentation commits.
- The Vercel read tool does not expose the preview-disable flag in its project response, so the strongest available confirmation is the successful settings update plus the absence of new preview deployments after later commits. Confirm the setting in the Vercel dashboard when convenient.

**Important:** The initial plan commit did create a preview deployment. This was not intended. It was not a production deployment and did not change the production branch or custom domain. Future workspace commits are currently not producing previews. Commits to `main` remain a separate production risk because `main` is the production branch and is not protected; no changes were made to it.

## 10. Verification commands and current status

The historical `docs/phases/PHASE-1.md` records prior TypeScript, build and test passes. Those results are not a current baseline run.

| Check | Status in this audit |
|---|---|
| Repository and branch inspection | Inspected |
| Root/package structure | Inspected |
| Local vs Worker runtime | Inspected from source |
| Current auth/identity implementation | Inspected from source |
| Agreement schema and migration inventory | Inspected from source |
| Trustless Work adapter boundary | Inspected from source |
| UI success/failure and fee gaps | Inspected from source |
| Tracked `.data` snapshot | Inspected; synthetic sandbox fixture |
| Vercel preview guard | Updated; subsequent commit history shows no new workspace preview |
| `npm run lint` | Not run in this remote source-only audit |
| `npm test` | Not run in this remote source-only audit |
| `npm run build` | Not run locally; Vercel produced a READY preview for the initial plan commit |
| Live Privy email OTP / Google sign-in | Not verified |
| Live Testnet escrow transaction | Not verified |
| Cloudflare remote configuration/migrations | Deferred; no changes made |

### Immediate next actions

1. At a local development environment, run lint, tests and build against the current `workspace` head and record exact output.
2. Review the existing docs and update current guidance while preserving historical phase records.
3. Decide safe handling of tracked `.data` fixtures before real user data is used.
4. Refine this playbook if local setup or command execution reveals differences.
5. Continue to the next Phase 0 task only after the current task's acceptance criteria are satisfied.

