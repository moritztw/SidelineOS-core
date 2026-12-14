import type { ComponentType } from 'react';
import type { UnterstuetzteSprache } from '../shared/i18n.ts';
import type { PluginThemePreset } from '../shared/theme.ts';
import type {
  ActiveScope,
  BenutzerAccountStatus,
  BenutzerKonto,
  BenutzerSpeicherStatus,
  ClubKontext,
  ClubMitgliedschaft,
  ClubRolle,
  ClubSpeicherStatus,
  EinladungEintrag,
  NotificationPrioritaet,
  PluginId,
  ProfilSichtbarkeit,
  RegistrierungsModus,
  ScopeTyp,
  TeamKontext,
  TeamMitgliedschaft,
  TeamRolle,
  TeamSpeicherStatus,
  TeamStatus,
  WartungsModusStatus,
} from '../shared/types.ts';

export {
  ERLAUBTE_CORE_FONT_PRESETS,
  SIDELINE_CSS_TOKENS,
  STANDARD_THEME_STYLE_CONFIG,
} from '../shared/theme.ts';
export {
  formatSidelineUri,
  loeseSidelineUriAuf,
  parseSidelineUri,
} from '../shared/sidelineUri.ts';
export type { SidelineUriAufloesung, SidelineUriRef } from '../shared/sidelineUri.ts';
export type {
  CoreFontPresetId,
  PluginThemeBackdropConfig,
  PluginThemeFontDeclaration,
  PluginThemePreset,
  PluginThemeStyleConfig,
  PluginThemeTypographyConfig,
  SidelineCssToken,
  ThemeBackdropType,
  ThemeButtonStyle,
  ThemeCardStyle,
  ThemeDensity,
  ThemeMotionPreset,
  ThemeNavStyle,
  ThemeShadowPreset,
  ThemeSidebarStyle,
} from '../shared/theme.ts';
export type {
  ActiveScope,
  BenutzerAccountStatus,
  BenutzerKonto,
  BenutzerSpeicherStatus,
  ClubKontext,
  ClubMitgliedschaft,
  ClubRolle,
  ClubSpeicherStatus,
  EinladungEintrag,
  NotificationPrioritaet,
  PluginId,
  ProfilSichtbarkeit,
  RegistrierungsModus,
  ScopeTyp,
  TeamKontext,
  TeamMitgliedschaft,
  TeamRolle,
  TeamSpeicherStatus,
  TeamStatus,
  WartungsModusStatus,
} from '../shared/types.ts';

export const SIDELINE_SDK_VERSION = '2.0' as const;
export type PluginSdkVersion = typeof SIDELINE_SDK_VERSION;

export type PluginIconName =
  | 'film'
  | 'book-open'
  | 'clipboard-check'
  | 'layers'
  | 'puzzle'
  | 'users'
  | 'hard-drive'
  | 'mail'
  | 'store'
  | 'git-branch'
  | 'shield';

/** Standard-Berechtigungen (sofort mit Installation verfügbar). */
export type StandardPluginPermission =
  | 'db:plugin-schema'
  | 'storage:user-rw'
  | 'storage:team-rw'
  | 'storage:club-rw'
  | 'notifications:send'
  | 'notifications:channel'
  | 'share:public-links'
  | 'theme:presets'
  | 'ui:home-widget'
  | 'ui:profile-tab'
  | 'ui:account-panel'
  | 'ui:club-panel'
  | 'ui:system-panel';

/**
 * Privilegierte System-Capabilities (erfordern explizite Sysadmin-Freigabe).
 * Kein Plugin erhält jemals direkten SQL-Zugriff auf das Schema `core`.
 */
export type PrivilegiertePluginPermission =
  | 'storage:provider'
  | 'storage:driver'
  | 'core:org-manage'
  | 'core:users-manage'
  | 'core:plugins-manage'
  | 'core:storage-quota-manage'
  | 'core:storage-nodes-manage'
  | 'public:routes'
  | 'dev:git-install';

export type PluginPermission = StandardPluginPermission | PrivilegiertePluginPermission;

export const PRIVILEGIERTE_CAPABILITIES: readonly PrivilegiertePluginPermission[] = [
  'storage:provider',
  'storage:driver',
  'core:org-manage',
  'core:users-manage',
  'core:plugins-manage',
  'core:storage-quota-manage',
  'core:storage-nodes-manage',
  'public:routes',
  'dev:git-install',
];

export const PRIVILEGIERTE_CAPABILITY_BESCHREIBUNGEN: Record<
  PrivilegiertePluginPermission,
  { de: string; en: string }
