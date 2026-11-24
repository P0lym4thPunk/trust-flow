-- TrustFlow Cloudflare D1 Migration 0002
-- Adds update fencing token for atomic agreement + activity batches,
-- enforces unique sequence numbers on agreement_activity,
-- and provides D1-backed cross-isolate AI rate limiting.

ALTER TABLE agreements ADD COLUMN last_update_token TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS ux_agreement_activity_seq
  ON agreement_activity (agreement_id, seq);

CREATE TABLE IF NOT EXISTS ai_rate_limits (
  actor_key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (actor_key, window_start)
);

CREATE INDEX IF NOT EXISTS ix_ai_rate_limits_window
  ON ai_rate_limits (window_start);
