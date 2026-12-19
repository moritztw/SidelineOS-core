import type {
  CoreStorageDefaultQuota,
  EntityDisplayMode,
  EntityKind,
  EntityLinkConfig,
  EntityLinkRecord,
  EntityLinkRelation,
  EntityPresetSubjectMode,
  PickableEntityItem,
  PluginEntityDef,
  PluginEntityRouteDef,
  PluginEntitySlotDef,
  PluginGuestRouteDef,
  PluginHomeWidgetDef,
  PluginIconName,
  PluginManifest,
  PluginProfileTabDef,
  PluginRollbackErgebnis,
  PluginSearchResultItem,
  PluginUpgradeErgebnis,
  PrivilegiertePluginPermission,
  RegisteredStorageDriverInfo,
  ResolvedEntitySummary,
} from '../sdk/plugin.ts';
import type { PluginThemePreset } from '../shared/theme.ts';
import type {
  AnalyticsRollupPunkt,
  BenutzerKonto,
  MemberSpaceSummary,
  NotificationEintrag,
  OeffentlicheEinladungInfo,
  PluginId,
  ProfilSichtbarkeit,
  RegistrierungsModus,
  ScopeTyp,
  SpaceJoinPolicy,
  SpaceKind,
  SpaceKontext,
  SpaceMemberListVisibility,
  SpaceRolle,
  SpaceSpeicherStatus,
  SpaceStatus,
  SpaceStorageMode,
  SpaceVisibility,
  WartungsModusStatus,
} from '../shared/types.ts';

export interface EntityTypeCatalogDTO {
  pluginId: PluginId;
  pluginName: string;
  pluginIcon: PluginIconName;
  definition: PluginEntityDef;
  presetUri?: string;
  isLegacyWidget?: boolean;
}

export interface EntitySpaceMemberOptionDTO {
  uuid: string;
  displayName: string;
  username: string;
  rolle: SpaceRolle;
}

export interface EntityLinksResponseDTO {
  links: EntityLinkRecord[];
  customized: boolean;
  resolved: Record<string, ResolvedEntitySummary>;
  timedOutPlugins: PluginId[];
}

export interface PublicThemePluginDTO {
  pluginId: string;
  pluginName: string;
  pluginVersion?: string;
  themes: PluginThemePreset[];
}

export interface VerfuegbaresUserModulDTO {
  pluginId: PluginId;
  name: string;
  kurzbeschreibung: string;
  version: string;
}

export interface BootstrapStatusDTO {
  ersteinrichtungOffen: boolean;
  coreVersion: string;
  sdkVersion: string;
  defaultLocale: string;
  instanzTheme: string;
  pluginThemes: PublicThemePluginDTO[];
  registrationMode: RegistrierungsModus;
  maintenance: WartungsModusStatus;
}

export interface SessionSpaceDTO extends SpaceKontext {
  effectiveRole: SpaceRolle;
  inheritedFromAncestor: boolean;
  tags: string[];
}

export interface AuthMeDTO {
  user: BenutzerKonto;
  spaces: SessionSpaceDTO[];
  memberSpaces: MemberSpaceSummary[];
  scopeModules: {
    user: PluginId[];
    spaces: Record<string, PluginId[]>;
  };
  availableUserModules: VerfuegbaresUserModulDTO[];
  instanzTheme: string;
  pluginThemes: PublicThemePluginDTO[];
  ungeleseneNotifications: number;
  maintenance: WartungsModusStatus;
  registrationMode: RegistrierungsModus;
}

export interface RuntimePluginClientDTO {
  pluginId: PluginId;
  version: string;
  manifest: PluginManifest;
  clientUrl: string;
  cssUrl?: string;
  cacheBuster?: string;
}

export interface RuntimeManifestDTO {
  installedPluginIds: PluginId[];
  enabledPluginIds: PluginId[];
  bundles: RuntimePluginClientDTO[];
}

