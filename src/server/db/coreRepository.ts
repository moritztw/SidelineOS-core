import crypto from 'node:crypto';
import type {
  CoreStorageDefaultQuota,
  EntityDisplayMode,
  EntityLinkConfig,
  EntityLinkRecord,
  EntityLinkRelation,
  PluginManifest,
  PrivilegiertePluginPermission,
} from '../../sdk/plugin.ts';
import { istPrivilegierteCapability } from '../../sdk/plugin.ts';
import { normalisiereSprache } from '../../shared/i18n.ts';
import { parseSidelineUri } from '../../shared/sidelineUri.ts';
import {
  MAX_SPACE_DEPTH,
  berechneSpeicherStatus,
  hatMindestensGrantPermission,
  hatMindestensSpaceRolle,
  istGueltigerPrincipalRef,
  type BenutzerAccountStatus,
  type BenutzerKonto,
  type BenutzerSpeicherStatus,
  type EffektiveSpaceBerechtigung,
  type EinladungEintrag,
  type GrantPermission,
  type MemberSpaceSummary,
  type MitgliedschaftStatus,
  type NotificationEintrag,
  type NotificationPrioritaet,
  type PluginId,
  type PrincipalRef,
  type ProfilSichtbarkeit,
  type RegistrierungsModus,
  type ResourceGrantRecord,
  type ScopeTyp,
  type SpaceBreadcrumbEintrag,
  type SpaceDepth,
  type SpaceJoinPolicy,
  type SpaceKind,
  type SpaceKontext,
  type SpaceMemberListVisibility,
  type SpaceMitgliedschaft,
  type SpaceRolle,
  type SpaceSpeicherStatus,
  type SpaceStatus,
  type SpaceStorageMode,
  type SpaceVisibility,
  type WartungsModusStatus,
} from '../../shared/types.ts';
import type { CoreDatabaseClient } from './client.ts';

export const STORAGE_DEFAULTS_SETTING_KEY = 'storage.defaults';
export const USER_STORAGE_DEFAULTS_SETTING_KEY = 'storage.user_defaults';
export const MAINTENANCE_MODE_SETTING_KEY = 'system.maintenance';
export const REGISTRATION_MODE_SETTING_KEY = 'auth.registration_mode';
export const ANALYTICS_ENABLED_SETTING_KEY = 'analytics.enabled';

export const DEFAULT_STORAGE_QUOTA_CONFIG: CoreStorageDefaultQuota = {
  defaultQuotaBytes: 25 * 1024 * 1024 * 1024, // 25 GiB
  defaultSoftLimitPercent: 90,
  defaultNodeId: 'default',
};

export const DEFAULT_USER_STORAGE_QUOTA_CONFIG: CoreStorageDefaultQuota = {
  defaultQuotaBytes: 0,
  defaultSoftLimitPercent: 90,
  defaultNodeId: 'default',
};

const MIN_STORAGE_QUOTA_BYTES = 1_048_576; // 1 MiB
const QUALIFIZIERTE_NODE_ID_REGEX = /^[a-z0-9][a-z0-9._:-]{0,127}$/i;
const DRIVER_ID_PREFIX_REGEX = /^[a-z0-9][a-z0-9-]{0,31}$/;
const GUELTIGER_SPACE_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]?$/;

const ERLAUBTE_SPACE_KINDS: readonly SpaceKind[] = [
  'club',
  'department',
  'team',
  'unit',
  'event',
  'group',
  'project',
];
const ERLAUBTE_SPACE_VISIBILITIES: readonly SpaceVisibility[] = ['private', 'org', 'public'];
const ERLAUBTE_JOIN_POLICIES: readonly SpaceJoinPolicy[] = ['invite_only', 'approval', 'open'];
const ERLAUBTE_SPACE_ROLLEN: readonly SpaceRolle[] = ['SPACE_ADMIN', 'STAFF', 'MEMBER', 'GUEST'];
const ERLAUBTE_ENTITY_RELATIONS: readonly EntityLinkRelation[] = [
  'attachment',
  'pin',
  'embed',
  'reference',
];
const ERLAUBTE_ENTITY_DISPLAY_MODES: readonly EntityDisplayMode[] = [
  'chip',
  'card',
  'embed',
  'stage',
];
const MAX_ENTITY_LINK_CONFIG_BYTES = 4096;

function erstelleStatusFehler(status: number, message: string): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

function erstelleValidierungsFehler(message: string): Error & { status: number } {
  return erstelleStatusFehler(400, message);
}

export function validiereQualifizierteStorageNodeId(rawNodeId: string): string {
  const clean = rawNodeId.trim();
  if (!QUALIFIZIERTE_NODE_ID_REGEX.test(clean)) {
    throw erstelleValidierungsFehler(
      'Ungültige Storage-Node-ID (erlaubt: a-z, 0-9, ., _, :, -, max. 128 Zeichen).'
    );
  }
  const trenner = clean.indexOf(':');
  if (trenner !== -1) {
    const driverId = clean.slice(0, trenner);
    const nodeTeil = clean.slice(trenner + 1);
    if (!DRIVER_ID_PREFIX_REGEX.test(driverId) || !nodeTeil || nodeTeil.includes(':')) {
      throw erstelleValidierungsFehler(
        'Ungültige qualifizierte Storage-Node-ID (erwartet: "<driverId>:<nodeId>").'
      );
    }
  }
  return clean;
}

export function normalisiereSpaceSlug(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!slug || !GUELTIGER_SPACE_SLUG_REGEX.test(slug)) {
    throw erstelleValidierungsFehler(
      'Ungültiger Space-Slug (erlaubt: a-z, 0-9, Bindestrich, max. 64 Zeichen).'
    );
  }
  return slug;
}

export interface BenutzerMitHash {
  konto: BenutzerKonto;
  passwordHash: string;
}

export interface InstalliertesPluginDatensatz {
  pluginId: PluginId;
  version: string;
  previousVersion: string | null;
  activeInstallDir: string;
  previousInstallDir: string | null;
  manifest: PluginManifest;
  enabledGlobally: boolean;
  approvedCapabilities: PrivilegiertePluginPermission[];
  pendingCapabilities: PrivilegiertePluginPermission[];
  sourceUrl: string | null;
  sha256: string | null;
  installedAt: string;
  lastError: string | null;
}

function isoString(raw: unknown): string {
  if (raw instanceof Date) return raw.toISOString();
  if (typeof raw === 'string') return raw;
  return new Date().toISOString();
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((e): e is string => typeof e === 'string' && e.trim().length > 0);
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((e): e is string => typeof e === 'string' && e.trim().length > 0);
      }
    } catch {
      return [];
    }
  }
  return [];
}

function mapUserRow(row: Record<string, unknown>): BenutzerMitHash {
  const rawStatus = String(row.account_status ?? 'ACTIVE');
  const accountStatus: BenutzerAccountStatus =
    rawStatus === 'SUSPENDED' || rawStatus === 'DELETED' ? rawStatus : 'ACTIVE';
  const rawVisibility = String(row.profile_visibility ?? 'private');
  const profileVisibility: ProfilSichtbarkeit =
    rawVisibility === 'public' || rawVisibility === 'authenticated' ? rawVisibility : 'private';

  const quotaRaw = row.storage_quota_bytes;
  const quotaBytes = quotaRaw === null || quotaRaw === undefined ? null : Number(quotaRaw);
  const usedBytes = Number(row.storage_used_bytes ?? 0);
  const softLimitPercent = Number(row.storage_soft_limit_percent ?? 90);
  const nodeId = String(row.storage_node_id ?? 'default');

  return {
    konto: {
      uuid: String(row.uuid),
      benutzername: String(row.username),
      vollerName: String(row.display_name),
      email: String(row.email),
      istSysadmin: Boolean(row.is_sysadmin),
      accountStatus,
      profileVisibility,
      speicher: berechneSpeicherStatus({
        nodeId,
        quotaBytes,
        usedBytes,
        softLimitPercent,
      }),
      preferredLocale: normalisiereSprache(String(row.preferred_locale ?? 'de'), 'de'),
      ...(typeof row.preferred_theme === 'string' && row.preferred_theme
        ? { preferredTheme: row.preferred_theme }
        : {}),
      ...(typeof row.actor_uri === 'string' && row.actor_uri
        ? { actorUri: row.actor_uri }
        : { actorUri: null }),
      ...(typeof row.home_instance === 'string' && row.home_instance
        ? { homeInstance: row.home_instance }
        : { homeInstance: null }),
      metadata: parseJsonObject(row.metadata),
      erstelltAm: isoString(row.created_at),
    },
    passwordHash: String(row.password_hash ?? ''),
  };
}

function mapSpaceRow(row: Record<string, unknown>): SpaceKontext {
  const rawDepth = Number(row.depth ?? 0);
  const depth = (Math.max(0, Math.min(MAX_SPACE_DEPTH, Math.floor(rawDepth))) as SpaceDepth);
  const rawKind = String(row.kind ?? 'group') as SpaceKind;
  const kind: SpaceKind = ERLAUBTE_SPACE_KINDS.includes(rawKind) ? rawKind : 'group';
  const rawVis = String(row.visibility ?? 'private') as SpaceVisibility;
  const visibility: SpaceVisibility = ERLAUBTE_SPACE_VISIBILITIES.includes(rawVis)
    ? rawVis
    : 'private';
  const rawJoin = String(row.join_policy ?? 'invite_only') as SpaceJoinPolicy;
  const joinPolicy: SpaceJoinPolicy = ERLAUBTE_JOIN_POLICIES.includes(rawJoin)
    ? rawJoin
    : 'invite_only';
  const memberListVisibility: SpaceMemberListVisibility =
    row.member_list_visibility === 'admins_only' ? 'admins_only' : 'members';
  const rawStatus = String(row.status ?? 'ACTIVE');
  const status: SpaceStatus =
    rawStatus === 'ARCHIVED' || rawStatus === 'LOCKED' ? rawStatus : 'ACTIVE';
  const storageMode: SpaceStorageMode =
    row.storage_mode === 'own' || !row.parent_space_id ? 'own' : 'inherit_parent';

  const quotaRaw = row.storage_quota_bytes;
  const quotaBytes = quotaRaw === null || quotaRaw === undefined ? null : Number(quotaRaw);
  const usedBytes = Number(row.storage_used_bytes ?? 0);
  const softLimitPercent = Number(row.storage_soft_limit_percent ?? 90);
  const nodeId = String(row.storage_node_id ?? 'default');

  return {
    id: String(row.id),
    parentSpaceId: row.parent_space_id ? String(row.parent_space_id) : null,
    rootSpaceId: String(row.root_space_id ?? row.id),
    depth,
    slug: String(row.slug),
    name: String(row.name),
    kind,
    description: typeof row.description === 'string' ? row.description : '',
    accentColor: String(row.accent_color ?? '#F59E0B'),
    visibility,
    joinPolicy,
    memberListVisibility,
    status,
    lockOwnerNode: typeof row.lock_owner_node === 'string' ? row.lock_owner_node : null,
    lockExpiresAt: row.lock_expires_at ? isoString(row.lock_expires_at) : null,
    inheritParentAdmins: row.inherit_parent_admins !== false,
    storageMode,
    speicher: berechneSpeicherStatus({
      nodeId,
      quotaBytes,
      usedBytes,
      softLimitPercent,
    }),
    legacyClubId: typeof row.legacy_club_id === 'string' ? row.legacy_club_id : null,
    legacyTeamId: typeof row.legacy_team_id === 'string' ? row.legacy_team_id : null,
    actorUri: typeof row.actor_uri === 'string' ? row.actor_uri : null,
    homeInstance: typeof row.home_instance === 'string' ? row.home_instance : null,
    metadata: parseJsonObject(row.metadata),
    createdBy: typeof row.created_by === 'string' ? row.created_by : null,
    createdAt: isoString(row.created_at),
  };
}

function mapSpaceMembershipRow(row: Record<string, unknown>): SpaceMitgliedschaft {
  const rawRole = String(row.role ?? 'MEMBER') as SpaceRolle;
  const rolle: SpaceRolle = ERLAUBTE_SPACE_ROLLEN.includes(rawRole) ? rawRole : 'MEMBER';
  return {
    id: String(row.id),
    userUuid: String(row.user_uuid),
    spaceId: String(row.space_id),
    rolle,
    tags: parseStringArray(row.tags),
    status: (row.status as MitgliedschaftStatus) ?? 'ACTIVE',
    beigetretenAm: isoString(row.joined_at),
  };
}

