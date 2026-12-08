# Phase 3 — Trustless Work V1 Testnet Readiness and Execution Runbook

**Status:** Research and readiness runbook only. No escrow implementation, no Testnet
transactions executed, nothing signed. Every experiment below is **planned, not
completed** — no PoC evidence exists yet, and nothing in this document claims otherwise.
**OD-01 alignment (8 December 2026):** the owner-approved lifecycle is: both accept the
same immutable version → **client** funds → **freelancer** submits → **client** separately
signs approval → **freelancer** separately signs release/claim. OD-01 fixes the product
actors, not the Trustless Work role/wallet mapping or deployer identity, which remain
experiments and owner sign-offs.
**Starting point:** branch `workspace` at `d9c6cdc0e0744a4e8596ba04ddf0597331bc793c`
("chore: standardize Bun dependency management"), verified identical to
`origin/workspace` before writing.
**Source documents read in full:** the P3 Assessment
(`PHASE-3-TRUSTLESS-WORK-V1-INTEGRATION-ASSESSMENT.md`), the P3 PoC Plan
(`PHASE-3-TRUSTLESS-WORK-POC-PLAN.md`), the Architecture Reconciliation
(`PHASE-2-3-ARCHITECTURE-RECONCILIATION.md`), the P2 Identity & Agreements Plan,
`plan2.md` (§2 decisions, §6 escrow proof) and `docs/DEVELOPER_PLAYBOOK.md` (§7, §14).
Existing decisions are restated, not rediscovered; conflicts found in those documents
are preserved and labelled, not silently resolved.
**Evidence labels:** **[CONFIRMED]** established by code/decisions in this repo ·
**[DOCUMENTED]** stated by Trustless Work/Stellar/Privy primary sources ·
**[TESTED]** observed locally or by live read-only probe in this session ·
**[ASSUMPTION]** proposal needing sign-off · **[UNKNOWN]** unresolved until PoC evidence.

---

## 1. Executive summary

**Already known [CONFIRMED/DOCUMENTED]:**

- Trustless Work **V1 on Stellar Testnet** (`https://dev.api.trustlesswork.com`) is the
  sole approved V1 escrow authority; the custom Soroban prototype stays deferred;
  one agreement = one milestone = one payout; client approval and freelancer release
  are separate signed actions; no timeout refund and no verified cancel endpoint;
  disputes are human-resolved. (Assessment §0–§2; plan2 §2.)
- TrustFlow today has **no** TW client and **no** transaction-signing path; all escrow
  execution is `501 PHASE_2_REQUIRED` in both Express and Worker routers. Reusable:
  agreement state machine, canonical-hash acceptance (to be replaced by P2 acceptance
  records — see below), SEP-53 wallet linking, Horizon verification helper, D1 columns.
- The V1 single-release lifecycle is documented end-to-end (deploy → fund →
  fulfilment marker → approve → release; dispute → resolver distribution), with
  role-gated unsigned XDRs signed client-side. (Assessment §1–§3.)
- **New in this review [TESTED, 2026-12-08]:** the live Testnet OpenAPI spec
  (`GET https://dev.api.trustlesswork.com/docs-json`, `info.version: "1.0"`) confirms
  all assessment endpoints, adds two facts the narrative docs missed — an
  **`extend-ttl`** endpoint (`POST /escrow/single-release/extend-ttl`, signed by
  `platformAddress`) and **API-key roles** (`ESCROW_MANAGER`, `ADMIN`,
  `BACKOFFICE_ADMIN`, managed via `/admin/api-keys…`). TTL extension concerns Soroban
  storage liveness only; it is not a refund path.
- **New in this review [TESTED]:** Privy embedded Stellar signing is documented and
  present in the already-installed `@pollar/privy-adapter@0.11.1`: its
  `signTransaction` parses the XDR and signs `tx.hash()` via Privy's
  `useSignRawHash` (`chainType: 'stellar'`), appending a decorated signature
  (`node_modules/@pollar/privy-adapter/dist/index.mjs:117-139`). This makes E1b
  *likely passable*, not proven: live proof with a real TW Soroban XDR is still
  required (see §6).