export interface RuntimeExtensionsDTO {
  homeWidgets: Array<{ pluginId: PluginId; pluginName: string; widget: PluginHomeWidgetDef }>;
  profileTabs: Array<{ pluginId: PluginId; pluginName: string; tab: PluginProfileTabDef }>;
  entityRoutes: Array<{ pluginId: PluginId; route: PluginEntityRouteDef }>;
  entitySlots: Array<{ pluginId: PluginId; pluginName: string; slot: PluginEntitySlotDef }>;
}

export interface PublicPluginRouteEintragDTO {
  pluginId: PluginId;
  pluginName: string;
  pathPrefix: string;
  label: string;
}

export interface PublicGuestRouteEintragDTO {
  pluginId: PluginId;
  pluginName: string;
  guestRoute: PluginGuestRouteDef;
}

export interface PublicRoutesDTO {
  routes: PublicPluginRouteEintragDTO[];
  guestRoutes: PublicGuestRouteEintragDTO[];
  profileTabs: Array<{ pluginId: PluginId; pluginName: string; tab: PluginProfileTabDef }>;
}

export interface InstalliertesPluginDTO {
  pluginId: PluginId;
  version: string;
  previousVersion: string | null;
  activeInstallDir?: string;
  previousInstallDir?: string | null;
  manifest: PluginManifest;
  enabledGlobally: boolean;
  approvedCapabilities: PrivilegiertePluginPermission[];
  pendingCapabilities?: PrivilegiertePluginPermission[];
  sourceUrl: string | null;
  sha256: string | null;
  installedAt: string;
  lastError: string | null;
}

export interface GitHubReleaseCheckDTO {
  repo: string;
  currentVersion: string;
  latestVersion: string | null;
  latestTag: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  checkedAt: string;
  cached: boolean;
  fehler?: string;
}

export interface CoreUpdatePreFlightDTO {
  unterstuetzt: boolean;
  umgebung: 'lxc-systemd' | 'docker' | 'dev';
  grund: string;
}

export interface CoreUpdateStatusDTO {
  state: 'idle' | 'queued' | 'running' | 'success' | 'failed';
  targetRef?: string;
  requestedAt?: string;
  startedAt?: string;
  finishedAt?: string;
  message?: string;
  logTail?: string;
}

export interface SystemStatusDTO {
  coreVersion: string;
  sdkVersion: string;
  dbDialekt: string;
  allowDevPlugins: boolean;
  storageProvider: {
    konfiguriert: boolean;
    pluginId?: string;
    providerId?: string;
    label?: string;
  };
  storageDrivers?: RegisteredStorageDriverInfo[];
  pluginsGesamt: number;
  pluginsAktiv: number;
  instanzTheme: string;
  maintenance?: WartungsModusStatus;
  registrationMode?: RegistrierungsModus;
  anzahlBenutzer?: number;
}

export interface SpaceStarterTemplateDTO {
  id: string;
  label: string;
  labelEn?: string;
  description: string;
  suggestedKinds?: SpaceKind[];
  pluginIds?: PluginId[];
  recommendedPluginIds?: PluginId[];
  plugins?: Array<{ pluginId: PluginId; name: string; section: string }>;
}

export interface SpaceMitgliedAnsichtDTO {
  id: string;
  userUuid: string;
  benutzername: string;
  vollerName: string;
  rolle: SpaceRolle;
  tags: string[];
  status: string;
  beigetretenAm: string;
}

export interface GlobaleSucheAntwortDTO {
  query: string;
  spaces: Array<{
    id: string;
    name: string;
    slug: string;
    kind: SpaceKind;
    depth: number;
    parentSpaceId: string | null;
    status: SpaceStatus;
    effectiveRole: SpaceRolle;
  }>;
  items: Array<PluginSearchResultItem & { pluginId: PluginId; pluginName: string }>;
  timedOutPlugins: PluginId[];
}

export class CoreApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string
  ) {
    super(message);
    this.name = 'CoreApiError';
  }
}

let inMemoryBearerToken: string | null = null;

export function setzeBearerToken(token: string | null): void {
  inMemoryBearerToken = token;
}

