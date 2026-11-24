-- TrustFlow Cloudflare D1 Initial Schema (Testnet Phase 2)
-- Enforces unique Privy identities, unique active Stellar wallets,
-- single active embedded Stellar wallet per user, one-time SEP-53 challenges,
-- durable Privy provisioning locks/states, and optimistic agreement versioning.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT,
  display_name TEXT NOT NULL,
  avatar TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('email_otp', 'google', 'privy', 'dev_sandbox')),
  auth_verified INTEGER NOT NULL DEFAULT 1,
  provider_subject TEXT,
  stellar_address TEXT,
  wallet_custody TEXT NOT NULL CHECK (wallet_custody IN ('none', 'privy_embedded', 'external_wallet', 'dev_sandbox')),
  primary_wallet_address TEXT,
  is_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_users_provider_subject
  ON users (provider, provider_subject)
  WHERE provider_subject IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_users_email_lower
  ON users (LOWER(email))
  WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_wallets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  address TEXT NOT NULL,
  custody TEXT NOT NULL CHECK (custody IN ('none', 'privy_embedded', 'external_wallet', 'dev_sandbox')),
  provider TEXT NOT NULL,
  privy_wallet_id TEXT,
  verification_method TEXT NOT NULL CHECK (verification_method IN ('privy_embedded', 'sep53', 'dev_sandbox', 'legacy_unverified')),
  verified_at TEXT NOT NULL,
  linked_at TEXT NOT NULL,
  unlinked_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('active', 'unlinked')),
  is_primary INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_active_wallet_address
  ON user_wallets (address)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS ux_one_embedded_per_user
  ON user_wallets (user_id)
  WHERE custody = 'privy_embedded' AND status = 'active';

CREATE INDEX IF NOT EXISTS ix_user_wallets_user_status
  ON user_wallets (user_id, status, sort_order);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  is_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_sessions_user_id
  ON sessions (user_id);

CREATE INDEX IF NOT EXISTS ix_sessions_expires_at
  ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS privy_provisioning (
  privy_sub TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('pending', 'submitted', 'completed', 'ambiguous', 'failed', 'manual_review')),
  operation_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  idempotency_created_at TEXT NOT NULL,
  external_id TEXT NOT NULL,
  wallet_id TEXT,
  stellar_address TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_attempt_at TEXT,
  last_error_code TEXT,
  last_error_message TEXT
);

CREATE TABLE IF NOT EXISTS wallet_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  address TEXT NOT NULL,
  provider TEXT NOT NULL,
  network TEXT NOT NULL DEFAULT 'testnet',
  domain TEXT NOT NULL,
  nonce TEXT NOT NULL UNIQUE,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  consume_token TEXT
);

CREATE INDEX IF NOT EXISTS ix_wallet_challenges_user
  ON wallet_challenges (user_id, created_at);

CREATE TABLE IF NOT EXISTS agreements (
  id TEXT PRIMARY KEY,
  escrow_id INTEGER,
  trustless_work_escrow_id TEXT,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('WORK', 'PROTECTED_PAYMENT', 'CONDITIONAL_DISBURSEMENT')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  payer_address TEXT NOT NULL,
  recipient_address TEXT NOT NULL,
  approver_address TEXT NOT NULL,
  terms_json TEXT NOT NULL,
  canonical_hash TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'DRAFT',
    'CREATED',
    'READY_FOR_FUNDING',
    'FUNDED',
    'FULFILMENT_SUBMITTED',
    'APPROVED',
    'RELEASED',
    'REFUNDED',
    'CANCELLED',
    'DISPUTED'
  )),
  cancel_request TEXT NOT NULL CHECK (cancel_request IN ('NONE', 'REQUESTED_BY_PAYER', 'REQUESTED_BY_RECIPIENT')),
  payer_accepted INTEGER NOT NULL DEFAULT 0,
  recipient_accepted INTEGER NOT NULL DEFAULT 0,
  fulfilment_hash TEXT,
  fulfilment_notes TEXT,
  fulfilment_evidence_url TEXT,
  rejection_reason_hash TEXT,
  rejection_reason TEXT,
  funding_tx_hash TEXT,
  release_tx_hash TEXT,
  refund_tx_hash TEXT,
  created_by_user_id TEXT,
  is_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  funded_at TEXT,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS ix_agreements_payer
  ON agreements (payer_address, status);

CREATE INDEX IF NOT EXISTS ix_agreements_recipient
  ON agreements (recipient_address, status);

CREATE INDEX IF NOT EXISTS ix_agreements_approver
  ON agreements (approver_address, status);

CREATE INDEX IF NOT EXISTS ix_agreements_updated
  ON agreements (updated_at DESC);

CREATE TABLE IF NOT EXISTS agreement_activity (
  id TEXT PRIMARY KEY,
  agreement_id TEXT NOT NULL REFERENCES agreements(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  timestamp TEXT NOT NULL,
  actor TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('PAYER', 'RECIPIENT', 'APPROVER', 'SYSTEM')),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  tx_hash TEXT,
  evidence_url TEXT
);

CREATE INDEX IF NOT EXISTS ix_agreement_activity_agreement
  ON agreement_activity (agreement_id, seq);
