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



---

## 11. Phase 0 follow-up verification addendum — 7 December 2026

This addendum records work performed after the original source-only baseline review. It does not replace the original observations or claim that local runtime checks have passed.

### Repository state and documentation-only commits

- Current branch: `workspace`.
- Current branch head at this addendum: `23210408d3ab02312de7d1dd01612b5ceca221fd`.
- Product code baseline remains `d78975eb4c5f9e4be73f4c13e950955c71c0c906`; all follow-up commits listed below are documentation-only.
- Follow-up commits: `a4cd2f8` (execution gates updated from Boardy review), `d437f67` (developer playbook review dependencies), `78b4bc6` (architecture V1 authority overlay), `f5b6ba3` (backend README V1 authority overlay), `07732a2` (current ADR decision overlay), `3bda841` (Bun package-manager guidance), and `2321040` (superseded roadmap warning).
- No application source, schema, migration, runtime configuration, or frontend files were changed in these commits.
- The repository contains six top-level `tests/*.test.ts` files. Their presence is verified; test execution is not.
- `package.json` has no `packageManager` or `engines` field. `bun.lock` is the only lockfile. Bun is recorded as the canonical package/lockfile manager based on repository evidence; exact Bun/Node versions and a frozen-lockfile install remain to be verified locally.
- The test script uses `tsx --test tests/**/*.test.ts`. Verify the exact discovered test count during local execution; do not accept a zero-test run as a pass.

### Tracked local data

- Current `.data/` inventory: one agreement JSON record, one user JSON record, and an empty sessions JSON file.
- The previous audit inspected these records and classified them as synthetic development sandbox fixtures, not production user data.
- `.data/` remains tracked and is not covered by `.gitignore`. It is also the default local runtime persistence path.
- No fixture migration or untracking was performed. Before changing it, inspect all fixture consumers and move any required fixtures into a dedicated test-fixture location; then ignore runtime `.data/` and remove the runtime directory from Git tracking without rewriting history. Until then, do not put real user data in this directory.
- A source scan of the six current test files found no references to the tracked `.data` path or the sample record IDs. The local runtime configuration still defaults to `.data`, so the tracked files act as initial runtime state when present; whether that seed state is intentionally relied on by the local demo must be confirmed before untracking it.

### Documentation reconciliation completed

Current V1 authority overlays were added while preserving historical implementation content:

- `docs/architecture/ARCHITECTURE.md`: current product, identity, agreement, release, escrow, fee and dispute authority added; older architecture details explicitly labelled as a Phase 1 snapshot.
- `docs/architecture/DECISIONS.md`: current owner-approved decision overlay added above historical ADRs.
- `docs/architecture/ROADMAP.md`: explicitly marked superseded; historical fee, timeout and release descriptions are called out as obsolete.
- `backend/README.md`: current backend/product authority added; old endpoint and lifecycle material labelled historical.
- `docs/DEVELOPER_PLAYBOOK.md`: Bun lockfile policy and external-review verification dependencies recorded.
- Existing banners remain in `docs/DEPLOYMENT_AND_WALLETS.md`, `docs/CLOUDFLARE_MIGRATION.md`, and `docs/phases/PHASE-1.md`, preserving those as historical/deferred records.

### Boardy review received

Boardy replied in the existing Gmail thread on 7 December 2026 at 15:20 UTC. It agrees with the owner-approved two-party model (client signs approval; freelancer separately signs release) and does not recommend changing that decision.

Additional review findings are now represented in `plan2.md` and the Developer Playbook:

- The deployer identity and signer must be proven from the returned transaction/XDR; no platform signing key is permitted. The choice of which participant deploys remains an owner-level decision before Phase 2 implementation.
- Pin the returned escrow instance per agreement and prove a timed-out deployment retry cannot create a second escrow.
- Verify the platform fee destination, asset trustline, deployment configuration, token transfers and before/after balances.
- A fresh Testnet wallet needs XLM and the relevant test-asset trustline before it can fund.
- Email invitations require a real provider and sending-domain configuration, including SPF, DKIM, DMARC and bounce/delivery handling.
- The reviewed provider role model reportedly prevents the dispute resolver from opening a dispute. The no-party-acts case must be documented, including the possibility that funds remain locked if the deployed contract offers no recovery path.
- The post-funding dissatisfied-client path must be explicitly decided; funded terms remain immutable.
- The accepted agreement version/hash should be anchored at funding in a supported transaction memo or escrow metadata field and reconciled against chain state.
- Independent acceptance must be a cold run by a second actor, not self-certified by the implementing agent.

Boardy stated that it sent the requested build log by X DM. Receipt of that DM has not been independently verified here.

### Vercel and GitHub status re-check

- Vercel deployment history was re-read after the documentation commits.
- The history still contains nine deployment records: one workspace preview tied to the initial plan commit `f7e7a927`, and eight production deployments tied to `main`.
- No additional workspace preview deployment appeared after the later documentation commits. No new production deployment appeared.
- GitHub combined commit status for the current documentation head returned no status checks. This is not a test pass.
- Both `main` and `workspace` remain unprotected based on the previous inspection. The GitHub connector could not read the branch-protection endpoint in this check (403), so current protection state was not independently refreshed. No repository settings were changed.
- The project-level Vercel preview-disable setting is not exposed by the read response. The absence of additional previews after subsequent commits is behavioural evidence, not direct read-back of the setting. Reconfirm in the dashboard when at the PC.

### Checks still not executed

| Check | Current result |
|---|---|
| Repository structure and source mapping | Inspected remotely |
| Package manager/lockfile inventory | Inspected; Bun selected from repository evidence |
| Current test-file inventory | Six top-level test files found |
| `bun install --frozen-lockfile` | Not run |
| Runtime Node/Bun version verification | Not run |
| `npm run lint` / `bun run lint` | Not run |
| `npm test` / `bun test` | Not run |
| `npm run build` / `bun run build` | Not run |
| Local app smoke test | Not run |
| Live Privy email OTP and Google sign-in | Not verified |
| Trustless Work Testnet deployment/funding/approval/release | Not verified |
| Cloudflare remote configuration/migrations | Deferred; no changes made |

### Phase 0 status

**Phase 0 remains IN PROGRESS, not VERIFIED.** Documentation reconciliation has materially advanced, but the exit gate cannot pass until the local frozen-lockfile install, lint, test, build and smoke checks are executed against the current `workspace` head, the tracked `.data` handling is safely resolved, and the playbook is checked against the runnable local environment. Do not proceed to Phase 1 implementation as though the baseline were reproducible until those checks pass.


### Latest Phase 0 status re-check — after plan status update

- The latest observed `workspace` head before this report update is `c701d210301de1d507f33755d6857f8cdaebf6ca`. It updates only `plan2.md` with an explicit Phase 0 task-status snapshot and marks the completed documentation-reconciliation/logging items.
- Vercel history was checked again after that commit. It still contains nine records: the original preview at `f7e7a927` and eight production deployments from `main`. No preview was created for the later workspace documentation commits, including `c701d21`; no new production deployment occurred.
- Phase 0 task status remains **IN PROGRESS**. The local frozen-lockfile install, lint, test, build and smoke checks remain the primary execution blocker. The tracked `.data` fixture migration remains pending source-consumer review and local verification.
- No source code, migrations, runtime settings, branch settings, production infrastructure or Cloudflare configuration were changed.


### Test inventory correction and final deployment check