> = {
  'storage:provider': {
    de: 'Zentraler Storage-Provider & Orchestrierung registrierter Storage-Driver',
    en: 'Central storage provider & orchestration of registered storage drivers',
  },
  'storage:driver': {
    de: 'Backend-spezifischer Storage-Driver (z. B. S3/R2/Garage) im Multi-Driver-Pool',
    en: 'Backend-specific storage driver (e.g. S3/R2/Garage) in the multi-driver pool',
  },
  'core:org-manage': {
    de: 'Verwaltung von Vereinen, Teams, Mitgliedschaften, Einladungen & Scope-Modulen',
    en: 'Management of clubs, teams, memberships, invitations & scope modules',
  },
  'core:users-manage': {
    de: 'Globale Benutzerverwaltung (Sysadmin-Kontext)',
    en: 'Global user account management (sysadmin context)',
  },
  'core:plugins-manage': {
    de: 'Globale Plugin-Installation, Upgrade, Rollback, Aktivierung & Deinstallation',
    en: 'Global plugin installation, upgrade, rollback, activation & uninstallation',
  },
  'core:storage-quota-manage': {
    de: 'Verwaltung von Vereins- & Benutzer-Speicherquoten, Verbrauchsabgleich & Standard-Quotas',
    en: 'Management of club & user storage quotas, usage reconciliation & default quotas',
  },
  'core:storage-nodes-manage': {
    de: 'Zuweisung von Storage-Nodes an Vereine und Benutzer',
    en: 'Assignment of storage nodes to clubs and users',
  },
  'public:routes': {
    de: 'Öffentliche, nicht-authentifizierte Gast-Routen & Lese-APIs (z. B. /u/:username für Social-Plugins)',
    en: 'Public, unauthenticated guest routes & read-only APIs (e.g. /u/:username for social plugins)',
  },
  'dev:git-install': {
    de: 'Entwicklungs-Installationen aus Git-Repositories (nur bei ALLOW_DEV_PLUGINS=true)',
    en: 'Development installations from Git repositories (requires ALLOW_DEV_PLUGINS=true)',
  },
};

export function istPrivilegierteCapability(
  permission: PluginPermission
): permission is PrivilegiertePluginPermission {
  return (PRIVILEGIERTE_CAPABILITIES as readonly string[]).includes(permission);
}

// ============================================================================
// Verbindlicher 4-Ebenen-Navigations- & Menü-Vertrag (SDK v2.0)
// ============================================================================

export type PluginSurfaceTyp = 'app' | 'headless' | 'system';
export type PluginScopeEbene = 'user' | 'club' | 'team' | 'global';
export type SettingsPanelZiel = 'account' | 'club' | 'system';

/** Ebene-2-Eintrag in der einheitlichen linken Kontext-Sidebar. */
export interface PluginSidebarItem {
  id: string;
  label: string;
  routeSegment: string;
  requiredClubRoles?: ClubRolle[];
  requiredTeamRoles?: TeamRolle[];
  badgeKey?: string;
}

/** Max. 3 Gruppen pro Plugin in der Kontext-Sidebar. */
export interface PluginSidebarGroup {
  id: string;
  label: string;
  items: PluginSidebarItem[];
}

/** Registrierung eines Panels in /settings/account/*, /admin/club/* oder /admin/system/*. */
export interface PluginSettingsPanelDef {
  id: string;
  target: SettingsPanelZiel;
  group: string;
  label: string;
  labelEn?: string;
  routeSegment: string;
  requiredClubRoles?: ClubRolle[];
  requiredTeamRoles?: TeamRolle[];
}

export type PluginNavigationLayout = 'standard' | 'wide';

/** Start-Hub-Widget-Deklaration (`home:widget`, #33). */
export interface PluginHomeWidgetDef {
  id: string;
  title: string;
  description?: string;
  scopes: ScopeTyp[];
  size?: 'sm' | 'md' | 'lg';
  order?: number;
  routeSegment?: string;
}

/** Profil-Tab-Deklaration (`profile:tab`, #33) – wird von externen Profil-/Social-Plugins eingebettet. */
export interface PluginProfileTabDef {
  id: string;
  label: string;
  routeSegment: string;
  order?: number;
  /** Wenn true, darf der Tab nur für Profile mit `profileVisibility === 'public'` für Gäste geladen werden. */
  requiresPublicProfile?: boolean;
}

/** Generisches Ziel-Routing für `sideline://<pluginSlug>/<entityType>/<id>` (#33). */
export interface PluginEntityRouteDef {
  entityType: string;
  /** Relatives Route-Segment innerhalb des Plugins, z. B. `editor/:id`. */
  routeTemplate: string;
}

/** Deklaration öffentlicher Gast-Routen (erfordert zusätzlich Capability `public:routes` + Sysadmin-Freigabe). */
export interface PluginPublicRouteDef {
  /** Öffentlicher Pfad-Präfix, z. B. `/u` (für `/u/:username`) oder `/p/social`. */
  pathPrefix: string;
  label?: string;
  allowUnauthenticatedApi?: boolean;
}

export interface PluginNavigationManifest {
  /** 'app' = Kachel auf Start-Hub; 'headless'/'system' = kein Hub-Eintrag. */
  surface: PluginSurfaceTyp;
  /** Auf welcher Ebene das Plugin aktiviert und geöffnet wird. */
  scopes: PluginScopeEbene[];
  /** Ebene-2-Navigation in der einheitlichen Kontext-Sidebar (echte URL-Routen). */
  sidebarGroups?: PluginSidebarGroup[];
  /** Panels für Konto-, Vereins- oder System-Administration. */
  settingsPanels?: PluginSettingsPanelDef[];
  /** Optional: startet standardmäßig mit ausgeblendeter linker Core-Menüleiste (z. B. für Editoren). */
  defaultSidebarCollapsed?: boolean;
  /** Optional: 'wide' nutzt die volle Viewport-Breite ohne max-w-Grenze und klappt die Sidebar standardmäßig ein. */
  layout?: PluginNavigationLayout;
}

