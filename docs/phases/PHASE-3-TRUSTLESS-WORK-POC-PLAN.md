# Phase 3 — Trustless Work V1 Testnet Proof-of-Concept Plan (E0–E9)

**Status:** Preparation plan only. No production implementation, no production wallet
access, no secrets in source or reports, no deployment or Cloudflare changes.
**OD-01 alignment (8 December 2026):** the owner-approved lifecycle is: both accept the
same immutable version → **client** funds → **freelancer** submits → **client**
separately signs approval → **freelancer** separately signs release/claim. This PoC must
prove the Trustless Work role/wallet mapping and the release-retry behaviour; the product
decision itself is not protocol evidence.
**Parent document:** `docs/phases/PHASE-3-TRUSTLESS-WORK-V1-INTEGRATION-ASSESSMENT.md`
(its findings, evidence labels and role/fee proposals are preserved unchanged; this plan
only converts its §10 experiments into an executable, ordered checklist).
**Target pinned by the assessment:** Trustless Work **V1 only** —
`https://dev.api.trustlesswork.com` (Stellar Testnet). V2 (`beta.api.trustlesswork.com`)
must not be mixed in: different host, credentials, trustline convention, response shapes.
**Rule for the whole PoC:** an API example or docs page never proves contract behaviour.
Every economic or lifecycle claim below is accepted only on Testnet transaction +
read-back + balance-delta evidence recorded per experiment.

Classification key: **[READ-ONLY]** = no transaction submitted, no funds move (an
authenticated API read still counts as read-only). **[TX]** = submits a real Testnet
transaction. **[HUMAN SIGN]** = a named person must approve/sign in a wallet.

---

## 1. Test accounts and prerequisites (all experiments)

Four throwaway Testnet accounts, created for the PoC only — never production wallets,
never committed anywhere (§7.4):

| Account | Assessment role mapping | Setup before any experiment |
| --- | --- | --- |
| Payer / client | `approver` + deploy/fund `signer` | Friendbot XLM (fees + reserves); USDC trustline to testnet issuer `GBBD…LLA5`; Circle faucet testnet USDC; record opening XLM/USDC balances |
| Freelancer | `serviceProvider` + `receiver` + `releaseSigner` | Same XLM + USDC trustline + faucet USDC (small float for fees); record opening balances |
| Platform | `platformAddress` (1% recipient) | XLM float + USDC trustline (must exist **before** release to receive fees); record opening balances |
| Dispute resolver | `disputeResolver` (human operator) | XLM float + USDC trustline; held by a named human who signs only E7 resolution |

Plus: a **Testnet** Trustless Work API key (§5 of assessment: BackOffice → profile with
use-case → Testnet key, shown once) held only in the PoC operator's local secret store;
**never** in this repo, reports, or browser storage (assessment §5). Abort immediately
if host/key network mismatch is detected (mainnet key or host = wrong environment).

Evidence log (one row per API call / transaction, key redacted):

`experiment, timestamp UTC, account/role, endpoint or tx type, request summary
(no secret), response status/code, unsigned-XDR hash, signer address, signed-XDR hash,
tx hash, Horizon result (ledger, successful), TW read-back summary, XLM/USDC balance
deltas for involved accounts, verdict (pass/fail/unknown), artefact links.`

---

## 2. Ordered experiment checklist

Run in order. An experiment's *recorded* outcome (pass **or** fail with evidence) is
what counts — a failure that answers the question is a successful experiment; an
unrecorded claim is not evidence.

### E0 — Access, host and API surface confirmation · **[READ-ONLY]**

- **Question:** Does the Testnet key authenticate against the documented V1 host, and
  what are the exact read-endpoint paths/shapes (balance, by-role, by-contract)?
- **Prerequisites:** testnet API key; Swagger at `https://dev.api.trustlesswork.com/docs`.
- **Operation:** unauthenticated `GET /docs` (already probed: HTTP 200, assessment §1.1);
  then authenticated read-only calls, e.g. `GET /helper/get-escrows-by-role` for a known
  role address and `GET /helper/get-multiple-escrow-balance` for a known contract —
  confirming exact path spelling (docs show both `/helper/…` and `/escrow/…` prefixes).
- **Expected:** 200 responses with documented shapes; 401 without/with wrong-network key.
- **Verification:** recorded status codes + response bodies (redacted); Swagger path list
  diffed against assessment §1.3.