async function apiJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'SidelineOS-Core');
  if (inMemoryBearerToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryBearerToken}`);
  }

  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new CoreApiError(
      res.status,
      typeof data.fehler === 'string' ? data.fehler : `Anfrage fehlgeschlagen (HTTP ${res.status}).`,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export function bauePluginApiFetch(baseUrl: string): (subPfad: string, init?: RequestInit) => Promise<Response> {
  return (subPfad: string, init: RequestInit = {}) => {
    const clean = subPfad.startsWith('/') ? subPfad : `/${subPfad}`;
    const headers = new Headers(init.headers);
    headers.set('X-Requested-With', 'SidelineOS-Core');
    if (inMemoryBearerToken && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${inMemoryBearerToken}`);
    }
    return fetch(`${baseUrl}${clean}`, {
      ...init,
      credentials: 'include',
      headers,
    });
  };
}

export const coreApi = {
  // Auth & Konto (/api/v3/auth)
  holeBootstrapStatus: () => apiJson<BootstrapStatusDTO>('/api/v3/auth/bootstrap-status'),
  erstelleErstAdmin: (body: {
    benutzername: string;
    vollerName: string;
    email: string;
    passwort: string;
  }) =>
    apiJson<{ user: BenutzerKonto; token: string }>('/api/v3/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  login: (kennung: string, passwort: string) =>
    apiJson<{ user: BenutzerKonto; token: string }>('/api/v3/auth/login', {
      method: 'POST',
      body: JSON.stringify({ kennung, passwort }),
    }),
  registriere: (body: {
    benutzername: string;
    vollerName: string;
    email: string;
    passwort: string;
  }) =>
    apiJson<{ user: BenutzerKonto; token: string }>('/api/v3/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  loesePasswortResetEin: (token: string, neuesPasswort: string) =>
    apiJson<{ ok: boolean }>('/api/v3/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, neuesPasswort }),
    }),
  logout: () => apiJson<{ ok: boolean }>('/api/v3/auth/logout', { method: 'POST' }),
  me: () => apiJson<AuthMeDTO>('/api/v3/auth/me'),
  aktualisiereProfil: (patch: {
    vollerName?: string;
    email?: string;
    preferredLocale?: string;
    preferredTheme?: string | null;
    profileVisibility?: ProfilSichtbarkeit;
  }) =>
    apiJson<{ user: BenutzerKonto }>('/api/v3/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  setzePersoenlichesModulAktiv: (pluginId: PluginId, enabled: boolean) =>
    apiJson<{ ok: boolean; userModules: PluginId[] }>(
      `/api/v3/auth/me/modules/${encodeURIComponent(pluginId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      }
    ),
  aenderePasswort: (altesPasswort: string, neuesPasswort: string) =>
    apiJson<{ ok: boolean }>('/api/v3/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ altesPasswort, neuesPasswort }),
    }),
  pruefeEinladung: (token: string) =>
    apiJson<{ einladung: OeffentlicheEinladungInfo }>(
      `/api/v3/auth/invite/${encodeURIComponent(token)}`
    ),
  akzeptiereEinladung: (
    token: string,
    body: { benutzername: string; vollerName: string; email: string; passwort: string }
  ) =>
    apiJson<{ user: BenutzerKonto; token: string }>(
      `/api/v3/auth/invite/${encodeURIComponent(token)}/accept`,
      { method: 'POST', body: JSON.stringify(body) }
    ),

  // Spaces (/api/v3/spaces)
  listeSpaces: () =>
    apiJson<{ spaces: SessionSpaceDTO[]; memberSpaces: MemberSpaceSummary[] }>('/api/v3/spaces'),
  holeSpaceStarterTemplates: () =>
    apiJson<{
      templates: SpaceStarterTemplateDTO[];
      availablePlugins?: Array<{ pluginId: PluginId; name: string; section: string }>;
    }>('/api/v3/spaces/starter-templates'),
  erstelleSpace: (body: {
    name: string;
    slug?: string;
    kind: SpaceKind;
    parentSpaceId?: string | null;
    description?: string;
    accentColor?: string;
    visibility?: SpaceVisibility;
    joinPolicy?: SpaceJoinPolicy;
    memberListVisibility?: SpaceMemberListVisibility;
    inheritParentAdmins?: boolean;
    storageMode?: SpaceStorageMode;
    initialPluginIds?: PluginId[];
  }) =>
    apiJson<{ space: SpaceKontext }>('/api/v3/spaces', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  aktualisiereSpace: (
    spaceId: string,
    patch: {
      name?: string;
      description?: string;
      accentColor?: string;
      visibility?: SpaceVisibility;
      joinPolicy?: SpaceJoinPolicy;
      memberListVisibility?: SpaceMemberListVisibility;
      inheritParentAdmins?: boolean;
      storageMode?: SpaceStorageMode;
    }
  ) =>
    apiJson<{ space: SpaceKontext }>(`/api/v3/spaces/${encodeURIComponent(spaceId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  setzeSpaceStatus: (spaceId: string, status: 'ACTIVE' | 'ARCHIVED') =>
    apiJson<{ space: SpaceKontext }>(`/api/v3/spaces/${encodeURIComponent(spaceId)}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    }),
  listeSpaceMitglieder: (spaceId: string) =>
    apiJson<{ members: SpaceMitgliedAnsichtDTO[] }>(
      `/api/v3/spaces/${encodeURIComponent(spaceId)}/members`
    ),
  setzeSpaceModulAktiv: (spaceId: string, pluginId: PluginId, enabled: boolean) =>
    apiJson<{ ok: boolean; pluginIds: PluginId[] }>(
      `/api/v3/spaces/${encodeURIComponent(spaceId)}/modules/${encodeURIComponent(pluginId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      }
    ),

  // Globale Suche (/api/v3/search)
  sucheGlobal: (query: string, spaceId?: string | null) => {
    const params = new URLSearchParams({ q: query });
    if (spaceId) params.set('spaceId', spaceId);
    return apiJson<GlobaleSucheAntwortDTO>(`/api/v3/search?${params.toString()}`);
  },

  // Notifications (/api/v3/notifications)
  listeNotifications: (limit = 25) =>
    apiJson<{ notifications: NotificationEintrag[]; ungelesen: number }>(
      `/api/v3/notifications?limit=${limit}`
    ),
  markiereNotificationGelesen: (id: string) =>
    apiJson<{ ok: boolean; ungelesen: number }>(
      `/api/v3/notifications/${encodeURIComponent(id)}/read`,
      { method: 'POST' }
    ),
  markiereAlleNotificationsGelesen: () =>
    apiJson<{ ok: boolean; ungelesen: number }>('/api/v3/notifications/read-all', {
      method: 'POST',
    }),

  // Plugin-Runtime & Extension-Points (/api/v3/plugins/runtime)
  holeRuntimeManifest: () => apiJson<RuntimeManifestDTO>('/api/v3/plugins/runtime/manifest'),
  holePublicManifest: () =>
    apiJson<{ bundles: RuntimePluginClientDTO[] }>('/api/v3/plugins/runtime/public-manifest'),
  holeRuntimeExtensions: () => apiJson<RuntimeExtensionsDTO>('/api/v3/plugins/runtime/extensions'),
  holePublicRoutes: () => apiJson<PublicRoutesDTO>('/api/v3/plugins/runtime/public-routes'),

  // Minimaler System-Notfall-Admin (/api/v3/admin/system)
  holeSystemStatus: () => apiJson<SystemStatusDTO>('/api/v3/admin/system/status'),
  holeWartungUndUpdate: () =>
    apiJson<{
      maintenance: WartungsModusStatus;
      preFlight: CoreUpdatePreFlightDTO;
      updateStatus: CoreUpdateStatusDTO;
    }>('/api/v3/admin/system/maintenance'),
  setzeWartungsModus: (payload: {
    aktiv: boolean;
    nachricht?: string;
    voraussichtlichesEnde?: string | null;
  }) =>
    apiJson<{ maintenance: WartungsModusStatus }>('/api/v3/admin/system/maintenance', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  pruefeCoreUpdates: (force = false) =>
    apiJson<{
      release: GitHubReleaseCheckDTO;
      preFlight: CoreUpdatePreFlightDTO;
      updateStatus: CoreUpdateStatusDTO;
    }>(`/api/v3/admin/system/updates/check${force ? '?force=1' : ''}`),
  starteCoreUpdate: (targetRef: string) =>
    apiJson<{ status: CoreUpdateStatusDTO; maintenance: WartungsModusStatus }>(
      '/api/v3/admin/system/updates/trigger',
      {
        method: 'POST',
        body: JSON.stringify({ targetRef }),
      }
    ),
  listeSystemPlugins: () =>
    apiJson<{ plugins: InstalliertesPluginDTO[] }>('/api/v3/admin/system/plugins'),
  installierePluginArchiv: (payload: {
    archiveBase64?: string;
    fileName?: string;
    archiveUrl?: string;
    autoEnable?: boolean;
    autoApproveCapabilities?: boolean;
  }) =>
    apiJson<{ plugin: InstalliertesPluginDTO }>('/api/v3/admin/system/plugins/install-archive', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  upgradeSystemPlugin: (
    pluginId: string,
    payload: {
      archiveBase64?: string;
      fileName?: string;
      archiveUrl?: string;
      autoApproveCapabilities?: boolean;
    }
  ) =>
    apiJson<{ plugin: InstalliertesPluginDTO; upgrade: PluginUpgradeErgebnis }>(
      `/api/v3/admin/system/plugins/${encodeURIComponent(pluginId)}/upgrade`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  rollbackSystemPlugin: (pluginId: string) =>
    apiJson<{ plugin: InstalliertesPluginDTO; rollback: PluginRollbackErgebnis }>(
      `/api/v3/admin/system/plugins/${encodeURIComponent(pluginId)}/rollback`,
      { method: 'POST' }
    ),
  aktualisiereSystemPlugin: (
    pluginId: string,
    patch: { enabledGlobally?: boolean; approvedCapabilities?: PrivilegiertePluginPermission[] }
  ) =>
    apiJson<{ plugin: InstalliertesPluginDTO }>(
      `/api/v3/admin/system/plugins/${encodeURIComponent(pluginId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),
  deinstalliereSystemPlugin: (pluginId: string) =>
    apiJson<{ ok: boolean }>(`/api/v3/admin/system/plugins/${encodeURIComponent(pluginId)}`, {
      method: 'DELETE',
    }),
  setzeInstanzTheme: (instanzTheme: string) =>
    apiJson<{ instanzTheme: string }>('/api/v3/admin/system/theme', {
      method: 'PUT',
      body: JSON.stringify({ instanzTheme }),
    }),
  listeSpacesSpeicher: () =>
    apiJson<{
      defaultQuota?: CoreStorageDefaultQuota;
      spaces: Array<{
        id: string;
        slug: string;
        name: string;
        kind: SpaceKind;
        depth: number;
        status: SpaceStatus;
        speicher: SpaceSpeicherStatus;
      }>;
    }>('/api/v3/admin/system/spaces-storage'),
  holeSystemAnalytics: (params?: { fromDate?: string; toDate?: string; pluginId?: string }) => {
    const query = new URLSearchParams();
    if (params?.fromDate) query.set('fromDate', params.fromDate);
    if (params?.toDate) query.set('toDate', params.toDate);
    if (params?.pluginId) query.set('pluginId', params.pluginId);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiJson<{
      settings: { enabled: boolean; minKAnonymity: number; retentionDays: number };
      rollups: AnalyticsRollupPunkt[];
    }>(`/api/v3/admin/system/analytics${suffix}`);
  },

  // ---- Einheitliches Entity- & Embed-System (/api/v3/entities/*) ----
  holeEntityTypen: (params: {
    scopeType: ScopeTyp;
    scopeId: string;
    kind?: EntityKind;
    schema?: string;
    pinnableOnly?: boolean;
  }) => {
    const query = new URLSearchParams({
      scopeType: params.scopeType,
      scopeId: params.scopeId,
    });
    if (params.kind) query.set('kind', params.kind);
    if (params.schema) query.set('schema', params.schema);
    if (params.pinnableOnly) query.set('pinnableOnly', '1');
    return apiJson<{
      scopeType: ScopeTyp;
      scopeId: string;
      types: EntityTypeCatalogDTO[];
      spaceMembers: EntitySpaceMemberOptionDTO[];
    }>(`/api/v3/entities/types?${query.toString()}`);
  },
  suchePickableEntities: (params: {
    scopeType: ScopeTyp;
    scopeId: string;
    q?: string;
    entityType?: string;
    schema?: string;
    limit?: number;
  }) => {
    const query = new URLSearchParams({
      scopeType: params.scopeType,
      scopeId: params.scopeId,
    });
    if (params.q) query.set('q', params.q);
    if (params.entityType) query.set('entityType', params.entityType);
    if (params.schema) query.set('schema', params.schema);
    if (params.limit) query.set('limit', String(params.limit));
    return apiJson<{
      query: string;
      items: Array<PickableEntityItem & { pluginName: string }>;
      timedOutPlugins: PluginId[];
    }>(`/api/v3/entities/pick?${query.toString()}`);
  },
  loeseEntitiesAuf: (payload: {
    scopeType: ScopeTyp;
    scopeId: string;
    items: Array<{
      uri: string;
      config?: EntityLinkConfig;
      subjectMode?: EntityPresetSubjectMode;
      subjectUserUuid?: string | null;
      createdBy?: string;
    }>;
  }) =>
    apiJson<{
      entities: Record<string, ResolvedEntitySummary>;
      timedOutPlugins: PluginId[];
    }>('/api/v3/entities/resolve', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listeEntityLinks: (params: {
    scopeType: ScopeTyp;
    scopeId: string;
    sourceUri?: string;
    relation?: EntityLinkRelation;
    includeResolved?: boolean;
  }) => {
    const query = new URLSearchParams({
      scopeType: params.scopeType,
      scopeId: params.scopeId,
    });
    if (params.sourceUri) query.set('sourceUri', params.sourceUri);
    if (params.relation) query.set('relation', params.relation);
    if (params.includeResolved) query.set('includeResolved', '1');
    return apiJson<EntityLinksResponseDTO>(`/api/v3/entities/links?${query.toString()}`);
  },
  erstelleEntityLink: (payload: {
    scopeType: ScopeTyp;
    scopeId: string;
    sourceUri: string;
    targetUri: string;
    relation: EntityLinkRelation;
    displayMode?: EntityDisplayMode;
    sortOrder?: number;
    config?: EntityLinkConfig;
  }) =>
    apiJson<{ link: EntityLinkRecord }>('/api/v3/entities/links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  aktualisiereEntityLink: (
    id: string,
    patch: {
      displayMode?: EntityDisplayMode;
      sortOrder?: number;
      config?: EntityLinkConfig;
    }
  ) =>
    apiJson<{ link: EntityLinkRecord }>(`/api/v3/entities/links/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  sortiereEntityLinks: (payload: {
    scopeType: ScopeTyp;
    scopeId: string;
    sourceUri: string;
    relation: EntityLinkRelation;
    orderedIds: string[];
  }) =>
    apiJson<{ links: EntityLinkRecord[] }>('/api/v3/entities/links/reorder', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  loescheEntityLink: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/v3/entities/links/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  exportiereEntityDaten: (payload: {
    scopeType: ScopeTyp;
    scopeId: string;
    uri: string;
    schema: string;
  }) =>
    apiJson<{ uri: string; schema: string; pluginId: PluginId; data: unknown }>(
      '/api/v3/entities/data',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
};