function mapInvitationRow(row: Record<string, unknown>): EinladungEintrag {
  const rawRole = String(row.role ?? 'MEMBER') as SpaceRolle;
  const rolle: SpaceRolle = ERLAUBTE_SPACE_ROLLEN.includes(rawRole) ? rawRole : 'MEMBER';
  return {
    id: String(row.id),
    spaceId: String(row.space_id),
    rolle,
    tags: parseStringArray(row.tags),
    alsoJoinRoot: row.also_join_root !== false,
    ...(typeof row.target_email === 'string' && row.target_email
      ? { zielEmail: row.target_email }
      : {}),
    bestaetigungErforderlich: Boolean(row.requires_approval),
    gueltigBis: isoString(row.expires_at),
    aktiv: Boolean(row.active),
    erstelltAm: isoString(row.created_at),
  };
}

function mapResourceGrantRow(row: Record<string, unknown>): ResourceGrantRecord {
  const perm = String(row.permission ?? 'read');
  const permission: GrantPermission =
    perm === 'write' || perm === 'comment' ? perm : 'read';
  return {
    id: String(row.id),
    pluginId: String(row.plugin_id),
    resourceType: String(row.resource_type),
    resourceId: String(row.resource_id),
    ownerPrincipal: String(row.owner_principal) as PrincipalRef,
    granteePrincipal: String(row.grantee_principal) as PrincipalRef,
    permission,
    grantedBy: typeof row.granted_by === 'string' ? row.granted_by : null,
    expiresAt: row.expires_at ? isoString(row.expires_at) : null,
    createdAt: isoString(row.created_at),
  };
}

function mapPluginRow(row: Record<string, unknown>): InstalliertesPluginDatensatz {
  const manifestRaw =
    typeof row.manifest_json === 'string'
      ? (JSON.parse(row.manifest_json) as PluginManifest)
      : (row.manifest_json as PluginManifest);

  const approved = parseStringArray(row.approved_capabilities).filter((c) =>
    istPrivilegierteCapability(c as PrivilegiertePluginPermission)
  ) as PrivilegiertePluginPermission[];

  const pending = parseStringArray(row.pending_capabilities).filter((c) =>
    istPrivilegierteCapability(c as PrivilegiertePluginPermission)
  ) as PrivilegiertePluginPermission[];

  const version = String(row.version);
  const previousVersion = row.previous_version ? String(row.previous_version) : null;

  return {
    pluginId: String(row.plugin_id),
    version,
    previousVersion,
    activeInstallDir:
      typeof row.active_install_dir === 'string' && row.active_install_dir.trim()
        ? row.active_install_dir.trim()
        : version,
    previousInstallDir:
      typeof row.previous_install_dir === 'string' && row.previous_install_dir.trim()
        ? row.previous_install_dir.trim()
        : previousVersion,
    manifest: manifestRaw,
    enabledGlobally: Boolean(row.enabled_globally),
    approvedCapabilities: approved,
    pendingCapabilities: pending,
    sourceUrl: row.source_url ? String(row.source_url) : null,
    sha256: row.sha256 ? String(row.sha256) : null,
    installedAt: isoString(row.installed_at),
    lastError: row.last_error ? String(row.last_error) : null,
  };
}

function mapNotificationRow(row: Record<string, unknown>): NotificationEintrag {
  return {
    id: String(row.id),
    userUuid: String(row.user_uuid),
    ...(row.space_id ? { spaceId: String(row.space_id) } : {}),
    sourcePluginId: String(row.source_plugin_id ?? 'core'),
    eventType: String(row.event_type),
    title: String(row.title),
    message: String(row.message),
    ...(row.link_path ? { linkPath: String(row.link_path) } : {}),
    priority: (row.priority as NotificationPrioritaet) ?? 'info',
    metadata: parseJsonObject(row.metadata_json),
    ...(row.read_at ? { readAt: isoString(row.read_at) } : {}),
    createdAt: isoString(row.created_at),
  };
}

function mapEntityLinkRow(row: Record<string, unknown>): EntityLinkRecord {
  const relationRaw = String(row.relation ?? 'attachment') as EntityLinkRelation;
  const displayModeRaw = String(row.display_mode ?? 'card') as EntityDisplayMode;
  return {
    id: String(row.id),
    scopeType: row.scope_type === 'space' ? 'space' : 'user',
    scopeId: String(row.scope_id),
    sourceUri: String(row.source_uri),
    targetUri: String(row.target_uri),
    relation: ERLAUBTE_ENTITY_RELATIONS.includes(relationRaw) ? relationRaw : 'attachment',
    displayMode: ERLAUBTE_ENTITY_DISPLAY_MODES.includes(displayModeRaw) ? displayModeRaw : 'card',
    sortOrder: Number.isFinite(Number(row.sort_order)) ? Math.trunc(Number(row.sort_order)) : 0,
    config: parseJsonObject(row.config_json) as EntityLinkConfig,
    originInstance: row.origin_instance ? String(row.origin_instance) : null,
    createdBy: String(row.created_by),
    createdAt: isoString(row.created_at),
    updatedAt: isoString(row.updated_at),
  };
}

function normalisiereEntityLinkConfig(raw: EntityLinkConfig | undefined): EntityLinkConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const serialized = JSON.stringify(raw);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_ENTITY_LINK_CONFIG_BYTES) {
    throw erstelleValidierungsFehler(
      `Entity-Link-Konfiguration überschreitet das Limit von ${MAX_ENTITY_LINK_CONFIG_BYTES} Bytes.`
    );
  }
  return JSON.parse(serialized) as EntityLinkConfig;
}

export function hashEinladungsToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

/**
 * Micro-Kernel-Repository für SidelineOS v0.3.0 (Unified Space Model, Principal Grants, Analytics).
 */
export class CoreRepository {
  constructor(
    private readonly db: CoreDatabaseClient,
    private readonly envDefaultSpaceQuotaBytes?: number
  ) {}

  // ---- Benutzer & Sessions ----

  async zaehleBenutzer(): Promise<number> {
    const res = await this.db.query<{ anzahl: string | number }>(
      `SELECT COUNT(*)::int AS anzahl FROM core.users`
    );
    return Number(res.rows[0]?.anzahl ?? 0);
  }

  async listeBenutzer(): Promise<BenutzerKonto[]> {
    const res = await this.db.query(`SELECT * FROM core.users ORDER BY created_at ASC`);
    return res.rows.map((r) => mapUserRow(r).konto);
  }