- **Evidence:** host/key-network pair that works; confirmed read paths; any Swagger-vs-docs
  divergence noted (Swagger wins, per Trustless Work's own V2 guidance).
- **Human signature:** none (API key only).

### E1 — Wallet signing capability (external **and** Privy) · **[TX] + [HUMAN SIGN]**

- **Question:** Can each signing path sign an arbitrary unsigned Soroban XDR *exactly as
  returned* (no re-preparation), such that the submitted transaction hash matches the
  signed XDR? (§6 below states the Privy requirement precisely.)
- **Prerequisites:** payer test wallet in (a) an external wallet supported by Stellar
  Wallets Kit (e.g. Freighter/xBull) and (b) a Privy embedded Stellar wallet in a
  throwaway TrustFlow test session; a trivial signed transaction to practise on (e.g. a
  small testnet USDC self-payment built locally with `@stellar/stellar-sdk`, not a TW tx).
- **Operation:** build unsigned XDR locally → sign via (a), then via (b) → parse each
  signed XDR with stellar-sdk, verify signer public key matches the role address →
  submit one via Horizon.
- **Expected:** valid signature from the correct address; Horizon `successful=true`.
- **Verification:** sdk parse + signature check offline; Horizon record for the submitted tx.
- **Evidence:** method/API used per path, signer addresses, tx hash, Horizon result;
  for Privy: the exact capability confirmed or ruled out (§6 decision).
- **Human signature:** **yes** — the account holder approves in-wallet for both paths.

### E2 — Deploy semantics and `platformFee` unit · **[TX] + [HUMAN SIGN]**

- **Question:** What does `platformFee: 1` mean in V1 (1% vs 1 bp vs 100 bps misread),
  and how is `contractId` obtained after deploy? (Assessment §4.3b.)
- **Prerequisites:** E0, E1(a) at minimum; payer + freelancer + platform + resolver
  accounts funded/trustlined (§1).
- **Operation:** `POST /deployer/single-release` with `signer=payer`,
  `engagementId=<poc-id-e2>`, roles per assessment §3, one milestone,
  `trustline={symbol:"USDC", address:<testnet issuer G…>}`, `platformFee: 1`,
  amount e.g. `100`. Payer signs ◆; submit via `POST /helper/send-transaction`;
  if that fails to yield a contract, submit directly to Stellar then
  `PUT /indexer/update-from-txhash {txHash}`.
- **Expected:** 201 `{status, unsignedTransaction}`; after submission, send-response
  and/or indexer read-back returns `contractId` (C…) and escrow properties.
- **Verification:** Horizon `successful=true`; read back via send-response,
  `get-escrows-by-role?engagementId=…` and with `validateOnChain=true`; recorded
  `platformFee` representation must prove 1% semantics before proceeding.
- **Evidence:** full deploy request/response, tx hash, contractId, all read-backs,
  fee representation verdict.
- **Human signature:** **yes** — payer signs deploy.

### E3 — Milestone index basis and approve/status semantics · **[TX] + [HUMAN SIGN]**

- **Question:** Is V1 `milestoneIndex` 0- or 1-based, and do change-status/approve
  flags read back as documented? (Assessment §2.5.)
- **Prerequisites:** E2 escrow deployed (unfunded is acceptable if the contract allows
  status/approve pre-funding — record which; otherwise run after E4 funding).
- **Operation:** `POST /escrow/single-release/change-milestone-status`
  `{contractId, milestoneIndex, newStatus:"Completed", newEvidence:<poc-evidence-ref>,
  serviceProvider:freelancer}` signed by freelancer ◆; then
  `POST /escrow/single-release/approve-milestone {contractId, milestoneIndex,
  approver:<client approver wallet>}` signed by the client ◆. If an index is rejected,
  try the other basis and record both attempts.
- **Expected:** milestone `status`/`evidence` updated; `approved` flag true after approve.
  Record that approval is a **distinct signed transaction from funding** and moves no
  funds; the approval signature must not be reusable as a release.
- **Verification:** Horizon success per tx + indexer/Horizon read-back of milestone fields.
- **Evidence:** index basis verdict, both tx hashes, read-backs, any error strings.
- **Human signature:** **yes** — freelancer (status), client/approver (approve).

### E4 — Funding precision and balance read-back · **[TX] + [HUMAN SIGN]**

- **Question:** Does funding exactly `amount` land correctly at 7-decimal precision
  through V1's JSON-`number` amounts? (Assessment §2.5, §4.3a — sufficiency for
  release is proven in E5.)
