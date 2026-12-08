# TrustFlow V1 — Execution Plan 2

**Status:** Approved product direction; execution plan awaiting task-by-task verification  
**Repository:** `P0lym4thPunk/trust-flow`  
**Working branch:** `workspace`  
**Scope:** Testnet-first V1, from repository foundation through independently verified acceptance  
**Out of scope:** Mainnet launch, deployment, Cloudflare control-plane changes, marketplace, participant directory, usernames, chat, and custom escrow-contract implementation

---

## 1. How this plan is to be used

This is the working execution checklist for TrustFlow V1. Work must proceed in order. Do not skip a gate because a later screen or feature is easier to build.

For each task:

1. Read the relevant code, docs, tests, and current repository state before changing anything.
2. Write down the observed current behaviour and the gap against this plan.
3. Make the smallest coherent change that closes the gap.
4. Run the relevant tests, lint, type checks, and build.
5. Verify the behaviour from the user-facing flow and, where relevant, against the Testnet transaction or persisted data.
6. Record the result, evidence, files changed, commands run, and any remaining limitation in the task's verification log.
7. Mark a task complete only when its acceptance criteria pass. If it fails, record the failure and fix it before moving on.

Use these task states consistently:

- `NOT STARTED`
- `IN PROGRESS`
- `BLOCKED` — include the exact blocker and what evidence is needed
- `FAILED` — include reproduction steps and the failing check
- `VERIFIED` — all acceptance criteria pass and evidence is recorded
- `DEFERRED` — explicitly out of V1 scope, with a reason

A phase is not complete until every in-scope task is VERIFIED or explicitly DEFERRED, and its phase exit gate passes.

### Change-control rules

- The product owner is the final authority on consequential product decisions.
- Resolve decisions in sequence, when they become necessary. Do not ask the owner to approve a large bundle of implementation details in advance.
- The assistant acts as product/implementation lead and independent reviewer. Do not claim background monitoring.
- Do not deploy, merge, push to `main`, change production infrastructure, rotate secrets, or perform irreversible operations without explicit approval.
- Work on `workspace` unless the owner explicitly chooses another branch. Both `main` and `workspace` are currently unprotected and have no required status checks; do not change repository protection settings without explicit owner approval.
- The Vercel `trust-flow` project is linked to this repository. A workspace commit initially created a preview deployment. Preview deployments were then disabled in Vercel; the subsequent playbook commit created no additional workspace deployment, so the guard has been behaviourally checked. Keep production on `main` untouched and re-check deployment history after future commits.
- Never request, print, commit, or expose secret values. Inspect secret names only when necessary.
- Cloudflare account/control-plane work is deferred until the owner is at their PC and explicitly resumes it.
- Do not consult Boardy unless the owner asks.
- Keep this plan and the developer playbook inside the repository. They are project documentation, not separate deliverables.

---

## 2. Confirmed V1 product decisions

These are decisions, not open questions. The lifecycle/signing model is recorded as **OD-01** in [`docs/OWNER-DECISION-REGISTER.md`](docs/OWNER-DECISION-REGISTER.md): both parties accept the same immutable version → client funds → freelancer submits → client separately signs approval → freelancer separately signs release/claim.

### Product and participants

- TrustFlow is one application for clients and freelancers. Either party may initiate an agreement.
- V1 is focused on independent digital services and the client/freelancer relationship.
- No in-app chat in V1. Revisit chat with marketplace integration.
- No usernames, public username lookup, or public participant directory in V1.
- Email is the normal in-app method for finding, inviting, and interacting with the other party.
- The recipient field must accept either a verified email address or a Stellar wallet address. The user should not have to exchange wallet addresses when email is available.
- A person's Privy DID, verified email address(es), and embedded or linked Stellar wallet address(es) are identifiers associated with one internal person/account. They are not separate user accounts.
- Privy DID is the canonical account identity. Email and wallet ownership must be verified before they are linked. Do not silently merge two existing accounts just because an email or wallet string matches. Resolve conflicts through an authenticated account-linking/recovery flow.
- Authentication is Privy-based: email OTP and Google sign-in. No email/password flow. Google sign-in must be verified in the actual configured environment before being advertised as available.
- The embedded Stellar wallet is provisioned/linked through the Privy-based onboarding path. A user may also link an existing Stellar wallet through a verified ownership process if supported by the chosen Privy integration.

### Agreements and invitations

- Both parties explicitly accept the exact same agreement version/hash.
- Retain immutable acceptance records for each party, including the accepted version/hash, participant identity, timestamp, and relevant evidence/transaction reference where applicable.
- Invitations are email-based, claimable by the intended verified account, single-use, expiring, revocable, resendable, and recoverable.
- A recipient who is already registered should be able to open the invitation and see the agreement in their account.
- A recipient who is not registered should be able to complete Privy authentication, verify/claim the invitation, and then see the same agreement draft.
- Terms may be revised before funding. A revision creates a new version and invalidates prior acceptances for the changed version; both parties must accept the new version.
- A funded agreement is immutable. Changes after funding require the documented dispute/resolution process for the original agreement (no cancel endpoint or timeout refund is verified in Trustless Work V1; any refund outcome remains subject to Testnet proof) followed by creation and acceptance of a new agreement if needed. Do not promise cancellation or refund until proven.
- No chat or username is needed to complete the invitation and agreement workflow.

### Funds, fees, and release

- Trustless Work V1 on Stellar Testnet is the selected escrow authority for V1. It is the sole source of truth for escrow/fund state after integration. Do not introduce a second custom escrow authority.
- The custom Soroban contract prototype is deferred and must not be treated as the V1 escrow implementation.
- Release model: **client approval followed by freelancer-authorised release**. The client performs the approval signature; the freelancer later performs the release/claim signature to receive the funds to the designated wallet. No TrustFlow platform signing key is introduced for this flow.
- The application must represent the intermediate state where client approval succeeded but freelancer release has not yet completed (`APPROVED_AWAITING_FREELANCER_RELEASE`; earlier documents call it `APPROVED_AWAITING_RELEASE`). The freelancer must be able to retry the release action safely, without repeating approval or creating a second payout.
- Fee model: agreed job value equals the client's escrow funding amount; do not gross up the amount. TrustFlow platform fee is 1%; Trustless Work protocol fee is 0.3% if actually applicable. Both are deducted from escrow on release under the agreed model. Example: $500 funded; $5 platform fee; $1.50 protocol fee; $493.50 freelancer net. Stellar network fees in XLM are separate and paid by the transaction signer unless a sponsored-fee arrangement is proven.
- Never present the protocol fee or its deduction as verified until the deployed Testnet contract/API behaviour and transaction distribution have been inspected.
- No real-money launch until the release, fee, dispute, and recovery behaviours are verified and documented.

