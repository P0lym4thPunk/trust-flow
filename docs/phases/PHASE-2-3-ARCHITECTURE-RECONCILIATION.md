# Phase 2 / Phase 3 Architecture Reconciliation

**Status:** Documentation only. No code, migrations, configuration, or secrets changed. No changes made to the Phase 2 or Phase 3 plans themselves; suggested corrections are listed in §8.
**Documents reconciled:**
1. `docs/phases/PHASE-2-IDENTITY-AND-AGREEMENTS-IMPLEMENTATION-PLAN.md` (“P2 Plan” — Privy identity, invitations, immutable versions)
2. `docs/phases/PHASE-3-TRUSTLESS-WORK-V1-INTEGRATION-ASSESSMENT.md` (“P3 Assessment” — Trustless Work V1 research; note the file is named `…V1-INTEGRATION-ASSESSMENT.md`, not `PHASE-3-TRUSTLESS-WORK-ASSESSMENT.md`)
3. `docs/phases/PHASE-3-TRUSTLESS-WORK-POC-PLAN.md` (“P3 PoC Plan” — experiments E0–E9)

Inspected additionally: `plan2.md` (§2 decisions, §6 escrow proof, §7 identity), `docs/DEVELOPER_PLAYBOOK.md` (§7, §14), and the code both plans cite (agreement/auth services, repositories, migrations `0001`/`0002`, stub adapter, wallets kit, Worker/Express routers).

**Phase numbering warning:** P2 Plan “Phase 2” = `plan2.md` §7 “Phase 3”. P3 documents “Phase 3” = `plan2.md` §6 “Phase 2”. The numbering collision is itself a **[CONFLICT]** risk for cross‑references; this reconciliation uses “P2” for identity/agreements and “P3” for Trustless Work throughout.

Classification key — **CONFIRMED**: established by existing code or approved decisions · **RESEARCHED**: supported by external documentation/audit or completed research (P3 Assessment’s [DOCUMENTED]/[TESTED] host probes) · **PROPOSED**: suggested solution, not yet approved · **UNKNOWN**: requires evidence or a decision · **CONFLICT**: plans or existing implementation disagree.

> **OD-01 overlay (8 December 2026):** the founder approved the V1 lifecycle and signing
> model recorded in `docs/OWNER-DECISION-REGISTER.md` OD-01: both parties accept the same
> immutable version → client funds → freelancer submits → client separately signs
> approval → freelancer separately signs release/claim. Where earlier text in this
> document still treats the approver question as undecided, OD-01 now decides the
> **product** answer (the client is the V1 approver and never signs to receive funds).
> The Trustless Work role/wallet mapping, transaction sequence, fee behaviour and
> recovery details remain subject to Testnet verification. The detailed reconciliation
> is in §9; unresolved findings are preserved, not deleted.

---

## Executive summary

1. The two workstreams are **complementary, not competing**: P2 builds the identity/acceptance foundation (who the parties are, what they accepted); P3 connects money movement to a Trustless Work escrow. Neither plan contradicts the approved product decisions in §1 below. — **CONFIRMED**
2. **P3 implementation cannot start on today’s agreement model.** Its deploy precondition (“both parties accepted”) currently means two booleans with implicit creator acceptance. P3 must gate on P2’s acceptance records. P2 tasks T3/T4 are therefore hard predecessors to P3 implementation (not to the throwaway PoC). — **CONFLICT** (P3 Assessment §2 wording vs P2 rules; see R‑07)
3. **P2 schema decisions are not all P2‑local.** Approver identity, escrow asset (USDC vs XLM), fee fields inside the accepted snapshot, receiver‑wallet designation, and “revise after deploy” all change what P3 must build. Five such decisions must be taken **before P2 coding begins** (§6), even though most P3 PoC experiments can run in parallel. — **UNKNOWN/PROPOSED**
4. **The economics are unproven and both plans agree.** `platformFee` unit, funding sufficiency (exactly `amount` vs `amount+fees`), testnet protocol fee, dispute sum rule, fee leakage on refund, and float round‑trip are all **[UNKNOWN]** until PoC E2/E4/E5/E7 produce balance‑delta evidence. Any P2 fee‑summary UI must keep the A1 “intended, not verified” caveat until then. — **RESEARCHED unknowns, agreed by both plans**
5. **A missing experiment:** neither P3 document tests anchoring the accepted agreement hash on‑chain (memo/metadata/milestone description), which `plan2.md` §2.2 requires be attempted and its limitation recorded. Suggested correction only (§8). — **UNKNOWN**
6. **Migration numbering collides:** both P2 (T0 `user_emails`) and P3 Assessment §8 (`escrow_operations`) claim `0003`. Numbers must be assigned in actual implementation order. — **CONFLICT**
7. Post‑funding change path converges once language is tightened: there is **no cancel endpoint and no timeout refund in V1** [RESEARCHED]; the only post‑funding change route is dispute + human‑resolver distribution, and P2’s “cancellation/refund or dispute” phrasing should be corrected to say so. — **CONFLICT (wording) / CONFIRMED (mechanism)**

---

## 1. Confirmed decisions that must remain unchanged