- The earlier addendum incorrectly stated that there were seven top-level test files. The current GitHub directory listing contains **six**: `cloudflare-worker-d1.test.ts`, `counterparty-acceptance.test.ts`, `frontend-privy-auth.test.ts`, `milestone1-auth-wallet.test.ts`, `phase1-security-and-lifecycle.test.ts`, and `phase2-remediation.test.ts`. The count is corrected above. This is a file inventory only, not a test execution result.
- The source scan found no references to the tracked `.data` directory or sample record IDs in those six test files. The local runtime still defaults to `.data`; confirm whether the seeded demo state is intentionally relied on before moving/untracking it.
- After the correction commit, the `workspace` head was `4b47eeb7a7e98bb663bcbbed1cb06f1e4ad17a82`. Vercel still showed nine deployment records and only the original workspace preview at `f7e7a927`; no new preview or production deployment was created. GitHub combined status contained no checks for the correction commit.


### Phase 0 checklist update — source-audit tasks

- `plan2.md` now marks the remotely verifiable repository inventory, lockfile/script inventory, historical-doc classification/reconciliation, local-vs-Worker persistence mapping, agreement schema inspection, Trustless Work 501 boundary, known preview-only behaviour, and Vercel deployment-history checks as complete.
- Tasks requiring the local working tree, actual dependency installation, executable lint/tests/build, live auth, or runtime smoke checks remain open. The current test inventory is six files, not seven.
- The latest observed `workspace` head before this report update is `73121888e13df486aa6f251ae65b15acadeac832`. Vercel history after that commit still contains nine records, with only the original `workspace` preview at `f7e7a927` and eight `main` production deployments. No new deployment occurred.


---

## 12. Executable Phase 0 baseline verification — 7 December 2026

### Isolated environment

- Created the persistent Vercel Sandbox named trustflow-phase0 in the existing trust-flow project and owner team, region lhr1, 2 vCPU / 4 GB RAM, public repository source, workspace revision. It is a sandbox resource, not a Vercel deployment.
- The sandbox cloned P0lym4thPunk/trust-flow and was explicitly placed on a local workspace branch.
- Exact source baseline used for the executable checks: c3019de8c32fa71326d52b59d9c35dc88587f254. Application source was unchanged during the checks; the only working-tree changes were the .gitignore update and removal of tracked local runtime JSON records, matching the resulting GitHub commits.
- The universal sandbox shell initially reported Node v24.23.0, despite the sandbox metadata reporting node22. To verify the intended Node 22 runtime, the checks were run with an isolated node@22 executable on PATH: Node v22.23.5. Bun was 1.4.5. These are observed verification versions; the repository does not yet pin them in package.json.

### Commands and results

Commands were executed sequentially, with the build before tests because the Worker test expects generated dist/ output:

| Command | Result |
|---|---|
| bun install --frozen-lockfile | PASS — 950 packages installed; lockfile unchanged |
| bun run lint | PASS — tsc --noEmit, exit 0 |
| bun run build | PASS — Worker bundle and client assets built, exit 0 |
| bun run test | PASS — 72 tests, 22 suites, 72 pass, 0 fail, 0 skipped |
| Local Express/Vite smoke: GET / | PASS — HTTP 200 |
| Local API smoke: GET /api/auth/capabilities | PASS — HTTP 200 |
| Fresh local data directory check | PASS — runtime created .data/; zero JSON files were created by a read-only startup/smoke |

The final lint/build/test sequence was repeated with Node v22.23.5 and Bun 1.4.5; all checks passed. The first attempt ran tests concurrently with the build and produced one failure because dist/trustflow_testnet/index.js and dist/client did not yet exist. Re-running in the correct sequential order passed all 72 tests. This is a command-order dependency, not a remaining failing test.

### Install and build warnings

- Bun blocked four package lifecycle scripts during installation: the @google/genai preinstall no-op, @reown/appkit version check, protobufjs postinstall and nested @reown/appkit version check. They were not force-enabled. The current lint, build and test suite all passed without them. If a later task needs one of these scripts, inspect its exact code and approve it narrowly rather than trusting every dependency.
- Vite emitted a browser-compatibility warning for node:worker_threads imported through the Tempo/viem dependency graph and a bundle-size warning for chunks over 500 kB. These are warnings, not build failures; track them as performance/build hygiene rather than silently ignoring them.
- The local dev server emitted a Vite HMR deprecation warning (server.hmr.* versus server.ws.*). The server still started and answered both smoke requests.

