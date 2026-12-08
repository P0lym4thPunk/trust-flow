# TrustFlow Owner Decision Register

**Status:** Working register — recommendations are not owner approvals.
**Base:** `workspace` at `9c37ac2480fc3c5e5eded3d68c1cd0fbd956f723` (8 December 2026).
**Purpose:** Resolve product-owner choices that shape Phase 2 identity/agreement implementation and Phase 3 Trustless Work integration. Keep product decisions separate from technical evidence and Testnet experiments.

## Current direction

1. Do not begin Trustless Work production integration. The adapter remains stubbed and the Testnet PoC has not been executed.
2. Resolve the schema-shaping Phase 2 decisions below in priority order.
3. Start only the safe identity foundation tasks (T0/T1) once the email association rules are pinned. Phase 3 PoC read-only work and signing preparation can run separately; do not claim it is complete.
4. Do not begin participant binding/versioning (T3/T4) until the approver, asset, fee snapshot, receiver-wallet, and deploy-intent rules are recorded.
5. Do not begin Trustless Work production code until the runbook's must-gates and required owner sign-offs pass.

## A. Owner decisions needed before Phase 2 participant/version work

| ID | Decision | Recommendation for V1 | Why it matters | Status |
|---|---|---|---|---|
| OD-01 | Approver identity | **Approver is the payer in V1.** No distinct third approver. | Existing UI sets approver = payer. Allowing a third party adds a third participant identity, authorization path, and signer. | Awaiting owner |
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
| OD-16 | Status taxonomy | **Add APPROVED_AWAITING_RELEASE.** Define resolver outcomes only after E7 proves supported distributions; do not invent a split terminal state. | Approval and freelancer release are separate actions; approval alone is not RELEASED. | Awaiting owner + E7 |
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

1. Owner confirms OD-01 through OD-12 in small batches, beginning with the schema-shaping decisions OD-01 through OD-08.
2. Workspace C performs a read-only implementation preflight and then T0/T1 only: verified-email associations, migration, repository parity, and sync conflict handling. No account merging, invitation delivery, participant binding, or escrow code.
3. In parallel, a separate Testnet-preparation task can execute only read-only E0 and prepare the human signing drill. Any wallet signature or transaction requires the owner's active participation.
4. After OD-01 through OD-08 are recorded, implement T2/T3/T4 in dependency order with both runtime paths and tests.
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