### Disputes and scope

- The founder is the initial human dispute reviewer during early access, under a documented, consistently applied process.
- AI may organise and summarise submitted evidence, but must never decide disputes, approve work, or release funds.
- No claim that smart contracts automatically resolve disputes.
- Do not promise deadline-triggered or automatic timeout refunds. Boardy’s review of the Trustless Work V1 reference says that V1 has no timeout/expiry action; this remains to be verified against the exact deployed Testnet contract/API before any public claim or implementation assumption.
- Marketplace integration, participant discovery, usernames, in-app chat, Mainnet, Nigerian bank off-ramp, and custom escrow contracts are deferred.

---

## 3. Identity and invitation model to preserve

The identity model must support several verified identifiers resolving to one internal person:

| Identifier | Purpose | Required handling |
|---|---|---|
| Privy DID | Canonical authenticated account identity | Stable internal account anchor |
| Verified email | Human-readable lookup, invitations, notices, recovery | Verify ownership; allow multiple verified emails only if Privy supports the intended model |
| Embedded Stellar wallet | Default transaction wallet associated with the account | Store as a linked wallet; verify association |
| Existing/linked Stellar wallet | Alternative wallet identifier where supported | Require cryptographic ownership proof before linking |

### Recipient lookup behaviour

The agreement recipient input accepts an email address or a Stellar address.

1. Detect whether the input is an email or a Stellar address using validated formats, not a loose guess.
2. For an email, resolve only against verified email associations. If an account exists, show a safe, minimal match and send/attach the agreement invitation to that account.
3. If the email is not associated with an account, create an invitation addressed to that email. The invitation remains claimable after the recipient signs in with Privy and verifies the same email.
4. For a Stellar address, resolve it only to an account that has proven ownership and linked that wallet. If it is not linked to an account, do not pretend the address identifies a registered person. Preserve the entered address as the intended wallet/participant identifier and provide a clear next step for associating an authenticated participant. The exact wallet-only invitation/notification behaviour must be settled during the identity implementation task, before coding that path.
5. If an email or wallet is already linked to a different Privy DID, stop and use an explicit authenticated recovery/linking flow. Never auto-merge accounts.
6. Keep internal account IDs and Privy DIDs as the application relationship keys. Do not use raw email or wallet strings as the only database foreign key.

### Invitation lifecycle

Required behaviours to design and test:

- Create invitation from an agreement draft.
- Generate a cryptographically random, opaque, single-use token; store only a secure token hash.
- Bind invitation to the intended email, agreement, version, inviter, and intended role.
- Send email through a provider abstraction; record delivery state without treating email delivery as acceptance.
- Open invitation and show a safe preview before claim.
- Authenticate through Privy email OTP or Google, then verify the invitation email matches a verified email on the authenticated account.
- Claim invitation exactly once and attach it to the authenticated internal account.
- Expire after a defined lifetime; expired invitations cannot be claimed.
- Revoke, resend, and recover an invitation without creating duplicate active claims or changing agreement terms.
- Resending rotates/replaces the active token safely and invalidates the previous token.
- Handle wrong-email sign-in, already-claimed token, revoked token, expired token, duplicate invitations, and account/email conflict with clear recovery instructions.
- Record an auditable event for every material invitation transition.

---

## 4. Phase 0 — Repository foundation, audit, and developer playbook

**Objective:** Establish a reliable understanding of the existing codebase and document how future contributors can work safely.

### Phase 0 status snapshot — 7 December 2026 (updated after sandbox verification)

| Task | Status | Evidence / remaining gate |
|---|---|---|
| 0.1 Repository baseline | **VERIFIED** | Clean frozen-lockfile install, Node 22.23.5/Bun 1.4.5, lint, build, 72/72 tests and fresh local HTTP smoke check passed in the isolated sandbox. Tracked `.data` runtime records removed and `.data/` ignored. |
| 0.2 Architecture and behaviour map | **VERIFIED** | Frontend navigation, auth lifecycle, API routes, Express/Worker composition, agreement transitions and source-to-owner-decision gaps are mapped. Live configured Privy sign-in is explicitly deferred to Stage 2, when the configured app environment is available. |
| 0.3 Developer playbook | **VERIFIED** | Clean separate clone completed frozen install, lint, build and 72/72 tests using the documented sequence. Independent second-person review is deferred to pre-release acceptance. |
| 0.4 Verification records and documentation | **VERIFIED** | Current V1 overlays, historical-document reconciliation, source audit and executable baseline evidence are recorded in the Phase 0 report. |

**Phase 0 exit gate PASSED — 7 December 2026.** Tasks 0.1–0.4 are verified. Live configured Privy sign-in, independent second-person review, and direct dashboard read-back of the Vercel preview-disable setting are explicitly deferred; none is required to build the public read-only Stage 1 experience. Their deferral and pre-release verification requirements are recorded.


### 0.1 Establish the repository baseline

- [x] Confirm repository, branch, latest remote commit, local working tree, and existing contributors in the isolated Vercel Sandbox. The verified source baseline is `c3019de8c32fa71326d52b59d9c35dc88587f254`; the sandbox uses the `workspace` branch.
- [x] Inspect top-level files and project structure; identify frontend, backend, Worker runtime, local runtime, migrations, tests, and deployment docs.
- [x] Record package manager, Node version requirements, scripts, build tooling, and test tooling. `bun.lock` is the only lockfile; verified with Node `22.23.5`, Bun `1.4.5` and `bun install --frozen-lockfile`. Versions are observed, not yet pinned in `package.json`.
- [x] Run baseline lint, build, and tests without changing application source. Verified order: `bun run lint`, `bun run build`, then `bun run test` (the test suite requires generated `dist/` artifacts).
- [x] Record pre-existing warnings and the initial test-ordering failure. Sequential build-then-test passes; details are in `docs/verification/PHASE0-BASELINE.md`.
- [x] Inspect Git history for accidental secrets and sensitive data files. The previous reachable-history review found no committed `.env`/`.env.local` files in its inspected scope; this is not a full automated secret scan. Do not print secret values. If sensitive material is found, stop and prepare a safe remediation proposal; do not rewrite history without approval.
- [x] Inspect committed `.data` content and consumers. The one user and one agreement were synthetic; no code or tests consumed them as fixtures. Removed all three tracked runtime JSON files and added `.data/` to `.gitignore`; runtime storage still creates the directory when needed.
- [x] Inspect Vercel project settings and deployment history. The history confirms `main` is the production branch and no additional workspace preview appeared after the initial plan preview. The preview-disable setting itself is not exposed by the project read response; behaviour is checked, direct dashboard confirmation remains pending. Do not create a test commit solely to check this.
- [x] Record current branch protection: `main` and `workspace` are unprotected with no required status checks. Record contributor/ownership situation as observations only; do not change repository settings.
- [x] Record the unprotected `main` branch as a production-risk item owned by the product owner; do not change branch protection until the owner is at their PC and explicitly approves it.
- [x] Re-check Vercel deployment history after each documentation commit. The initial plan commit created one preview; later observed workspace commits did not create additional previews. `main` remains the production branch, so an accidental push to `main` is the primary deployment risk.