### Local runtime smoke details and limits

- The local Express + Vite runtime started on a sandbox-only loopback port. The landing page returned HTTP 200 and /api/auth/capabilities returned HTTP 200.
- Capabilities response: privyConfigured=false, devSandboxEnabled=true. This confirms the local development sandbox mode, not live Privy email OTP or Google sign-in. No Privy credentials were provided or tested.
- The smoke test was run after removing the committed .data seed records. The runtime created an empty .data/ directory and did not need the old seed JSON files to serve the page or capabilities endpoint.
- No external API, Testnet transaction, D1 remote database, Cloudflare control plane, or production deployment was touched.

### Tracked runtime data remediation

Source and test-consumer inspection established:

- The three tracked files were .data/users.json, .data/agreements.json, and .data/sessions.json; they contained one synthetic sandbox user, one synthetic agreement and an empty sessions collection.
- No test or application source referenced those sample records as fixtures. The sandbox personas are defined in backend/src/services/auth.service.ts; the JSON repository creates the default data directory and treats absent JSON files as empty stores.
- No fixture needed to be moved into tests/fixtures/.
- Added .data/ to .gitignore and removed the three tracked JSON files from Git. No history rewriting was performed. Runtime persistence continues to use DATA_DIR (default .data), now safely local-only.

Cleanup commits:
- f33a6d5 — ignore local runtime data
- 1853966, bc58971, c3019de — remove the three tracked runtime JSON files

### Phase 0 documentation updates

- docs/DEVELOPER_PLAYBOOK.md updated to record the verified Node/Bun versions, the required build-before-test order, the local smoke results, the blocked optional lifecycle scripts, and the new ignored .data/ policy. Commit: 1f26494.
- plan2.md updated: Task 0.1 and Task 0.4 marked verified; Tasks 0.2 and 0.3 remain in progress. Commit: db4c826.
- Current workspace head after these documentation updates: db4c82618e42a8048f73bef12b6af02047e792cd.

### Deployment and infrastructure check

- The Vercel deployment history was checked after the .data and documentation commits. It still contains nine deployment records: one original workspace preview at f7e7a927 and eight production deployments from main.
- No new workspace preview or production deployment was created by the .data cleanup or Phase 0 documentation commits.
- No push or merge to main, Cloudflare change, D1 remote migration, Vercel deployment command, or production infrastructure operation occurred.

### Remaining Phase 0 work

| Task | Status | Remaining evidence |
|---|---|---|
| 0.1 Repository baseline | VERIFIED | Frozen install, Node 22/Bun versions, lint, build, 72/72 tests, local HTTP smoke, and .data remediation recorded |
| 0.2 Architecture and behaviour map | IN PROGRESS | Complete UI-to-API-to-repository lifecycle map; distinguish every visible UI state from backend and on-chain state; verify live configured auth only when credentials are available |
| 0.3 Developer playbook | IN PROGRESS | Clean separate setup run and second-person review remain; exact versions are observed but not pinned in package metadata |
| 0.4 Verification records and documentation | VERIFIED | Current V1 authority overlays, historical-doc reconciliation and executable evidence recorded |

**Phase 0 remains IN PROGRESS.** The reproducible technical baseline and runtime-data safety issue are now resolved. Do not mark the phase complete until the remaining architecture mapping and playbook validation tasks are satisfied. Phase 1 is still gated by the Phase 0 exit criteria.


---

## 13. Architecture-map completion and clean-clone reproducibility — 7 December 2026

### Frontend-to-backend map completed

The Developer Playbook now records the observed request path:

- React mounts at src/main.tsx and src/App.tsx. App controls the landing/app switch, selected agreement, current agreement list and top-level navigation.
- LandingPage is the public entry. Authenticated app navigation is NavigationShell: Workspace, My payments, In progress and Completed. ConversationalWorkspace creates agreements; AgreementListView lists/filters them; AgreementDetailRoom shows an individual agreement.
- AuthContext owns the PrivyLifecycleController. It reads /api/auth/capabilities, restores a TrustFlow session with /api/auth/me, syncs Privy identity with /api/auth/privy-sync and exposes authenticatedFetch for TrustFlow Bearer sessions and guarded 401 recovery.
- ConversationalWorkspace calls /api/ai/draft and /api/ai/check, then POST /api/agreements. App loads agreements with GET /api/agreements.
- AgreementDetailRoom calls acceptance, request-changes, fulfilment, approval and cancellation routes with expectedVersion; acceptance also sends the displayed canonicalHash.
- Local Express composition is server.ts -> backend/src/index.ts -> file repositories/services/adapters/Express routes. Worker composition is backend/src/worker/index.ts -> app.ts -> D1 repositories/services -> router.ts. The Worker has its own Fetch API router rather than mounting Express routers; route parity must remain covered by tests.
- Auth, agreements, AI and escrow route responsibilities and authentication boundaries are recorded in docs/DEVELOPER_PLAYBOOK.md.

### Lifecycle and product-contract discrepancies recorded

The source map identified implementation gaps that must be addressed in the appropriate later phases, not silently inherited:

- createAgreement currently marks the creator's payer/recipient acceptance flag true on creation, whereas V1 requires separate explicit acceptance by both parties.
- Current agreement persistence is a mutable current record with a version/hash, acceptance booleans and activity array; immutable agreement-version snapshots and separate party acceptance records are absent.
- Pre-funding updatedTerms are rejected after either party has accepted, whereas the owner decision requires a new pre-funding version and renewed acceptance.
- Current post-funding request-changes sends submitted work back to FUNDED without changing terms. Whether that rework path is allowed remains an owner decision.
- APPROVED is an off-chain status only. No freelancer release/claim action, APPROVED_AWAITING_RELEASE recovery state or chain reconciliation exists.
- DISPUTED exists in the type union but no service transition or evidence workflow exists. Cancellation requests are not dispute adjudication.
- Email invitation routes/delivery are absent; the current counterparty input expects a Stellar address.

These findings are now recorded in plan2.md and docs/DEVELOPER_PLAYBOOK.md. They do not change the owner-approved product decisions.

### Clean-clone playbook verification

A second, clean checkout was created from the public workspace branch in /tmp/trustflow-cold. It did not reuse the primary sandbox checkout's node_modules.

| Step | Result |
|---|---|
| git clone --depth 1 --branch workspace | PASS |
| Node | v22.23.5 |
| Bun | 1.4.5 |
| bun install --frozen-lockfile | PASS — 950 packages |
| bun run lint | PASS |
| bun run build | PASS |
| bun run test | PASS — 72 tests, 22 suites, 72 pass, 0 fail |
| Git working tree | Clean |
| Lockfiles | bun.lock only; no package-lock.json |
| Tracked .data files | None |

This is a reproducibility run by the implementing agent in a separate clean checkout, not an independent second-person review. Independent review remains deferred to pre-release acceptance.

### Phase 0 closure

- Tasks 0.1–0.4 are marked verified in plan2.md.
- The Phase 0 exit gate is recorded as PASSED.
- Explicit deferrals: live Privy email OTP/Google verification until Stage 2 and the configured app environment are available; independent second-person playbook review until pre-release acceptance; direct Vercel dashboard read-back of the preview-disable setting and any branch-protection changes until the owner is at their PC.
- These deferrals do not block Stage 1 because Stage 1 is a public, read-only experience and must not invoke real financial actions.
- The latest plan2 closure commit at the time of this addendum is e0004911ecaf3718ec9e3f55cce64a6cb550ff9d.

Phase 1 may now begin in the plan's order: public claims audit first, then the read-only success/failure lifecycle preview, then waitlist implementation readiness. No production deployment or Cloudflare operation is authorised by Phase 0 closure.
