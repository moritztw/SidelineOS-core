import type {
  CoreStorageDefaultQuota,
  PluginEntityRouteDef,
  PluginHomeWidgetDef,
  PluginManifest,
  PluginProfileTabDef,
  PluginRollbackErgebnis,
  PluginUpgradeErgebnis,
  PrivilegiertePluginPermission,
  RegisteredStorageDriverInfo,
} from '../sdk/plugin.ts';
import type { PluginThemePreset } from '../shared/theme.ts';
import type {
  BenutzerAccountStatus,
  BenutzerKonto,
  BenutzerSpeicherStatus,
  ClubKontext,
  ClubRolle,
  ClubSpeicherStatus,
  NotificationEintrag,
  OeffentlicheEinladungInfo,
  PluginId,
  ProfilSichtbarkeit,
  RegistrierungsModus,
  TeamKontext,
  TeamRolle,
  WartungsModusStatus,
} from '../shared/types.ts';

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

export interface SessionClubDTO extends ClubKontext {
  clubRolle: ClubRolle;
}

export interface SessionTeamDTO extends TeamKontext {
  effektiveTeamRolle: TeamRolle;
  istKaskadiertVonClubAdmin: boolean;
  groups: string[];
}

export interface AuthMeDTO {
  user: BenutzerKonto;
  clubs: SessionClubDTO[];
  teams: SessionTeamDTO[];
  scopeModules: {
    user: PluginId[];
    clubs: Record<string, PluginId[]>;
    teams: Record<string, PluginId[]>;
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
}

export interface PublicPluginRouteEintragDTO {
  pluginId: PluginId;
  pluginName: string;
  pathPrefix: string;
  label: string;
}

export interface PublicRoutesDTO {
  routes: PublicPluginRouteEintragDTO[];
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
  // Auth & Konto
  holeBootstrapStatus: () => apiJson<BootstrapStatusDTO>('/api/v2/auth/bootstrap-status'),
  erstelleErstAdmin: (body: {
    benutzername: string;
    vollerName: string;
    email: string;
    passwort: string;
  }) =>
    apiJson<{ user: BenutzerKonto; token: string }>('/api/v2/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  login: (kennung: string, passwort: string) =>
    apiJson<{ user: BenutzerKonto; token: string }>('/api/v2/auth/login', {
      method: 'POST',
      body: JSON.stringify({ kennung, passwort }),
    }),
  registriere: (body: {
    benutzername: string;
    vollerName: string;
    email: string;
    passwort: string;
  }) =>
    apiJson<{ user: BenutzerKonto; token: string }>('/api/v2/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  loesePasswortResetEin: (token: string, neuesPasswort: string) =>
    apiJson<{ ok: boolean }>('/api/v2/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, neuesPasswort }),
    }),
  logout: () => apiJson<{ ok: boolean }>('/api/v2/auth/logout', { method: 'POST' }),
  me: () => apiJson<AuthMeDTO>('/api/v2/auth/me'),
  aktualisiereProfil: (patch: {
    vollerName?: string;
    email?: string;
    preferredLocale?: string;
    preferredTheme?: string | null;
    profileVisibility?: ProfilSichtbarkeit;
  }) =>
    apiJson<{ user: BenutzerKonto }>('/api/v2/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  setzePersoenlichesModulAktiv: (pluginId: PluginId, enabled: boolean) =>
    apiJson<{ ok: boolean; userModules: PluginId[] }>(
      `/api/v2/auth/me/modules/${encodeURIComponent(pluginId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      }
    ),
  aenderePasswort: (altesPasswort: string, neuesPasswort: string) =>
    apiJson<{ ok: boolean }>('/api/v2/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ altesPasswort, neuesPasswort }),
    }),
  pruefeEinladung: (token: string) =>
    apiJson<{ einladung: OeffentlicheEinladungInfo }>(
      `/api/v2/auth/invite/${encodeURIComponent(token)}`
    ),
  akzeptiereEinladung: (
    token: string,
    body: { benutzername: string; vollerName: string; email: string; passwort: string }
  ) =>
    apiJson<{ user: BenutzerKonto; token: string }>(
      `/api/v2/auth/invite/${encodeURIComponent(token)}/accept`,
      { method: 'POST', body: JSON.stringify(body) }
    ),

  // Notifications
  listeNotifications: (limit = 25) =>
    apiJson<{ notifications: NotificationEintrag[]; ungelesen: number }>(
      `/api/v2/notifications?limit=${limit}`
    ),
  markiereNotificationGelesen: (id: string) =>
    apiJson<{ ok: boolean; ungelesen: number }>(
      `/api/v2/notifications/${encodeURIComponent(id)}/read`,
      { method: 'POST' }
    ),
  markiereAlleNotificationsGelesen: () =>
    apiJson<{ ok: boolean; ungelesen: number }>('/api/v2/notifications/read-all', {
      method: 'POST',
    }),

  // Plugin-Runtime & Extension-Points
  holeRuntimeManifest: () => apiJson<RuntimeManifestDTO>('/api/v2/plugins/runtime/manifest'),
  holePublicManifest: () =>
    apiJson<{ bundles: RuntimePluginClientDTO[] }>('/api/v2/plugins/runtime/public-manifest'),
  holeRuntimeExtensions: () => apiJson<RuntimeExtensionsDTO>('/api/v2/plugins/runtime/extensions'),
  holePublicRoutes: () => apiJson<PublicRoutesDTO>('/api/v2/plugins/runtime/public-routes'),

  // Minimaler System-Notfall-Admin (/admin/system/recovery)
  holeSystemStatus: () => apiJson<SystemStatusDTO>('/api/v2/admin/system/status'),
  holeWartungUndUpdate: () =>
    apiJson<{
      maintenance: WartungsModusStatus;
      preFlight: CoreUpdatePreFlightDTO;
      updateStatus: CoreUpdateStatusDTO;
    }>('/api/v2/admin/system/maintenance'),
  setzeWartungsModus: (payload: {
    aktiv: boolean;
    nachricht?: string;
    voraussichtlichesEnde?: string | null;
  }) =>
    apiJson<{ maintenance: WartungsModusStatus }>('/api/v2/admin/system/maintenance', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  pruefeCoreUpdates: (force = false) =>
    apiJson<{
      release: GitHubReleaseCheckDTO;
      preFlight: CoreUpdatePreFlightDTO;
      updateStatus: CoreUpdateStatusDTO;
    }>(`/api/v2/admin/system/updates/check${force ? '?force=1' : ''}`),
  starteCoreUpdate: (targetRef: string) =>
    apiJson<{ status: CoreUpdateStatusDTO; maintenance: WartungsModusStatus }>(
      '/api/v2/admin/system/updates/trigger',
      {
        method: 'POST',
        body: JSON.stringify({ targetRef }),
      }
    ),
  setzeRegistrierungsModus: (registrationMode: RegistrierungsModus) =>
    apiJson<{ registrationMode: RegistrierungsModus }>('/api/v2/admin/system/registration-mode', {
      method: 'PUT',
      body: JSON.stringify({ registrationMode }),
    }),
  listeSystemBenutzer: () =>
    apiJson<{ users: BenutzerKonto[]; defaultUserQuota: CoreStorageDefaultQuota }>(
      '/api/v2/admin/system/users'
    ),
  aktualisiereSystemBenutzer: (
    userUuid: string,
    patch: { accountStatus?: BenutzerAccountStatus; istSysadmin?: boolean }
  ) =>
    apiJson<{ user: BenutzerKonto }>(
      `/api/v2/admin/system/users/${encodeURIComponent(userUuid)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),
  erzeugePasswortResetToken: (userUuid: string) =>
    apiJson<{ token: string; gueltigBis: string }>(
      `/api/v2/admin/system/users/${encodeURIComponent(userUuid)}/reset-password-token`,
      { method: 'POST' }
    ),
  setzeUserStandardQuota: (payload: {
    defaultQuotaBytes: number | null;
    defaultSoftLimitPercent?: number;
    defaultNodeId?: string;
  }) =>
    apiJson<{ defaultUserQuota: CoreStorageDefaultQuota }>(
      '/api/v2/admin/system/users-storage/default-quota',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
  setzeUserSpeicherQuota: (userUuid: string, quotaBytes: number | null) =>
    apiJson<{ speicher: BenutzerSpeicherStatus }>(
      `/api/v2/admin/system/users/${encodeURIComponent(userUuid)}/storage-quota`,
      {
        method: 'PUT',
        body: JSON.stringify({ quotaBytes }),
      }
    ),
  loescheSystemBenutzer: (userUuid: string) =>
    apiJson<{ ok: boolean }>(`/api/v2/admin/system/users/${encodeURIComponent(userUuid)}`, {
      method: 'DELETE',
    }),
  listeSystemPlugins: () =>
    apiJson<{ plugins: InstalliertesPluginDTO[] }>('/api/v2/admin/system/plugins'),
  installierePluginArchiv: (payload: {
    archiveBase64?: string;
    fileName?: string;
    archiveUrl?: string;
    autoEnable?: boolean;
    autoApproveCapabilities?: boolean;
  }) =>
    apiJson<{ plugin: InstalliertesPluginDTO }>('/api/v2/admin/system/plugins/install-archive', {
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
      `/api/v2/admin/system/plugins/${encodeURIComponent(pluginId)}/upgrade`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  rollbackSystemPlugin: (pluginId: string) =>
    apiJson<{ plugin: InstalliertesPluginDTO; rollback: PluginRollbackErgebnis }>(
      `/api/v2/admin/system/plugins/${encodeURIComponent(pluginId)}/rollback`,
      { method: 'POST' }
    ),
  aktualisiereSystemPlugin: (
    pluginId: string,
    patch: { enabledGlobally?: boolean; approvedCapabilities?: PrivilegiertePluginPermission[] }
  ) =>
    apiJson<{ plugin: InstalliertesPluginDTO }>(
      `/api/v2/admin/system/plugins/${encodeURIComponent(pluginId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),
  deinstalliereSystemPlugin: (pluginId: string) =>
    apiJson<{ ok: boolean }>(`/api/v2/admin/system/plugins/${encodeURIComponent(pluginId)}`, {
      method: 'DELETE',
    }),
  setzeInstanzTheme: (instanzTheme: string) =>
    apiJson<{ instanzTheme: string }>('/api/v2/admin/system/theme', {
      method: 'PUT',
      body: JSON.stringify({ instanzTheme }),
    }),
  listeClubsSpeicher: () =>
    apiJson<{
      defaultQuota?: CoreStorageDefaultQuota;
      clubs: Array<{ id: string; slug: string; name: string; speicher: ClubSpeicherStatus }>;
    }>('/api/v2/admin/system/clubs-storage'),
};
