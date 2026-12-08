# TrustFlow Owner Decision Register

**Status:** Working register. **OD-01 is an owner-approved product decision (8 December 2026).** Every other entry remains a recommendation unless its status says otherwise; recommendations are not owner approvals.
**Base:** `origin/workspace` at `9c37ac2480fc3c5e5eded3d68c1cd0fbd956f723` (8 December 2026).
**Purpose:** Resolve product-owner choices that shape Phase 2 identity/agreement implementation and Phase 3 Trustless Work integration. Keep product decisions separate from technical evidence and Testnet experiments.

## Current direction

0. **OD-01 is approved:** the V1 lifecycle has five distinct actions — accept the same immutable version, client funds, freelancer submits, client separately approves, freelancer separately releases/claims. See the OD-01 record below. Product approval does not prove the Trustless Work role mapping; the §D evidence gates still apply.
1. Do not begin Trustless Work production integration. The adapter remains stubbed and the Testnet PoC has not been executed.
2. Resolve the schema-shaping Phase 2 decisions below in priority order.
3. Start only the safe identity foundation tasks (T0/T1) once the email association rules are pinned. Phase 3 PoC read-only work and signing preparation can run separately; do not claim it is complete.
4. Do not begin participant binding/versioning (T3/T4) until the approver **wallet mapping**, asset, fee snapshot, receiver-wallet, and deploy-intent rules are recorded (the approver’s identity is already decided by OD-01).
5. Do not begin Trustless Work production code until the runbook's must-gates and required owner sign-offs pass.

## OD-01 (APPROVED, 8 December 2026) — V1 agreement lifecycle and signing model

**Decision owner:** Founder/product owner. **Status:** APPROVED as a product decision.
**Protocol mapping:** NOT verified. The exact Trustless Work V1 transaction sequence, role
mapping, signing requirements and API behaviour remain subject to Testnet verification
(§D).

### The five lifecycle actions are distinct

| # | Action | Actor | Authorization | Must not be confused with |
|---|---|---|---|---|
| 1 | Agreement creation and acceptance | Either party may initiate; both parties accept | Off-chain acceptance records bound to the same immutable agreement version id + hash | An on-chain escrow transaction. Acceptance does not require a wallet transaction unless the Testnet PoC proves otherwise |
| 2 | Escrow funding | **Client only** in the V1 client/freelancer journey | Client wallet signs the transaction that commits the agreed amount to escrow, after both acceptances exist | Agreement acceptance, work approval, or release |
| 3 | Work submission | Freelancer | Application action associated with the agreement and its frozen acceptance criteria | Payment authorization. Submission alone releases nothing |
| 4 | Work approval | **Client (the V1 approver)** | Client signs a separate approval action after reviewing the submission against the acceptance criteria | Funding or release. The client does **not** sign to receive funds |
| 5 | Release/claim | **Freelancer (the recipient)** | Freelancer signs a separate release/claim action paying the designated freelancer wallet | Client approval. A failed release must be retryable without repeating approval or paying twice |

### Canonical application lifecycle (proposed status model)

`DRAFT → AWAITING_ACCEPTANCE → READY_TO_FUND → FUNDED / IN_PROGRESS → SUBMITTED → AWAITING_CLIENT_APPROVAL → APPROVED_AWAITING_FREELANCER_RELEASE → RELEASED`

This is an application-level model to reconcile with the existing stored statuses
(`DRAFT`, `CREATED`, `READY_FOR_FUNDING`, `FUNDED`, `FULFILMENT_SUBMITTED`, `APPROVED`,
`RELEASED`, `REFUNDED`, `CANCELLED`, `DISPUTED`). It is not proof that Trustless Work
exposes matching statuses. `APPROVED_AWAITING_RELEASE`, used in earlier documents, is the
same state as `APPROVED_AWAITING_FREELANCER_RELEASE`; the longer name is canonical
because it names the actor responsible for the next step.