export interface PluginManifest {
  id: PluginId;
  name: string;
  kurzbeschreibung: string;
  version: string;
  sdkVersion: PluginSdkVersion;
  minCoreVersion: string;
  icon: PluginIconName;
  permissions: PluginPermission[];
  navigation: PluginNavigationManifest;
  storagePrefix?: string;
  repositoryUrl?: string;
  author?: string;
  themes?: PluginThemePreset[];
  /** Optionale Start-Hub-Widgets (`ui:home-widget`, #33). */
  widgets?: PluginHomeWidgetDef[];
  /** Optionale Profil-Tabs (`ui:profile-tab`, #33) für externe Profil-/Social-Plugins. */
  profileTabs?: PluginProfileTabDef[];
  /** Optionale Entitätsrouten für den `sideline://`-URI-Resolver (#33). */
  entityRoutes?: PluginEntityRouteDef[];
  /** Optionale öffentliche Gast-Routen (erfordert Sysadmin-freigegebene Capability `public:routes`, #33). */
  publicRoutes?: PluginPublicRouteDef[];
}

// ============================================================================
// Virtueller Storage-Broker & Multi-Node Storage-Provider (#21, #22, #24)
// ============================================================================

export interface StorageMultipartPartRef {
  partNumber: number;
  etag: string;
}

export interface StoragePresignUploadParams {
  objectPath: string;
  contentType?: string;
  fileSizeBytes?: number;
  expiresInSeconds?: number;
}

export interface StoragePresignDownloadParams {
  objectPath: string;
  expiresInSeconds?: number;
}

/** Speicherort-agnostischer Scope für Fach-Plugins (Core erzwingt Präfix, Archiv- & Quota-Regeln). */
export interface PluginStorageScope {
  readonly prefix: string;
  getSignedUploadUrl(
    params: StoragePresignUploadParams
  ): Promise<{ url: string; key: string; expiresIn: number }>;
  getSignedDownloadUrl(
    params: StoragePresignDownloadParams
  ): Promise<{ url: string; key: string; expiresIn: number }>;
  initiateMultipartUpload(params: {
    objectPath: string;
    contentType?: string;
    fileSizeBytes?: number;
  }): Promise<{ uploadId: string; key: string; maxFileSizeBytes: number }>;
  getSignedMultipartPartUrl(params: {
    objectPath: string;
    uploadId: string;
    partNumber: number;
    expiresInSeconds?: number;
  }): Promise<{ url: string; key: string; partNumber: number; expiresIn: number }>;
  completeMultipartUpload(params: {
    objectPath: string;
    uploadId: string;
    parts: StorageMultipartPartRef[];
  }): Promise<{ key: string; etag?: string; location?: string }>;
  abortMultipartUpload(params: { objectPath: string; uploadId: string }): Promise<void>;
  deleteObject(objectPath: string, estimatedBytes?: number): Promise<void>;
}

/**
 * Provider-Interface für ein `storage:provider`-Plugin (z. B. `SidelineOS-storage-s3`).
 * Unterstützt virtuelles Multi-Node-Routing über `nodeId` (#22).
 */
export interface StorageProviderAdapter {
  readonly providerId: string;
  readonly label: string;
  presignUpload(params: {
    nodeId: string;
    key: string;
    contentType?: string;
    expiresInSeconds: number;
  }): Promise<{ url: string; key: string; expiresIn: number }>;
  presignDownload(params: {
    nodeId: string;
    key: string;
    expiresInSeconds: number;
  }): Promise<{ url: string; key: string; expiresIn: number }>;
  initiateMultipartUpload(params: {
    nodeId: string;
    key: string;
    contentType?: string;
  }): Promise<{ uploadId: string; key: string }>;
  presignMultipartPart(params: {
    nodeId: string;
    key: string;
    uploadId: string;
    partNumber: number;
    expiresInSeconds: number;
  }): Promise<{ url: string; key: string; partNumber: number; expiresIn: number }>;
  completeMultipartUpload(params: {
    nodeId: string;
    key: string;
    uploadId: string;
    parts: StorageMultipartPartRef[];
  }): Promise<{ key: string; etag?: string; location?: string }>;
  abortMultipartUpload(params: {
    nodeId: string;
    key: string;
    uploadId: string;
  }): Promise<void>;
  deleteObject(params: { nodeId: string; key: string }): Promise<void>;
  healthCheck?(nodeId?: string): Promise<{ ok: boolean; nachricht: string }>;
  /**
   * Optionaler Core-Lifecycle-Hook: wird bei Registrierung eines freigegebenen `storage:provider`
   * unmittelbar aufgerufen, damit die Driver-Registry (und optional der eigene DB-Scope) bereits
   * vor dem ersten HTTP-Request an das Provider-Plugin verfügbar ist (vermeidet Cold-Start-Fehler).
   */
  attachStorageDrivers?(storageDrivers: PluginCoreStorageDriversScope, db?: PluginDbScope): void;
}

export type StorageDriverNodeStatus = 'ACTIVE' | 'DRAINING' | 'READONLY';

export interface StorageDriverCapabilities {
  /** Unterstützt direkte signierte Upload-/Download-URLs (z. B. S3/R2/MinIO/Garage). */
  directPresignedUrls: boolean;
  /** Unterstützt mehrteilige Uploads über Presigned Part-URLs. */
  multipartUpload: boolean;
}

export type StorageNodeOwnerScope = 'system' | `club:${string}` | `user:${string}`;

export interface StorageDriverConfigField {
  key: string;
  label: string;
  labelEn?: string;
  type: 'text' | 'url' | 'password' | 'boolean' | 'select';
  required: boolean;
  placeholder?: string;
  secret?: boolean;
  options?: Array<{ value: string; label: string }>;
}