**Still unknown [UNKNOWN] — must be proven before implementation:** the `platformFee`
unit; whether funding exactly `amount` suffices for release; whether the 0.3% protocol
fee is charged on Testnet and its rounding; the dispute distribution-sum rule and fee
leakage on refunds; `milestoneIndex` basis; whether any agreement-hash anchoring exists
on-chain (new experiment E10); post-approval dispute behaviour (E11); property-mutation
boundaries after deploy (E12); whether on-chain fulfilment is a contract precondition
for approval (E13); JSON-number amount precision domain; Privy signing against a real
TW XDR (E1b); indexer lag characteristics.

**Hard predecessor from the reconciliation [CONFIRMED]:** P3 *implementation* (not the
throwaway PoC) cannot start on today's agreement model — deploy gating must use P2's
participant binding + acceptance records (P2 T3/T4), not today's implicit-creator
booleans. The PoC harness is exempt because it signs manually with throwaway accounts.

---

## 2. Architecture and role map

### 2.1 System shape (existing, confirmed)

| Path | Transport | Services | Persistence |
|---|---|---|---|
| Local/dev | Express (`server.ts` → `backend/src/index.ts`) | Shared domain services | File JSON stores, `KeyedOperationLock` |
| Deployed | Cloudflare Worker (`backend/src/worker/*`) | Same services, hand-written router | D1 with `db.batch()` CAS fencing |

Parity rule **[CONFIRMED]**: logic lives in shared services; both transports and both
stores must implement every new behaviour or explicitly justify an exception
(reconciliation R‑36 — the assessment's `escrow_operations` proposal is D1-shaped and
needs a file-store equivalent or a justified exception before classification as final).

Identity **[CONFIRMED]**: Privy DID (`provider_subject`) anchors the internal user;
verified emails and verified wallets are associations. SEP‑53 message signing proves
wallet *ownership for linking* — it is **not** Soroban transaction signing and must
never be conflated with it.

### 2.2 Roles, permissions, signers, funds flow

V1 roles **[DOCUMENTED]**: `approver`, `serviceProvider`, `platformAddress`,
`releaseSigner`, `disputeResolver`, `receiver`. Proposed TrustFlow mapping
**[ASSUMPTION — owner sign-off pending]**:

| Actor | TW role(s) | Signs | Receives |
|---|---|---|---|
| Client (payer/funder) | `approver` + fund `signer`; deploy `signer` **[ASSUMPTION: deployer = payer]** | deploy?, fund, approve, dispute-open | refund leg only via dispute resolution |
| Freelancer | `serviceProvider` + `receiver` + `releaseSigner` | fulfilment marker, release/claim, dispute-open | net release amount |
| Platform (TrustFlow ops) | `platformAddress` | `update-escrow` (pre-funding), `extend-ttl` | 1% platform fee |
| Human resolver | `disputeResolver` | resolve-dispute only; **cannot** open a dispute | nothing |

**OD-01 role note [CONFIRMED as product decision]:** the client is the V1 approver and
the client funds the escrow; the freelancer is the recipient and performs release/claim.
Whether the `approver` and `signer` roles must be the same wallet, and who deploys, are
still **[UNKNOWN]** until E2/E3 evidence and owner sign-off.

Freeze rules **[PROPOSED per reconciliation R‑02/R‑08/R‑23]**: role addresses are
resolved from verified associations at deploy-build and frozen into the version
snapshot/operation record *before acceptance of that version*; signing authorization
must check **both** "caller is the bound party user" and "signing wallet == frozen
role address". A recipient must not be able to change `receiver`/`releaseSigner`
after acceptance without a new version + renewed acceptance — R‑02 is unresolved in
both source plans and is therefore an owner decision (§8), not a coding detail.

Funds flow (intended, **unverified**): payer funds `A` → contract holds `A` →
freelancer claim triggers split: platform 1%, protocol 0.3% *if applicable*, freelancer
the remainder. XLM network fees are paid by each transaction signer, separately.

---

## 3. Experiment checklist (E0–E9 retained, E10–E13 added)