  async findeBenutzerNachUuid(uuid: string): Promise<BenutzerMitHash | null> {
    const res = await this.db.query(`SELECT * FROM core.users WHERE uuid = $1 LIMIT 1`, [uuid]);
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async findeBenutzerNachLogin(kennung: string): Promise<BenutzerMitHash | null> {
    const norm = kennung.trim().toLowerCase();
    const res = await this.db.query(
      `SELECT * FROM core.users WHERE LOWER(username) = $1 OR LOWER(email) = $1 LIMIT 1`,
      [norm]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async findeBenutzerNachBenutzername(username: string): Promise<BenutzerMitHash | null> {
    const norm = username.trim().toLowerCase();
    const res = await this.db.query(
      `SELECT * FROM core.users WHERE LOWER(username) = $1 LIMIT 1`,
      [norm]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async erstelleBenutzer(
    input: {
      uuid?: string;
      benutzername: string;
      vollerName: string;
      email: string;
      istSysadmin?: boolean;
      profileVisibility?: ProfilSichtbarkeit;
      storageNodeId?: string;
      storageQuotaBytes?: number | null;
      storageSoftLimitPercent?: number;
      preferredLocale?: string;
      preferredTheme?: string | null;
      actorUri?: string | null;
      homeInstance?: string | null;
      metadata?: Record<string, unknown>;
    },
    passwordHash: string
  ): Promise<BenutzerKonto> {
    const uuid = input.uuid ?? `usr-${crypto.randomUUID()}`;
    const brauchtStorageDefaults =
      input.storageQuotaBytes === undefined ||
      input.storageSoftLimitPercent === undefined ||
      !input.storageNodeId?.trim();
    const userDefaults = brauchtStorageDefaults
      ? await this.holeStandardUserSpeicherQuota()
      : null;

    const storageNodeId = input.storageNodeId?.trim()
      ? validiereQualifizierteStorageNodeId(input.storageNodeId)
      : (userDefaults?.defaultNodeId ?? DEFAULT_USER_STORAGE_QUOTA_CONFIG.defaultNodeId ?? 'default');
    const storageQuotaBytes =
      input.storageQuotaBytes !== undefined
        ? input.storageQuotaBytes
        : (userDefaults?.defaultQuotaBytes ?? 0);
    const storageSoftLimitPercent =
      input.storageSoftLimitPercent !== undefined
        ? Math.max(50, Math.min(99, Math.floor(input.storageSoftLimitPercent)))
        : (userDefaults?.defaultSoftLimitPercent ?? 90);

    const visibility: ProfilSichtbarkeit =
      input.profileVisibility === 'public' || input.profileVisibility === 'authenticated'
        ? input.profileVisibility
        : 'private';

    const res = await this.db.query(
      `INSERT INTO core.users (
         uuid, username, display_name, email, password_hash,
         is_sysadmin, account_status, profile_visibility,
         storage_node_id, storage_quota_bytes, storage_soft_limit_percent,
         preferred_locale, preferred_theme, actor_uri, home_instance, metadata
       ) VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb)
       RETURNING *`,
      [
        uuid,
        input.benutzername.trim().toLowerCase(),
        input.vollerName.trim(),
        input.email.trim().toLowerCase(),
        passwordHash,
        Boolean(input.istSysadmin),
        visibility,
        storageNodeId,
        storageQuotaBytes,
        storageSoftLimitPercent,
        normalisiereSprache(input.preferredLocale, 'de'),
        input.preferredTheme ?? null,
        input.actorUri?.trim() || null,
        input.homeInstance?.trim() || null,
        JSON.stringify(input.metadata ?? {}),
      ]
    );
    return mapUserRow(res.rows[0]).konto;
  }

  async aktualisiereBenutzer(
    uuid: string,
    patch: {
      vollerName?: string;
      email?: string;
      istSysadmin?: boolean;
      accountStatus?: BenutzerAccountStatus;
      profileVisibility?: ProfilSichtbarkeit;
      preferredLocale?: string;
      preferredTheme?: string | null;
      actorUri?: string | null;
      homeInstance?: string | null;
      metadata?: Record<string, unknown>;
      passwordHash?: string;
    }
  ): Promise<BenutzerKonto | null> {
    const vorhanden = await this.findeBenutzerNachUuid(uuid);
    if (!vorhanden) return null;

    const next = {
      vollerName: patch.vollerName?.trim() || vorhanden.konto.vollerName,
      email: patch.email?.trim().toLowerCase() || vorhanden.konto.email,
      istSysadmin:
        typeof patch.istSysadmin === 'boolean' ? patch.istSysadmin : vorhanden.konto.istSysadmin,
      accountStatus: patch.accountStatus ?? vorhanden.konto.accountStatus ?? 'ACTIVE',
      profileVisibility: patch.profileVisibility ?? vorhanden.konto.profileVisibility ?? 'private',
      preferredLocale: patch.preferredLocale
        ? normalisiereSprache(patch.preferredLocale, vorhanden.konto.preferredLocale)
        : vorhanden.konto.preferredLocale,
      preferredTheme:
        patch.preferredTheme === undefined
          ? vorhanden.konto.preferredTheme ?? null
          : patch.preferredTheme,
      actorUri:
        patch.actorUri === undefined ? vorhanden.konto.actorUri ?? null : patch.actorUri,
      homeInstance:
        patch.homeInstance === undefined
          ? vorhanden.konto.homeInstance ?? null
          : patch.homeInstance,
      metadata: patch.metadata ?? vorhanden.konto.metadata,
      passwordHash: patch.passwordHash ?? vorhanden.passwordHash,
    };

    const res = await this.db.query(
      `UPDATE core.users
       SET display_name = $2,
           email = $3,
           is_sysadmin = $4,
           account_status = $5,
           profile_visibility = $6,
           preferred_locale = $7,
           preferred_theme = $8,
           actor_uri = $9,
           home_instance = $10,
           metadata = $11::jsonb,
           password_hash = $12
       WHERE uuid = $1
       RETURNING *`,
      [
        uuid,
        next.vollerName,
        next.email,
        next.istSysadmin,
        next.accountStatus,
        next.profileVisibility,
        next.preferredLocale,
        next.preferredTheme,
        next.actorUri,
        next.homeInstance,
        JSON.stringify(next.metadata),
        next.passwordHash,
      ]
    );

    if (next.accountStatus !== 'ACTIVE') {
      await this.loescheAlleSessionsFuerUser(uuid);
    }

    return res.rows[0] ? mapUserRow(res.rows[0]).konto : null;
  }

  async loescheBenutzerDsgvo(uuid: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const principal = `user:${uuid}`;
      await tx.query(
        `DELETE FROM core.resource_grants
         WHERE grantee_principal = $1 OR owner_principal = $1`,
        [principal]
      );
      await tx.query(
        `DELETE FROM core.scope_modules WHERE scope_type = 'user' AND scope_id = $1`,
        [uuid]
      );
      const res = await tx.query(`DELETE FROM core.users WHERE uuid = $1`, [uuid]);
      return res.rowCount > 0;
    });
  }

  async setzePasswortResetToken(
    userUuid: string,
    tokenHash: string,
    expiresAtIso: string
  ): Promise<boolean> {
    const res = await this.db.query(
      `UPDATE core.users
       SET password_reset_token_hash = $2,
           password_reset_expires_at = $3
       WHERE uuid = $1`,
      [userUuid, tokenHash, expiresAtIso]
    );
    return res.rowCount > 0;
  }

  async findeBenutzerNachPasswortResetToken(tokenHash: string): Promise<BenutzerMitHash | null> {
    const res = await this.db.query(
      `SELECT * FROM core.users
       WHERE password_reset_token_hash = $1
         AND password_reset_expires_at > NOW()
         AND account_status = 'ACTIVE'
       LIMIT 1`,
      [tokenHash]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async loeschePasswortResetToken(userUuid: string): Promise<void> {
    await this.db.query(
      `UPDATE core.users
       SET password_reset_token_hash = NULL,
           password_reset_expires_at = NULL
       WHERE uuid = $1`,
      [userUuid]
    );
  }

  async holeStandardUserSpeicherQuota(): Promise<CoreStorageDefaultQuota> {
    const gespeichert = await this.holeSystemSetting<Partial<CoreStorageDefaultQuota>>(
      USER_STORAGE_DEFAULTS_SETTING_KEY
    );
    if (!gespeichert || typeof gespeichert !== 'object') {
      return { ...DEFAULT_USER_STORAGE_QUOTA_CONFIG };
    }

    const defaultQuotaBytes =
      gespeichert.defaultQuotaBytes === null
        ? null
        : typeof gespeichert.defaultQuotaBytes === 'number' &&
            Number.isSafeInteger(gespeichert.defaultQuotaBytes) &&
            gespeichert.defaultQuotaBytes >= 0
          ? gespeichert.defaultQuotaBytes
          : 0;

    const defaultSoftLimitPercent =
      typeof gespeichert.defaultSoftLimitPercent === 'number' &&
      Number.isInteger(gespeichert.defaultSoftLimitPercent) &&
      gespeichert.defaultSoftLimitPercent >= 50 &&
      gespeichert.defaultSoftLimitPercent <= 99
        ? gespeichert.defaultSoftLimitPercent
        : 90;

    let defaultNodeId = 'default';
    if (typeof gespeichert.defaultNodeId === 'string' && gespeichert.defaultNodeId.trim()) {
      try {
        defaultNodeId = validiereQualifizierteStorageNodeId(gespeichert.defaultNodeId);
      } catch {
        defaultNodeId = 'default';
      }
    }

    return { defaultQuotaBytes, defaultSoftLimitPercent, defaultNodeId };
  }

  async speichereStandardUserSpeicherQuota(
    config: CoreStorageDefaultQuota
  ): Promise<CoreStorageDefaultQuota> {
    if (!config || typeof config !== 'object') {
      throw erstelleValidierungsFehler('Ungültige Benutzer-Standard-Speicherkonfiguration.');
    }

    let defaultQuotaBytes: number | null;
    if (config.defaultQuotaBytes === null) {
      defaultQuotaBytes = null;
    } else if (
      typeof config.defaultQuotaBytes === 'number' &&
      Number.isSafeInteger(config.defaultQuotaBytes) &&
      config.defaultQuotaBytes >= 0 &&
      config.defaultQuotaBytes <= Number.MAX_SAFE_INTEGER
    ) {
      defaultQuotaBytes = config.defaultQuotaBytes;
    } else {
      throw erstelleValidierungsFehler(
        'defaultQuotaBytes für Benutzer muss null (unbegrenzt) oder >= 0 sein.'
      );
    }

    if (
      typeof config.defaultSoftLimitPercent !== 'number' ||
      !Number.isInteger(config.defaultSoftLimitPercent) ||
      config.defaultSoftLimitPercent < 50 ||
      config.defaultSoftLimitPercent > 99
    ) {
      throw erstelleValidierungsFehler(
        'defaultSoftLimitPercent muss eine Ganzzahl zwischen 50 und 99 sein.'
      );
    }

    const defaultNodeId =
      config.defaultNodeId !== undefined && config.defaultNodeId.trim().length > 0
        ? validiereQualifizierteStorageNodeId(config.defaultNodeId)
        : 'default';

    const validiert: CoreStorageDefaultQuota = {
      defaultQuotaBytes,
      defaultSoftLimitPercent: config.defaultSoftLimitPercent,
      defaultNodeId,
    };
    await this.speichereSystemSetting(USER_STORAGE_DEFAULTS_SETTING_KEY, validiert);
    return validiert;
  }

  async setzeUserSpeicherQuota(
    userUuid: string,
    params: { quotaBytes: number | null; softLimitPercent?: number }
  ): Promise<BenutzerSpeicherStatus | null> {
    const vorhanden = await this.findeBenutzerNachUuid(userUuid);
    if (!vorhanden) return null;
    const soft =
      params.softLimitPercent !== undefined
        ? Math.max(50, Math.min(99, Math.floor(params.softLimitPercent)))
        : (vorhanden.konto.speicher?.softLimitPercent ?? 90);
    const quota = params.quotaBytes === null ? null : Math.max(0, Math.floor(params.quotaBytes));

    const res = await this.db.query(
      `UPDATE core.users
       SET storage_quota_bytes = $2, storage_soft_limit_percent = $3
       WHERE uuid = $1
       RETURNING *`,
      [userUuid, quota, soft]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]).konto.speicher ?? null : null;
  }

  async setzeUserStorageNode(userUuid: string, nodeId: string): Promise<BenutzerSpeicherStatus | null> {
    const clean = validiereQualifizierteStorageNodeId(nodeId);
    const res = await this.db.query(
      `UPDATE core.users SET storage_node_id = $2 WHERE uuid = $1 RETURNING *`,
      [userUuid, clean]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]).konto.speicher ?? null : null;
  }

  async passeUserSpeicherVerbrauchAn(
    userUuid: string,
    deltaBytes: number
  ): Promise<BenutzerSpeicherStatus | null> {
    const delta = Math.trunc(deltaBytes);
    const res = await this.db.query(
      `UPDATE core.users
       SET storage_used_bytes = GREATEST(0, storage_used_bytes + $2)
       WHERE uuid = $1
       RETURNING *`,
      [userUuid, delta]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]).konto.speicher ?? null : null;
  }

  async setzeExaktenUserSpeicherVerbrauch(
    userUuid: string,
    exactUsedBytes: number
  ): Promise<BenutzerSpeicherStatus | null> {
    const bytes = Math.max(0, Math.floor(exactUsedBytes));
    const res = await this.db.query(
      `UPDATE core.users SET storage_used_bytes = $2 WHERE uuid = $1 RETURNING *`,
      [userUuid, bytes]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]).konto.speicher ?? null : null;
  }

  async erstelleSession(tokenHash: string, userUuid: string, expiresAtIso: string): Promise<void> {
    await this.db.query(
      `INSERT INTO core.sessions (token_hash, user_uuid, expires_at) VALUES ($1, $2, $3)`,
      [tokenHash, userUuid, expiresAtIso]
    );
  }

  async findeAktiveSession(
    tokenHash: string
  ): Promise<{ tokenHash: string; userUuid: string; expiresAt: string } | null> {
    const res = await this.db.query(
      `SELECT token_hash, user_uuid, expires_at
       FROM core.sessions
       WHERE token_hash = $1 AND expires_at > NOW()
       LIMIT 1`,
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      tokenHash: String(row.token_hash),
      userUuid: String(row.user_uuid),
      expiresAt: isoString(row.expires_at),
    };
  }

  async loescheSession(tokenHash: string): Promise<void> {
    await this.db.query(`DELETE FROM core.sessions WHERE token_hash = $1`, [tokenHash]);
  }

  async loescheAlleSessionsFuerUser(userUuid: string): Promise<void> {
    await this.db.query(`DELETE FROM core.sessions WHERE user_uuid = $1`, [userUuid]);
  }

  // ---- Standard-Speicherquota für Spaces ----

  private holeEnvFallbackStandardQuota(): CoreStorageDefaultQuota {
    let fallbackBytes = DEFAULT_STORAGE_QUOTA_CONFIG.defaultQuotaBytes;
    const kandidat =
      this.envDefaultSpaceQuotaBytes ??
      (process.env.DEFAULT_CLUB_STORAGE_QUOTA_BYTES?.trim()
        ? Number(process.env.DEFAULT_CLUB_STORAGE_QUOTA_BYTES.trim())
        : NaN);
    if (Number.isSafeInteger(kandidat) && kandidat >= MIN_STORAGE_QUOTA_BYTES) {
      fallbackBytes = kandidat;
    }
    return {
      defaultQuotaBytes: fallbackBytes,
      defaultSoftLimitPercent: DEFAULT_STORAGE_QUOTA_CONFIG.defaultSoftLimitPercent,
      defaultNodeId: DEFAULT_STORAGE_QUOTA_CONFIG.defaultNodeId,
    };
  }

  async holeStandardSpeicherQuota(): Promise<CoreStorageDefaultQuota> {
    const fallback = this.holeEnvFallbackStandardQuota();
    const gespeichert = await this.holeSystemSetting<Partial<CoreStorageDefaultQuota>>(
      STORAGE_DEFAULTS_SETTING_KEY
    );
    if (!gespeichert || typeof gespeichert !== 'object') {
      return fallback;
    }

    const defaultQuotaBytes =
      gespeichert.defaultQuotaBytes === null
        ? null
        : typeof gespeichert.defaultQuotaBytes === 'number' &&
            Number.isSafeInteger(gespeichert.defaultQuotaBytes) &&
            gespeichert.defaultQuotaBytes >= MIN_STORAGE_QUOTA_BYTES
          ? gespeichert.defaultQuotaBytes
          : fallback.defaultQuotaBytes;

    const defaultSoftLimitPercent =
      typeof gespeichert.defaultSoftLimitPercent === 'number' &&
      Number.isInteger(gespeichert.defaultSoftLimitPercent) &&
      gespeichert.defaultSoftLimitPercent >= 50 &&
      gespeichert.defaultSoftLimitPercent <= 99
        ? gespeichert.defaultSoftLimitPercent
        : fallback.defaultSoftLimitPercent;

    let defaultNodeId = fallback.defaultNodeId ?? 'default';
    if (typeof gespeichert.defaultNodeId === 'string' && gespeichert.defaultNodeId.trim()) {
      try {
        defaultNodeId = validiereQualifizierteStorageNodeId(gespeichert.defaultNodeId);
      } catch {
        defaultNodeId = fallback.defaultNodeId ?? 'default';
      }
    }

    return { defaultQuotaBytes, defaultSoftLimitPercent, defaultNodeId };
  }

  async speichereStandardSpeicherQuota(
    config: CoreStorageDefaultQuota
  ): Promise<CoreStorageDefaultQuota> {
    if (!config || typeof config !== 'object') {
      throw erstelleValidierungsFehler('Ungültige Standard-Speicherkonfiguration.');
    }

    let defaultQuotaBytes: number | null;
    if (config.defaultQuotaBytes === null) {
      defaultQuotaBytes = null;
    } else if (
      typeof config.defaultQuotaBytes === 'number' &&
      Number.isSafeInteger(config.defaultQuotaBytes) &&
      config.defaultQuotaBytes >= MIN_STORAGE_QUOTA_BYTES &&
      config.defaultQuotaBytes <= Number.MAX_SAFE_INTEGER
    ) {
      defaultQuotaBytes = config.defaultQuotaBytes;
    } else {
      throw erstelleValidierungsFehler(
        `defaultQuotaBytes muss null oder eine Ganzzahl >= ${MIN_STORAGE_QUOTA_BYTES} (1 MiB) sein.`
      );
    }

    if (
      typeof config.defaultSoftLimitPercent !== 'number' ||
      !Number.isInteger(config.defaultSoftLimitPercent) ||
      config.defaultSoftLimitPercent < 50 ||
      config.defaultSoftLimitPercent > 99
    ) {
      throw erstelleValidierungsFehler(
        'defaultSoftLimitPercent muss eine Ganzzahl zwischen 50 und 99 sein.'
      );
    }

    const defaultNodeId =
      config.defaultNodeId !== undefined && config.defaultNodeId.trim().length > 0
        ? validiereQualifizierteStorageNodeId(config.defaultNodeId)
        : 'default';

    const validiert: CoreStorageDefaultQuota = {
      defaultQuotaBytes,
      defaultSoftLimitPercent: config.defaultSoftLimitPercent,
      defaultNodeId,
    };
    await this.speichereSystemSetting(STORAGE_DEFAULTS_SETTING_KEY, validiert);
    return validiert;
  }

  // ---- Unified Spaces (Tiefe 0..3, zyklenfreier Baum) ----

  async listeSpaces(optionen: {
    parentSpaceId?: string | null;
    rootSpaceId?: string;
    includeArchived?: boolean;
  } = {}): Promise<SpaceKontext[]> {
    const bedingungen: string[] = [];
    const params: unknown[] = [];

    if (optionen.parentSpaceId === null) {
      bedingungen.push(`parent_space_id IS NULL`);
    } else if (typeof optionen.parentSpaceId === 'string' && optionen.parentSpaceId.trim()) {
      params.push(optionen.parentSpaceId.trim());
      bedingungen.push(`parent_space_id = $${params.length}`);
    }

    if (typeof optionen.rootSpaceId === 'string' && optionen.rootSpaceId.trim()) {
      params.push(optionen.rootSpaceId.trim());
      bedingungen.push(`root_space_id = $${params.length}`);
    }

    if (!optionen.includeArchived) {
      bedingungen.push(`status <> 'ARCHIVED'`);
    }

    const where = bedingungen.length > 0 ? `WHERE ${bedingungen.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT * FROM core.spaces ${where} ORDER BY depth ASC, name ASC`,
      params
    );
    return res.rows.map(mapSpaceRow);
  }

