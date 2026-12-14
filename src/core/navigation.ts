import type { AppRouteModus, CoreBereich, PluginId } from '../shared/types.ts';

export interface AppAnsichtZiel {
  bereich: CoreBereich;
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
 * Verbindlicher 4-Ebenen-URL-Router von SidelineOS-core v0.2.0 (#23):
 * - `/`                          -> Ebene 1: Start-Hub
 * - `/modules/<id>`              -> Ebene 2/3: Plugin-Arbeitsbereich (Standard-View)
 * - `/modules/<id>/<view>`       -> Ebene 2/3: Plugin-Sidebar-Route
 * - `/settings/account[/<panel>]`-> Persönliches Konto (Core + ui:account-panel)
 * - `/admin/club[/<panel>]`      -> Vereins- & Teamverwaltung (Core-Host + ui:club-panel)
 * - `/admin/system[/<panel>]`    -> System-Administration (Notfall-Admin + ui:system-panel)
 * - `/login`, `/invite/<token>`, `/share/<token>`
 */
export function parseBrowserPfad(pathname: string): GeparsterBrowserPfad {
  const ohneQuery = pathname.split(/[?#]/)[0] ?? '/';
  const bereinigt = ohneQuery.trim().replace(/\/+$/, '') || '/';

  if (bereinigt === '/login') {
    return {
      routeModus: { art: 'login' },
      ansicht: { bereich: 'hub', pluginId: null, subRoute: '' },
      istBekannterAppPfad: true,
    };
  }

  if (bereinigt === '/register') {
    return {
      routeModus: { art: 'register' },
      ansicht: { bereich: 'hub', pluginId: null, subRoute: '' },
      istBekannterAppPfad: true,
    };
  }

  const inviteMatch = bereinigt.match(/^\/invite\/([^/]+)$/);
  if (inviteMatch?.[1]) {
    return {
      routeModus: { art: 'invite', token: decodeSicher(inviteMatch[1]) },
      ansicht: { bereich: 'hub', pluginId: null, subRoute: '' },
      istBekannterAppPfad: true,
    };
  }

  const shareMatch = bereinigt.match(/^\/share\/([^/]+)$/);
  if (shareMatch?.[1]) {
    return {
      routeModus: { art: 'share', token: decodeSicher(shareMatch[1]) },
      ansicht: { bereich: 'hub', pluginId: null, subRoute: '' },
      istBekannterAppPfad: true,
    };
  }

  if (bereinigt === '/') {
    return {
      routeModus: { art: 'app' },
      ansicht: { bereich: 'hub', pluginId: null, subRoute: '' },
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

  const clubAdminMatch = bereinigt.match(/^\/admin\/club(?:\/([^/]+))?$/);
  if (clubAdminMatch) {
    return {
      routeModus: { art: 'app' },
      ansicht: {
        bereich: 'club-admin',
        pluginId: null,
        subRoute: clubAdminMatch[1] ? decodeSicher(clubAdminMatch[1]) : 'overview',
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
    const subRoute = modulMatch[2]
      ? modulMatch[2]
          .split('/')
          .map((s) => decodeSicher(s))
          .filter(Boolean)
          .join('/')
      : '';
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
    ansicht: { bereich: 'hub', pluginId: null, subRoute: '' },
    istBekannterAppPfad: false,
  };
}

export function baueAppAnsichtPfad(ansicht: AppAnsichtZiel): string {
  switch (ansicht.bereich) {
    case 'hub':
      return '/';
    case 'account':
      return ansicht.subRoute && ansicht.subRoute !== 'profile'
        ? `/settings/account/${encodeURIComponent(ansicht.subRoute)}`
        : '/settings/account';
    case 'club-admin':
      return ansicht.subRoute && ansicht.subRoute !== 'overview'
        ? `/admin/club/${encodeURIComponent(ansicht.subRoute)}`
        : '/admin/club';
    case 'system-admin':
      return ansicht.subRoute && ansicht.subRoute !== 'recovery'
        ? `/admin/system/${encodeURIComponent(ansicht.subRoute)}`
        : '/admin/system';
    case 'modul': {
      const id = ansicht.pluginId?.trim();
      if (!id) return '/';
      if (!ansicht.subRoute) return `/modules/${encodeURIComponent(id)}`;
      const encodedSub = ansicht.subRoute
        .split('/')
        .filter(Boolean)
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      return `/modules/${encodeURIComponent(id)}/${encodedSub}`;
    }
  }
}

export function baueRoutePfad(routeModus: AppRouteModus, ansicht?: AppAnsichtZiel): string {
  if (routeModus.art === 'login') return '/login';
  if (routeModus.art === 'register') return '/register';
  if (routeModus.art === 'invite') return `/invite/${encodeURIComponent(routeModus.token)}`;
  if (routeModus.art === 'share') return `/share/${encodeURIComponent(routeModus.token)}`;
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