Review outcome per experiment (necessary? missing prerequisite, measurability,
evidence, human signature, decision unlocked) is folded into each entry. Status of
**every** experiment: **NOT STARTED — no evidence exists.** IDs E10–E13 are new and do
not collide with existing IDs; E10–E13 were suggested in substance by the architecture
reconciliation (R‑11, R‑30, §4) and are adopted here as first-class experiments.

### E0 — Access, host, API surface · **[READ-ONLY]** · signature: none

- **Objective:** pin the exact V1 target: host, key network, key roles, read paths.
- **Prerequisites:** Testnet API key (BackOffice, shown once). *Missing prerequisite
  now explicit:* record which key roles (`ESCROW_MANAGER`/`ADMIN`/`BACKOFFICE_ADMIN`
  per live spec) the issued key carries, and which role each build call requires.
- **Operation:** `GET /docs` + `GET /docs-json` (spec `version "1.0"` today);
  authenticated reads: `GET /helper/get-escrows-by-role`, `GET /helper/get-multiple-escrow-balance`,
  `GET /helper/get-escrow-by-contract-ids?validateOnChain=true`.
- **Expected:** 200s with spec shapes; 401 for missing/wrong-network key.
- **Failure interpretation:** host/key mismatch or undocumented path drift → stop,
  re-pin target before any transaction experiment.
- **Evidence:** spec snapshot date+version, confirmed paths, key-role list (no key material).
- **Decision unlocked:** target pinning; server-only client configuration shape.

### E1 — Wallet signing capability · **[TX] + [HUMAN SIGN]**

- **Objective:** prove both signing paths sign a TW-style XDR *exactly as returned*.
- **Prerequisites:** (a) external wallet via Stellar Wallets Kit; (b) a throwaway
  Privy session with an embedded Stellar wallet (state explicitly: this also needs a
  live Privy test environment — shared with the P2 live gate, but evidence is *not*
  transferable between them, reconciliation R‑42).
- **Operation:** sign a trivial locally-built Soroban XDR via (a) and (b); verify
  offline (parse, signer == role address, hash unchanged); submit one per path.
  **Added check:** inspect whether the TW XDR carries Soroban authorization entries;
  the installed Privy adapter throws on `signAuthEntry` (classic G… roles should need
  only the tx-hash signature — E1 must confirm on a real TW XDR, not a classic payment).
- **Expected:** Horizon `successful=true` for submitted tx(s). **[TESTED]** adapter
  capability exists (`signTransaction` signs `tx.hash()` via `useSignRawHash`);
  live TW-XDR proof still **[UNKNOWN]**.
- **Failure interpretation:** external-only success → embedded users routed to linked
  external wallets (§6); both fail → **no-go**.
- **Evidence:** method/API per path, signer addresses, tx hashes, Horizon records.
- **Decision unlocked:** frontend signing routing (§6); whether embedded-only users can ever escrow-sign.

### E2 — Deploy semantics + `platformFee` unit (F1) · **[TX] + [HUMAN SIGN: payer]**

- **Prerequisites:** E0, E1(a) minimum; all four PoC accounts trustlined/funded.
- **Operation:** `POST /deployer/single-release` (`platformFee: 1`, one milestone,
  roles per §2.2) → payer signs → `POST /helper/send-transaction`; fallback direct
  submit + `PUT /indexer/update-from-txhash`.
- **Expected:** `contractId` obtained; read-backs (send-response, by-role by
  `engagementId`, by-contract-ids with `validateOnChain=true`) show fee semantics.
- **Failure interpretation:** read-back fee ≠ 1% semantics → re-derive unit (bps
  scaling) and re-deploy a fresh escrow; never guess from the parameter name.
- **Evidence:** request/response, tx hash, contractId, all three read-backs.
- **Decision unlocked:** deploy payload construction; fee-config representation.

### E3 — Milestone index + status/approve semantics (F8) · **[TX] + [HUMAN SIGN ×2]**

- **Prerequisites:** E2 escrow. *Missing precondition to resolve first:* whether
  status/approve require prior funding — record the attempt order actually used.
- **Operation:** `change-milestone-status` (freelancer) then `approve-milestone`
  (client/approver), trying the documented index basis; wrong-role attempt included once.
