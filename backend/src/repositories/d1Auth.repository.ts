import crypto from "crypto";
import {
  AppError,
  AuthProvider,
  ProvisioningRecord,
  ProvisioningStatus,
  SessionRecord,
  UserRecord,
  UserWalletRecord,
  WalletChallengeRecord,
  WalletCustody,
  WalletVerificationMethod,
} from "../types/backend.types.js";
import {
  AcquireProvisioningIntentParams,
  AcquireProvisioningIntentResult,
  AuthRepository,
  ConsumeAndLinkExternalWalletParams,
  ConsumeWalletChallengeParams,
  LinkExternalWalletParams,
  normalizeUserWallets,
  TransitionProvisioningRecordParams,
  UnlinkExternalWalletParams,
  UpsertPrivyUserParams,
  UpsertPrivyUserResult,
} from "./auth.repository.js";
import { D1Database, getD1ErrorMessage, isSqliteConstraintError } from "./d1Types.js";

interface UserRow {
  id: string;
  email: string | null;
  display_name: string;
  avatar: string;
  provider: AuthProvider;
  auth_verified: number;
  provider_subject: string | null;
  stellar_address: string | null;
  wallet_custody: WalletCustody;
  primary_wallet_address: string | null;
  is_sandbox: number;
  created_at: string;
  last_login_at: string;
}

interface UserWalletRow {
  id: string;
  user_id: string;
  address: string;
  custody: WalletCustody;
  provider: string;
  privy_wallet_id: string | null;
  verification_method: WalletVerificationMethod;
  verified_at: string;
  linked_at: string;
  unlinked_at: string | null;
  status: "active" | "unlinked";
  is_primary: number;
  sort_order: number;
}

interface ProvisioningRow {
  privy_sub: string;
  status: ProvisioningStatus;
  operation_id: string;
  idempotency_key: string;
  idempotency_created_at: string;
  external_id: string;
  wallet_id: string | null;
  stellar_address: string | null;
  attempts: number;
  lease_expires_at: string | null;
  created_at: string;
  updated_at: string;
  last_attempt_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
}

interface WalletChallengeRow {
  id: string;
  user_id: string;
  address: string;
  provider: string;
  network: "testnet";
  domain: string;
  nonce: string;
  message: string;
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
  consume_token: string | null;
}

interface SessionRow {
  token: string;
  user_id: string;
  provider: AuthProvider;
  is_sandbox: number;
  created_at: string;
  expires_at: string;
}

function mapWalletRow(row: UserWalletRow): UserWalletRecord {
  return {
    id: row.id,
    address: row.address,
    custody: row.custody,
    provider: row.provider,
    privyWalletId: row.privy_wallet_id,
    verificationMethod: row.verification_method,
    verifiedAt: row.verified_at,
    linkedAt: row.linked_at,
    unlinkedAt: row.unlinked_at,
    status: row.status,
    isPrimary: Boolean(row.is_primary),
  };
}

function mapUserRow(row: UserRow, walletRows: UserWalletRow[]): UserRecord {
  const wallets = walletRows.map(mapWalletRow);
  return normalizeUserWallets({
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    avatar: row.avatar,
    provider: row.provider,
    authVerified: Boolean(row.auth_verified),
    providerSubject: row.provider_subject ?? undefined,
    stellarAddress: row.stellar_address,
    walletCustody: row.wallet_custody,
    ...(wallets.length > 0 ? { wallets } : {}),
    primaryWalletAddress: row.primary_wallet_address,
    isSandbox: Boolean(row.is_sandbox),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  });
}

function mapProvisioningRow(row: ProvisioningRow): ProvisioningRecord {
  return {
    privySub: row.privy_sub,
    status: row.status,
    operationId: row.operation_id,
    idempotencyKey: row.idempotency_key,
    idempotencyCreatedAt: row.idempotency_created_at,
    externalId: row.external_id,
    walletId: row.wallet_id,
    stellarAddress: row.stellar_address,
    attempts: Number(row.attempts),
    leaseExpiresAt: row.lease_expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastAttemptAt: row.last_attempt_at,
    lastErrorCode: row.last_error_code,
    lastErrorMessage: row.last_error_message,
  };
}

function mapChallengeRow(row: WalletChallengeRow): WalletChallengeRecord {
  return {
    id: row.id,
    userId: row.user_id,
    address: row.address,
    provider: row.provider,
    network: row.network,
    domain: row.domain,
    nonce: row.nonce,
    message: row.message,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
    consumeToken: row.consume_token,
  };
}