- **Prerequisites:** E2 escrow; payer holds ≥ amount USDC (use `10.1234567` to stress
  float handling, plus a round `100` confirmation if needed).
- **Operation:** `POST /escrow/single-release/fund-escrow {contractId, signer:payer,
  amount}`; payer signs ◆; submit; then balance reads.
- **Expected:** Horizon success; escrow balance read-back equals funded amount exactly.
- **Verification:** Horizon tx + `get-multiple-escrow-balance` and/or
  `validateOnChain=true` read; payer USDC/XLM deltas recorded.
- **Evidence:** amounts sent vs read back (string-exact), tx hash, deltas, lag observed.
- **Human signature:** **yes** — payer signs fund.

### E5 — Release, claim and fee distribution · **[TX] + [HUMAN SIGN]**

- **Question:** With exactly `amount` funded, does release succeed — and what are the
  actual platform/protocol/receiver amounts and rounding on Testnet? (Assessment §4.3a/c.)
- **Prerequisites:** E2–E4 done; escrow funded and milestone approved (E3); platform +
  freelancer USDC trustlines verified; opening balances of payer/freelancer/platform
  recorded immediately before release.
- **Operation:** `POST /escrow/single-release/release-funds {contractId,
  releaseSigner:freelancer}`; freelancer signs ◆ **in a separate session** from the
  client's approval; submit; read all balances after.
- **Added OD-01 retry check:** after approval, perform one release attempt that is
  expected to fail (wrong signer or deliberately invalid state; coordinate with E6 so the
  attempt is done once and recorded here too), read back that the approval flag persists
  and no balance moved, then release successfully. Evidence must show exactly one payout.
- **Expected (intended model):** freelancer `A × (1 − 1% − 0.3%)`, platform `A × 1%`,
  protocol `A × 0.3%` **if charged on Testnet**, escrow balance → 0, `released=true`.
  Any deviation (insufficient-funds error, different split) is recorded as the answer.
- **Verification:** Horizon success; escrow balance 0; per-account USDC deltas match a
  written formula; XLM network-fee payer per action identified from XLM deltas.
- **Evidence:** formula verdict incl. testnet protocol-fee applicability and rounding
  at 7 decimals; all balance snapshots; tx hash.
- **Human signature:** **yes** — freelancer signs release/claim.

### E6 — Negative gates · **[TX] (expecting rejection) + [HUMAN SIGN]**

- **Question:** Does the contract reject release-before-approval, release by a
  non-signer, and double-approval — with what errors? (Assessment §1.2 error lists.)
- **Prerequisites:** a fresh funded-but-unapproved escrow (deploy+fund again, smallest
  amount) so E5's escrow is not consumed; or run the pre-approval attempts *before*
  E5's release on the same escrow, recording order.
- **Operation:** (i) build+sign `release-funds` before approval; (ii) sign release with
  payer wallet instead of freelancer; (iii) approve twice with payer wallet.
  Each attempt: build via API, sign with the *wrong/premature* authority, submit.
- **Expected:** API simulation error or on-chain failure per attempt; no funds move;
  escrow state unchanged except the one legitimate approval in (iii). After approval,
  confirm that a rejected release does not clear the approval flag, and that approval
  alone never sets `released`.
- **Verification:** Horizon/API error strings recorded verbatim; balances unchanged
  (except network fees); flags read back.
- **Evidence:** per-attempt error catalogue for implementation-phase UI mapping.
- **Human signature:** **yes** — attempts are signed by test-account holders deliberately.

### E7 — Dispute and resolver distribution · **[TX] + [HUMAN SIGN ×2]**

- **Question:** What distribution sum does `resolve-dispute` accept (escrow balance vs
  post-fees remainder), what fees leak on a refund, and can a full refund to payer be
  executed? (Assessment §4.3d, §2.4.)
- **Prerequisites:** fresh funded escrow (E2–E4 pattern, small amount); named human
  resolver account (§1) briefed that this is a rehearsal decision.