| # | Decision | Basis |
|---|---|---|
| C‑1 | Privy DID is the canonical account identity; email/wallet are verified associations only; **never auto‑merge** on email match | **CONFIRMED** — approved rule; current code already keys users by `(provider, provider_subject)` in both auth repositories |
| C‑2 | Authentication = Privy email OTP + Google only; no email/password | **CONFIRMED** — `pollarPrivy.ts` `loginMethods: ["email","google"]`, AuthModal tabs, legacy routes unmounted |
| C‑3 | Both parties explicitly accept the **same immutable version**; acceptances are separate records | **CONFIRMED** product rule, restated by OD‑01. Current code violates it (implicit creator flag, booleans) — that is the P2 gap, not a decision change |
| C‑4 | Pre‑funding edit → new version + renewed acceptance; post‑funding terms immutable; post‑funding change = cancel/refund‑or‑dispute process + new agreement | **CONFIRMED** rule as product intent. The **cancel/refund leg is not an available V1 path**: no cancel endpoint or timeout refund is documented (R‑31/R‑33, §9.5). Post‑funding change today = dispute + resolver distribution + new agreement |
| C‑5 | Client approves, freelancer separately signs release/claim; TrustFlow holds no user signing keys; no platform release key | **CONFIRMED** rule (OD‑01: the client is the approver and never signs to receive funds); contract support **RESEARCHED** (distinct approver/releaseSigner roles and endpoints), role/wallet mapping still unverified |
| C‑6 | Trustless Work **V1 on Stellar Testnet** is the sole escrow authority; V2 beta not mixed in; custom Soroban prototype deferred | **CONFIRMED** decision; V1/V2 divergence **RESEARCHED** (P3 Assessment §1.1) |
| C‑7 | One agreement = one escrow = one milestone = one payout for V1 | **CONFIRMED** as P3 product rule taken as given; P2 snapshot has a deliverables *list*, which must map into the single milestone (R‑04) |
| C‑8 | Fees deducted from escrow on release, no gross‑up (1% platform; 0.3% protocol if applicable) — **intended model only, not yet verified** | **CONFIRMED** as intended arithmetic; enforcement **UNKNOWN** pending PoC |
| C‑9 | No deadline‑triggered timeout refund; `deadline` is an app‑level term only | **CONFIRMED** — matches code copy and **RESEARCHED** absence in V1 API |
| C‑10 | No chat, no usernames/directory in V1; waitlist deferred/outside MVP | **CONFIRMED** — absent in code; waitlist deferred by owner (A2) |
| C‑11 | A wallet/API response never proves success; state transitions require Horizon `successful=true` + read‑back agreement | **CONFIRMED** principle in both plans and playbook §7 |
| C‑12 | Both runtimes (Express/file, Worker/D1) must behave identically; logic in shared services | **CONFIRMED** architecture constraint, restated in both plans |

---

## 2. Conflicts and dependencies (by review area)

### 2.1 Identity and participant resolution

| ID | Finding | Class |
|---|---|---|
| R‑01 | P3 deploy prerequisite “all role addresses resolved from verified TrustFlow wallets” is only satisfiable **after claim/binding** for email‑invited counterparties. P2’s “execution parameters resolved at funding” (§2.3) aligns if resolution is frozen at deploy‑build (§2.6). Neither plan states the resulting rule explicitly: *no deploy intent for an agreement whose party user ids are unbound.* | **PROPOSED** (rule to adopt) |
| R‑02 | **Receiver‑wallet designation is unspecified in both plans.** P2 resolves escrow wallets “at funding” but defines no rule for *which* of a user’s wallets (embedded primary vs linked external) becomes `receiver`/`releaseSigner`, and no point at which the designation freezes. If the designation can change after acceptance without hashing, payout destination changes without re‑acceptance — contradicting C‑3. Reconciled proposal: recipient designates receiver wallet during claim/binding, designation is frozen into the version snapshot **before** either party accepts that version, and unlinking is blocked for designated wallets (extends today’s active‑agreement unlink guard). | **CONFLICT** (P2 §2.3 vs C‑3 if unresolved); proposal **PROPOSED** |
| R‑03 | Approver identity: code today carries a distinct `approver` address (UI always sets approver=payer — **CONFIRMED**). P2 leaves approver‑user semantics open (§12.4); P3 proposes constraining `approver == payer` for V1 but flags it **ASSUMPTION** needing sign‑off. If a distinct approver is allowed, P2 must bind a third user id and P3 must handle a non‑party signer; if constrained, P2 can drop `approver_user_id` entirely. Schema shape depends on this. **OD-01 update (8 Dec 2026):** the product answer is now decided — the **client is the V1 approver** and the client funds the escrow in the V1 journey. The remaining question is technical: which wallet holds the `approver` role and whether it must equal the funder wallet. See §9. | Product decision **RESOLVED** by OD-01; wallet/role mapping **UNKNOWN** (E2/E3) |
| R‑04 | Deliverables mapping: P2 snapshot has `deliverables[]`; P3 deploys exactly one milestone with a `description` (length/content limits **UNKNOWN**). Derivation rule (join, truncate, hash‑reference) is undefined in both. P3’s “description references the agreement version” is **PROPOSED**. | **UNKNOWN** |
| R‑05 | Embedded‑wallet provisioning can end in `manual_review`/failure (existing state machine — **CONFIRMED** code paths), leaving a signed‑up user with no role address. P3 preflight must treat “no verified wallet” as a blocked‑with‑reason state, not an exception. Neither plan states this copy/flow. | **PROPOSED** |

### 2.2 Email invitations and wallet associations

| ID | Finding | Class |
|---|---|---|
| R‑06 | P2 claim requires the invited email to be among the claimer’s **verified Privy emails synced at claim time**. This depends on P2 T1 (plural extraction) — `extractVerifiedEmail` today returns only the first match (**CONFIRMED**). P3 has no dependency on invitations except R‑01, but its E1/E5 “separate session” signing drills assume accounts already exist via Privy; PoC accounts are throwaway and unaffected. | **CONFIRMED** dependency (P2‑internal) |
| R‑07 | **P3 Assessment §2 prerequisite cites “existing TrustFlow gate” (booleans + implicit creator acceptance) as the acceptances precondition for deploy.** That gate violates C‑3. P3 *implementation* must instead require P2 acceptance records on the current version. The PoC harness is unaffected (manual steps). Suggested correction recorded in §8. | **CONFLICT** (assessment wording vs approved rules) |
| R‑08 | Wallet‑association precedents differ by phase: P2 resolution/invitation accepts a *linked* wallet as a participant identifier; P3 signing additionally needs the association to be the **frozen role address** for that escrow. An external wallet linked *after* acceptance must not silently become `receiver` (see R‑02). Linking a new wallet is otherwise unrestricted — P3 signing authorization must check the frozen snapshot, not “any wallet of this user”. | **PROPOSED** (rule consistent in both plans) |

