# TrustFlow Developer Playbook

**Purpose:** Practical entry point for developers working on TrustFlow.  
**Current working branch:** `workspace`  
**Repository:** `P0lym4thPunk/trust-flow`  
**Plan:** [plan2.md](../plan2.md)  
**Last verified baseline:** `c3019de8c32fa71326d52b59d9c35dc88587f254`  
**Status:** The Phase 0 install, lint, build, test suite and local HTTP smoke check passed in the isolated Vercel Sandbox. A separate clean clone also completed the frozen install, lint, build and all 72 tests. See [the Phase 0 verification report](verification/PHASE0-BASELINE.md). Independent second-person review is deferred to pre-release acceptance.

---

## 1. Product purpose and V1 boundaries

TrustFlow is a web application for clients and freelancers to agree on service work and use a Stellar escrow workflow to protect payment.

The confirmed V1 direction is Testnet-first and uses Trustless Work V1 as the sole escrow authority. The product's intended release sequence is:

1. Client and freelancer accept the same immutable agreement version.
2. Client funds the agreement through the verified escrow flow.
3. Freelancer submits the agreed work/deliverables.
4. Client reviews and signs approval.
5. Freelancer sees the verified approval and separately signs the release/claim action.
6. TrustFlow marks the payment released only after independently verifying the on-chain result.

This lifecycle and signing model is owner-approved as **OD-01** in [`docs/OWNER-DECISION-REGISTER.md`](OWNER-DECISION-REGISTER.md). The client is the V1 approver and never signs to receive funds; the freelancer is the recipient and releaser. The Trustless Work role/wallet mapping remains unverified until the Testnet PoC proves it.

The escrow integration is currently a boundary/stub, not a completed financial workflow. Do not describe funding, release, fee deductions, refunds, or dispute resolution as live until the corresponding Testnet behaviour has been proven.

### Confirmed product boundaries

- Privy-based email OTP and Google authentication; no email/password.
- Privy DID is the canonical authenticated identity.
- Verified email is the normal in-app participant lookup and invitation method.
- Recipient input is intended to accept either email or a Stellar address.
- Embedded and externally linked Stellar wallets are associated identifiers/wallets for an internal account, not separate people.
- Both parties accept the same agreement version/hash; immutable acceptance history is a V1 requirement.
- Funded agreement terms cannot be edited. A change requires the documented dispute/resolution process (no cancel endpoint or timeout refund is verified) and, if needed, a new agreement.
- No chat, usernames, public participant directory, or marketplace in V1.
- Founder is the initial human dispute reviewer under a documented process. AI may summarise evidence but cannot decide or release funds.
- Cloudflare control-plane work is deferred until the owner is at their PC.
- No Mainnet launch or deployment is authorised by this plan.

See [plan2.md](../plan2.md) for the full sequence, checklists, open decisions, and acceptance gates.

---

## 2. Repository map

| Path | Responsibility |
|---|---|
| `src/` | React 19 + Vite frontend |
| `src/components/` | Landing page, auth modal, agreement workspace/detail/list, wallet picker |
| `src/lib/auth/` | Privy/Pollar adapter, auth context and Privy lifecycle coordination |
| `src/lib/stellar/` | Stellar wallet integration helpers |
| `src/types/` | Frontend domain types |
| `backend/src/types/` | Backend domain types and application errors |
| `backend/src/config/` | Runtime, auth, AI, origin and network configuration |
| `backend/src/routes/` | Express API route registration |
| `backend/src/controllers/` | HTTP controller handlers |
| `backend/src/services/` | Agreement, auth, AI, hashing, JWT and Privy services |
| `backend/src/repositories/` | File/JSON and Cloudflare D1 persistence implementations |
| `backend/src/adapters/` | Stellar RPC and Trustless Work integration boundaries |
| `backend/src/worker/` | Cloudflare Worker entry point, D1-backed app and Fetch API router |
| `backend/migrations/` | D1 SQL migrations |
| `contracts/trustflow-escrow/` | Custom Soroban escrow prototype; not the selected V1 escrow authority |
| `tests/` | Unit, integration, lifecycle, auth, security and Worker/D1 tests |
| `docs/architecture/` | Existing architecture, decisions and roadmap documents |
| `docs/phases/` | Historical phase implementation/verification record |
| `docs/` | Deployment, wallet and Cloudflare operational notes |
| `.data/` | Ignored local JSON persistence path; runtime data must never be committed. It is created automatically when the local repositories initialize. |