**Acceptance:** A baseline report identifies the exact commit, commands, pass/fail results, repository risks, and known limitations.

### 0.2 Map the current architecture and actual behaviour

- [x] Trace frontend routes, auth state, account loading, wallet loading, and application navigation. Source map recorded in `docs/DEVELOPER_PLAYBOOK.md`.
- [x] Trace backend entry points for both Worker and local Express runtimes from source. Local Express + Vite runtime smoke passed on Node 22.23.5 (landing page and capabilities endpoint HTTP 200).
- [x] Map API routes to controllers, services, adapters, persistence, and tests for both Express and Worker runtimes. Source map recorded in `docs/DEVELOPER_PLAYBOOK.md`.
- [x] Identify D1 and local JSON persistence boundaries and the source of truth for each domain from source.
- [x] Inspect current agreement schema, version/hash logic, acceptance flags, activity history, and cancellation behaviour from source and migrations.
- [x] Inspect current authentication and wallet linking from source, including Privy email OTP/Google, TrustFlow session restore, server-side wallet provisioning and SEP-53 external wallet proof. Local sandbox capability response was `privyConfigured=false`, `devSandboxEnabled=true`.
- [x] Explicitly defer live configured Privy email OTP and Google end-to-end verification to Stage 2; the sandbox had no Privy credentials and no secrets were requested.
- [x] Confirm which Trustless Work calls are stubs/501 responses and distinguish the Horizon transaction lookup helper from a complete escrow integration.
- [x] Identify known placeholder, simulated, preview-only, or hardcoded behaviours from source and record their limitations.
- [x] Map every lifecycle state currently shown in the UI to its backend and on-chain meaning. Record that `READY_FOR_FUNDING` is not funded, `APPROVED` is off-chain only, financial endpoints are 501, and `DISPUTED` has no current service transition.
- [x] Inventory existing `docs/architecture/`, `docs/phases/`, `backend/README.md`, and deployment documents. Classify each as current guidance, historical evidence, or stale guidance; avoid duplicating accurate architecture documentation.
- [x] For each historical document, add a concise current-authority/override section where a generic historical banner is insufficient; preserve historical implementation records but make obsolete operational instructions impossible to mistake for current V1 guidance. Current overlays were added to architecture, ADR, roadmap and backend README; deployment, Cloudflare and Phase 1 records remain clearly deferred/archival.
- [x] Flag legacy descriptions that conflict with current decisions: single-actor approve-and-release, timeout-triggered refund, outdated fee incidence, legacy non-Privy authentication, and any description of the custom Soroban contract as the selected V1 escrow authority.

**Acceptance:** Source-level UI-to-API-to-persistence routing and the current lifecycle meaning are mapped in the Developer Playbook. Live Privy configuration is the remaining environment-specific verification; implementation conflicts against owner-approved V1 are explicitly recorded below.

**Source-to-owner-decision gaps identified (do not silently inherit these behaviours):**

- Agreement creation currently marks the creator's payer/recipient acceptance flag true. V1 requires separate explicit acceptance by both parties.
- Current storage has one mutable terms/hash/version record with acceptance booleans and activity; immutable agreement-version snapshots and separate party acceptance records are absent.
- Current pre-funding term mutation rejects updated terms after either party accepted, whereas the owner decision requires new pre-funding versions and renewed acceptance.
- Current post-funding request-changes action sends submitted work back to FUNDED without editing terms. This rework path remains an owner decision and must not be assumed in the new V1 flow.
- Current APPROVED is only an off-chain status. Freelancer release/claim, APPROVED_AWAITING_FREELANCER_RELEASE (earlier named APPROVED_AWAITING_RELEASE), and chain reconciliation are absent.
- DISPUTED exists in the type union but has no current service transition or evidence workflow. Cancellation request is not dispute adjudication.
- No email invitation route/delivery system exists; the current counterparty field expects a Stellar address.

### 0.3 Create and maintain the in-repository developer playbook

Create or update `docs/DEVELOPER_PLAYBOOK.md` in this repository. An initial source-grounded playbook now exists; Phase 0 must verify and refine it against the local runnable baseline. It must be useful to a developer joining later and include:

- [x] Product purpose, confirmed V1 scope, explicit non-goals, and decision/change-control rules.
- [x] Repository map and architecture diagram or equivalent text map.
- [x] Local setup, environment variable names, safe configuration instructions, and test commands. Never include real secret values.
- [x] Frontend/backend runtime differences and how to run each safely.
- [x] Persistence model, migrations, D1/local data differences, and data-safety rules.
- [x] Authentication, Privy identity, email verification, wallet association, and account-linking principles.
- [x] Agreement lifecycle, versioning, immutable acceptances, invitations, and state transition rules.
- [x] Trustless Work integration boundary and current verified/unverified capabilities.
- [x] Transaction signing, network-fee payer, reconciliation, idempotency, and failure recovery principles.
- [x] Security checklist, logging/redaction rules, test strategy, and contributor workflow.
- [x] Known defects, deferred work, and links to this plan.

**Acceptance:** The playbook exists, matches current source, and its documented setup/test sequence passed from a separate clean clone without access to secret values. Independent second-person review is explicitly deferred to pre-release acceptance.

### 0.4 Establish task-level verification records

- [x] Reconcile the existing architecture and deployment documents with the playbook, preserving historical records while correcting current guidance and linking to `plan2.md`. Historical deployment/Cloudflare/Phase 1 guides remain explicitly deferred or archival.
- [x] Add a concise verification log section to this plan or a linked repository document (`docs/verification/PHASE0-BASELINE.md`).
- [x] For every completed task, record date, commit, files changed, commands, results, manual checks, and unresolved risks in `docs/verification/PHASE0-BASELINE.md`.
- [x] Keep product decisions separate from technical assumptions and observed facts; Boardy review findings are recorded as requirements, not owner-approved product changes.
- [x] Record external review findings separately from owner-approved decisions; reviewer recommendations are labelled as verification dependencies and do not change user rights, signing roles, fees, or custody.

**Phase 0 exit gate:** PASSED. Baseline is reproducible; architecture and existing documentation are mapped; the developer playbook passed a separate clean-clone setup/test run; security/data risks are classified; no production deployment or Cloudflare control-plane change occurred. Vercel deployment history shows no new preview from workspace commits after the original plan preview. Direct dashboard read-back of the preview-disable setting and branch-protection changes remain deferred until the owner is at their PC.