- **Operation:** `POST /escrow/single-release/dispute-escrow {contractId, signer:payer}`
  ◆ → attempt `release-funds` (must fail while disputed) → human reviews poc evidence →
  `POST /escrow/single-release/resolve-dispute {contractId, disputeResolver,
  distributions:[{payer, X},{freelancer, Y}]}` signed by resolver ◆. Try the candidate
  sum rules in a recorded order (balance-equal first, then post-fees) on
  **separate** escrows if the first is consumed by a successful resolution; a second
  escrow proves the full-refund-to-payer distribution.
- **Expected:** dispute flags escrow (release blocked); accepted resolution distributes
  per the measured rule; `resolved=true`.
- **Verification:** Horizon success per tx; final per-account deltas; fee leakage quantified.
- **Evidence:** sum-rule verdict, fee-on-refund verdict, both distribution outcomes.
- **Human signature:** **yes** — payer opens dispute; human resolver signs resolution.
  The resolver must never be the AI or an automated script.

### E8 — Recovery drills · **[TX] + [HUMAN SIGN]**

- **Question:** Are duplicate-deploy, direct-to-Stellar submission, and identical-XDR
  resubmission safe, and what does the indexer need? (Assessment §9.)
- **Prerequisites:** E2 pattern repeatable; operator comfortable rebuilding XDRs.
- **Operation:** (i) build deploy XDR, abandon it, build again — before signing the
  second, query indexer by `engagementId`/signer and record what is (not) discoverable;
  if a first deploy was actually submitted, prove the second build is detected/blocked
  by procedure (unique engagementId handling). (ii) On a new escrow: sign deploy XDR,
  submit **directly to Stellar** (bypass helper), then `PUT /indexer/update-from-txhash`.
  (iii) Resubmit an identical already-submitted signed XDR and record the response/hash.
- **Expected:** (i) duplicate hazard characterised precisely (worst case: two contracts);
  (ii) indexer catches up only after `update-from-txhash`; (iii) hash-identical dedupe.
- **Verification:** Horizon records + indexer read-backs per drill; contractIds found.
- **Evidence:** recovery procedure per drill, exactly as implementation must encode it.
- **Human signature:** **yes** — payer signs each deploy variant.

### E9 — Rate-limit observation · **[READ-ONLY preferred]**

- **Question:** What does the documented 50 req/60 s bucket do on breach, and what
  backoff does the future client need?
- **Prerequisites:** E0 key; use cheap read endpoints.
- **Operation:** paced burst of read calls until the first 429 (stop immediately —
  do not hammer); record headers/body. If 429 is not reached within a polite budget,
  record the budget spent and mark partially observed.
- **Expected:** 429 with documented shape, or an explicitly unobserved result.
- **Verification:** recorded status/body/timing.
- **Evidence:** backoff parameters chosen (initial delay, jitter, cap) or "unobserved".
- **Human signature:** none.

### Classification summary

| Kind | Experiments |
| --- | --- |
| Read-only API inspection (no tx) | E0, E9 (and all read-back verifications inside TX experiments) |
| Requires actual Testnet transactions | E1 (practice tx), E2, E3, E4, E5, E6, E7, E8 |
| Requires human wallet signature | E1–E8 (E9/E0 none) |

---

## 3. The exact Privy signing capability to demonstrate (gate E1b)

Not "Privy login works" and not SEP-53 message signing (already implemented for wallet
linking). The PoC must demonstrate, for a **Privy embedded Stellar wallet**:

1. **Sign an arbitrary unsigned Soroban transaction XDR** supplied by the Trustless
   Work API (or any builder), for network passphrase `Test SDF Network ; September 2015`,
   **without modifying or re-preparing the XDR** — the signed transaction's hash must be
   the hash of the XDR as returned (re-simulation changes the hash; Trustless Work's V2
   docs warn of exactly this, and the PoC must confirm the V1 equivalent behaviour).
2. **Signer identity:** the signature verifies against the embedded wallet's `G…`
   address, which must be the address configured in the escrow role for that action.
3. **End-to-end submission:** the Privy-signed XDR submits and lands on Testnet
   (`successful=true` on Horizon) — a signature that parses but cannot submit is a fail.
4. **Session independence:** the freelancer can perform step E5's release signature in a
   **separate Privy session** from the payer's E3 approval — no shared session assumptions.

If Privy embedded signing cannot do (1)–(3), the recorded fallback decision is:
embedded-only users sign escrow actions with a **linked external wallet**; the future UI
must route and explain this, never fail silently. Either outcome closes E1; ambiguity does not.

