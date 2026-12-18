import type { AppRouteModus, CoreBereich, PluginId } from '../shared/types.ts';

export interface AppAnsichtZiel {
  bereich: CoreBereich;
  spaceId?: string | null;
  pluginId: PluginId | null;
  subRoute: string;
}

export interface GeparsterBrowserPfad {
  routeModus: AppRouteModus;
  ansicht: AppAnsichtZiel;
  istBekannterAppPfad: boolean;
}

function decodeSicher(segment: string): string {
  try {
    return decodeURIComponent(segment).trim();
  } catch {
    return segment.trim();
  }
}

/**
 * URL-Router von SidelineOS-core v0.3.0 (Unified Space Model):
 * - `/`                                   -> Mein Bereich (`me-hub`)
 * - `/spaces/new`                         -> Neuen Space anlegen (`space-new`)
 * - `/spaces/<spaceId>`                   -> Space-Hub (`space-hub`)
 * - `/spaces/<spaceId>/members`           -> Space-Mitglieder (`space-members`)
 * - `/spaces/<spaceId>/settings[/<panel>]`-> Space-Einstellungen (`space-settings`)
 * - `/spaces/<spaceId>/modules/<id>[/<v>]`-> Plugin im Space-Scope (`modul`)
 * - `/modules/<id>[/<view>]`              -> Plugin im aktuellen Scope (`modul`)
 * - `/settings/account[/<panel>]`         -> Persönliches Konto (`account`)
 * - `/admin/system[/<panel>]`             -> System-Administration (`system-admin`)
 * - `/login`, `/register`, `/invite/<token>`, `/share/<token>`, `/guest/<pluginId>/<token>[/<subPath>]`
 */