### Approved product rules

- Either the client or the freelancer may initiate an agreement.
- Both parties review and explicitly accept the **same immutable agreement version**;
  their acceptance records must reference the same version id/hash.
- Changes before funding create a new agreement version and invalidate previous
  acceptances.
- After both parties accept, the **client** signs the transaction that funds the escrow.
  The agreed amount is the amount committed; it is **not** grossed up for platform or
  protocol fees. Funding is a separate authorization from acceptance.
- The **freelancer does not fund the escrow** in the V1 client/freelancer journey.
- The freelancer submits the agreed deliverables. The submission is tied to the
  agreement and its frozen acceptance criteria and does not itself authorize payment.
- The client reviews the submission against the recorded acceptance criteria and must
  **explicitly sign approval**. A UI button click or implicit status change is not
  approval. The client is the V1 approver.
- After verified client approval, the freelancer separately signs to claim/release the
  funds to the designated freelancer wallet.
- `APPROVED_AWAITING_FREELANCER_RELEASE` is a meaningful recovery state, not a
  temporary UI label. A failed freelancer claim must not undo a valid client approval.
  Retries must be idempotent and must not pay twice.
- A rejection must not silently release or refund funds. Client silence must not
  automatically release or refund funds. Rejection, disputes, cancellation and
  recovery follow documented, verified policy paths.
- No automatic refund, timeout refund or cancellation capability is invented.
- No post-funding agreement edits: funded terms remain immutable.
- Waitlist remains deferred and outside the V1 MVP.

### What OD-01 does not decide (remains technical / Testnet-verification work)

- The exact Trustless Work V1 transaction sequence and which operation carries which
  role (`approver`, `serviceProvider`, `receiver`, `releaseSigner`, `platformAddress`,
  `disputeResolver`).
- Whether the `approver` role must use the same wallet as the funder, or whether the
  client may hold it from a different verified wallet.
- Deployer identity and which signer pays each XLM network fee.
- Whether Privy embedded wallets can sign the required Soroban XDRs, or whether a linked
  external wallet is required for any action.
- The contract's actual status/flag names and how they map to the application lifecycle.
- Whether funding exactly `amount` (no gross-up) is sufficient for release, and the
  measured fee split and rounding.
- Dispute distribution rules, fee leakage on refunds, and any split terminal outcome.
- Whether on-chain fulfilment is a contract precondition for approval.

## A. Owner decisions needed before Phase 2 participant/version work