export interface StorageDriverNodeDescriptor {
  driverId: string;
  nodeId: string;
  qualifiedNodeId: string;
  label: string;
  status: StorageDriverNodeStatus;
  isDefault: boolean;
  /** Default bei bestehenden Drivern: 'system'. BYO-Nodes tragen 'club:<id>' oder 'user:<uuid>'. */
  ownerScope?: StorageNodeOwnerScope;
  endpoint?: string;
  region?: string;
  bucket?: string;
}

export interface StorageDriverObjectMeta {
  key: string;
  size: number;
  etag?: string;
  contentType?: string;
  lastModified?: string;
}

export interface StorageDriverListObjectsResult {
  objects: StorageDriverObjectMeta[];
  nextCursor?: string;
  isTruncated: boolean;
}

/**
 * Verbindlicher Vertrag für ein `storage:driver`-Plugin (z. B. `SidelineOS-storage-s3`).
 * Wird durch das Basis-Provider-Plugin (`SidelineOS-storage`) über `ctx.coreAdmin.storageDrivers` orchestriert.
 */
export interface StorageDriverAdapter {
  readonly driverId: string;
  readonly label: string;
  readonly capabilities: StorageDriverCapabilities;
  /** Optional: True, wenn der Driver mandantenisolierte BYO-Storage-Nodes unterstützt. */
  readonly supportsSelfService?: boolean;
  /** Deklaratives Konfigurationsschema für den Self-Service-Assistenten in SidelineOS-storage. */
  readonly configSchema?: readonly StorageDriverConfigField[];

  // ---- Pflicht-Datenhandling (für alle Backends) ----
  listNodes(): Promise<StorageDriverNodeDescriptor[]>;
  healthCheck(nodeId?: string): Promise<{ ok: boolean; nachricht: string; latencyMs?: number }>;
  statObject(params: { nodeId: string; key: string }): Promise<StorageDriverObjectMeta | null>;
  listObjects(params: {
    nodeId: string;
    prefix: string;
    cursor?: string;
    limit?: number;
  }): Promise<StorageDriverListObjectsResult>;
  readObjectStream(params: {
    nodeId: string;
    key: string;
  }): Promise<{ body: Uint8Array; contentType?: string; size: number; etag?: string }>;
  writeObjectStream(params: {
    nodeId: string;
    key: string;
    body: Uint8Array;
    contentType?: string;
  }): Promise<{ key: string; size: number; etag?: string }>;
  deleteObject(params: { nodeId: string; key: string }): Promise<void>;

  // ---- Optionale Self-Service-BYO-Operationen (Handshake 2.1) ----
  testScopedNodeConfig?(params: {
    ownerScope: `club:${string}` | `user:${string}`;
    config: Record<string, unknown>;
  }): Promise<{ ok: boolean; nachricht: string; latencyMs?: number }>;
  upsertScopedNode?(params: {
    ownerScope: `club:${string}` | `user:${string}`;
    nodeId?: string;
    label: string;
    config: Record<string, unknown>;
  }): Promise<StorageDriverNodeDescriptor>;
  deleteScopedNode?(params: {
    ownerScope: `club:${string}` | `user:${string}`;
    nodeId: string;
  }): Promise<void>;

  // ---- Optionale Direkt-Transfer-Operationen (Presigned URLs & Multipart) ----
  presignUpload?(params: {
    nodeId: string;
    key: string;
    contentType?: string;
    expiresInSeconds: number;
  }): Promise<{ url: string; key: string; expiresIn: number }>;
  presignDownload?(params: {
    nodeId: string;
    key: string;
    expiresInSeconds: number;
  }): Promise<{ url: string; key: string; expiresIn: number }>;
  initiateMultipartUpload?(params: {
    nodeId: string;
    key: string;
    contentType?: string;
  }): Promise<{ uploadId: string; key: string }>;
  presignMultipartPart?(params: {
    nodeId: string;
    key: string;
    uploadId: string;
    partNumber: number;
    expiresInSeconds: number;
  }): Promise<{ url: string; key: string; partNumber: number; expiresIn: number }>;
  completeMultipartUpload?(params: {
    nodeId: string;
    key: string;
    uploadId: string;
    parts: StorageMultipartPartRef[];
  }): Promise<{ key: string; etag?: string; location?: string }>;
  abortMultipartUpload?(params: {
    nodeId: string;
    key: string;
    uploadId: string;
  }): Promise<void>;
}

/**
 * Zerlegt eine qualifizierte Storage-Node-ID (`<driverId>:<nodeId>`) oder Legacy-Node-ID (`default`, `garage-eu-1`).
 */
export function parseQualifiedNodeId(rawNodeId: string): { driverId: string | null; nodeId: string } {
  const bereinigt = rawNodeId.trim();
  const trenner = bereinigt.indexOf(':');
  if (trenner <= 0 || trenner === bereinigt.length - 1) {
    return { driverId: null, nodeId: bereinigt };
  }
  return {
    driverId: bereinigt.slice(0, trenner),
    nodeId: bereinigt.slice(trenner + 1),
  };
}

// ============================================================================
// Notification-Dispatcher & Channel-Plugins (`SidelineOS-channel-smtp`, etc.)
// ============================================================================

export interface NotificationEmpfaengerInfo {
  uuid: string;
  vollerName: string;
  benutzername: string;
  email: string;
  preferredLocale: UnterstuetzteSprache;
}

export interface NotificationPayload {
  eventType: string;
  title: string;
  message: string;
  linkPath?: string;
  priority?: NotificationPrioritaet;
  recipientUserUuids?: string[];
  channels?: string[];
  metadata?: Record<string, unknown>;
}