The repository currently has no root README. This playbook is the contributor entry point, not a replacement for every specialist document. Existing architecture and deployment documents must be reconciled with current product decisions where they are stale.

---

## 3. Runtime architecture

There are two runtime paths. Do not confuse them.

### Local Node/Express runtime

- `npm run dev` runs `tsx server.ts`.
- `server.ts` loads dotenv, creates the Express server, mounts the consolidated API module from `backend/src/index.ts` under `/api`, and mounts Vite middleware for the client.
- `backend/src/index.ts` creates the service graph: repositories, JWT verifier, Privy client, auth service, agreement service, AI service, Stellar RPC adapter and Express routes.
- The default local repositories are `FileAuthRepository` and `FileAgreementRepository`, using `DATA_DIR` or the repository's `.data` directory.
- JSON persistence uses file-level write serialization and atomic file replacement. The operation lock is process-local.
- The local JSON persistence model is single-process only. Do not run multiple Node processes/replicas against the same data directory.

### Cloudflare Worker/D1 runtime

- Worker entry: `backend/src/worker/index.ts`.
- Worker service graph: `backend/src/worker/app.ts`.
- API routing: `backend/src/worker/router.ts`.
- When `DB` is bound, the Worker uses `D1AuthRepository`, `D1AgreementRepository`, and `D1AiRateLimiter`.
- Static assets are served through the `ASSETS` binding.
- The Worker requires a D1 binding unless repositories are explicitly injected for tests.
- `wrangler.jsonc` currently names the Worker `trustflow-testnet`, configures D1 database `trustflow-testnet`, and points at Stellar Testnet Horizon. The canonical live Worker name/origin has previously been inconsistent with other deployment notes. Do not change or deploy Cloudflare configuration as part of ordinary development; reconcile it only when the owner is at their PC and authorises that work.
- The Worker environment interface currently declares Privy, Stellar, AI, session and D1 values. It does not currently declare a Trustless Work API key binding. The Trustless Work adapter's current fallback reads `process.env`, which is not a suitable Worker secret-binding strategy; resolve this explicitly during escrow integration.

### Important distinction

The Worker and local Express runtimes share domain services but use different persistence adapters and runtime configuration. A test against the file repository does not prove D1 behaviour; a D1 test does not prove a deployed Worker is configured correctly.

### Frontend-to-backend request map

- React mounts through `src/main.tsx` into `src/App.tsx`. App owns the landing/app switch, active tab, selected agreement, current agreement list and top-level wallet picker.
- Unauthenticated/early-entry view: `LandingPage`. Authenticated app view: `NavigationShell`, with Workspace, My payments, In progress and Completed tabs. Selecting an agreement opens `AgreementDetailRoom`; Workspace uses `ConversationalWorkspace`; list tabs use `AgreementListView`.
- `AuthProvider` / `AuthContext` owns the `PrivyLifecycleController`. It loads capabilities, restores a stored TrustFlow session through `GET /api/auth/me`, and exposes `authenticatedFetch` to attach the TrustFlow Bearer token and perform guarded 401 recovery.
- After authentication, `App.tsx` loads the current user's agreements with `GET /api/agreements`. Agreement creation in `ConversationalWorkspace` posts to `POST /api/agreements`. AI drafting and clarity checks call `POST /api/ai/draft` and `POST /api/ai/check`.
- `AgreementDetailRoom` posts lifecycle actions to `/api/agreements/:id/accept`, `request-changes`, `fulfil`, `approve`, `cancel-request`, `cancel-withdraw` and `cancel-confirm`. It sends `expectedVersion` on each mutation and sends the displayed canonical hash on acceptance.
- No email invitation endpoint or email delivery integration is present in the current route set. The current agreement composer validates a Stellar address for the counterparty; this is not the owner-approved email-first recipient experience.
- No freelancer release/claim action is currently wired from the agreement detail UI. The UI describes settlement as pending Phase 2; backend fund/release/refund execution routes return 501.