### 2.3 Snapshots, hashing, version integrity

| ID | Finding | Class |
|---|---|---|
| R‑09 | **Fee model is outside today’s hashed terms.** Neither `AgreementTerms` nor P2’s proposed v2 snapshot (§2.3, as written) includes a fee field, while P3 deploy sends `platformFee` from config. Parties would accept terms that don’t bind the fee rate applied to them; a config change between acceptance and deploy would alter economics post‑acceptance. Reconciled proposal: snapshot v2 includes `feeModel { platformFeePercent, protocolFeePercentBasis }` frozen at creation (protocol leg labelled “if applicable” until F3). | **CONFLICT** (P2 snapshot vs C‑3/C‑8); proposal **PROPOSED** |
| R‑10 | **Revise‑after‑deploy is unhandled.** P2 allows pre‑funding revisions (new version). P3 deploys an escrow with immutable‑ish properties; `update-escrow` exists pre‑funding but requires the **platformAddress** signature [RESEARCHED], while P3 proposes keeping that key offline/manual — operationally incompatible with prompt updates. Options: (a) prohibit revisions once a deploy intent exists (PROPOSED, simplest); (b) update‑escrow flow with an online/manual platform signer; (c) abandon unfunded escrow and redeploy (duplicate‑contract hazard, E8). Neither plan chooses. | **UNKNOWN** (decision required; (a) proposed) |
| R‑11 | **Hash anchoring absent from P3 experiments.** `plan2.md` §2.2 requires attempting to anchor the accepted version hash in a memo/metadata field and recording the limitation if unsupported. P3 Assessment/PoC contain no anchoring experiment (only F8 “receiverMemo handling” observation). P2 correctly treats the DB hash as evidence but claims no chain anchoring. | **UNKNOWN** — suggested PoC addition E10 (§8) |
| R‑12 | Amount representation: P2 snapshot stores decimal **strings** (≤7dp); TW V1 payloads are JSON **numbers** — float round‑trip safety is **UNKNOWN** (F5/E4). Until E4 proves the safe domain, accepted amounts may not be deployable exactly as accepted. Whether to constrain new agreement amounts (e.g. USDC ≤2dp) is a product decision neither plan takes. Deploy read‑back equality check before `FUNDED` is **PROPOSED** in both plans’ spirit. | **UNKNOWN** |
| R‑13 | `engagementId`: P3 proposes agreement id as the stable correlation/recovery key **[ASSUMPTION]**. Compatible with P2 (agreement id is stable across versions). But it also means a *revised* agreement redeployed after abandonment reuses the engagement — R‑10 interacts. Recovery uniqueness per agreement (one deploy intent) is **PROPOSED** in P3 §9. | **PROPOSED** |

### 2.4 Acceptance records and authorization

| ID | Finding | Class |
|---|---|---|
| R‑14 | Authorization must become **two‑factor**: (i) caller user id is the bound party for the role (P2), **and** (ii) signing wallet equals the frozen escrow role address (P3). Today’s wallet‑only checks (**CONFIRMED** in `agreement.service.ts`) satisfy neither half after P2 lands. P3 §3 states the wallet half; P2 §4.4 states the user half; neither states both. | **PROPOSED** (combined rule) |
| R‑15 | Off‑chain acceptance (P2) vs on‑chain milestone approval (P3) are distinct acts by possibly the same wallet (payer). UI/copy must never merge them; current `APPROVED` status means only the off‑chain act — playbook already warns (**CONFIRMED**). P3 needs a verified‑approval state distinct from both (see R‑17). | **CONFIRMED** distinction; state design **PROPOSED** |
| R‑16 | Current post‑submission “request changes → FUNDED” loop (**CONFIRMED** code) has no P3 counterpart: change‑milestone‑status is a free‑form communication marker [RESEARCHED], and once approved, the flag persists and release can proceed. P2 already proposes removing/gating the loop (its §12.5). Any on‑chain revision signal is pre‑approval only. | **CONFLICT** (existing code vs both plans) — removal **PROPOSED** in P2, decision §5 |

### 2.5 Wallet ownership and signing responsibilities

| ID | Finding | Class |
|---|---|---|
| R‑17 | **No transaction‑signing code exists.** `walletsKit.ts` provides connect + SEP‑53 *message* signing; catalog rows carry `txSignFuture: true`; no `signTransaction` function (**CONFIRMED** by inspection). P3 §6 states this accurately. | **CONFIRMED** |
| R‑18 | **Privy embedded Soroban XDR signing is UNKNOWN** (P3 E1b gate, precisely specified in PoC §3). If ruled out, P2’s onboarding assumption (embedded wallet = default transaction wallet) fails for escrow actions: embedded‑only users must link an external wallet to fund/approve/release. This does not block P2 identity coding, but blocks any P2 copy/flow promising embedded signing and shapes P3 frontend routing. | **UNKNOWN** (E1b) |
| R‑19 | Deployer identity: P3 proposes payer‑signs‑deploy **[ASSUMPTION]**; `plan2.md` §12.2 and Playbook §14 require an owner decision and warn against assuming payer/freelancer. The P3 documents themselves list role‑mapping sign‑off as a gate, so there is no silent contradiction — but it must not be treated as decided. | **PROPOSED** (payer), approval **UNKNOWN** |
| R‑20 | Platform/resolver custody: P3 proposes public addresses as config with keys offline/human‑held **[ASSUMPTION]**. If R‑10 option (a) is adopted, offline platform key is fine (update‑escrow unused). If (b), custody model must be reopened. Resolver appointment (founder per plan2) and signing procedure remain **UNKNOWN** operationally. | **PROPOSED / UNKNOWN** |

