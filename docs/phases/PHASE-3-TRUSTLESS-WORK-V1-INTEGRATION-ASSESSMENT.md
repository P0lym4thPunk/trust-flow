# Phase 3 — Trustless Work V1 Integration Assessment

**Status:** Assessment only. No production integration implemented. No source, secret,
Cloudflare, or deployment changes made.
**OD-01 alignment (8 December 2026):** the owner approved the V1 lifecycle in
`docs/OWNER-DECISION-REGISTER.md` OD-01: both parties accept the same immutable version →
**client** funds → **freelancer** submits → **client** separately signs approval →
**freelancer** separately signs release/claim. This assessment’s role mapping remains an
**[ASSUMPTION]** until the Testnet PoC proves it; OD-01 does not convert any protocol
assumption into a verified capability.
**Baseline inspected:** branch `workspace`, commit `70cd82d` (working tree had
pre-existing unrelated modifications at inspection time; none were touched).
**External evidence gathered:** 2026-12-08, from Trustless Work primary documentation,
Trustless Work audit report (Runtime Verification Inc., delivered 2025-11-07), Stellar
developer documentation, and live unauthenticated host probes (no credentials used).
**Product rules taken as given:** one agreement = one milestone = one payout; Stellar
Testnet first; TrustFlow fee 1%; protocol fee 0.3% if applicable; fees deducted from
release, not grossed up; no assumed timeout refund; AI never adjudicates or moves funds;
a wallet response alone never proves a transaction succeeded.

Evidence labels used throughout:

- **[DOCUMENTED]** — stated in Trustless Work / Stellar primary documentation or the
  third-party audit report.
- **[TESTED]** — directly observed in this session (code read, or live host probe).
- **[ASSUMPTION]** — proposed TrustFlow mapping/decision that still needs sign-off.
- **[UNKNOWN]** — not resolved by documentation; must be answered by the Testnet PoC
  (§10) before production implementation begins.

---

## 0. Bottom line

1. The documented V1 flow fully supports the product rules: a single-release escrow
   with exactly one milestone, client (approver) approval as a separate signed action,
   and a distinct release-signer claim action. **[DOCUMENTED]**
2. TrustFlow today has **no** Trustless Work client, **no** transaction-signing path for
   either external or Privy embedded wallets, and every escrow execution route returns
   `501 PHASE_2_REQUIRED`. The reusable pieces are the agreement state machine, auth /
   wallet-linking (SEP-53), Horizon verification stub, D1 schema columns, and testnet
   USDC configuration. **[TESTED — §6]**
3. Three economic questions cannot be settled from documentation and are PoC-blocking:
   (a) the unit/representation of `platformFee` in V1 (examples show both `5` and `50`
   for percent-like values; the contract stores basis points),
   (b) whether funding exactly `amount` is sufficient for release, or whether the
   funded balance must cover amount *plus* fees (one overview sentence contradicts the
   audit report), and
   (c) whether the 0.3% protocol fee is charged on Testnet at all, and the exact
   distribution-sum rule for dispute resolution ("post-fees" vs "equal to balance").
   **[UNKNOWN — §4, §10 experiments E2/E5/E7]**
4. There is **no cancel endpoint and no timeout/auto-refund in V1**. Post-funding
   cancellation is only possible as dispute + resolver distribution. The TrustFlow
   `deadline` term has no on-chain effect. **[DOCUMENTED absence — §2.4]**
5. Credentials are obtainable self-serve (BackOffice testnet key); the key must live
   server-side only. No TrustFlow-held user private keys are needed for any user action
   under the proposed role mapping. **[DOCUMENTED + ASSUMPTION — §5]**

---

## 1. Verified API capabilities (V1)

### 1.1 Hosts, auth, limits

| Fact | Evidence |
| --- | --- |
| V1 Testnet base URL: `https://dev.api.trustlesswork.com`; Swagger at `/docs` | [DOCUMENTED] API Introduction |
| V1 Mainnet base URL: `https://api.trustlesswork.com` | [DOCUMENTED] |
| `https://dev.api.trustlesswork.com/docs` returns HTTP 200; `https://api.dev.trustlesswork.com/docs` (a variant shown on a BackOffice page snippet) fails to connect; the V2 beta host also responds 200 | [TESTED] live probes, 2026-12-08 |
| Auth is a single header: `x-api-key: <key>` on every request | [DOCUMENTED] |
| Rate limit: 50 requests / 60 s per client | [DOCUMENTED] |
| V2 (`https://beta.api.trustlesswork.com`) is a **separate, beta, Testnet-only** API: different hosts, credentials, read endpoints and error shapes; not interchangeable with V1. V1 remains the production/mainnet environment | [DOCUMENTED] V2 developer guide |

**Decision recorded [ASSUMPTION]:** Phase 3 targets **V1 single-release on Testnet**
(`dev.api.trustlesswork.com`), per assignment. V2 must not be mixed in (its
`unsignedXdr`/`txHash`/`contractId`-up-front response shapes and `G…`→`C…` trustline
convention differ from V1). Re-evaluate V2 only in a separate phase, before any mainnet
decision.

### 1.2 V1 single-release write endpoints (all return unsigned XDR)

Every write endpoint returns HTTP 201 `{status: "SUCCESS", unsignedTransaction: "<XDR>"}`
and the XDR must be signed by the wallet holding the required escrow role, then submitted
via `POST /helper/send-transaction {signedXdr}`. **[DOCUMENTED]**