---

## 4. Safe handling rules for the PoC (failed / duplicated / delayed / partial)

1. **Intent log first.** Every experiment writes its intent (experiment id, engagementId,
   action, signer) to the evidence log *before* building/signing. One deploy intent per
   engagementId, ever, without an indexer check (E8i).
2. **Build ≠ sign ≠ submit ≠ confirmed.** Four separate recorded states. A step is done
   only on Horizon `successful=true` **plus** TW read-back agreement (balance/flags).
   Wallet-side success messages prove nothing.
3. **Ambiguous submit ⇒ `UNKNOWN`, reconcile, don't rebuild.** Look up by tx hash
   (computed from the signed XDR) on Horizon; resubmitting the *identical* signed XDR
   is safe (hash-identical, E8iii). Never build a fresh deploy XDR to "retry".
4. **Failed tx is terminal for that intent.** Record the contract/API error verbatim;
   fix the cause (role, trustline, funds, state); a *new* intent may then be created.
5. **Delayed indexer ≠ failure.** Poll read-backs with backoff; if submitted directly
   to Stellar, call `update-from-txhash` once Horizon confirms (E8ii). UI-equivalent
   label during PoC: "confirming".
6. **Partial completion** (e.g. approved but release failed, E6/E5 pattern): the
   completed step is never repeated; only the failed step gets a new intent. Dispute
   opened mid-flow freezes release — record and resolve, don't route around it.