### Backend composition and route map

- Local Express: `server.ts` mounts `createApiModule()` under `/api`. `backend/src/index.ts` composes file repositories, services, adapters and Express routers.
- Worker: `backend/src/worker/index.ts` handles the Fetch request and static `ASSETS` binding; `backend/src/worker/app.ts` composes services and D1 repositories; `backend/src/worker/router.ts` implements the API routing separately from Express. Keep both route implementations behaviourally aligned.
- Auth routes: capabilities; Privy sync; development sandbox login; session restore/logout; SEP-53 external wallet challenge/verify/unlink. Capabilities and session restore are readable without a valid session; protected wallet operations require authentication. Privy sync verifies the provider token in the service. Sandbox login is rejected in production by the service configuration.
- Agreement routes: authenticated list/get/create, acceptance, pre-funding changes, fulfilment submission, approval and cancellation request/withdraw/confirm. Funding, release and refund are explicit 501 gates.
- AI routes: authenticated model info, draft and check. AI is a drafting/clarity aid, not an agreement signer, dispute adjudicator or fund controller.
- Escrow routes: authenticated prepare/fund/fulfil/release stubs return 501. The transaction-hash verification helper queries Stellar Horizon; it does not prove Trustless Work escrow creation, funding, approval or release.
- Tests are organised across six files: Worker/D1 repositories and runtime; counterparty acceptance/hash; frontend Privy lifecycle; auth/wallet provisioning; Phase 1 security/lifecycle; and Phase 2 remediation. The current verified test run discovers 72 tests across 22 suites.

### Source behaviour that must not be mistaken for the approved V1 contract

- Creating a `CREATED` agreement currently marks the creator's side (payer or recipient) accepted immediately. The owner-approved V1 requires explicit acceptance by both parties of the same version/hash; creation must not silently stand in for a separate acceptance unless the product owner explicitly changes that rule.
- The current record stores mutable current terms/hash/version, two acceptance booleans and an activity array. It does not preserve immutable version snapshots or separate per-party acceptance records.
- The current pre-funding change service rejects an `updatedTerms` payload once either party has accepted (`TERMS_IMMUTABLE_AFTER_ACCEPTANCE`). The owner-approved V1 calls for a new pre-funding version and renewed acceptance; this needs a deliberate implementation change rather than inheriting the current guard.
- After work submission, the current `request-changes` action lets the approver return the status from `FULFILMENT_SUBMITTED` to `FUNDED` and record a rejection reason, without changing terms. The owner has not yet approved this post-funding rework/rejection path; keep it out of the new V1 flow until decided.
- `APPROVED` is currently an off-chain database lifecycle status. It is not proof of an on-chain client approval. The separate freelancer release/claim step, idempotent `APPROVED_AWAITING_FREELANCER_RELEASE` recovery state (earlier named `APPROVED_AWAITING_RELEASE`) and chain reconciliation are not implemented.
- `DISPUTED` exists in the TypeScript status union, but the current service has no dispute transition/evidence workflow. A cancellation request is not a dispute adjudication or a refund.
- `READY_FOR_FUNDING` means both acceptance flags are true; it does not mean escrow has been funded. A UI statement that funds are held is not proof of an on-chain escrow in the current stubbed integration.

---

## 4. Development commands

The current `package.json` defines the following scripts. The root has `bun.lock` as its only lockfile; `package.json` has no `packageManager` or `engines` field. **Bun is the repository's canonical package/lockfile manager by repository evidence.** The verified sandbox run used Node `22.23.5` and Bun `1.4.5`; these versions are not yet pinned in `package.json`. Use Bun for dependency installation and lockfile updates, and do not create a competing `package-lock.json`.

The current `package.json` defines:

| Command | What it does |
|---|---|
| `npm run dev` | Starts local Express + Vite middleware through `server.ts` |
| `npm run dev:cf` | Starts Vite on port 3000 using the repository's Vite configuration |
| `npm run lint` | Runs `tsc --noEmit` |
| `npm test` | Runs TypeScript tests through `tsx --test tests/**/*.test.ts` |
| `npm run build` | Runs `npm run build:client` |
| `npm run build:client` | Runs `vite build` |
| `npm run preview` | Runs Vite preview |
| `npm run cf:d1:migrate:local` | Applies Wrangler D1 migrations locally |
| `npm run cf:d1:migrate:remote` | Applies Wrangler D1 migrations remotely |

**Verification order matters:** the test suite includes a Worker-runtime test that expects generated output under `dist/`. Build before running tests. The verified sequence is:

```bash
bun install --frozen-lockfile
bun run lint
bun run build
bun run test
```

The baseline run used Node `22.23.5` and Bun `1.4.5`. It completed with lint passing, the Vite/Worker build passing, and 72 tests across 22 suites passing. See the verification report for warnings and the first parallel-run ordering failure.

Do not run remote D1 migrations, `wrangler deploy`, Vercel deployment commands, or other infrastructure-changing commands without explicit authorisation.

The repository's historical `docs/phases/PHASE-1.md` remains historical evidence. Current executable results are recorded in [the Phase 0 verification report](verification/PHASE0-BASELINE.md).

---

## 5. Authentication and identity

### Current implementation observed in source

- Frontend Privy integration is configured through `src/lib/auth/pollarPrivy.ts`.
- The Pollar Privy adapter is created with `loginMethods: ["email", "google"]` when `VITE_PRIVY_APP_ID` is configured.
- `AuthModal.tsx` exposes email OTP and Google sign-in through the Privy lifecycle controller.
- `src/lib/auth/privyLifecycle.ts` coordinates email code, Google OAuth, session synchronisation, account linking and wallet lifecycle.
- Backend authentication verifies Privy JWTs through `JwtVerifierService` and synchronises the authenticated Privy subject through `AuthService` and `PrivyClientService`.
- Backend issues TrustFlow session tokens after provider verification; application API requests use the TrustFlow session.
- Embedded wallet provisioning is coordinated through Privy server-side APIs with idempotency/recovery records.
- External Stellar wallet linking uses a server-issued SEP-53 challenge and cryptographic signature verification. Direct address-only linking is disabled.
- The D1 schema includes `users`, `user_wallets`, `sessions`, `privy_provisioning`, and `wallet_challenges`.

### Current gaps against the confirmed product identity model

- The current `users` table has one `email` column, not a separate multi-email identity association table.
- `user_wallets` records linked wallets, but the current agreement participant fields still include Stellar addresses and the agreement record only has `created_by_user_id`; the complete participant-to-internal-account model is not yet established.
- Email invitations and their claim/recovery lifecycle are not present in the current migration set.
- A database lookup by email exists, but this does not by itself prove verified-email ownership, invitation claiming, or safe account linking.
- Google is declared as a Privy login method in frontend code. Actual sign-in still requires verification against the configured Privy app/environment; source configuration alone is not end-to-end proof.

Do not create duplicate accounts for one person when they use different login or wallet methods. Do not auto-merge two accounts based only on a matching email or wallet string. Identifier linking must be authenticated and ownership-verified.

Never store private keys, seed phrases, raw OTPs, or provider secrets in the frontend, repository, logs, or test fixtures.

---

## 6. Agreements and current lifecycle

### Current implementation observed

- Agreement logic is in `backend/src/services/agreement.service.ts`.
- Repository abstractions include file and D1 implementations.
- Agreement terms are canonicalised and hashed server-side.
- Current agreement records include a mutable `version`, `canonicalHash`, payer/recipient acceptance flags, status, activity history and transaction hash fields.
- The service has create, accept, request-changes, fulfil, approve and cancellation operations.
- Current state names include `DRAFT`, `CREATED`, `READY_FOR_FUNDING`, `FUNDED`, `FULFILMENT_SUBMITTED`, `APPROVED`, `RELEASED`, `REFUNDED`, `CANCELLED` and `DISPUTED`.
- `READY_FOR_FUNDING` means both parties have accepted in the current model. User-facing language should say “Awaiting funding”.
- The current persistence model stores the current agreement terms/hash/version and acceptance flags. It does not yet provide the full immutable version history and separate acceptance records required by V1.
- The current migration set has no dedicated invitation, agreement-version, acceptance-record, waitlist, or dispute-evidence tables.