---

## 5. Phase 1 — Public-facing experience and truthful product explanation

**Objective:** Improve the public experience without pretending that real financial actions are already available.

This phase may proceed before the hardcoded escrow proof because it does not implement or imply live funding/release.

### 1.1 Audit public claims and landing-page content

- [x] Review every public claim about escrow, custody, protection, fees, wallets, authentication, disputes, and availability.
- [x] Remove or qualify claims that are not yet verified.
- [x] Correct fee language: the agreed job amount is the funding amount; platform/protocol fees are deducted from escrow on release under the intended model.
- [x] Show a grounded fee example, including agreed amount, 1% platform fee, 0.3% protocol fee only with a clear applicability caveat until verified, and estimated freelancer net.
- [x] Do not say that Google sign-in, wallet options, dispute handling, or funding/release are live until each is verified.
- [x] Make early-access/Testnet limitations visible before a user relies on the product.
- [x] Make the primary call to action appropriate to what actually works today. Keep sign-in secondary if the financial workflow is not live.
- [ ] Replace placeholder preview copy with a realistic service agreement example.
- [ ] Review mobile layout, reduced-motion behaviour, hero auto-advance controls, and small-screen lifecycle labels.

**Acceptance:** No public page promises an unimplemented or unverified capability; fee and early-access copy is internally consistent.

### 1.2 Build a read-only product and lifecycle preview

The preview is a guided explanation, not a fake application session.

- [x] Decide the simplest entry point: a public “See how it works” preview that does not require sign-in.
- [x] Use a swipeable card-stack interaction to review the next step/scenario. Provide visible next/previous controls as an accessible alternative to swipe.
- [ ] Use synthetic names, amounts, agreements, and transaction references. Never create fake real users, fake wallet balances, or fake transaction confirmations.
- [x] Label the preview as illustrative and read-only. It must not call funding, approval, release, or dispute APIs.
- [x] Show the normal successful lifecycle: draft → invitation → both parties accept same version → awaiting funding → funded → work submitted → client approval → freelancer release → released.
- [ ] Show failure and recovery scenarios alongside success, not hidden behind a generic disclaimer:
  - invitation email not delivered;
  - invitation expired, revoked, resent, or claimed by the wrong account;
  - recipient signs in with a different email;
  - account/email/wallet identity conflict;
  - second party rejects or requests a change;
  - agreement version changes before funding;
  - funding preparation fails;
  - wallet signature is rejected or user cancels;
  - transaction is submitted but confirmation is delayed;
  - funding transaction fails or is not found;
  - work is not accepted;
  - client does not respond;
  - client approval succeeds but freelancer release fails;
  - release is retried;
  - transaction verification or backend reconciliation fails;
  - dispute is opened and reviewed by the founder;
  - cancellation/refund is pending, fails, or completes.
- [x] For each scenario, explain what the user sees, what has actually happened to the agreement/funds, who must act next, and whether retry/support/review is available.
- [x] Label every preview scenario as `documented`, `inferred`, or `unproven`; never present provider documentation or a simulated state as a measured Testnet result. Phase 2 evidence may correct Phase 1 copy through a tracked task.
- [x] Clearly distinguish a UI action, a wallet signature, transaction submission, chain confirmation, and final verified state.
- [x] Explain that a deadline passing does not automatically mean funds move or refund; do not promise automatic timeout behaviour unless implemented and verified.
- [x] Add an explicit “not available yet” state for any real financial action not yet implemented.

**Acceptance:** A new user can understand both the happy path and important failure paths without mistaking the preview for a live transaction.

### 1.3 Waitlist decision and implementation readiness

**Status: DEFERRED** — by explicit product-owner decision. The waitlist is outside the current MVP. It is not an unresolved decision and not a Phase 1 exit blocker. No waitlist form, API route, or migration is in scope for the MVP; the implementation-readiness items below are deferred with it, not pending decisions.

- [x] Record the product-owner deferral above (superseding the earlier Stage 1 early-access funnel confirmation).
- [ ] If approved, keep waitlist signup separate from Privy account creation and agreement invitations.
- [ ] Define minimum fields, consent, data retention, abuse/rate limiting, deduplication, and confirmation behaviour before implementation.
- [ ] Persist waitlist entries server-side; do not ship a form that only looks functional.
- [ ] Define attribution and success metrics before setting numerical signup targets.

**Acceptance:** Either a real, tested waitlist exists with clear privacy/consent behaviour, or it is explicitly deferred. No nonfunctional waitlist form is published.

**Phase 1 exit gate:** Public language is accurate; preview is read-only and clearly labelled; success and failure lifecycles are represented; no fake financial capability is exposed.

**TASK A1 status note — 8 December 2026:** Ticked §1.1/§1.2 items are supported by source in `src/components/LandingPage.tsx`, `src/components/LifecyclePreview.tsx`, `src/components/AgreementDetailRoom.tsx`, `src/components/ConversationalWorkspace.tsx`, and `index.html`, guarded by `tests/landing-page-preview.test.ts`. Left unticked deliberately: the realistic worked‑example agreement (§1.1, §1.2 synthetic‑data item), mobile/small‑screen review (§1.1 — reduced‑motion handling and removal of hero auto‑advance are implemented in code, but no 320px, device, or screen‑reader evidence has been recorded), and granular §1.2 failure sub‑cases that are currently combined into single cards (funding preparation failure vs signature rejection vs delayed confirmation vs transaction not found; invitation expiry/revocation/resend/wrong‑account). §1.3 is **DEFERRED** by explicit product-owner decision — outside the current MVP, not an unresolved decision or a Phase 1 exit blocker, and no waitlist form is published. **Phase 1 exit gate: not yet passed.** Deployment note: no `vercel.json` exists in this repository and `wrangler.jsonc` is the current Cloudflare configuration source; the canonical Worker origin is deliberately not asserted here (committed and local values differ, and Cloudflare control‑plane confirmation is deferred).

---

## 6. Phase 2 — Prove the Trustless Work transaction model on Testnet

**Objective:** Establish actual contract/API behaviour before designing the real agreement funding, approval, and release screens.

Do not proceed to the full financial agreement-room UI until this phase passes.

### 2.1 Verify the exact integration target

- [ ] Identify the exact Trustless Work V1 API version, network, contract addresses, and deployed contract/WASM identifiers used by the integration.
- [ ] Record official documentation and the exact endpoints/role model used.
- [ ] Confirm the selected Stellar Testnet configuration and RPC/network identifiers.
- [ ] Confirm how credentials are provided to Worker and local runtimes without exposing them.
- [ ] Confirm the integration is using Trustless Work as the only escrow authority; custom contract code remains deferred.
- [ ] Record which claims are documented by the provider and which are proven by actual Testnet transactions.

