-- ============================================================================
-- SidelineOS-core Migration 002:
-- - #31: Multi-Scope (user / club / team), User-Speicherpool, Kontostatus & Passwort-Reset
-- - #32: Blue/Green-Plugin-Upgrades (active_install_dir, previous_install_dir, pending_capabilities)
-- - #33: Profil-Sichtbarkeit (Default: private) als Grundlage fuer Social-/Profil-Plugins
-- ============================================================================

-- 1. Benutzerkonto um Status, Profil-Sichtbarkeit, User-Speicherpool (Default 0 MB) & Reset erweitern
ALTER TABLE core.users
  ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (account_status IN ('ACTIVE', 'SUSPENDED', 'DELETED'));

ALTER TABLE core.users
  ADD COLUMN IF NOT EXISTS profile_visibility TEXT NOT NULL DEFAULT 'private'
    CHECK (profile_visibility IN ('private', 'authenticated', 'public'));

ALTER TABLE core.users
  ADD COLUMN IF NOT EXISTS storage_node_id TEXT NOT NULL DEFAULT 'default';

ALTER TABLE core.users
  ADD COLUMN IF NOT EXISTS storage_quota_bytes BIGINT DEFAULT 0;

ALTER TABLE core.users
  ADD COLUMN IF NOT EXISTS storage_used_bytes BIGINT NOT NULL DEFAULT 0;

ALTER TABLE core.users
  ADD COLUMN IF NOT EXISTS storage_soft_limit_percent INTEGER NOT NULL DEFAULT 90
    CHECK (storage_soft_limit_percent >= 50 AND storage_soft_limit_percent <= 99);

ALTER TABLE core.users
  ADD COLUMN IF NOT EXISTS password_reset_token_hash TEXT;

ALTER TABLE core.users
  ADD COLUMN IF NOT EXISTS password_reset_expires_at TIMESTAMPTZ;

-- 2. scope_modules fuer den persoenlichen 'user'-Scope oeffnen (#31)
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

ALTER TABLE core.scope_modules
  ADD CONSTRAINT scope_modules_scope_type_check
  CHECK (scope_type IN ('user', 'club', 'team'));

-- 3. Blue/Green-Plugin-Upgrade-Metadaten & ausstehende Capabilities (#32)
ALTER TABLE core.installed_plugins
  ADD COLUMN IF NOT EXISTS active_install_dir TEXT;

ALTER TABLE core.installed_plugins
  ADD COLUMN IF NOT EXISTS previous_install_dir TEXT;

ALTER TABLE core.installed_plugins
  ADD COLUMN IF NOT EXISTS pending_capabilities JSONB NOT NULL DEFAULT '[]'::jsonb;

UPDATE core.installed_plugins
SET active_install_dir = version
WHERE active_install_dir IS NULL;

UPDATE core.installed_plugins
SET previous_install_dir = previous_version
WHERE previous_install_dir IS NULL AND previous_version IS NOT NULL;
