import crypto from 'node:crypto';
import type { CoreServerConfig } from '../config.ts';
import type { CoreDatabaseClient, SqlExecutor } from './client.ts';
import { DEFAULT_STORAGE_QUOTA_CONFIG } from './coreRepository.ts';

export const MIGRATED_V1_CLUB_ID = 'club-migrated-default';

export interface LegacyV1MigrationErgebnis {
  ausgefuehrt: boolean;
  benutzerMigriert: number;
  teamsMigriert: number;
  mitgliedschaftenMigriert: number;
  benachrichtigungenMigriert: number;
  einstellungenMigriert: number;
  pluginsMigriert: number;
}

const LEGACY_TABELLEN_ZU_VERSCHIEBEN = [
  's3_cleanup_queue',
  'team_modules',
  'team_seasons',
  'memberships',
  'invitations',
  'sessions',
  'notifications',
  'system_settings',
  'installed_plugins',
  'teams',
  'users',
] as const;

function parseJsonWert(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function parseJsonObjekt(raw: unknown): Record<string, unknown> {
  const parsed = parseJsonWert(raw);
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>;
  }
  return {};
}

function parseStringListe(raw: unknown): string[] {
  const parsed = parseJsonWert(raw);
  if (!Array.isArray(parsed)) return [];
  return Array.from(
    new Set(parsed.filter((e): e is string => typeof e === 'string' && e.trim().length > 0).map((e) => e.trim()))
  );
}

function normalisiereSlug(roh: string, fallback: string): string {
  const clean = roh
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}

function mappeV1Rolle(raw: unknown): 'TEAM_ADMIN' | 'STAFF' | 'MEMBER' {
  const val = String(raw ?? '').toUpperCase();
  if (val === 'TEAM_ADMIN') return 'TEAM_ADMIN';
  if (val === 'COACH' || val === 'STAFF') return 'STAFF';
  return 'MEMBER';
}

function mappeV1Status(raw: unknown): 'ACTIVE' | 'PENDING' | 'SUSPENDED' {
  const val = String(raw ?? '').toUpperCase();
  if (val === 'WARTET_AUF_FREIGABE' || val === 'PENDING') return 'PENDING';
  if (val === 'SUSPENDED' || val === 'GESPERRT') return 'SUSPENDED';
  return 'ACTIVE';
}

function isoOderJetzt(raw: unknown): string {
  if (raw instanceof Date) return raw.toISOString();
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

async function existiertTabelle(
  tx: SqlExecutor,
  schema: string,
  table: string
): Promise<boolean> {
  const res = await tx.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = $1 AND table_name = $2
     ) AS exists`,
    [schema, table]
  );
  return Boolean(res.rows[0]?.exists);
}

/**
 * Erkennt ein v0.1-Bestandsschema (`core.teams` existiert ohne `club_id`).
 */
export async function istLegacyV1Schema(db: CoreDatabaseClient): Promise<boolean> {
  const spalten = await db.query<{ column_name: string }>(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'core' AND table_name = 'teams'`
  );
  return spalten.rows.length > 0 && !spalten.rows.some((r) => r.column_name === 'club_id');
}

/**
 * Verlustfreie, vollständig transaktionale In-Place-Migration von SidelineOS-core v0.1 nach v0.2.0:
 * - Behält Benutzer (inkl. Passwort-Hashes, Locale, Theme), Teams (mit identischen IDs!),
 *   Mitgliedschaften, Einladungen, Einstellungen, Benachrichtigungen und Plugin-Schemas (`plugin_*`).
 * - Legt automatisch einen Standard-Verein an und ordnet alle v0.1-Teams diesem Verein zu.
 * - Bei jedem Fehler erfolgt ein vollständiger PostgreSQL-ROLLBACK ohne Datenverlust.
 */