| Action | Endpoint | Required body (V1) | Signed by |
| --- | --- | --- | --- |
| Deploy | `POST /deployer/single-release` | `signer, engagementId, title, description, roles{approver, serviceProvider, platformAddress, releaseSigner, disputeResolver, receiver}, amount, platformFee, milestones[{description}], trustline{symbol, address}` | `signer` |
| Fund | `POST /escrow/single-release/fund-escrow` | `contractId, signer, amount` | funder (`signer`) |
| Fulfilment marker (status + evidence) | `POST /escrow/single-release/change-milestone-status` | `contractId, milestoneIndex, newStatus, newEvidence, serviceProvider` | service provider |
| Approve milestone | `POST /escrow/single-release/approve-milestone` | `contractId, milestoneIndex, approver` | approver |
| Release (claim) | `POST /escrow/single-release/release-funds` | `contractId, releaseSigner` | release signer |
| Open dispute | `POST /escrow/single-release/dispute-escrow` | `contractId, signer` (no reason field in V1) | any configured role **except** dispute resolver |
| Resolve dispute | `POST /escrow/single-release/resolve-dispute` | `contractId, disputeResolver, distributions[{address, amount}]` | dispute resolver |
| Update properties (pre-funding only) | `PUT /escrow/single-release/update-escrow` | `signer (platformAddress), contractId, escrow{...full properties...}` | platform address |

Documented contract-side rules (API docs + audit report) **[DOCUMENTED]**:

- Release requires: all milestones approved, escrow not disputed, not already released,
  caller is the configured release signer, balance sufficient.
- Approve requires: caller is the approver, milestone not already approved, valid index.
- Change-status requires: caller is the service provider, valid index. Status is an
  application-defined free-form string; it does **not** approve anything.