### 2.6 Trustless Work roles and agreement‑to‑escrow mapping

| ID | Finding | Class |
|---|---|---|
| R‑21 | Role set and contract gates (approver/serviceProvider/receiver/releaseSigner/platform/disputeResolver; release needs approval + undisputed + releaseSigner; dispute forbidden to resolver) are **RESEARCHED** from provider docs + audit. Mapping freelancer = serviceProvider+receiver+releaseSigner and client/payer = approver(+signer) is **[ASSUMPTION]** in P3, consistent with OD‑01/C‑5/C‑7. | **RESEARCHED** gates; mapping **PROPOSED** |
| R‑22 | Asset scope: P2 snapshot/validation today allows `USDC` **or XLM** (**CONFIRMED** `validateTerms`); P3 finds **no evidence** XLM escrow works in V1 and scopes PoC to USDC (**UNKNOWN**). Until proven, P2 must not let XLM agreements imply fundability. Options: restrict new agreements to USDC, or keep XLM terms with explicit “escrow not available for XLM” state. | **CONFLICT** (current validation vs P3 evidence); decision **UNKNOWN** |
| R‑23 | Role‑address freezing point conflicts in wording: P2 §2.3 “resolved at funding” vs P3 §3 “frozen into DB at deploy intent” + §8 snapshot columns. Reconciled reading: resolve at deploy‑build (immediately before funding sequence), freeze in `escrow_operations`/agreement snapshot columns — which is also R‑02’s freeze point. Wording in P2 should be corrected (§8). | **CONFLICT** (wording), mechanism **PROPOSED** |
| R‑24 | Trustline conventions differ V1 vs V2 (issuer `G…` in requests, `C…` in read‑backs) — **RESEARCHED**. P2 has no trustline concept in snapshot; readiness (freelancer/platform trustlines before release) is a P3 preflight concern, but P2 onboarding copy must not promise one‑click funding for fresh wallets (playbook §14 already flags fresh‑wallet XLM+trustline readiness). | **RESEARCHED**; UX **PROPOSED** |

### 2.7 Funding, fees, release, reconciliation

| ID | Finding | Class |
|---|---|---|
| R‑25 | `platformFee` unit (**UNKNOWN**, E2/F1), funding sufficiency (**UNKNOWN**, E5/F2), testnet protocol fee + rounding (**UNKNOWN**, E5/F3–F4), dispute sum rule + refund fee leakage (**UNKNOWN**, E7/F6), XLM network‑fee payer per action (**UNKNOWN**, F7). Both P2 (fee summary caveat) and P3 (§4.3) agree nothing is proven. P2 §6.1’s pre‑acceptance fee/net summary must retain A1’s “intended/not verified” labelling until E5 lands. | **UNKNOWN** (agreed) |
| R‑26 | If E5/F2 proves release requires `amount+fees` pre‑funding, that **contradicts C‑8** — P3 PoC §6 correctly makes it a no‑go trigger requiring owner re‑approval. P2 snapshot semantics (“agreed amount = funded amount”) would then need renegotiation, not silent gross‑up. | **UNKNOWN** with **CONFIRMED** no‑go rule |
| R‑27 | Operation ledger: P3 proposes `escrow_operations` (intent→built→signed→submitted→confirmed/failed/unknown, unique idempotency key) — **PROPOSED**. Alignment requirement from P2: each operation must record the `agreement_versions.id` + hash it acts on (P3’s proposed key `agreement+action+expected_version` should be read as P2’s fencing version **plus** version id/hash). Reconciliation (Horizon + TW read‑back, `validateOnChain`) is the only path to `CONFIRMED` — agreed by both. | **PROPOSED** |
| R‑28 | Status taxonomy gap: playbook requires an approved-awaiting-release state (verified approval, release pending) which does not exist (**CONFIRMED** absent; today `APPROVED` is off‑chain only). Adding statuses to D1 needs a table‑rebuild migration (CHECK constraint) — P3 §8 notes this only for a possible `RESOLVED_SPLIT` status. Both the awaiting‑release split and the resolver‑split outcome mapping (full release→`RELEASED`, full refund→`REFUNDED`, split→?) are **UNKNOWN** decisions belonging in the P3 implementation migration, designed alongside P2’s lifecycle rework. **OD-01 update:** the awaiting-release state is approved and canonically named `APPROVED_AWAITING_FREELANCER_RELEASE` (`APPROVED_AWAITING_RELEASE` remains an alias in older text). The resolver-split terminal mapping is still unresolved. | State **RESOLVED** by OD-01; persisted schema + resolver mapping **UNKNOWN** |
| R‑29 | Fulfilment evidence on‑chain: P3 step 4 sends `newEvidence` (URL/hash) signed by freelancer. Publishing a user‑supplied URL on‑chain is a privacy/disclosure decision neither plan addresses; P2’s fulfilment `evidenceUrl` is free‑text off‑chain today (**CONFIRMED**). Recommend hash‑only or explicit user warning — **UNKNOWN** (product/privacy). | **UNKNOWN** |
| R‑30 | Whether the contract *requires* on‑chain fulfilment status before approval is unproven (E3 proves the happy‑path order, not the gate). P3’s step order is **PROPOSED** sequencing. | **UNKNOWN** (partially testable in E3) |

### 2.8 Disputes, refunds, post‑funding changes