### Required V1 rules

- Both parties accept the same immutable version/hash.
- Acceptance evidence is stored separately and cannot be overwritten.
- Pre-funding term changes create a new version and require both parties to accept that version.
- After funding, terms cannot be edited through UI, API, service or repository. A change requires a dispute + resolver distribution (no verified cancel endpoint or timeout refund) and a new agreement if needed.
- An agreement that has been invited but not claimed must not appear as if it is already an accepted participant agreement.
- Workflow state and chain financial state must be represented separately; the chain is authoritative for funding/release/refund after escrow integration.
- A submitted transaction is not a confirmed transaction. Verify on-chain before showing final success.
- Client approval and freelancer release are separate authorizations (OD-01). Approval never pays the freelancer and the client never signs to receive funds.
- `APPROVED_AWAITING_FREELANCER_RELEASE` survives a failed release. Retry repeats only release, with idempotency, and must not repeat approval or pay twice.
- Rejection, client silence and deadline expiry move no funds: no automatic release, refund or cancellation. Do not promise a timeout outcome.

The current service permits some post-funding request-change behaviour for submitted fulfilment. This is not the agreed V1 funded-term edit model and must be reviewed before it is reused in the new flow.

---

## 7. Trustless Work and Stellar integration boundary

### Current state

- `backend/src/adapters/trustlessWork.adapter.ts` currently exposes a parameter type and configuration check, but `prepareEscrowCreation()` and `verifyEscrowState()` throw `501 PHASE_2_REQUIRED`.
- `backend/src/controllers/escrow.controller.ts` returns `501` for financial execution operations.
- The transaction verification endpoint uses `StellarRpcAdapter` to query Stellar Horizon for a transaction hash. This does not implement Trustless Work escrow creation/funding/release.
- The Worker environment type currently lacks a dedicated Trustless Work API key binding.
- The custom Soroban contract in `contracts/trustflow-escrow/` is a separate prototype. It is not the selected V1 escrow authority.

### Rules for future integration

- Pin the exact Trustless Work V1 API host/version, endpoint paths, deployed contract identity and network before coding.
- Keep Trustless Work as the single escrow authority for V1.
- Do not assume a source branch or role model proves deployed contract behaviour. A deployed Testnet transaction and contract identity evidence are required.
- Prove client approval and separate freelancer release/claim with two distinct signing actors.
- Verify the actual transaction source account, signer, fee payer, destination, token movements, platform fee and protocol fee.
- Verify retries, idempotency, delayed confirmation and reconciliation.
- Do not introduce a server-side release key for the chosen two-party model.
- Keep Stellar network fees in XLM separate from the percentage fee model.
- Do not mark funding, approval, release or refund successful based only on an API response or a user-supplied transaction hash.

---

## 8. Fees

The confirmed intended model is:

- Agreed job value equals the amount funded into escrow.
- No gross-up; no extra charge is added to the client's funding amount.
- TrustFlow platform fee: 1%.
- Trustless Work protocol fee: 0.3% if applicable.
- Both are deducted from escrow on release under the agreed model.
- Example: $500 agreed/funded; $5 platform fee; $1.50 protocol fee; $493.50 freelancer net.
- Stellar network transaction fees in XLM are separate and paid by the transaction signer unless a sponsored arrangement is actually proven.

This is the product decision, not proof of deployed fee distribution. The former “1% (paid by funder)” copy was corrected in the Stage 1 claims audit. The landing page now states the deduction model and $500 example; the agreement detail view labels the model as intended and not Testnet-verified. Dynamic fee and net-payout disclosure before both parties accept and before release remains a Phase 3 requirement.

---

## 9. Public UI and lifecycle preview