  async findeSpaceNachId(spaceId: string): Promise<SpaceKontext | null> {
    const res = await this.db.query(`SELECT * FROM core.spaces WHERE id = $1 LIMIT 1`, [spaceId]);
    return res.rows[0] ? mapSpaceRow(res.rows[0]) : null;
  }

  /**
   * Liefert die Vorfahren-Kette eines Spaces von der Wurzel (depth 0) bis zum Space selbst.
   * Schützt dank Tiefen-Cap (max. 4 Iterationen) vor Endlosschleifen.
   */
  async holeSpaceVorfahrenKette(spaceId: string): Promise<SpaceKontext[]> {
    const kette: SpaceKontext[] = [];
    const besucht = new Set<string>();
    let aktuellId: string | null = spaceId;

    while (aktuellId && !besucht.has(aktuellId) && kette.length <= MAX_SPACE_DEPTH + 1) {
      besucht.add(aktuellId);
      const space = await this.findeSpaceNachId(aktuellId);
      if (!space) break;
      kette.unshift(space);
      aktuellId = space.parentSpaceId;
    }

    return kette;
  }

  async holeSpaceBreadcrumbs(spaceId: string): Promise<SpaceBreadcrumbEintrag[]> {
    const kette = await this.holeSpaceVorfahrenKette(spaceId);
    return kette.map((s) => ({
      id: s.id,
      name: s.name,
      slug: s.slug,
      kind: s.kind,
      depth: s.depth,
    }));
  }

  async listeKindSpaces(
    parentSpaceId: string,
    optionen: { includeArchived?: boolean } = {}
  ): Promise<SpaceKontext[]> {
    return this.listeSpaces({
      parentSpaceId,
      includeArchived: optionen.includeArchived ?? false,
    });
  }

  async listeNachkommenSpaces(
    spaceId: string,
    optionen: { includeArchived?: boolean } = {}
  ): Promise<SpaceKontext[]> {
    const start = await this.findeSpaceNachId(spaceId);
    if (!start) return [];

    const alleImBaum = await this.listeSpaces({
      rootSpaceId: start.rootSpaceId,
      includeArchived: optionen.includeArchived ?? true,
    });
    const kinderMap = new Map<string, SpaceKontext[]>();
    for (const s of alleImBaum) {
      if (!s.parentSpaceId) continue;
      const list = kinderMap.get(s.parentSpaceId) ?? [];
      list.push(s);
      kinderMap.set(s.parentSpaceId, list);
    }

    const ergebnis: SpaceKontext[] = [];
    const queue: string[] = [spaceId];
    const gesehen = new Set<string>([spaceId]);

    while (queue.length > 0) {
      const current = queue.shift()!;
      const kinder = kinderMap.get(current) ?? [];
      for (const kind of kinder) {
        if (gesehen.has(kind.id)) continue;
        gesehen.add(kind.id);
        ergebnis.push(kind);
        queue.push(kind.id);
      }
    }

    return ergebnis;
  }

  /**
   * Löst den verantwortlichen Storage-Pool-Space auf:
   * - Bei `storageMode === 'own'` ist der Space selbst der Pool.
   * - Bei `storageMode === 'inherit_parent'` wird die Vorfahrenkette bis zum nächsten
   *   Space mit `storageMode === 'own'` (spätestens Root-Space) hochgelaufen.
   */
  async loeseSpeicherPoolSpaceAuf(spaceId: string): Promise<SpaceKontext | null> {
    const kette = await this.holeSpaceVorfahrenKette(spaceId);
    if (kette.length === 0) return null;

    for (let i = kette.length - 1; i >= 0; i--) {
      if (kette[i].storageMode === 'own' || kette[i].parentSpaceId === null) {
        return kette[i];
      }
    }
    return kette[0];
  }

  async erstelleSpace(input: {
    id?: string;
    parentSpaceId?: string | null;
    slug: string;
    name: string;
    kind?: SpaceKind;
    description?: string;
    accentColor?: string;
    visibility?: SpaceVisibility;
    joinPolicy?: SpaceJoinPolicy;
    memberListVisibility?: SpaceMemberListVisibility;
    status?: SpaceStatus;
    inheritParentAdmins?: boolean;
    storageMode?: SpaceStorageMode;
    storageNodeId?: string;
    storageQuotaBytes?: number | null;
    storageSoftLimitPercent?: number;
    actorUri?: string | null;
    homeInstance?: string | null;
    metadata?: Record<string, unknown>;
    createdBy?: string | null;
  }): Promise<SpaceKontext> {
    const id = input.id?.trim() || `spc-${crypto.randomUUID()}`;
    const slug = normalisiereSpaceSlug(input.slug);
    const name = input.name.trim();
    if (!name || name.length > 120) {
      throw erstelleValidierungsFehler('Space-Name darf nicht leer sein (max. 120 Zeichen).');
    }

    const kind: SpaceKind =
      input.kind && ERLAUBTE_SPACE_KINDS.includes(input.kind) ? input.kind : 'group';
    const visibility: SpaceVisibility =
      input.visibility && ERLAUBTE_SPACE_VISIBILITIES.includes(input.visibility)
        ? input.visibility
        : 'private';
    const joinPolicy: SpaceJoinPolicy =
      input.joinPolicy && ERLAUBTE_JOIN_POLICIES.includes(input.joinPolicy)
        ? input.joinPolicy
        : 'invite_only';
    const memberListVisibility: SpaceMemberListVisibility =
      input.memberListVisibility === 'admins_only' ? 'admins_only' : 'members';

    const parentId = input.parentSpaceId?.trim() || null;
    let depth: SpaceDepth = 0;
    let rootSpaceId = id;

    if (parentId) {
      const parent = await this.findeSpaceNachId(parentId);
      if (!parent) {
        throw erstelleStatusFehler(404, 'Übergeordneter Space nicht gefunden.');
      }
      if (parent.depth >= MAX_SPACE_DEPTH) {
        throw erstelleValidierungsFehler(
          `Maximale Space-Verschachtelungstiefe (${MAX_SPACE_DEPTH + 1} Ebenen) erreicht.`
        );
      }
      if (parent.status !== 'ACTIVE') {
        throw erstelleStatusFehler(
          parent.status === 'LOCKED' ? 423 : 409,
          'In einem archivierten oder gesperrten Space können keine Unter-Spaces angelegt werden.'
        );
      }
      depth = (parent.depth + 1) as SpaceDepth;
      rootSpaceId = parent.rootSpaceId;
    }

    const storageMode: SpaceStorageMode =
      parentId === null ? 'own' : input.storageMode === 'own' ? 'own' : 'inherit_parent';

    let storageNodeId = 'default';
    let storageQuotaBytes: number | null = null;
    let storageSoftLimitPercent = 90;

    if (storageMode === 'own') {
      const brauchtDefaults =
        input.storageQuotaBytes === undefined ||
        input.storageSoftLimitPercent === undefined ||
        !input.storageNodeId?.trim();
      const defaults = brauchtDefaults ? await this.holeStandardSpeicherQuota() : null;
      storageNodeId = input.storageNodeId?.trim()
        ? validiereQualifizierteStorageNodeId(input.storageNodeId)
        : (defaults?.defaultNodeId ?? 'default');
      storageQuotaBytes =
        input.storageQuotaBytes !== undefined
          ? input.storageQuotaBytes
          : (defaults?.defaultQuotaBytes ?? DEFAULT_STORAGE_QUOTA_CONFIG.defaultQuotaBytes);
      storageSoftLimitPercent =
        input.storageSoftLimitPercent !== undefined
          ? Math.max(50, Math.min(99, Math.floor(input.storageSoftLimitPercent)))
          : (defaults?.defaultSoftLimitPercent ??
            DEFAULT_STORAGE_QUOTA_CONFIG.defaultSoftLimitPercent);
    } else {
      if (input.storageQuotaBytes !== undefined) {
        storageQuotaBytes =
          input.storageQuotaBytes === null
            ? null
            : Math.max(0, Math.floor(input.storageQuotaBytes));
      }
      if (input.storageSoftLimitPercent !== undefined) {
        storageSoftLimitPercent = Math.max(50, Math.min(99, Math.floor(input.storageSoftLimitPercent)));
      }
    }

    const status: SpaceStatus =
      input.status === 'ARCHIVED' || input.status === 'LOCKED' ? input.status : 'ACTIVE';

    const res = await this.db.query(
      `INSERT INTO core.spaces (
         id, parent_space_id, root_space_id, depth, slug, name, kind,
         description, accent_color, visibility, join_policy, member_list_visibility,
         status, inherit_parent_admins, storage_mode, storage_node_id,
         storage_quota_bytes, storage_soft_limit_percent,
         actor_uri, home_instance, metadata, created_by
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         $8, $9, $10, $11, $12,
         $13, $14, $15, $16,
         $17, $18,
         $19, $20, $21::jsonb, $22
       )
       RETURNING *`,
      [
        id,
        parentId,
        rootSpaceId,
        depth,
        slug,
        name,
        kind,
        (input.description ?? '').trim().slice(0, 1000),
        input.accentColor?.trim() || '#F59E0B',
        visibility,
        joinPolicy,
        memberListVisibility,
        status,
        input.inheritParentAdmins !== false,
        storageMode,
        storageNodeId,
        storageQuotaBytes,
        storageSoftLimitPercent,
        input.actorUri?.trim() || null,
        input.homeInstance?.trim() || null,
        JSON.stringify(input.metadata ?? {}),
        input.createdBy ?? null,
      ]
    );

    return mapSpaceRow(res.rows[0]);
  }

  async aktualisiereSpace(
    spaceId: string,
    patch: {
      name?: string;
      kind?: SpaceKind;
      description?: string;
      accentColor?: string;
      visibility?: SpaceVisibility;
      joinPolicy?: SpaceJoinPolicy;
      memberListVisibility?: SpaceMemberListVisibility;
      inheritParentAdmins?: boolean;
      storageMode?: SpaceStorageMode;
      metadata?: Record<string, unknown>;
    }
  ): Promise<SpaceKontext | null> {
    const vorhanden = await this.findeSpaceNachId(spaceId);
    if (!vorhanden) return null;

    const nextStorageMode: SpaceStorageMode =
      vorhanden.parentSpaceId === null
        ? 'own'
        : patch.storageMode === 'own' || patch.storageMode === 'inherit_parent'
          ? patch.storageMode
          : vorhanden.storageMode;

    const res = await this.db.query(
      `UPDATE core.spaces
       SET name = $2,
           kind = $3,
           description = $4,
           accent_color = $5,
           visibility = $6,
           join_policy = $7,
           member_list_visibility = $8,
           inherit_parent_admins = $9,
           storage_mode = $10,
           metadata = $11::jsonb
       WHERE id = $1
       RETURNING *`,
      [
        spaceId,
        patch.name?.trim() || vorhanden.name,
        patch.kind && ERLAUBTE_SPACE_KINDS.includes(patch.kind) ? patch.kind : vorhanden.kind,
        patch.description !== undefined
          ? patch.description.trim().slice(0, 1000)
          : vorhanden.description,
        patch.accentColor?.trim() || vorhanden.accentColor,
        patch.visibility && ERLAUBTE_SPACE_VISIBILITIES.includes(patch.visibility)
          ? patch.visibility
          : vorhanden.visibility,
        patch.joinPolicy && ERLAUBTE_JOIN_POLICIES.includes(patch.joinPolicy)
          ? patch.joinPolicy
          : vorhanden.joinPolicy,
        patch.memberListVisibility === 'admins_only' || patch.memberListVisibility === 'members'
          ? patch.memberListVisibility
          : vorhanden.memberListVisibility,
        typeof patch.inheritParentAdmins === 'boolean'
          ? patch.inheritParentAdmins
          : vorhanden.inheritParentAdmins,
        nextStorageMode,
        JSON.stringify(patch.metadata ?? vorhanden.metadata),
      ]
    );
    return res.rows[0] ? mapSpaceRow(res.rows[0]) : null;
  }