- **Expected:** `status`/`evidence`/`approved` read back correctly.
- **Failure interpretation:** index rejected → other basis is the answer; record both.
- **Evidence:** basis verdict, tx hashes, read-backs, error strings.
- **Decision unlocked:** `milestoneIndex` constant; fulfilment sequencing (with E13).

### E4 — Funding precision + amount domain (F4/F5) · **[TX] + [HUMAN SIGN: payer]**

- **Prerequisites:** E2 escrow; payer funded. **Added sub-cases** (see §4 matrix):
  `10.1234567`, `0.0000001` (JSON exponential-notation probe), a large amount near
  the float-safe stroop boundary (900,719.9254740991 units).
- **Operation:** `fund-escrow` per sub-case on separate escrows (or top-ups recorded
  as such); balance read-backs string-compared.
- **Expected:** escrow balance == sent amount, string-exact, all 7 decimals.
- **Failure interpretation:** any mismatch → TrustFlow must constrain the accepted
  amount domain (owner decision, §8) and gate `FUNDED` on read-back equality.
- **Evidence:** sent-vs-readback strings per sub-case, tx hashes, indexer lag timings.
- **Decision unlocked:** internal amount representation + accepted-amount domain.

### E5 — Release/claim + fee distribution (F2/F3/F7) · **[TX] + [HUMAN SIGN: freelancer]**

- **Prerequisites:** funded + approved escrow; **pre/post balance snapshot table**
  filled for payer/freelancer/platform/escrow immediately around release (template in §9).
- **Operation:** `release-funds` signed by freelancer in a **separate session**.
- **Expected (intended):** platform 1%, protocol 0.3% iff testnet-charged, freelancer
  remainder, escrow → 0. Deviation is the answer.
- **Failure interpretation:** insufficient-funds at exactly `A` ⇒ gross-up required ⇒
  **no-go trigger** (contradicts C‑8; owner re-approval required, reconciliation R‑26).
- **Evidence:** balance deltas per account (USDC + XLM), `released` flag, formula verdict.
- **Decision unlocked:** fee formula for UI copy; funding-amount semantics.

### E6 — Negative gates · **[TX, expect rejection] + [HUMAN SIGN]**

- **Prerequisites:** fresh funded-unapproved escrow (budget: PoC needs ~4–6 throwaway
  escrows total across E5–E13; testnet cost is time, not money).
- **Operation:** release-before-approval; release signed by payer; double-approve;
  **added:** (iv) release with receiver trustline removed on a throwaway wallet,
  (v) release attempt on an under‑funded escrow (fund < `amount`).
- **Expected:** API simulation or on-chain rejection per attempt; no funds move.
- **Evidence:** verbatim error catalogue → implementation UI mapping.
- **Decision unlocked:** client-side error taxonomy. *(Redundancy note: E3's wrong-role
  probe overlaps E6(ii); run once, record in both — do not duplicate transactions.)*

### E7 — Dispute + resolver distribution (F6) · **[TX] + [HUMAN SIGN ×2]**

- **Prerequisites:** *owner-appointed human resolver named before the run* (currently
  an open decision, §8); fresh funded escrow.
- **Operation:** `dispute-escrow` (payer) → release attempt (must fail) → resolver
  `resolve-dispute` split; second escrow for full-refund-to-payer distribution.
- **Expected:** sum rule measured (balance-equal vs post-fees); fee leakage quantified.
- **Evidence:** accepted distributions, deltas, `resolved` flag per escrow.
- **Decision unlocked:** dispute UX copy (never promise exact refund amounts pre-E7);
  mutual-cancellation story.

### E8 — Recovery drills · **[TX] + [HUMAN SIGN: payer]**

- **Operation:** (i) abandoned deploy build → indexer lookup by `engagementId` before
  any rebuild; (ii) direct-to-Stellar submit + `update-from-txhash`;
  (iii) identical signed-XDR resubmission.
- **Expected:** duplicate hazard characterised; indexer catches up only via (ii)'s call;
  (iii) hash-identical.
- **Evidence:** per-drill procedure exactly as implementation must encode it.
- **Decision unlocked:** intent/idempotency design (§5).