The landing page now uses a static intended-flow panel and a public, swipeable nine-scenario lifecycle card stack. The old 2.9-second auto-advancing preview was removed. The stack provides previous/next buttons, numbered scenario controls, arrow-key navigation and pointer swipe; it respects reduced-motion settings and makes no API calls. Each card is labelled documented, inferred or unproven and explains visible state, funds, next actor and recovery/limitation. A source-level test guards against adding API calls or automatic progression.

The current agreement detail UI shows participant wallet addresses, a simplified agreement state, activity and technical transaction references. It must not be mistaken for the final email-first identity experience or the verified financial lifecycle.

The current public preview is synthetic and read-only. It does not create agreements, send invitations, connect wallets, or call funding, approval, release, refund or dispute APIs. Public copy now qualifies the fee model, founder-led dispute review, unverified login availability, Testnet-only status and unavailable funding/release. The authenticated agreement detail UI still shows wallet addresses rather than the final email-first identity experience; this remains deferred.

---

## 10. Persistence and migrations

- Local Node persistence: `FileAuthRepository` and `FileAgreementRepository`, rooted at `DATA_DIR` (default `.data`).
- Worker persistence: D1 repositories through the `DB` binding.
- Current migrations: `0001_init.sql` and `0002_ai_rate_limits_and_update_tokens.sql`.
- D1 is not automatically populated from local `.data` files.
- Tests should use temporary directories or isolated D1/Miniflare databases; never use production or developer data for destructive tests.
- Apply schema changes as new forward migrations. Do not rewrite already-applied remote migrations.
- Do not run remote migration commands without explicit approval.
- The former tracked `.data` directory contained one synthetic sandbox user and one synthetic agreement; no test or application code consumed those files as fixtures. Sandbox personas are defined in `backend/src/services/auth.service.ts`. The three tracked runtime JSON files were removed from Git and `.data/` is now ignored. Do not commit runtime records; use isolated temporary directories for tests.

---

## 11. Security and contributor rules

- Keep secrets in local ignored environment files or the appropriate runtime secret manager. Never commit values.
- `.env.example` is a placeholder template, not a source of real credentials.
- `.gitignore` ignores `.env*` except `.env.example`, Wrangler state, databases, logs, build outputs, dependencies and `.data/`.
- Do not print secret values when inspecting configuration. Names/status only.
- Enforce authentication and role checks on every agreement and financial endpoint.
- Verify wallet ownership before linking an external wallet.
- Hash invitation tokens; do not store raw tokens.
- Treat email delivery as delivery only, not agreement acceptance.
- Use idempotency and optimistic version checks for state-changing operations.
- Do not trust client-supplied roles, hashes, transaction success, fee amounts or chain status.
- Redact email addresses, wallet addresses and sensitive evidence from logs where not required.
- AI can assist with drafting or summarising, but cannot accept agreements, adjudicate disputes, or move funds.

### Branch and deployment discipline

- Work on `workspace`; do not merge/push to `main` without explicit approval.
- The Vercel project `trust-flow` is linked to this GitHub repository. A push to `workspace` created a Vercel preview deployment at baseline commit `f7e7a927`.
- The project preview-deployment disable setting was updated after the original preview. The project read tool does not expose the setting; direct dashboard read-back remains deferred until the owner is at their PC.
- Deployment history continues to show only the original workspace preview at baseline commit `f7e7a927` and production deployments tied to `main`. No later documentation or Stage 1 workspace commit created a new preview or production deployment.
- Do not trigger Vercel or Cloudflare deployments manually. Check deployment history after a commit until the preview-disable setting has been independently confirmed.
- A Git commit is not permission to deploy. No deployment is authorised by this playbook or plan.

---

## 12. Existing documentation that needs reconciliation

These files existed at the inspected baseline:

- `docs/architecture/ARCHITECTURE.md`
- `docs/architecture/DECISIONS.md`
- `docs/architecture/ROADMAP.md`
- `docs/phases/PHASE-1.md`
- `backend/README.md`
- `docs/DEPLOYMENT_AND_WALLETS.md`
- `docs/CLOUDFLARE_MIGRATION.md`

Some content is historical or inconsistent with the confirmed V1 direction. Examples found during the audit:

