-- ============================================================================
-- SidelineOS-core Migration 005 (v0.3.0 / SDK 3.0):
-- - Zentraler Entity-Link-Graph (`core.entity_links`) für universelle Anhänge,
--   anpassbare Pins (Mein Bereich & Space-Hub), Inline-Embeds & Referenzen
-- - Offline-Sync- & Föderations-fähig durch UUID-IDs, `updated_at`, Soft-Delete
--   (`deleted_at`) und optionales `origin_instance`
-- ============================================================================

CREATE TABLE IF NOT EXISTS core.entity_links (
  id TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL
    CHECK (scope_type IN ('user', 'space')),
  scope_id TEXT NOT NULL,
  source_uri TEXT NOT NULL,
  target_uri TEXT NOT NULL,
  relation TEXT NOT NULL
    CHECK (relation IN ('attachment', 'pin', 'embed', 'reference')),
  display_mode TEXT NOT NULL DEFAULT 'card'
    CHECK (display_mode IN ('chip', 'card', 'embed', 'stage')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  origin_instance TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_core_entity_links_source
  ON core.entity_links (scope_type, scope_id, source_uri, relation, sort_order)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_core_entity_links_target
  ON core.entity_links (target_uri)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_core_entity_links_sync
  ON core.entity_links (scope_type, scope_id, updated_at);

CREATE INDEX IF NOT EXISTS idx_core_entity_links_history
  ON core.entity_links (scope_type, scope_id, source_uri, relation);