- Dispute requires: not already disputed/resolved; any role may dispute except the
  dispute resolver (audit: "all of the available roles can dispute … as long as funds
  were not paid out yet"; API error list: "The dispute resolver cannot dispute").
- Resolve requires: escrow in dispute, caller is dispute resolver, every distribution
  > 0, distributions sum to the escrow balance (see §4.3 for the post-fees ambiguity).
- Update requires: caller is platform address; platform address itself cannot be
  changed; only before funding (if funded, only adding milestones), before any approval,
  and not while disputed. Max 50 milestones; `platformFee` may not exceed 99%;
  amount must be > 0.
- Flags on-chain: `approved` (per milestone, single-release), `disputed`, `released`,
  `resolved` (escrow level).

### 1.3 Submission and indexing (V1 reads)

| Capability | Endpoint / mechanism | Notes |
| --- | --- | --- |
| Submit signed XDR | `POST /helper/send-transaction {signedXdr}` → 200 `{status, contractId, escrow{...}}` | Response example includes the deployed `contractId` and full escrow properties (incl. `platformFee` as returned) **[DOCUMENTED]** |
| Index an externally-submitted tx | `PUT /indexer/update-from-txhash {txHash}` → `{savedEscrow}` | Required if the signed XDR is submitted directly to Stellar instead of via the helper; V1 indexer is Firebase-backed and otherwise never sees the tx **[DOCUMENTED]** |
| Read escrows by role/signer/contract | `GET /helper/get-escrows-by-role`, `GET /helper/get-escrows-by-signer`, `GET /helper/get-escrow-by-contract-ids` (params incl. `engagementId`, `contractID`, `validateOnChain`) | `validateOnChain=true` re-checks indexer data against the chain **[DOCUMENTED]** |
| Balances | `GET /helper/get-multiple-escrow-balance?addresses=…` | Returns per-address balances **[DOCUMENTED]** (exact path spelling to be confirmed against Swagger in PoC; docs show both `/helper/…` and `/escrow/…` prefixes in examples) |
| Set trustline | `GET/POST /helper/set-trustline` (listed in endpoint map) | Returns unsigned XDR to add a trustline; exact V1 payload **[UNKNOWN — confirm in Swagger/PoC]** |

**[UNKNOWN]** Whether `send-transaction` returns `contractId` for *every* action (docs
show it in the deploy-shaped example) or only for deploy. **[UNKNOWN]** Whether V1 deploy
XDR contains a predictable contract ID *before* submission (V2 does; V1 docs do not claim
this) — the plan therefore obtains `contractId` from the send response, or recovers it via
`get-escrows-by-role?engagementId=…` (§2, recovery paths).

### 1.4 Assets and Stellar compatibility

- V1 escrows are Soroban contracts on Stellar; Testnet API host deploys Testnet
  contracts. **[DOCUMENTED]**
- `trustline.address` in V1 payloads is the **issuer** `G…` address (not the `C…`
  Soroban asset contract); the API resolves the asset contract internally. Read-backs
  show `trustline.address` as the `C…` asset contract. **[DOCUMENTED]** (V2 reverses
  this convention — do not mix.)
- Testnet USDC: issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`,
  SEP-41 contract `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`.
  **[DOCUMENTED — Trustless Work trustlines page + Stellar Circle docs]** This matches
  TrustFlow's existing `src/lib/stellar/config.ts` USDC entry exactly. **[TESTED]**
- Every role wallet that will receive/hold the asset needs a USDC trustline before its
  step executes, plus XLM for fees/reserves. **[DOCUMENTED]**
- **[UNKNOWN]** XLM as escrow asset via V1: TrustFlow's stub adapter allows `"XLM"`,
  but no V1 doc evidence was found confirming native-XLM escrow deployment. Phase 3 PoC
  is USDC-only; XLM support is out of scope until separately proven.

---

## 2. Exact transaction lifecycle

One TrustFlow agreement → one V1 single-release escrow → one milestone (index TBD, §2.5)
→ one release. Steps marked ◆ require a wallet signature by the named role (§3).

**Prerequisites (no tx):** agreement `READY_FOR_FUNDING` backed by **P2 acceptance
records on the current immutable version** (both party user ids accepted the same version
id/hash; the legacy boolean + implicit-creator gate is not sufficient); the **client** is
the funder in the V1 journey (OD-01); all role addresses resolved from verified TrustFlow
wallets (§3); the client holds ≥ amount USDC + XLM; freelancer/platform/dispute wallets
hold USDC trustlines; backend checks recorded before building any XDR.

1. **Prepare/build deploy (backend, no signature yet).**
   Backend calls `POST /deployer/single-release` with `signer = payer`,
   `engagementId = <TrustFlow agreement id>` **[ASSUMPTION — stable correlation key]**,
   `amount`/`platformFee` from accepted terms (§4), exactly one milestone whose
   description references the agreement version, `roles` per §3,
   `trustline = {symbol: "USDC", address: <testnet issuer>}`.
   Store the returned XDR hash + intent **before** signing (§8). ◆
2. **Deploy (payer signs).** Payer wallet signs XDR → submit via
   `POST /helper/send-transaction` (preferred) or directly to Stellar + then
   `PUT /indexer/update-from-txhash`. Success is *not* assumed: backend verifies the tx
   on Horizon (`successful=true`, ledger recorded) and obtains `contractId` (send
   response preferred; indexer recovery by `engagementId` as fallback). Only then is
   `agreements.trustless_work_escrow_id` persisted. No funds move in this step.
3. **Fund (payer signs ◆).** Backend builds `fund-escrow {contractId, signer: payer,
   amount}`; payer signs; submit; verify Horizon success **and** escrow balance
   (`get-multiple-escrow-balance` and/or validate-on-chain read) equals the funded
   amount (precision caveat §2.5). Only then may TrustFlow status become `FUNDED`.
   Direct token transfers to the contract address are **not** funding **[DOCUMENTED for
   V2; ASSUMPTION same rule applies to V1 — use the fund operation regardless]**.
4. **Fulfil (freelancer signs ◆, off-chain record first).** Existing TrustFlow
   `submitFulfilment` records notes/evidence/hash. Then backend builds
   `change-milestone-status {contractId, milestoneIndex, newStatus: "Completed",
   newEvidence: <evidence URL/hash>, serviceProvider: freelancer}`; freelancer signs;
   submit; verify Horizon success; indexer flag/status read-back. On-chain status is
   communication only — it neither approves nor pays. **[DOCUMENTED]**
5. **Approve (client signs ◆).** Backend builds `approve-milestone {contractId,
   milestoneIndex, approver: <client approver wallet>}`; the **client** signs; submit;
   verify Horizon success and `approved=true` read-back (validate-on-chain). Only then
   TrustFlow `APPROVED_AWAITING_FREELANCER_RELEASE`. Approval alone moves no funds, and
   the client does not sign to receive funds. The exact wallet holding the `approver`
   role is an E2/E3 question, not an OD-01 decision. **[DOCUMENTED]**
6. **Release / claim (freelancer signs ◆).** Backend builds
   `release-funds {contractId, releaseSigner: freelancer}`; freelancer signs; submit;
   verify Horizon success, escrow balance → 0, receiver/platform/protocol balance
   deltas match §4 expectations, `released=true` read-back. Only then TrustFlow
   `RELEASED` + `completed_at`. This is a separate user action, screen and signature
   from step 5 — the freelancer may claim at any later time while approval stands and
   no dispute is open. **[DOCUMENTED contract gate]** If release fails,
   `APPROVED_AWAITING_FREELANCER_RELEASE` is preserved; retry only the release
   operation with an idempotency key and verify that no duplicate payout occurred.
7. **Dispute branch (any role except dispute resolver signs ◆; can occur any time
   before release/resolution, including after approval).** `dispute-escrow`; verify;
   TrustFlow `DISPUTED`. Release is contractually blocked while disputed. **[DOCUMENTED]**
   Evidence/reason lives in TrustFlow (V1 payload has no reason field); a human dispute
   resolver reviews off-chain evidence and signs step 8 with their own wallet. AI plays
   no adjudication role (existing prompt constraint in `ai.service.ts` already states
   this; keep it).
8. **Resolve (dispute resolver signs ◆, human, out-of-band).** `resolve-dispute
   {distributions}`; verify Horizon success + final balances. TrustFlow records the
   split outcome (§8); agreement leaves `DISPUTED` only on verified resolution.
9. **Pre-funding cancellation (no on-chain tx).** Before step 3 verification, cancelling
   is purely TrustFlow-side (existing mutual-cancel flow for `CREATED` /
   `READY_FOR_FUNDING`). An unfunded deployed escrow can additionally be modified —
   not cancelled — via `update-escrow` by the platform address before funding.
   **[DOCUMENTED]**

### 2.4 Cancellation, refund, timeout — explicit negatives

- **No cancel/void endpoint exists in the V1 endpoint map.** Post-funding "mutual
  cancellation" can only be executed as dispute + resolve distributing the full
  (post-fee-mechanics, §4.3) balance to the approver/payer. **[DOCUMENTED absence;
  mechanism ASSUMPTION to confirm in PoC E7]**
- **No deadline/timeout field exists in the V1 single-release deploy payload**, and no
  auto-refund behaviour is documented. Soroban contract storage TTL/rent expiry is an
  unrelated liveness concern (V2 exposes extend-TTL; V1 docs reviewed here list none).
  TrustFlow's `terms.deadline` remains an app-level term only. **Never surface a
  timeout refund in UI or terms. [DOCUMENTED absence]**
- Existing backend behaviour already encodes this: post-funding `cancel-confirm`
  returns 501 "requires an on-chain Trustless Work refund (scheduled for Phase 2)"
  (`agreement.service.ts:734`). **[TESTED]**

### 2.5 Numeric and indexing caveats

- V1 payloads use JSON `number` for `amount`/`platformFee`/distributions. **[DOCUMENTED]**
  TrustFlow stores amounts as decimal strings with 7-decimal stroop precision
  (`toStroopUnits`). Float conversion can corrupt values (e.g. `0.0000001`, or >2^53
  stroops). **[UNKNOWN]** PoC must measure round-trip precision; implementation must
  send the shortest exact decimal representation and verify read-back equality before
  marking `FUNDED`. **[TESTED code: `config.ts:56-67`]**
- `milestoneIndex` examples show `"1"` for the first milestone, while V2 docs use `0`.
  Whether V1 single-release indexing is 0- or 1-based is **[UNKNOWN]** — PoC E3 must
  determine it by attempting approval/change-status and reading back flags. Do not
  guess in code.
- V1 indexer reads are eventually consistent (Firebase). A lagging read-back is
  `PENDING_CONFIRMATION`, never failure and never success (§9). **[DOCUMENTED mechanism;
  lag behaviour ASSUMPTION until PoC]**

---

## 3. Role and signing matrix

V1 roles **[DOCUMENTED]**: `approver`, `serviceProvider`, `platformAddress`,
`releaseSigner`, `disputeResolver`, `receiver`. "Roles are permissions, not identities.
The same wallet can hold more than one role." **[DOCUMENTED]**

Proposed TrustFlow mapping — **[ASSUMPTION]**, requires product sign-off before PoC:

| TrustFlow actor | V1 role(s) | Signs | Key custody |
| --- | --- | --- | --- |
| Client / payer | `approver`; deploy & fund `signer` | deploy, fund, approve, (dispute) | User wallet (Privy embedded **or** linked external) — never server-held |
| Freelancer / recipient | `serviceProvider` + `receiver` + `releaseSigner` | change-milestone-status, release/claim, (dispute) | User wallet — never server-held |
| TrustFlow platform | `platformAddress` | update-escrow (pre-funding only); receives 1% fee | Dedicated ops wallet; address is public config; **key kept offline / manual signer**, not in Worker env (see §5) |
| Human dispute resolver | `disputeResolver` | resolve-dispute only | Named human's wallet, manual signing out-of-band; **never AI, never backend-held** |

Consequences and open decisions:

- **Client approval ≠ freelancer release is structural, not just UI:** different
  wallets, different endpoints, different signatures (steps 5 vs 6). After approval the
  freelancer can self-claim; the contract rejects release before approval or while
  disputed. **[DOCUMENTED]**
- **OD-01 update (8 Dec 2026):** the **client is the V1 approver** and the client funds
  the escrow, so approver identity is no longer a product question. The wallet-level
  question remains: must the `approver` role use the same wallet as the funder, or may it
  use another verified client wallet? TrustFlow terms carry a separate `approver`
  address **[TESTED — `backend.types.ts:29`, agreement service approver checks]**.
  **[ASSUMPTION for the PoC: constrain to the client’s funder wallet unless E2/E3 shows
  the contract permits or requires otherwise; do not present this as proven.]**
- Deploy signer = payer (first row) is **[ASSUMPTION]** chosen deliberately: the
  alternative (platform backend wallet signs deploys) would put a funded platform
  private key on a server. If a future flow needs platform-signed deploys, that is a
  separate custody decision requiring its own threat review.
- Role-address snapshot: the six addresses + asset issuer must be frozen into
  TrustFlow's DB at deploy intent (§8), because `update-escrow` can change roles
  pre-funding and the contract — not TrustFlow's current terms — is authority after
  deployment. **[DOCUMENTED update powers]**
- Backend authorization precedes every build: authenticated user must own the wallet
  bound to that role for this agreement (existing verified-wallet/SEP-53 linking),
  agreement state must allow the action, and `expectedVersion` must match (existing
  optimistic-locking pattern). The API key alone never authorizes an escrow action —
  the contract checks the signing wallet. **[DOCUMENTED principle]**

Signing matrix (who must sign what) **[DOCUMENTED]**:

| Action | Required signature | TrustFlow precondition |
| --- | --- | --- |
| Deploy escrow | payer (`signer`) — deployer identity **ASSUMPTION** | `READY_FOR_FUNDING` terms |
| Fund escrow | client (`signer`/funder) per OD-01 | deployed, unverified-funding = false |
| Mark fulfilment on-chain | freelancer (`serviceProvider`) | TrustFlow fulfilment submitted |
| Approve milestone | client (`approver`) per OD-01 | freelancer fulfilment on-chain |
| Release / claim | freelancer (`releaseSigner`) | approved on-chain, not disputed; retry-safe after failure |
| Open dispute | payer or freelancer (any role except resolver) | funded, not released/resolved |
| Resolve dispute | dispute resolver (human) | disputed on-chain |
| Update escrow props | platform address | pre-funding, pre-approval, undisputed |

---

## 4. Fee calculation and distribution evidence

### 4.1 What is documented

- `platformFee` is set per escrow at deploy; the platform fee goes to `platformAddress`
  at release. **[DOCUMENTED]**
- "This fee is taken at release, alongside the protocol's 0.3% Trustless Work fee.
  Example: Platform Fee = 1%, Trustless Fee = 0.3%, Total deduction = 1.3%
  (automatically split between platform and protocol)." **[DOCUMENTED — Initiation
  Phase]** This matches the product rule (deducted, not grossed up) and the intended
  1% TrustFlow fee.
- Audit report: fees are stored as **basis points** (`platform_fee_bps`, 1 bps = 0.01%);
  Trustless Work fee bps are fixed at contract compile time and immutable ("None of the
  roles must be able to redirect the Trustless Work fees"); on release "the Trustless
  Work fee address and the platform address receive their fees, and the receiver
  receives payment"; release validates the contract "has enough funds". **[DOCUMENTED —
  Runtime Verification audit]**
- API Introduction: "**Mainnet** charges a 0.3% protocol fee." **[DOCUMENTED]** — by
  its wording, Testnet charging is not asserted. **[UNKNOWN — PoC E5 measures it]**
- On dispute resolution, fees are also taken: audit — "All funds that are paid out
  (either released or refunded) pay relative fees"; resolve transfers fees first, then
  pays approver/receiver amounts. **[DOCUMENTED]**

### 4.2 Intended arithmetic (to be proven, not assumed)

For funded amount `A` (full release):

```
platform   = A × 1.0%        → platformAddress
protocol   = A × 0.3%        → Trustless Work fee address   (if charged on Testnet)
receiver   = A − platform − protocol
```

Worked example at `A = 100 USDC`: platform 1.00, protocol 0.30, freelancer **98.70**.
Every UI surface must preview exactly this (funded `A`, freelancer receives `A − fees`)
— which presupposes §4.3(a).

### 4.3 Unknowns that block implementation sign-off

| # | Question | Why docs conflict | PoC resolution |
| --- | --- | --- | --- |
| (a) | Must the funder deposit `A`, or `A + fees`? | Single-release overview: "the escrow amount plus the platform fee is deposited"; Initiation/audit: fee "taken at release", release checks escrow "has enough funds", receiver gets amount *minus* fees | E2/E5: fund exactly `A`, attempt release; record success or insufficient-funds error and exact required balance |
| (b) | `platformFee` unit in V1 requests/responses | Examples show `platformFee: 5` and `50` (percent-like, error cap 99%); contract stores bps; V2 docs say "percent (1 = 1%), scaled to bps on-chain" | E2: deploy with `1`, read back via send-response + indexer `validateOnChain`; deploy-readback must show 1% semantics before proceeding |
| (c) | Protocol fee on Testnet? Rounding at 7 decimals? | "Mainnet charges 0.3%" only | E5: measure receiver/platform/TW-address balance deltas for a known `A` (incl. a fractional amount like 10.1234567) |
| (d) | Dispute-resolve distribution sum rule | Resolve doc: "amounts should sum the remaining escrow funds (**post-fees**)"; error list: "sum … must equal the current escrow balance" | E7: resolve a test dispute with measured expectations; record accepted sums and resulting deltas (incl. whether a full-refund-to-payer still leaks fees) |

Until E2/E5/E7 pass, **no fee figure may be shown to users as fact**; UI copy during PoC
is testnet-only and labelled as such.

---

## 5. Required credentials and configuration

| Item | How obtained | Storage | Evidence |
| --- | --- | --- | --- |
| Trustless Work **Testnet** API key | BackOffice dApp: connect Stellar wallet (SEP-10 sign-in creates profile), complete profile incl. required use-case, API Keys tab → choose **Testnet** → Request; shown once, copy immediately | Cloudflare Worker **secret** `TRUSTLESS_WORK_API_KEY` only (name already reserved in `.env.example:54` and the stub adapter). Never `VITE_*`, never browser, never repo | [DOCUMENTED] Request API Key |
| Mainnet API key | Same flow, Mainnet tab ("available post-audit" per docs at time of writing) | Separate secret, separate deploy | [DOCUMENTED] — out of scope for Phase 3 |
| Payer / freelancer Stellar wallets | Existing TrustFlow Privy-embedded provisioning or SEP-53-verified external wallets; testnet XLM via Friendbot, testnet USDC via Circle faucet, USDC trustline added | User-held keys (embedded custody is Privy's); **no private keys in TrustFlow backend** | [DOCUMENTED] prerequisites; [TESTED] existing linking exists |
| Platform ops wallet (`G…` public address) | Dedicated TrustFlow ops account, funded with testnet XLM + USDC trustline | Public address = plain Worker var; **private key offline** (used only for manual pre-funding `update-escrow`, if ever needed) | [ASSUMPTION] |
| Dispute resolver wallet (`G…` public address) | Named human operator's wallet + trustlines | Public address = plain Worker var; key held by the human, signs manually | [ASSUMPTION] |
| Config (non-secret) | `TRUSTLESS_WORK_BASE_URL` (default `https://dev.api.trustlesswork.com`), `TRUSTLESS_WORK_PLATFORM_FEE_PERCENT=1`, `TRUSTLESS_WORK_PLATFORM_ADDRESS_G…`, `TRUSTLESS_WORK_DISPUTE_RESOLVER_ADDRESS_G…`, asset issuer (already in `config.ts`) | `wrangler.jsonc` vars / Worker vars; **guard: base URL + key network must match** (a Testnet key against mainnet host fails auth — documented) | Proposal |

Guardrail for implementation: refuse to build any XDR unless
`isConfigured` (key present) **and** base URL host is the Testnet host while
`NODE_ENV`/deployment is the testnet deployment. The existing stub's
`process.env.TRUSTLESS_WORK_API_KEY` read (`trustlessWork.adapter.ts:27-29`) does not
work in the Worker runtime — config must come through `runtime.config.ts` /
`TrustFlowWorkerEnv` like every other secret (e.g. `GEMINI_API_KEY`). **[TESTED]**

---

## 6. Existing code that can be reused

All findings **[TESTED]** by direct read at commit `70cd82d`:

| Asset | Reuse for Phase 3 |
| --- | --- |
| `backend/src/adapters/stellarRpc.adapter.ts` — `verifyTransaction(hash)` via Horizon (already returns `confirmed`, `ledger`, `successful`) | Verification core. Implementation must *require* `successful === true` before any state transition (current HTTP route returns the raw result without gating anything — there is nothing to gate yet) |
| `backend/src/adapters/trustlessWork.adapter.ts` — stub class + `TrustlessWorkEscrowParams` | Shape is close but **incomplete/wrong for V1**: missing `platformAddress`, `disputeResolver`, separate `receiver`, `engagementId`, `trustline{symbol,address}`, `milestones[]`, `platformFee`; its `"XLM"` asset option is unproven (§1.4). Both methods throw 501. Treat as a seam to replace, not a contract to keep |
| `backend/src/controllers/escrow.controller.ts`, `routes/escrow.routes.ts` | Route skeleton exists (`POST /prepare`, `/:id/fund`, `/:id/fulfil`, `/:id/release`, `GET /tx/:hash/verify`, all behind `requireAuth`); handlers are 501 stubs. The Worker router duplicates these as inline 501s (`worker/router.ts:348-386`) — implementation must put logic in a shared service so Express (dev) and Worker (deployed) surfaces cannot diverge |
| `backend/src/worker/app.ts` | Wiring point: builds services from `TrustFlowWorkerEnv`; needs TW config + adapter added here and passed into the router (today `WorkerApiServices` has no escrow service) |
| `backend/src/worker/router.ts:250-317` | Agreement action routing incl. `fulfil`/`approve` (app-level, today sets `APPROVED` with no chain proof — `agreement.service.ts:568-609`) and 501 `fund`/`release`/`refund`. Split: app-level approve remains the *intent record*; on-chain steps become separate verified transitions |
| `backend/src/services/agreement.service.ts` | State machine (`CREATED → READY_FOR_FUNDING → FUNDED → FULFILMENT_SUBMITTED → APPROVED`, `DISPUTED`, cancel-request states), canonical-hash acceptance, optimistic `expectedVersion`, role-address authorization helpers, activity log — all reusable gates *before* building XDRs |
| `backend/migrations/0001_init.sql:108-150` | `agreements` already has `trustless_work_escrow_id`, `funding_tx_hash`, `release_tx_hash`, `refund_tx_hash`, `funded_at`, `completed_at`. Missing deploy/approve/fulfil/dispute/resolve hashes + operation ledger (§8) |
| `src/lib/stellar/walletsKit.ts` | Wallet **catalog/connect/SEP-53 message signing** for 9 external wallets (incl. testnet config). Has **no transaction signing** — `signTransaction` must be added (kit capability exists upstream; verify per-wallet in PoC E1). All providers flagged `txSignFuture: true` in the catalog's own capability table |
| `src/lib/stellar/config.ts` | Testnet passphrase, Soroban RPC, Horizon, **correct testnet USDC issuer + SAC**, stroop conversion helpers. Its `contractId: "PENDING_TRUSTLESS_WORK_INTEGRATION"` placeholder (line 13) is replaced per-escrow by the real `contractId` from V1 |
| `backend/src/config/runtime.config.ts` | Secret/var plumbing pattern to extend (Worker env is explicit-deny by default) |
| Tests asserting 501 gates (`tests/phase1-security-and-lifecycle.test.ts`, `tests/cloudflare-worker-d1.test.ts`) | Must be deliberately updated in the implementation phase; they currently *enforce* the stub behaviour |

**Not reusable:** any assumption that "wallet signed ⇒ done" (no such code exists —
good), the adapter param shape as-is, and the Express/Worker duplicated 501 blocks
(replace with one shared escrow service).

---

## 7. Missing backend and frontend components

### Backend (implementation phase; none exists today)

1. **Trustless Work V1 client** — server-only: base-URL+key config, timeout, JSON
   error mapping (400/401/429/500 with documented message strings), 50 req/min
   throttle with backoff, methods for every §1.2/§1.3 endpoint. Direct REST from the
   Worker; **[ASSUMPTION]** do *not* adopt `@trustless-work/escrow` React SDK/hooks for
   the custody-bearing calls — TrustFlow's official examples put the API key in
   browser-side config (`NEXT_PUBLIC_API_KEY`), which contradicts §5. (SDK use is a
   PoC E0 decision point if the team prefers otherwise with a server-only wiring.)
2. **Escrow orchestration service** — one method per lifecycle step: authorize
   (user↔role wallet, agreement state, expectedVersion) → persist operation intent →
   build XDR via API key → return XDR to the *signing* client → accept signed XDR →
   submit (helper or direct+indexer) → verify (Horizon + TW read-back) → transition
   agreement + activity in one tested sequence. No step may transition state on
   wallet response alone.
3. **Reconciliation** — `GET /escrow/:agreementId/status` (or refresh action) that
   re-reads Horizon tx + TW indexer (`validateOnChain`) and advances `PENDING_*`
   operations to confirmed/failed; used by UI polling and by recovery (§9). No cron
   assumed; Cloudflare Worker has no scheduler configured today.
4. **Config wiring** — `runtime.config.ts` + `TrustFlowWorkerEnv` + `.env.example`
   completion; fail-closed 503-style capability response when unconfigured (mirror
   existing auth-capability honesty pattern) instead of 500s.
5. **Preflight checks** — role trustlines/balances via Horizon (`getAccountBalances`
   already exists, unused for this) before building fund/release XDRs, so users get
   "add USDC trustline" instead of a failed Soroban tx.

### Frontend (implementation phase; none exists today)

1. **Transaction signing** — external wallets: add `signTransaction(xdr, address,
   networkPassphrase)` to the walletsKit adapter (testnet passphrase already defined).
   Privy embedded: **[UNKNOWN]** whether the embedded Stellar signer used by TrustFlow
   can sign arbitrary Soroban XDRs in-app — PoC E1 decides. If not, embedded-only users
   must be routed to sign with a linked external wallet for escrow actions; the UI must
   say so plainly rather than failing silently.
2. **Four distinct action surfaces** matching §2 steps 3/4/5/6 (+ dispute): payer
   *Deploy & fund*, freelancer *Submit fulfilment* (existing app step + new on-chain
   marker), payer *Approve* (signature required, distinct from today's one-click app
   approve), freelancer *Claim release* (visible only after verified approval).
   Each shows: amounts preview (§4.2), signing wallet address, then
   `awaiting signature → submitted → confirming… → confirmed/failed` driven by
   backend reconciliation status — **no success toast from the wallet callback**.
3. **Trustline/balance preflight UX** and testnet faucet guidance (existing faucet
   types in `config.ts`).
4. **Explorer links** (Stellar Expert testnet) for `contractId`/tx hashes once known;
   dispute panel showing resolver process + evidence, with copy that resolution is a
   human decision and may split funds.

---

## 8. Database changes required (proposal — migration 0003, not applied)

Existing: `agreements.trustless_work_escrow_id TEXT`, `funding/release/refund_tx_hash`,
`funded_at`, `completed_at`; `agreement_activity.type` is unconstrained TEXT.
**[TESTED — 0001_init.sql]**

Proposed additions:

```sql
-- Operation ledger: one row per attempted on-chain action (idempotency + recovery)
CREATE TABLE escrow_operations (
  id TEXT PRIMARY KEY,
  agreement_id TEXT NOT NULL REFERENCES agreements(id),
  action TEXT NOT NULL CHECK (action IN
    ('DEPLOY','FUND','MARK_FULFILLED','APPROVE','RELEASE','DISPUTE','RESOLVE')),
  status TEXT NOT NULL CHECK (status IN
    ('INTENT','BUILT','SIGNED','SUBMITTED','CONFIRMED','FAILED','UNKNOWN')),
  signer_address TEXT NOT NULL,
  unsigned_xdr_hash TEXT,          -- detects "same intent, rebuilt XDR"
  tx_hash TEXT UNIQUE,             -- Stellar tx hash once signed/submitted
  amount TEXT,                     -- decimal-string snapshot, never float
  platform_fee_percent TEXT,
  expected_receiver_amount TEXT,   -- per §4.2 once proven
  trustless_response_json TEXT,    -- redacted; never contains secrets
  error_code TEXT, error_message TEXT,
  ledger INTEGER,
  idempotency_key TEXT NOT NULL UNIQUE,  -- agreement_id+action+expected_version
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, confirmed_at TEXT
);
CREATE INDEX ix_escrow_ops_agreement ON escrow_operations(agreement_id, created_at);

ALTER TABLE agreements ADD COLUMN deploy_tx_hash TEXT;
ALTER TABLE agreements ADD COLUMN approve_tx_hash TEXT;
ALTER TABLE agreements ADD COLUMN dispute_tx_hash TEXT;
ALTER TABLE agreements ADD COLUMN resolve_tx_hash TEXT;
ALTER TABLE agreements ADD COLUMN escrow_platform_address TEXT;      -- snapshot at deploy
ALTER TABLE agreements ADD COLUMN escrow_dispute_resolver TEXT;      -- snapshot at deploy
ALTER TABLE agreements ADD COLUMN escrow_release_signer TEXT;        -- snapshot at deploy
ALTER TABLE agreements ADD COLUMN escrow_asset_issuer TEXT;          -- snapshot at deploy
CREATE UNIQUE INDEX ux_agreements_tw_escrow
  ON agreements(trustless_work_escrow_id) WHERE trustless_work_escrow_id IS NOT NULL;
```

Notes:

- Agreement `status` CHECK already includes `DISPUTED`, `RELEASED`, `REFUNDED`.
  A resolver *split* outcome fits none cleanly. **[ASSUMPTION]** Recommendation:
  keep statuses unchanged for Phase 3; record split detail in `escrow_operations`
  (+ activity), set `RELEASED` only for full release, `REFUNDED` only for full
  payer refund, otherwise leave `DISPUTED`→ documented manual-terminal handling.
  Adding a `RESOLVED_SPLIT` status requires a table-rebuild migration in SQLite/D1
  (CHECK constraints cannot be altered in place) — separate decision, not PoC-blocking.
- `0002`'s `last_update_token` optimistic-fencing pattern should be reused by escrow
  transitions (intent row + version check in the same DB batch where possible).
- No private keys, signed XDRs, or API keys are ever stored. Unsigned XDR itself:
  storing its hash only; the XDR is re-buildable for non-deploy actions (§9), and
  deploy is never blindly rebuilt.

---

## 9. Failure and recovery scenarios

Invariant: a step is `CONFIRMED` only when (i) Horizon shows the tx
`successful=true`, and (ii) where applicable the TW read-back (balance/flags,
`validateOnChain=true`) agrees. Anything else is `SUBMITTED/UNKNOWN` — displayed as
"confirming", never failed-and-retryable blindly, never succeeded.

| Scenario | Detection | Recovery / idempotency rule |
| --- | --- | --- |
| User rejects signature in wallet | Wallet callback error; no signed XDR | Operation stays `BUILT`; user may retry signing the *same* stored intent (rebuild XDR if expired — record new hash). No state transition |
| Signed but never submitted (tab closed) | Operation `SIGNED`, no tx_hash known | On return, reconcile by intent: prompt re-sign/re-submit; do **not** create a second deploy intent |
| Submit timeout / ambiguous result | No response from helper/Horizon | `UNKNOWN`. Reconcile: compute hash from signed XDR (or scan by signer+ledger window), query Horizon; resubmitting the identical signed XDR is hash-identical and safe. Never build a fresh deploy XDR |
| Tx submitted, Horizon `successful=false` | Horizon record | Terminal `FAILED` with contract error string (e.g. wrong-role, already-approved, in-dispute — all documented). Fix cause, new intent allowed |
| Indexer lag / 404 / stale flags after success | Horizon success but TW read-back pending | Poll with backoff (§7.3); if direct-submitted, call `update-from-txhash`. Display *confirming* |
| Double-click / double-submit (approve, release) | Existing version fence + unique `idempotency_key`; contract also rejects repeats **[DOCUMENTED errors]** | Second call returns existing operation; contract error, if reached, maps to `FAILED/ALREADY_DONE` → reconcile to `CONFIRMED` state |
| Release fails after verified approval | Horizon `successful=false`, contract error, or no balance delta | **Preserve `APPROVED_AWAITING_FREELANCER_RELEASE`.** Create a new `RELEASE` intent only; never re-run approval. Reconcile before retry to prove no payout occurred; resubmitting the identical signed XDR is hash-safe (E8iii). |
| Wrong wallet signs (not the role holder) | API build simulation error or on-chain failure | Blocks before submission where the API simulates **[DOCUMENTED error strings]**; message names the required role address (role addresses are public on-chain) |
| Missing USDC trustline / insufficient USDC or XLM | Preflight (§7) or on-chain token error | Actionable user message; no TrustFlow state change; escrow (if deployed) remains unfunded and updatable/cancellable app-side |
| Deploy built twice (retry storm) | — | **Highest-risk duplicate**: two contracts, one orphaned. Rule: one `DEPLOY` intent per agreement (unique key); before any rebuild, query indexer by `engagementId` + signer; recovery path in §1.3 |
| API 401 (bad/expired key) / 429 (50/min) | Client error mapping | 401 → config alarm, fail closed (503-style capability off). 429 → backoff+jitter inside client; single shared key means all users share the bucket — PoC measures real headroom |
| Race: dispute opened while approver signs approval | Contract serializes; one wins | Reconcile reads flags as truth; losing action's operation → `FAILED` with state-conflict message; TrustFlow follows chain state |
| Testnet reset wipes accounts/contracts | Horizon/indexer inconsistency | Testnet-only incident: agreements stuck `UNKNOWN` require manual ops note; never auto-retry deploys. (Testnet resets are documented Stellar behaviour.) |
| Deadline passes, nothing happens | App clock only | **Nothing on-chain.** Show terms state; parties may dispute (resolver then decides). No auto-refund copy anywhere |

Retry policy summary: *build* is safe to repeat for non-deploy actions; *signed XDR
re-submission* is safe (identical hash); *deploy rebuild* is unsafe without an
indexer-by-engagementId check; *state transitions* happen only in reconciliation.

---

## 10. Testnet PoC acceptance criteria (gate before implementation)

Run as a throwaway harness (script + manual wallet signing), testnet key from §5,
throwaway wallets; **no production code, no Worker secrets touched** (local env only).
Each experiment records: request/response (key redacted), signed-by address, tx hash,
Horizon record, TW read-backs, balance deltas. Exit = every **[UNKNOWN]** below answered
with evidence, or explicitly waived in writing.

- **E0 — Access & host.** Testnet key authenticates against
  `dev.api.trustlesswork.com` (Swagger `/docs` reachable, one read call succeeds);
  confirm exact balance/read endpoint paths in Swagger. *Pass:* recorded 200s.
- **E1 — Signing paths.** Sign a trivial testnet XDR with (a) an external wallet via
  Stellar Wallets Kit `signTransaction`, (b) TrustFlow's Privy embedded Stellar wallet
  in-app. *Pass:* at least (a) proven end-to-end (submit a no-op/payment tx, Horizon
  success); (b) proven or explicitly ruled out → frontend routing decision (§7.1).
- **E2 — Deploy semantics.** Deploy single-release, 1 milestone, `platformFee: 1`,
  USDC testnet issuer, roles per §3. *Pass criteria:* send-response/read-back
  `platformFee` proves 1% (not 100 bps misread / 1 bps); `contractId` obtained;
  resolves §4.3(b) and indexing/`milestoneIndex` preliminary read-back.
- **E3 — Index basis.** `change-milestone-status` + `approve-milestone` on the E2
  escrow (try documented index values; read back milestone `status`/`evidence`/
  `approved`). *Pass:* index basis and flag visibility proven; wrong-role signing
  attempt correctly rejected.
- **E4 — Fund.** Fund exactly `amount` (use a fractional amount, e.g. 10.1234567, to
  test §2.5 float handling). *Pass:* Horizon success; TW balance read-back equals
  funded amount to 7 decimals; indexer visibility behaviour (lag, update-from-txhash
  necessity) recorded.
- **E5 — Release & fees.** Approve (client), release (freelancer as `releaseSigner`).
  Measure balance deltas of receiver, platform, and (if identifiable) TW fee address;
  escrow → 0; `released=true`. *Pass:* §4.3(a) funding-sufficiency and §4.3(c)
  testnet protocol-fee/rounding answered with numbers matching §4.2 or a corrected
  formula recorded. **Added OD-01 check:** after verified approval, induce or observe a
  failed release, confirm the approval flag persists, retry release, and confirm no
  duplicate payout.
- **E6 — Negative gates.** Attempt release before approval; release by non-signer;
  approve twice. *Pass:* each rejected with recorded error; TrustFlow-side mapping
  for each captured.
- **E7 — Dispute & resolve (separate escrow).** Fund, open dispute (payer-signed),
  attempt release (must fail), resolve with a split (e.g. 60/40) using §4.3(d)
  candidate sums until accepted. *Pass:* exact sum rule + fee leakage on refund
  measured; behaviour of a *full-refund* distribution recorded for the
  mutual-cancellation story.
- **E8 — Recovery drills.** (i) Build deploy XDR, abandon, rebuild — confirm indexer
  `engagementId` lookup prevents duplicates or record the duplicate hazard precisely.
  (ii) Submit directly to Stellar (bypass helper) + `update-from-txhash` — confirm
  read-back. (iii) Resubmit identical signed XDR — confirm hash-identical dedupe.
- **E9 — Limits.** Burst documented calls to observe 429 behaviour under the 50/min
  bucket (stay polite; stop at first 429 evidence). *Pass:* backoff parameters chosen
  from observation.

**Implementation gate:** E1–E8 pass (E9 informs client design) **and** role-mapping
sign-off on §3 **and** fee formula sign-off on §4.2-as-measured. Only then does the
implementation phase begin: replace the stub adapter with the §7 backend, migration 0003 (§8),
frontend signing surfaces (§7), and deliberate updates to the 501-gate tests (§6).

---

## Appendix — sources (accessed 2026-12-08)

Trustless Work docs (docs.trustlesswork.com): API Introduction (V1 hosts, endpoint map,
rate limit, "Mainnet charges a 0.3% protocol fee"); Deploy single-release; Fund Escrow;
Change Milestone Status; Approve Milestone; Release Funds (single-release); Dispute
Escrow; Resolve Dispute; Update Escrow properties; Send Transaction; Update From Tx
Hash; Get Escrows By Role; Get Multiple Escrow Balance; Initiation Phase (roles,
trustline, engagement ID, platform-fee example); Escrow Lifecycle; Roles capability
table; Request API Key; Trustlines (testnet/mainnet USDC & EURC issuers); Testnet
Tokens; Payloads/Entities types; Integration checklist; *Go to Mainnet* (key/network
matching); V2 developer guide status ("V2 is beta, Testnet only, not yet externally
audited; V1 remains production; do not mix").

Runtime Verification Inc., *Trustless Work Stellar Security Audit Report* (delivered
2025-11-07): role-by-role authorities, bps fee storage and immutability, release/
dispute fee flows, update-escrow pre-funding constraints, dispute by all roles except
resolver.

Stellar/Circle developer docs: testnet USDC issuer
`GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` / SAC
`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`.

Repository evidence: `backend/src/adapters/trustlessWork.adapter.ts`,
`stellarRpc.adapter.ts`; `backend/src/controllers/escrow.controller.ts`;
`backend/src/routes/escrow.routes.ts`; `backend/src/worker/router.ts`,
`app.ts`; `backend/src/config/runtime.config.ts`; `backend/migrations/0001_init.sql`,
`0002_…sql`; `backend/src/types/backend.types.ts`;
`backend/src/services/agreement.service.ts`; `src/lib/stellar/walletsKit.ts`,
`config.ts`; `wrangler.jsonc`; `.env.example`; `package.json`
(`@stellar/stellar-sdk ^17.4.0`, `@creit.tech/stellar-wallets-kit ^2.8.0`; **no
Trustless Work package installed**); tests asserting `501 PHASE_2_REQUIRED`.