function mapSessionRow(row: SessionRow): SessionRecord {
  return {
    token: row.token,
    userId: row.user_id,
    provider: row.provider,
    isSandbox: Boolean(row.is_sandbox),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export class D1AuthRepository implements AuthRepository {
  constructor(private readonly db: D1Database) {}

  private async hydrateUser(userRow: UserRow | null): Promise<UserRecord | null> {
    if (!userRow) return null;
    const walletsRes = await this.db
      .prepare(
        "SELECT * FROM user_wallets WHERE user_id = ?1 ORDER BY sort_order ASC, linked_at ASC"
      )
      .bind(userRow.id)
      .all<UserWalletRow>();
    return mapUserRow(userRow, walletsRes.results || []);
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM users WHERE id = ?1 LIMIT 1")
      .bind(id)
      .first<UserRow>();
    return this.hydrateUser(row);
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    const row = await this.db
      .prepare("SELECT * FROM users WHERE LOWER(email) = ?1 LIMIT 1")
      .bind(normalized)
      .first<UserRow>();
    return this.hydrateUser(row);
  }

  async findUserByProviderSubject(
    provider: UserRecord["provider"],
    subject: string
  ): Promise<UserRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM users WHERE provider = ?1 AND provider_subject = ?2 LIMIT 1")
      .bind(provider, subject)
      .first<UserRow>();
    return this.hydrateUser(row);
  }

  async findUserByWalletAddress(address: string): Promise<UserRecord | null> {
    const byWallet = await this.db
      .prepare(
        `SELECT u.* FROM users u
         INNER JOIN user_wallets uw ON uw.user_id = u.id
         WHERE uw.address = ?1 AND uw.status = 'active'
         LIMIT 1`
      )
      .bind(address)
      .first<UserRow>();
    if (byWallet) {
      return this.hydrateUser(byWallet);
    }

    const legacyFallback = await this.db
      .prepare(
        "SELECT * FROM users WHERE stellar_address = ?1 AND wallet_custody != 'none' LIMIT 1"
      )
      .bind(address)
      .first<UserRow>();
    if (!legacyFallback) return null;
    const hydrated = await this.hydrateUser(legacyFallback);
    if (!hydrated) return null;
    const hasActive = (hydrated.wallets || []).some(
      (w) => w.status === "active" && w.address === address
    );
    return hasActive ? hydrated : null;
  }

  private buildUpsertUserStatements(user: UserRecord) {
    const normalized = normalizeUserWallets(user);
    const stmts = [
      this.db
        .prepare(
          `INSERT INTO users (
            id, email, display_name, avatar, provider, auth_verified, provider_subject,
            stellar_address, wallet_custody, primary_wallet_address, is_sandbox, created_at, last_login_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
          ON CONFLICT(id) DO UPDATE SET
            email = excluded.email,
            display_name = excluded.display_name,
            avatar = excluded.avatar,
            provider = excluded.provider,
            auth_verified = excluded.auth_verified,
            provider_subject = excluded.provider_subject,
            stellar_address = excluded.stellar_address,
            wallet_custody = excluded.wallet_custody,
            primary_wallet_address = excluded.primary_wallet_address,
            is_sandbox = excluded.is_sandbox,
            last_login_at = excluded.last_login_at`
        )
        .bind(
          normalized.id,
          normalized.email,
          normalized.displayName,
          normalized.avatar,
          normalized.provider,
          normalized.authVerified ? 1 : 0,
          normalized.providerSubject ?? null,
          normalized.stellarAddress,
          normalized.walletCustody,
          normalized.primaryWalletAddress ?? null,
          normalized.isSandbox ? 1 : 0,
          normalized.createdAt,
          normalized.lastLoginAt
        ),
    ];

    (normalized.wallets || []).forEach((w, idx) => {
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO user_wallets (
              id, user_id, address, custody, provider, privy_wallet_id, verification_method,
              verified_at, linked_at, unlinked_at, status, is_primary, sort_order
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
            ON CONFLICT(id) DO UPDATE SET
              address = excluded.address,
              custody = excluded.custody,
              provider = excluded.provider,
              privy_wallet_id = COALESCE(excluded.privy_wallet_id, user_wallets.privy_wallet_id),
              verification_method = excluded.verification_method,
              verified_at = excluded.verified_at,
              unlinked_at = excluded.unlinked_at,
              status = excluded.status,
              is_primary = excluded.is_primary,
              sort_order = excluded.sort_order`
          )
          .bind(
            w.id,
            normalized.id,
            w.address,
            w.custody,
            w.provider,
            w.privyWalletId ?? null,
            w.verificationMethod,
            w.verifiedAt,
            w.linkedAt,
            w.unlinkedAt ?? null,
            w.status,
            w.isPrimary ? 1 : 0,
            idx
          )
      );
    });

    return { normalized, stmts };
  }

  async saveUser(user: UserRecord): Promise<UserRecord> {
    const { normalized, stmts } = this.buildUpsertUserStatements(user);
    try {
      await this.db.batch(stmts);
    } catch (err) {
      if (isSqliteConstraintError(err)) {
        const msg = getD1ErrorMessage(err);
        if (msg.includes("ux_active_wallet_address") || msg.includes("user_wallets.address")) {
          throw new AppError(
            409,
            "WALLET_ALREADY_LINKED",
            "This Stellar wallet address is already linked to another user account."
          );
        }
      }
      throw err;
    }
    return structuredClone(normalized);
  }

  async upsertPrivyUser(params: UpsertPrivyUserParams): Promise<UpsertPrivyUserResult> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const existingBySub = await this.findUserByProviderSubject("privy", params.privySub);
      const existingWalletOwner = await this.findUserByWalletAddress(params.stellarAddress);

      if (existingWalletOwner && existingWalletOwner.id !== existingBySub?.id) {
        throw new AppError(
          409,
          "WALLET_ALREADY_LINKED",
          "This Stellar wallet address is already linked to another user account."
        );
      }

      if (!existingBySub) {
        const userId = `usr-${crypto.randomUUID()}`;
        const embeddedWalletRecord: UserWalletRecord = {
          id: `wal-privy-${userId}`,
          address: params.stellarAddress,
          custody: "privy_embedded",
          provider: "privy",
          privyWalletId: params.privyWalletId ?? null,
          verificationMethod: "privy_embedded",
          verifiedAt: params.nowIso,
          linkedAt: params.nowIso,
          unlinkedAt: null,
          status: "active",
          isPrimary: true,
        };

        const candidate = normalizeUserWallets({
          id: userId,
          email: params.email,
          displayName:
            params.displayName || (params.email ? params.email.split("@")[0] : "Privy User"),
          avatar: "🚀",
          provider: "privy",
          authVerified: true,
          providerSubject: params.privySub,
          stellarAddress: params.stellarAddress,
          walletCustody: "privy_embedded",
          wallets: [embeddedWalletRecord],
          primaryWalletAddress: params.stellarAddress,
          isSandbox: false,
          createdAt: params.nowIso,
          lastLoginAt: params.nowIso,
        });

        const { stmts } = this.buildUpsertUserStatements(candidate);
        try {
          await this.db.batch(stmts);
          return { user: candidate, isNewUser: true };
        } catch (err) {
          if (isSqliteConstraintError(err)) {
            // Check whether a wallet owner claimed the address concurrently
            const walletOwnerAfter = await this.findUserByWalletAddress(params.stellarAddress);
            const subOwnerAfter = await this.findUserByProviderSubject("privy", params.privySub);
            if (walletOwnerAfter && walletOwnerAfter.id !== subOwnerAfter?.id) {
              throw new AppError(
                409,
                "WALLET_ALREADY_LINKED",
                "This Stellar wallet address is already linked to another user account."
              );
            }
            if (subOwnerAfter && attempt === 0) {
              // Concurrent request for the same privySub won creation first -> retry as existing user
              continue;
            }
            throw new AppError(
              409,
              "WALLET_ALREADY_LINKED",
              "This Stellar wallet address is already linked to another user account."
            );
          }
          throw err;
        }
      }

      if (existingBySub.isSandbox) {
        throw new AppError(
          403,
          "SANDBOX_ACCOUNT_CONFLICT",
          "Sandbox accounts cannot be bound to a Privy identity."
        );
      }

      const existingEmbedded = (existingBySub.wallets || []).find(
        (w) => w.status === "active" && w.custody === "privy_embedded"
      );
      const boundAddress = existingEmbedded?.address || existingBySub.stellarAddress;

      if (boundAddress && boundAddress !== params.stellarAddress) {
        throw new AppError(
          409,
          "WALLET_IMMUTABLE",
          "Account already has a bound Privy Stellar wallet address."
        );
      }

      const existingWallets = structuredClone(existingBySub.wallets || []);
      const targetAddress = boundAddress || params.stellarAddress;

      if (existingEmbedded) {
        const idx = existingWallets.findIndex((w) => w.id === existingEmbedded.id);
        if (idx !== -1) {
          existingWallets[idx] = {
            ...existingWallets[idx],
            privyWalletId: params.privyWalletId ?? existingWallets[idx].privyWalletId ?? null,
            isPrimary: true,
          };
        }
      } else {
        existingWallets.unshift({
          id: `wal-privy-${existingBySub.id}`,
          address: targetAddress,
          custody: "privy_embedded",
          provider: "privy",
          privyWalletId: params.privyWalletId ?? null,
          verificationMethod: "privy_embedded",
          verifiedAt: params.nowIso,
          linkedAt: params.nowIso,
          unlinkedAt: null,
          status: "active",
          isPrimary: true,
        });
      }

      const updatedUser = normalizeUserWallets({
        ...existingBySub,
        email: params.email ?? existingBySub.email,
        displayName: params.displayName || existingBySub.displayName,
        stellarAddress: targetAddress,
        walletCustody: "privy_embedded",
        wallets: existingWallets,
        primaryWalletAddress: targetAddress,
        lastLoginAt: params.nowIso,
      });

      const targetWallet =
        (updatedUser.wallets || []).find(
          (w) => w.status === "active" && w.custody === "privy_embedded"
        ) || (updatedUser.wallets || [])[0];

      const updateUserStmt = this.db
        .prepare(
          `UPDATE users
           SET email = ?1,
               display_name = ?2,
               stellar_address = ?3,
               wallet_custody = 'privy_embedded',
               primary_wallet_address = ?3,
               last_login_at = ?4
           WHERE id = ?5
             AND is_sandbox = 0
             AND (stellar_address IS NULL OR stellar_address = ?3)`
        )
        .bind(
          updatedUser.email,
          updatedUser.displayName,
          targetAddress,
          params.nowIso,
          updatedUser.id
        );

      const upsertWalletStmt = this.db
        .prepare(
          `INSERT INTO user_wallets (
            id, user_id, address, custody, provider, privy_wallet_id, verification_method,
            verified_at, linked_at, unlinked_at, status, is_primary, sort_order
          ) VALUES (?1, ?2, ?3, 'privy_embedded', 'privy', ?4, 'privy_embedded', ?5, ?5, NULL, 'active', 1, 0)
          ON CONFLICT(id) DO UPDATE SET
            privy_wallet_id = COALESCE(excluded.privy_wallet_id, user_wallets.privy_wallet_id),
            is_primary = 1,
            status = 'active'`
        )
        .bind(
          targetWallet.id,
          updatedUser.id,
          targetAddress,
          targetWallet.privyWalletId ?? null,
          targetWallet.verifiedAt || params.nowIso
        );

      try {
        const results = await this.db.batch([updateUserStmt, upsertWalletStmt]);
        if ((results[0]?.meta?.changes ?? 0) === 0) {
          throw new AppError(
            409,
            "WALLET_IMMUTABLE",
            "Account already has a bound Privy Stellar wallet address."
          );
        }
        return { user: updatedUser, isNewUser: false };
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (isSqliteConstraintError(err)) {
          throw new AppError(
            409,
            "WALLET_ALREADY_LINKED",
            "This Stellar wallet address is already linked to another user account."
          );
        }
        throw err;
      }
    }

    throw new AppError(409, "PRIVY_UPSERT_CONFLICT", "Concurrent Privy user sync conflict; retry.");
  }

  async linkExternalWalletToUser(params: LinkExternalWalletParams): Promise<UserRecord> {
    const existing = await this.findUserById(params.userId);
    if (!existing) {
      throw new AppError(404, "USER_NOT_FOUND", "Authenticated user record no longer exists.");
    }
    if (existing.isSandbox) {
      throw new AppError(
        400,
        "SANDBOX_WALLET_LOCKED",
        "Development sandbox personas have fixed test addresses."
      );
    }

    const otherOwner = await this.findUserByWalletAddress(params.wallet.address);
    if (otherOwner) {
      throw new AppError(
        409,
        "WALLET_ALREADY_LINKED",
        otherOwner.id === params.userId
          ? "This Stellar wallet address is already linked to your account."
          : "This wallet address is already bound to another account."
      );
    }

    const hasPrimary = (existing.wallets || []).some((w) => w.status === "active" && w.isPrimary);
    const sortOrder = (existing.wallets || []).length;

    const insertWalletStmt = this.db
      .prepare(
        `INSERT INTO user_wallets (
          id, user_id, address, custody, provider, privy_wallet_id, verification_method,
          verified_at, linked_at, unlinked_at, status, is_primary, sort_order
        ) VALUES (?1, ?2, ?3, 'external_wallet', ?4, NULL, ?5, ?6, ?7, NULL, 'active', ?8, ?9)`
      )
      .bind(
        params.wallet.id,
        params.userId,
        params.wallet.address,
        params.wallet.provider,
        params.wallet.verificationMethod,
        params.wallet.verifiedAt,
        params.wallet.linkedAt,
        hasPrimary ? 0 : 1,
        sortOrder
      );

    const updateUserStmt = this.db
      .prepare(
        `UPDATE users
         SET primary_wallet_address = COALESCE(primary_wallet_address, ?1),
             stellar_address = COALESCE(stellar_address, ?1),
             wallet_custody = CASE WHEN wallet_custody = 'none' THEN 'external_wallet' ELSE wallet_custody END,
             last_login_at = ?2
         WHERE id = ?3 AND is_sandbox = 0`
      )
      .bind(params.wallet.address, params.nowIso, params.userId);

    try {
      await this.db.batch([insertWalletStmt, updateUserStmt]);
    } catch (err) {
      if (isSqliteConstraintError(err)) {
        throw new AppError(
          409,
          "WALLET_ALREADY_LINKED",
          "This wallet address is already bound to another account."
        );
      }
      throw err;
    }

    const updated = await this.findUserById(params.userId);
    if (!updated) {
      throw new AppError(404, "USER_NOT_FOUND", "Authenticated user record no longer exists.");
    }
    return updated;
  }

  async consumeChallengeAndLinkWallet(
    params: ConsumeAndLinkExternalWalletParams
  ): Promise<{ user: UserRecord; linkedWallet: UserWalletRecord }> {
    const existingChallenge = await this.findWalletChallenge(params.challengeId);
    if (!existingChallenge) {
      throw new AppError(404, "CHALLENGE_NOT_FOUND", "Wallet verification challenge was not found.");
    }
    if (existingChallenge.userId !== params.userId) {
      throw new AppError(
        403,
        "CHALLENGE_USER_MISMATCH",
        "This wallet verification challenge belongs to a different user."
      );
    }
    if (existingChallenge.address !== params.address) {
      throw new AppError(
        400,
        "CHALLENGE_ADDRESS_MISMATCH",
        "Submitted wallet address does not match the verification challenge."
      );
    }
    if (existingChallenge.consumedAt) {
      throw new AppError(
        409,
        "CHALLENGE_ALREADY_USED",
        "This wallet verification challenge has already been used. Request a new challenge."
      );
    }
    if (Date.parse(existingChallenge.expiresAt) <= Date.parse(params.nowIso)) {
      throw new AppError(
        401,
        "CHALLENGE_EXPIRED",
        "Wallet verification challenge has expired. Request a new challenge."
      );
    }

    // Verify SEP-53 signature & canonical domain BEFORE any write
    params.verifyFn(existingChallenge);

    // Pre-check global uniqueness before batch so conflict never consumes challenge
    const existingOwner = await this.findUserByWalletAddress(params.address);
    if (existingOwner) {
      throw new AppError(
        409,
        "WALLET_ALREADY_LINKED",
        existingOwner.id === params.userId
          ? "This Stellar wallet address is already linked to your account."
          : "This wallet address is already bound to another account."
      );
    }

    const consumeStmt = this.db
      .prepare(
        `UPDATE wallet_challenges
         SET consumed_at = ?1, consume_token = ?2
         WHERE id = ?3
           AND user_id = ?4
           AND address = ?5
           AND consumed_at IS NULL
           AND expires_at > ?1`
      )
      .bind(
        params.nowIso,
        params.consumeToken,
        params.challengeId,
        params.userId,
        params.address
      );

    const insertWalletStmt = this.db
      .prepare(
        `INSERT INTO user_wallets (
          id, user_id, address, custody, provider, privy_wallet_id, verification_method,
          verified_at, linked_at, unlinked_at, status, is_primary, sort_order
        )
        SELECT
          ?1,
          ?2,
          ?3,
          'external_wallet',
          wc.provider,
          NULL,
          'sep53',
          ?4,
          ?4,
          NULL,
          'active',
          CASE
            WHEN EXISTS (
              SELECT 1 FROM user_wallets uw
              WHERE uw.user_id = ?2 AND uw.status = 'active' AND uw.is_primary = 1
            ) THEN 0
            ELSE 1
          END,
          COALESCE(
            (SELECT MAX(sort_order) + 1 FROM user_wallets uw WHERE uw.user_id = ?2),
            0
          )
        FROM wallet_challenges wc
        WHERE wc.id = ?5
          AND wc.user_id = ?2
          AND wc.address = ?3
          AND wc.consume_token = ?6
          AND EXISTS (SELECT 1 FROM users u WHERE u.id = ?2 AND u.is_sandbox = 0)`
      )
      .bind(
        params.walletId,
        params.userId,
        params.address,
        params.nowIso,
        params.challengeId,
        params.consumeToken
      );

    const updateUserStmt = this.db
      .prepare(
        `UPDATE users
         SET primary_wallet_address = COALESCE(primary_wallet_address, ?1),
             stellar_address = COALESCE(stellar_address, ?1),
             wallet_custody = CASE WHEN wallet_custody = 'none' THEN 'external_wallet' ELSE wallet_custody END,
             last_login_at = ?2
         WHERE id = ?3
           AND is_sandbox = 0
           AND EXISTS (
             SELECT 1 FROM wallet_challenges wc
             WHERE wc.id = ?4 AND wc.consume_token = ?5
           )`
      )
      .bind(
        params.address,
        params.nowIso,
        params.userId,
        params.challengeId,
        params.consumeToken
      );

    let results;
    try {
      results = await this.db.batch([consumeStmt, insertWalletStmt, updateUserStmt]);
    } catch (err) {
      if (isSqliteConstraintError(err)) {
        // Batch rolled back automatically -> challenge stays unconsumed
        const ownerAfter = await this.findUserByWalletAddress(params.address);
        throw new AppError(
          409,
          "WALLET_ALREADY_LINKED",
          ownerAfter?.id === params.userId
            ? "This Stellar wallet address is already linked to your account."
            : "This wallet address is already bound to another account."
        );
      }
      throw err;
    }

    if ((results[0]?.meta?.changes ?? 0) === 0) {
      const refreshed = await this.findWalletChallenge(params.challengeId);
      if (!refreshed) {
        throw new AppError(404, "CHALLENGE_NOT_FOUND", "Wallet verification challenge was not found.");
      }
      if (refreshed.consumedAt) {
        throw new AppError(
          409,
          "CHALLENGE_ALREADY_USED",
          "This wallet verification challenge has already been used. Request a new challenge."
        );
      }
      throw new AppError(
        401,
        "CHALLENGE_EXPIRED",
        "Wallet verification challenge has expired. Request a new challenge."
      );
    }

    if ((results[1]?.meta?.changes ?? 0) === 0) {
      const userCheck = await this.findUserById(params.userId);
      if (!userCheck) {
        throw new AppError(404, "USER_NOT_FOUND", "Authenticated user record no longer exists.");
      }
      if (userCheck.isSandbox) {
        throw new AppError(
          400,
          "SANDBOX_WALLET_LOCKED",
          "Development sandbox personas have fixed test addresses."
        );
      }
      throw new AppError(409, "WALLET_LINK_CONFLICT", "Unable to link external wallet; please retry.");
    }

    const updatedUser = await this.findUserById(params.userId);
    if (!updatedUser) {
      throw new AppError(404, "USER_NOT_FOUND", "Authenticated user record no longer exists.");
    }
    const linkedWallet = (updatedUser.wallets || []).find((w) => w.id === params.walletId);
    if (!linkedWallet) {
      throw new AppError(500, "WALLET_LINK_MISSING", "Linked wallet was not persisted.");
    }

    return { user: updatedUser, linkedWallet };
  }

  async unlinkExternalWalletFromUser(
    params: UnlinkExternalWalletParams
  ): Promise<{ user: UserRecord; unlinkedWallet: UserWalletRecord }> {
    return this.runUnlinkQuery(params, false);
  }

  async unlinkExternalWalletIfUnused(
    params: UnlinkExternalWalletParams
  ): Promise<{ user: UserRecord; unlinkedWallet: UserWalletRecord }> {
    return this.runUnlinkQuery(params, true);
  }

  private async runUnlinkQuery(
    params: UnlinkExternalWalletParams,
    guardActiveAgreements: boolean
  ): Promise<{ user: UserRecord; unlinkedWallet: UserWalletRecord }> {
    const activeAgreementClause = guardActiveAgreements
      ? `AND NOT EXISTS (
          SELECT 1 FROM agreements a
          WHERE a.status NOT IN ('RELEASED', 'REFUNDED', 'CANCELLED')
            AND (
              a.payer_address = user_wallets.address
              OR a.recipient_address = user_wallets.address
              OR a.approver_address = user_wallets.address
            )
        )`
      : "";

    const updateRes = await this.db
      .prepare(
        `UPDATE user_wallets
         SET status = 'unlinked', unlinked_at = ?1, is_primary = 0
         WHERE id = ?2
           AND user_id = ?3
           AND status = 'active'
           AND custody != 'privy_embedded'
           AND EXISTS (SELECT 1 FROM users u WHERE u.id = ?3 AND u.is_sandbox = 0)
           ${activeAgreementClause}`
      )
      .bind(params.nowIso, params.walletId, params.userId)
      .run();

    if ((updateRes.meta?.changes ?? 0) === 0) {
      const user = await this.findUserById(params.userId);
      if (!user) {
        throw new AppError(404, "USER_NOT_FOUND", "Authenticated user record no longer exists.");
      }
      if (user.isSandbox) {
        throw new AppError(
          400,
          "SANDBOX_WALLET_LOCKED",
          "Development sandbox personas have fixed test addresses."
        );
      }
      const target = (user.wallets || []).find(
        (w) => w.id === params.walletId && w.status === "active"
      );
      if (!target) {
        throw new AppError(404, "WALLET_NOT_FOUND", "Active wallet record was not found on this account.");
      }
      if (target.custody === "privy_embedded") {
        throw new AppError(
          403,
          "EMBEDDED_WALLET_IMMUTABLE",
          "Privy embedded Stellar wallets cannot be unlinked or replaced."
        );
      }
      throw new AppError(
        409,
        "WALLET_IN_ACTIVE_AGREEMENT",
        "Cannot unlink a wallet referenced by an active agreement. Complete or cancel the agreement first."
      );
    }

    const freshUser = await this.findUserById(params.userId);
    if (!freshUser) {
      throw new AppError(404, "USER_NOT_FOUND", "Authenticated user record no longer exists.");
    }

    const normalized = normalizeUserWallets(freshUser);
    const { stmts } = this.buildUpsertUserStatements(normalized);
    await this.db.batch(stmts);

    const unlinkedWallet = (normalized.wallets || []).find((w) => w.id === params.walletId);
    if (!unlinkedWallet) {
      throw new AppError(404, "WALLET_NOT_FOUND", "Unlinked wallet record was not found.");
    }

    return { user: normalized, unlinkedWallet };
  }

  async getProvisioningRecord(privySub: string): Promise<ProvisioningRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM privy_provisioning WHERE privy_sub = ?1 LIMIT 1")
      .bind(privySub)
      .first<ProvisioningRow>();
    return row ? mapProvisioningRow(row) : null;
  }

  async updateProvisioningRecord(
    privySub: string,
    updater: (current: ProvisioningRecord | null) => ProvisioningRecord
  ): Promise<ProvisioningRecord> {
    const existing = await this.getProvisioningRecord(privySub);
    const next = updater(existing);
    const opId = next.operationId || existing?.operationId || `op-${crypto.randomUUID()}`;

    await this.db
      .prepare(
        `INSERT INTO privy_provisioning (
          privy_sub, status, operation_id, idempotency_key, idempotency_created_at, external_id,
          wallet_id, stellar_address, attempts, lease_expires_at, created_at, updated_at,
          last_attempt_at, last_error_code, last_error_message
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
        ON CONFLICT(privy_sub) DO UPDATE SET
          status = excluded.status,
          operation_id = excluded.operation_id,
          idempotency_key = excluded.idempotency_key,
          idempotency_created_at = excluded.idempotency_created_at,
          external_id = excluded.external_id,
          wallet_id = excluded.wallet_id,
          stellar_address = excluded.stellar_address,
          attempts = excluded.attempts,
          lease_expires_at = excluded.lease_expires_at,
          updated_at = excluded.updated_at,
          last_attempt_at = excluded.last_attempt_at,
          last_error_code = excluded.last_error_code,
          last_error_message = excluded.last_error_message`
      )
      .bind(
        privySub,
        next.status,
        opId,
        next.idempotencyKey,
        next.idempotencyCreatedAt,
        next.externalId,
        next.walletId ?? null,
        next.stellarAddress ?? null,
        next.attempts,
        next.leaseExpiresAt ?? null,
        next.createdAt,
        next.updatedAt,
        next.lastAttemptAt ?? null,
        next.lastErrorCode ?? null,
        next.lastErrorMessage ?? null
      )
      .run();

    const saved = await this.getProvisioningRecord(privySub);
    return saved || { ...next, operationId: opId };
  }

  async acquireProvisioningIntent(
    params: AcquireProvisioningIntentParams
  ): Promise<AcquireProvisioningIntentResult> {
    const res = await this.db
      .prepare(
        `INSERT INTO privy_provisioning (
          privy_sub, status, operation_id, idempotency_key, idempotency_created_at,
          external_id, wallet_id, stellar_address, attempts, lease_expires_at,
          created_at, updated_at, last_attempt_at, last_error_code, last_error_message
        ) VALUES (?1, 'pending', ?2, ?3, ?4, ?5, NULL, NULL, 1, ?6, ?7, ?7, ?7, NULL, NULL)
        ON CONFLICT(privy_sub) DO UPDATE SET
          status = 'pending',
          operation_id = ?2,
          idempotency_key = CASE
            WHEN privy_provisioning.idempotency_created_at >= ?8 THEN privy_provisioning.idempotency_key
            ELSE ?3
          END,
          idempotency_created_at = CASE
            WHEN privy_provisioning.idempotency_created_at >= ?8 THEN privy_provisioning.idempotency_created_at
            ELSE ?4
          END,
          external_id = ?5,
          attempts = privy_provisioning.attempts + 1,
          lease_expires_at = ?6,
          updated_at = ?7,
          last_attempt_at = ?7,
          last_error_code = NULL,
          last_error_message = NULL
        WHERE privy_provisioning.attempts < ?9
          AND (
            privy_provisioning.status IN ('failed', 'ambiguous')
            OR (
              privy_provisioning.status IN ('pending', 'submitted')
              AND (privy_provisioning.lease_expires_at IS NULL OR privy_provisioning.lease_expires_at <= ?7)
            )
          )`
      )
      .bind(
        params.privySub,
        params.operationId,
        params.idempotencyKey,
        params.idempotencyCreatedAt,
        params.externalId,
        params.leaseExpiresAt,
        params.nowIso,
        params.idempotencyCutoffIso,
        params.maxAttempts
      )
      .run();

    const record = await this.getProvisioningRecord(params.privySub);
    if (!record) {
      throw new AppError(500, "PROVISIONING_PERSISTENCE_ERROR", "Failed to read provisioning intent.");
    }

    const acquired = (res.meta?.changes ?? 0) > 0 && record.operationId === params.operationId;
    if (!acquired && record.attempts >= params.maxAttempts) {
      const canEscalate =
        record.status === "failed" ||
        record.status === "ambiguous" ||
        ((record.status === "pending" || record.status === "submitted") &&
          (!record.leaseExpiresAt || record.leaseExpiresAt <= params.nowIso));

      if (canEscalate) {
        const escalated = await this.transitionProvisioningRecord({
          privySub: params.privySub,
          expectedStatuses: ["failed", "ambiguous", "pending", "submitted"],
          nextStatus: "manual_review",
          leaseExpiresAt: null,
          nowIso: params.nowIso,
          lastErrorCode: "PRIVY_PROVISIONING_MAX_ATTEMPTS",
          lastErrorMessage:
            "Maximum automatic embedded wallet provisioning attempts exceeded. Manual reconciliation required.",
        });
        return { acquired: false, record: escalated || record };
      }
    }

    return { acquired, record };
  }

  async transitionProvisioningRecord(
    params: TransitionProvisioningRecordParams
  ): Promise<ProvisioningRecord | null> {
    const conditions: string[] = ["privy_sub = ?1"];
    const values: unknown[] = [
      params.privySub,
      params.nextStatus,
      params.walletId ?? null,
      params.stellarAddress ?? null,
      params.leaseExpiresAt ?? null,
      params.nowIso,
      params.lastErrorCode ?? null,
      params.lastErrorMessage ?? null,
    ];

    if (params.operationId) {
      values.push(params.operationId);
      conditions.push(`operation_id = ?${values.length}`);
    }
    if (params.expectedStatuses && params.expectedStatuses.length > 0) {
      const placeholders = params.expectedStatuses.map((st) => {
        values.push(st);
        return `?${values.length}`;
      });
      conditions.push(`status IN (${placeholders.join(", ")})`);
    }

    const res = await this.db
      .prepare(
        `UPDATE privy_provisioning
         SET status = ?2,
             wallet_id = COALESCE(?3, wallet_id),
             stellar_address = COALESCE(?4, stellar_address),
             lease_expires_at = ?5,
             updated_at = ?6,
             last_error_code = ?7,
             last_error_message = ?8
         WHERE ${conditions.join(" AND ")}`
      )
      .bind(...values)
      .run();

    if ((res.meta?.changes ?? 0) === 0) {
      return null;
    }
    return this.getProvisioningRecord(params.privySub);
  }

  async saveWalletChallenge(challenge: WalletChallengeRecord): Promise<WalletChallengeRecord> {
    await this.db
      .prepare(
        `INSERT INTO wallet_challenges (
          id, user_id, address, provider, network, domain, nonce, message,
          created_at, expires_at, consumed_at, consume_token
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
      )
      .bind(
        challenge.id,
        challenge.userId,
        challenge.address,
        challenge.provider,
        challenge.network,
        challenge.domain,
        challenge.nonce,
        challenge.message,
        challenge.createdAt,
        challenge.expiresAt,
        challenge.consumedAt ?? null,
        challenge.consumeToken ?? null
      )
      .run();
    return structuredClone(challenge);
  }

  async findWalletChallenge(challengeId: string): Promise<WalletChallengeRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM wallet_challenges WHERE id = ?1 LIMIT 1")
      .bind(challengeId)
      .first<WalletChallengeRow>();
    return row ? mapChallengeRow(row) : null;
  }

  async consumeWalletChallenge(params: ConsumeWalletChallengeParams): Promise<WalletChallengeRecord> {
    const existing = await this.findWalletChallenge(params.challengeId);
    if (!existing) {
      throw new AppError(404, "CHALLENGE_NOT_FOUND", "Wallet verification challenge was not found.");
    }
    if (existing.userId !== params.userId) {
      throw new AppError(
        403,
        "CHALLENGE_USER_MISMATCH",
        "This wallet verification challenge belongs to a different user."
      );
    }
    if (existing.address !== params.address) {
      throw new AppError(
        400,
        "CHALLENGE_ADDRESS_MISMATCH",
        "Submitted wallet address does not match the verification challenge."
      );
    }
    if (existing.consumedAt) {
      throw new AppError(
        409,
        "CHALLENGE_ALREADY_USED",
        "This wallet verification challenge has already been used. Request a new challenge."
      );
    }
    if (Date.parse(existing.expiresAt) <= Date.parse(params.nowIso)) {
      throw new AppError(
        401,
        "CHALLENGE_EXPIRED",
        "Wallet verification challenge has expired. Request a new challenge."
      );
    }

    params.verifyFn(structuredClone(existing));

    const consumeToken = `ct-${crypto.randomUUID()}`;
    const res = await this.db
      .prepare(
        `UPDATE wallet_challenges
         SET consumed_at = ?1, consume_token = ?2
         WHERE id = ?3
           AND user_id = ?4
           AND address = ?5
           AND consumed_at IS NULL
           AND expires_at > ?1`
      )
      .bind(params.nowIso, consumeToken, params.challengeId, params.userId, params.address)
      .run();

    if ((res.meta?.changes ?? 0) === 0) {
      const refreshed = await this.findWalletChallenge(params.challengeId);
      if (refreshed?.consumedAt) {
        throw new AppError(
          409,
          "CHALLENGE_ALREADY_USED",
          "This wallet verification challenge has already been used. Request a new challenge."
        );
      }
      throw new AppError(
        401,
        "CHALLENGE_EXPIRED",
        "Wallet verification challenge has expired. Request a new challenge."
      );
    }

    return (await this.findWalletChallenge(params.challengeId)) || {
      ...existing,
      consumedAt: params.nowIso,
      consumeToken,
    };
  }

  async saveSession(session: SessionRecord): Promise<SessionRecord> {
    await this.db
      .prepare(
        `INSERT INTO sessions (token, user_id, provider, is_sandbox, created_at, expires_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(token) DO UPDATE SET
           user_id = excluded.user_id,
           provider = excluded.provider,
           is_sandbox = excluded.is_sandbox,
           created_at = excluded.created_at,
           expires_at = excluded.expires_at`
      )
      .bind(
        session.token,
        session.userId,
        session.provider,
        session.isSandbox ? 1 : 0,
        session.createdAt,
        session.expiresAt
      )
      .run();
    return structuredClone(session);
  }

  async findSession(token: string): Promise<SessionRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM sessions WHERE token = ?1 LIMIT 1")
      .bind(token)
      .first<SessionRow>();
    return row ? mapSessionRow(row) : null;
  }

  async deleteSession(token: string): Promise<void> {
    await this.db.prepare("DELETE FROM sessions WHERE token = ?1").bind(token).run();
  }
}