export async function migriereLegacyV1ZuV2(params: {
  db: CoreDatabaseClient;
  config: Pick<CoreServerConfig, 'brandName' | 'defaultLocale' | 'defaultClubStorageQuotaBytes'>;
  v2BaselineSql: string;
  v2BaselineName: string;
}): Promise<LegacyV1MigrationErgebnis> {
  const { db, config, v2BaselineSql, v2BaselineName } = params;

  const altSchema = 'core_legacy_v1_tmp';

  return db.transaction(async (tx) => {
    await tx.exec(`DROP SCHEMA IF EXISTS "${altSchema}" CASCADE`);
    await tx.exec(`CREATE SCHEMA "${altSchema}"`);

    // 1. Bestehende v0.1-Tabellen sauber (inkl. Constraints & Indizes) ins Temp-Schema verschieben.
    //    `core.plugin_migrations` und `core.schema_migrations` bleiben unverändert in `core`.
    for (const tab of LEGACY_TABELLEN_ZU_VERSCHIEBEN) {
      if (await existiertTabelle(tx, 'core', tab)) {
        await tx.exec(`ALTER TABLE core."${tab}" SET SCHEMA "${altSchema}"`);
      }
    }

    // 2. Sauberes v0.2.0-Schema in `core` anlegen
    await tx.exec(v2BaselineSql);

    // 3. Benutzer migrieren
    const migrierteUserUuids = new Set<string>();
    let benutzerMigriert = 0;
    if (await existiertTabelle(tx, altSchema, 'users')) {
      const usersRes = await tx.query<Record<string, unknown>>(
        `SELECT * FROM "${altSchema}".users ORDER BY created_at ASC`
      );
      for (const u of usersRes.rows) {
        const uuid = String(u.uuid ?? '').trim();
        const username = String(u.username ?? '').trim().toLowerCase();
        const email = String(u.email ?? '').trim().toLowerCase();
        if (!uuid || !username || !email) continue;

        const displayName = String(u.display_name ?? u.full_name ?? username).trim() || username;
        const passwordHash = String(u.password_hash ?? '');
        const isSysadmin = Boolean(u.is_sysadmin);
        const preferredLocale =
          typeof u.preferred_locale === 'string' && u.preferred_locale.trim()
            ? u.preferred_locale.trim().toLowerCase()
            : config.defaultLocale;
        const preferredTheme =
          typeof u.preferred_theme === 'string' && u.preferred_theme.trim()
            ? u.preferred_theme.trim()
            : null;

        const meta: Record<string, unknown> = {
          ...parseJsonObjekt(u.metadata),
          ...parseJsonObjekt(u.custom_profile_values),
        };
        const v1Profile: Record<string, string> = {};
        if (typeof u.phone === 'string' && u.phone.trim()) v1Profile.phone = u.phone.trim();
        if (typeof u.jersey_number === 'string' && u.jersey_number.trim()) {
          v1Profile.jerseyNumber = u.jersey_number.trim();
        }
        if (typeof u.position === 'string' && u.position.trim()) {
          v1Profile.position = u.position.trim();
        }
        if (Object.keys(v1Profile).length > 0) {
          meta.v1Profile = v1Profile;
        }

        await tx.query(
          `INSERT INTO core.users (
             uuid, username, display_name, email, password_hash,
             is_sysadmin, preferred_locale, preferred_theme, metadata, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
           ON CONFLICT (uuid) DO NOTHING`,
          [
            uuid,
            username,
            displayName,
            email,
            passwordHash,
            isSysadmin,
            preferredLocale,
            preferredTheme,
            JSON.stringify(meta),
            isoOderJetzt(u.created_at),
          ]
        );
        migrierteUserUuids.add(uuid);
        benutzerMigriert += 1;
      }
    }

    // 4. Standard-Verein anlegen (alle v0.1-Teams gehören zwingend zu einem Club #23)
    const defaultQuotaBytes =
      config.defaultClubStorageQuotaBytes ?? DEFAULT_STORAGE_QUOTA_CONFIG.defaultQuotaBytes;
    const clubName = `${config.brandName?.trim() || 'SidelineOS'} Verein`;
    await tx.query(
      `INSERT INTO core.clubs (
         id, slug, name, storage_node_id, storage_quota_bytes,
         storage_soft_limit_percent, metadata
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [
        MIGRATED_V1_CLUB_ID,
        'default',
        clubName,
        'default',
        defaultQuotaBytes,
        DEFAULT_STORAGE_QUOTA_CONFIG.defaultSoftLimitPercent,
        JSON.stringify({ migratedFromV1: true, migratedAt: new Date().toISOString() }),
      ]
    );

    // 5. Team-Saisons (optional) sammeln, damit keine v0.1-Metadaten verloren gehen
    const seasonsProTeam = new Map<string, string[]>();
    if (await existiertTabelle(tx, altSchema, 'team_seasons')) {
      const seasonsRes = await tx.query<Record<string, unknown>>(
        `SELECT team_id, season FROM "${altSchema}".team_seasons ORDER BY created_at ASC`
      );
      for (const row of seasonsRes.rows) {
        const tid = String(row.team_id ?? '').trim();
        const season = String(row.season ?? '').trim();
        if (!tid || !season) continue;
        const liste = seasonsProTeam.get(tid) ?? [];
        if (!liste.includes(season)) liste.push(season);
        seasonsProTeam.set(tid, liste);
      }
    }

    // 6. Teams mit identischen IDs migrieren (bewahrt Referenzen in plugin_*-Schemas & Storage-Keys!)
    const migrierteTeamIds = new Set<string>();
    const benutzteSlugs = new Set<string>();
    let teamsMigriert = 0;
    if (await existiertTabelle(tx, altSchema, 'teams')) {
      const teamsRes = await tx.query<Record<string, unknown>>(
        `SELECT * FROM "${altSchema}".teams ORDER BY id ASC`
      );
      for (const t of teamsRes.rows) {
        const id = String(t.id ?? '').trim();
        const name = String(t.name ?? id).trim() || id;
        if (!id) continue;

        const basisSlug = normalisiereSlug(
          String(t.short_name ?? t.name ?? id),
          normalisiereSlug(id, `team-${teamsMigriert + 1}`)
        );
        let slug = basisSlug;
        let suffix = 2;
        while (benutzteSlugs.has(slug)) {
          slug = `${basisSlug.slice(0, 42)}-${suffix}`;
          suffix += 1;
        }
        benutzteSlugs.add(slug);

        const accentColor =
          typeof t.primary_color === 'string' && t.primary_color.trim()
            ? t.primary_color.trim()
            : '#F59E0B';
        const teamMeta: Record<string, unknown> = {
          migratedFromV1: true,
        };
        if (typeof t.short_name === 'string' && t.short_name.trim()) {
          teamMeta.shortName = t.short_name.trim();
        }
        if (typeof t.active_season === 'string' && t.active_season.trim()) {
          teamMeta.activeSeason = t.active_season.trim();
        }
        const customFields = parseJsonWert(t.custom_profile_fields);
        if (Array.isArray(customFields) && customFields.length > 0) {
          teamMeta.customProfileFields = customFields;
        }
        const seasons = seasonsProTeam.get(id);
        if (seasons && seasons.length > 0) {
          teamMeta.seasons = seasons;
        }

        await tx.query(
          `INSERT INTO core.teams (
             id, club_id, slug, name, status, accent_color, metadata, created_at
           ) VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6::jsonb, $7)
           ON CONFLICT (id) DO NOTHING`,
          [
            id,
            MIGRATED_V1_CLUB_ID,
            slug,
            name,
            accentColor,
            JSON.stringify(teamMeta),
            isoOderJetzt(t.created_at),
          ]
        );
        migrierteTeamIds.add(id);
        teamsMigriert += 1;
      }
    }

    // 7. Mitgliedschaften in getrennte Club- & Team-Mitgliedschaften überführen
    let mitgliedschaftenMigriert = 0;
    const clubRolleProUser = new Map<string, { role: 'CLUB_ADMIN' | 'CLUB_MEMBER'; status: 'ACTIVE' | 'PENDING' | 'SUSPENDED'; joinedAt: string }>();

    if (await existiertTabelle(tx, altSchema, 'memberships')) {
      const memRes = await tx.query<Record<string, unknown>>(
        `SELECT * FROM "${altSchema}".memberships`
      );
      for (const m of memRes.rows) {
        const userUuid = String(m.user_uuid ?? '').trim();
        const teamId = String(m.team_id ?? '').trim();
        if (!migrierteUserUuids.has(userUuid) || !migrierteTeamIds.has(teamId)) continue;

        const id = String(m.id ?? `tmem-${crypto.randomUUID()}`).trim();
        const teamRole = mappeV1Rolle(m.role);
        const status = mappeV1Status(m.status);
        const groups = parseStringListe(m.units);
        const joinedAt = isoOderJetzt(m.joined_at);

        await tx.query(
          `INSERT INTO core.team_memberships (
             id, user_uuid, team_id, role, groups, status, joined_at
           ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
           ON CONFLICT (user_uuid, team_id) DO NOTHING`,
          [id, userUuid, teamId, teamRole, JSON.stringify(groups), status, joinedAt]
        );
        mitgliedschaftenMigriert += 1;

        const bisher = clubRolleProUser.get(userUuid);
        const nextClubRole: 'CLUB_ADMIN' | 'CLUB_MEMBER' =
          bisher?.role === 'CLUB_ADMIN' || teamRole === 'TEAM_ADMIN'
            ? 'CLUB_ADMIN'
            : 'CLUB_MEMBER';
        const nextClubStatus: 'ACTIVE' | 'PENDING' | 'SUSPENDED' =
          bisher?.status === 'ACTIVE' || status === 'ACTIVE' ? 'ACTIVE' : status;
        clubRolleProUser.set(userUuid, {
          role: nextClubRole,
          status: nextClubStatus,
          joinedAt: bisher?.joinedAt ?? joinedAt,
        });
      }
    }

    for (const [userUuid, info] of clubRolleProUser.entries()) {
      await tx.query(
        `INSERT INTO core.club_memberships (id, user_uuid, club_id, role, status, joined_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_uuid, club_id) DO NOTHING`,
        [
          `cmem-${crypto.randomUUID()}`,
          userUuid,
          MIGRATED_V1_CLUB_ID,
          info.role,
          info.status,
          info.joinedAt,
        ]
      );
    }

    // 8. Einladungen migrieren (Klartext-Token aus v0.1 sicher als SHA-256 hash speichern)
    if (await existiertTabelle(tx, altSchema, 'invitations')) {
      const invRes = await tx.query<Record<string, unknown>>(
        `SELECT * FROM "${altSchema}".invitations`
      );
      for (const inv of invRes.rows) {
        const rawToken = String(inv.token ?? inv.token_hash ?? '').trim();
        if (!rawToken) continue;
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        const teamIdRaw = inv.team_id ? String(inv.team_id).trim() : null;
        const teamId = teamIdRaw && migrierteTeamIds.has(teamIdRaw) ? teamIdRaw : null;

        await tx.query(
          `INSERT INTO core.invitations (
             id, token_hash, club_id, team_id, club_role, team_role,
             groups, target_email, requires_approval, expires_at, active, created_at
           ) VALUES ($1, $2, $3, $4, 'CLUB_MEMBER', $5, $6::jsonb, $7, $8, $9, $10, $11)
           ON CONFLICT (token_hash) DO NOTHING`,
          [
            String(inv.id ?? `inv-${crypto.randomUUID()}`),
            tokenHash,
            MIGRATED_V1_CLUB_ID,
            teamId,
            mappeV1Rolle(inv.role),
            JSON.stringify(parseStringListe(inv.units)),
            typeof inv.target_email === 'string' && inv.target_email.trim()
              ? inv.target_email.trim().toLowerCase()
              : null,
            Boolean(inv.requires_approval),
            isoOderJetzt(inv.expires_at),
            Boolean(inv.active),
            isoOderJetzt(inv.created_at),
          ]
        );
      }
    }

    // 9. System-Settings (`key` -> `setting_key`) migrieren
    let einstellungenMigriert = 0;
    if (await existiertTabelle(tx, altSchema, 'system_settings')) {
      const settingsRes = await tx.query<Record<string, unknown>>(
        `SELECT * FROM "${altSchema}".system_settings`
      );
      for (const s of settingsRes.rows) {
        const key = String(s.setting_key ?? s.key ?? '').trim();
        if (!key) continue;
        await tx.query(
          `INSERT INTO core.system_settings (setting_key, value_json, updated_at)
           VALUES ($1, $2::jsonb, $3)
           ON CONFLICT (setting_key) DO NOTHING`,
          [key, JSON.stringify(parseJsonWert(s.value_json) ?? {}), isoOderJetzt(s.updated_at)]
        );
        einstellungenMigriert += 1;
      }
    }

    // 10. Benachrichtigungen migrieren
    let benachrichtigungenMigriert = 0;
    if (await existiertTabelle(tx, altSchema, 'notifications')) {
      const ntfRes = await tx.query<Record<string, unknown>>(
        `SELECT * FROM "${altSchema}".notifications`
      );
      for (const n of ntfRes.rows) {
        const userUuid = String(n.user_uuid ?? '').trim();
        if (!migrierteUserUuids.has(userUuid)) continue;
        const teamIdRaw = n.team_id ? String(n.team_id).trim() : null;
        const teamId = teamIdRaw && migrierteTeamIds.has(teamIdRaw) ? teamIdRaw : null;
        const prioRaw = String(n.priority ?? 'info');
        const priority =
          prioRaw === 'warning' || prioRaw === 'urgent' ? prioRaw : 'info';

        await tx.query(
          `INSERT INTO core.notifications (
             id, user_uuid, club_id, team_id, source_plugin_id, event_type,
             title, message, link_path, priority, metadata_json, read_at, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13)
           ON CONFLICT (id) DO NOTHING`,
          [
            String(n.id ?? `ntf-${crypto.randomUUID()}`),
            userUuid,
            MIGRATED_V1_CLUB_ID,
            teamId,
            String(n.source_plugin_id ?? 'core'),
            String(n.event_type ?? 'system'),
            String(n.title ?? ''),
            String(n.message ?? ''),
            typeof n.link_path === 'string' && n.link_path ? n.link_path : null,
            priority,
            JSON.stringify(parseJsonObjekt(n.metadata_json)),
            n.read_at ? isoOderJetzt(n.read_at) : null,
            isoOderJetzt(n.created_at),
          ]
        );
        benachrichtigungenMigriert += 1;
      }
    }

    // 11. Installierte Plugins & Team-Module migrieren (SDK-v1.0-Plugins sicher deaktiviert halten)
    const migriertePluginIds = new Set<string>();
    let pluginsMigriert = 0;
    if (await existiertTabelle(tx, altSchema, 'installed_plugins')) {
      const plgRes = await tx.query<Record<string, unknown>>(
        `SELECT * FROM "${altSchema}".installed_plugins`
      );
      for (const p of plgRes.rows) {
        const pluginId = String(p.plugin_id ?? '').trim();
        if (!pluginId) continue;
        const manifest = parseJsonObjekt(p.manifest_json);
        const version =
          String(p.installed_version ?? manifest.version ?? p.release_tag ?? '0.1.0').trim() ||
          '0.1.0';
        const istSdkV2 = manifest.sdkVersion === '2.0';
        const lastError = istSdkV2
          ? (typeof p.last_error === 'string' ? p.last_error : null)
          : 'Aus v0.1 (SDK v1.0) migriert – bitte ein SDK-v2.0-Archiv installieren.';

        await tx.query(
          `INSERT INTO core.installed_plugins (
             plugin_id, version, previous_version, manifest_json, enabled_globally,
             approved_capabilities, source_url, sha256, installed_at, last_error
           ) VALUES ($1, $2, $3, $4::jsonb, $5, '[]'::jsonb, $6, $7, $8, $9)
           ON CONFLICT (plugin_id) DO NOTHING`,
          [
            pluginId,
            version,
            typeof p.previous_version === 'string' ? p.previous_version : null,
            JSON.stringify(manifest),
            istSdkV2 ? Boolean(p.enabled_globally) : false,
            typeof p.source === 'string' ? p.source : null,
            typeof p.package_sha256 === 'string' ? p.package_sha256 : null,
            isoOderJetzt(p.installed_at),
            lastError,
          ]
        );
        migriertePluginIds.add(pluginId);
        pluginsMigriert += 1;
      }
    }

    if (await existiertTabelle(tx, altSchema, 'team_modules')) {
      const tmRes = await tx.query<Record<string, unknown>>(
        `SELECT team_id, plugin_id, enabled FROM "${altSchema}".team_modules`
      );
      for (const row of tmRes.rows) {
        const teamId = String(row.team_id ?? '').trim();
        const pluginId = String(row.plugin_id ?? '').trim();
        if (!migrierteTeamIds.has(teamId) || !migriertePluginIds.has(pluginId)) continue;
        await tx.query(
          `INSERT INTO core.scope_modules (scope_type, scope_id, plugin_id, enabled)
           VALUES ('team', $1, $2, $3)
           ON CONFLICT (scope_type, scope_id, plugin_id) DO NOTHING`,
          [teamId, pluginId, Boolean(row.enabled)]
        );
      }
    }

    // 12. Temporäres Alt-Schema nach erfolgreicher Übernahme entfernen & Migrationen verbuchen
    await tx.exec(`DROP SCHEMA "${altSchema}" CASCADE`);

    const v2Checksum = crypto.createHash('sha256').update(v2BaselineSql).digest('hex');
    await tx.query(
      `INSERT INTO core.schema_migrations (migration_name, checksum)
       VALUES ($1, $2)
       ON CONFLICT (migration_name) DO NOTHING`,
      ['000_migrate_v1_to_v2', crypto.createHash('sha256').update('legacy-v1-to-v2').digest('hex')]
    );
    await tx.query(
      `INSERT INTO core.schema_migrations (migration_name, checksum)
       VALUES ($1, $2)
       ON CONFLICT (migration_name) DO NOTHING`,
      [v2BaselineName, v2Checksum]
    );

    return {
      ausgefuehrt: true,
      benutzerMigriert,
      teamsMigriert,
      mitgliedschaftenMigriert,
      benachrichtigungenMigriert,
      einstellungenMigriert,
      pluginsMigriert,
    };
  });
}