| ID | Finding | Class |
|---|---|---|
| R‑31 | **No cancel endpoint, no timeout in V1 [RESEARCHED].** Post‑funding “cancellation” = either party opens dispute → human resolver distributes. P2 §7/§11 wording (“cancellation/refund or dispute process”) overstates available paths and should be corrected (§8). Pre‑funding mutual cancel remains app‑only — agreed. | **CONFLICT** (P2 wording vs RESEARCHED API) |
| R‑32 | Resolver cannot open a dispute [RESEARCHED]; if neither party disputes, funds can remain locked after approval‑without‑release or disagreement. Both plans/playbook disclose this; the *process* (who may open, response windows, owner’s own signing procedure, split authority) remains **UNKNOWN** (plan2 §5.1). P2 dispute UI copy must not promise resolution timelines. | **UNKNOWN** (process), **CONFIRMED** (disclose dead‑end) |
| R‑33 | Full‑refund‑to‑payer executability and fee leakage on refund are **UNKNOWN** (E7/F6). Until proven, “cancel and refund the original” (C‑4) is a product *intent* whose on‑chain cost/outcome is unmeasured; UI must not promise exact refund amounts post‑funding. | **UNKNOWN** |
| R‑34 | Deadline has no on‑chain effect **[RESEARCHED]**; both plans and current copy agree. Client‑silence path = dispute only. | **CONFIRMED** |

### 2.9 Express/Worker and D1/file consistency

| ID | Finding | Class |
|---|---|---|
| R‑35 | **Migration number collision:** P2 T0 claims `0003_user_identities`; P3 Assessment §8 claims `0003` for `escrow_operations` + agreement alters. First implementation wins the number; the other renumbers. Numbers in both plans are provisional. | **CONFLICT** |
| R‑36 | File‑store parity gap: P3 §8 is D1‑only SQL and never mentions the Express/file runtime, while P2 §2.1.6 requires dual implementations. `escrow_operations` therefore needs a `JsonFileStore` equivalent (dev/tests) or an explicit, justified D1‑only exception with Express behaviour defined (e.g. 501 with capability honesty). Undecided. | **CONFLICT** (P3 proposal vs P2 principle) |
| R‑37 | TW API key plumbing: stub adapter reads `process.env` (**CONFIRMED**, broken on Worker — also flagged in playbook). Both plans agree config must flow via `runtime.config.ts`/`TrustFlowWorkerEnv` as Worker secrets; never `VITE_*`. P3’s server‑only REST client (not browser SDK with `NEXT_PUBLIC_API_KEY`) is **PROPOSED** and consistent with P2’s no‑secret‑in‑client stance. | **CONFIRMED** defect; fix **PROPOSED** |
| R‑38 | Existing 501‑gate tests enforce stub behaviour (**CONFIRMED**); P2 T4 and P3 implementation both modify adjacent agreement routes. Test edits must be coordinated in implementation order to avoid false failures. | **CONFIRMED** coordination need |
| R‑39 | Rate limiting: TW’s 50 req/min bucket is per‑API‑key (all users share) [RESEARCHED]; backoff parameters **UNKNOWN** until E9. This is a separate limiter from P2’s resolve/invite limiters — do not merge counters. | **RESEARCHED** limit; parameters **UNKNOWN** |

### 2.10 Testing and sequencing dependencies

| ID | Finding | Class |
|---|---|---|
| R‑40 | P3 PoC (throwaway harness, local secrets, manual signing) has **no dependency** on P2 implementation and can run in parallel with P2 T0–T2. Its E1b (Privy signing) shares the live‑Privy environment P2 T9 needs — one live verification effort should serve both. | **CONFIRMED** (by plan structure) |
| R‑41 | P3 *implementation* depends on P2 T3+T4 (participant user ids, acceptance records, `READY_FOR_FUNDING` semantics, funded‑lock guards) **and** on PoC exit (E0–E8 + role/fee sign‑offs). P2 implementation depends on P3 *research* only for the §6 schema decisions (approver, asset, fee‑in‑snapshot, receiver freeze, revise‑after‑deploy) — not on PoC completion, except fee‑summary copy (R‑25). | **CONFIRMED** dependency structure |
| R‑42 | Shared live gates must not be double‑claimed: “Privy verified” (P2) ≠ “Privy can sign Soroban XDR” (P3 E1b). Evidence for one does not imply the other. | **CONFIRMED** distinction |

---

## 3. Decisions requiring product‑owner approval

**Before P2 coding (schema‑shaping):**
1. ~~Approver = payer always in V1, or distinct approver user permitted?~~ **Resolved by OD‑01 at the product level (8 December 2026): the client is the V1 approver and funds the escrow. Remaining technical question: which wallet holds `approver`, and must it equal the funder wallet? (R‑03; E2/E3.)**
2. Escrow asset scope for new agreements: USDC‑only, or XLM‑allowed‑but‑unfundable with explicit copy? (R‑22)
3. Fee model frozen into the accepted snapshot (R‑09 proposal) — yes/no.
4. Receiver‑wallet designation: designated by recipient at claim and frozen before acceptance (R‑02 proposal) — approve rule.
5. Revise‑after‑deploy: prohibit revisions once a deploy intent exists (R‑10 option a)? 
6. Wallet‑only recipient rule (carried from P2 §12.1): block + invite‑by‑email vs pending wallet participant.
7. `DRAFT` semantics and post‑submission revision‑loop removal (R‑16, P2 §12) — confirm removal.
8. Amount constraints pending F5 evidence (R‑12): keep ≤7dp strings with read‑back equality gate, or restrict USDC to ≤2dp now?

**Before P3 implementation (in addition to PoC §6 gates):**
9. Role mapping sign‑off: deployer = payer (R‑19), freelancer holds serviceProvider+receiver+releaseSigner, platformAddress custody arrangement, dispute‑resolver appointment (founder?) and signing procedure (R‑20).
10. Fee formula as *measured* (F1–F4) and dispute sum rule/fees‑on‑refund (F6) — including the no‑go if gross‑up is required (R‑26).
11. Status taxonomy: the awaiting-release state is approved by OD‑01 as `APPROVED_AWAITING_FREELANCER_RELEASE` (alias `APPROVED_AWAITING_RELEASE`); resolver‑split terminal mapping remains open (R‑28).
12. Evidence‑on‑chain disclosure rule (R‑29).
13. Hash‑anchoring outcome acceptance: if E10 (suggested) cannot anchor, accept DB‑only immutability claims wording (R‑11).

---

## 4. Technical questions requiring Testnet evidence