export function parseBrowserPfad(pathname: string): GeparsterBrowserPfad {
  const ohneHash = pathname.split('#')[0] ?? '/';
  const fragezeichenIndex = ohneHash.indexOf('?');
  const ohneQuery = fragezeichenIndex >= 0 ? ohneHash.slice(0, fragezeichenIndex) : ohneHash;
  const queryTeil = fragezeichenIndex >= 0 ? ohneHash.slice(fragezeichenIndex + 1) : '';
  const bereinigt = ohneQuery.trim().replace(/\/+$/, '') || '/';

  if (bereinigt === '/login') {
    return {
      routeModus: { art: 'login' },
      ansicht: { bereich: 'me-hub', pluginId: null, subRoute: '' },
      istBekannterAppPfad: true,
    };
  }

  if (bereinigt === '/register') {
    return {
      routeModus: { art: 'register' },
      ansicht: { bereich: 'me-hub', pluginId: null, subRoute: '' },
      istBekannterAppPfad: true,
    };
  }

  const inviteMatch = bereinigt.match(/^\/invite\/([^/]+)$/);
  if (inviteMatch?.[1]) {
    return {
      routeModus: { art: 'invite', token: decodeSicher(inviteMatch[1]) },
      ansicht: { bereich: 'me-hub', pluginId: null, subRoute: '' },
      istBekannterAppPfad: true,
    };
  }

  const shareMatch = bereinigt.match(/^\/share\/([^/]+)$/);
  if (shareMatch?.[1]) {
    return {
      routeModus: { art: 'share', token: decodeSicher(shareMatch[1]) },
      ansicht: { bereich: 'me-hub', pluginId: null, subRoute: '' },
      istBekannterAppPfad: true,
    };
  }

  const guestMatch = bereinigt.match(/^\/guest\/([^/]+)\/([^/]+)(?:\/(.+))?$/);
  if (guestMatch?.[1] && guestMatch[2]) {
    const pluginId = decodeSicher(guestMatch[1]).toLowerCase();
    const token = decodeSicher(guestMatch[2]);
    const subPath = guestMatch[3]
      ? guestMatch[3]
          .split('/')
          .map((s) => decodeSicher(s))
          .filter(Boolean)
          .join('/')
      : '';
    if (/^[a-z0-9-]+$/.test(pluginId) && token) {
      return {
        routeModus: { art: 'guest', pluginId, token, subPath },
        ansicht: { bereich: 'me-hub', pluginId: null, subRoute: '' },
        istBekannterAppPfad: true,
      };
    }
  }

  if (bereinigt === '/') {
    return {
      routeModus: { art: 'app' },
      ansicht: { bereich: 'me-hub', spaceId: null, pluginId: null, subRoute: '' },
      istBekannterAppPfad: true,
    };
  }

  if (bereinigt === '/spaces/new') {
    return {
      routeModus: { art: 'app' },
      ansicht: { bereich: 'space-new', spaceId: null, pluginId: null, subRoute: '' },
      istBekannterAppPfad: true,
    };
  }

  const spaceModuleMatch = bereinigt.match(/^\/spaces\/([^/]+)\/modules\/([^/]+)(?:\/(.+))?$/);
  if (spaceModuleMatch?.[1] && spaceModuleMatch[2]) {
    const spaceId = decodeSicher(spaceModuleMatch[1]);
    const pluginId = decodeSicher(spaceModuleMatch[2]).toLowerCase();
    const basisSubRoute = spaceModuleMatch[3]
      ? spaceModuleMatch[3]
          .split('/')
          .map((s) => decodeSicher(s))
          .filter(Boolean)
          .join('/')
      : '';
    const subRoute = queryTeil ? `${basisSubRoute}?${queryTeil}` : basisSubRoute;
    if (/^[a-z0-9-]+$/.test(pluginId)) {
      return {
        routeModus: { art: 'app' },
        ansicht: { bereich: 'modul', spaceId, pluginId, subRoute },
        istBekannterAppPfad: true,
      };
    }
  }

  const spaceSettingsMatch = bereinigt.match(/^\/spaces\/([^/]+)\/settings(?:\/([^/]+))?$/);
  if (spaceSettingsMatch?.[1]) {
    return {
      routeModus: { art: 'app' },
      ansicht: {
        bereich: 'space-settings',
        spaceId: decodeSicher(spaceSettingsMatch[1]),
        pluginId: null,
        subRoute: spaceSettingsMatch[2] ? decodeSicher(spaceSettingsMatch[2]) : 'overview',
      },
      istBekannterAppPfad: true,
    };
  }

  const spaceMembersMatch = bereinigt.match(/^\/spaces\/([^/]+)\/members$/);
  if (spaceMembersMatch?.[1]) {
    return {
      routeModus: { art: 'app' },
      ansicht: {
        bereich: 'space-members',
        spaceId: decodeSicher(spaceMembersMatch[1]),
        pluginId: null,
        subRoute: '',
      },
      istBekannterAppPfad: true,
    };
  }

  const spaceHubMatch = bereinigt.match(/^\/spaces\/([^/]+)$/);
  if (spaceHubMatch?.[1]) {
    return {
      routeModus: { art: 'app' },
      ansicht: {
        bereich: 'space-hub',
        spaceId: decodeSicher(spaceHubMatch[1]),
        pluginId: null,
        subRoute: '',
      },
      istBekannterAppPfad: true,
    };
  }

  const accountMatch = bereinigt.match(/^\/settings\/account(?:\/([^/]+))?$/);
  if (accountMatch) {
    return {
      routeModus: { art: 'app' },
      ansicht: {
        bereich: 'account',
        pluginId: null,
        subRoute: accountMatch[1] ? decodeSicher(accountMatch[1]) : 'profile',
      },
      istBekannterAppPfad: true,
    };
  }

  const systemAdminMatch = bereinigt.match(/^\/admin\/system(?:\/([^/]+))?$/);
  if (systemAdminMatch) {
    return {
      routeModus: { art: 'app' },
      ansicht: {
        bereich: 'system-admin',
        pluginId: null,
        subRoute: systemAdminMatch[1] ? decodeSicher(systemAdminMatch[1]) : 'recovery',
      },
      istBekannterAppPfad: true,
    };
  }

  const modulMatch = bereinigt.match(/^\/modules\/([^/]+)(?:\/(.+))?$/);
  if (modulMatch?.[1]) {
    const pluginId = decodeSicher(modulMatch[1]).toLowerCase();
    const basisSubRoute = modulMatch[2]
      ? modulMatch[2]
          .split('/')
          .map((s) => decodeSicher(s))
          .filter(Boolean)
          .join('/')
      : '';
    const subRoute = queryTeil ? `${basisSubRoute}?${queryTeil}` : basisSubRoute;
    if (/^[a-z0-9-]+$/.test(pluginId)) {
      return {
        routeModus: { art: 'app' },
        ansicht: { bereich: 'modul', pluginId, subRoute },
        istBekannterAppPfad: true,
      };
    }
  }

  // Unbekannte Pfade als potenzielle öffentliche Plugin-Route (z. B. /u/max) erhalten
  return {
    routeModus: { art: 'public-plugin', path: bereinigt },
    ansicht: { bereich: 'me-hub', pluginId: null, subRoute: '' },
    istBekannterAppPfad: false,
  };
}