  async setzeSpaceStatus(
    spaceId: string,
    status: 'ACTIVE' | 'ARCHIVED'
  ): Promise<SpaceKontext | null> {
    const res = await this.db.query(
      `UPDATE core.spaces
       SET status = $2,
           lock_owner_node = CASE WHEN $2 = 'ACTIVE' THEN NULL ELSE lock_owner_node END,
           lock_expires_at = CASE WHEN $2 = 'ACTIVE' THEN NULL ELSE lock_expires_at END
       WHERE id = $1
       RETURNING *`,
      [spaceId, status]
    );
    return res.rows[0] ? mapSpaceRow(res.rows[0]) : null;
  }

  async sperreSpaceFuerCheckout(
    spaceId: string,
    params: { ownerNode: string; expiresAt?: string | null }
  ): Promise<SpaceKontext | null> {
    const owner = params.ownerNode.trim();
    if (!owner) {
      throw erstelleValidierungsFehler('lockOwnerNode darf nicht leer sein.');
    }
    const vorhanden = await this.findeSpaceNachId(spaceId);
    if (!vorhanden) return null;
    if (vorhanden.status === 'ARCHIVED') {
      throw erstelleStatusFehler(409, 'Ein archivierter Space kann nicht ausgecheckt werden.');
    }
    if (
      vorhanden.status === 'LOCKED' &&
      vorhanden.lockOwnerNode &&
      vorhanden.lockOwnerNode !== owner
    ) {
      throw erstelleStatusFehler(
        423,
        `Space ist bereits durch Knoten "${vorhanden.lockOwnerNode}" ausgecheckt.`
      );
    }

    const res = await this.db.query(
      `UPDATE core.spaces
       SET status = 'LOCKED',
           lock_owner_node = $2,
           lock_expires_at = $3
       WHERE id = $1
       RETURNING *`,
      [spaceId, owner, params.expiresAt ?? null]
    );
    return res.rows[0] ? mapSpaceRow(res.rows[0]) : null;
  }

  async entsperreSpaceCheckout(
    spaceId: string,
    params?: { ownerNode?: string; force?: boolean }
  ): Promise<SpaceKontext | null> {
    const vorhanden = await this.findeSpaceNachId(spaceId);
    if (!vorhanden) return null;
    if (
      !params?.force &&
      vorhanden.status === 'LOCKED' &&
      vorhanden.lockOwnerNode &&
      params?.ownerNode &&
      vorhanden.lockOwnerNode !== params.ownerNode
    ) {
      throw erstelleStatusFehler(
        403,
        `Space ist durch Knoten "${vorhanden.lockOwnerNode}" gesperrt und kann nur durch diesen Knoten oder einen Sysadmin entsperrt werden.`
      );
    }
    const res = await this.db.query(
      `UPDATE core.spaces
       SET status = CASE WHEN status = 'LOCKED' THEN 'ACTIVE' ELSE status END,
           lock_owner_node = NULL,
           lock_expires_at = NULL
       WHERE id = $1
       RETURNING *`,
      [spaceId]
    );
    return res.rows[0] ? mapSpaceRow(res.rows[0]) : null;
  }

  async setzeSpaceSpeicherQuota(
    spaceId: string,
    params: { quotaBytes: number | null; softLimitPercent?: number }
  ): Promise<SpaceSpeicherStatus | null> {
    const vorhanden = await this.findeSpaceNachId(spaceId);
    if (!vorhanden) return null;
    const soft =
      params.softLimitPercent !== undefined
        ? Math.max(50, Math.min(99, Math.floor(params.softLimitPercent)))
        : vorhanden.speicher.softLimitPercent;
    const quota = params.quotaBytes === null ? null : Math.max(0, Math.floor(params.quotaBytes));

    const res = await this.db.query(
      `UPDATE core.spaces
       SET storage_quota_bytes = $2, storage_soft_limit_percent = $3
       WHERE id = $1
       RETURNING *`,
      [spaceId, quota, soft]
    );
    return res.rows[0] ? mapSpaceRow(res.rows[0]).speicher : null;
  }

  async setzeSpaceStorageNode(
    spaceId: string,
    nodeId: string
  ): Promise<SpaceSpeicherStatus | null> {
    const clean = validiereQualifizierteStorageNodeId(nodeId);
    const res = await this.db.query(
      `UPDATE core.spaces SET storage_node_id = $2 WHERE id = $1 RETURNING *`,
      [spaceId, clean]
    );
    return res.rows[0] ? mapSpaceRow(res.rows[0]).speicher : null;
  }

  async passeSpaceSpeicherVerbrauchAn(
    spaceId: string,
    deltaBytes: number
  ): Promise<SpaceSpeicherStatus | null> {
    const delta = Math.trunc(deltaBytes);
    const res = await this.db.query(
      `UPDATE core.spaces
       SET storage_used_bytes = GREATEST(0, storage_used_bytes + $2)
       WHERE id = $1
       RETURNING *`,
      [spaceId, delta]
    );
    return res.rows[0] ? mapSpaceRow(res.rows[0]).speicher : null;
  }

  async setzeExaktenSpaceSpeicherVerbrauch(
    spaceId: string,
    exactUsedBytes: number
  ): Promise<SpaceSpeicherStatus | null> {
    const bytes = Math.max(0, Math.floor(exactUsedBytes));
    const res = await this.db.query(
      `UPDATE core.spaces SET storage_used_bytes = $2 WHERE id = $1 RETURNING *`,
      [spaceId, bytes]
    );
    return res.rows[0] ? mapSpaceRow(res.rows[0]).speicher : null;
  }

  // ---- Space-Mitgliedschaften & Hierarchische RBAC-Auflösung ----