From P3 PoC (unchanged, §7 of PoC Plan): `platformFee` unit (F1/E2) · funding sufficiency (F2/E5) · testnet protocol fee + 7dp rounding (F3–F4/E5) · JSON‑number round‑trip (F5/E4) · dispute sum rule + refund leakage (F6/E7) · XLM fee payer per action (F7) · milestoneIndex basis (F8/E3) · `contractId` acquisition/recovery (E2/E8) · Privy embedded XDR signing (E1b) · external‑wallet XDR signing (E1a) · read‑endpoint paths (E0) · 429 behaviour (E9) · XLM‑as‑asset (E‑scope ruling).

**Added by this reconciliation (suggested, not yet in either plan):**
- **E10 — Hash anchoring probe:** check deploy/milestone payloads for any memo/metadata/description field that can carry the v2 snapshot hash; record whether a read‑back returns it verbatim. (R‑11)
- **E3 extension — approval gate:** attempt approve *before* any change‑milestone‑status to learn whether on‑chain fulfilment is contract‑required or only P3 sequencing. (R‑30)
- **E7 extension — post‑approval dispute:** open dispute after approval, confirm release blocked and resolution still distributes (P3 step 7 asserts this ordering from docs; PoC currently disputes a funded‑unapproved escrow). (**UNKNOWN**)

---

## 5. Recommended implementation order

```
Parallel track A (P2 identity)                Parallel track B (P3 evidence)
─────────────────────────────                ──────────────────────────────
Owner decisions §3 (1–8)                     PoC E0, E1a/E1b, E9 (read-only + signing drills)
  → T0/T1 identities + plural emails           → E2–E8 experiments (+ suggested E10)
  → T2 recipient resolution                    → evidence bundle + go/no-go (§6 of PoC)
  → T3 participants + create-by-descriptor
  → T4 versions/acceptances/hash v2
     (fee field, receiver freeze per §3)
  → T5 invitations + mail
  → T6/T7 frontend + hardening (fee copy caveated)
Combined live gate: Privy live + mailbox + E1b results recorded once.

Track C (P3 implementation) — starts only when §6.2 gate passes:
  renumbered escrow migration (ops ledger + role snapshots + status decision)
  → server-only TW client + orchestration service (shared by both transports)
  → wallet signTransaction (external; embedded only if E1b proved)
  → four signing surfaces + reconciliation polling
  → deliberate updates to 501-gate tests
```

Rationale: identity/acceptance semantics (Track A) are prerequisites for every P3 precondition and authorization check; PoC evidence (Track B) is independent throwaway work that de‑risks Track C and the five P2 schema decisions; Track C without either track would encode assumptions both plans explicitly forbid.

---

## 6. Must be completed before Phase 2 coding begins

Decisions (from §3, items 1–8): approver **wallet** mapping (the approver is the client per OD‑01; the wallet question remains) · asset scope · fee‑in‑snapshot · receiver‑designation freeze rule · revise‑after‑deploy rule · wallet‑only recipient rule · `DRAFT`/revision‑loop disposition · amount‑domain rule pending F5.

Already satisfied / to record at kickoff: waitlist deferral is recorded (A2); live‑Privy verification (P2 T9) is **not** a precondition for starting T0–T2, but no “live” claims may be made until it passes; migration numbering must be re‑confirmed globally (`0003` assigned to whichever of P2/P3 implements first — R‑35).

## 7. Must be proven before Phase 3 implementation begins

**Evidence (PoC exit bundle, E0–E8 must pass or be owner‑waived in writing):** E1a external signing · E1b Privy signing proven‑or‑ruled‑out with fallback decision · E2 deploy + `platformFee` unit + reliable `contractId` · E3 index basis/flags · E4 exact‑amount funding at 7dp · E5 release in separate session with measured fee split (F1–F5, F7) · E6 negative gates · E7 dispute/resolve incl. full‑refund distribution (F6) · E8 recovery drills (no blind deploy rebuild; direct‑submit + indexer; identical‑XDR dedupe). E9 + indexer‑lag characterisation are “should” items unless waived. Suggested E10 hash‑anchoring outcome recorded (R‑11).

**Sign‑offs:** role mapping incl. deployer identity, approver constraint, resolver appointment + custody, platform wallet custody (§3 items 9–13); measured fee formula locked for UI copy.

**Code prerequisites (Track A):** P2 T3 participant binding + T4 acceptance records/versioning complete, so deploy gating and authorization use user‑id + frozen‑address checks (R‑07, R‑14); `FUNDED` reachable **only** through verified funding (current unreachable‑`FUNDED` defect closed by design, not by a bypass); status‑taxonomy decision (R‑28) taken so the escrow migration is written once. **OD‑01 adds:** the client is the approver; approval and release are separately authorized operations; `APPROVED_AWAITING_FREELANCER_RELEASE` persists across a failed release; release retry is idempotent and cannot repeat approval or create a second payout (§9.6–§9.7).

---

## 8. Suggested corrections to the existing plans (partly applied by OD-01 alignment)

> The 8 December 2026 OD-01 alignment applied the post-funding wording correction (P2 item
> 2) and the P3 deploy-precondition correction (P3 item 1). All other suggestions below
> remain unapplied and are preserved as proposals, not silently deleted.

**To P2 Plan:**
1. §2.3: add `feeModel` to the hashed snapshot (R‑09); replace “resolved at funding” with “resolved and frozen at deploy‑build, recorded against the funded version” (R‑23); add receiver‑designation freeze at claim/binding (R‑02).
2. §7 + §11 acceptance bullet: replace “cancellation/refund or dispute process” for post‑funding changes with “dispute + resolver distribution (there is no cancel endpoint or timeout refund in V1); exact refund outcome/fees subject to PoC E7” (R‑31/R‑33).
3. §6.1: lock the pre‑acceptance fee/net summary to “intended model” labelling until PoC E5 (R‑25).
4. Migration numbers (`0003`/`0004`…) marked provisional pending global sequencing (R‑35).