**Acceptance:** The integration target is pinned and reproducible; there is no ambiguity about which contract/API was tested.

### 2.2 Build a minimal hardcoded Testnet proof

Start with one agreement, one milestone, one funder/client, one freelancer/receiver, one approval, and one release.

- [ ] Prepare the smallest valid escrow using test wallets.
- [ ] Record roles and addresses: funder, receiver, approver, release signer, deployer, and any service/resolver role required by the provider.
- [ ] Verify the deployer address in the returned deployment transaction. No platform signing key is allowed by the selected two-party model. The identity of the deployer is an owner-level decision to resolve before implementation; do not infer that the funder automatically deploys.
- [ ] Pin the exact escrow contract address returned for this agreement and verify all subsequent reads against that instance.
- [ ] Test a timed-out deployment retry and prove it recovers the original escrow rather than creating a second escrow or linking the agreement to two instances.
- [ ] Verify that client approval can be signed by the client.
- [ ] Verify that freelancer release/claim can be signed by the freelancer in a separate session.
- [ ] Verify that the freelancer can release only to the designated receiver wallet, not redirect funds arbitrarily.
- [ ] Verify who builds and submits each transaction and who pays each Stellar network fee.
- [ ] Verify that no TrustFlow platform private key is required for the chosen two-party flow.
- [ ] Capture transaction hashes and verify resulting chain state independently through Stellar RPC/explorer/provider reads.
- [ ] Anchor the accepted agreement version/hash at funding time in a supported transaction memo or escrow metadata field, then verify the stored agreement version matches that chain anchor. If the deployed integration cannot support an anchor, record the limitation and do not describe database-only immutability as chain-enforced.
- [ ] Test duplicate requests, replay attempts, rejected signatures, interrupted sessions, delayed confirmation, and safe retry.
- [ ] Test the case where client approval succeeds but freelancer release fails; prove that only the release step can be retried.
- [ ] Confirm idempotency and reconciliation behaviour after a timeout or lost response.

**Acceptance:** A reproducible Testnet proof demonstrates the two-party signing model end to end and establishes the real transaction payer and receiver behaviour.

### 2.3 Verify fees and balance arithmetic

- [ ] Determine whether the 0.3% protocol fee is actually enforced by the deployed Testnet contract/API.
- [ ] Determine whether Testnet fee behaviour differs from Mainnet and document the difference.
- [ ] Verify whether the 1% TrustFlow fee is represented by the actual escrow configuration or a separate release distribution.
- [ ] Verify the platform fee destination address is configured at deployment, has the required asset trustline, and receives the expected amount; record its balance before and after release.
- [ ] Verify the 1% platform fee is configured and enforced by the escrow deployment parameters, if that is the deployed V1 mechanism. Do not substitute a backend-only deduction or claim on-chain enforcement without transaction evidence.
- [ ] Inspect the actual transaction operations and resulting balances; do not rely only on UI calculations or provider prose.
- [ ] Verify the agreed deduction model: funded amount equals agreed job value; fees are deducted from that amount at release; no gross-up.
- [ ] Test at least one small and one larger amount, including rounding/precision and asset decimal handling.
- [ ] Verify what happens if the amount is insufficient for configured fees or if a fee operation fails.
- [ ] Document the separate XLM network fee and who pays it for funding, approval, release, cancellation, and dispute operations.
- [ ] Establish the platform fee recipient's asset trustline before release testing; verify the 1% platform destination and the 0.3% protocol destination independently.
- [ ] Record any difference between Testnet and intended Mainnet economics; do not claim Mainnet behaviour based solely on Testnet.

**Acceptance:** Actual transaction evidence supports the displayed arithmetic and identifies every fee recipient, amount, asset, and payer. If any fee cannot be verified, UI copy remains explicitly provisional and the real-money gate remains closed.

### 2.4 Verify provider lifecycle and recovery behaviour

- [ ] Verify escrow creation and funding state transitions.
- [ ] Verify milestone/work submission and client approval semantics.
- [ ] Verify release/claim semantics and final chain state.
- [ ] Verify cancellation/refund behaviour before and after funding.
- [ ] Verify dispute/resolver capabilities, authority, and limitations.
- [ ] Verify whether deadlines are metadata only or trigger any contract action.
- [ ] Verify over-funding, under-funding, duplicate funding, and unexpected asset/amount cases.
- [ ] Provision a fresh Testnet account with sufficient XLM and the required test-asset trustline; prove a newly onboarded wallet can reach the funding-signature step without hidden manual setup.
- [ ] Verify provider/API outage, RPC outage, and chain confirmation delay behaviour.
- [ ] Write down which recovery operations are available and who is authorised to perform them.

**Acceptance:** A lifecycle and recovery matrix is based on observed Testnet behaviour, not assumptions.

**Phase 2 exit gate:** Exact contract/API target, two-party signing, fee distribution, transaction payer, chain reconciliation, and failure/retry behaviours are evidenced. Otherwise the phase remains BLOCKED and real financial UI work does not begin.

---

## 7. Phase 3 — Identity, invitations, and immutable agreements

**Objective:** Build the real agreement workflow around the confirmed identity model, without chat or usernames.

### 3.1 Design the canonical account and identifier schema

- [ ] Document the internal account/person model and the Privy DID relationship.
- [ ] Model verified emails as identifiers associated with an account, not as the primary internal foreign key.
- [ ] Model embedded and linked Stellar wallets as verified wallet associations.
- [ ] Define uniqueness constraints for Privy DID, verified email associations, and wallet associations.
- [ ] Define authenticated email/wallet linking and unlinking rules.
- [ ] Define conflict and recovery behaviour when an identifier is already associated with another account.
- [ ] Define how Privy account migration, email changes, lost access, and wallet replacement affect the internal account.
- [ ] Confirm whether the actual Privy configuration supports the intended email OTP and Google sign-in methods.
- [ ] Verify Google sign-in end to end before advertising it.

**Acceptance:** One internal account can safely own its verified identifiers, and conflicting identifiers cannot silently merge two people.

### 3.2 Implement recipient lookup

- [ ] Add a recipient input that accepts validated email addresses or valid Stellar addresses.
- [ ] Add clear input-type detection and helpful validation messages.
- [ ] For email, resolve only verified email associations.
- [ ] For a registered recipient, show a safe account match without exposing private profile data.
- [ ] For an unregistered email, allow an email invitation to be created and claimed later.
- [ ] For a linked Stellar address, resolve the associated account only after wallet ownership has been verified.
- [ ] For an unlinked Stellar address, implement the explicitly designed wallet-only path or block with a clear instruction to invite by email; do not create a false account match.
- [ ] Add tests for duplicate identifiers, invalid formats, case/normalisation, and identity conflicts.

