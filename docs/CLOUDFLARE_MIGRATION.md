> **Deferred operational guide:** This is retained as historical Cloudflare migration/configuration documentation. Cloudflare control-plane work is currently deferred until the owner is at their PC and explicitly resumes it. Do not run deployment, migration, secret, or binding changes from this document without that approval. See [plan2.md](../plan2.md) for current scope and controls.

---

# TrustFlow Cloudflare Workers & D1 Migration Guide

## 1. Architecture

TrustFlow runs as a single full-stack Cloudflare Worker (`trustflow-testnet`) built by Vite (`@cloudflare/vite-plugin`) using `wrangler.jsonc`:

- **Static SPA Assets (`ASSETS`)**: Compiled React 19 + Vite client bundle with `not_found_handling: "single-page-application"` and `run_worker_first: ["/api/*"]`.
- **Worker API (`backend/src/worker/index.ts`)**: Thin Web Fetch API router (`backend/src/worker/router.ts`) delegating directly to the existing `AuthService`, `AgreementService`, `AiService`, and `StellarRpcAdapter` business logic.
- **Cloudflare D1 (`DB`)**: Bound as `DB` (`trustflow-testnet` / `5f4c75a7-eb84-4ae3-a5bb-92350238573c`) via `D1AuthRepository` and `D1AgreementRepository`.

### AI Studio vs. Cloudflare Runtime

- **Google AI Studio (`npm run dev`)**: Continues running Express (`server.ts`) + Vite middleware (`TRUSTFLOW_NODE_SERVER=1`) + `.data/*.json` repositories without requiring Cloudflare credentials or production secrets.
- **Cloudflare Worker (`npm run dev:cf` / `npm run build` / `npx wrangler deploy`)**: Bundles the SPA and Worker entrypoint into `dist/` and enforces `buildWorkerRuntimeConfig(env)` (`isProd = true`, `allowDevSandbox = false`).

---

## 2. D1 Schema & Migrations

Migrations live in `backend/migrations/`:

- `backend/migrations/0001_init.sql`:
  - `users`
  - `user_wallets` (with partial unique indexes `ux_active_wallet_address` and `ux_one_embedded_per_user`)
  - `sessions`
  - `privy_provisioning` (`privy_sub PRIMARY KEY`, `operation_id`, `lease_expires_at`, `attempts`, status `pending | submitted | completed | ambiguous | failed | manual_review`)
  - `wallet_challenges` (with single-use `consume_token`)
  - `agreements` (normalized with denormalized `payer_address`, `recipient_address`, `approver_address`, `terms_json`, `version`)
  - `agreement_activity` (`ON DELETE CASCADE`)

Apply migrations locally or remotely:

```bash
npm run cf:d1:migrate:local
npm run cf:d1:migrate:remote
```

> Local `.data/*.json` development sandbox files are never automatically imported into Cloudflare D1.

---

## 3. Environment Variables & Secrets

### Build-time Variables (Cloudflare Workers Builds)

Set in Cloudflare Workers Builds build environment before `npm run build`:

- `VITE_PRIVY_APP_ID` (public Privy App ID compiled into the React bundle)
- `VITE_ALLOW_DEV_SANDBOX="false"`
- Optional: `VITE_STELLAR_NETWORK="testnet"`, `VITE_STELLAR_RPC_URL`, `VITE_WALLETCONNECT_PROJECT_ID`

### Runtime Non-Secret Variables (`wrangler.jsonc` / Worker Settings)

- `NODE_ENV="production"`
- `ALLOW_DEV_SANDBOX="false"`
- `PRIVY_APP_ID`
- `APP_ORIGIN` (e.g. `https://<canonical-worker-origin>` or custom domain; confirm the authorised value in `wrangler.jsonc` / the Cloudflare dashboard — no origin is asserted in this document)
- `TRUSTED_ORIGINS` (must include `APP_ORIGIN`)
- `STELLAR_HORIZON_URL="https://horizon-testnet.stellar.org"`
- `GEMINI_MODEL="gemini-3.8-flash"`

### Sensitive Runtime Secrets (Cloudflare Worker Secrets Only — Never Commit)

Set via Cloudflare Dashboard or `npx wrangler secret put <NAME>`:

- `PRIVY_APP_SECRET`
- `GEMINI_API_KEY` (optional; AI falls back deterministically when omitted)
- `PRIVY_VERIFICATION_KEY` (optional PEM; when omitted, JWTs verify against Privy JWKS)

---

## 4. Cloudflare Workers Builds (GitHub Integration)

1. Push repository changes to GitHub.
2. In Cloudflare Dashboard -> **Workers & Pages** -> `trustflow-testnet` -> **Settings -> Build**:
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - **Root directory:** `/`
3. Add **Build environment variables**: `VITE_PRIVY_APP_ID` and `VITE_ALLOW_DEV_SANDBOX=false`.
4. Confirm D1 binding `DB` points to `trustflow-testnet` (`5f4c75a7-eb84-4ae3-a5bb-92350238573c`).
5. Apply remote D1 migration before first production login: `npm run cf:d1:migrate:remote`.
6. Configure Worker runtime Secrets (`PRIVY_APP_SECRET`, optional `GEMINI_API_KEY`, optional `PRIVY_VERIFICATION_KEY`) and Runtime Variables (`PRIVY_APP_ID`, `APP_ORIGIN`, `TRUSTED_ORIGINS`).
7. Update Privy Dashboard allowed origins to include your `workers.dev` / custom domain.

---

## 5. Verification & Rollback

1. Open the canonical Worker origin configured for the authorised deployment (confirm in `wrangler.jsonc` / the Cloudflare dashboard; no origin URL is asserted in this document) and confirm `GET /api/auth/capabilities` returns `{ "privyConfigured": true, "devSandboxEnabled": false }`.
2. Confirm `POST /api/auth/sandbox` returns HTTP `403` (`SANDBOX_DISABLED`).
3. Sign in with Privy Email OTP or Google OAuth, verify embedded Stellar wallet provisioning persists across refreshes, test SEP-53 external wallet link/unlink, and test agreement creation & counterparty acceptance.
4. No Vercel configuration exists in this repository. Any historically linked Vercel project is a guardrail only (see `docs/DEVELOPER_PLAYBOOK.md` §11) and is not a deployment fallback for the Cloudflare Worker.