export interface NotificationDispatchEvent {
  eventType: string;
  title: string;
  message: string;
  linkPath?: string;
  priority: NotificationPrioritaet;
  sourcePluginId: string;
  clubId?: string;
  teamId?: string;
  recipients: NotificationEmpfaengerInfo[];
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface NotificationChannelErgebnis {
  channelId: string;
  providerPluginId: string;
  status: 'sent' | 'skipped' | 'failed';
  delivered: number;
  error?: string;
}

export interface NotificationDispatchErgebnis {
  notificationIds: string[];
  recipientCount: number;
  channelResults: NotificationChannelErgebnis[];
}

export interface PluginNotificationChannelDef {
  id: string;
  label: string;
  description?: string;
  /** Wenn true, wird der Kanal nur versendet, wenn er explizit angefordert wird oder für System-Events aktiv ist. */
  explicitOnly?: boolean;
}

export interface PluginNotificationChannelInfo {
  id: string;
  label: string;
  description?: string;
  providerPluginId: string;
  aktiv: boolean;
}

export interface PluginNotificationScope {
  send(payload: NotificationPayload): Promise<NotificationDispatchErgebnis>;
  listChannels(): Promise<PluginNotificationChannelInfo[]>;
}

// ============================================================================
// Privilegierte Core-Admin-Scopes (ersetzen direkten Zugriff auf core.*)
// ============================================================================

export interface VerfuegbaresFachModulInfo {
  pluginId: PluginId;
  version: string;
  manifest: PluginManifest;
}

export interface PluginCoreOrgScope {
  listClubs(): Promise<ClubKontext[]>;
  createClub(input: { slug: string; name: string; metadata?: Record<string, unknown> }): Promise<ClubKontext>;
  updateClub(clubId: string, patch: { name?: string; metadata?: Record<string, unknown> }): Promise<ClubKontext | null>;
  listTeams(clubId: string, optionen?: { includeArchived?: boolean }): Promise<TeamKontext[]>;
  createTeam(input: {
    clubId: string;
    slug: string;
    name: string;
    akzentFarbe?: string;
    metadata?: Record<string, unknown>;
  }): Promise<TeamKontext>;
  updateTeam(
    teamId: string,
    patch: { name?: string; akzentFarbe?: string; metadata?: Record<string, unknown> }
  ): Promise<TeamKontext | null>;
  setTeamStatus(teamId: string, status: TeamStatus): Promise<TeamKontext | null>;
  listClubMembers(clubId: string): Promise<Array<ClubMitgliedschaft & { user: BenutzerKonto }>>;
  upsertClubMembership(input: {
    userUuid: string;
    clubId: string;
    rolle: ClubRolle;
    status?: 'ACTIVE' | 'PENDING' | 'SUSPENDED';
  }): Promise<ClubMitgliedschaft>;
  /** Entfernt Vereinsmitgliedschaft inkl. aller zugehörigen Teammitgliedschaften im Verein (Konto bleibt erhalten). */
  removeClubMembership(clubId: string, userUuid: string): Promise<boolean>;
  listTeamMembers(teamId: string): Promise<Array<TeamMitgliedschaft & { user: BenutzerKonto }>>;
  upsertTeamMembership(input: {
    userUuid: string;
    teamId: string;
    rolle: TeamRolle;
    groups?: string[];
    status?: 'ACTIVE' | 'PENDING' | 'SUSPENDED';
  }): Promise<TeamMitgliedschaft>;
  /** Entfernt ausschließlich die Zuordnung zum angegebenen Team (Vereinsmitgliedschaft & Konto bleiben erhalten). */
  removeTeamMembership(teamId: string, userUuid: string): Promise<boolean>;
  createInvitation(input: {
    clubId: string;
    teamId?: string | null;
    clubRolle?: ClubRolle;
    teamRolle?: TeamRolle;
    groups?: string[];
    zielEmail?: string;
    bestaetigungErforderlich?: boolean;
    gueltigBis: string;
  }): Promise<{ einladung: EinladungEintrag; token: string; pfad: string }>;
  listInvitations(clubId: string): Promise<EinladungEintrag[]>;
  revokeInvitation(invitationId: string): Promise<boolean>;
  /** Liefert ausschließlich global aktivierte Fachmodule (`surface === 'app'`) für Vereinsadmins (#28). */
  listAvailableModules(): Promise<VerfuegbaresFachModulInfo[]>;
  /** Liest freigeschaltete Module für den eigenen Verein oder eigene Teams (#28). */
  listScopeModules(scopeTyp: ScopeTyp, scopeId: string): Promise<PluginId[]>;
  /** Schaltet ein global aktives Fachmodul für den eigenen Verein oder ein eigenes Team frei/aus (#28). */
  setScopeModuleEnabled(
    scopeTyp: ScopeTyp,
    scopeId: string,
    pluginId: PluginId,
    enabled: boolean
  ): Promise<void>;
}

export interface PluginCoreUsersScope {
  listUsers(): Promise<BenutzerKonto[]>;
  findUser(userUuid: string): Promise<BenutzerKonto | null>;
  createUser(input: {
    benutzername: string;
    vollerName: string;
    email: string;
    passwort: string;
    istSysadmin?: boolean;
    metadata?: Record<string, unknown>;
  }): Promise<BenutzerKonto>;
  updateUser(
    userUuid: string,
    patch: {
      vollerName?: string;
      email?: string;
      istSysadmin?: boolean;
      accountStatus?: BenutzerAccountStatus;
      metadata?: Record<string, unknown>;
    }
  ): Promise<BenutzerKonto | null>;
  /** Erzeugt einen einmaligen Passwort-Reset-Token (Standard: 24h gültig), einlösbar unter `/api/v2/auth/reset-password`. */
  createPasswordResetToken(
    userUuid: string,
    expiresInHours?: number
  ): Promise<{ token: string; gueltigBis: string }>;
  /** DSGVO-konforme Löschung (Core schützt aktives Eigenkonto und letzten aktiven Sysadmin). */
  deleteUser(userUuid: string): Promise<boolean>;
  /** Liest den globalen Registrierungs-Modus (`open` | `invite_only` | `closed`). */
  getRegistrationMode(): Promise<RegistrierungsModus>;
  /** Setzt den globalen Registrierungs-Modus (`open` | `invite_only` | `closed`). */
  setRegistrationMode(mode: RegistrierungsModus): Promise<RegistrierungsModus>;
}

export interface PluginUpgradeErgebnis {
  pluginId: PluginId;
  version: string;
  previousVersion: string | null;
  approvedCapabilities: PrivilegiertePluginPermission[];
  pendingCapabilities: PrivilegiertePluginPermission[];
  reloadRequired: boolean;
}

export interface PluginRollbackErgebnis {
  pluginId: PluginId;
  version: string;
  rolledBackFromVersion: string;
  reloadRequired: boolean;
  dbHinweis: string;
}

export interface PluginCorePluginsScope {
  listInstalled(): Promise<
    Array<{
      pluginId: PluginId;
      version: string;
      previousVersion?: string | null;
      enabledGlobally: boolean;
      approvedCapabilities: PrivilegiertePluginPermission[];
      pendingCapabilities?: PrivilegiertePluginPermission[];
      manifest: PluginManifest;
      lastError?: string | null;
    }>
  >;
  setEnabledGlobally(pluginId: PluginId, enabled: boolean): Promise<boolean>;
  setScopeModuleEnabled(scopeTyp: ScopeTyp, scopeId: string, pluginId: PluginId, enabled: boolean): Promise<void>;
  listScopeModules(scopeTyp: ScopeTyp, scopeId: string): Promise<PluginId[]>;
  installArchiveBuffer(archiveBuffer: Uint8Array, sourceLabel?: string): Promise<{ pluginId: PluginId; version: string }>;
  installArchiveUrl(archiveUrl: string): Promise<{ pluginId: PluginId; version: string }>;
  /** Atomares Blue/Green-Upgrade: behält bestehende Daten, Scope-Aktivierungen und bisherige Freigaben (#32). */
  upgradePlugin(
    pluginId: PluginId,
    source: { archiveUrl?: string; archiveBuffer?: Uint8Array; sourceLabel?: string }
  ): Promise<PluginUpgradeErgebnis>;
  /** Sofortiger Rollback auf die vorherige installierte Version (#32). */
  rollbackPlugin(pluginId: PluginId): Promise<PluginRollbackErgebnis>;
  uninstall(pluginId: PluginId): Promise<boolean>;
}

export interface CoreStorageDefaultQuota {
  /** Standard-Limit für neu angelegte Vereine/Benutzer in Bytes (`null` = unbegrenzt, `0` = Uploads deaktiviert). */
  defaultQuotaBytes: number | null;
  /** Standard-Soft-Limit in Prozent (50..99, Default 90). */
  defaultSoftLimitPercent: number;
  /** Optionaler Standard-Node (z. B. `default` oder `s3:garage-eu-1`). */
  defaultNodeId?: string;
}

export interface UserSpeicherUebersichtEintrag {
  uuid: string;
  benutzername: string;
  vollerName: string;
  speicher: BenutzerSpeicherStatus;
}

export interface TeamSpeicherUebersichtEintrag {
  teamId: string;
  clubId: string;
  slug: string;
  name: string;
  status: TeamStatus;
  speicher: TeamSpeicherStatus;
}

export interface PluginCoreStorageQuotaScope {
  getClubStorage(clubId: string): Promise<ClubSpeicherStatus | null>;
  setClubQuota(
    clubId: string,
    params: { quotaBytes: number | null; softLimitPercent?: number }
  ): Promise<ClubSpeicherStatus | null>;
  reconcileClubUsage(clubId: string, exactUsedBytes: number): Promise<ClubSpeicherStatus | null>;
  getDefaultQuota(): Promise<CoreStorageDefaultQuota>;
  setDefaultQuota(params: CoreStorageDefaultQuota): Promise<CoreStorageDefaultQuota>;
  /** Optionale harte Team-Unterkontingente innerhalb eines Vereins-Pools (Handshake 2.5). */
  listTeamStorages(clubId: string): Promise<TeamSpeicherUebersichtEintrag[]>;
  getTeamStorage(teamId: string): Promise<TeamSpeicherStatus | null>;
  setTeamQuota(
    teamId: string,
    params: { quotaBytes: number | null; softLimitPercent?: number }
  ): Promise<TeamSpeicherStatus | null>;
  reconcileTeamUsage(teamId: string, exactUsedBytes: number): Promise<TeamSpeicherStatus | null>;
  /** Datensparsame Speicher-Metadaten aller Benutzer (ohne E-Mail/Rollen) für SidelineOS-storage. */
  listUserStorages(): Promise<UserSpeicherUebersichtEintrag[]>;
  /** Persönlicher User-Speicherpool (#31, Startwert 0 MB). */
  getUserStorage(userUuid: string): Promise<BenutzerSpeicherStatus | null>;
  setUserQuota(
    userUuid: string,
    params: { quotaBytes: number | null; softLimitPercent?: number }
  ): Promise<BenutzerSpeicherStatus | null>;
  reconcileUserUsage(userUuid: string, exactUsedBytes: number): Promise<BenutzerSpeicherStatus | null>;
  getDefaultUserQuota(): Promise<CoreStorageDefaultQuota>;
  setDefaultUserQuota(params: CoreStorageDefaultQuota): Promise<CoreStorageDefaultQuota>;
}

export interface PluginCoreStorageNodesScope {
  getClubNode(clubId: string): Promise<string | null>;
  assignClubNode(clubId: string, nodeId: string): Promise<ClubSpeicherStatus | null>;
  getUserNode(userUuid: string): Promise<string | null>;
  assignUserNode(userUuid: string, nodeId: string): Promise<BenutzerSpeicherStatus | null>;
}

/**
 * Dedizierter Self-Service-Storage-Scope (Handshake 2.4, Option A):
 * Verfügbar für freigegebene `storage:provider`-Plugins im `user`-Scope (jeder Benutzer für sich)
 * sowie im `club`-Scope (für `CLUB_ADMIN` dieses Vereins / Sysadmin).
 * Erlaubt ausschließlich das Umschalten zwischen eigenen BYO-Nodes (`ownerScope` passend) und `'default'`.
 */
export interface PluginSelfServiceStorageScope {
  readonly ownerScope: `user:${string}` | `club:${string}`;
  getOwnStorageStatus(): Promise<BenutzerSpeicherStatus | ClubSpeicherStatus | null>;
  assignOwnNode(nodeId: string): Promise<BenutzerSpeicherStatus | ClubSpeicherStatus | null>;
}

export interface RegisteredStorageDriverInfo {
  pluginId: string;
  driverId: string;
  label: string;
  capabilities: StorageDriverCapabilities;
  supportsSelfService?: boolean;
  configSchema?: readonly StorageDriverConfigField[];
}

export interface PluginCoreStorageDriversScope {
  /** Listet alle aktiv registrierten und freigegebenen Storage-Driver-Plugins. */
  listDrivers(): RegisteredStorageDriverInfo[];
  /** Gibt den Adapter eines bestimmten Drivers zurück (oder `null`). */
  getDriver(driverId: string): StorageDriverAdapter | null;
  /** Aggregiert `listNodes()` über alle registrierten Driver. */
  listAllNodes(): Promise<StorageDriverNodeDescriptor[]>;
}

export interface PluginCoreAdminScope {
  org?: PluginCoreOrgScope;
  users?: PluginCoreUsersScope;
  plugins?: PluginCorePluginsScope;
  storageQuota?: PluginCoreStorageQuotaScope;
  storageNodes?: PluginCoreStorageNodesScope;
  storageDrivers?: PluginCoreStorageDriversScope;
}

// ============================================================================
// Frontend- & Backend-Plugin-Definitionen (SDK v2.0)
// ============================================================================

export interface PluginLaufzeitKontext {
  pluginId: PluginId;
  /** Aktiver Multi-Scope-Kontext (`user`, `club` oder `team`, #31). */
  activeScope: ActiveScope;
  club: ClubKontext | null;
  team: TeamKontext | null;
  isReadOnly: boolean;
  clubRolle: ClubRolle | null;
  effektiveTeamRolle: TeamRolle | null;
  user: BenutzerKonto;
  userGroups: string[];
  activeView: string;
  navigateToView: (routeSegment: string) => void;
  /** Löst eine `sideline://`-URI im Core auf und navigiert bei Erfolg dorthin (#33). */
  navigateToUri?: (sidelineUri: string) => boolean;
  locale: UnterstuetzteSprache;
  apiBaseUrl: string;
  apiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
}

export interface PluginAnsichtProps {
  ctx: PluginLaufzeitKontext;
}

export interface PluginHomeWidgetProps {
  widgetId: string;
  ctx: PluginLaufzeitKontext;
  openPlugin: (routeSegment?: string) => void;
}

export interface PluginProfileTabProps {
  tabId: string;
  targetUser: {
    uuid: string;
    benutzername: string;
    vollerName: string;
    profileVisibility: ProfilSichtbarkeit;
    metadata: Record<string, unknown>;
  };
  viewer: BenutzerKonto | null;
  locale: UnterstuetzteSprache;
  publicApiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
}

export interface PluginPublicRouteProps {
  pluginId: PluginId;
  path: string;
  locale: UnterstuetzteSprache;
  viewer: BenutzerKonto | null;
  publicApiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
  navigate: (path: string) => void;
  /** Alle registrierten `profile:tab`-Plugins, die das öffentliche Plugin einbetten kann (#33). */
  registeredProfileTabs: Array<{
    pluginId: PluginId;
    tab: PluginProfileTabDef;
    component?: ComponentType<PluginProfileTabProps>;
  }>;
}

export interface PluginSettingsPanelProps {
  panelId: string;
  target: SettingsPanelZiel;
  club: ClubKontext | null;
  team: TeamKontext | null;
  user: BenutzerKonto;
  locale: UnterstuetzteSprache;
  apiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
  onContextRefresh: () => Promise<void>;
}

export interface SidelinePlugin {
  manifest: PluginManifest;
  HauptAnsicht?: ComponentType<PluginAnsichtProps>;
  OeffentlicheAnsicht?: ComponentType<{ token: string; locale: UnterstuetzteSprache }>;
  /** Optionale Start-Hub-Widget-Komponente (`ui:home-widget`, #33). */
  HomeWidget?: ComponentType<PluginHomeWidgetProps>;
  /** Optionale Profil-Tab-Komponente (`ui:profile-tab`, #33). */
  ProfileTab?: ComponentType<PluginProfileTabProps>;
  /** Optionale öffentliche Gast-Route-Komponente (Capability `public:routes`, #33). */
  OeffentlicheRouteAnsicht?: ComponentType<PluginPublicRouteProps>;
  SettingsPanel?: ComponentType<PluginSettingsPanelProps>;
}

export interface PluginSqlMigration {
  name: string;
  sql: string;
}

export interface PluginDbScope {
  readonly schemaName: string;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number }>;
}