- Older architecture/README descriptions still frame approval and release as a single approver operation.
- Older deployment docs describe refund-on-deadline or timeout behaviour that is not established for the selected Trustless Work V1 flow.
- Older phase records refer to legacy direct Email OTP/Google auth and environment variables, while the current frontend routes email OTP and Google through Privy.
- Older fee descriptions conflict with the agreed deduction model.
- Some docs describe the custom contract or Cloudflare Worker as if they are the selected/live architecture without reconciling the current V1 boundary.

Do not silently rewrite history or delete useful prior records. Label historical records, correct current operational guidance, and link to this playbook and plan2.md.

---

## 14. Additional verification dependencies identified in external review

The 7 December independent review identified the following dependencies. They are verification requirements, not permission to change the owner-approved product model:

- **Escrow deployer:** The deploy transaction's source account and signer must be inspected from the actual unsigned XDR. The two-party model excludes a TrustFlow platform signing key. Who deploys remains an owner-level decision before Phase 2 implementation; do not assume the client or freelancer is automatically the deployer.
- **Escrow instance identity and retries:** Persist the exact contract address returned for each agreement. A retry after a timeout must recover the first deployment and must not create or associate a second escrow.
- **Fee recipient readiness:** The platform fee destination must be configured as supported by the deployed escrow, hold the required asset trustline, and be checked through before/after balances and transaction token transfers. Do not claim the 1% or 0.3% distribution is proven until measured.
- **Fresh Testnet wallet readiness:** A newly provisioned wallet needs sufficient XLM and the relevant test-asset trustline before it can fund. Make fresh-wallet readiness an explicit acceptance test.
- **Invitation email operations:** Before invitation implementation, choose a delivery provider and sending domain; configure SPF, DKIM and DMARC; handle bounces, suppression and delivery events. A provider accepting a message is not proof it reached an inbox.
- **Dispute dead-end:** The reviewed provider role model says the dispute resolver cannot raise a dispute. The process must explain who can open one and what happens if neither participant does. If no verified on-chain recovery path exists, disclose that funds can remain locked.
- **Post-funding dissatisfaction:** The current owner decision forbids editing funded terms. A client who is dissatisfied after delivery needs an explicitly approved path (for example, an off-platform revision window while the milestone remains pending, or a dispute). Do not invent a rejection/refund transition.
- **Agreement hash anchor:** Database-only immutability is not chain anchoring. At funding, test whether the accepted version/hash can be recorded in a supported transaction memo or escrow metadata field and reconciled against the on-chain escrow.
- **Independent acceptance:** The implementing agent cannot count its own run as an independent test. The product owner should perform a cold run on a different device using only this playbook and the acceptance checklist.
- **Test discovery:** The current test script uses the shell glob `tests/**/*.test.ts`. Verify that it discovers the intended files and report the exact test/suite count; a zero-test invocation must never be called a pass.

These items are not yet verified. Keep them visible in task checklists until evidence is recorded.

---

## 13. Current known gaps and next work

1. Complete Stage 1 waitlist data/consent/retention/rate-limit decisions and implement a real server-side waitlist, or explicitly defer it.
2. Perform final mobile visual QA of the landing page and lifecycle card stack at 320 px and common tablet/desktop widths.
3. Verify configured Privy email OTP and Google sign-in in Stage 2 when the correct environment is available.
4. Add immutable agreement-version snapshots and per-party acceptance records; remove implicit creator acceptance and support pre-funding version changes with renewed acceptance.
5. Implement email/wallet participant resolution and the invitation lifecycle with verified delivery operations.
6. Prove Trustless Work V1 on Testnet before building the real financial agreement room.
7. Verify two-party signing, fee distribution, transaction payer, escrow identity, idempotency and recovery with transaction evidence.
8. Resolve the post-funding revision path, founder dispute process, client silence and no-response recovery rules.
9. Complete independent acceptance before any real-money or Mainnet launch.

Follow [plan2.md](../plan2.md) for the ordered procedures and acceptance criteria. Update this playbook when verified implementation changes the actual architecture; do not update it to describe planned features as though they already exist.