**To P3 Assessment:**
1. §2 prerequisites: replace “existing TrustFlow gate” with “P2 acceptance records on the current version (Track A T4)” as the implementation precondition; note PoC harness is exempt (R‑07).
2. §8: mark migration number provisional (R‑35); add file‑store parity requirement or explicit D1‑only exception for `escrow_operations` (R‑36); add `APPROVED_AWAITING_RELEASE` to the status decision alongside `RESOLVED_SPLIT` (R‑28); record `version_id`+hash on each operation row (R‑27).
3. §2 step 4: flag on‑chain evidence publication as a disclosure decision (R‑29).

**To P3 PoC Plan:**
1. Add **E10 hash‑anchoring probe** (R‑11) and the E3‑extension approval‑gate probe (R‑30); consider E7 post‑approval dispute ordering (§4).
2. §6 go/no‑go: add “P2 T3/T4 complete (participant binding + acceptance records)” as an implementation‑start item distinct from PoC pass/fail (R‑41).

---

## 9. OD-01 lifecycle alignment (added 8 December 2026)

This section reconciles the approved OD-01 lifecycle with the findings above. It does not
replace them: anything not explicitly resolved here keeps its earlier classification.

### 9.1 Approved action model

| # | Product action | V1 actor | Authorization | Trustless Work V1 operation (documented shape only) | Verified? |
|---|---|---|---|---|---|
| 1 | Create and accept the agreement version | Either party initiates; **both** accept | Off-chain acceptance records bound to the same version id + hash | None required for acceptance | Product rule **CONFIRMED**; no chain proof needed unless PoC proves otherwise |
| 2 | Fund escrow | **Client** | Client wallet signs the funding transaction after both acceptances | Deploy (`signer` = payer, **ASSUMPTION**) then `fund-escrow` (`signer` = funder) | Role mapping **UNVERIFIED** (E2/E4) |
| 3 | Submit completed work | **Freelancer** | App-level submission tied to the agreement + frozen acceptance criteria | `change-milestone-status` (`serviceProvider`) | Contract gate **UNKNOWN** (E13) |
| 4 | Approve submitted work | **Client** (V1 approver) | Client wallet signs a separate approval action | `approve-milestone` (`approver`) | Wallet mapping **UNKNOWN** (E3); no funds should move |
| 5 | Claim/release funds | **Freelancer** (recipient) | Freelancer wallet signs release to the designated wallet | `release-funds` (`releaseSigner`) | Fee/retry behaviour **UNKNOWN** (E5/E6/E8) |

Deploy is part of the funding sequence, but whether deploy and `fund-escrow` are one or two
signatures is **not decided by OD-01** and must be recorded in the PoC. OD-01 decides only
that acceptance, funding, submission, approval and release are distinct authorizations.

### 9.2 Application lifecycle to existing status mapping (proposal)

This is an application-level mapping, **not** Trustless Work's status names.

| OD-01 lifecycle state | Existing stored status | Proposed treatment |
|---|---|---|
| `DRAFT` | `DRAFT` | Logical state. Existing persisted `DRAFT` is a dead end; OD-07 recommends client-local drafts. Whether it remains persisted is **unresolved** (do not silently decide). |
| `AWAITING_ACCEPTANCE` | `CREATED` | Derived from acceptance records on the current version (P2 Plan §7). May stay derived rather than become a new stored status. |
| `READY_TO_FUND` | `READY_FOR_FUNDING` | Same meaning; naming alias only. Keep the stored name until a deliberate rename. |
| `FUNDED / IN_PROGRESS` | `FUNDED` | `IN_PROGRESS` is a display phase after verified funding; no separate stored status required. |
| `SUBMITTED` | `FULFILMENT_SUBMITTED` | Alias: work submitted, not yet reviewed. |
| `AWAITING_CLIENT_APPROVAL` | `FULFILMENT_SUBMITTED` | Derived sub-state while the client reviews (or split into an explicit status in implementation). |
| `APPROVED_AWAITING_FREELANCER_RELEASE` | `APPROVED` today is **off-chain only**; new status required | The approved recovery state. Must never collapse to `RELEASED`, and a release failure must never revert it to `FUNDED`. |
| `RELEASED` | `RELEASED` | Terminal only after verified release read-back. |
| (not in happy path) `DISPUTED` | `DISPUTED` | Only through a verified dispute path; resolver outcome mapping after E7. |
| (not in happy path) `REFUNDED` | `REFUNDED` | Only after a verified resolver refund. No automatic refund. |
| (not in happy path) `CANCELLED` | `CANCELLED` | Pre-funding mutual cancel only. No post-funding cancel endpoint is known. |

### 9.3 What OD-01 resolves

- Approver identity at the product level: the **client** is the V1 approver.
- Funding actor: the **client** funds; the freelancer does not fund in the V1 journey.
- Acceptance model: both parties accept the same immutable version through records.
- The five actions are distinct; submission authorizes nothing; approval is not release.
- `APPROVED_AWAITING_FREELANCER_RELEASE` is an approved recovery state (alias
  `APPROVED_AWAITING_RELEASE`).
- Failed release retries must be idempotent and must not repeat approval or pay twice.
- No automatic release/refund from rejection, silence or timeout; no post-funding edits.

### 9.4 What remains unresolved or unverified (preserved)

- Exact Trustless Work transaction sequence and role mapping (R‑21); deployer identity
  (R‑19); platform/resolver custody (R‑20).
- Whether the `approver` wallet must equal the funder wallet (technical half of R‑03).
- Receiver/release-signer wallet designation and freeze point (R‑02; OD‑04).
- Funding sufficiency at exactly `amount` with no gross-up (R‑26; E5/F2).
- `platformFee` unit, fee split, protocol fee on Testnet and rounding (R‑25).
- Privy embedded XDR signing per action (R‑18; E1b).
- Whether on-chain fulfilment is a contract precondition for approval (R‑30; E13).
- Post-approval dispute ordering (E11), hash anchoring (R‑11; E10), mutation boundaries
  (E12).