export interface PluginBackendAnfrage {
  method: string;
  path: string;
  scope: 'user' | 'team' | 'club' | 'system';
  params: Record<string, string>;
  query: Record<string, unknown>;
  body: unknown;
}

export interface PluginBackendAntwort {
  status: number;
  body: unknown;
}

export interface PluginBackendKontext {
  pluginId: PluginId;
  manifest: PluginManifest;
  db: PluginDbScope;
  storage?: PluginStorageScope;
  /** Mandantenisolierter Self-Service-Storage-Scope (nur für freigegebene `storage:provider`-Plugins). */
  selfServiceStorage?: PluginSelfServiceStorageScope;
  notifications?: PluginNotificationScope;
  coreAdmin?: PluginCoreAdminScope;
  user: BenutzerKonto;
  locale: UnterstuetzteSprache;
  /** Aktiver Multi-Scope-Kontext (`user`, `club` oder `team`, #31). */
  activeScope: ActiveScope;
  club: ClubKontext | null;
  team: TeamKontext | null;
  isReadOnly: boolean;
  clubRolle: ClubRolle | null;
  effektiveTeamRolle: TeamRolle | null;
  userGroups: string[];
  hasPermission(permission: PluginPermission): boolean;
  hasApprovedCapability(capability: PrivilegiertePluginPermission): boolean;
}

