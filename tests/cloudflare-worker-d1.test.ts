import assert from "node:assert";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { Miniflare, Response as MfResponse } from "miniflare";
import { D1AgreementRepository } from "../backend/src/repositories/d1Agreement.repository.js";
import { D1AuthRepository } from "../backend/src/repositories/d1Auth.repository.js";
import { D1Database } from "../backend/src/repositories/d1Types.js";
import { AgreementService } from "../backend/src/services/agreement.service.js";
import { AuthService } from "../backend/src/services/auth.service.js";
import { createWorkerApiHandler } from "../backend/src/worker/app.js";
import workerEntry from "../backend/src/worker/index.js";
import { AppError } from "../backend/src/types/backend.types.js";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "backend/migrations");
const MIGRATION_FILES = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const MIGRATION_SQLS = MIGRATION_FILES.map((file) =>
  fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf-8")
);

function cleanMigrationStatements(sql: string): string[] {
  const withoutComments = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  return withoutComments
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function applyMigration(db: D1Database) {
  for (const sql of MIGRATION_SQLS) {
    const statements = cleanMigrationStatements(sql);
    if (statements.length > 0) {
      await db.batch(statements.map((stmt) => db.prepare(stmt)));
    }
  }
}

function base64UrlEncode(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function signEs256Jwt(
  payload: Record<string, unknown>,
  privateKeyPem: string,
  kid = "privy-test-key"
): string {
  const header = { alg: "ES256", typ: "JWT", kid };
  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(
    JSON.stringify(payload)
  )}`;
  const sig = crypto.sign("sha256", Buffer.from(signingInput, "utf-8"), {
    key: privateKeyPem,
    dsaEncoding: "ieee-p1363",
  });
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

function makePrivyApiWallet(address: string, overrides: Record<string, unknown> = {}) {
  return {
    type: "wallet",
    id: overrides.id ?? `pw-${address.slice(-6)}`,
    address,
    chain_type: "stellar",
    wallet_client_type: "privy",
    wallet_client: "privy",
    connector_type: "embedded",
    verified_at: 1760000000,
    ...overrides,
  };
}

describe("Cloudflare D1 Repositories & Worker Runtime", () => {
  const { publicKey: ecPublicKeyPem, privateKey: ecPrivateKeyPem } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  let mfD1Only: Miniflare;
  let db: D1Database;

  beforeEach(async () => {
    if (mfD1Only) {
      await mfD1Only.dispose();
    }
    mfD1Only = new Miniflare({
      modules: true,
      script: "export default { fetch() { return new Response('ok'); } };",
      d1Databases: { DB: "trustflow-d1-unit" },
    });
    db = (await mfD1Only.getD1Database("DB")) as unknown as D1Database;
    await applyMigration(db);
  });

  after(async () => {
    if (mfD1Only) {
      await mfD1Only.dispose();
    }
  });

  it("D1AuthRepository: concurrent upsertPrivyUser for same subject converges; different subject + same wallet returns 409", async () => {
    const repo = new D1AuthRepository(db);
    const addr = Keypair.random().publicKey();
    const nowIso = new Date().toISOString();

    const [res1, res2] = await Promise.all([
      repo.upsertPrivyUser({
        privySub: "did:privy:concurrent-same",
        stellarAddress: addr,
        privyWalletId: "pw-c1",
        email: "same@example.com",
        displayName: "Same User",
        nowIso,
      }),
      repo.upsertPrivyUser({
        privySub: "did:privy:concurrent-same",
        stellarAddress: addr,
        privyWalletId: "pw-c1",
        email: "same@example.com",
        displayName: "Same User",
        nowIso,
      }),
    ]);

    assert.strictEqual(res1.user.id, res2.user.id);
    assert.strictEqual(res1.user.stellarAddress, addr);

    // Different address for same privySub fails WALLET_IMMUTABLE
    await assert.rejects(
      () =>
        repo.upsertPrivyUser({
          privySub: "did:privy:concurrent-same",
          stellarAddress: Keypair.random().publicKey(),
          privyWalletId: "pw-other",
          email: "same@example.com",
          displayName: "Same User",
          nowIso,
        }),
      (err: unknown) => err instanceof AppError && err.code === "WALLET_IMMUTABLE" && err.statusCode === 409
    );

    // Different privySub claiming already-linked address fails WALLET_ALREADY_LINKED
    await assert.rejects(
      () =>
        repo.upsertPrivyUser({
          privySub: "did:privy:other-sub",
          stellarAddress: addr,
          privyWalletId: "pw-c2",
          email: "other@example.com",
          displayName: "Other User",
          nowIso,
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "WALLET_ALREADY_LINKED" && err.statusCode === 409
    );
  });

  it("D1AuthRepository: consumeChallengeAndLinkWallet rejects replay and rolls back without burning challenge on wallet conflict", async () => {
    const repo = new D1AuthRepository(db);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 60_000).toISOString();

    const userAAddr = Keypair.random().publicKey();
    const userBAddr = Keypair.random().publicKey();
    const extKp = Keypair.random();
    const extAddr = extKp.publicKey();

    const { user: userA } = await repo.upsertPrivyUser({
      privySub: "did:privy:user-a",
      stellarAddress: userAAddr,
      email: "a@example.com",
      displayName: "User A",
      nowIso,
    });
    const { user: userB } = await repo.upsertPrivyUser({
      privySub: "did:privy:user-b",
      stellarAddress: userBAddr,
      email: "b@example.com",
      displayName: "User B",
      nowIso,
    });

    // Save challenge for userA targeting extAddr BEFORE userB claims it
    await repo.saveWalletChallenge({
      id: "wch-a-1",
      userId: userA.id,
      address: extAddr,
      provider: "freighter",
      network: "testnet",
      domain: "trustflow-testnet.workers.dev",
      nonce: "nonce-a-1",
      message: `TrustFlow\nDomain: trustflow-testnet.workers.dev\nAccount: ${extAddr}`,
      createdAt: nowIso,
      expiresAt,
      consumedAt: null,
    });

    // User B links extAddr first
    await repo.saveWalletChallenge({
      id: "wch-b-1",
      userId: userB.id,
      address: extAddr,
      provider: "freighter",
      network: "testnet",
      domain: "trustflow-testnet.workers.dev",
      nonce: "nonce-b-1",
      message: `TrustFlow\nDomain: trustflow-testnet.workers.dev\nAccount: ${extAddr}`,
      createdAt: nowIso,
      expiresAt,
      consumedAt: null,
    });

    const linkedB = await repo.consumeChallengeAndLinkWallet({
      challengeId: "wch-b-1",
      userId: userB.id,
      address: extAddr,
      nowIso,
      consumeToken: "ct-b-1",
      walletId: "wal-ext-b-1",
      verifyFn: () => {},
    });
    assert.strictEqual(linkedB.linkedWallet.address, extAddr);

    // Replaying wch-b-1 must fail CHALLENGE_ALREADY_USED
    await assert.rejects(
      () =>
        repo.consumeChallengeAndLinkWallet({
          challengeId: "wch-b-1",
          userId: userB.id,
          address: extAddr,
          nowIso,
          consumeToken: "ct-b-2",
          walletId: "wal-ext-b-2",
          verifyFn: () => {},
        }),
      (err: unknown) => err instanceof AppError && err.code === "CHALLENGE_ALREADY_USED"
    );

    // User A trying wch-a-1 fails WALLET_ALREADY_LINKED and MUST NOT consume wch-a-1
    await assert.rejects(
      () =>
        repo.consumeChallengeAndLinkWallet({
          challengeId: "wch-a-1",
          userId: userA.id,
          address: extAddr,
          nowIso,
          consumeToken: "ct-a-1",
          walletId: "wal-ext-a-1",
          verifyFn: () => {},
        }),
      (err: unknown) => err instanceof AppError && err.code === "WALLET_ALREADY_LINKED"
    );

    const challengeAAfterConflict = await repo.findWalletChallenge("wch-a-1");
    assert.strictEqual(
      challengeAAfterConflict?.consumedAt,
      null,
      "Challenge must NOT be burned when wallet uniqueness rejects"
    );
  });

  it("D1AuthRepository + AuthService: durable provisioning state machine handles active lease, ambiguous reconcile, and manual_review escalation", async () => {
    const appId = "cm-cf-app";
    const appSecret = "cf-secret";
    const privySub = "did:privy:cf-prov-test";
    const provisionedAddr = Keypair.random().publicKey();

    let postCount = 0;
    let shouldFailPost = true;
    let shouldFailReconcileGet = true;
    let walletCreated = false;
    const seenIdempotencyKeys: string[] = [];

    const mockFetch: typeof fetch = async (url, init) => {
      const u = String(url);
      const method = (init?.method || "GET").toUpperCase();
      if (u === `https://api.privy.io/v1/users/${privySub}`) {
        if (postCount > 0 && shouldFailReconcileGet) {
          return new Response(JSON.stringify({ error: "Upstream 502" }), { status: 502 });
        }
        return new Response(
          JSON.stringify({
            id: privySub,
            linked_accounts: [
              { type: "email", address: "prov@example.com", verified_at: 1760000000 },
              ...(walletCreated ? [makePrivyApiWallet(provisionedAddr, { id: "pw-prov-1" })] : []),
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.startsWith("https://api.privy.io/v1/wallets") && method === "GET") {
        return new Response(
          JSON.stringify({
            data: walletCreated
              ? [{ id: "pw-prov-1", address: provisionedAddr, chain_type: "stellar", owner_id: privySub }]
              : [],
            next_cursor: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u === "https://api.privy.io/v1/wallets" && method === "POST") {
        postCount += 1;
        seenIdempotencyKeys.push(new Headers(init?.headers || {}).get("privy-idempotency-key") || "");
        if (shouldFailPost) {
          return new Response(JSON.stringify({ error: "Privy 502" }), { status: 502 });
        }
        walletCreated = true;
        return new Response(
          JSON.stringify({
            id: "pw-prov-1",
            address: provisionedAddr,
            chain_type: "stellar",
            owner_id: privySub,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    };

    const handler = createWorkerApiHandler({
      env: {
        DB: db,
        PRIVY_APP_ID: appId,
        PRIVY_APP_SECRET: appSecret,
        PRIVY_VERIFICATION_KEY: ecPublicKeyPem,
        APP_ORIGIN: "https://trustflow-testnet.workers.dev",
        TRUSTED_ORIGINS: "https://trustflow-testnet.workers.dev",
      },
      fetchFn: mockFetch,
    });

    const jwt = signEs256Jwt(
      { iss: "privy.io", sub: privySub, aud: appId, exp: Math.floor(Date.now() / 1000) + 600 },
      ecPrivateKeyPem
    );

    // 1. Simulate ambiguous POST + failed GET reconcile -> persists ambiguous with attempts = 1
    await assert.rejects(
      () => handler.authService.authenticateWithPrivy({ accessToken: jwt }),
      (err: unknown) => err instanceof AppError && err.code === "PRIVY_PROVISIONING_FAILED"
    );

    const prov1 = await handler.authRepo.getProvisioningRecord(privySub);
    assert.strictEqual(prov1?.status, "ambiguous");
    assert.strictEqual(prov1?.attempts, 1);
    assert.ok(prov1?.idempotencyKey);

    // 2. Simulate another isolate trying to acquire intent while an active lease exists
    const nowIso = new Date().toISOString();
    const activeLease = new Date(Date.now() + 30_000).toISOString();
    await handler.authRepo.transitionProvisioningRecord!({
      privySub,
      nextStatus: "submitted",
      leaseExpiresAt: activeLease,
      nowIso,
    });
    const blockedIntent = await handler.authRepo.acquireProvisioningIntent!({
      privySub,
      operationId: "op-competing",
      idempotencyKey: "tf-prov-new",
      idempotencyCreatedAt: nowIso,
      idempotencyCutoffIso: new Date(Date.now() - 1000).toISOString(),
      externalId: prov1!.externalId,
      nowIso,
      leaseExpiresAt: activeLease,
      maxAttempts: 5,
    });
    assert.strictEqual(blockedIntent.acquired, false, "Active lease must block competing isolate");

    // 3. Expire lease & restore Privy success -> retry reuses same idempotencyKey and completes
    await handler.authRepo.transitionProvisioningRecord!({
      privySub,
      nextStatus: "ambiguous",
      leaseExpiresAt: null,
      nowIso,
    });
    shouldFailPost = false;
    shouldFailReconcileGet = false;

    const synced = await handler.authService.authenticateWithPrivy({ accessToken: jwt });
    assert.strictEqual(synced.user.stellarAddress, provisionedAddr);
    assert.strictEqual(seenIdempotencyKeys.length, 2);
    assert.strictEqual(seenIdempotencyKeys[0], seenIdempotencyKeys[1]);

    const provFinal = await handler.authRepo.getProvisioningRecord(privySub);
    assert.strictEqual(provFinal?.status, "completed");

    // 4. Test maxAttempts escalation to manual_review
    const mrSub = "did:privy:manual-review-sub";
    const cutoff = new Date(Date.now() - 86_400_000).toISOString();
    for (let i = 1; i <= 5; i++) {
      const acq = await handler.authRepo.acquireProvisioningIntent!({
        privySub: mrSub,
        operationId: `op-mr-${i}`,
        idempotencyKey: "tf-prov-mr-1",
        idempotencyCreatedAt: nowIso,
        idempotencyCutoffIso: cutoff,
        externalId: "tf_st_mr",
        nowIso,
        leaseExpiresAt: activeLease,
        maxAttempts: 5,
      });
      assert.strictEqual(acq.acquired, true);
      await handler.authRepo.transitionProvisioningRecord!({
        privySub: mrSub,
        operationId: `op-mr-${i}`,
        nextStatus: "failed",
        leaseExpiresAt: null,
        nowIso,
        lastErrorCode: "PRIVY_PROVISIONING_FAILED",
        lastErrorMessage: "Simulated repeated failure",
      });
    }
    const escalated = await handler.authRepo.acquireProvisioningIntent!({
      privySub: mrSub,
      operationId: "op-mr-6",
      idempotencyKey: "tf-prov-mr-2",
      idempotencyCreatedAt: nowIso,
      idempotencyCutoffIso: cutoff,
      externalId: "tf_st_mr",
      nowIso,
      leaseExpiresAt: activeLease,
      maxAttempts: 5,
    });
    assert.strictEqual(escalated.acquired, false);
    assert.strictEqual(escalated.record.status, "manual_review");

    const mrJwt = signEs256Jwt(
      { iss: "privy.io", sub: mrSub, aud: appId, exp: Math.floor(Date.now() / 1000) + 600 },
      ecPrivateKeyPem
    );
    const postsBeforeMr = postCount;
    await assert.rejects(
      () =>
        createWorkerApiHandler({
          env: {
            DB: db,
            PRIVY_APP_ID: appId,
            PRIVY_APP_SECRET: appSecret,
            PRIVY_VERIFICATION_KEY: ecPublicKeyPem,
            APP_ORIGIN: "https://trustflow-testnet.workers.dev",
            TRUSTED_ORIGINS: "https://trustflow-testnet.workers.dev",
          },
          fetchFn: async (u) => {
            if (String(u) === `https://api.privy.io/v1/users/${mrSub}`) {
              return new Response(JSON.stringify({ id: mrSub, linked_accounts: [] }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              });
            }
            if (String(u).startsWith("https://api.privy.io/v1/wallets")) {
              return new Response(JSON.stringify({ data: [], next_cursor: null }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              });
            }
            return new Response("{}", { status: 404 });
          },
        }).authService.authenticateWithPrivy({ accessToken: mrJwt }),
      (err: unknown) => err instanceof AppError && err.code === "PROVISIONING_MANUAL_REVIEW" && err.statusCode === 409
    );
    assert.strictEqual(postCount, postsBeforeMr, "manual_review must block Privy wallet POST calls");
  });

  it("D1AgreementRepository + unlinkExternalWalletIfUnused: atomic active-wallet creation, version CAS, and unlink guard", async () => {
    const authRepo = new D1AuthRepository(db);
    const agreementRepo = new D1AgreementRepository(db);
    const agreementService = new AgreementService(agreementRepo, authRepo);
    const nowIso = new Date().toISOString();

    const payerPrimary = Keypair.random().publicKey();
    const payerExternal = Keypair.random().publicKey();
    const recipientAddr = Keypair.random().publicKey();
    const approverAddr = Keypair.random().publicKey();

    const { user: payer } = await authRepo.upsertPrivyUser({
      privySub: "did:privy:d1-payer",
      stellarAddress: payerPrimary,
      email: "payer@example.com",
      displayName: "Payer",
      nowIso,
    });
    const { user: recipient } = await authRepo.upsertPrivyUser({
      privySub: "did:privy:d1-recipient",
      stellarAddress: recipientAddr,
      email: "recipient@example.com",
      displayName: "Recipient",
      nowIso,
    });

    await authRepo.saveWalletChallenge({
      id: "wch-ext-1",
      userId: payer.id,
      address: payerExternal,
      provider: "freighter",
      network: "testnet",
      domain: "trustflow-testnet.workers.dev",
      nonce: "n1",
      message: `Domain: trustflow-testnet.workers.dev\nAccount: ${payerExternal}`,
      createdAt: nowIso,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      consumedAt: null,
    });
    const { user: payerWithExt, linkedWallet } = await authRepo.consumeChallengeAndLinkWallet({
      challengeId: "wch-ext-1",
      userId: payer.id,
      address: payerExternal,
      nowIso,
      consumeToken: "ct-ext-1",
      walletId: "wal-ext-1",
      verifyFn: () => {},
    });

    // Embedded wallet cannot be unlinked
    const embeddedWallet = payerWithExt.wallets!.find((w) => w.custody === "privy_embedded")!;
    await assert.rejects(
      () =>
        authRepo.unlinkExternalWalletIfUnused({
          userId: payer.id,
          walletId: embeddedWallet.id,
          nowIso,
        }),
      (err: unknown) => err instanceof AppError && err.code === "EMBEDDED_WALLET_IMMUTABLE" && err.statusCode === 403
    );

    // Create agreement using external wallet
    const created = await agreementService.createAgreement(payerWithExt, {
      transactionType: "WORK",
      terms: {
        title: "D1 Contract",
        description: "Build D1 integration",
        amount: "250.00",
        asset: "USDC",
        payer: payerExternal,
        recipient: recipientAddr,
        approver: approverAddr,
        deliverables: ["D1 schema", "Worker router"],
        condition: "Payer approves delivery",
        deadline: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        cancellationTerms: "Mutual cancellation",
        contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
        domain: "trustflow-testnet.workers.dev",
        network: "testnet",
        version: 1,
      },
    });
    assert.strictEqual(created.status, "CREATED");
    assert.strictEqual(created.version, 1);

    // Cannot unlink external wallet while agreement is active
    await assert.rejects(
      () =>
        authRepo.unlinkExternalWalletIfUnused({
          userId: payer.id,
          walletId: linkedWallet.id,
          nowIso,
        }),
      (err: unknown) => err instanceof AppError && err.code === "WALLET_IN_ACTIVE_AGREEMENT" && err.statusCode === 409
    );

    // Version CAS conflict rejects stale expectedVersion
    await assert.rejects(
      () =>
        agreementService.acceptAgreement(recipient, created.id, {
          role: "RECIPIENT",
          canonicalHash: created.canonicalHash,
          expectedVersion: 99,
        }),
      (err: unknown) => err instanceof AppError && err.code === "VERSION_CONFLICT" && err.statusCode === 409
    );

    // Valid acceptance bumps version and reaches READY_FOR_FUNDING
    const accepted = await agreementService.acceptAgreement(recipient, created.id, {
      role: "RECIPIENT",
      canonicalHash: created.canonicalHash,
      expectedVersion: 1,
    });
    assert.strictEqual(accepted.status, "READY_FOR_FUNDING");
    assert.strictEqual(accepted.version, 2);

    // Mutual cancellation transitions to CANCELLED (terminal) so wallet can then be unlinked
    const cancelReq = await agreementService.requestCancellation(payerWithExt, created.id, {
      expectedVersion: 2,
    });
    const cancelled = await agreementService.confirmCancellation(recipient, created.id, {
      expectedVersion: cancelReq.version,
    });
    assert.strictEqual(cancelled.status, "CANCELLED");

    const unlinked = await authRepo.unlinkExternalWalletIfUnused({
      userId: payer.id,
      walletId: linkedWallet.id,
      nowIso,
    });
    assert.strictEqual(unlinked.unlinkedWallet.status, "unlinked");

    // Attempting to create a new agreement with the unlinked wallet fails 403 FORBIDDEN_CREATOR_NOT_PARTY
    await assert.rejects(
      () =>
        agreementService.createAgreement(unlinked.user, {
          transactionType: "WORK",
          terms: {
            ...created.terms,
            title: "Should fail",
          },
        }),
      (err: unknown) => err instanceof AppError && err.code === "FORBIDDEN_CREATOR_NOT_PARTY" && err.statusCode === 403
    );
  });

  it("Compiled Cloudflare Worker bundle executes end-to-end inside real workerd runtime", async () => {
    const workerScript = path.resolve(process.cwd(), "dist/trustflow_testnet/index.js");
    const assetsDir = path.resolve(process.cwd(), "dist/client");
    if (!fs.existsSync(workerScript) || !fs.existsSync(assetsDir)) {
      throw new Error("Expected dist/trustflow_testnet/index.js and dist/client to exist. Run npm run build first.");
    }

    const appId = "cm-workerd-app";
    const appSecret = "workerd-secret";
    const payerSub = "did:privy:workerd-payer";
    const payerAddr = Keypair.random().publicKey();
    const recipientSub = "did:privy:workerd-recipient";
    const recipientAddr = Keypair.random().publicKey();
    const approverAddr = Keypair.random().publicKey();
    const extKp = Keypair.random();

    const mfWorker = new Miniflare({
      scriptPath: workerScript,
      modules: true,
      compatibilityDate: "2025-11-18",
      compatibilityFlags: ["nodejs_compat"],
      d1Databases: { DB: "trustflow-workerd-e2e" },
      assets: {
        directory: assetsDir,
        binding: "ASSETS",
        routerConfig: {
          has_user_worker: true,
          invoke_user_worker_ahead_of_assets: true,
        },
        assetConfig: {
          not_found_handling: "single-page-application",
        },
      },
      bindings: {
        NODE_ENV: "production",
        ALLOW_DEV_SANDBOX: "true", // Must still be ignored in production Worker mode!
        PRIVY_APP_ID: appId,
        PRIVY_APP_SECRET: appSecret,
        PRIVY_VERIFICATION_KEY: ecPublicKeyPem,
        APP_ORIGIN: "https://trustflow-testnet.workers.dev",
        TRUSTED_ORIGINS: "https://trustflow-testnet.workers.dev",
        STELLAR_HORIZON_URL: "https://horizon-testnet.stellar.org",
        GEMINI_MODEL: "gemini-3.8-flash",
      },
      outboundService: async (req) => {
        const u = req.url;
        if (u === `https://api.privy.io/v1/users/${payerSub}`) {
          return new MfResponse(
            JSON.stringify({
              id: payerSub,
              linked_accounts: [
                { type: "email", address: "payer@workerd.test", verified_at: 1760000000 },
                makePrivyApiWallet(payerAddr, { id: "pw-wd-1" }),
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (u === `https://api.privy.io/v1/users/${recipientSub}`) {
          return new MfResponse(
            JSON.stringify({
              id: recipientSub,
              linked_accounts: [
                { type: "email", address: "recipient@workerd.test", verified_at: 1760000000 },
                makePrivyApiWallet(recipientAddr, { id: "pw-wd-2" }),
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (u.startsWith("https://horizon-testnet.stellar.org/accounts/")) {
          return new MfResponse(JSON.stringify({ balances: [{ asset_type: "native", balance: "1000.0000000" }] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new MfResponse("{}", { status: 404 });
      },
    });

    try {
      const workerDb = (await mfWorker.getD1Database("DB")) as unknown as D1Database;
      await applyMigration(workerDb);

      // 1. Capabilities & sandbox lockdown
      const capRes = await mfWorker.dispatchFetch("https://trustflow-testnet.workers.dev/api/auth/capabilities");
      assert.strictEqual(capRes.status, 200);
      assert.deepStrictEqual(await capRes.json(), { privyConfigured: true, devSandboxEnabled: false });

      const sandboxRes = await mfWorker.dispatchFetch("https://trustflow-testnet.workers.dev/api/auth/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ persona: "alice" }),
      });
      assert.strictEqual(sandboxRes.status, 403);
      assert.strictEqual(((await sandboxRes.json()) as any).code, "SANDBOX_DISABLED");

      // 2. SPA assets and unknown /api 404 separation
      const spaRes = await mfWorker.dispatchFetch("https://trustflow-testnet.workers.dev/agreements/demo");
      assert.strictEqual(spaRes.status, 200);
      assert.match(spaRes.headers.get("content-type") || "", /text\/html/i);

      const unknownApiRes = await mfWorker.dispatchFetch("https://trustflow-testnet.workers.dev/api/does-not-exist");
      assert.strictEqual(unknownApiRes.status, 404);
      assert.strictEqual(((await unknownApiRes.json()) as any).code, "NOT_FOUND");

      // 3. Privy JWT verification & session issuance inside workerd
      const payerJwt = signEs256Jwt(
        { iss: "privy.io", sub: payerSub, aud: appId, exp: Math.floor(Date.now() / 1000) + 600 },
        ecPrivateKeyPem
      );
      const syncRes = await mfWorker.dispatchFetch("https://trustflow-testnet.workers.dev/api/auth/privy-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken: payerJwt }),
      });
      assert.strictEqual(syncRes.status, 200);
      const syncBody = (await syncRes.json()) as any;
      assert.ok(syncBody.token.startsWith("tf-sess-"));
      assert.strictEqual(syncBody.user.stellarAddress, payerAddr);

      // 4. SEP-53 challenge & Ed25519 signature verification inside workerd
      const chRes = await mfWorker.dispatchFetch(
        "https://trustflow-testnet.workers.dev/api/auth/wallets/external/challenge",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${syncBody.token}`,
          },
          body: JSON.stringify({ address: extKp.publicKey(), provider: "freighter" }),
        }
      );
      assert.strictEqual(chRes.status, 200);
      const chBody = (await chRes.json()) as any;
      const sig = Buffer.from(extKp.signMessage(chBody.message)).toString("base64");

      const verRes = await mfWorker.dispatchFetch(
        "https://trustflow-testnet.workers.dev/api/auth/wallets/external/verify",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${syncBody.token}`,
          },
          body: JSON.stringify({
            challengeId: chBody.challengeId,
            address: extKp.publicKey(),
            signature: sig,
          }),
        }
      );
      assert.strictEqual(verRes.status, 200);
      const verBody = (await verRes.json()) as any;
      assert.strictEqual(verBody.user.wallets.length, 2);

      // 5. Agreements CRUD + Counterparty acceptance + Phase 3 escrow guard inside workerd
      const createAgrRes = await mfWorker.dispatchFetch("https://trustflow-testnet.workers.dev/api/agreements", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${syncBody.token}`,
        },
        body: JSON.stringify({
          transactionType: "WORK",
          terms: {
            title: "Workerd E2E Agreement",
            description: "Design landing page",
            amount: "500.00",
            asset: "USDC",
            payer: payerAddr,
            recipient: recipientAddr,
            approver: approverAddr,
            deliverables: ["Figma file"],
            condition: "Approver signs off",
            deadline: new Date(Date.now() + 86_400_000).toISOString(),
            cancellationTerms: "Mutual cancel",
            version: 1,
          },
        }),
      });
      assert.strictEqual(createAgrRes.status, 201);
      const agr = (await createAgrRes.json()) as any;

      const recJwt = signEs256Jwt(
        { iss: "privy.io", sub: recipientSub, aud: appId, exp: Math.floor(Date.now() / 1000) + 600 },
        ecPrivateKeyPem
      );
      const recSync = await mfWorker.dispatchFetch("https://trustflow-testnet.workers.dev/api/auth/privy-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken: recJwt }),
      });
      const recBody = (await recSync.json()) as any;

      const acceptRes = await mfWorker.dispatchFetch(
        `https://trustflow-testnet.workers.dev/api/agreements/${agr.id}/accept`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${recBody.token}`,
          },
          body: JSON.stringify({
            role: "RECIPIENT",
            canonicalHash: agr.canonicalHash,
            expectedVersion: agr.version,
          }),
        }
      );
      assert.strictEqual(acceptRes.status, 200);
      assert.strictEqual(((await acceptRes.json()) as any).status, "READY_FOR_FUNDING");

      const escrowRes = await mfWorker.dispatchFetch("https://trustflow-testnet.workers.dev/api/escrow/prepare", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${syncBody.token}`,
        },
        body: JSON.stringify({}),
      });
      assert.strictEqual(escrowRes.status, 501);
      assert.strictEqual(((await escrowRes.json()) as any).code, "PHASE_2_REQUIRED");

      // 6. AI draft deterministic fallback inside workerd
      const aiRes = await mfWorker.dispatchFetch("https://trustflow-testnet.workers.dev/api/ai/draft", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${syncBody.token}`,
        },
        body: JSON.stringify({
          prompt: "Pay 500 USDC for responsive marketing website design in 7 days",
          transactionType: "WORK",
          userRole: "PAYER",
        }),
      });
      assert.strictEqual(aiRes.status, 200);
      assert.strictEqual(((await aiRes.json()) as any).result, "DRAFT_READY");
    } finally {
      await mfWorker.dispose();
    }
  });

  it("wrangler.jsonc: keeps Dashboard vars safe with no empty-string placeholders, no secrets, and exact D1 database_id", () => {
    const raw = fs.readFileSync(path.resolve(process.cwd(), "wrangler.jsonc"), "utf-8");
    const stripped = raw.replace(/^\s*\/\/.*$/gm, "");
    const config = JSON.parse(stripped) as {
      keep_vars?: boolean;
      vars?: Record<string, unknown>;
      d1_databases?: Array<{ binding?: string; database_id?: string }>;
    };

    assert.strictEqual(config.keep_vars, true);
    assert.strictEqual(config.d1_databases?.[0]?.database_id, "5f4c75a7-eb84-4ae3-a5bb-92350238573c");

    const vars = config.vars || {};
    assert.strictEqual("PRIVY_APP_ID" in vars, false, "PRIVY_APP_ID must not overwrite Dashboard var");
    for (const [k, v] of Object.entries(vars)) {
      assert.notStrictEqual(String(v).trim(), "", `wrangler.jsonc vars.${k} must not be empty string`);
    }

    for (const secretName of ["PRIVY_APP_SECRET", "GEMINI_API_KEY", "PRIVY_VERIFICATION_KEY"]) {
      assert.strictEqual(raw.includes(secretName), false, `${secretName} must not appear in wrangler.jsonc`);
    }
  });

  it("Worker isolate handler cache reuses JWKS across requests and isolates different env configs", async () => {
    const appId = "cm-jwks-cache-app";
    const appSecret = "jwks-secret";
    const privySub = "did:privy:jwks-user";
    const walletAddr = Keypair.random().publicKey();
    const publicJwk = crypto.createPublicKey(ecPublicKeyPem).export({ format: "jwk" }) as Record<string, unknown>;
    const jwksPayload = { keys: [{ ...publicJwk, kid: "privy-test-key", alg: "ES256", use: "sig" }] };

    let jwksFetchCount = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u === `https://auth.privy.io/api/v1/apps/${encodeURIComponent(appId)}/jwks.json`) {
        jwksFetchCount += 1;
        return new Response(JSON.stringify(jwksPayload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u === `https://api.privy.io/v1/users/${privySub}`) {
        return new Response(
          JSON.stringify({
            id: privySub,
            linked_accounts: [makePrivyApiWallet(walletAddr, { id: "pw-jwks-1" })],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.startsWith("https://horizon-testnet.stellar.org/accounts/")) {
        return new Response("{}", { status: 404 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    try {
      const baseEnv = {
        DB: db,
        NODE_ENV: "production",
        PRIVY_APP_ID: appId,
        PRIVY_APP_SECRET: appSecret,
        APP_ORIGIN: "https://trustflow-testnet.workers.dev",
        TRUSTED_ORIGINS: "https://trustflow-testnet.workers.dev",
      };

      const jwt = signEs256Jwt(
        { iss: "privy.io", sub: privySub, aud: appId, exp: Math.floor(Date.now() / 1000) + 600 },
        ecPrivateKeyPem
      );

      const res1 = await workerEntry.fetch(
        new Request("https://trustflow-testnet.workers.dev/api/auth/privy-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessToken: jwt }),
        }),
        baseEnv
      );
      assert.strictEqual(res1.status, 200);
      const body1 = (await res1.json()) as any;

      const res2 = await workerEntry.fetch(
        new Request("https://trustflow-testnet.workers.dev/api/auth/privy-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessToken: jwt }),
        }),
        { ...baseEnv }
      );
      assert.strictEqual(res2.status, 200);
      assert.strictEqual(jwksFetchCount, 1, "JWKS must be cached across requests in the same isolate");

      // Changing APP_ORIGIN must create a separate handler without leaking previous origin config
      const chOtherOrigin = await workerEntry.fetch(
        new Request("https://other.trustflow.test/api/auth/wallets/external/challenge", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${body1.token}`,
          },
          body: JSON.stringify({ address: Keypair.random().publicKey(), provider: "freighter" }),
        }),
        {
          ...baseEnv,
          APP_ORIGIN: "https://other.trustflow.test",
          TRUSTED_ORIGINS: "https://other.trustflow.test",
        }
      );
      assert.strictEqual(chOtherOrigin.status, 200);
      const chOtherBody = (await chOtherOrigin.json()) as any;
      assert.strictEqual(chOtherBody.domain, "other.trustflow.test");

      // Changing PRIVY_APP_ID must reject token issued for previous appId
      const wrongAppRes = await workerEntry.fetch(
        new Request("https://trustflow-testnet.workers.dev/api/auth/privy-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessToken: jwt }),
        }),
        {
          ...baseEnv,
          PRIVY_APP_ID: "different-privy-app",
          PRIVY_VERIFICATION_KEY: ecPublicKeyPem,
        }
      );
      assert.strictEqual(wrongAppRes.status, 401);
      assert.strictEqual(((await wrongAppRes.json()) as any).code, "INVALID_AUDIENCE");
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("D1AiRateLimiter enforces AI rate limits across worker.fetch and separate Worker isolates sharing DB", async () => {
    const authRepo = new D1AuthRepository(db);
    const nowIso = new Date().toISOString();
    const { user } = await authRepo.upsertPrivyUser({
      privySub: "did:privy:rate-limit-user",
      stellarAddress: Keypair.random().publicKey(),
      email: "rl@example.com",
      displayName: "Rate Limit User",
      nowIso,
    });
    const sessionToken = "tf-sess-rate-limit-test";
    await authRepo.saveSession({
      token: sessionToken,
      userId: user.id,
      provider: "privy",
      isSandbox: false,
      createdAt: nowIso,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });

    const workerEnv = {
      DB: db,
      NODE_ENV: "production",
      APP_ORIGIN: "https://trustflow-testnet.workers.dev",
      TRUSTED_ORIGINS: "https://trustflow-testnet.workers.dev",
      AI_RATE_LIMIT_MAX: "2",
      AI_RATE_LIMIT_WINDOW_MS: "60000",
    };

    const makeDraftReq = () =>
      new Request("https://trustflow-testnet.workers.dev/api/ai/draft", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          prompt: "Pay 300 USDC for logo design deliverables in 5 days",
          transactionType: "WORK",
          userRole: "PAYER",
        }),
      });

    // Request 1 via isolate 1 (workerEntry)
    const r1 = await workerEntry.fetch(makeDraftReq(), workerEnv);
    assert.strictEqual(r1.status, 200);

    // Request 2 via independent isolate handler sharing the same D1 DB
    const isolateB = createWorkerApiHandler({ env: workerEnv });
    const r2 = await isolateB.handleApiRequest(makeDraftReq());
    assert.strictEqual(r2.status, 200);

    // Request 3 across yet another isolate sharing DB must hit 429 AI_RATE_LIMITED
    const isolateC = createWorkerApiHandler({ env: workerEnv });
    const r3 = await isolateC.handleApiRequest(makeDraftReq());
    assert.strictEqual(r3.status, 429);
    assert.strictEqual(((await r3.json()) as any).code, "AI_RATE_LIMITED");
  });

  it("D1AgreementRepository.update prevents same-millisecond activity row leaks under concurrent updates", async () => {
    const authRepo = new D1AuthRepository(db);
    const agreementRepo = new D1AgreementRepository(db);
    const agreementService = new AgreementService(agreementRepo, authRepo);
    const nowIso = new Date().toISOString();

    const payerAddr = Keypair.random().publicKey();
    const recipientAddr = Keypair.random().publicKey();
    const approverAddr = Keypair.random().publicKey();

    const { user: payer } = await authRepo.upsertPrivyUser({
      privySub: "did:privy:same-ms-payer",
      stellarAddress: payerAddr,
      email: "payer-ms@example.com",
      displayName: "Payer MS",
      nowIso,
    });

    const created = await agreementService.createAgreement(payer, {
      transactionType: "WORK",
      terms: {
        title: "Same-ms Race Test",
        description: "Verify update token fencing",
        amount: "100.00",
        asset: "USDC",
        payer: payerAddr,
        recipient: recipientAddr,
        approver: approverAddr,
        deliverables: ["Deliverable 1"],
        condition: "Payer approves",
        deadline: new Date(Date.now() + 86_400_000).toISOString(),
        cancellationTerms: "Mutual cancel",
        contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
        domain: "trustflow-testnet.workers.dev",
        network: "testnet",
        version: 1,
      },
    });

    const origToIso = Date.prototype.toISOString;
    const fixedIso = "2026-11-24T12:00:00.000Z";
    Date.prototype.toISOString = () => fixedIso;
    try {
      const results = await Promise.allSettled([
        agreementRepo.update(created.id, 1, (curr) => ({
          ...curr,
          version: 2,
          status: "READY_FOR_FUNDING",
          recipientAccepted: true,
          activity: [
            ...curr.activity,
            {
              id: "act-race-1",
              agreementId: curr.id,
              timestamp: fixedIso,
              actor: recipientAddr,
              actorRole: "RECIPIENT",
              type: "ACCEPTED",
              title: "Accepted 1",
              description: "Race winner or loser 1",
            },
          ],
        })),
        agreementRepo.update(created.id, 1, (curr) => ({
          ...curr,
          version: 2,
          status: "CANCELLED",
          activity: [
            ...curr.activity,
            {
              id: "act-race-2",
              agreementId: curr.id,
              timestamp: fixedIso,
              actor: payerAddr,
              actorRole: "PAYER",
              type: "CANCELLED",
              title: "Cancelled 2",
              description: "Race winner or loser 2",
            },
          ],
        })),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
      assert.strictEqual(fulfilled.length, 1, "Exactly one concurrent update must succeed");
      assert.strictEqual(rejected.length, 1, "Exactly one concurrent update must fail with conflict");
      assert.ok(rejected[0].reason instanceof AppError && rejected[0].reason.code === "VERSION_CONFLICT");
    } finally {
      Date.prototype.toISOString = origToIso;
    }

    const reloaded = await agreementRepo.findById(created.id);
    assert.strictEqual(reloaded?.version, 2);
    assert.strictEqual(
      reloaded?.activity.length,
      2,
      "Losing concurrent same-ms batch must not insert duplicate or orphan activity rows"
    );
  });

  it("AuthService: stale operationId cannot overwrite superseding provisioning record and post-create 502 releases lease", async () => {
    const appId = "cm-stale-op-app";
    const appSecret = "stale-secret";
    const privySub = "did:privy:stale-op-sub";
    const walletAddr = Keypair.random().publicKey();

    let releaseOp1Post!: () => void;
    const op1PostBlocked = new Promise<void>((resolve) => {
      releaseOp1Post = resolve;
    });
    let op1PostStartedResolve!: () => void;
    const op1PostStarted = new Promise<void>((resolve) => {
      op1PostStartedResolve = resolve;
    });

    const handler1 = createWorkerApiHandler({
      env: {
        DB: db,
        PRIVY_APP_ID: appId,
        PRIVY_APP_SECRET: appSecret,
        PRIVY_VERIFICATION_KEY: ecPublicKeyPem,
        APP_ORIGIN: "https://trustflow-testnet.workers.dev",
        TRUSTED_ORIGINS: "https://trustflow-testnet.workers.dev",
      },
      fetchFn: async (url, init) => {
        const u = String(url);
        const method = (init?.method || "GET").toUpperCase();
        if (u === `https://api.privy.io/v1/users/${privySub}`) {
          return new Response(
            JSON.stringify({
              id: privySub,
              linked_accounts: op1VerifiedAfterPost
                ? [makePrivyApiWallet(walletAddr, { id: "pw-stale-1" })]
                : [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (u.startsWith("https://api.privy.io/v1/wallets") && method === "GET") {
          return new Response(JSON.stringify({ data: [], next_cursor: null }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (u === "https://api.privy.io/v1/wallets" && method === "POST") {
          op1PostStartedResolve();
          await op1PostBlocked;
          op1VerifiedAfterPost = true;
          return new Response(
            JSON.stringify({
              id: "pw-stale-1",
              address: walletAddr,
              chain_type: "stellar",
              owner_id: privySub,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response("{}", { status: 404 });
      },
    });
    let op1VerifiedAfterPost = false;

    const jwt = signEs256Jwt(
      { iss: "privy.io", sub: privySub, aud: appId, exp: Math.floor(Date.now() / 1000) + 600 },
      ecPrivateKeyPem
    );

    const op1Promise = handler1.authService.authenticateWithPrivy({ accessToken: jwt });
    await op1PostStarted;

    const recordOp1 = await handler1.authRepo.getProvisioningRecord(privySub);
    assert.strictEqual(recordOp1?.status, "submitted");
    const op1Id = recordOp1!.operationId;

    // Simulate op1's lease expiring and op2 acquiring the intent
    await db
      .prepare("UPDATE privy_provisioning SET lease_expires_at = ?1 WHERE privy_sub = ?2")
      .bind(new Date(Date.now() - 5000).toISOString(), privySub)
      .run();

    const op2Acq = await handler1.authRepo.acquireProvisioningIntent!({
      privySub,
      operationId: "op-superseding-2",
      idempotencyKey: recordOp1!.idempotencyKey,
      idempotencyCreatedAt: recordOp1!.idempotencyCreatedAt,
      idempotencyCutoffIso: new Date(Date.now() - 60_000).toISOString(),
      externalId: recordOp1!.externalId,
      nowIso: new Date().toISOString(),
      leaseExpiresAt: new Date(Date.now() + 30_000).toISOString(),
      maxAttempts: 5,
    });
    assert.strictEqual(op2Acq.acquired, true);
    assert.strictEqual(op2Acq.record.operationId, "op-superseding-2");

    // Let op1 complete its POST + verification and call markProvisioningCompleted(..., op1Id)
    releaseOp1Post();
    const op1Synced = await op1Promise;
    assert.strictEqual(op1Synced.user.stellarAddress, walletAddr);

    // Confirm stale op1 did NOT overwrite superseding op-superseding-2!
    const recordAfterOp1 = await handler1.authRepo.getProvisioningRecord(privySub);
    assert.notStrictEqual(recordAfterOp1?.operationId, op1Id);
    assert.strictEqual(recordAfterOp1?.operationId, "op-superseding-2");
    assert.strictEqual(recordAfterOp1?.status, "pending");

    // Also test post-create verification 502 error transitions submitted -> ambiguous with null lease
    const verifyFailSub = "did:privy:post-create-502-sub";
    const verifyFailAddr = Keypair.random().publicKey();
    let postDone = false;
    const handlerVerifyFail = createWorkerApiHandler({
      env: {
        DB: db,
        PRIVY_APP_ID: appId,
        PRIVY_APP_SECRET: appSecret,
        PRIVY_VERIFICATION_KEY: ecPublicKeyPem,
        APP_ORIGIN: "https://trustflow-testnet.workers.dev",
        TRUSTED_ORIGINS: "https://trustflow-testnet.workers.dev",
      },
      fetchFn: async (url, init) => {
        const u = String(url);
        const method = (init?.method || "GET").toUpperCase();
        if (u === `https://api.privy.io/v1/users/${verifyFailSub}`) {
          if (postDone) {
            return new Response(JSON.stringify({ error: "Privy 502 after create" }), { status: 502 });
          }
          return new Response(JSON.stringify({ id: verifyFailSub, linked_accounts: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (u.startsWith("https://api.privy.io/v1/wallets") && method === "GET") {
          return new Response(JSON.stringify({ data: [], next_cursor: null }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (u === "https://api.privy.io/v1/wallets" && method === "POST") {
          postDone = true;
          return new Response(
            JSON.stringify({
              id: "pw-vf-1",
              address: verifyFailAddr,
              chain_type: "stellar",
              owner_id: verifyFailSub,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response("{}", { status: 404 });
      },
    });
    const vfJwt = signEs256Jwt(
      { iss: "privy.io", sub: verifyFailSub, aud: appId, exp: Math.floor(Date.now() / 1000) + 600 },
      ecPrivateKeyPem
    );
    await assert.rejects(() => handlerVerifyFail.authService.authenticateWithPrivy({ accessToken: vfJwt }));
    const vfProv = await handlerVerifyFail.authRepo.getProvisioningRecord(verifyFailSub);
    assert.strictEqual(vfProv?.status, "ambiguous");
    assert.strictEqual(vfProv?.leaseExpiresAt, null);
  });

  it("D1 contention: concurrent consumeChallengeAndLinkWallet and unlink vs createForUserActiveWallet preserve invariants", async () => {
    const authRepo = new D1AuthRepository(db);
    const agreementRepo = new D1AgreementRepository(db);
    const agreementService = new AgreementService(agreementRepo, authRepo);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 60_000).toISOString();

    const { user: u1 } = await authRepo.upsertPrivyUser({
      privySub: "did:privy:race-u1",
      stellarAddress: Keypair.random().publicKey(),
      email: "u1@example.com",
      displayName: "U1",
      nowIso,
    });
    const { user: u2 } = await authRepo.upsertPrivyUser({
      privySub: "did:privy:race-u2",
      stellarAddress: Keypair.random().publicKey(),
      email: "u2@example.com",
      displayName: "U2",
      nowIso,
    });

    const sharedExtAddr = Keypair.random().publicKey();
    await authRepo.saveWalletChallenge({
      id: "wch-race-u1",
      userId: u1.id,
      address: sharedExtAddr,
      provider: "freighter",
      network: "testnet",
      domain: "trustflow-testnet.workers.dev",
      nonce: "nr1",
      message: `Domain: trustflow-testnet.workers.dev\nAccount: ${sharedExtAddr}`,
      createdAt: nowIso,
      expiresAt,
      consumedAt: null,
    });
    await authRepo.saveWalletChallenge({
      id: "wch-race-u2",
      userId: u2.id,
      address: sharedExtAddr,
      provider: "freighter",
      network: "testnet",
      domain: "trustflow-testnet.workers.dev",
      nonce: "nr2",
      message: `Domain: trustflow-testnet.workers.dev\nAccount: ${sharedExtAddr}`,
      createdAt: nowIso,
      expiresAt,
      consumedAt: null,
    });

    const linkResults = await Promise.allSettled([
      authRepo.consumeChallengeAndLinkWallet({
        challengeId: "wch-race-u1",
        userId: u1.id,
        address: sharedExtAddr,
        nowIso,
        consumeToken: "ct-race-1",
        walletId: "wal-race-1",
        verifyFn: () => {},
      }),
      authRepo.consumeChallengeAndLinkWallet({
        challengeId: "wch-race-u2",
        userId: u2.id,
        address: sharedExtAddr,
        nowIso,
        consumeToken: "ct-race-2",
        walletId: "wal-race-2",
        verifyFn: () => {},
      }),
    ]);

    const linkSuccesses = linkResults.filter((r) => r.status === "fulfilled");
    const linkFailures = linkResults.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    assert.strictEqual(linkSuccesses.length, 1);
    assert.strictEqual(linkFailures.length, 1);
    assert.ok(
      linkFailures[0].reason instanceof AppError && linkFailures[0].reason.code === "WALLET_ALREADY_LINKED"
    );

    const winnerUser =
      linkResults[0].status === "fulfilled" ? linkResults[0].value.user : (linkResults[1] as any).value.user;
    const winnerWallet =
      linkResults[0].status === "fulfilled"
        ? linkResults[0].value.linkedWallet
        : (linkResults[1] as any).value.linkedWallet;
    const loserChallengeId = linkResults[0].status === "rejected" ? "wch-race-u1" : "wch-race-u2";
    const loserChallenge = await authRepo.findWalletChallenge(loserChallengeId);
    assert.strictEqual(
      loserChallenge?.consumedAt,
      null,
      "SQL constraint rollback must leave losing challenge unconsumed"
    );

    // Concurrent unlinkExternalWalletIfUnused vs createForUserActiveWallet
    const [unlinkRes, createRes] = await Promise.allSettled([
      authRepo.unlinkExternalWalletIfUnused({
        userId: winnerUser.id,
        walletId: winnerWallet.id,
        nowIso,
      }),
      agreementService.createAgreement(winnerUser, {
        transactionType: "WORK",
        terms: {
          title: "Unlink vs Create Race",
          description: "Race invariant check",
          amount: "50.00",
          asset: "USDC",
          payer: sharedExtAddr,
          recipient: Keypair.random().publicKey(),
          approver: Keypair.random().publicKey(),
          deliverables: ["Item"],
          condition: "Approved",
          deadline: new Date(Date.now() + 86_400_000).toISOString(),
          cancellationTerms: "Mutual",
          contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
          domain: "trustflow-testnet.workers.dev",
          network: "testnet",
          version: 1,
        },
      }),
    ]);

    // They must never BOTH succeed simultaneously (would leave an active agreement tied to an unlinked wallet)
    assert.notStrictEqual(
      unlinkRes.status === "fulfilled" && createRes.status === "fulfilled",
      true,
      "Unlink and active-wallet agreement creation must be mutually exclusive"
    );
    assert.ok(
      unlinkRes.status === "fulfilled" || createRes.status === "fulfilled",
      "At least one of concurrent unlink or create must succeed"
    );
  });
});