### E9 — Rate limits · **[READ-ONLY]** · signature: none · *should, not must*

- **Operation:** polite paced reads to first 429 (stop immediately). Documented limit
  50 req/60 s per key **[DOCUMENTED]**; live spec confirms 429 in schemas.
- **Decision unlocked:** client backoff parameters. Unobserved-with-budget is an
  acceptable recorded outcome.

### E10 — Agreement-hash anchoring probe (NEW; reconciliation R‑11) · **[TX] + [HUMAN SIGN: payer, freelancer]**

- **Objective:** determine whether the accepted agreement version/hash can be anchored
  verifiably on-chain, and by which field.
- **Evidence base today:** V1 deploy carries `engagementId` (string, **no length
  constraint in live spec** [TESTED]), milestone `description`/`status`/`evidence`
  strings, and `title`/`description` — all included in escrow properties. Whether
  `engagementId` persists in contract storage vs only the indexer DB is **[UNKNOWN]**.
  Classic Stellar memo types (32-byte hash memo) exist at the transaction level but
  TW deploy XDRs expose no memo parameter in the spec.
- **Operation:** deploy two escrows: (a) `engagementId` = agreement-ref + hash fragment;
  (b) milestone description/evidence = full hash. Read back via indexer
  `validateOnChain=true` **and** a direct Soroban contract-data read; compare.
- **Expected:** at least one field returns the hash verbatim from chain-authoritative read.
- **Failure interpretation:** hash only ever indexer-visible ⇒ DB-only anchoring;
  safe alternative is hash-in-milestone-evidence *if* chain-persisted, else
  DB acceptance records with copy that never claims on-chain anchoring (owner decision §8).
- **Evidence:** payloads, read-backs from both sources, persistence verdict per field.
- **Decision unlocked:** immutability claims; whether P2 snapshot hash needs an on-chain counterpart.

### E11 — Post-approval dispute ordering (NEW; reconciliation §4) · **[TX] + [HUMAN SIGN ×2]**

- **Objective:** confirm a dispute opened *after* approval blocks release and can
  still be resolved (assessment step 7 asserts ordering from docs; E7 disputes pre-approval).
- **Operation:** fund → fulfil → approve → dispute (freelancer) → release attempt
  (must fail) → resolve split.
- **Evidence:** flags and deltas per step. **Decision unlocked:** dispute UX/state machine completeness.

### E12 — Property-mutation boundaries (NEW) · **[TX] + [HUMAN SIGN: platform/payer]**

- **Objective:** measure `update-escrow` + `extend-ttl` behaviour: role/amount/fee
  changes pre-funding (platform-signed), any change post-funding, milestone-addition
  post-funding, TTL extension effect (liveness only — confirm no fund movement).
- **Failure interpretation:** any successful post-funding role/fee mutation ⇒ freeze
  model must treat contract state (not DB snapshot) as authority and re-derive risk.
- **Decision unlocked:** revise-after-deploy rule (reconciliation R‑10: prohibit /
  update-flow / abandon-and-redeploy); platform-key custody requirement (online vs offline).

### E13 — Approval-gate ordering (NEW; reconciliation R‑30) · **[TX] + [HUMAN SIGN: client/approver]**

- **Objective:** attempt `approve-milestone` *before* any `change-milestone-status`;
  learn whether on-chain fulfilment is a contract precondition or only intended sequencing.
- **Decision unlocked:** lifecycle step ordering in implementation; whether freelancer
  marker tx is mandatory or informational.

---

## 4. Fee and amount test matrix (hypothetical until E2/E4/E5/E7 evidence)

All fee legs below are **client-side computed hypotheses** (floor to stroop per leg,
receiver absorbs remainder). The contract may round differently (nearest, fee-leg-first,
receiver-first) — E5 deltas decide. Stroop = 10⁻⁷ units.

