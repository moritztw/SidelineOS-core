-- ============================================================================
-- SidelineOS-core Migration 003:
-- - Harte Team-Unterkontingente (BYO-Storage Handshake Abschnitt 2.5)
--   storage_quota_bytes NULL = nutzt Club-Pool ohne eigenes Team-Limit
-- ============================================================================

ALTER TABLE core.teams
  ADD COLUMN IF NOT EXISTS storage_quota_bytes BIGINT;

ALTER TABLE core.teams
  ADD COLUMN IF NOT EXISTS storage_used_bytes BIGINT NOT NULL DEFAULT 0;

ALTER TABLE core.teams
  ADD COLUMN IF NOT EXISTS storage_soft_limit_percent INTEGER NOT NULL DEFAULT 90
    CHECK (storage_soft_limit_percent >= 50 AND storage_soft_limit_percent <= 99);