**Acceptance:** Email and linked Stellar address both work as recipient identifiers, and unverified/unlinked values are never presented as verified identities.

### 3.3 Implement invitation lifecycle

- [ ] Add persistent invitation records and migrations.
- [ ] Add secure random token generation and hashed token storage.
- [ ] Bind each invitation to agreement ID, version/hash, intended email, role, inviter, expiry, and status.
- [ ] Add create, open/preview, claim, revoke, resend, expire, and recovery operations.
- [ ] Add email delivery abstraction and delivery/error records.
- [ ] Select and configure the sending domain/provider before invitation implementation; document SPF, DKIM, DMARC, bounce handling, suppression and delivery-status callbacks. Do not treat provider acceptance as recipient delivery or agreement acceptance.
- [ ] Ensure claim requires Privy authentication and verified matching email.
- [ ] Ensure invitation tokens are single-use and safe under concurrent claim attempts.
- [ ] Ensure resending invalidates the previous token and does not duplicate participant acceptance.
- [ ] Add rate limits and abuse protections.
- [ ] Add clear UI states for pending, delivered, failed, expired, revoked, claimed, and wrong-account cases.
- [ ] Test every invitation failure path listed in Section 3.

**Acceptance:** A registered and an unregistered recipient can both receive and claim an invitation safely; all failure states have understandable recovery paths.

### 3.4 Implement immutable agreement versions and acceptance records

- [ ] Introduce immutable agreement version records with canonical terms and content hash.
- [ ] Introduce separate acceptance records for each participant and version.
- [ ] Record account identity, accepted version/hash, timestamp, role, and relevant request/audit metadata.
- [ ] At funding, anchor the accepted version/hash in a supported transaction memo or escrow metadata field and reconcile it against the database record. If the provider cannot support this, record the limitation and narrow any immutability claims accordingly.
- [ ] Ensure both parties accept the same version/hash before the agreement can become ready for funding.
- [ ] Ensure changing terms before funding creates a new version and resets acceptance for that version.
- [ ] Ensure no funded agreement terms can be edited through API, UI, or direct service calls.
- [ ] Implement the funded-change path as dispute + resolver distribution (no verified cancel endpoint or timeout refund; cancellation/refund only if Testnet E7 proves it) followed by a new agreement when needed.
- [ ] Preserve historical versions and acceptance records; never overwrite them.
- [ ] Ensure creator acceptance is explicit and recorded, not an implicit flag with no evidence.
- [ ] Add migration and backward-compatibility strategy for existing agreement records.

**Acceptance:** Tests prove both parties accepted identical immutable terms and funded terms cannot be mutated through any exposed route.

### 3.5 Add agreement lifecycle persistence and reconciliation

- [ ] Separate agreement workflow state from authoritative escrow/chain state.
- [ ] Define which data is authoritative in D1 and which is authoritative on-chain.
- [ ] Add idempotency keys to state-changing operations.
- [ ] Add transaction records for prepared, signed, submitted, confirmed, failed, and reconciled operations.
- [ ] Add a reconciliation process for missed callbacks, lost responses, and delayed chain confirmation.
- [ ] Ensure the UI never displays a transaction as successful merely because a request was submitted.
- [ ] Preserve an auditable activity history for both parties.

**Acceptance:** Backend state can be rebuilt/reconciled against chain evidence without inventing a successful transaction.

**Phase 3 exit gate:** Privy identity, email/wallet association, invitations, agreement versioning, acceptance records, and D1/chain boundaries are tested. No chat, username, or participant directory is added.

---

## 8. Phase 4 — Real agreement-room and financial lifecycle UI

**Prerequisite:** Phase 2 Testnet proof and Phase 3 identity/agreement foundations must pass.

**Objective:** Design and implement screens from verified transaction behaviour, including every important failure and recovery state.

### 4.1 Create the UI state and interaction specification

- [ ] Define the user-visible lifecycle for draft, invitation pending, awaiting second acceptance, ready for funding, funding preparation, awaiting signature, submitted, confirming, funded, work submitted, awaiting client approval, approved awaiting freelancer release, release preparation, awaiting signature, submitted, confirming, released, disputed, cancellation pending, refunded, expired unfunded, and failed/recovery states.
- [ ] Map each state to exact backend state, transaction state, and chain evidence.
- [ ] Define permitted actions for client and freelancer in each state.
- [ ] Define who must act next and what the other party can see.
- [ ] Define loading, empty, stale, offline, retry, and error states.
- [ ] Define the difference between rejected wallet signature, failed transaction, delayed confirmation, and backend reconciliation failure.
- [ ] Define how the user can safely resume after closing the browser or switching devices.
- [ ] Design the mobile-first experience for both roles.

**Acceptance:** Every UI state has a defined source of truth, allowed action, next actor, and failure/recovery message.

### 4.2 Implement the agreement draft and review experience

- [ ] Build agreement creation for either client or freelancer.
- [ ] Support recipient email or verified linked Stellar address.
- [ ] Build clear service description, amount, deliverables, milestones (only if supported by the verified contract path), due dates, and terms.
- [ ] Show exact agreed amount and fee/net breakdown before either party accepts.
- [ ] Show the exact agreement version/hash or an understandable immutable version indicator.
- [ ] Build preview/review for the recipient before acceptance.
- [ ] Implement request-changes and revised-version behaviour.
- [ ] Show invitation delivery and claim state without implying delivery equals acceptance.

**Acceptance:** Both roles can draft/review the same terms and understand the amount and fees before accepting.

### 4.3 Implement funding UI

- [ ] Build funding preparation based on the proven Testnet integration.
- [ ] Show amount, asset, network, fee information, and transaction signer.
- [ ] Explain wallet confirmation before invoking the wallet.
- [ ] Show signature rejected/cancelled state distinctly from transaction failure.
- [ ] Show submitted/confirming state while chain confirmation is pending.
- [ ] Verify final funding from chain before marking agreement funded.
- [ ] Add safe retry/reconciliation for timeouts and lost responses.
- [ ] Prevent duplicate funding and clearly handle under/over-funding.

**Acceptance:** Funding UI cannot mark an agreement funded without verified chain evidence.

### 4.4 Implement work submission and client approval

- [ ] Build work/deliverable submission appropriate to the V1 service model.
- [ ] Show the client what was submitted and when.
- [ ] Allow the client to approve or open a dispute according to the documented process.
- [ ] Ensure approval is a distinct, authenticated client signing action.
- [ ] Verify approval on-chain before moving the application to approved-awaiting-release.
- [ ] Explain that client approval does not itself mean the freelancer has received funds.

**Acceptance:** Client approval is independently verified and clearly separated from final release.