| Case `A` | 1% platform (stroops) | 0.3% protocol (stroops) | Freelancer net (stroops) | Notes |
|---|---|---|---|---|
| 500 | 50,000,000 | 15,000,000 | 4,935,000,000 (493.50) | plan2 worked example |
| 100 | 10,000,000 | 3,000,000 | 987,000,000 (98.70) | E5 primary case |
| 10.1234567 | 1,012,345 (floor of …45.67) | 303,703 (floor of …03.701) | 99,718,519 (9.9718519) | fractional rounding probe (E4/E5) |
| 0.03 | 3,000 | 900 | 296,100 | exact-leg case |
| 0.01 | 1,000 | 300 | 98,700 | sub-cent legs still exact |
| 0.0000001 (1 stroop) | 0 | 0 | 1 | zero-fee-leg edge: does contract allow/reject? (E4 sub-case) |

**Conversion hazards [TESTED locally, Node, 2026-12-08]:**

- `JSON.stringify(0.0000001)` → `"1e-7"` (exponential) — a naive `Number(amount)`
  send can transmit scientific notation to the TW API; server-side float64 parsing
  may accept or reject it. E4 must probe; TrustFlow must never serialize amounts via
  `Number()` unchecked.
- `0.29 * 100` → `28.999999999999996` — float multiplication artifacts are real;
  fee-net previews computed in floats can disagree with contract stroop math by ≥1 stroop.
- Stroop integers are exact in JS only up to `2^53−1 = 9,007,199,254,740,991` stroops
  = **900,719.9254740991 units**. TrustFlow's own max (999,999,999.9999999) exceeds
  this — so stroops must be `BigInt`/decimal-string end-to-end, converted to a JSON
  number only at the TW boundary inside the E4-proven domain, with read-back equality
  gating `FUNDED`.
- `Number("10.1234567")` round-trips cleanly `"10.1234567"` locally, but that proves
  only IEEE-754 shortest-repr behaviour, not TW server handling — E4 still required.

**Internal representation recommendation [PROPOSED]:** decimal string (≤7dp) in DB/snapshot;
`BigInt` stroops for all arithmetic; shortest-exact decimal string at the API boundary;
string-equality read-back before any state transition.

---

## 5. Transaction safety protocol (PoC and implementation)

1. **Intent log first:** one row per intended action (experiment/agreement, action,
   signer, engagementId) written *before* building; one deploy intent per engagement
   until E8(i) proves safe recovery.
2. **Four distinct states:** build → sign → submit → confirmed. Confirmation =
   Horizon `successful=true` **and** TW read-back agreement. Wallet success proves nothing.
3. **Duplicate-deploy prevention:** query indexer by `engagementId` + signer before any
   deploy rebuild; `contractId` persisted only from verified submission/recovery, never
   from an unsigned build (V1 gives no predicted contractId — **[DOCUMENTED]** absence,
   unlike V2).
4. **Ambiguous submission:** mark `UNKNOWN`; reconcile by tx hash (hash of signed XDR)
   on Horizon; resubmit only the *identical* signed XDR (hash-identical dedupe, E8iii).
5. **Indexer delay:** poll with backoff; direct-to-Stellar submissions require
   `PUT /indexer/update-from-txhash` once Horizon confirms (E8ii). Lagging read-back
   is "confirming", never failure, never success.
6. **Retry safety:** building is repeatable for non-deploy actions; failed txs are
   terminal per intent (fix cause → new intent); completed steps are never repeated.
   From `APPROVED_AWAITING_FREELANCER_RELEASE`, a failed release retries release only
   and must never repeat approval or create a second payout (OD-01 core product rule).
7. **TTL:** `POST /escrow/single-release/extend-ttl` (platform-signed, per live spec)
   extends Soroban storage liveness only. **Expiry never refunds**; long-lived escrows
   need a TTL-extension operational rule (owner/ops decision: who monitors, cadence).

---

## 6. Wallet compatibility decision tree

```
E1b: sign a real TW XDR with Privy embedded wallet (adapter signTransaction)
 ├─ Signature verifies to role address AND Horizon accepts tx
 │    → Embedded signing supported. Frontend uses adapter path with
 │      networkPassphrase=Testnet; still verify per-action in E3/E5 sessions.
 ├─ Parser/signature OK but TW XDR needs Soroban auth entries
 │    (adapter signAuthEntry throws [TESTED in installed dist])
 │    → Embedded path blocked for those actions → treat as "cannot"
 └─ Any other failure (runtime bridge, session, hash mismatch)
      → Embedded path blocked → FALLBACK:
        user links an external wallet (SEP-53-proven, existing flow) and signs
        via Stellar Wallets Kit signTransaction (E1a). UI must route + explain;
        embedded-only users can never silently dead-end.
Both paths fail for any required role → NO-GO for implementation.
```