export function baueAppAnsichtPfad(ansicht: AppAnsichtZiel): string {
  switch (ansicht.bereich) {
    case 'me-hub':
      return '/';
    case 'space-new':
      return '/spaces/new';
    case 'space-hub':
      return ansicht.spaceId ? `/spaces/${encodeURIComponent(ansicht.spaceId)}` : '/';
    case 'space-members':
      return ansicht.spaceId ? `/spaces/${encodeURIComponent(ansicht.spaceId)}/members` : '/';
    case 'space-settings': {
      if (!ansicht.spaceId) return '/';
      const base = `/spaces/${encodeURIComponent(ansicht.spaceId)}/settings`;
      return ansicht.subRoute && ansicht.subRoute !== 'overview'
        ? `${base}/${encodeURIComponent(ansicht.subRoute)}`
        : base;
    }
    case 'account':
      return ansicht.subRoute && ansicht.subRoute !== 'profile'
        ? `/settings/account/${encodeURIComponent(ansicht.subRoute)}`
        : '/settings/account';
    case 'system-admin':
      return ansicht.subRoute && ansicht.subRoute !== 'recovery'
        ? `/admin/system/${encodeURIComponent(ansicht.subRoute)}`
        : '/admin/system';
    case 'modul': {
      const id = ansicht.pluginId?.trim();
      if (!id) return ansicht.spaceId ? `/spaces/${encodeURIComponent(ansicht.spaceId)}` : '/';
      const prefix = ansicht.spaceId
        ? `/spaces/${encodeURIComponent(ansicht.spaceId)}/modules/${encodeURIComponent(id)}`
        : `/modules/${encodeURIComponent(id)}`;
      if (!ansicht.subRoute) return prefix;
      const qIdx = ansicht.subRoute.indexOf('?');
      const pfadAnteil = qIdx >= 0 ? ansicht.subRoute.slice(0, qIdx) : ansicht.subRoute;
      const queryAnteil = qIdx >= 0 ? ansicht.subRoute.slice(qIdx) : '';
      const encodedSub = pfadAnteil
        .split('/')
        .filter(Boolean)
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      return encodedSub ? `${prefix}/${encodedSub}${queryAnteil}` : `${prefix}${queryAnteil}`;
    }
  }
}

export function baueRoutePfad(routeModus: AppRouteModus, ansicht?: AppAnsichtZiel): string {
  if (routeModus.art === 'login') return '/login';
  if (routeModus.art === 'register') return '/register';
  if (routeModus.art === 'invite') return `/invite/${encodeURIComponent(routeModus.token)}`;
  if (routeModus.art === 'share') return `/share/${encodeURIComponent(routeModus.token)}`;
  if (routeModus.art === 'guest') {
    const base = `/guest/${encodeURIComponent(routeModus.pluginId)}/${encodeURIComponent(routeModus.token)}`;
    if (!routeModus.subPath) return base;
    const encodedSub = routeModus.subPath
      .split('/')
      .filter(Boolean)
      .map((s) => encodeURIComponent(s))
      .join('/');
    return `${base}/${encodedSub}`;
  }
  if (routeModus.art === 'public-plugin') return routeModus.path;
  return ansicht ? baueAppAnsichtPfad(ansicht) : '/';
}