### 4.5 Implement freelancer-authorised release

- [ ] Notify/show the freelancer when client approval is verified.
- [ ] Show release amount, fees, net payout, destination wallet, and network fee payer.
- [ ] Require freelancer to review and sign the release/claim action.
- [ ] Verify final release and destination from chain before marking released.
- [ ] If release fails, preserve approved-awaiting-release and allow safe retry.
- [ ] Ensure retry does not repeat client approval or create a second payout.
- [ ] Show transaction hash and confirmation status where appropriate.

**Acceptance:** The client signs approval; the freelancer signs release; only verified chain settlement produces RELEASED.

### 4.6 Implement failure and recovery UI parity

This is mandatory, not a later polish task.

- [ ] Add a visible error/recovery state for every financial action.
- [ ] Explain what happened, what did not happen, whether funds moved, who must act, and what can safely be retried.
- [ ] Distinguish user cancellation, wallet rejection, network failure, provider/API error, chain failure, delayed confirmation, and internal reconciliation failure.
- [ ] Never tell a user funds are lost or safe without evidence.
- [ ] Add retry only where the operation is idempotent and safe.
- [ ] Add a support/escalation path that does not invent a contact address.
- [ ] Show dispute/review status and next steps.
- [ ] Test the interface at narrow mobile widths and with screen readers/keyboard navigation.

**Acceptance:** Failure states are as complete and understandable as success states. No critical action has a success-only UI.

**Phase 4 exit gate:** Real Testnet agreement flow works end to end for both roles; success and failure states are tested; no action reports success before chain verification.

---

## 9. Phase 5 — Dispute process, cancellation, refund, and operational recovery

**Objective:** Make early-access operation safe enough for controlled Testnet pilots and establish the human process required before any real-money use.

### 5.1 Write the founder-led dispute procedure

- [ ] Define when a dispute may be opened and by whom.
- [ ] Define evidence types, file limits, timestamps, and how both parties submit evidence.
- [ ] Define response windows and what happens if one party does not respond.
- [ ] Explicitly document the provider restriction that the dispute resolver cannot raise a dispute. Define the escalation path when neither participant can or will open one; if the verified contract has no recovery path, disclose that funds may remain locked rather than implying TrustFlow can intervene.
- [ ] Define the post-funding dissatisfied-client path: either a documented off-platform revision window while the milestone remains pending, or opening a dispute. Obtain owner approval for response windows and any rights-affecting choice before implementation.
- [ ] Explain that after approval the client has no separate release action in the selected model; if the freelancer does not claim/release, the agreement remains approved-awaiting-release unless a verified resolver path applies.
- [ ] Define impartial review principles and conflict-of-interest handling.
- [ ] Define possible outcomes: release to freelancer, refund to client, or partial allocation only if the contract/provider supports it.
- [ ] Define how a decision is recorded and communicated.
- [ ] Define who executes the on-chain resolver action and what approval/signature controls exist.
- [ ] Define audit retention and access control for evidence.
- [ ] Define appeal/reconsideration limits for early access.
- [ ] Make clear that AI can summarise evidence but cannot decide.
- [ ] Publish a plain-language summary of the process before users fund agreements.

**Acceptance:** A documented, repeatable process exists and maps each possible outcome to an actually supported on-chain action.

### 5.2 Implement dispute evidence and review workflow

- [ ] Add dispute states and timestamps.
- [ ] Add secure evidence submission and access controls.
- [ ] Add a reviewer-only workspace for the founder.
- [ ] Add a review checklist and decision record.
- [ ] Require a reasoned outcome and record the evidence considered.
- [ ] Ensure no AI-generated recommendation can trigger a transaction.
- [ ] Require the authorised human signer to review and explicitly initiate any resolver transaction.
- [ ] Test disputes with missing evidence, late response, conflicting evidence, and reviewer conflict.

**Acceptance:** The founder can review a dispute using a documented process and no automated AI or backend process can adjudicate/release funds.

### 5.3 Cancellation, refund, and stuck-transaction recovery

- [ ] Map cancellation/refund permissions before funding and after funding.
- [ ] Verify all supported refund paths on Testnet.
- [ ] Define what happens when cancellation is requested while funding/release is pending.
- [ ] Prevent cancellation from racing with release.
- [ ] Add transaction reconciliation and manual escalation for stuck operations.
- [ ] Document the limits of timeouts and the absence of automatic refund unless proven.
- [ ] Test duplicate cancellation, delayed confirmation, partial failure, and provider outage.

**Acceptance:** Every supported cancellation/refund path is proven on Testnet and cannot conflict with release.

**Phase 5 exit gate:** Founder-led dispute procedure is documented and implemented; cancellation/refund/recovery paths are evidenced; unsupported outcomes are clearly excluded.

---

## 10. Phase 6 — Independent acceptance, security review, and pilot readiness

**Objective:** Verify the whole product independently from the perspective of both parties and a developer who did not implement the feature.

### 6.1 Independent end-to-end acceptance tests

- [ ] Have a second actor (the product owner on a different device, using only the playbook and this test plan, without relying on implementation context) perform a cold acceptance run. Record this as the independent tester; the implementing agent cannot certify its own work as independent.
- [ ] Create a fresh client account with Privy email OTP.
- [ ] Create a fresh freelancer account with Privy Google sign-in, if the configured integration supports it.
- [ ] Verify both authentication paths and account identity persistence.
- [ ] Link and verify the embedded Stellar wallets.
- [ ] Create an agreement using recipient email.
- [ ] Create an agreement using a verified linked Stellar address.
- [ ] Invite an existing account and confirm it appears in the correct account.
- [ ] Invite a new email and claim it after Privy authentication.
- [ ] Test expired, revoked, resent, wrong-account, and already-claimed invitations.
- [ ] Confirm both parties accept the same version/hash.
- [ ] Change terms before funding and confirm new version/re-acceptance.
- [ ] Confirm funded terms cannot be edited.
- [ ] Fund on Testnet and independently verify chain state.
- [ ] Submit work, approve as client, and verify approval.
- [ ] Release as freelancer and verify destination and balances.
- [ ] Test approved-awaiting-release and retry after release failure.
- [ ] Test fee distribution and network-fee payer.
- [ ] Test dispute, founder decision record, and supported resolver action.
- [ ] Test cancellation/refund and transaction reconciliation.
- [ ] Test mobile, keyboard, and accessible error states.

**Acceptance:** A tester who did not implement the flow can complete the full test plan and reproduce the evidence.

### 6.2 Security and data-integrity review