- Persisted status schema, resolver-split terminal mapping (R‑28) and migration numbering
  (R‑35).
- File-store parity for the escrow operation ledger (R‑36).
- `DRAFT` persistence semantics (OD‑07).

### 9.5 Document conflicts and their disposition

| # | Conflict | Disposition | Remaining risk |
|---|---|---|---|
| 1 | P2 Plan §7/§11 described post-funding change as “cancellation/refund or dispute”, but V1 has **no cancel endpoint and no timeout refund** (R‑31/R‑33). | P2 Plan wording corrected to “dispute + resolver distribution”; refund outcome remains subject to E7. | Refund amount/fee leakage unproven. |
| 2 | C‑4 says post-funding change = cancel/refund-or-dispute + new agreement. | Read the “cancel/refund” leg as **product intent**, not an available V1 path, until E7 proves a full-refund distribution. | Do not promise cancellation/refund in UI. |
| 3 | OD‑16 and the playbook named `APPROVED_AWAITING_RELEASE`; OD‑01 names `APPROVED_AWAITING_FREELANCER_RELEASE`. | Canonical name is the longer one; the short name is preserved as an alias in older documents. | None (naming only). |
| 4 | P3 Assessment §2 listed the “existing TrustFlow gate” as the deploy precondition (R‑07). | Replaced with P2 acceptance records on the current version. | P2 T3/T4 must land first. |
| 5 | P3 Assessment §3 treated `approver == payer` as an open assumption. | Product-level approver identity is decided by OD‑01; wallet/role mapping remains an E2/E3 question. | Do not state the mapping as proven. |
| 6 | P2 Plan §12.4 asked whether approver is always the payer. | Resolved at the product level: the client is the approver. The wallet question remains. | Same as #5. |
| 7 | plan2.md §2 says a funded change requires cancellation/refund + new agreement. | Kept as intent; annotated that no V1 cancel endpoint is verified and post-funding change is dispute-driven. | Owner must not be told refund is guaranteed. |
| 8 | Any text implying the client signs to receive funds. | None found in the reviewed documents; OD‑01 now states the contrary explicitly in the register and playbook. | Watch new UI copy. |

### 9.6 Phase 2 dependencies before Phase 3 implementation

Phase 2 must satisfy these before Phase 3 implementation (not before the throwaway PoC):

- T3 participant binding with payer/recipient/**approver** user ids; the client holds the
  approver role.
- T4 immutable agreement versions + separate acceptance records; both parties accept the
  same current version; pre-funding revisions invalidate prior acceptances.
- Explicit creator acceptance (no implicit flag) and funded-term lock guards at service
  **and** repository layers.
- Frozen acceptance criteria inside the accepted version, referenced by the freelancer's
  submission.
- Persisted lifecycle including `APPROVED_AWAITING_FREELANCER_RELEASE` and terminal
  handling for `RELEASED`; no transition from approval to release without a separate
  verified release action.
- Authorization based on bound party user id plus frozen role wallet.
- Escrow operation ledger with idempotency keys and a retry path that repeats only the
  failed release.
- Rejection/silence paths that move no funds and create no automatic refund.

### 9.7 Verification requirements added to the Testnet PoC

- **E2/E3:** record the actual signer for deploy, fund and approve; prove approval is a
  distinct transaction from funding and moves no funds; read back the `approved` flag.
- **E5:** prove release is signed by the freelancer and pays the designated receiver;
  induce a release failure after approval, prove approval survives, retry the same
  release intent, and prove no duplicate payout.
- **E6:** release-before-approval rejected; approval by the wrong signer rejected;
  double approval and double release/replay rejected; approval alone never sets
  `released`.
- **E8:** identical signed-XDR resubmission dedupes for the release retry.
- **E1b:** which wallet(s) can sign fund, approve and release; embedded vs external.
- **E11:** a dispute opened after approval blocks release and remains resolvable.
- **E13:** whether on-chain fulfilment status is required before approval.
- **E10:** whether the accepted version/hash can be anchored and read back from chain.
- **E12:** whether any post-funding mutation of roles, amount or fees is possible.

### 9.8 What must not be implemented until the PoC confirms it

- Any UI or copy treating client approval as payment/release, or implying the client
  receives funds.
- Any automatic release, refund or cancellation on rejection, client silence, deadline or
  timeout.
- Any post-funding agreement edit, cancel or refund flow.
- Any fee/net figure presented as verified before E2/E5.
- Any Trustless Work role mapping presented as proven before E2/E3/E5.
- Any split terminal state or refund promise before E7.
- Any release retry that re-runs approval or can create a second payout.

### 9.9 Decision and implementation gap report

- **Decided (OD‑01):** client approver and funder; freelancer submitter, recipient and
  releaser; both accept one immutable version; five distinct authorizations; approved-
  awaiting-release recovery state; no auto refund/release; funded terms immutable.
- **Technically unverified:** TW transaction sequence and role/wallet mapping, deployer,
  fee unit/split/rounding, funding sufficiency, Privy/external signing per action,
  approval-gate ordering, retry idempotency, dispute/resolve distribution, hash
  anchoring, mutation boundaries.
- **Required before escrow implementation:** Phase 2 T3/T4 (binding, versions,
  acceptance records, funded locks, status model, operation ledger), PoC E0–E8/E13
  evidence, role-mapping sign-off, measured fee formula, resolver appointment and
  custody decisions.
- **Must wait for the Testnet PoC:** every item in §9.8.

---

*End of reconciliation. OD‑01 lifecycle alignment added 8 December 2026; no unresolved
finding was deleted. Implementation order and gates above still require the Testnet
evidence and owner sign-offs listed in §3, §6 and §7 before coding begins on either
track’s production code.*