| ID | Decision | Recommendation for V1 | Why it matters | Status |
|---|---|---|---|---|
| OD-01 | V1 lifecycle and signing model (approver identity) | **APPROVED:** both parties accept the same immutable version → client funds → freelancer submits → client separately signs approval → freelancer separately signs release/claim. The **client is the V1 approver**; the client never signs to receive funds. See the full record above. | Defines five distinct authorizations and prevents approval, funding and release from collapsing into one action. | **APPROVED** (product); TW role mapping **unverified** |
| OD-02 | New-agreement asset scope | **USDC only until XLM escrow support is proven.** Do not offer XLM as fundable. | XLM-as-escrow-asset is unproven in the V1 PoC. | Awaiting owner |
| OD-03 | Fee model in agreement snapshot | **Yes. Freeze the intended fee model/version into the accepted snapshot**, while clearly labelling the actual fee behaviour as unverified until Testnet evidence. | Fees affect the freelancer's net payout and must not silently change after acceptance. | Awaiting owner |
| OD-04 | Receiver-wallet designation | **Recipient designates the payout wallet at claim/binding; freeze it before either party accepts the version; block unlinking while referenced.** Changing it requires a new version and renewed acceptance before deploy. | Prevents payout destination changes without renewed agreement. | Awaiting owner |
| OD-05 | Revision after deploy intent | **Prohibit revisions once a deploy intent exists.** Resolve/reconcile the intent first; do not silently abandon and redeploy. | Prevents one agreement from being associated with multiple escrows or a stale deployed snapshot. | Awaiting owner |
| OD-06 | Unregistered wallet-only recipient | **Do not create a pending wallet-only person. Require a verified email invitation.** | A wallet address alone does not establish account identity. | Awaiting owner |
| OD-07 | DRAFT and post-submission rework | **Drop persisted DRAFT from the V1 server lifecycle; keep unsent drafts client-local. Remove the existing FULFILMENT_SUBMITTED → FUNDED request-changes loop.** After funding, disagreement goes through the documented dispute path; do not promise cancellation/refund. | DRAFT currently has no transition to CREATED. The post-submission loop is not an approved funded rework model; V1 has no cancel endpoint or timeout refund. | Awaiting owner |
| OD-08 | Amount representation and accepted precision | **Store decimal strings (maximum 7 decimal places) and use integer stroops/BigInt for arithmetic; enforce a strict accepted amount domain and exact read-back gate.** Do not claim 7dp is safe until E4 proves it. | JSON number/IEEE-754 conversion has known hazards. E4 must prove the actual Trustless Work amount behaviour. | Awaiting owner; E4 evidence pending |
| OD-09 | Existing agreement backfill | **Preserve existing records. Do not fabricate acceptance. Any legacy agreement lacking explicit ACCEPTED evidence must require both parties to review and accept the migrated current version.** | Existing creator-implicit flags are not valid evidence of explicit acceptance. | Awaiting owner |
| OD-10 | Invitation expiry | **Seven days**, with expired tokens unusable; resend rotates the token and records an event. | The implementation plan proposes seven days and requires single-use, revoke, expiry, and resend rotation. | Awaiting owner |
| OD-11 | Email normalisation | **Trim and lowercase only. Do not collapse dots or plus-tags.** | More aggressive transformations can route an invitation to a different mailbox. | Awaiting owner |
| OD-12 | Multiple verified emails | **Associate all verified Privy emails; no arbitrary cap initially. Accept invitations sent to any active verified associated email. Use the most recently verified address as notification default, with a user-visible way to choose later.** | One mutable users.email field is insufficient; verified addresses must remain DID-linked associations. | Awaiting owner |

## B. Owner decisions needed before Trustless Work implementation

| ID | Decision | Recommendation for V1 | Why it matters | Status |
|---|---|---|---|---|
| OD-13 | Escrow deployer | **Do not assume payer is deployer.** Select only after inspecting the exact unsigned XDR, transaction source, role requirements, and signer flow in E2. | The two-party model forbids a TrustFlow user-action signing key; the deployer is not yet proven. | Evidence first |
| OD-14 | Platform fee recipient and custody | **Use a public platform address with offline/manual key custody for the PoC; no online user-fund signing key.** Confirm address ownership and Testnet trustline before E2/E5. | Platform fee destination and custody are not yet pinned. | Awaiting owner + setup |
| OD-15 | Dispute resolver | **Founder as initial human resolver only if the founder can follow a documented conflict-of-interest and signing procedure.** No AI adjudication. | E7 requires an appointed resolver; response windows, split authority, evidence retention, and signer procedure are unresolved. | Awaiting owner |
| OD-16 | Status taxonomy | **The awaiting-release state is approved by OD-01 and canonically named `APPROVED_AWAITING_FREELANCER_RELEASE`** (`APPROVED_AWAITING_RELEASE` is an alias in older documents). Define resolver outcomes only after E7 proves supported distributions; do not invent a split terminal state. | Approval and freelancer release are separate actions; approval alone is not RELEASED. | Partly resolved by OD-01; resolver mapping awaiting E7 |
| OD-17 | Fulfilment evidence disclosure | **Hash-only on-chain by default; never publish a user-supplied URL without explicit disclosure and consent.** | On-chain evidence may be public and immutable. | Awaiting owner |
| OD-18 | Hash anchoring | **If E10 cannot prove chain read-back, accept DB-only acceptance/version immutability and explicitly do not claim on-chain anchoring.** | A database hash and an on-chain hash are different guarantees. | Awaiting owner after E10 |
| OD-19 | File-store parity for escrow operation ledger | **Keep Express/file and Worker/D1 behaviour aligned; add a file-store equivalent unless a documented, approved D1-only exception is chosen.** | The shared-service architecture requires both runtime paths to behave consistently. | Awaiting owner/architecture review |