Note: Privy *server-side* signing (app-secret rawSign) exists as a technology but is
**rejected for user actions** — it would make TrustFlow a signing custodian, violating
the confirmed two-party model (C‑5). It may only ever be considered for the platform's
own `platformAddress` actions, which this runbook keeps offline/manual pending E12.

---

## 7. Go / no-go gates

**Implementation may start only when all must-gates have recorded PoC evidence
(pass, or owner-waived in writing):**

| Gate | Experiments | Criterion |
|---|---|---|
| Signing | E1a + E1b decision | external proven; Privy proven or ruled out with fallback (§6) |
| Target/deploy | E0, E2 | host/key/roles pinned; deploy + `contractId` recovery reliable; `platformFee` unit proven (F1) |
| Lifecycle | E3, E13, E11 | index basis; fulfilment-gate semantics; post-approval dispute blocks release |
| OD-01 signing separation | E3, E5, E6, E8 | client approval is a separate transaction from funding and moves no funds; freelancer release is separate; a failed release preserves approval and retry produces exactly one payout |
| Money | E4, E5, E7 | amount domain + precision; release split measured (F2–F5, F7); dispute sum rule + refund leakage (F6) |
| Safety | E6, E8, E12 | negative gates catalogued; recovery procedures proven; mutation boundaries known |
| Anchoring | E10 | anchor proven **or** limitation recorded + owner accepts DB-only wording |
| Owner | §8 items 1–6 | role mapping, resolver appointment, fee formula as-measured, custody arrangements signed off |
| Code predecessor | P2 T3/T4 | participant binding + acceptance records exist (implementation only, not PoC) |

**Should (waivable explicitly):** E9 429 parameters; indexer-lag characterisation;
XLM-asset ruling (default USDC-only).

**Automatic no-go triggers:** either signing path family fails for a required role;
release requires gross-up (owner re-approval needed, R‑26); fee split not deterministically
measurable; full-refund distribution impossible; `contractId` unrecoverable after
ambiguous deploy; testnet behaviour contradicting mainnet docs in a non-transferable way.

---

## 8. Owner approval checklist (decisions, not experiments)

1. **Role mapping:** deployer = payer? (still open). Approver identity is decided by
   OD-01 (the client); whether the approver wallet must equal the funder wallet is an
   E2/E3 question. Freelancer holds serviceProvider+receiver+releaseSigner?
   (Assessment §3 proposal.)
2. **Receiver designation freeze:** recipient designates payout wallet at claim/binding,
   frozen in snapshot before acceptance, unlink blocked thereafter? (R‑02.)
3. **Revise-after-deploy:** prohibit once deploy intent exists (recommended),
   update-escrow flow, or abandon-and-redeploy? (R‑10, informed by E12.)
4. **Dispute resolver:** founder appointed? signing procedure, response windows,
   split authority, evidence retention. (plan2 §5.1 still to be written.)
5. **Platform custody:** `platformAddress` key offline-manual vs online; who monitors
   TTL extension (E12/spec `extend-ttl`); fee-recipient wallet ownership.
6. **Amount domain:** keep ≤7dp strings + read-back gate, or restrict USDC ≤2dp now?
   (Informed by E4.) **Asset scope:** USDC-only until XLM proven? (R‑22.)
7. **Evidence disclosure:** hash/URL on-chain via `newEvidence` — hash-only or explicit
   user warning? (R‑29.) **Hash-anchoring acceptance** if E10 is negative (item §3-E10).
8. **Fee snapshot:** freeze `feeModel` into the accepted snapshot (R‑09) — yes/no.
   **Status taxonomy:** `APPROVED_AWAITING_FREELANCER_RELEASE` is approved by OD-01
   (alias `APPROVED_AWAITING_RELEASE`); resolver-split terminal state (R‑28) remains open.

