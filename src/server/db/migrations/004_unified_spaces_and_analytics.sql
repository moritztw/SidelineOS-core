-- ============================================================================
-- SidelineOS-core Migration 004 (v0.3.0 / SDK 3.0):
-- - Unified Space Model (core.spaces mit Tiefe 0..3 + core.space_memberships)
-- - Verlustfreie Migration bestehender Clubs & Teams unter Erhalt aller IDs
--   und Legacy-Storage-Praefixe
-- - Principal-Freigaben (core.resource_grants)
-- - DSGVO-konforme Nutzungsstatistiken (Crypto-Shredding + Tages-Rollups)
-- - Fedify-Vorbereitung (nullable actor_uri & home_instance) & 423 LOCKED
-- ============================================================================

-- 1. Fedify-Vorbereitung auf core.users (nullable, keine Breaking-Änderung)
ALTER TABLE core.users
  ADD COLUMN IF NOT EXISTS actor_uri TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS home_instance TEXT;

-- 2. Einheitliche Space-Tabelle (max. 4 Ebenen: depth 0..3, zyklenfreier Baum)
CREATE TABLE IF NOT EXISTS core.spaces (
  id TEXT PRIMARY KEY,
  parent_space_id TEXT REFERENCES core.spaces(id) ON DELETE RESTRICT,
  root_space_id TEXT NOT NULL REFERENCES core.spaces(id) ON DELETE RESTRICT,
  depth INTEGER NOT NULL DEFAULT 0 CHECK (depth >= 0 AND depth <= 3),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'group'
    CHECK (kind IN ('club', 'department', 'team', 'unit', 'event', 'group', 'project')),
  description TEXT NOT NULL DEFAULT '',
  accent_color TEXT NOT NULL DEFAULT '#F59E0B',
  visibility TEXT NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('private', 'org', 'public')),
  join_policy TEXT NOT NULL DEFAULT 'invite_only'
    CHECK (join_policy IN ('invite_only', 'approval', 'open')),
  member_list_visibility TEXT NOT NULL DEFAULT 'members'
    CHECK (member_list_visibility IN ('members', 'admins_only')),
  status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'ARCHIVED', 'LOCKED')),
  lock_owner_node TEXT,
  lock_expires_at TIMESTAMPTZ,
  inherit_parent_admins BOOLEAN NOT NULL DEFAULT TRUE,
  storage_mode TEXT NOT NULL DEFAULT 'inherit_parent'
    CHECK (storage_mode IN ('own', 'inherit_parent')),
  storage_node_id TEXT NOT NULL DEFAULT 'default',
  storage_quota_bytes BIGINT,
  storage_used_bytes BIGINT NOT NULL DEFAULT 0,
  storage_soft_limit_percent INTEGER NOT NULL DEFAULT 90
    CHECK (storage_soft_limit_percent >= 50 AND storage_soft_limit_percent <= 99),
  legacy_club_id TEXT,
  legacy_team_id TEXT,
  actor_uri TEXT UNIQUE,
  home_instance TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT REFERENCES core.users(uuid) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (parent_space_id IS NULL AND depth = 0 AND root_space_id = id)
    OR (parent_space_id IS NOT NULL AND depth BETWEEN 1 AND 3)
  ),
  CHECK (
    (parent_space_id IS NULL AND storage_mode = 'own')
    OR (parent_space_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_core_spaces_root_slug
  ON core.spaces (slug) WHERE parent_space_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_core_spaces_child_slug
  ON core.spaces (parent_space_id, slug) WHERE parent_space_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_core_spaces_parent ON core.spaces (parent_space_id);
CREATE INDEX IF NOT EXISTS idx_core_spaces_root ON core.spaces (root_space_id);

-- 3. Einheitliche Space-Mitgliedschaften
CREATE TABLE IF NOT EXISTS core.space_memberships (
  id TEXT PRIMARY KEY,
  user_uuid TEXT NOT NULL REFERENCES core.users(uuid) ON DELETE CASCADE,
  space_id TEXT NOT NULL REFERENCES core.spaces(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'MEMBER'
    CHECK (role IN ('SPACE_ADMIN', 'STAFF', 'MEMBER', 'GUEST')),
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'PENDING', 'SUSPENDED')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_uuid, space_id)
);

CREATE INDEX IF NOT EXISTS idx_core_space_memberships_space ON core.space_memberships (space_id);
CREATE INDEX IF NOT EXISTS idx_core_space_memberships_user ON core.space_memberships (user_uuid);

-- 4. Verlustfreie Migration von core.clubs -> core.spaces (depth = 0, exakt gleiche ID)
INSERT INTO core.spaces (
  id, parent_space_id, root_space_id, depth, slug, name, kind,
  storage_mode, storage_node_id, storage_quota_bytes, storage_used_bytes,
  storage_soft_limit_percent, legacy_club_id, metadata, created_at
)
SELECT
  c.id,
  NULL,
  c.id,
  0,
  c.slug,
  c.name,
  'club',
  'own',
  c.storage_node_id,
  c.storage_quota_bytes,
  c.storage_used_bytes,
  c.storage_soft_limit_percent,
  c.id,
  c.metadata,
  c.created_at
FROM core.clubs c
ON CONFLICT (id) DO NOTHING;

-- 5. Verlustfreie Migration von core.teams -> core.spaces (depth = 1, exakt gleiche ID)
INSERT INTO core.spaces (
  id, parent_space_id, root_space_id, depth, slug, name, kind,
  accent_color, status, inherit_parent_admins,
  storage_mode, storage_node_id, storage_quota_bytes, storage_used_bytes,
  storage_soft_limit_percent, legacy_club_id, legacy_team_id, metadata, created_at
)
SELECT
  t.id,
  t.club_id,
  t.club_id,
  1,
  t.slug,
  t.name,
  'team',
  t.accent_color,
  t.status,
  TRUE,
  'inherit_parent',
  'default',
  t.storage_quota_bytes,
  t.storage_used_bytes,
  t.storage_soft_limit_percent,
  t.club_id,
  t.id,
  t.metadata,
  t.created_at
FROM core.teams t
ON CONFLICT (id) DO NOTHING;

-- 6. Verlustfreie Migration von Club- & Team-Mitgliedschaften -> core.space_memberships
INSERT INTO core.space_memberships (id, user_uuid, space_id, role, tags, status, joined_at)
SELECT
  cm.id,
  cm.user_uuid,
  cm.club_id,
  CASE WHEN cm.role = 'CLUB_ADMIN' THEN 'SPACE_ADMIN' ELSE 'MEMBER' END,
  '[]'::jsonb,
  cm.status,
  cm.joined_at
FROM core.club_memberships cm
ON CONFLICT (user_uuid, space_id) DO NOTHING;

INSERT INTO core.space_memberships (id, user_uuid, space_id, role, tags, status, joined_at)
SELECT
  tm.id,
  tm.user_uuid,
  tm.team_id,
  CASE
    WHEN tm.role = 'TEAM_ADMIN' THEN 'SPACE_ADMIN'
    WHEN tm.role = 'STAFF' THEN 'STAFF'
    ELSE 'MEMBER'
  END,
  tm.groups,
  tm.status,
  tm.joined_at
FROM core.team_memberships tm
ON CONFLICT (user_uuid, space_id) DO NOTHING;

-- 7. core.invitations auf Unified Spaces umstellen
ALTER TABLE core.invitations
  ADD COLUMN IF NOT EXISTS space_id TEXT REFERENCES core.spaces(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'MEMBER'
    CHECK (role IN ('SPACE_ADMIN', 'STAFF', 'MEMBER', 'GUEST')),
  ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS also_join_root BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE core.invitations
SET
  space_id = COALESCE(team_id, club_id),
  role = CASE
    WHEN team_id IS NOT NULL THEN
      CASE
        WHEN team_role = 'TEAM_ADMIN' THEN 'SPACE_ADMIN'
        WHEN team_role = 'STAFF' THEN 'STAFF'
        ELSE 'MEMBER'
      END
    ELSE
      CASE WHEN club_role = 'CLUB_ADMIN' THEN 'SPACE_ADMIN' ELSE 'MEMBER' END
  END,
  tags = COALESCE(groups, '[]'::jsonb),
  also_join_root = (team_id IS NOT NULL)
WHERE space_id IS NULL;

ALTER TABLE core.invitations
  ALTER COLUMN space_id SET NOT NULL;

ALTER TABLE core.invitations
  DROP COLUMN IF EXISTS club_id,
  DROP COLUMN IF EXISTS team_id,
  DROP COLUMN IF EXISTS club_role,
  DROP COLUMN IF EXISTS team_role,
  DROP COLUMN IF EXISTS groups;

CREATE INDEX IF NOT EXISTS idx_core_invitations_space ON core.invitations (space_id);

-- 8. core.notifications auf space_id umstellen
ALTER TABLE core.notifications
  ADD COLUMN IF NOT EXISTS space_id TEXT REFERENCES core.spaces(id) ON DELETE CASCADE;

UPDATE core.notifications
SET space_id = COALESCE(team_id, club_id)
WHERE space_id IS NULL AND (team_id IS NOT NULL OR club_id IS NOT NULL);

ALTER TABLE core.notifications
  DROP COLUMN IF EXISTS club_id,
  DROP COLUMN IF EXISTS team_id;

CREATE INDEX IF NOT EXISTS idx_core_notifications_space ON core.notifications (space_id);

-- 9. core.scope_modules von ('user', 'club', 'team') -> ('user', 'space') migrieren
DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  FOR constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'core.scope_modules'::regclass
      AND contype = 'c'
  LOOP
    EXECUTE format('ALTER TABLE core.scope_modules DROP CONSTRAINT IF EXISTS %I', constraint_name);
  END LOOP;
END $$;

UPDATE core.scope_modules
SET scope_type = 'space'
WHERE scope_type IN ('club', 'team');

ALTER TABLE core.scope_modules
  ADD CONSTRAINT scope_modules_scope_type_check
  CHECK (scope_type IN ('user', 'space'));

-- 10. Principal-Freigaben (core.resource_grants)
CREATE TABLE IF NOT EXISTS core.resource_grants (
  id TEXT PRIMARY KEY,
  plugin_id TEXT NOT NULL REFERENCES core.installed_plugins(plugin_id) ON DELETE CASCADE,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  owner_principal TEXT NOT NULL,
  grantee_principal TEXT NOT NULL,
  permission TEXT NOT NULL DEFAULT 'read'
    CHECK (permission IN ('read', 'comment', 'write')),
  granted_by TEXT REFERENCES core.users(uuid) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (plugin_id, resource_type, resource_id, grantee_principal)
);

CREATE INDEX IF NOT EXISTS idx_core_grants_resource
  ON core.resource_grants (plugin_id, resource_type, resource_id);
CREATE INDEX IF NOT EXISTS idx_core_grants_grantee
  ON core.resource_grants (grantee_principal, plugin_id);

-- 11. DSGVO-konforme Nutzungsstatistiken (Crypto-Shredding + k-Anonymität)
CREATE TABLE IF NOT EXISTS core.analytics_salts (
  bucket_date DATE PRIMARY KEY,
  salt_hex TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS core.analytics_ephemeral_seen (
  bucket_date DATE NOT NULL,
  scope_key TEXT NOT NULL,
  metric_key TEXT NOT NULL,
  actor_hash TEXT NOT NULL,
  PRIMARY KEY (bucket_date, scope_key, metric_key, actor_hash)
);

CREATE TABLE IF NOT EXISTS core.analytics_daily_rollups (
  bucket_date DATE NOT NULL,
  scope_key TEXT NOT NULL,
  plugin_id TEXT NOT NULL,
  metric_key TEXT NOT NULL,
  event_count INTEGER NOT NULL DEFAULT 0,
  unique_actors INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_date, scope_key, plugin_id, metric_key)
);

CREATE INDEX IF NOT EXISTS idx_core_analytics_rollups_scope
  ON core.analytics_daily_rollups (scope_key, bucket_date DESC);

-- 12. Clean Cut: veraltete v0.2-Club-/Team-Tabellen nach erfolgreicher Migration entfernen
DROP TABLE IF EXISTS core.team_memberships;
DROP TABLE IF EXISTS core.club_memberships;
DROP TABLE IF EXISTS core.teams;
DROP TABLE IF EXISTS core.clubs;