7. **Abort conditions:** wrong network/host/key pairing; any mainnet address appearing;
   a role wallet lacking its USDC trustline (fix setup, don't force the tx); rate-limit
   429 (pause per E9 findings). Testnet resets can wipe accounts — if Horizon/indexer
   disagree structurally, stop and log `UNKNOWN` rather than retrying blindly.
8. **Money safety:** PoC amounts are testnet-only and small; no real funds, no mainnet
   keys anywhere near the harness. Fund the minimum each experiment needs.

---

## 5. Fee calculations and amount conversions that must be proven

Nothing in this section may be shown as fact to users until E2/E4/E5/E7 evidence exists
(assessment §4). The PoC must prove, with balance deltas — not prose:

| # | Calculation / conversion | Proven by | Pass evidence |
| --- | --- | --- | --- |
| F1 | `platformFee` request value → basis points on-chain (is `1` = 1%?) | E2 | deploy read-back shows 1% semantics |
| F2 | Funding sufficiency: is release possible when escrow holds exactly `amount`, or must fees be pre-funded on top? | E4→E5 | release succeeds at exactly `amount`, or precise insufficient-funds boundary recorded |
| F3 | Release split: `receiver = A − platform − protocol`, platform = 1% of `A`, protocol = 0.3% of `A` **iff charged on Testnet** | E5 | per-account USDC deltas for `A=100` match formula exactly |
| F4 | Rounding at 7-decimal stroop precision for fractional `A` (e.g. `10.1234567`, and a sub-cent amount) | E4/E5 | deltas sum to `A` with recorded per-recipient rounding |
| F5 | JSON `number` amount round-trip (TW payloads use floats; TrustFlow uses decimal strings) | E4 | sent amount == read-back amount to 7 dp, or safe-representation rule recorded |
| F6 | Dispute-resolve distribution sum rule + fee leakage on refund (incl. full refund to payer) | E7 | accepted sums and deltas for split and full-refund cases |
| F7 | Stellar network (XLM) fee per action and **who pays it** (deploy/fund/approve/release/dispute/resolve signers) | E2–E7 | XLM delta per signer per tx recorded |
| F8 | `milestoneIndex` basis and `receiverMemo` handling in read-backs (does anything user-visible depend on them?) | E3/E5 | recorded basis + memo value in responses |

Worked target (only if F2/F3 prove it): `A = 100` ⇒ platform `1.00`, protocol `0.30`
(if applicable), freelancer net `98.70`; `A = 10.1234567` ⇒ each leg measured, not computed.

---

## 6. Go / no-go checklist for implementation

Implementation (adapter, routes, migration, signing UI) starts only when every
**must** item is checked with PoC evidence referenced by experiment id.

**Must (blocking):**

- [ ] E0 ● Testnet host/key/read-paths confirmed; Swagger divergences recorded.
- [ ] E1a ● External-wallet XDR signing proven end-to-end on Testnet.
- [ ] E1b ● Privy embedded XDR signing proven **or** ruled out with the external-wallet fallback decision recorded (§3).
- [ ] E2 ● Deploy works; `contractId` reliably obtained; `platformFee` unit proven (F1).
- [ ] E3 ● `milestoneIndex` basis proven; status/approve flags read back (F8).
- [ ] E4 ● Exact-amount funding proven at 7-dp precision; float round-trip safe (F4/F5).
- [ ] E5 ● Release by freelancer in a separate session; fee split measured incl. testnet protocol fee (F2/F3/F7).
- [ ] E6 ● Premature/wrong-signer/double actions rejected with recorded errors.
- [ ] E7 ● Dispute → release-blocked → resolver split **and** full-refund distributions proven; sum rule + refund fee leakage measured (F6).
- [ ] E8 ● Recovery procedures proven: no blind deploy rebuild; direct-submit + `update-from-txhash`; identical-XDR resubmit dedupe.
- [ ] OD-01 ● Five actions proven distinct: acceptance (no tx), client funding, freelancer submission, client approval (separate tx, no funds), freelancer release (separate tx, one payout). Approval survives a failed release and retry cannot pay twice.
- [ ] §3 ● Role mapping (assessment §3) signed off by product owner, incl. deploy-signer identity and approver-wallet mapping (the approver is the client per OD-01; whether that wallet equals the funder remains to be proven).
- [ ] §5 ● Fee formula as *measured* (not as intended) signed off; UI copy locked to it.

**Should (before implementation, else explicitly accepted as risk):**

- [ ] E9 ● 429 behaviour observed; client backoff parameters set.
- [ ] Indexer lag characterised (typical seconds-to-read-back) so polling UX is honest.
- [ ] XLM-as-asset support ruled in/out (default assumption: USDC-only for V1).

**No-go triggers (stop, reassess, do not code around):** Privy/external signing cannot
sign TW XDRs as-returned; fees cannot be measured to a deterministic formula; release
requires gross-up contradicting the product rule without owner re-approval; dispute
resolution cannot execute a full payer refund; `contractId` cannot be reliably recovered
after deploy; testnet behaviour diverges from mainnet documentation in a way that makes
testnet evidence non-transferable (record divergence, escalate to owner).

---

## 7. Unresolved questions (separate from the checklist above)

These are **not** answered by this plan; each maps to the experiment that must answer it
or to an owner decision. Until then they remain assumptions in the assessment.

1. **Privy embedded signing** of arbitrary Soroban XDR — E1b decides; fallback in §3.
2. **`platformFee` unit/representation in V1** (incl. read-back form) — E2/F1.
3. **Funding sufficiency** (exactly `amount` vs amount-plus-fees) — E5/F2.
4. **Protocol fee on Testnet** and its exact recipient/rounding — E5/F3–F4.
5. **Dispute distribution sum rule** and fee leakage on refunds — E7/F6.
6. **`milestoneIndex` basis** (0 vs 1) — E3/F8.
7. **`contractId` predictability** pre-submission in V1 and guaranteed return fields
   from `send-transaction` for non-deploy actions — E2/E8.
8. **Exact read/balance endpoint paths** (docs show prefix variants) — E0 Swagger check.
9. **`set-trustline` payload** and whether wallets need it vs manual trustline setup — E0/E4 setup experience.
10. **API-key scope/permissions** (is one key enough for all roles' builds? any per-role
    restriction?) — E0/E2 experience.
11. **Indexer lag, `validateOnChain` cost/latency, and uptime** of the testnet API — E4/E9 observations.
12. **XLM as escrow asset** in V1 — currently assumed unsupported/out-of-scope.
13. **Owner decisions:** deploy-signer identity (assessment proposes payer); approver
    wallet mapping (approver identity is decided by OD-01: the client); dispute-resolver
    appointment/process; platform-address wallet custody arrangement. (Assessment §3, §5.)

---

## 8. Evidence bundle required at PoC exit

Per experiment: the §1 evidence-log rows; redacted request/response captures; tx hashes
with Horizon links; before/after balances for every involved account; read-back payloads;
error strings verbatim; and a one-page verdict per open question in §7 (answered /
waived-by-owner / still-blocking). No private keys, seeds, signed-XDR secrets beyond
hashes, or API-key material in the bundle. The bundle, not chat claims, is what the
go/no-go checklist in §6 is ticked against.