Technical questions are *not* on this list — they belong to §3 experiments. Anything
here that blocks an experiment (resolver appointment for E7, deployer identity for E2
account setup) is flagged in that experiment's prerequisites.

---

## 9. Evidence register

Create at PoC start (not in this task): `docs/verification/phase3-poc/` containing

- `evidence-log.csv` — one row per API call/tx: experiment, UTC time, role account,
  endpoint/action, request summary (redacted), response code, unsigned-XDR hash,
  signer address, signed-XDR hash, tx hash, Horizon ledger/`successful`, TW read-back
  summary, per-account USDC/XLM deltas, verdict, artefact link.
- `E<n>-<slug>.md` per experiment — objective, operations, raw redacted captures,
  balance-snapshot tables (before/after per account), verdict, follow-up decisions.
- Explorer links (Stellar Expert testnet) may be recorded as URLs; screenshots, if
  used, must be redacted of keys/seeds/other parties' data.
- A closing verdict page mapping each §7 gate to its evidence rows.

**Never recorded:** private keys/seeds, API keys (or fragments), signed XDRs beyond
hashes, full wallet-export material. Public `G…`/`C…` addresses and tx hashes are fine.

---

## 10. Implementation handoff

**Prerequisites the next coding agent must verify before writing escrow code:**
§7 must-gates evidenced; P2 T3/T4 landed (participant binding, acceptance records,
versioned hash — deploy gating and two-factor authorization per reconciliation
R‑07/R‑14); OD-01 lifecycle persistence (`APPROVED_AWAITING_FREELANCER_RELEASE`) and
idempotent release retry designed against the operation ledger; migration numbering
sequenced globally (assessment §8 `0003` collides with P2 T0 `0003` — R‑35); file-store
parity decided (R‑36); TW config via `runtime.config.ts`/Worker secrets with key-role
check (E0), never `VITE_*`.

**Stop conditions — halt implementation and escalate if:**
any §7 no-go trigger fires; E1b fallback routing cannot cover a required role;
measured fees contradict the signed-off formula; amounts outside the E4-proven domain
are accepted by the agreement flow; a deploy intent would be rebuilt without an
indexer check; `contractId`/flags cannot be reconciled to chain truth; or any
instruction emerges to present intended fees, DB-only hashes, or wallet responses as
verified on-chain facts. When in doubt: record `UNKNOWN`, keep the 501 gate, ask.

---

## Appendix — research log for this runbook (2026-12-08)

| Source | What it establishes | Limits |
|---|---|---|
| `GET https://dev.api.trustlesswork.com/docs-json` (live V1 OpenAPI, `version "1.0"`) | Full path list incl. `/helper/get-escrow-by-contract-ids`, `/escrow/single-release/extend-ttl`, `/admin/api-keys…`; `platformFee`/`amount` are JSON numbers; `engagementId` string with no length constraint; API-key roles enum; resolve-distributions "post-fees" wording | Spec describes builds, not contract semantics; fee unit still unstated |
| Installed `@pollar/privy-adapter@0.11.1` dist (`index.mjs:117-139`) + npm README | `signTransaction` parses XDR, signs `tx.hash()` via Privy `useSignRawHash`, appends decorated signature; `signAuthEntry` unsupported; fee-bump unsupported | Capability in installed code ≠ proven against TW Soroban XDR (E1b) |
| Privy embedded-wallets docs (docs.privy.io) | Embedded Stellar wallets exist; user wallets non-custodial by default | Tier-2 (raw-sign) model — app builds txs |
| Local Node computations (this session) | Float/stroop boundary cases in §4 (`1e-7` serialisation, `0.29*100` artifact, safe-integer bound 900,719.9254740991 units) | Local JS semantics only; TW server handling is E4's question |
| Prior assessed sources (assessment Appendix) | V1 lifecycle, roles, audit fee/bps findings, testnet USDC addresses | Incorporated by reference; not re-derived here |

*End of runbook. No experiment in §3 has been executed; this document reduces
uncertainty about what to run and what each outcome would decide — it is not evidence
that any behaviour has been observed.*