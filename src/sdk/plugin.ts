import type { ComponentType, ReactNode } from 'react';
import type { UnterstuetzteSprache } from '../shared/i18n.ts';
import type { PluginThemePreset } from '../shared/theme.ts';
import type {
  ActiveScope,
  AnalyticsRollupPunkt,
  BenutzerAccountStatus,
  BenutzerKonto,
  BenutzerSpeicherStatus,
  EffektiveSpaceBerechtigung,
  EinladungEintrag,
  GrantPermission,
  MemberSpaceSummary,
  MitgliedschaftStatus,
  NotificationPrioritaet,
  PluginId,
  PrincipalRef,
  ProfilSichtbarkeit,
  RegistrierungsModus,
  ResourceGrantRecord,
  ScopeTyp,
  SpaceBreadcrumbEintrag,
  SpaceDepth,
  SpaceJoinPolicy,
  SpaceKind,
  SpaceKontext,
  SpaceLockInfo,
  SpaceMemberListVisibility,
  SpaceMitgliedschaft,
  SpaceRolle,
  SpaceSpeicherStatus,
  SpaceStatus,
  SpaceStorageMode,
  SpaceVisibility,
  SpeicherStatus,
  WartungsModusStatus,
} from '../shared/types.ts';

export {
  ERLAUBTE_CORE_FONT_PRESETS,
  SIDELINE_CSS_TOKENS,
  STANDARD_THEME_STYLE_CONFIG,
} from '../shared/theme.ts';
export {
  baueHomeSourceUri,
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
export {
  GRANT_PERMISSION_RANG,
  MAX_SPACE_DEPTH,
  SPACE_ROLLEN_RANG,
  berechneSpeicherStatus,
  hatMindestensGrantPermission,
  hatMindestensSpaceRolle,
  holeSpaceKindLabel,
  holeSpaceRollenLabel,
  istGueltigerPrincipalRef,
} from '../shared/types.ts';
export type {
  ActiveScope,
  AnalyticsRollupPunkt,
  BenutzerAccountStatus,
  BenutzerKonto,
  BenutzerSpeicherStatus,
  EffektiveSpaceBerechtigung,
  EinladungEintrag,
  GrantPermission,
  MemberSpaceSummary,
  MitgliedschaftStatus,
  NotificationPrioritaet,
  PluginId,
  PrincipalRef,
  ProfilSichtbarkeit,
  RegistrierungsModus,
  ResourceGrantRecord,
  ScopeTyp,
  SpaceBreadcrumbEintrag,
  SpaceDepth,
  SpaceJoinPolicy,
  SpaceKind,
  SpaceKontext,
  SpaceLockInfo,
  SpaceMemberListVisibility,
  SpaceMitgliedschaft,
  SpaceRolle,
  SpaceSpeicherStatus,
  SpaceStatus,
  SpaceStorageMode,
  SpaceVisibility,
  SpeicherStatus,
  WartungsModusStatus,
} from '../shared/types.ts';

export const SIDELINE_SDK_VERSION = '3.0' as const;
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
  | 'shield'
  | 'calendar'
  | 'bar-chart-3'
  | 'activity'
  | 'share-2'
  | 'clock'
  | 'file-text'
  | 'globe'
  | 'building-2'
  | 'folder-tree'
  | 'sparkles';

/** Katalog-Kategorie für Store, zentralen Katalog (`moritztw/SidelineOS`) und Dokumentation. */
export type PluginCatalogCategory =
  | 'core'
  | 'dev'
  | 'tactics'
  | 'creation'
  | 'organisation'
  | 'community'
  | 'data';

export const ERLAUBTE_CATALOG_CATEGORIES: readonly PluginCatalogCategory[] = [
  'core',
  'dev',
  'tactics',
  'creation',
  'organisation',
  'community',
  'data',
];

/** Fachliche Endnutzer-Sektion in der Kontext-Sidebar (Zone 2B) & Mobile Bottom-Tabs. */
export type PluginNavigationSection =
  | 'overview'
  | 'organisation'
  | 'tactics'
  | 'creation'
  | 'members'
  | 'community'
  | 'tools';

export const ERLAUBTE_NAVIGATION_SECTIONS: readonly PluginNavigationSection[] = [
  'overview',
  'organisation',
  'tactics',
  'creation',
  'members',
  'community',
  'tools',
];

/** Standard-Berechtigungen (sofort mit Installation verfügbar). */
export type StandardPluginPermission =
  | 'db:plugin-schema'
  | 'storage:user-rw'
  | 'storage:space-rw'
  | 'notifications:send'
  | 'notifications:channel'
  | 'share:public-links'
  | 'grants:manage'
  | 'metrics:emit'
  | 'theme:presets'
  | 'ui:home-widget'
  | 'ui:profile-tab'
  | 'ui:entity-slot'
  | 'ui:entity-embed'
  | 'entities:data-export'
  | 'ui:account-panel'
  | 'ui:space-panel'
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
  | 'core:analytics-read'
  | 'core:space-lock'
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
  'core:analytics-read',
  'core:space-lock',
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
    de: 'Verwaltung von Spaces, Unter-Spaces, Mitgliedschaften, Einladungen & Scope-Modulen',
    en: 'Management of spaces, child spaces, memberships, invitations & scope modules',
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
    de: 'Verwaltung von Space- & Benutzer-Speicherquoten, Verbrauchsabgleich & Standard-Quotas',
    en: 'Management of space & user storage quotas, usage reconciliation & default quotas',
  },
  'core:storage-nodes-manage': {
    de: 'Zuweisung von Storage-Nodes an Spaces und Benutzer',
    en: 'Assignment of storage nodes to spaces and users',
  },
  'core:analytics-read': {
    de: 'Lesezugriff auf DSGVO-konforme, k-anonymisierte Nutzungsstatistiken (k >= 5)',
    en: 'Read access to GDPR-compliant k-anonymized usage rollups (k >= 5)',
  },
  'core:space-lock': {
    de: 'Checkout-/Lock-Steuerung (HTTP 423 LOCKED) für Föderation & Camp-Mirroring',
    en: 'Checkout/lock control (HTTP 423 LOCKED) for federation & camp mirroring',
  },
  'public:routes': {
    de: 'Öffentliche, nicht-authentifizierte Gast-Routen & Lese-APIs (z. B. /u/:username, /guest/:pluginId/:token)',
    en: 'Public, unauthenticated guest routes & read-only APIs (e.g. /u/:username, /guest/:pluginId/:token)',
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
// Verbindlicher Navigations-, Slot- & Menü-Vertrag (SDK v3.0)
// ============================================================================

export type PluginSurfaceTyp = 'app' | 'headless' | 'system';
export type PluginScopeEbene = 'user' | 'space' | 'global';
export type SettingsPanelZiel = 'account' | 'space' | 'system';

/** Ebene-2-Eintrag in der einheitlichen linken Kontext-Sidebar. */
export interface PluginSidebarItem {
  id: string;
  label: string;
  routeSegment: string;
  requiredRoles?: SpaceRolle[];
  badgeKey?: string;
}

/** Max. 3 Gruppen pro Plugin in der Kontext-Sidebar. */
export interface PluginSidebarGroup {
  id: string;
  label: string;
  items: PluginSidebarItem[];
}

/** Registrierung eines Panels in /settings/account/*, /settings/space/:spaceId/* oder /settings/system/*. */
export interface PluginSettingsPanelDef {
  id: string;
  target: SettingsPanelZiel;
  group: string;
  label: string;
  labelEn?: string;
  routeSegment: string;
  requiredRoles?: SpaceRolle[];
}

export type PluginNavigationLayout = 'standard' | 'wide';

/** Start-Hub-Widget-Deklaration (`ui:home-widget`). */
export interface PluginHomeWidgetDef {
  id: string;
  title: string;
  description?: string;
  scopes: ScopeTyp[];
  size?: 'sm' | 'md' | 'lg';
  order?: number;
  routeSegment?: string;
}

/** Profil-Tab-Deklaration (`ui:profile-tab`). */
export interface PluginProfileTabDef {
  id: string;
  label: string;
  routeSegment: string;
  order?: number;
  requiresPublicProfile?: boolean;
}

/** Explizite Ziel-Regionen für Funktions-Slots (`ui:entity-slot`, Säule 2). */
export type PluginEntitySlotRegion = 'badge' | 'header-action' | 'sidebar' | 'panel' | 'tab';

/** Generischer Funktions-Slot (`ui:entity-slot`, Säule 2) für Verhaltens-Erweiterungen an fremden Entities. */
export interface PluginEntitySlotDef {
  id: string;
  /** Ziel-Entitätstyp, z. B. 'event', 'space', 'video', 'playbook'. */
  targetEntityType: string;
  label: string;
  labelEn?: string;
  order?: number;
  /** Legacy-Placement ('tab' | 'card'); wird automatisch auf `region` abgebildet. */
  placement?: 'tab' | 'card';
  /** Explizite Ziel-Region ('badge' | 'header-action' | 'sidebar' | 'panel' | 'tab'). */
  region?: PluginEntitySlotRegion;
}

/** Darstellungsmodi für eingebettete Entities (`EntityEmbed`, Säule 1). */
export type EntityDisplayMode = 'chip' | 'card' | 'embed' | 'stage';

/** Unterscheidung zwischen konkretem Objekt ('item') und dynamischem Preset ('preset'). */
export type EntityKind = 'item' | 'preset';

/** Art einer zentral gespeicherten Entity-Verknüpfung (`core.entity_links`). */
export type EntityLinkRelation = 'attachment' | 'pin' | 'embed' | 'reference';

/**
 * Eindeutiger Bezugskontext für dynamische Presets (z. B. "Zuletzt angesehenes Play"):
 * - 'viewer':      Jeweiliger Betrachter persönlich (DSGVO-Standard für Lese-Historien)
 * - 'space':       Gesamter Space (z. B. neuestes Team-Video im Space)
 * - 'pin_creator': Person, die den Pin erstellt hat (`created_by`)
 * - 'member':      Explizit ausgewählte Person im Space (`subjectUserUuid`)
 */
export type EntityPresetSubjectMode = 'viewer' | 'space' | 'pin_creator' | 'member';

export interface EntityQuickCreateDef {
  label: string;
  labelEn?: string;
  routeSegment: string;
}

/**
 * Deklaration eines Entity-Typs oder dynamischen Presets im Manifest (`manifest.entities`, Säule 1).
 * Ermöglicht universelles Auswählen (`openEntityPicker`), Einbetten (`renderEntity`),
 * Anheften in Mein Bereich / Space-Hub sowie optionale Dataset-Exporte (`dataSchemas`).
 */
export interface PluginEntityDef {
  /** Entitätstyp, z. B. 'play', 'playbook', 'reel', 'clip', 'event' oder 'preset'. */
  type: string;
  /** Bei `kind === 'preset'`: eindeutige Preset-ID (URI: `sideline://<plugin>/preset/<presetId>`). */
  presetId?: string;
  /** 'item' (konkretes Objekt, Standard) oder 'preset' (dynamische Live-Ansicht). */
  kind?: EntityKind;
  label: string;
  labelEn?: string;
  pluralLabel?: string;
  pluralLabelEn?: string;
  description?: string;
  icon?: PluginIconName;
  /** Unterstützte Darstellungs-Stufen für `EntityEmbed` (Standard: ['chip', 'card']). */
  modes?: EntityDisplayMode[];
  /** Scopes, in denen diese Entity/Preset verfügbar ist (Standard: ['user', 'space']). */
  scopes?: ScopeTyp[];
  /** Im globalen Core-Entity-Picker auswählbar (Standard: true). */
  pickerEnabled?: boolean;
  /** Auf Mein Bereich / Space-Hub anpinnbar (Standard: true). */
  pinnableToHome?: boolean;
  /** Bei Presets: automatischer Erst-Vorschlag, solange noch keine manuelle Anpassung erfolgte. */
  defaultPinned?: boolean;
  /** Standard-Kartenbreite auf Startseite ('half' | 'full'). */
  defaultSpan?: 'half' | 'full';
  /** Bei Presets: zulässige Bezugskontexte (z. B. `['viewer']` bei privaten Lese-Historien). */
  allowedSubjectModes?: EntityPresetSubjectMode[];
  /** Bei Presets: voreingestellter Bezugskontext. */
  defaultSubjectMode?: EntityPresetSubjectMode;
  /** Optionaler Schnell-Erstellen-Shortcut im Picker (z. B. "Neues Video hochladen"). */
  quickCreate?: EntityQuickCreateDef;
  /** Perspektivisch für SidelineOS-rooms: unterstützt synchronisierten Live-State auf der 1+3-Bühne. */
  supportsLiveSync?: boolean;
  /** Optionale typisierte Daten-Schemas (z. B. `['sideline.play-dataset.v1']`) für Stats/Export. */
  dataSchemas?: string[];
}

export interface EntityLinkConfig {
  subjectMode?: EntityPresetSubjectMode;
  subjectUserUuid?: string | null;
  subjectUserLabel?: string | null;
  span?: 'half' | 'full';
  titleOverride?: string | null;
  [key: string]: unknown;
}

export interface EntityLinkRecord {
  id: string;
  scopeType: ScopeTyp;
  scopeId: string;
  sourceUri: string;
  targetUri: string;
  relation: EntityLinkRelation;
  displayMode: EntityDisplayMode;
  sortOrder: number;
  config: EntityLinkConfig;
  originInstance?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** Strukturierte, Mobile- & Offline-fähige Metadaten einer aufgelösten Entity. */
export interface ResolvedEntitySummary {
  uri: string;
  pluginId: PluginId;
  entityType: string;
  id: string;
  kind: EntityKind;
  accessible: boolean;
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: PluginIconName;
  accentColor?: string;
  thumbnailUrl?: string;
  summaryFields?: Array<{ label: string; value: string }>;
  routeSegment?: string;
  supportedModes?: EntityDisplayMode[];
  updatedAt?: string;
  unavailableReason?: 'NOT_FOUND' | 'FORBIDDEN' | 'PLUGIN_DISABLED' | 'TIMEOUT';
}

export interface PickableEntityItem {
  uri: string;
  pluginId: PluginId;
  entityType: string;
  id: string;
  kind: EntityKind;
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: PluginIconName;
  thumbnailUrl?: string;
  updatedAt?: string;
  spaceId?: string | null;
}

/** Optionale Live-Synchronisations-Brücke für `mode: 'stage'` (z. B. SidelineOS-rooms). */
export interface EntityLiveSessionBridge<TState = Record<string, unknown>> {
  sessionId: string;
  role: 'presenter' | 'spectator';
  state: TState;
  onStateChange?: (patch: Partial<TState>) => void;
}

/** Generisches Ziel-Routing für `sideline://<pluginSlug>/<entityType>/<id>`. */
export interface PluginEntityRouteDef {
  entityType: string;
  routeTemplate: string;
}

/** Deklaration öffentlicher Gast-Routen (erfordert Capability `public:routes` + Sysadmin-Freigabe). */
export interface PluginPublicRouteDef {
  pathPrefix: string;
  label?: string;
  allowUnauthenticatedApi?: boolean;
}

/** Ablenkungsfreie Token-Gast-Route `/guest/:pluginId/:token/*` (z. B. QR-Scouting, Mobile App Clip). */
export interface PluginGuestRouteDef {
  enabled: boolean;
  label?: string;
}

export interface PluginNavigationManifest {
  surface: PluginSurfaceTyp;
  scopes: PluginScopeEbene[];
  /** Pflicht für `surface === 'app'`: fachliche Sektion in Zone 2B & Mobile-Tabs. */
  section?: PluginNavigationSection;
  order?: number;
  sidebarGroups?: PluginSidebarGroup[];
  settingsPanels?: PluginSettingsPanelDef[];
  defaultSidebarCollapsed?: boolean;
  layout?: PluginNavigationLayout;
}

export interface PluginManifest {
  id: PluginId;
  name: string;
  kurzbeschreibung: string;
  version: string;
  sdkVersion: PluginSdkVersion;
  minCoreVersion: string;
  catalogCategory: PluginCatalogCategory;
  icon: PluginIconName;
  permissions: PluginPermission[];
  navigation: PluginNavigationManifest;
  storagePrefix?: string;
  repositoryUrl?: string;
  author?: string;
  themes?: PluginThemePreset[];
  widgets?: PluginHomeWidgetDef[];
  profileTabs?: PluginProfileTabDef[];
  entitySlots?: PluginEntitySlotDef[];
  entities?: PluginEntityDef[];
  entityRoutes?: PluginEntityRouteDef[];
  publicRoutes?: PluginPublicRouteDef[];
  guestRoute?: PluginGuestRouteDef;
}

// ============================================================================
// Virtueller Storage-Broker & Multi-Node Storage-Provider (Unified Space)
// ============================================================================

export interface StorageMultipartPartRef {
  partNumber: number;
  etag: string;
}

export interface StoragePresignUploadParams {
  objectPath: string;
  contentType?: string;
  fileSizeBytes?: number;
  /** Alias für `fileSizeBytes` (Multi-Pool-Erweiterung). */
  sizeBytes?: number;
  expiresInSeconds?: number;
  /** Optionale Ziel-Pool-Node-ID (System-Node oder eigener/geerbter BYO-Node desselben Scopes). */
  targetNodeId?: string;
  /** Optionale `sideline://`-Entity-URI zur Verknüpfung in der Objekt-Standort-Registry. */
  entityUri?: string;
}

export interface StoragePresignDownloadParams {
  objectPath: string;
  expiresInSeconds?: number;
}

export type StoragePoolType = 'system' | 'byo' | 'inherited';

export interface ScopePoolSummary {
  nodeId: string;
  qualifiedNodeId: string;
  driverId: string | null;
  label: string;
  poolType: StoragePoolType;
  ownerScope: StorageNodeOwnerScope;
  status: StorageDriverNodeStatus;
  isDefault: boolean;
  isByo: boolean;
  inheritedFromSpaceId?: string | null;
}

export interface ObjectLocation {
  objectKey: string;
  nodeId: string;
  driverId?: string | null;
  poolType: StoragePoolType;
  ownerScope: StorageNodeOwnerScope;
  pluginId?: string | null;
  entityUri?: string | null;
  sizeBytes?: number | null;
  contentType?: string | null;
  etag?: string | null;
  updatedAt?: string;
}

export interface MigrateScopeObjectsParams {
  objectKeys?: string[];
  entityUri?: string;
  prefix?: string;
  targetNodeId: string;
  cleanupDelayMinutes?: number;
}

export interface MigrateScopeObjectsResult {
  jobId?: string;
  targetNodeId: string;
  migratedCount: number;
  skippedCount: number;
  failedCount: number;
  bytesMoved: number;
  cleanupScheduledAt?: string | null;
  errors?: Array<{ objectKey: string; message: string }>;
}

export interface CopyScopeObjectsItem {
  sourceKey: string;
  targetKey: string;
  entityUri?: string;
}

export interface CopyScopeObjectsParams {
  targetOwnerScope: `space:${string}` | `user:${string}`;
  targetNodeId?: string;
  items: CopyScopeObjectsItem[];
}

export interface CopyScopeObjectsResult {
  targetOwnerScope: `space:${string}` | `user:${string}`;
  targetNodeId: string;
  copiedCount: number;
  failedCount: number;
  bytesCopied: number;
  quotaAlreadyUpdated?: boolean;
  items: Array<{
    sourceKey: string;
    targetKey: string;
    sizeBytes: number;
    etag?: string;
    nodeId: string;
  }>;
  errors?: Array<{ sourceKey: string; targetKey: string; message: string }>;
}

export interface PluginStorageScope {
  readonly prefix: string;
  getSignedUploadUrl(
    params: StoragePresignUploadParams
  ): Promise<{ url: string; key: string; objectPath: string; expiresIn: number; nodeId: string }>;
  getSignedDownloadUrl(
    params: StoragePresignDownloadParams
  ): Promise<{ url: string; key: string; expiresIn: number }>;
  initiateMultipartUpload(params: {
    objectPath: string;
    contentType?: string;
    fileSizeBytes?: number;
    sizeBytes?: number;
    targetNodeId?: string;
    entityUri?: string;
  }): Promise<{ uploadId: string; key: string; maxFileSizeBytes: number; nodeId: string }>;
  getSignedMultipartPartUrl(params: {
    objectPath: string;
    uploadId: string;
    partNumber: number;
    expiresInSeconds?: number;
    targetNodeId?: string;
  }): Promise<{ url: string; key: string; partNumber: number; expiresIn: number }>;
  completeMultipartUpload(params: {
    objectPath: string;
    uploadId: string;
    parts: StorageMultipartPartRef[];
    targetNodeId?: string;
  }): Promise<{ key: string; etag?: string; location?: string }>;
  abortMultipartUpload(params: {
    objectPath: string;
    uploadId: string;
    targetNodeId?: string;
  }): Promise<void>;
  deleteObject(objectPath: string, estimatedBytes?: number): Promise<void>;

  /** Listet alle für den aktuellen Scope nutzbaren Pools (geerbt + System + BYO). */
  listAvailablePools(): Promise<ScopePoolSummary[]>;

  /** Liefert den physischen Speicherort (Node + Pool-Typ) für Objekt-Pfade, Präfix oder eine entityUri. */
  getObjectLocations(params?: {
    objectKeys?: string[];
    entityUri?: string;
    prefix?: string;
  }): Promise<ObjectLocation[]>;

  /** Ebene 1: Verschiebt Objekte oder einen gesamten Plugin-Datensatz auf einen anderen Pool desselben Scopes. */
  migrateObjects(params: MigrateScopeObjectsParams): Promise<MigrateScopeObjectsResult>;

  /** Ebene 2: Verifizierte Server-zu-Server-Kopie über Scope-Grenzen (z. B. Space -> User). */
  copyObjectsToScope(params: CopyScopeObjectsParams): Promise<CopyScopeObjectsResult>;
}

export interface StorageProviderAdapter {
  readonly providerId: string;
  readonly label: string;
  presignUpload(params: {
    nodeId: string;
    key: string;
    contentType?: string;
    expiresInSeconds: number;
    ownerScope?: StorageNodeOwnerScope;
    pluginId?: string;
    entityUri?: string;
    sizeBytes?: number;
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
    ownerScope?: StorageNodeOwnerScope;
    pluginId?: string;
    entityUri?: string;
    sizeBytes?: number;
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
  attachStorageDrivers?(storageDrivers: PluginCoreStorageDriversScope, db?: PluginDbScope): void;

  /** Multi-Pool & 2-Ebenen-Migration (SDK v3.0 Storage-Ökosystem, implementiert in SidelineOS-storage). */
  resolveObjectLocations?(params: {
    ownerScope: `space:${string}` | `user:${string}`;
    pluginId: string;
    objectKeys?: string[];
    entityUri?: string;
    prefix?: string;
  }): Promise<ObjectLocation[]>;

  migrateObjects?(params: {
    ownerScope: `space:${string}` | `user:${string}`;
    pluginId: string;
    objectKeys?: string[];
    entityUri?: string;
    prefix?: string;
    targetNodeId: string;
    cleanupDelayMinutes?: number;
  }): Promise<MigrateScopeObjectsResult>;

  copyObjectsAcrossScopes?(params: {
    sourceOwnerScope: `space:${string}` | `user:${string}`;
    targetOwnerScope: `space:${string}` | `user:${string}`;
    pluginId: string;
    sourceDefaultNodeId: string;
    targetNodeId: string;
    items: CopyScopeObjectsItem[];
  }): Promise<CopyScopeObjectsResult>;
}

export type StorageDriverNodeStatus = 'ACTIVE' | 'DRAINING' | 'READONLY';

export interface StorageDriverCapabilities {
  directPresignedUrls: boolean;
  multipartUpload: boolean;
}

export type StorageNodeOwnerScope = 'system' | `space:${string}` | `user:${string}`;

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

export interface StorageDriverAdapter {
  readonly driverId: string;
  readonly label: string;
  readonly capabilities: StorageDriverCapabilities;
  readonly supportsSelfService?: boolean;
  readonly configSchema?: readonly StorageDriverConfigField[];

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

  testScopedNodeConfig?(params: {
    ownerScope: `space:${string}` | `user:${string}`;
    config: Record<string, unknown>;
  }): Promise<{ ok: boolean; nachricht: string; latencyMs?: number }>;
  upsertScopedNode?(params: {
    ownerScope: `space:${string}` | `user:${string}`;
    nodeId?: string;
    label: string;
    config: Record<string, unknown>;
  }): Promise<StorageDriverNodeDescriptor>;
  deleteScopedNode?(params: {
    ownerScope: `space:${string}` | `user:${string}`;
    nodeId: string;
  }): Promise<void>;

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
// Notification-Dispatcher & Channel-Plugins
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
  spaceId?: string;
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
// Principal-Grants, DSGVO-Metriken & Globale Suche (SDK v3.0)
// ============================================================================

export interface PluginGrantsScope {
  grant(input: {
    resourceType: string;
    resourceId: string;
    grantee: PrincipalRef;
    permission?: GrantPermission;
    expiresAt?: string | null;
  }): Promise<ResourceGrantRecord>;
  revoke(input: {
    resourceType: string;
    resourceId: string;
    grantee: PrincipalRef;
  }): Promise<boolean>;
  listForResource(resourceType: string, resourceId: string): Promise<ResourceGrantRecord[]>;
  listAccessibleForCurrentUser(resourceType?: string): Promise<ResourceGrantRecord[]>;
  canCurrentUserAccess(
    resourceType: string,
    resourceId: string,
    minPermission?: GrantPermission
  ): Promise<boolean>;
}

export interface PluginMetricsScope {
  /** Erfasst einen anonymisierten Tageszähler (Crypto-Shredding für Unique-Actors). */
  increment(metricKey: string, amount?: number): Promise<void>;
}

export interface PluginSearchResultItem {
  id: string;
  entityType: string;
  title: string;
  subtitle?: string;
  uri: string;
  spaceId?: string | null;
  badge?: string;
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
  listSpaces(optionen?: {
    parentSpaceId?: string | null;
    rootSpaceId?: string;
    includeArchived?: boolean;
  }): Promise<SpaceKontext[]>;
  getSpace(spaceId: string): Promise<SpaceKontext | null>;
  getSpaceBreadcrumbs(spaceId: string): Promise<SpaceBreadcrumbEintrag[]>;
  createSpace(input: {
    parentSpaceId?: string | null;
    slug: string;
    name: string;
    kind?: SpaceKind;
    description?: string;
    accentColor?: string;
    visibility?: SpaceVisibility;
    joinPolicy?: SpaceJoinPolicy;
    memberListVisibility?: SpaceMemberListVisibility;
    inheritParentAdmins?: boolean;
    storageMode?: SpaceStorageMode;
    metadata?: Record<string, unknown>;
  }): Promise<SpaceKontext>;
  updateSpace(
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
  ): Promise<SpaceKontext | null>;
  setSpaceStatus(spaceId: string, status: 'ACTIVE' | 'ARCHIVED'): Promise<SpaceKontext | null>;
  listSpaceMembers(spaceId: string): Promise<Array<SpaceMitgliedschaft & { user: BenutzerKonto }>>;
  upsertSpaceMembership(input: {
    userUuid: string;
    spaceId: string;
    rolle: SpaceRolle;
    tags?: string[];
    status?: MitgliedschaftStatus;
  }): Promise<SpaceMitgliedschaft>;
  removeSpaceMembership(spaceId: string, userUuid: string): Promise<boolean>;
  createInvitation(input: {
    spaceId: string;
    rolle?: SpaceRolle;
    tags?: string[];
    alsoJoinRoot?: boolean;
    zielEmail?: string;
    bestaetigungErforderlich?: boolean;
    gueltigBis: string;
  }): Promise<{ einladung: EinladungEintrag; token: string; pfad: string }>;
  listInvitations(spaceId: string): Promise<EinladungEintrag[]>;
  revokeInvitation(invitationId: string): Promise<boolean>;
  listAvailableModules(): Promise<VerfuegbaresFachModulInfo[]>;
  listScopeModules(scopeTyp: ScopeTyp, scopeId: string): Promise<PluginId[]>;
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
  createPasswordResetToken(
    userUuid: string,
    expiresInHours?: number
  ): Promise<{ token: string; gueltigBis: string }>;
  deleteUser(userUuid: string): Promise<boolean>;
  getRegistrationMode(): Promise<RegistrierungsModus>;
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
  upgradePlugin(
    pluginId: PluginId,
    source: { archiveUrl?: string; archiveBuffer?: Uint8Array; sourceLabel?: string }
  ): Promise<PluginUpgradeErgebnis>;
  rollbackPlugin(pluginId: PluginId): Promise<PluginRollbackErgebnis>;
  uninstall(pluginId: PluginId): Promise<boolean>;
}

export interface CoreStorageDefaultQuota {
  defaultQuotaBytes: number | null;
  defaultSoftLimitPercent: number;
  defaultNodeId?: string;
}

export interface UserSpeicherUebersichtEintrag {
  uuid: string;
  benutzername: string;
  vollerName: string;
  speicher: BenutzerSpeicherStatus;
}

export interface SpaceSpeicherUebersichtEintrag {
  spaceId: string;
  parentSpaceId: string | null;
  rootSpaceId: string;
  depth: SpaceDepth;
  slug: string;
  name: string;
  kind: SpaceKind;
  status: SpaceStatus;
  storageMode: SpaceStorageMode;
  speicher: SpaceSpeicherStatus;
}

export interface PluginCoreStorageQuotaScope {
  getSpaceStorage(spaceId: string): Promise<SpaceSpeicherStatus | null>;
  setSpaceQuota(
    spaceId: string,
    params: { quotaBytes: number | null; softLimitPercent?: number }
  ): Promise<SpaceSpeicherStatus | null>;
  reconcileSpaceUsage(spaceId: string, exactUsedBytes: number): Promise<SpaceSpeicherStatus | null>;
  listChildSpaceStorages(parentSpaceId: string): Promise<SpaceSpeicherUebersichtEintrag[]>;
  getDefaultQuota(): Promise<CoreStorageDefaultQuota>;
  setDefaultQuota(params: CoreStorageDefaultQuota): Promise<CoreStorageDefaultQuota>;
  listUserStorages(): Promise<UserSpeicherUebersichtEintrag[]>;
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
  getSpaceNode(spaceId: string): Promise<string | null>;
  assignSpaceNode(spaceId: string, nodeId: string): Promise<SpaceSpeicherStatus | null>;
  getUserNode(userUuid: string): Promise<string | null>;
  assignUserNode(userUuid: string, nodeId: string): Promise<BenutzerSpeicherStatus | null>;
}

export interface PluginSelfServiceStorageScope {
  readonly ownerScope: `user:${string}` | `space:${string}`;
  getOwnStorageStatus(): Promise<SpeicherStatus | null>;
  assignOwnNode(nodeId: string): Promise<SpeicherStatus | null>;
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
  listDrivers(): RegisteredStorageDriverInfo[];
  getDriver(driverId: string): StorageDriverAdapter | null;
  listAllNodes(): Promise<StorageDriverNodeDescriptor[]>;
}

export interface PluginCoreAnalyticsScope {
  queryRollups(params: {
    scopeKey?: string;
    pluginId?: string;
    fromDate: string;
    toDate: string;
  }): Promise<AnalyticsRollupPunkt[]>;
  isEnabled(): Promise<boolean>;
}

export interface PluginCoreSpaceLockScope {
  lockSpace(spaceId: string, params: { ownerNode: string; expiresAt?: string | null }): Promise<SpaceKontext | null>;
  unlockSpace(spaceId: string, ownerNode?: string): Promise<SpaceKontext | null>;
}

export interface PluginCoreAdminScope {
  org?: PluginCoreOrgScope;
  users?: PluginCoreUsersScope;
  plugins?: PluginCorePluginsScope;
  storageQuota?: PluginCoreStorageQuotaScope;
  storageNodes?: PluginCoreStorageNodesScope;
  storageDrivers?: PluginCoreStorageDriversScope;
  analytics?: PluginCoreAnalyticsScope;
  spaceLock?: PluginCoreSpaceLockScope;
}

// ============================================================================
// Frontend- & Backend-Plugin-Definitionen (SDK v3.0)
// ============================================================================

export interface RenderEntitySlotsOptions {
  entityType: string;
  entityUri: string;
  entityId?: string;
  entityTitle?: string;
  spaceId?: string | null;
  entityMeta?: Record<string, unknown>;
  /** Legacy-Filter ('tab' | 'card' | 'all'). */
  placement?: 'tab' | 'card' | 'all';
  /** Expliziter Regions-Filter ('badge' | 'header-action' | 'sidebar' | 'panel' | 'tab' | 'all'). */
  region?: PluginEntitySlotRegion | 'all';
}

export interface EntityPickerSelection {
  uri: string;
  kind: EntityKind;
  pluginId: PluginId;
  entityType: string;
  id: string;
  title: string;
  displayMode: EntityDisplayMode;
  config?: EntityLinkConfig;
}

export interface OpenEntityPickerOptions {
  /** Welche Entity-Arten im Picker angeboten werden (Standard: ['item']). */
  allowedKinds?: EntityKind[];
  /** Optionale Eingrenzung auf bestimmte Entity-Typen (z. B. ['play', 'clip', 'reel']). */
  allowedTypes?: string[];
  /** Optionaler Filter auf Entities mit bestimmten Daten-Schemas (z. B. ['sideline.play-dataset.v1']). */
  requiredDataSchema?: string;
  /** Standard-Darstellungsmodus für ausgewählte Einträge. */
  defaultDisplayMode?: EntityDisplayMode;
  /** Optionaler Ziel-Space (überschreibt aktiven Scope, z. B. bei Space-Termin in /me). */
  spaceId?: string | null;
  title?: string;
  onSelect: (selection: EntityPickerSelection) => void | Promise<void>;
}

export interface RenderEntityOptions {
  uri: string;
  mode?: EntityDisplayMode;
  config?: EntityLinkConfig;
  spaceId?: string | null;
  liveSession?: EntityLiveSessionBridge;
  onRemove?: () => void;
}

export interface RenderEntityAttachmentsOptions {
  /** Quell-URI, an die Inhalte angehängt werden (z. B. `sideline://calendar/event/<id>` oder Runbook-Block). */
  sourceUri: string;
  relation?: EntityLinkRelation;
  defaultDisplayMode?: EntityDisplayMode;
  allowedKinds?: EntityKind[];
  allowedTypes?: string[];
  spaceId?: string | null;
  editable?: boolean;
  title?: string;
  addButtonLabel?: string;
  emptyText?: string;
}

export interface PluginLaufzeitKontext {
  pluginId: PluginId;
  activeScope: ActiveScope;
  space: SpaceKontext | null;
  spaceBreadcrumbs: SpaceBreadcrumbEintrag[];
  effectiveRole: SpaceRolle | null;
  isReadOnly: boolean;
  lockInfo: SpaceLockInfo | null;
  user: BenutzerKonto;
  userTags: string[];
  memberSpaces: readonly MemberSpaceSummary[];
  activeView: string;
  navigateToView: (routeSegment: string) => void;
  navigateToUri?: (sidelineUri: string) => boolean;
  renderEntitySlots?: (options: RenderEntitySlotsOptions) => ReactNode;
  openEntityPicker?: (options: OpenEntityPickerOptions) => void;
  renderEntity?: (options: RenderEntityOptions) => ReactNode;
  renderEntityAttachments?: (options: RenderEntityAttachmentsOptions) => ReactNode;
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

export interface PluginEntitySlotProps {
  slotId: string;
  entityType: string;
  entityUri: string;
  entityId?: string;
  entityTitle?: string;
  spaceId?: string | null;
  entityMeta?: Record<string, unknown>;
  ctx: PluginLaufzeitKontext;
}

export interface PluginEntityEmbedProps {
  uri: string;
  entityType: string;
  entityId: string;
  kind: EntityKind;
  mode: EntityDisplayMode;
  config?: EntityLinkConfig;
  resolved?: ResolvedEntitySummary | null;
  subjectMode?: EntityPresetSubjectMode;
  subjectUserUuid?: string | null;
  liveSession?: EntityLiveSessionBridge;
  ctx: PluginLaufzeitKontext;
  onOpenFull?: () => void;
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
  registeredProfileTabs: Array<{
    pluginId: PluginId;
    tab: PluginProfileTabDef;
    component?: ComponentType<PluginProfileTabProps>;
  }>;
}

export interface PluginGuestViewProps {
  pluginId: PluginId;
  token: string;
  subPath: string;
  locale: UnterstuetzteSprache;
  guestApiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
}

export interface PluginSettingsPanelProps {
  panelId: string;
  target: SettingsPanelZiel;
  space: SpaceKontext | null;
  user: BenutzerKonto;
  locale: UnterstuetzteSprache;
  apiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
  onContextRefresh: () => Promise<void>;
}

export interface SidelinePlugin {
  manifest: PluginManifest;
  HauptAnsicht?: ComponentType<PluginAnsichtProps>;
  OeffentlicheAnsicht?: ComponentType<{ token: string; locale: UnterstuetzteSprache }>;
  HomeWidget?: ComponentType<PluginHomeWidgetProps>;
  ProfileTab?: ComponentType<PluginProfileTabProps>;
  EntitySlot?: ComponentType<PluginEntitySlotProps>;
  EntityEmbed?: ComponentType<PluginEntityEmbedProps>;
  OeffentlicheRouteAnsicht?: ComponentType<PluginPublicRouteProps>;
  GuestAnsicht?: ComponentType<PluginGuestViewProps>;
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
  scope: 'user' | 'space' | 'system';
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
  selfServiceStorage?: PluginSelfServiceStorageScope;
  notifications?: PluginNotificationScope;
  grants?: PluginGrantsScope;
  metrics?: PluginMetricsScope;
  coreAdmin?: PluginCoreAdminScope;
  user: BenutzerKonto;
  locale: UnterstuetzteSprache;
  activeScope: ActiveScope;
  space: SpaceKontext | null;
  spaceBreadcrumbs: SpaceBreadcrumbEintrag[];
  effectiveRole: SpaceRolle | null;
  isReadOnly: boolean;
  lockInfo: SpaceLockInfo | null;
  userTags: string[];
  memberSpaces: readonly MemberSpaceSummary[];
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
  isPublicRoute?: boolean;
  isGuestRoute?: boolean;
  guestToken?: string;
  viewer?: BenutzerKonto | null;
  findUserByUsername?: (username: string) => Promise<OeffentlichesBenutzerProfilBasis | null>;
  listProfileTabs?: () => Promise<Array<{ pluginId: PluginId; tab: PluginProfileTabDef }>>;
  getSignedDownloadUrlForSpace?: (params: {
    spaceId: string;
    objectPath: string;
    expiresInSeconds?: number;
  }) => Promise<{ url: string; key: string; expiresIn: number }>;
  getSignedDownloadUrlForUser?: (params: {
    userUuid: string;
    objectPath: string;
    expiresInSeconds?: number;
  }) => Promise<{ url: string; key: string; expiresIn: number }>;
}

export interface EntityHookKontext {
  pluginId: PluginId;
  manifest: PluginManifest;
  db: PluginDbScope;
  user: BenutzerKonto;
  activeScope: ActiveScope;
  space: SpaceKontext | null;
  effectiveRole: SpaceRolle | null;
  userTags: string[];
  memberSpaces: readonly MemberSpaceSummary[];
  grants?: PluginGrantsScope;
}

export interface ResolveEntityRequestItem {
  uri: string;
  entityType: string;
  id: string;
  config?: EntityLinkConfig;
  subjectMode?: EntityPresetSubjectMode;
  subjectUserUuid?: string | null;
}

export interface SidelineBackendPlugin {
  manifest: PluginManifest;
  migrations?: readonly PluginSqlMigration[];
  storageProvider?: StorageProviderAdapter;
  storageDriver?: StorageDriverAdapter;
  listThemePresets?: (ctx: {
    pluginId: PluginId;
    manifest: PluginManifest;
    db: PluginDbScope;
  }) => Promise<readonly PluginThemePreset[]>;
  searchEntities?: (
    query: string,
    ctx: {
      pluginId: PluginId;
      manifest: PluginManifest;
      db: PluginDbScope;
      user: BenutzerKonto;
      activeScope: ActiveScope;
      space: SpaceKontext | null;
      memberSpaces: readonly MemberSpaceSummary[];
      grants?: PluginGrantsScope;
    }
  ) => Promise<readonly PluginSearchResultItem[]>;
  listPickableEntities?: (
    params: {
      query: string;
      entityType?: string;
      limit: number;
    },
    ctx: EntityHookKontext
  ) => Promise<readonly PickableEntityItem[]>;
  resolveEntities?: (
    params: {
      requests: readonly ResolveEntityRequestItem[];
    },
    ctx: EntityHookKontext
  ) => Promise<readonly ResolvedEntitySummary[]>;
  exportEntityData?: (
    params: {
      uri: string;
      entityType: string;
      id: string;
      schema: string;
    },
    ctx: EntityHookKontext
  ) => Promise<unknown>;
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
  handleGuestRequest?: (
    req: Omit<PluginBackendAnfrage, 'params' | 'scope'> & { token: string },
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