export function passtOeffentlicheRoutePraefix(pfad: string, pathPrefix: string): boolean {
  const cleanPfad = pfad.trim().replace(/\/+$/, '') || '/';
  const cleanPrefix = pathPrefix.trim().replace(/\/+$/, '');
  if (!cleanPrefix || cleanPrefix === '/') return false;
  return cleanPfad === cleanPrefix || cleanPfad.startsWith(`${cleanPrefix}/`);
}

export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'sidelineos.sidebar.collapsed';
export const SIDEBAR_OVERRIDES_STORAGE_KEY = 'sidelineos.sidebar.pluginOverrides';

export interface SidebarStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function holeStandardStorage(): SidebarStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Zugriff im privaten Modus oder blockiertem Storage ignorieren
  }
  return null;
}

function lesePluginSidebarOverrides(storage: SidebarStorageLike): Record<string, boolean> {
  try {
    const roh = storage.getItem(SIDEBAR_OVERRIDES_STORAGE_KEY);
    if (!roh) return {};
    const parsed = JSON.parse(roh) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const bereinigt: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'boolean') bereinigt[k] = v;
    }
    return bereinigt;
  } catch {
    return {};
  }
}

/**
 * Ermittelt anhand des Plugin-Manifests, ob ein Plugin standardmäßig mit eingeklappter
 * Core-Menüleiste starten möchte (`defaultSidebarCollapsed: true` oder `layout: 'wide'`).
 */
export function ermittlePluginSidebarHint(nav?: {
  defaultSidebarCollapsed?: boolean;
  layout?: 'standard' | 'wide';
}): boolean {
  if (!nav) return false;
  if (typeof nav.defaultSidebarCollapsed === 'boolean') {
    return nav.defaultSidebarCollapsed;
  }
  return nav.layout === 'wide';
}

/**
 * Bestimmt den effektiven Sidebar-Zustand aus localStorage + optionalem Plugin-SDK-Hint.
 * Explizite Nutzerentscheidungen bleiben nach Reload immer erhalten.
 */
export function ermittleEffektivenSidebarZustand(optionen: {
  pluginId?: string | null;
  pluginDefaultCollapsed: boolean;
  storage?: SidebarStorageLike | null;
}): boolean {
  const storage = optionen.storage !== undefined ? optionen.storage : holeStandardStorage();

  if (optionen.pluginId && optionen.pluginDefaultCollapsed) {
    if (storage) {
      const overrides = lesePluginSidebarOverrides(storage);
      if (typeof overrides[optionen.pluginId] === 'boolean') {
        return overrides[optionen.pluginId];
      }
    }
    return true;
  }

  if (storage) {
    try {
      const globalWert = storage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
      if (globalWert === 'true') return true;
      if (globalWert === 'false') return false;
    } catch {
      // Fallback auf ausgeklappt
    }
  }

  return false;
}

/**
 * Persistiert die Nutzerentscheidung für die linke Menüleiste in localStorage.
 * Bei Plugins mit `defaultSidebarCollapsed`/`layout: 'wide'` wird der Override pro Plugin
 * gespeichert, damit normale Ansichten ihren Zustand separat behalten.
 */
export function speichereSidebarZustand(optionen: {
  eingeklappt: boolean;
  pluginId?: string | null;
  pluginDefaultCollapsed: boolean;
  storage?: SidebarStorageLike | null;
}): void {
  const storage = optionen.storage !== undefined ? optionen.storage : holeStandardStorage();
  if (!storage) return;

  try {
    if (optionen.pluginId && optionen.pluginDefaultCollapsed) {
      const overrides = lesePluginSidebarOverrides(storage);
      overrides[optionen.pluginId] = optionen.eingeklappt;
      storage.setItem(SIDEBAR_OVERRIDES_STORAGE_KEY, JSON.stringify(overrides));
      return;
    }
    storage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, optionen.eingeklappt ? 'true' : 'false');
  } catch {
    // Storage-Fehler still ignorieren
  }
}