  async speichereSpaceMitgliedschaft(input: {
    userUuid: string;
    spaceId: string;
    rolle: SpaceRolle;
    tags?: string[];
    status?: MitgliedschaftStatus;
  }): Promise<SpaceMitgliedschaft> {
    if (!ERLAUBTE_SPACE_ROLLEN.includes(input.rolle)) {
      throw erstelleValidierungsFehler(`Ungültige Space-Rolle "${String(input.rolle)}".`);
    }
    const id = `smem-${crypto.randomUUID()}`;
    const bereinigteTags = Array.from(
      new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean))
    );
    const res = await this.db.query(
      `INSERT INTO core.space_memberships (id, user_uuid, space_id, role, tags, status)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)
       ON CONFLICT (user_uuid, space_id)
       DO UPDATE SET role = EXCLUDED.role, tags = EXCLUDED.tags, status = EXCLUDED.status
       RETURNING *`,
      [
        id,
        input.userUuid,
        input.spaceId,
        input.rolle,
        JSON.stringify(bereinigteTags),
        input.status ?? 'ACTIVE',
      ]
    );
    return mapSpaceMembershipRow(res.rows[0]);
  }

  async findeSpaceMitgliedschaft(
    userUuid: string,
    spaceId: string
  ): Promise<SpaceMitgliedschaft | null> {
    const res = await this.db.query(
      `SELECT * FROM core.space_memberships WHERE user_uuid = $1 AND space_id = $2 LIMIT 1`,
      [userUuid, spaceId]
    );
    return res.rows[0] ? mapSpaceMembershipRow(res.rows[0]) : null;
  }

  async listeSpaceMitgliedschaftenFuerUser(userUuid: string): Promise<SpaceMitgliedschaft[]> {
    const res = await this.db.query(
      `SELECT * FROM core.space_memberships WHERE user_uuid = $1 ORDER BY joined_at ASC`,
      [userUuid]
    );
    return res.rows.map(mapSpaceMembershipRow);
  }

  async listeSpaceMitglieder(
    spaceId: string
  ): Promise<Array<SpaceMitgliedschaft & { user: BenutzerKonto }>> {
    const res = await this.db.query(
      `SELECT m.*, u.username, u.display_name, u.email, u.is_sysadmin,
              u.account_status, u.profile_visibility,
              u.preferred_locale, u.preferred_theme, u.metadata AS user_metadata,
              u.created_at AS user_created_at
       FROM core.space_memberships m
       JOIN core.users u ON u.uuid = m.user_uuid
       WHERE m.space_id = $1
       ORDER BY u.display_name ASC`,
      [spaceId]
    );
    return res.rows.map((r) => ({
      ...mapSpaceMembershipRow(r),
      user: mapUserRow({
        uuid: r.user_uuid,
        username: r.username,
        display_name: r.display_name,
        email: r.email,
        password_hash: '',
        is_sysadmin: r.is_sysadmin,
        account_status: r.account_status,
        profile_visibility: r.profile_visibility,
        preferred_locale: r.preferred_locale,
        preferred_theme: r.preferred_theme,
        metadata: r.user_metadata,
        created_at: r.user_created_at,
      }).konto,
    }));
  }

  /**
   * Entfernt die Mitgliedschaft in einem Space sowie (bei Root-Spaces oder falls gewünscht)
   * optional kaskadierend aus allen Unter-Spaces.
   */
  async entferneSpaceMitgliedschaft(
    spaceId: string,
    userUuid: string,
    optionen: { cascadeDescendants?: boolean } = {}
  ): Promise<boolean> {
    const nachkommenIds = optionen.cascadeDescendants
      ? (await this.listeNachkommenSpaces(spaceId, { includeArchived: true })).map((s) => s.id)
      : [];

    return this.db.transaction(async (tx) => {
      if (nachkommenIds.length > 0) {
        await tx.query(
          `DELETE FROM core.space_memberships
           WHERE user_uuid = $1 AND space_id = ANY($2::text[])`,
          [userUuid, nachkommenIds]
        );
      }
      const res = await tx.query(
        `DELETE FROM core.space_memberships WHERE space_id = $1 AND user_uuid = $2`,
        [spaceId, userUuid]
      );
      return res.rowCount > 0;
    });
  }

  /**
   * Ermittelt die effektive Berechtigung eines Benutzers für einen Space unter Berücksichtigung
   * der konfigurierbaren Parent-Admin-Vererbung (`inheritParentAdmins`) sowie ARCHIVED / LOCKED.
   */
  async ermittleEffektiveSpaceBerechtigung(
    userUuid: string,
    spaceId: string
  ): Promise<EffektiveSpaceBerechtigung | null> {
    const kette = await this.holeSpaceVorfahrenKette(spaceId);
    if (kette.length === 0) return null;
    const ziel = kette[kette.length - 1];

    const ids = kette.map((s) => s.id);
    const res = await this.db.query(
      `SELECT * FROM core.space_memberships
       WHERE user_uuid = $1 AND space_id = ANY($2::text[]) AND status = 'ACTIVE'`,
      [userUuid, ids]
    );
    const memMap = new Map(
      res.rows.map((r) => {
        const m = mapSpaceMembershipRow(r);
        return [m.spaceId, m] as const;
      })
    );

    const direkt = memMap.get(ziel.id) ?? null;
    let geerbtAdmin = false;

    // Von Ziel-Space nach oben laufen, solange `inheritParentAdmins === true` gilt
    let vererbungAktiv = ziel.inheritParentAdmins;
    for (let i = kette.length - 2; i >= 0 && vererbungAktiv; i--) {
      const vorfahre = kette[i];
      const vorfahreMem = memMap.get(vorfahre.id);
      if (vorfahreMem?.rolle === 'SPACE_ADMIN') {
        geerbtAdmin = true;
        break;
      }
      vererbungAktiv = vorfahre.inheritParentAdmins;
    }

    const effektiveRolle: SpaceRolle | null = geerbtAdmin
      ? 'SPACE_ADMIN'
      : direkt?.rolle ?? null;

    const istLesemodus =
      ziel.status === 'ARCHIVED' ||
      ziel.status === 'LOCKED' ||
      effektiveRolle === 'GUEST';

    return {
      spaceId: ziel.id,
      rootSpaceId: ziel.rootSpaceId,
      effektiveRolle,
      direkteRolle: direkt?.rolle ?? null,
      istGeerbtVonParentAdmin: geerbtAdmin && direkt?.rolle !== 'SPACE_ADMIN',
      tags: direkt?.tags ? [...direkt.tags] : [],
      spaceStatus: ziel.status,
      istLesemodus,
      lockInfo:
        ziel.status === 'LOCKED' && ziel.lockOwnerNode
          ? { ownerNode: ziel.lockOwnerNode, expiresAt: ziel.lockExpiresAt ?? null }
          : null,
    };
  }

  /**
   * Lädt alle Spaces, auf die ein Benutzer aktiven Zugriff hat (direkt oder via
   * `inheritParentAdmins` eines übergeordneten Spaces, in dem er `SPACE_ADMIN` ist).
   */
  async ladeBenutzerSpaces(userUuid: string): Promise<{
    spaces: Array<
      SpaceKontext & {
        effectiveRole: SpaceRolle;
        inheritedFromAncestor: boolean;
        tags: string[];
      }
    >;
    memberSpaces: MemberSpaceSummary[];
  }> {
    const alleMems = await this.listeSpaceMitgliedschaftenFuerUser(userUuid);
    const aktiveMems = alleMems.filter((m) => m.status === 'ACTIVE');
    if (aktiveMems.length === 0) {
      return { spaces: [], memberSpaces: [] };
    }

    const direkteMemMap = new Map(aktiveMems.map((m) => [m.spaceId, m]));
    const spaceMap = new Map<
      string,
      SpaceKontext & {
        effectiveRole: SpaceRolle;
        inheritedFromAncestor: boolean;
        tags: string[];
      }
    >();

    // Alle direkt betroffenen Spaces laden
    const direkteIds = aktiveMems.map((m) => m.spaceId);
    const direkteRes = await this.db.query(
      `SELECT * FROM core.spaces WHERE id = ANY($1::text[])`,
      [direkteIds]
    );
    const direkteSpaces = direkteRes.rows.map(mapSpaceRow);

    for (const s of direkteSpaces) {
      const m = direkteMemMap.get(s.id)!;
      spaceMap.set(s.id, {
        ...s,
        effectiveRole: m.rolle,
        inheritedFromAncestor: false,
        tags: [...m.tags],
      });
    }

    // Für jeden Space, in dem der User SPACE_ADMIN ist, alle Nachkommen mit intakter Vererbungskette hinzufügen
    const adminSpaces = direkteSpaces.filter(
      (s) => direkteMemMap.get(s.id)?.rolle === 'SPACE_ADMIN'
    );
    const geladeneRoots = new Map<string, SpaceKontext[]>();

    for (const adminSpace of adminSpaces) {
      let baum = geladeneRoots.get(adminSpace.rootSpaceId);
      if (!baum) {
        baum = await this.listeSpaces({
          rootSpaceId: adminSpace.rootSpaceId,
          includeArchived: true,
        });
        geladeneRoots.set(adminSpace.rootSpaceId, baum);
      }

      const kinderMap = new Map<string, SpaceKontext[]>();
      for (const node of baum) {
        if (!node.parentSpaceId) continue;
        const arr = kinderMap.get(node.parentSpaceId) ?? [];
        arr.push(node);
        kinderMap.set(node.parentSpaceId, arr);
      }

      const queue: string[] = [adminSpace.id];
      const gesehen = new Set<string>([adminSpace.id]);
      while (queue.length > 0) {
        const curr = queue.shift()!;
        for (const kind of kinderMap.get(curr) ?? []) {
          if (gesehen.has(kind.id)) continue;
          gesehen.add(kind.id);
          if (!kind.inheritParentAdmins) {
            // Vererbungskette unterbrochen
            continue;
          }
          const direkt = direkteMemMap.get(kind.id);
          spaceMap.set(kind.id, {
            ...kind,
            effectiveRole: 'SPACE_ADMIN',
            inheritedFromAncestor: direkt?.rolle !== 'SPACE_ADMIN',
            tags: direkt?.tags ? [...direkt.tags] : [],
          });
          queue.push(kind.id);
        }
      }
    }

    const sortiert = Array.from(spaceMap.values()).sort((a, b) => {
      if (a.rootSpaceId !== b.rootSpaceId) return a.rootSpaceId.localeCompare(b.rootSpaceId);
      if (a.depth !== b.depth) return a.depth - b.depth;
      return a.name.localeCompare(b.name, 'de');
    });

    const memberSpaces: MemberSpaceSummary[] = sortiert.map((s) => ({
      spaceId: s.id,
      parentSpaceId: s.parentSpaceId,
      rootSpaceId: s.rootSpaceId,
      depth: s.depth,
      slug: s.slug,
      name: s.name,
      kind: s.kind,
      accentColor: s.accentColor,
      status: s.status,
      effectiveRole: s.effectiveRole,
      inheritedFromAncestor: s.inheritedFromAncestor,
      tags: [...s.tags],
    }));

    return { spaces: sortiert, memberSpaces };
  }

  /**
   * Berechnet alle aktiven PrincipalRefs eines Benutzers für schnelle Grant-Prüfungen.
   */
  async ermittleAktivePrincipalsFuerUser(userUuid: string): Promise<PrincipalRef[]> {
    const principals = new Set<PrincipalRef>([`user:${userUuid}`]);
    const { memberSpaces } = await this.ladeBenutzerSpaces(userUuid);

    for (const ms of memberSpaces) {
      principals.add(`space:${ms.spaceId}`);
      // Rollenhierarchie: SPACE_ADMIN erfüllt auch STAFF/MEMBER/GUEST-Grants für denselben Space
      for (const rolle of ERLAUBTE_SPACE_ROLLEN) {
        if (hatMindestensSpaceRolle(ms.effectiveRole, rolle)) {
          principals.add(`space-role:${ms.spaceId}:${rolle}`);
        }
      }
    }

    return Array.from(principals);
  }

  // ---- Einladungen (Unified Space) ----

  async erstelleEinladung(input: {
    spaceId: string;
    rolle?: SpaceRolle;
    tags?: string[];
    alsoJoinRoot?: boolean;
    zielEmail?: string;
    bestaetigungErforderlich?: boolean;
    gueltigBis: string;
    tokenOverride?: string;
  }): Promise<{ einladung: EinladungEintrag; token: string; pfad: string }> {
    const space = await this.findeSpaceNachId(input.spaceId);
    if (!space) {
      throw erstelleStatusFehler(404, 'Ziel-Space für Einladung nicht gefunden.');
    }

    const id = `inv-${crypto.randomUUID()}`;
    const token = input.tokenOverride?.trim() || crypto.randomBytes(20).toString('base64url');
    const tokenHash = hashEinladungsToken(token);
    const bereinigteTags = Array.from(
      new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean))
    );
    const rolle: SpaceRolle =
      input.rolle && ERLAUBTE_SPACE_ROLLEN.includes(input.rolle) ? input.rolle : 'MEMBER';
    const alsoJoinRoot =
      input.alsoJoinRoot !== undefined ? Boolean(input.alsoJoinRoot) : space.parentSpaceId !== null;

    const res = await this.db.query(
      `INSERT INTO core.invitations (
         id, token_hash, space_id, role, tags, also_join_root,
         target_email, requires_approval, expires_at, active
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, TRUE)
       RETURNING *`,
      [
        id,
        tokenHash,
        space.id,
        rolle,
        JSON.stringify(bereinigteTags),
        alsoJoinRoot,
        input.zielEmail?.trim().toLowerCase() || null,
        Boolean(input.bestaetigungErforderlich),
        input.gueltigBis,
      ]
    );

    return {
      einladung: mapInvitationRow(res.rows[0]),
      token,
      pfad: `/invite/${encodeURIComponent(token)}`,
    };
  }

  async findeAktiveEinladungNachToken(token: string): Promise<EinladungEintrag | null> {
    const tokenHash = hashEinladungsToken(token);
    const res = await this.db.query(
      `SELECT * FROM core.invitations
       WHERE token_hash = $1 AND active = TRUE AND expires_at > NOW()
       LIMIT 1`,
      [tokenHash]
    );
    return res.rows[0] ? mapInvitationRow(res.rows[0]) : null;
  }

  async listeEinladungenNachSpace(spaceId: string): Promise<EinladungEintrag[]> {
    const res = await this.db.query(
      `SELECT * FROM core.invitations WHERE space_id = $1 ORDER BY created_at DESC`,
      [spaceId]
    );
    return res.rows.map(mapInvitationRow);
  }

  async deaktiviereEinladung(invitationId: string): Promise<boolean> {
    const res = await this.db.query(
      `UPDATE core.invitations SET active = FALSE WHERE id = $1`,
      [invitationId]
    );
    return res.rowCount > 0;
  }

  /**
   * Atomarer Onboarding-Workflow für Unified Spaces:
   * Tritt dem Ziel-Space mit der Einladungsrolle bei und (falls `alsoJoinRoot` und Kind-Space)
   * zusätzlich als `MEMBER` im Root-Space, ohne eine bestehende höhere Rolle herabzustufen.
   */
  async loeseEinladungFuerUserEin(params: {
    userUuid: string;
    einladung: EinladungEintrag;
  }): Promise<{
    spaceMitgliedschaft: SpaceMitgliedschaft;
    rootMitgliedschaft: SpaceMitgliedschaft | null;
  }> {
    const zielSpace = await this.findeSpaceNachId(params.einladung.spaceId);
    if (!zielSpace) {
      throw erstelleStatusFehler(404, 'Ziel-Space existiert nicht mehr.');
    }

    const zielStatus: MitgliedschaftStatus = params.einladung.bestaetigungErforderlich
      ? 'PENDING'
      : 'ACTIVE';

    return this.db.transaction(async (tx) => {
      let rootMitgliedschaft: SpaceMitgliedschaft | null = null;

      if (params.einladung.alsoJoinRoot && zielSpace.rootSpaceId !== zielSpace.id) {
        const existingRoot = await tx.query(
          `SELECT * FROM core.space_memberships WHERE user_uuid = $1 AND space_id = $2 LIMIT 1`,
          [params.userUuid, zielSpace.rootSpaceId]
        );
        if (existingRoot.rows[0]) {
          rootMitgliedschaft = mapSpaceMembershipRow(existingRoot.rows[0]);
        } else {
          const insRoot = await tx.query(
            `INSERT INTO core.space_memberships (id, user_uuid, space_id, role, tags, status)
             VALUES ($1, $2, $3, 'MEMBER', '[]'::jsonb, $4)
             RETURNING *`,
            [`smem-${crypto.randomUUID()}`, params.userUuid, zielSpace.rootSpaceId, zielStatus]
          );
          rootMitgliedschaft = mapSpaceMembershipRow(insRoot.rows[0]);
        }
      }

      const existing = await tx.query(
        `SELECT * FROM core.space_memberships WHERE user_uuid = $1 AND space_id = $2 LIMIT 1`,
        [params.userUuid, zielSpace.id]
      );

      let spaceRow: Record<string, unknown>;
      if (existing.rows[0]) {
        const alt = mapSpaceMembershipRow(existing.rows[0]);
        const nextRolle = hatMindestensSpaceRolle(alt.rolle, params.einladung.rolle)
          ? alt.rolle
          : params.einladung.rolle;
        const nextStatus = alt.status === 'ACTIVE' ? 'ACTIVE' : zielStatus;
        const nextTags = Array.from(new Set([...alt.tags, ...params.einladung.tags]));
        const upd = await tx.query(
          `UPDATE core.space_memberships
           SET role = $3, tags = $4::jsonb, status = $5
           WHERE user_uuid = $1 AND space_id = $2
           RETURNING *`,
          [params.userUuid, zielSpace.id, nextRolle, JSON.stringify(nextTags), nextStatus]
        );
        spaceRow = upd.rows[0];
      } else {
        const ins = await tx.query(
          `INSERT INTO core.space_memberships (id, user_uuid, space_id, role, tags, status)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6)
           RETURNING *`,
          [
            `smem-${crypto.randomUUID()}`,
            params.userUuid,
            zielSpace.id,
            params.einladung.rolle,
            JSON.stringify(params.einladung.tags),
            zielStatus,
          ]
        );
        spaceRow = ins.rows[0];
      }

      if (params.einladung.zielEmail) {
        await tx.query(`UPDATE core.invitations SET active = FALSE WHERE id = $1`, [
          params.einladung.id,
        ]);
      }

      return {
        spaceMitgliedschaft: mapSpaceMembershipRow(spaceRow),
        rootMitgliedschaft,
      };
    });
  }

  // ---- Principal-Freigaben (`core.resource_grants`) ----

  async speichereResourceGrant(input: {
    pluginId: PluginId;
    resourceType: string;
    resourceId: string;
    ownerPrincipal: PrincipalRef;
    granteePrincipal: PrincipalRef;
    permission?: GrantPermission;
    grantedBy?: string | null;
    expiresAt?: string | null;
  }): Promise<ResourceGrantRecord> {
    const resourceType = input.resourceType.trim();
    const resourceId = input.resourceId.trim();
    if (!/^[a-zA-Z0-9._:-]{1,64}$/.test(resourceType) || !resourceId || resourceId.length > 160) {
      throw erstelleValidierungsFehler('Ungültige resourceType- oder resourceId-Angabe.');
    }
    if (!istGueltigerPrincipalRef(input.ownerPrincipal)) {
      throw erstelleValidierungsFehler('Ungültiger ownerPrincipal.');
    }
    if (!istGueltigerPrincipalRef(input.granteePrincipal)) {
      throw erstelleValidierungsFehler(
        'Ungültiger granteePrincipal (erwartet: user:<uuid>, space:<id> oder space-role:<id>:<rolle>).'
      );
    }

    const permission: GrantPermission =
      input.permission === 'write' || input.permission === 'comment' ? input.permission : 'read';
    const id = `grt-${crypto.randomUUID()}`;

    const res = await this.db.query(
      `INSERT INTO core.resource_grants (
         id, plugin_id, resource_type, resource_id,
         owner_principal, grantee_principal, permission, granted_by, expires_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (plugin_id, resource_type, resource_id, grantee_principal)
       DO UPDATE SET
         owner_principal = EXCLUDED.owner_principal,
         permission = EXCLUDED.permission,
         granted_by = EXCLUDED.granted_by,
         expires_at = EXCLUDED.expires_at
       RETURNING *`,
      [
        id,
        input.pluginId,
        resourceType,
        resourceId,
        input.ownerPrincipal,
        input.granteePrincipal,
        permission,
        input.grantedBy ?? null,
        input.expiresAt ?? null,
      ]
    );

    return mapResourceGrantRow(res.rows[0]);
  }

  async entferneResourceGrant(input: {
    pluginId: PluginId;
    resourceType: string;
    resourceId: string;
    granteePrincipal: PrincipalRef;
  }): Promise<boolean> {
    const res = await this.db.query(
      `DELETE FROM core.resource_grants
       WHERE plugin_id = $1 AND resource_type = $2 AND resource_id = $3 AND grantee_principal = $4`,
      [input.pluginId, input.resourceType.trim(), input.resourceId.trim(), input.granteePrincipal]
    );
    return res.rowCount > 0;
  }

  async listeGrantsFuerResource(
    pluginId: PluginId,
    resourceType: string,
    resourceId: string
  ): Promise<ResourceGrantRecord[]> {
    const res = await this.db.query(
      `SELECT * FROM core.resource_grants
       WHERE plugin_id = $1 AND resource_type = $2 AND resource_id = $3
         AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY created_at DESC`,
      [pluginId, resourceType.trim(), resourceId.trim()]
    );
    return res.rows.map(mapResourceGrantRow);
  }

  async listeZugaenglicheGrantsFuerPrincipals(params: {
    pluginId: PluginId;
    principals: readonly PrincipalRef[];
    resourceType?: string;
  }): Promise<ResourceGrantRecord[]> {
    if (params.principals.length === 0) return [];
    const values: unknown[] = [params.pluginId, params.principals];
    let filterType = '';
    if (params.resourceType?.trim()) {
      values.push(params.resourceType.trim());
      filterType = `AND resource_type = $3`;
    }
    const res = await this.db.query(
      `SELECT * FROM core.resource_grants
       WHERE plugin_id = $1
         AND grantee_principal = ANY($2::text[])
         ${filterType}
         AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY created_at DESC`,
      values
    );
    return res.rows.map(mapResourceGrantRow);
  }

  async pruefeGrantZugriffFuerPrincipals(params: {
    pluginId: PluginId;
    resourceType: string;
    resourceId: string;
    principals: readonly PrincipalRef[];
    minPermission?: GrantPermission;
  }): Promise<boolean> {
    if (params.principals.length === 0) return false;
    const minPerm: GrantPermission = params.minPermission ?? 'read';
    const res = await this.db.query<{ permission: string }>(
      `SELECT permission FROM core.resource_grants
       WHERE plugin_id = $1
         AND resource_type = $2
         AND resource_id = $3
         AND grantee_principal = ANY($4::text[])
         AND (expires_at IS NULL OR expires_at > NOW())`,
      [params.pluginId, params.resourceType.trim(), params.resourceId.trim(), params.principals]
    );
    return res.rows.some((r) => {
      const p: GrantPermission =
        r.permission === 'write' || r.permission === 'comment' ? r.permission : 'read';
      return hatMindestensGrantPermission(p, minPerm);
    });
  }

  // ---- Plugins & Scope-Module ----

  async listeInstalliertePlugins(): Promise<InstalliertesPluginDatensatz[]> {
    const res = await this.db.query(
      `SELECT * FROM core.installed_plugins ORDER BY plugin_id ASC`
    );
    return res.rows.map(mapPluginRow);
  }

  async findePlugin(pluginId: PluginId): Promise<InstalliertesPluginDatensatz | null> {
    const res = await this.db.query(
      `SELECT * FROM core.installed_plugins WHERE plugin_id = $1 LIMIT 1`,
      [pluginId]
    );
    return res.rows[0] ? mapPluginRow(res.rows[0]) : null;
  }

  async speichereInstalliertesPlugin(input: {
    manifest: PluginManifest;
    enabledGlobally: boolean;
    approvedCapabilities?: PrivilegiertePluginPermission[];
    pendingCapabilities?: PrivilegiertePluginPermission[];
    activeInstallDir?: string;
    previousVersion?: string | null;
    previousInstallDir?: string | null;
    sourceUrl?: string | null;
    sha256?: string | null;
  }): Promise<InstalliertesPluginDatensatz> {
    const vorhanden = await this.findePlugin(input.manifest.id);
    const previousVersion =
      input.previousVersion !== undefined
        ? input.previousVersion
        : vorhanden && vorhanden.version !== input.manifest.version
          ? vorhanden.version
          : vorhanden?.previousVersion ?? null;
    const activeInstallDir = input.activeInstallDir?.trim() || input.manifest.version;
    const previousInstallDir =
      input.previousInstallDir !== undefined
        ? input.previousInstallDir
        : vorhanden && vorhanden.activeInstallDir !== activeInstallDir
          ? vorhanden.activeInstallDir
          : vorhanden?.previousInstallDir ?? null;
    const approved = input.approvedCapabilities ?? vorhanden?.approvedCapabilities ?? [];
    const pending = input.pendingCapabilities ?? vorhanden?.pendingCapabilities ?? [];

    const res = await this.db.query(
      `INSERT INTO core.installed_plugins (
         plugin_id, version, previous_version, active_install_dir, previous_install_dir,
         manifest_json, enabled_globally, approved_capabilities, pending_capabilities,
         source_url, sha256, installed_at, last_error
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9::jsonb, $10, $11, NOW(), NULL)
       ON CONFLICT (plugin_id) DO UPDATE SET
         version = EXCLUDED.version,
         previous_version = EXCLUDED.previous_version,
         active_install_dir = EXCLUDED.active_install_dir,
         previous_install_dir = EXCLUDED.previous_install_dir,
         manifest_json = EXCLUDED.manifest_json,
         enabled_globally = EXCLUDED.enabled_globally,
         approved_capabilities = EXCLUDED.approved_capabilities,
         pending_capabilities = EXCLUDED.pending_capabilities,
         source_url = EXCLUDED.source_url,
         sha256 = EXCLUDED.sha256,
         installed_at = NOW(),
         last_error = NULL
       RETURNING *`,
      [
        input.manifest.id,
        input.manifest.version,
        previousVersion,
        activeInstallDir,
        previousInstallDir,
        JSON.stringify(input.manifest),
        input.enabledGlobally,
        JSON.stringify(approved),
        JSON.stringify(pending),
        input.sourceUrl ?? null,
        input.sha256 ?? null,
      ]
    );
    return mapPluginRow(res.rows[0]);
  }

  async aktualisierePluginStatus(
    pluginId: PluginId,
    patch: {
      enabledGlobally?: boolean;
      approvedCapabilities?: PrivilegiertePluginPermission[];
      pendingCapabilities?: PrivilegiertePluginPermission[];
      version?: string;
      previousVersion?: string | null;
      activeInstallDir?: string;
      previousInstallDir?: string | null;
      manifest?: PluginManifest;
      lastError?: string | null;
    }
  ): Promise<InstalliertesPluginDatensatz | null> {
    const vorhanden = await this.findePlugin(pluginId);
    if (!vorhanden) return null;

    const nextEnabled =
      typeof patch.enabledGlobally === 'boolean'
        ? patch.enabledGlobally
        : vorhanden.enabledGlobally;
    const nextApproved = patch.approvedCapabilities ?? vorhanden.approvedCapabilities;
    const nextPending =
      patch.pendingCapabilities !== undefined
        ? patch.pendingCapabilities
        : vorhanden.pendingCapabilities.filter((c) => !nextApproved.includes(c));
    const nextVersion = patch.version ?? vorhanden.version;
    const nextPreviousVersion =
      patch.previousVersion === undefined ? vorhanden.previousVersion : patch.previousVersion;
    const nextActiveDir = patch.activeInstallDir ?? vorhanden.activeInstallDir;
    const nextPreviousDir =
      patch.previousInstallDir === undefined
        ? vorhanden.previousInstallDir
        : patch.previousInstallDir;
    const nextManifest = patch.manifest ?? vorhanden.manifest;
    const nextError = patch.lastError === undefined ? vorhanden.lastError : patch.lastError;

    const res = await this.db.query(
      `UPDATE core.installed_plugins
       SET enabled_globally = $2,
           approved_capabilities = $3::jsonb,
           pending_capabilities = $4::jsonb,
           version = $5,
           previous_version = $6,
           active_install_dir = $7,
           previous_install_dir = $8,
           manifest_json = $9::jsonb,
           last_error = $10
       WHERE plugin_id = $1
       RETURNING *`,
      [
        pluginId,
        nextEnabled,
        JSON.stringify(nextApproved),
        JSON.stringify(nextPending),
        nextVersion,
        nextPreviousVersion,
        nextActiveDir,
        nextPreviousDir,
        JSON.stringify(nextManifest),
        nextError,
      ]
    );
    return res.rows[0] ? mapPluginRow(res.rows[0]) : null;
  }

  async loescheInstalliertesPlugin(pluginId: PluginId): Promise<boolean> {
    const res = await this.db.query(
      `DELETE FROM core.installed_plugins WHERE plugin_id = $1`,
      [pluginId]
    );
    return res.rowCount > 0;
  }

  async setzeScopeModulAktiv(
    scopeTyp: ScopeTyp,
    scopeId: string,
    pluginId: PluginId,
    enabled: boolean
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO core.scope_modules (scope_type, scope_id, plugin_id, enabled)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (scope_type, scope_id, plugin_id)
       DO UPDATE SET enabled = EXCLUDED.enabled`,
      [scopeTyp, scopeId, pluginId, enabled]
    );
  }

  async listeAktiveScopeModule(scopeTyp: ScopeTyp, scopeId: string): Promise<PluginId[]> {
    const res = await this.db.query<{ plugin_id: string }>(
      `SELECT sm.plugin_id
       FROM core.scope_modules sm
       JOIN core.installed_plugins ip ON ip.plugin_id = sm.plugin_id
       WHERE sm.scope_type = $1 AND sm.scope_id = $2
         AND sm.enabled = TRUE AND ip.enabled_globally = TRUE
       ORDER BY sm.plugin_id ASC`,
      [scopeTyp, scopeId]
    );
    return res.rows.map((r) => r.plugin_id);
  }

  async istScopeModulAktiv(
    scopeTyp: ScopeTyp,
    scopeId: string,
    pluginId: PluginId
  ): Promise<boolean> {
    const res = await this.db.query(
      `SELECT 1 FROM core.scope_modules
       WHERE scope_type = $1 AND scope_id = $2 AND plugin_id = $3 AND enabled = TRUE
       LIMIT 1`,
      [scopeTyp, scopeId, pluginId]
    );
    return res.rows.length > 0;
  }

  // ---- System-Settings & In-App-Notifications ----

  async holeSystemSetting<T = Record<string, unknown>>(key: string): Promise<T | null> {
    const res = await this.db.query<{ value_json: unknown }>(
      `SELECT value_json FROM core.system_settings WHERE setting_key = $1 LIMIT 1`,
      [key]
    );
    if (!res.rows[0]) return null;
    const raw = res.rows[0].value_json;
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) as T;
  }

  async speichereSystemSetting(key: string, wert: unknown): Promise<void> {
    await this.db.query(
      `INSERT INTO core.system_settings (setting_key, value_json, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (setting_key) DO UPDATE SET
         value_json = EXCLUDED.value_json,
         updated_at = NOW()`,
      [key, JSON.stringify(wert)]
    );
  }

  async istAnalyticsAktiv(): Promise<boolean> {
    const gespeichert = await this.holeSystemSetting<{ enabled?: unknown }>(
      ANALYTICS_ENABLED_SETTING_KEY
    );
    if (!gespeichert || typeof gespeichert !== 'object') return true;
    return gespeichert.enabled !== false;
  }

  async setzeAnalyticsAktiv(enabled: boolean): Promise<boolean> {
    const val = Boolean(enabled);
    await this.speichereSystemSetting(ANALYTICS_ENABLED_SETTING_KEY, { enabled: val });
    return val;
  }

  async holeWartungsModus(): Promise<WartungsModusStatus> {
    const gespeichert = await this.holeSystemSetting<Partial<WartungsModusStatus>>(
      MAINTENANCE_MODE_SETTING_KEY
    );
    if (!gespeichert || typeof gespeichert !== 'object') {
      return { aktiv: false, nachricht: '' };
    }
    return {
      aktiv: Boolean(gespeichert.aktiv),
      nachricht: typeof gespeichert.nachricht === 'string' ? gespeichert.nachricht : '',
      voraussichtlichesEnde:
        typeof gespeichert.voraussichtlichesEnde === 'string'
          ? gespeichert.voraussichtlichesEnde
          : null,
      aktualisiertAm:
        typeof gespeichert.aktualisiertAm === 'string' ? gespeichert.aktualisiertAm : undefined,
    };
  }

  async speichereWartungsModus(input: {
    aktiv: boolean;
    nachricht?: string;
    voraussichtlichesEnde?: string | null;
  }): Promise<WartungsModusStatus> {
    const status: WartungsModusStatus = {
      aktiv: Boolean(input.aktiv),
      nachricht: (input.nachricht ?? '').trim().slice(0, 500),
      voraussichtlichesEnde: input.voraussichtlichesEnde?.trim() || null,
      aktualisiertAm: new Date().toISOString(),
    };
    await this.speichereSystemSetting(MAINTENANCE_MODE_SETTING_KEY, status);
    return status;
  }

  async holeRegistrierungsModus(): Promise<RegistrierungsModus> {
    const gespeichert = await this.holeSystemSetting<{ modus?: unknown }>(
      REGISTRATION_MODE_SETTING_KEY
    );
    if (
      gespeichert?.modus === 'open' ||
      gespeichert?.modus === 'invite_only' ||
      gespeichert?.modus === 'closed'
    ) {
      return gespeichert.modus;
    }
    return 'invite_only';
  }

  async speichereRegistrierungsModus(modus: RegistrierungsModus): Promise<RegistrierungsModus> {
    if (modus !== 'open' && modus !== 'invite_only' && modus !== 'closed') {
      throw erstelleValidierungsFehler(
        'Ungültiger Registrierungs-Modus (erlaubt: open, invite_only, closed).'
      );
    }
    await this.speichereSystemSetting(REGISTRATION_MODE_SETTING_KEY, { modus });
    return modus;
  }

  async erstelleNotification(input: {
    userUuid: string;
    spaceId?: string;
    sourcePluginId: string;
    eventType: string;
    title: string;
    message: string;
    linkPath?: string;
    priority?: NotificationPrioritaet;
    metadata?: Record<string, unknown>;
  }): Promise<NotificationEintrag> {
    const id = `ntf-${crypto.randomUUID()}`;
    const res = await this.db.query(
      `INSERT INTO core.notifications (
         id, user_uuid, space_id, source_plugin_id,
         event_type, title, message, link_path, priority, metadata_json
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
       RETURNING *`,
      [
        id,
        input.userUuid,
        input.spaceId ?? null,
        input.sourcePluginId,
        input.eventType,
        input.title,
        input.message,
        input.linkPath ?? null,
        input.priority ?? 'info',
        JSON.stringify(input.metadata ?? {}),
      ]
    );
    return mapNotificationRow(res.rows[0]);
  }

  async listeNotificationsFuerUser(
    userUuid: string,
    optionen: { limit?: number; nurUngelesen?: boolean } = {}
  ): Promise<NotificationEintrag[]> {
    const limit = Math.max(1, Math.min(100, optionen.limit ?? 30));
    const sql = optionen.nurUngelesen
      ? `SELECT * FROM core.notifications WHERE user_uuid = $1 AND read_at IS NULL ORDER BY created_at DESC LIMIT $2`
      : `SELECT * FROM core.notifications WHERE user_uuid = $1 ORDER BY created_at DESC LIMIT $2`;
    const res = await this.db.query(sql, [userUuid, limit]);
    return res.rows.map(mapNotificationRow);
  }

  async zaehleUngeleseneNotifications(userUuid: string): Promise<number> {
    const res = await this.db.query<{ anzahl: string | number }>(
      `SELECT COUNT(*)::int AS anzahl FROM core.notifications WHERE user_uuid = $1 AND read_at IS NULL`,
      [userUuid]
    );
    return Number(res.rows[0]?.anzahl ?? 0);
  }

  async markiereNotificationGelesen(userUuid: string, id: string): Promise<boolean> {
    const res = await this.db.query(
      `UPDATE core.notifications SET read_at = NOW() WHERE id = $1 AND user_uuid = $2 AND read_at IS NULL`,
      [id, userUuid]
    );
    return res.rowCount > 0;
  }

  async markiereAlleNotificationsGelesen(userUuid: string): Promise<number> {
    const res = await this.db.query(
      `UPDATE core.notifications SET read_at = NOW() WHERE user_uuid = $1 AND read_at IS NULL`,
      [userUuid]
    );
    return res.rowCount;
  }

  // ---- Zentraler Entity-Link-Graph (`core.entity_links`) ----

  async listeEntityLinks(params: {
    scopeType: ScopeTyp;
    scopeId: string;
    sourceUri?: string;
    targetUri?: string;
    relation?: EntityLinkRelation;
    includeDeleted?: boolean;
  }): Promise<EntityLinkRecord[]> {
    const bedingungen: string[] = ['scope_type = $1', 'scope_id = $2'];
    const values: unknown[] = [params.scopeType, params.scopeId.trim()];

    if (params.sourceUri?.trim()) {
      values.push(params.sourceUri.trim());
      bedingungen.push(`source_uri = $${values.length}`);
    }
    if (params.targetUri?.trim()) {
      values.push(params.targetUri.trim());
      bedingungen.push(`target_uri = $${values.length}`);
    }
    if (params.relation && ERLAUBTE_ENTITY_RELATIONS.includes(params.relation)) {
      values.push(params.relation);
      bedingungen.push(`relation = $${values.length}`);
    }
    if (!params.includeDeleted) {
      bedingungen.push(`deleted_at IS NULL`);
    }

    const res = await this.db.query(
      `SELECT * FROM core.entity_links
       WHERE ${bedingungen.join(' AND ')}
       ORDER BY sort_order ASC, created_at ASC`,
      values
    );
    return res.rows.map(mapEntityLinkRow);
  }

  async hatEntityLinkHistorie(params: {
    scopeType: ScopeTyp;
    scopeId: string;
    sourceUri: string;
    relation: EntityLinkRelation;
  }): Promise<boolean> {
    const res = await this.db.query<{ anzahl: string | number }>(
      `SELECT COUNT(*)::int AS anzahl
       FROM core.entity_links
       WHERE scope_type = $1 AND scope_id = $2 AND source_uri = $3 AND relation = $4`,
      [params.scopeType, params.scopeId.trim(), params.sourceUri.trim(), params.relation]
    );
    return Number(res.rows[0]?.anzahl ?? 0) > 0;
  }

  async findeEntityLinkNachId(id: string): Promise<EntityLinkRecord | null> {
    const res = await this.db.query(
      `SELECT * FROM core.entity_links WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [id.trim()]
    );
    return res.rows[0] ? mapEntityLinkRow(res.rows[0]) : null;
  }

  async erstelleEntityLink(input: {
    id?: string;
    scopeType: ScopeTyp;
    scopeId: string;
    sourceUri: string;
    targetUri: string;
    relation: EntityLinkRelation;
    displayMode?: EntityDisplayMode;
    sortOrder?: number;
    config?: EntityLinkConfig;
    originInstance?: string | null;
    createdBy: string;
  }): Promise<EntityLinkRecord> {
    if (input.scopeType !== 'user' && input.scopeType !== 'space') {
      throw erstelleValidierungsFehler('Ungültiger scopeType (erwartet: user oder space).');
    }
    const scopeId = input.scopeId.trim();
    if (!scopeId || scopeId.length > 160) {
      throw erstelleValidierungsFehler('scopeId darf nicht leer sein.');
    }
    const sourceUri = input.sourceUri.trim();
    const targetUri = input.targetUri.trim();
    if (!parseSidelineUri(sourceUri)) {
      throw erstelleValidierungsFehler('Ungültige sourceUri (erwartet gültige sideline://-URI).');
    }
    if (!parseSidelineUri(targetUri)) {
      throw erstelleValidierungsFehler('Ungültige targetUri (erwartet gültige sideline://-URI).');
    }
    if (!ERLAUBTE_ENTITY_RELATIONS.includes(input.relation)) {
      throw erstelleValidierungsFehler(
        `Ungültige relation "${String(input.relation)}" (erlaubt: attachment, pin, embed, reference).`
      );
    }
    const displayMode: EntityDisplayMode =
      input.displayMode && ERLAUBTE_ENTITY_DISPLAY_MODES.includes(input.displayMode)
        ? input.displayMode
        : 'card';
    const config = normalisiereEntityLinkConfig(input.config);
    const id = input.id?.trim() || `lnk-${crypto.randomUUID()}`;
    if (id.length > 120) {
      throw erstelleValidierungsFehler('Entity-Link-ID ist zu lang.');
    }

    let sortOrder =
      typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)
        ? Math.trunc(input.sortOrder)
        : undefined;

    if (sortOrder === undefined) {
      const maxRes = await this.db.query<{ max_sort: string | number | null }>(
        `SELECT COALESCE(MAX(sort_order), -1) AS max_sort
         FROM core.entity_links
         WHERE scope_type = $1 AND scope_id = $2 AND source_uri = $3 AND relation = $4 AND deleted_at IS NULL`,
        [input.scopeType, scopeId, sourceUri, input.relation]
      );
      sortOrder = Number(maxRes.rows[0]?.max_sort ?? -1) + 1;
    }

    const originInstance = input.originInstance?.trim() || null;

    const res = await this.db.query(
      `INSERT INTO core.entity_links (
         id, scope_type, scope_id, source_uri, target_uri,
         relation, display_mode, sort_order, config_json,
         origin_instance, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
       RETURNING *`,
      [
        id,
        input.scopeType,
        scopeId,
        sourceUri,
        targetUri,
        input.relation,
        displayMode,
        sortOrder,
        JSON.stringify(config),
        originInstance,
        input.createdBy.trim(),
      ]
    );
    return mapEntityLinkRow(res.rows[0]);
  }

  async aktualisiereEntityLink(
    id: string,
    patch: {
      displayMode?: EntityDisplayMode;
      sortOrder?: number;
      config?: EntityLinkConfig;
    }
  ): Promise<EntityLinkRecord | null> {
    const vorhanden = await this.findeEntityLinkNachId(id);
    if (!vorhanden) return null;

    const nextDisplayMode: EntityDisplayMode =
      patch.displayMode && ERLAUBTE_ENTITY_DISPLAY_MODES.includes(patch.displayMode)
        ? patch.displayMode
        : vorhanden.displayMode;
    const nextSortOrder =
      typeof patch.sortOrder === 'number' && Number.isFinite(patch.sortOrder)
        ? Math.trunc(patch.sortOrder)
        : vorhanden.sortOrder;
    const nextConfig =
      patch.config !== undefined
        ? normalisiereEntityLinkConfig({ ...vorhanden.config, ...patch.config })
        : vorhanden.config;

    const res = await this.db.query(
      `UPDATE core.entity_links
       SET display_mode = $2,
           sort_order = $3,
           config_json = $4::jsonb,
           updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING *`,
      [vorhanden.id, nextDisplayMode, nextSortOrder, JSON.stringify(nextConfig)]
    );
    return res.rows[0] ? mapEntityLinkRow(res.rows[0]) : null;
  }

  async sortiereEntityLinks(params: {
    scopeType: ScopeTyp;
    scopeId: string;
    sourceUri: string;
    relation: EntityLinkRelation;
    orderedIds: readonly string[];
  }): Promise<EntityLinkRecord[]> {
    const bereinigt = Array.from(
      new Set(params.orderedIds.map((id) => id.trim()).filter(Boolean))
    );
    await this.db.transaction(async (tx) => {
      for (let i = 0; i < bereinigt.length; i++) {
        await tx.query(
          `UPDATE core.entity_links
           SET sort_order = $1, updated_at = NOW()
           WHERE id = $2
             AND scope_type = $3
             AND scope_id = $4
             AND source_uri = $5
             AND relation = $6
             AND deleted_at IS NULL`,
          [
            i,
            bereinigt[i],
            params.scopeType,
            params.scopeId.trim(),
            params.sourceUri.trim(),
            params.relation,
          ]
        );
      }
    });
    return this.listeEntityLinks({
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      sourceUri: params.sourceUri,
      relation: params.relation,
    });
  }

  async loescheEntityLink(id: string): Promise<boolean> {
    const res = await this.db.query(
      `UPDATE core.entity_links
       SET deleted_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL`,
      [id.trim()]
    );
    return res.rowCount > 0;
  }
}