- [ ] Review authorization on every agreement, invitation, acceptance, evidence, and transaction endpoint.
- [ ] Verify users cannot read or mutate another party's private data beyond intended shared agreement data.
- [ ] Verify invitation token hashing, expiry, revocation, single-use, and rate limits.
- [ ] Verify wallet ownership and account-linking proof.
- [ ] Verify transaction idempotency and replay protection.
- [ ] Verify immutable agreement/acceptance records at service and database levels.
- [ ] Verify secrets are not in Git, client bundles, logs, or error responses.
- [ ] Verify sensitive evidence and personal data access/retention rules.
- [ ] Verify audit logs are append-only or otherwise tamper-evident to the degree supported.
- [ ] Run dependency/security checks available in the repository and record limitations.

**Acceptance:** No unresolved critical/high issue remains in authentication, authorization, fund movement, identity linking, or immutable acceptance.

### 6.3 Operational readiness and go/no-go report

- [ ] Confirm current Testnet configuration and exact provider/contract identity.
- [ ] Confirm monitoring/alerting and incident ownership for failed transactions.
- [ ] Confirm a manual recovery procedure and escalation contact path.
- [ ] Confirm dispute process and reviewer availability.
- [ ] Confirm user-facing fee and early-access disclosures.
- [ ] Confirm data backup/restore and migration rollback strategy.
- [ ] Confirm support process for invitation, account recovery, wallet, and transaction issues.
- [ ] Produce a concise evidence-based readiness report with pass/fail/deferred items, a named go/no-go owner, and a decision date.

**Acceptance:** Product owner receives a clear go/no-go recommendation for a controlled Testnet pilot. Mainnet is not included in this approval.

**Phase 6 exit gate:** Independent acceptance passes; no critical/high risk remains unresolved; operational and dispute processes are documented; product owner explicitly approves any pilot or deployment separately.

---

## 11. Deferred roadmap — not part of V1

These are intentionally not to be built during this plan unless the owner changes scope:

- Marketplace integration and participant discovery.
- Usernames and public participant directory.
- In-app chat and negotiation messaging.
- Public profiles, reputation, reviews, and service listings.
- Mainnet launch and real-money operation.
- Nigerian bank/off-ramp integrations.
- Custom TrustFlow escrow/Soroban contract as a second escrow authority.
- Automated AI dispute adjudication.
- Cloudflare account/control-plane changes until the owner is at their PC and explicitly resumes them.
- Broad analytics dashboards, marketing content systems, and nonessential product polish.

---

## 12. Consequential decisions to resolve only when their phase requires them

Do not interrupt the sequence with a large approval questionnaire. Bring the owner only decisions that change user rights, funds, identity, risk, or scope.

1. **Wallet-only recipient without a registered account:** At Phase 3.2, decide whether to block and request an email invitation or support a wallet-only pending participant flow. The UI must not imply that an unlinked wallet identifies a person.
2. **Escrow deployer:** Before Phase 2 implementation, decide who signs/submits the deployment transaction. The two-party model excludes a TrustFlow platform signing key; inspect the returned XDR and transaction source before selecting the client or freelancer as deployer.
3. **Platform fee destination:** Before Phase 2 release testing, confirm the platform fee recipient address and ensure its test-asset trustline exists. Do not put a production address or secret into documentation.
2. **Invitation expiry duration:** At Phase 3.3, propose a sensible default based on security and user experience; ask the owner only if the choice materially affects the product.
3. **Agreement fields and milestone scope:** At Phase 4.2, use only fields supported by the proven Trustless Work model; ask the owner before adding materially new contractual terms or milestone complexity.
4. **Dispute response windows and partial outcomes:** At Phase 5.1, propose the process based on verified provider capabilities; obtain owner approval because this affects rights and funds.
5. **Waitlist:** At Phase 1.3, confirm whether it remains wanted before implementation.
6. **Pilot audience and limits:** At Phase 6.3, obtain explicit approval before any pilot involving real users or funds.

Technical implementation details that do not materially change product rights or risk should be resolved by the implementation lead, documented, tested, and reported rather than repeatedly sent to the owner for approval.

---

## 13. Current known risks and verification notes

These are inherited observations from the previous repository review and must be rechecked against the current branch before implementation:

- Trustless Work adapter and escrow prepare/fund/fulfil/release endpoints were previously stubs returning 501. Verify current code before relying on this.
- Existing agreement persistence previously stored current terms/hash and acceptance flags but did not have a full immutable version table and separate acceptance records. Verify current schema/migrations.
- Invitation and waitlist persistence/workflows were previously absent. Verify current code.
- Landing page previously routed primary actions to authentication despite financial actions not being implemented. Verify current UI.
- Privy capability configuration and Google sign-in status were previously inconsistent across checks. Verify actual configured environment.
- Worker name/origin configuration and live Worker URL previously appeared inconsistent. Do not resolve this in this plan; Cloudflare work is deferred.
- Local JSON persistence and Worker D1 persistence have different operational characteristics. Do not run multiple local Node instances against the same JSON data directory.
- D1 migrations and deployed bindings must be reconciled before any future infrastructure change. No infrastructure change is authorised by this plan.
- Testnet fee behaviour may not match Mainnet. Record evidence and never infer Mainnet economics from a Testnet observation.
- Boardy’s 7 December review agrees with the two-party release direction but identifies unverified deployment identity/deployer signature, fee-recipient trustline, dispute dead-end, post-funding rejection path, fresh-wallet Testnet funding prerequisites, email delivery infrastructure, and chain anchoring of the accepted agreement hash. These are verification requirements, not accepted product changes.
- Boardy reports that the requested build log was sent by X DM. Receipt of the DM has not been independently checked in this repository audit.

---

## 14. Definition of V1 complete

V1 is considered implementation-complete only when all of the following are true:

- The in-repository developer playbook is accurate and maintained.
- Public product language is honest and the read-only preview explains success and failure paths.
- Privy email OTP and Google sign-in are verified in the configured environment, or unsupported methods are clearly disabled and disclosed.
- One internal account safely resolves its verified Privy DID, email identifiers, and linked Stellar wallet identifiers.
- Agreement recipients can be selected by email or verified linked Stellar address.
- Email invitations can be created, delivered, claimed, expired, revoked, resent, and recovered safely.
- Both parties accept the same immutable agreement version and acceptance records are retained.
- Funded agreements cannot be edited.
- Trustless Work V1 on Stellar Testnet has been proven with client approval and freelancer release signatures.
- Fees, payout arithmetic, transaction fee payer, and destination are verified against actual transactions.
- Funding, approval, release, failure, retry, cancellation, refund, and dispute states are accurately represented in the UI.
- Founder-led dispute review is documented and supported by a human-controlled workflow.
- Independent acceptance and security checks pass.
- All remaining work is either explicitly deferred or recorded as a known limitation approved by the owner.

**V1 completion does not mean Mainnet launch or deployment.** Those require a separate explicit decision and release plan.