## C. Agent-resolvable or implementation-level decisions

These do not need product-owner approval unless investigation reveals a change to user rights, funds, identity, or scope:

- Sequence migration numbers globally; P2 and the earlier escrow assessment both proposed migration 0003.
- Pin the exact V1 API host, endpoint paths, API-key role, and Worker secret-binding design.
- Define canonical snapshot encoding and hash-scheme versioning; preserve legacy v1 verification.
- Define a deliverables-to-single-milestone mapping within provider limits.
- Define idempotency keys, transaction intent states, reconciliation, and retry behaviour.
- Specify equivalent repository contract tests for D1 and file stores.
- Keep Trustless Work API throttling separate from TrustFlow recipient/invitation rate limits.
- Reconcile phase numbering and stale checklist references before treating any phase exit as passed.

## D. Testnet evidence gates — not owner opinions

The following remain **unproven** and must be tested in the Testnet runbook: read-only endpoint/host checks (E0); external and Privy signing (E1a/E1b); deploy, fee unit, and contractId recovery (E2); milestone index and fulfilment/approval ordering (E3/E13); amount precision and funding read-back (E4); release and measured fee split (E5); negative gates (E6); dispute/refund distribution (E7); ambiguous-submit and recovery drills (E8); API throttling (E9); hash anchoring (E10); post-approval dispute ordering (E11); mutation/TTL boundaries (E12).

No experiment is marked complete by this register. No Testnet transaction or signature has been executed.

## E. Recommended work sequence

1. Owner confirms OD-02 through OD-12 in small batches, beginning with the schema-shaping decisions OD-02 through OD-08 (OD-01 is approved).
2. Workspace C performs a read-only implementation preflight and then T0/T1 only: verified-email associations, migration, repository parity, and sync conflict handling. No account merging, invitation delivery, participant binding, or escrow code.
3. In parallel, a separate Testnet-preparation task can execute only read-only E0 and prepare the human signing drill. Any wallet signature or transaction requires the owner's active participation.
4. After OD-02 through OD-08 are recorded (OD-01 is approved), implement T2/T3/T4 in dependency order with both runtime paths and tests.
5. Implement invitations T5 only after the mail provider, sending domain, and DNS ownership are confirmed.
6. Keep Trustless Work production integration blocked until every must-gate in the Testnet readiness runbook is evidenced or explicitly waived in writing.

## Source of truth and scope notes

This register is derived from:
- `docs/phases/PHASE-2-IDENTITY-AND-AGREEMENTS-IMPLEMENTATION-PLAN.md`
- `docs/phases/PHASE-2-3-ARCHITECTURE-RECONCILIATION.md`
- `docs/phases/PHASE-3-TRUSTLESS-WORK-V1-INTEGRATION-ASSESSMENT.md`
- `docs/phases/PHASE-3-TRUSTLESS-WORK-TESTNET-READINESS-RUNBOOK.md`
- `plan2.md` and `docs/DEVELOPER_PLAYBOOK.md`

The current project phase labels are **Phase 2 = Identity and Agreements** and **Phase 3 = Trustless Work integration**, as used by the dedicated phase documents. `plan2.md` retains older numbering (Trustless Work as §6/Phase 2 and identity as §7/Phase 3); reconcile this documentation before using its phase numbers operationally.

Waitlist remains explicitly deferred and outside the MVP. No deployment, Cloudflare changes, secrets, or Mainnet work are authorised by this register.