export interface OeffentlichesBenutzerProfilBasis {
  uuid: string;
  benutzername: string;
  vollerName: string;
  profileVisibility: ProfilSichtbarkeit;
  metadata: Record<string, unknown>;
}

export interface PluginPublicKontext {
  pluginId: PluginId;
  manifest: PluginManifest;
  /** True, wenn über Sysadmin-freigegebene Capability `public:routes` angesprochen (#33). */
  isPublicRoute?: boolean;
  /** Eingeloggter Betrachter (falls gültige Session vorhanden), ansonsten `null` für Gäste. */
  viewer?: BenutzerKonto | null;
  /** Sichere, datensparsame Profil-Abfrage für Social-/Profil-Plugins (respektiert Kontostatus & Sichtbarkeit). */
  findUserByUsername?: (username: string) => Promise<OeffentlichesBenutzerProfilBasis | null>;
  /** Liefert alle global aktiven `profile:tab`-Definitionen anderer Plugins. */
  listProfileTabs?: () => Promise<Array<{ pluginId: PluginId; tab: PluginProfileTabDef }>>;
  getSignedDownloadUrlForTeam?: (params: {
    teamId: string;
    objectPath: string;
    expiresInSeconds?: number;
  }) => Promise<{ url: string; key: string; expiresIn: number }>;
  getSignedDownloadUrlForUser?: (params: {
    userUuid: string;
    objectPath: string;
    expiresInSeconds?: number;
  }) => Promise<{ url: string; key: string; expiresIn: number }>;
}

export interface SidelineBackendPlugin {
  manifest: PluginManifest;
  migrations?: readonly PluginSqlMigration[];
  storageProvider?: StorageProviderAdapter;
  /** Optionaler backend-spezifischer Storage-Driver (Capability `storage:driver`). */
  storageDriver?: StorageDriverAdapter;
  /**
   * Optionaler Hook für Plugins mit Permission `theme:presets`: liefert zusätzlich zu den
   * statischen `manifest.themes` dynamische Theme-Engine-2.0-Presets aus dem eigenen Plugin-Schema.
   * Muss schnell (< 1.500 ms) aus der lokalen DB lesen und ausschließlich öffentliche Presets liefern.
   */
  listThemePresets?: (ctx: {
    pluginId: PluginId;
    manifest: PluginManifest;
    db: PluginDbScope;
  }) => Promise<readonly PluginThemePreset[]>;
  notificationChannels?: PluginNotificationChannelDef[];
  deliverNotification?: (
    event: NotificationDispatchEvent,
    ctx: { pluginId: PluginId; manifest: PluginManifest; channelId: string; db: PluginDbScope }
  ) => Promise<{ delivered: number; error?: string }>;
  handleRequest?: (
    req: PluginBackendAnfrage,
    ctx: PluginBackendKontext
  ) => Promise<PluginBackendAntwort>;
  handlePublicRequest?: (
    req: Omit<PluginBackendAnfrage, 'params' | 'scope'>,
    db: PluginDbScope,
    publicCtx: PluginPublicKontext
  ) => Promise<PluginBackendAntwort>;
}

export function definierePlugin(plugin: SidelinePlugin): SidelinePlugin {
  return plugin;
}

export function definiereBackendPlugin(plugin: SidelineBackendPlugin): SidelineBackendPlugin {
  return plugin;
}
