import { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { LogOut, Wrench } from 'lucide-react';
import type {
  OpenEntityPickerOptions,
  PluginEntitySlotRegion,
  PluginLaufzeitKontext,
  PluginPublicRouteProps,
  PluginSettingsPanelDef,
  RenderEntityAttachmentsOptions,
  RenderEntityOptions,
  RenderEntitySlotsOptions,
  SettingsPanelZiel,
  SidelinePlugin,
} from './sdk/plugin.ts';
import { loeseSidelineUriAuf, parseSidelineUri } from './shared/sidelineUri.ts';
import { loeseAktivesThemeAuf, sammleVerfuegbareThemes } from './shared/theme.ts';
import { wendeThemeAufDokumentAn } from './core/theme/themeApplier.ts';
import type {
  ActiveScope,
  AppRouteModus,
  CoreBereich,
  NotificationEintrag,
  PluginId,
  SpaceBreadcrumbEintrag,
} from './shared/types.ts';
import {
  CoreApiError,
  bauePluginApiFetch,
  coreApi,
  setzeBearerToken,
  type AuthMeDTO,
  type BootstrapStatusDTO,
  type PublicPluginRouteEintragDTO,
  type SessionSpaceDTO,
} from './core/apiClient.ts';
import { InviteAcceptView } from './core/auth/InviteAcceptView.tsx';
import { LoginView } from './core/auth/LoginView.tsx';
import { EntityAttachmentsSection } from './core/entities/EntityAttachmentsSection.tsx';
import { EntityPickerModal } from './core/entities/EntityPickerModal.tsx';
import { EntityRenderer } from './core/entities/EntityRenderer.tsx';
import { EntitySlotsTabBar } from './core/entities/EntitySlotsTabBar.tsx';
import {
  SidelineHubView,
  type HubHomeWidgetEintrag,
  type HubPickerRequestOptions,
} from './core/hub/SidelineHubView.tsx';
import { BrandWortmarke, useI18n } from './core/i18n/I18nContext.tsx';
import { CommandPalette } from './core/layout/CommandPalette.tsx';
import {
  ContextSidebar,
  type SettingsSidebarKonfig,
  type SidebarNavGruppe,
} from './core/layout/ContextSidebar.tsx';
import { CoreTopBar } from './core/layout/CoreTopBar.tsx';
import { MobileBottomNav } from './core/layout/MobileBottomNav.tsx';
import { MobileSpaceSwitcherSheet } from './core/layout/SpaceSwitcherPopover.tsx';
import { SystemBanner } from './core/layout/SystemBanner.tsx';
import {
  leseZuletztBesuchteSpaceIds,
  speichereBesuchtenSpaceId,
} from './core/layout/pluginUiHelpers.ts';
import {
  baueAppAnsichtPfad,
  baueRoutePfad,
  ermittleEffektivenSidebarZustand,
  ermittlePluginSidebarHint,
  parseBrowserPfad,
  passtOeffentlicheRoutePraefix,
  speichereSidebarZustand,
  type AppAnsichtZiel,
} from './core/navigation.ts';
import { AccountPanel } from './core/settings/AccountPanel.tsx';
import { ClubAdminHost } from './core/settings/ClubAdminHost.tsx';
import { SystemRecoveryPanel } from './core/settings/SystemRecoveryPanel.tsx';
import { SpaceBreadcrumbs } from './core/spaces/SpaceBreadcrumbs.tsx';
import { SpaceCreateWizard } from './core/spaces/SpaceCreateWizard.tsx';
import { SpaceMembersView } from './core/spaces/SpaceMembersView.tsx';
import { ladeRuntimePluginBundles } from './plugins/pluginLoader.ts';

interface RegistriertesSettingsPanel {
  plugin: SidelinePlugin;
  def: PluginSettingsPanelDef;
}

class EntitySlotErrorBoundary extends Component<
  { slotTitle: string; children: ReactNode },
  { hatFehler: boolean }
> {
  state = { hatFehler: false };

  static getDerivedStateFromError() {
    return { hatFehler: true };
  }

  render() {
    if (this.state.hatFehler) {
      return (
        <div className="rounded-sl-sm border border-sl-danger/40 bg-sl-surface px-3 py-2 text-xs text-sl-danger-text">
          Bereich „{this.props.slotTitle}“ konnte nicht gerendert werden.
        </div>
      );
    }
    return this.props.children;
  }
}

function baueSpaceBreadcrumbs(
  zielSpace: SessionSpaceDTO | null,
  alleSpaces: readonly SessionSpaceDTO[]
): SpaceBreadcrumbEintrag[] {
  if (!zielSpace) return [];
  const byId = new Map(alleSpaces.map((s) => [s.id, s]));
  const kette: SpaceBreadcrumbEintrag[] = [];
  let cursor: SessionSpaceDTO | undefined = zielSpace;
  const gesehen = new Set<string>();
  while (cursor && !gesehen.has(cursor.id)) {
    gesehen.add(cursor.id);
    kette.unshift({
      id: cursor.id,
      name: cursor.name,
      slug: cursor.slug,
      kind: cursor.kind,
      depth: cursor.depth,
    });
    cursor = cursor.parentSpaceId ? byId.get(cursor.parentSpaceId) : undefined;
  }
  return kette;
}

export default function App() {
  const { locale, setLocale } = useI18n();
  const initialRoute = useMemo(
    () =>
      parseBrowserPfad(
        typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.search}`
          : '/'
      ),
    []
  );

  const [routeModus, setRouteModus] = useState<AppRouteModus>(initialRoute.routeModus);
  const [ansicht, setAnsicht] = useState<AppAnsichtZiel>(initialRoute.ansicht);

  const [bootstrap, setBootstrap] = useState<BootstrapStatusDTO | null>(null);
  const [session, setSession] = useState<AuthMeDTO | null>(null);
  const [initialisiert, setInitialisiert] = useState(false);

  const [scopeModus, setScopeModus] = useState<'user' | 'space'>(() =>
    initialRoute.ansicht.spaceId ? 'space' : 'user'
  );
  const [aktiveSpaceId, setAktiveSpaceId] = useState<string | null>(
    initialRoute.ansicht.spaceId ?? null
  );
  const [settingsSpaceId, setSettingsSpaceId] = useState<string | null>(
    initialRoute.ansicht.bereich === 'space-settings' ? initialRoute.ansicht.spaceId ?? null : null
  );
  const [wizardParentSpaceId, setWizardParentSpaceId] = useState<string | null>(null);
  const [zuletztBesuchteSpaceIds, setZuletztBesuchteSpaceIds] = useState<string[]>(() =>
    leseZuletztBesuchteSpaceIds()
  );
  const [archivSichtbar, setArchivSichtbar] = useState(false);
  const [sidebarMobilOffen, setSidebarMobilOffen] = useState(false);
  const [mobilKontextOffen, setMobilKontextOffen] = useState(false);
  const [commandPaletteOffen, setCommandPaletteOffen] = useState(false);
  const [entityPickerRequest, setEntityPickerRequest] = useState<HubPickerRequestOptions | null>(
    null
  );
  const [sidebarEingeklappt, setSidebarEingeklappt] = useState<boolean>(() =>
    ermittleEffektivenSidebarZustand({ pluginId: null, pluginDefaultCollapsed: false })
  );

  const [geladenePlugins, setGeladenePlugins] = useState<SidelinePlugin[]>([]);
  const [publicPlugins, setPublicPlugins] = useState<SidelinePlugin[]>([]);
  const [oeffentlicheRouten, setOeffentlicheRouten] = useState<PublicPluginRouteEintragDTO[]>([]);
  const [notifications, setNotifications] = useState<NotificationEintrag[]>([]);
  const [ungeleseneNotifications, setUngeleseneNotifications] = useState(0);
  const [previewThemeRef, setPreviewThemeRef] = useState<string | null>(null);

  const navigiere = useCallback(
    (zielModus: AppRouteModus, zielAnsicht?: AppAnsichtZiel, replace = false) => {
      const naechsteAnsicht = zielAnsicht ?? ansicht;
      setRouteModus(zielModus);
      if (zielAnsicht) {
        setAnsicht(zielAnsicht);
        if (zielAnsicht.spaceId) {
          setScopeModus('space');
          setAktiveSpaceId(zielAnsicht.spaceId);
          setZuletztBesuchteSpaceIds(speichereBesuchtenSpaceId(zielAnsicht.spaceId));
          if (zielAnsicht.bereich === 'space-settings') {
            setSettingsSpaceId(zielAnsicht.spaceId);
          }
        } else if (zielAnsicht.bereich === 'me-hub') {
          setScopeModus('user');
        }
      }

      if (typeof window !== 'undefined') {
        const pfad = baueRoutePfad(zielModus, naechsteAnsicht);
        const aktuell = `${window.location.pathname}${window.location.search}`;
        if (aktuell !== pfad) {
          if (replace) window.history.replaceState(null, '', pfad);
          else window.history.pushState(null, '', pfad);
        }
      }
    },
    [ansicht]
  );

  // Browser-Zurück/Vorwärts synchronisieren
  useEffect(() => {
    const onPopState = () => {
      const geparst = parseBrowserPfad(`${window.location.pathname}${window.location.search}`);
      setRouteModus(geparst.routeModus);
      setAnsicht(geparst.ansicht);
      if (geparst.ansicht.spaceId) {
        setScopeModus('space');
        setAktiveSpaceId(geparst.ansicht.spaceId);
        if (geparst.ansicht.bereich === 'space-settings') {
          setSettingsSpaceId(geparst.ansicht.spaceId);
        }
      } else if (geparst.ansicht.bereich === 'me-hub') {
        setScopeModus('user');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const ladeRuntimePlugins = useCallback(async () => {
    try {
      const manifest = await coreApi.holeRuntimeManifest();
      const geladen = await ladeRuntimePluginBundles(manifest.bundles);
      setGeladenePlugins(geladen);
    } catch {
      setGeladenePlugins([]);
    }
  }, []);

  const ladePublicRuntime = useCallback(async () => {
    try {
      const [pub, routesRes] = await Promise.all([
        coreApi.holePublicManifest(),
        coreApi.holePublicRoutes(),
      ]);
      const geladen = await ladeRuntimePluginBundles(pub.bundles);
      setPublicPlugins(geladen);
      setOeffentlicheRouten(routesRes.routes);
      return routesRes.routes;
    } catch {
      setPublicPlugins([]);
      setOeffentlicheRouten([]);
      return [];
    }
  }, []);

  const ladeSessionUndPlugins = useCallback(async () => {
    try {
      const me = await coreApi.me();
      setSession(me);
      setUngeleseneNotifications(me.ungeleseneNotifications);
      setLocale(me.user.preferredLocale);

      if (me.spaces.length === 0) {
        setScopeModus('user');
        setAktiveSpaceId(null);
      } else {
        setAktiveSpaceId((prev) => {
          if (prev && me.spaces.some((s) => s.id === prev)) return prev;
          const ersterAktiver = me.spaces.find((s) => s.status === 'ACTIVE');
          return ersterAktiver?.id ?? me.spaces[0]?.id ?? null;
        });
      }

      await ladeRuntimePlugins();
      return true;
    } catch {
      setSession(null);
      return false;
    }
  }, [ladeRuntimePlugins, setLocale]);

  // Initialer Boot
  useEffect(() => {
    let aktiv = true;
    (async () => {
      try {
        const status = await coreApi.holeBootstrapStatus();
        if (aktiv) setBootstrap(status);
      } catch {
        // Fallback auf Login
      }

      if (initialRoute.routeModus.art === 'share' || initialRoute.routeModus.art === 'guest') {
        await ladePublicRuntime();
        if (aktiv) setInitialisiert(true);
        return;
      }

      if (initialRoute.routeModus.art === 'invite') {
        if (aktiv) setInitialisiert(true);
        return;
      }

      if (initialRoute.routeModus.art === 'public-plugin') {
        const zielPfad = initialRoute.routeModus.path;
        const [routen] = await Promise.all([ladePublicRuntime(), ladeSessionUndPlugins()]);
        const treffer = routen.find((r) => passtOeffentlicheRoutePraefix(zielPfad, r.pathPrefix));
        if (!treffer && aktiv) {
          setRouteModus({ art: 'app' });
        }
        if (aktiv) setInitialisiert(true);
        return;
      }

      await ladeSessionUndPlugins();
      if (aktiv) setInitialisiert(true);
    })();
    return () => {
      aktiv = false;
    };
  }, [initialRoute.routeModus, ladePublicRuntime, ladeSessionUndPlugins]);

  const adminSpaces = useMemo(
    () =>
      (session?.spaces ?? [])
        .filter((s) => s.effectiveRole === 'SPACE_ADMIN')
        .sort((a, b) => a.name.localeCompare(b.name, 'de')),
    [session?.spaces]
  );

  const aktiverSpace = useMemo(() => {
    if (!session || scopeModus !== 'space') return null;
    const zielId = ansicht.spaceId ?? aktiveSpaceId;
    return (
      session.spaces.find((s) => s.id === zielId) ??
      session.spaces.find((s) => s.status === 'ACTIVE') ??
      session.spaces[0] ??
      null
    );
  }, [session, scopeModus, ansicht.spaceId, aktiveSpaceId]);

  const settingsZielSpace = useMemo(() => {
    if (adminSpaces.length === 0) return null;
    const kandidatId =
      (ansicht.bereich === 'space-settings' ? ansicht.spaceId : null) ??
      settingsSpaceId ??
      (aktiverSpace?.effectiveRole === 'SPACE_ADMIN' ? aktiverSpace.id : null);
    return adminSpaces.find((s) => s.id === kandidatId) ?? adminSpaces[0] ?? null;
  }, [adminSpaces, ansicht.bereich, ansicht.spaceId, settingsSpaceId, aktiverSpace]);

  const spaceBreadcrumbs = useMemo(
    () => baueSpaceBreadcrumbs(aktiverSpace, session?.spaces ?? []),
    [aktiverSpace, session?.spaces]
  );

  const activeScope = useMemo<ActiveScope>(() => {
    if (!session || scopeModus === 'user' || !aktiverSpace) {
      return { type: 'user', id: session?.user.uuid ?? '' };
    }
    return { type: 'space', id: aktiverSpace.id, spaceId: aktiverSpace.id };
  }, [session, scopeModus, aktiverSpace]);

  // Verfügbare Themes aus Bootstrap/Session zusammenführen
  const verfuegbareThemes = useMemo(() => {
    const quellen = (session?.pluginThemes ?? bootstrap?.pluginThemes ?? []).map((p) => ({
      pluginId: p.pluginId,
      pluginName: p.pluginName,
      pluginVersion: p.pluginVersion,
      themes: p.themes,
    }));
    return sammleVerfuegbareThemes(quellen);
  }, [session?.pluginThemes, bootstrap?.pluginThemes]);

  // Live-Vorschau beim Verlassen von Konto-/System-Einstellungen zurücksetzen
  useEffect(() => {
    if (ansicht.bereich !== 'account' && ansicht.bereich !== 'system-admin') {
      setPreviewThemeRef(null);
    }
  }, [ansicht.bereich]);

  // Aktives Theme + Space-Akzent auf :root anwenden
  useEffect(() => {
    const aufgeloest = loeseAktivesThemeAuf({
      previewThemeRef,
      userPreferredTheme: session?.user.preferredTheme,
      instanceDefaultTheme: session?.instanzTheme ?? bootstrap?.instanzTheme,
      verfuegbareThemes,
    });
    wendeThemeAufDokumentAn(aufgeloest, aktiverSpace?.accentColor);
  }, [
    previewThemeRef,
    session?.user.preferredTheme,
    session?.instanzTheme,
    bootstrap?.instanzTheme,
    verfuegbareThemes,
    aktiverSpace?.accentColor,
  ]);

  // Freigeschaltete Fach-Plugins im aktuellen Scope (inkl. Vorfahren-Space-Aktivierung)
  const aktiveScopePlugins = useMemo(() => {
    if (!session) return [];
    const userSet = new Set(session.scopeModules.user ?? []);
    const spaceAktivSet = new Set<PluginId>();
    if (aktiverSpace) {
      for (const crumb of spaceBreadcrumbs) {
        for (const pid of session.scopeModules.spaces[crumb.id] ?? []) {
          spaceAktivSet.add(pid);
        }
      }
    }

    return geladenePlugins.filter((plugin) => {
      const { scopes } = plugin.manifest.navigation;
      if (scopes.includes('global')) return true;
      if (activeScope.type === 'user') {
        return scopes.includes('user') && userSet.has(plugin.manifest.id);
      }
      return scopes.includes('space') && spaceAktivSet.has(plugin.manifest.id);
    });
  }, [session, activeScope.type, aktiverSpace, spaceBreadcrumbs, geladenePlugins]);

  // Generische Cross-Plugin-URI-Navigation (`sideline://<pluginSlug>/<entityType>/<id>`)
  const navigateToUri = useCallback(
    (uri: string): boolean => {
      const quelle = geladenePlugins.length > 0 ? geladenePlugins : publicPlugins;
      const aufgeloest = loeseSidelineUriAuf(
        uri,
        quelle.map((p) => ({
          pluginId: p.manifest.id,
          enabledGlobally: true,
          manifest: p.manifest,
        }))
      );
      if (!aufgeloest.ok) return false;
      navigiere(
        { art: 'app' },
        {
          bereich: 'modul',
          spaceId: activeScope.type === 'space' ? activeScope.id : null,
          pluginId: aufgeloest.pluginId,
          subRoute: aufgeloest.routeSegment,
        }
      );
      return true;
    },
    [geladenePlugins, publicPlugins, navigiere, activeScope]
  );

  const bauePluginLaufzeitKontext = useCallback(
    (plugin: SidelinePlugin, activeView: string): PluginLaufzeitKontext | null => {
      if (!session) return null;
      const nutztUserScope =
        activeScope.type === 'user' && plugin.manifest.navigation.scopes.includes('user');
      const nutztSpaceScope =
        activeScope.type === 'space' &&
        plugin.manifest.navigation.scopes.includes('space') &&
        Boolean(aktiverSpace);
      const apiBaseUrl = nutztUserScope
        ? `/api/v3/plugins/${encodeURIComponent(plugin.manifest.id)}/me`
        : nutztSpaceScope && aktiverSpace
          ? `/api/v3/plugins/${encodeURIComponent(plugin.manifest.id)}/spaces/${encodeURIComponent(aktiverSpace.id)}`
          : `/api/v3/plugins/${encodeURIComponent(plugin.manifest.id)}/system`;

      const lockInfo =
        aktiverSpace?.status === 'LOCKED'
          ? {
              ownerNode: aktiverSpace.lockOwnerNode ?? 'external-node',
              expiresAt: aktiverSpace.lockExpiresAt ?? null,
            }
          : null;

      const ctx: PluginLaufzeitKontext = {
        pluginId: plugin.manifest.id,
        activeScope,
        space: aktiverSpace,
        spaceBreadcrumbs,
        effectiveRole: aktiverSpace?.effectiveRole ?? null,
        isReadOnly: aktiverSpace?.status === 'ARCHIVED' || aktiverSpace?.status === 'LOCKED',
        lockInfo,
        user: session.user,
        userTags: aktiverSpace?.tags ?? [],
        memberSpaces: session.memberSpaces ?? [],
        activeView,
        navigateToView: (routeSegment) =>
          navigiere(
            { art: 'app' },
            {
              bereich: 'modul',
              spaceId: activeScope.type === 'space' ? activeScope.id : null,
              pluginId: plugin.manifest.id,
              subRoute: routeSegment,
            }
          ),
        navigateToUri,
        renderEntitySlots: (options: RenderEntitySlotsOptions) => {
          const meta = options.entityMeta ?? {};
          const uriLetztesSegment = options.entityUri
            .split('/')
            .filter(Boolean)
            .pop();
          const resolvedEntityId =
            (typeof options.entityId === 'string' && options.entityId.trim()) ||
            (typeof meta.entityId === 'string' && meta.entityId.trim()) ||
            (typeof meta.eventId === 'string' && meta.eventId.trim()) ||
            (typeof meta.id === 'string' && meta.id.trim()) ||
            uriLetztesSegment ||
            undefined;
          const resolvedEntityTitle =
            (typeof options.entityTitle === 'string' && options.entityTitle.trim()) ||
            (typeof meta.entityTitle === 'string' && meta.entityTitle.trim()) ||
            (typeof meta.title === 'string' && meta.title.trim()) ||
            undefined;
          const rawSpaceId =
            options.spaceId !== undefined
              ? options.spaceId
              : typeof meta.spaceId === 'string'
                ? meta.spaceId
                : null;
          const resolvedSpaceObj =
            rawSpaceId
              ? session.spaces.find((s) => s.id === rawSpaceId) ?? aktiverSpace
              : aktiverSpace;
          const resolvedSpaceId = resolvedSpaceObj?.id ?? null;

          // Kandidaten-Plugins für den Ziel-Scope bestimmen (auch wenn ein Space-Event in /me geöffnet wird)
          const zielSpacePlugins = (() => {
            if (!resolvedSpaceObj || (activeScope.type === 'space' && resolvedSpaceObj.id === aktiverSpace?.id)) {
              return aktiveScopePlugins;
            }
            const zielCrumbs = baueSpaceBreadcrumbs(resolvedSpaceObj, session.spaces);
            const aktivSet = new Set<PluginId>();
            for (const crumb of zielCrumbs) {
              for (const pid of session.scopeModules.spaces[crumb.id] ?? []) {
                aktivSet.add(pid);
              }
            }
            const userSet = new Set(session.scopeModules.user ?? []);
            return geladenePlugins.filter((k) => {
              const { scopes } = k.manifest.navigation;
              if (scopes.includes('global')) return true;
              if (scopes.includes('space') && aktivSet.has(k.manifest.id)) return true;
              if (scopes.includes('user') && userSet.has(k.manifest.id)) return true;
              return false;
            });
          })();

          const treffer: Array<{
            slotPlugin: SidelinePlugin;
            slotId: string;
            label: string;
            order: number;
            effectiveRegion: PluginEntitySlotRegion;
          }> = [];
          for (const kandidat of zielSpacePlugins) {
            if (!kandidat.EntitySlot) continue;
            if (!kandidat.manifest.permissions.includes('ui:entity-slot')) continue;
            for (const slot of kandidat.manifest.entitySlots ?? []) {
              if (slot.targetEntityType !== options.entityType) continue;
              const effectiveRegion: PluginEntitySlotRegion =
                slot.region ?? (slot.placement === 'tab' ? 'tab' : 'panel');
              if (options.region && options.region !== 'all' && effectiveRegion !== options.region) {
                continue;
              }
              if (
                options.placement &&
                options.placement !== 'all' &&
                slot.placement !== options.placement
              ) {
                continue;
              }
              treffer.push({
                slotPlugin: kandidat,
                slotId: slot.id,
                label: slot.label,
                order: slot.order ?? 100,
                effectiveRegion,
              });
            }
          }
          if (treffer.length === 0) return null;
          treffer.sort((a, b) => a.order - b.order);

          const mergedEntityMeta: Record<string, unknown> = {
            ...meta,
            ...(resolvedEntityId && meta.entityId === undefined ? { entityId: resolvedEntityId } : {}),
            ...(resolvedEntityTitle && meta.title === undefined ? { title: resolvedEntityTitle } : {}),
            ...(resolvedSpaceId && meta.spaceId === undefined ? { spaceId: resolvedSpaceId } : {}),
          };

          const renderSlotEintrag = (eintrag: (typeof treffer)[number]): ReactNode => {
            const { slotPlugin, slotId, label } = eintrag;
            const SlotComp = slotPlugin.EntitySlot;
            if (!SlotComp) return null;
            const slotScopes = slotPlugin.manifest.navigation.scopes;
            const nutzeSlotSpace = Boolean(resolvedSpaceObj && slotScopes.includes('space'));
            const slotZielSpaceId = nutzeSlotSpace && resolvedSpaceObj ? resolvedSpaceObj.id : null;
            const slotBaseUrl = nutzeSlotSpace && resolvedSpaceObj
              ? `/api/v3/plugins/${encodeURIComponent(slotPlugin.manifest.id)}/spaces/${encodeURIComponent(resolvedSpaceObj.id)}`
              : slotScopes.includes('user')
                ? `/api/v3/plugins/${encodeURIComponent(slotPlugin.manifest.id)}/me`
                : `/api/v3/plugins/${encodeURIComponent(slotPlugin.manifest.id)}/system`;
            const slotScope: ActiveScope = nutzeSlotSpace && resolvedSpaceObj
              ? { type: 'space', id: resolvedSpaceObj.id }
              : { type: 'user', id: session.user.uuid };
            const slotLockInfo =
              nutzeSlotSpace && resolvedSpaceObj?.status === 'LOCKED'
                ? {
                    ownerNode: resolvedSpaceObj.lockOwnerNode ?? 'external-node',
                    expiresAt: resolvedSpaceObj.lockExpiresAt ?? null,
                  }
                : null;
            const slotCtx: PluginLaufzeitKontext = {
              ...ctx,
              pluginId: slotPlugin.manifest.id,
              activeScope: slotScope,
              space: nutzeSlotSpace ? resolvedSpaceObj : null,
              spaceBreadcrumbs: nutzeSlotSpace
                ? baueSpaceBreadcrumbs(resolvedSpaceObj, session.spaces)
                : [],
              effectiveRole: nutzeSlotSpace ? resolvedSpaceObj?.effectiveRole ?? null : null,
              isReadOnly: nutzeSlotSpace
                ? resolvedSpaceObj?.status === 'ARCHIVED' || resolvedSpaceObj?.status === 'LOCKED'
                : false,
              lockInfo: slotLockInfo,
              userTags: nutzeSlotSpace ? resolvedSpaceObj?.tags ?? [] : [],
              navigateToView: (routeSegment) =>
                navigiere(
                  { art: 'app' },
                  {
                    bereich: 'modul',
                    spaceId: slotZielSpaceId,
                    pluginId: slotPlugin.manifest.id,
                    subRoute: routeSegment,
                  }
                ),
              apiBaseUrl: slotBaseUrl,
              apiFetch: bauePluginApiFetch(slotBaseUrl),
            };
            return (
              <EntitySlotErrorBoundary
                key={`${slotPlugin.manifest.id}:${slotId}`}
                slotTitle={label}
              >
                <SlotComp
                  slotId={slotId}
                  entityType={options.entityType}
                  entityUri={options.entityUri}
                  entityId={resolvedEntityId}
                  entityTitle={resolvedEntityTitle}
                  spaceId={resolvedSpaceId}
                  entityMeta={mergedEntityMeta}
                  ctx={slotCtx}
                />
              </EntitySlotErrorBoundary>
            );
          };

          const alleTabs =
            options.region === 'tab' ||
            (treffer.length > 1 && treffer.every((t) => t.effectiveRegion === 'tab'));
          if (alleTabs) {
            return (
              <EntitySlotsTabBar
                tabs={treffer.map((t) => ({
                  key: `${t.slotPlugin.manifest.id}:${t.slotId}`,
                  label: t.label,
                  content: renderSlotEintrag(t),
                }))}
              />
            );
          }

          if (options.region === 'badge' || options.region === 'header-action') {
            return (
              <div className="flex flex-wrap items-center gap-2">
                {treffer.map((t) => renderSlotEintrag(t))}
              </div>
            );
          }

          return <div className="space-y-3">{treffer.map((t) => renderSlotEintrag(t))}</div>;
        },
        openEntityPicker: (options: OpenEntityPickerOptions) => {
          setEntityPickerRequest(options);
        },
        renderEntity: (options: RenderEntityOptions) => {
          const zielSpace = options.spaceId
            ? session.spaces.find((s) => s.id === options.spaceId) ?? aktiverSpace
            : aktiverSpace;
          const renderScopeType = zielSpace ? 'space' : 'user';
          const renderScopeId = zielSpace ? zielSpace.id : session.user.uuid;
          const parsedUri = parseSidelineUri(options.uri);
          const zielPlugin = parsedUri
            ? geladenePlugins.find((p) => p.manifest.id === parsedUri.pluginSlug) ?? null
            : null;
          const zielBaseUrl = zielPlugin
            ? zielSpace && zielPlugin.manifest.navigation.scopes.includes('space')
              ? `/api/v3/plugins/${encodeURIComponent(zielPlugin.manifest.id)}/spaces/${encodeURIComponent(zielSpace.id)}`
              : zielPlugin.manifest.navigation.scopes.includes('user')
                ? `/api/v3/plugins/${encodeURIComponent(zielPlugin.manifest.id)}/me`
                : `/api/v3/plugins/${encodeURIComponent(zielPlugin.manifest.id)}/system`
            : apiBaseUrl;
          const zielCtx: PluginLaufzeitKontext | null = zielPlugin
            ? {
                ...ctx,
                pluginId: zielPlugin.manifest.id,
                activeScope: zielSpace
                  ? { type: 'space', id: zielSpace.id }
                  : { type: 'user', id: session.user.uuid },
                space: zielSpace,
                apiBaseUrl: zielBaseUrl,
                apiFetch: bauePluginApiFetch(zielBaseUrl),
                navigateToView: (routeSegment) =>
                  navigiere(
                    { art: 'app' },
                    {
                      bereich: 'modul',
                      spaceId: zielSpace?.id ?? null,
                      pluginId: zielPlugin.manifest.id,
                      subRoute: routeSegment,
                    }
                  ),
              }
            : null;

          return (
            <EntityRenderer
              uri={options.uri}
              mode={options.mode ?? 'card'}
              scopeType={renderScopeType}
              scopeId={renderScopeId}
              config={options.config}
              liveSession={options.liveSession}
              plugin={zielPlugin}
              pluginCtx={zielCtx}
              onOpenUri={(u) => {
                navigateToUri(u);
              }}
              onOpenPlugin={(pid, seg) =>
                navigiere(
                  { art: 'app' },
                  {
                    bereich: 'modul',
                    spaceId: zielSpace?.id ?? null,
                    pluginId: pid,
                    subRoute: seg ?? '',
                  }
                )
              }
              onRemove={options.onRemove}
            />
          );
        },
        renderEntityAttachments: (options: RenderEntityAttachmentsOptions) => {
          const zielSpace = options.spaceId
            ? session.spaces.find((s) => s.id === options.spaceId) ?? aktiverSpace
            : aktiverSpace;
          const attachScopeType = zielSpace ? 'space' : 'user';
          const attachScopeId = zielSpace ? zielSpace.id : session.user.uuid;
          const pluginsMap = new Map(geladenePlugins.map((p) => [p.manifest.id, p]));
          const readOnlyZiel = zielSpace
            ? zielSpace.status === 'ARCHIVED' ||
              zielSpace.status === 'LOCKED' ||
              zielSpace.effectiveRole === 'GUEST'
            : false;

          return (
            <EntityAttachmentsSection
              sourceUri={options.sourceUri}
              scopeType={attachScopeType}
              scopeId={attachScopeId}
              relation={options.relation ?? 'attachment'}
              defaultDisplayMode={options.defaultDisplayMode ?? 'card'}
              allowedKinds={options.allowedKinds ?? ['item']}
              allowedTypes={options.allowedTypes}
              editable={options.editable ?? true}
              isReadOnly={readOnlyZiel}
              title={options.title}
              addButtonLabel={options.addButtonLabel}
              emptyText={options.emptyText}
              pluginsById={pluginsMap}
              getPluginCtx={(pid) => {
                const p = pluginsMap.get(pid);
                if (!p) return null;
                const pBase =
                  zielSpace && p.manifest.navigation.scopes.includes('space')
                    ? `/api/v3/plugins/${encodeURIComponent(pid)}/spaces/${encodeURIComponent(zielSpace.id)}`
                    : p.manifest.navigation.scopes.includes('user')
                      ? `/api/v3/plugins/${encodeURIComponent(pid)}/me`
                      : `/api/v3/plugins/${encodeURIComponent(pid)}/system`;
                return {
                  ...ctx,
                  pluginId: pid,
                  activeScope: zielSpace
                    ? { type: 'space', id: zielSpace.id }
                    : { type: 'user', id: session.user.uuid },
                  space: zielSpace,
                  apiBaseUrl: pBase,
                  apiFetch: bauePluginApiFetch(pBase),
                  navigateToView: (routeSegment) =>
                    navigiere(
                      { art: 'app' },
                      {
                        bereich: 'modul',
                        spaceId: zielSpace?.id ?? null,
                        pluginId: pid,
                        subRoute: routeSegment,
                      }
                    ),
                };
              }}
              openEntityPicker={(pickerOpts) => setEntityPickerRequest(pickerOpts)}
              onOpenUri={(u) => {
                navigateToUri(u);
              }}
              onOpenPlugin={(pid, seg) =>
                navigiere(
                  { art: 'app' },
                  {
                    bereich: 'modul',
                    spaceId: zielSpace?.id ?? null,
                    pluginId: pid,
                    subRoute: seg ?? '',
                  }
                )
              }
            />
          );
        },
        locale,
        apiBaseUrl,
        apiFetch: bauePluginApiFetch(apiBaseUrl),
      };

      return ctx;
    },
    [
      session,
      activeScope,
      aktiverSpace,
      spaceBreadcrumbs,
      aktiveScopePlugins,
      geladenePlugins,
      locale,
      navigiere,
      navigateToUri,
    ]
  );

  const geladenePluginsById = useMemo(
    () => new Map(geladenePlugins.map((p) => [p.manifest.id, p])),
    [geladenePlugins]
  );

  // Start-Hub home:widget-Karten sammeln
  const hubHomeWidgets = useMemo<HubHomeWidgetEintrag[]>(() => {
    if (!session) return [];
    const liste: HubHomeWidgetEintrag[] = [];
    for (const plugin of aktiveScopePlugins) {
      if (!plugin.HomeWidget) continue;
      if (!plugin.manifest.permissions.includes('ui:home-widget')) continue;
      for (const widget of plugin.manifest.widgets ?? []) {
        const zielScopes = widget.scopes?.length ? widget.scopes : ['user', 'space'];
        if (!zielScopes.includes(activeScope.type)) continue;
        const ctx = bauePluginLaufzeitKontext(plugin, '');
        if (!ctx) continue;
        liste.push({ plugin, widget, ctx });
      }
    }
    liste.sort((a, b) => (a.widget.order ?? 100) - (b.widget.order ?? 100));
    return liste;
  }, [session, aktiveScopePlugins, activeScope.type, bauePluginLaufzeitKontext]);

  // Aktive Plugin-IDs des für Space-Settings gewählten Spaces (inkl. Vorfahren)
  const settingsSpaceAktiveIds = useMemo(() => {
    if (!session || !settingsZielSpace) return new Set<PluginId>();
    const crumbs = baueSpaceBreadcrumbs(settingsZielSpace, session.spaces);
    const set = new Set<PluginId>();
    for (const c of crumbs) {
      for (const pid of session.scopeModules.spaces[c.id] ?? []) {
        set.add(pid);
      }
    }
    return set;
  }, [session, settingsZielSpace]);

  // Settings-Panels aus allen geladenen Plugins nach Ziel (account / space / system)
  const panelsFuerZiel = useCallback(
    (ziel: SettingsPanelZiel): RegistriertesSettingsPanel[] => {
      const liste: RegistriertesSettingsPanel[] = [];
      for (const plugin of geladenePlugins) {
        if (!plugin.SettingsPanel) continue;
        if (
          ziel === 'space' &&
          plugin.manifest.navigation.surface === 'app' &&
          !settingsSpaceAktiveIds.has(plugin.manifest.id)
        ) {
          continue;
        }
        for (const def of plugin.manifest.navigation.settingsPanels ?? []) {
          if (def.target !== ziel) continue;
          if (
            ziel === 'space' &&
            def.requiredRoles?.length &&
            (!settingsZielSpace || !def.requiredRoles.includes(settingsZielSpace.effectiveRole))
          ) {
            continue;
          }
          liste.push({ plugin, def });
        }
      }
      return liste;
    },
    [geladenePlugins, settingsSpaceAktiveIds, settingsZielSpace]
  );

  // Adaptiver Fallback: Wenn ein aktives Plugin mit `core:org-manage` (z. B. SidelineOS-org-admin)
  // eigene Space-Settings-Panels liefert, übernimmt es die Space-Verwaltung ohne Core-Redundanz.
  const orgAdminSpacePanels = useMemo(
    () =>
      panelsFuerZiel('space').filter((p) =>
        p.plugin.manifest.permissions.includes('core:org-manage')
      ),
    [panelsFuerZiel]
  );
  const hatOrgAdminSpacePanels = orgAdminSpacePanels.length > 0;
  const standardSpaceSettingsRoute = orgAdminSpacePanels[0]?.def.routeSegment ?? 'overview';

  // 3-teilige Settings-Seitenleiste (Mein Account / Space-Einstellungen / System)
  const settingsSidebarKonfig = useMemo<SettingsSidebarKonfig>(() => {
    const accountPanels = panelsFuerZiel('account');
    const accountGruppen: SidebarNavGruppe[] = [
      {
        id: 'core-account',
        label: 'Konto',
        items: [
          { id: 'profile', label: 'Profil & Darstellung', routeSegment: 'profile' },
          { id: 'security', label: 'Passwort & Sicherheit', routeSegment: 'security' },
          ...accountPanels.map((p) => ({
            id: p.def.id,
            label: p.def.label,
            routeSegment: p.def.routeSegment,
          })),
        ],
      },
    ];

    const spacePanels = panelsFuerZiel('space');
    const spaceGruppenMap = new Map<string, SidebarNavGruppe>();
    if (!hatOrgAdminSpacePanels) {
      spaceGruppenMap.set('Space', {
        id: 'space-core',
        label: 'Space',
        items: [{ id: 'overview', label: 'Allgemein & Bereiche', routeSegment: 'overview' }],
      });
    }
    for (const p of spacePanels) {
      const gruppe = spaceGruppenMap.get(p.def.group) ?? {
        id: `space-${p.def.group}`,
        label: p.def.group,
        items: [],
      };
      gruppe.items.push({
        id: p.def.id,
        label: p.def.label,
        routeSegment: p.def.routeSegment,
      });
      spaceGruppenMap.set(p.def.group, gruppe);
    }

    const systemPanels = panelsFuerZiel('system');
    const systemGruppenMap = new Map<string, SidebarNavGruppe>();
    systemGruppenMap.set('System', {
      id: 'system-core',
      label: 'System',
      items: [{ id: 'recovery', label: 'Status & Archive', routeSegment: 'recovery' }],
    });
    for (const p of systemPanels) {
      const gruppe = systemGruppenMap.get(p.def.group) ?? {
        id: `sys-${p.def.group}`,
        label: p.def.group,
        items: [],
      };
      gruppe.items.push({
        id: p.def.id,
        label: p.def.label,
        routeSegment: p.def.routeSegment,
      });
      systemGruppenMap.set(p.def.group, gruppe);
    }

    return {
      accountGruppen,
      spaceGruppen: Array.from(spaceGruppenMap.values()),
      systemGruppen: Array.from(systemGruppenMap.values()),
      adminSpaces,
      ausgewaehlterSettingsSpace: settingsZielSpace,
    };
  }, [panelsFuerZiel, hatOrgAdminSpacePanels, adminSpaces, settingsZielSpace]);

  const aktivesModulPlugin = useMemo(
    () =>
      ansicht.bereich === 'modul' && ansicht.pluginId
        ? aktiveScopePlugins.find((p) => p.manifest.id === ansicht.pluginId) ?? null
        : null,
    [ansicht, aktiveScopePlugins]
  );

  // Unteransichten des aktuell aktiven Fachmoduls (Zone 2B + Inline-Tabs bei eingeklappter Sidebar)
  const aktivesModulGruppen = useMemo<SidebarNavGruppe[]>(() => {
    if (ansicht.bereich !== 'modul' || !aktivesModulPlugin) return [];
    return (aktivesModulPlugin.manifest.navigation.sidebarGroups ?? [])
      .slice(0, 3)
      .map((g) => ({
        id: g.id,
        label: g.label,
        items: g.items
          .filter((item) => {
            if (
              item.requiredRoles?.length &&
              (!aktiverSpace || !item.requiredRoles.includes(aktiverSpace.effectiveRole))
            ) {
              return false;
            }
            return true;
          })
          .map((item) => ({
            id: item.id,
            label: item.label,
            routeSegment: item.routeSegment,
          })),
      }))
      .filter((g) => g.items.length > 0);
  }, [ansicht.bereich, aktivesModulPlugin, aktiverSpace]);

  const aktivesSegment = useMemo(() => {
    if (ansicht.bereich === 'account') return ansicht.subRoute || 'profile';
    if (ansicht.bereich === 'space-settings') {
      if (hatOrgAdminSpacePanels && (!ansicht.subRoute || ansicht.subRoute === 'overview')) {
        return standardSpaceSettingsRoute;
      }
      return ansicht.subRoute || standardSpaceSettingsRoute;
    }
    if (ansicht.bereich === 'system-admin') return ansicht.subRoute || 'recovery';
    if (ansicht.bereich === 'modul') {
      return ansicht.subRoute || aktivesModulGruppen[0]?.items[0]?.routeSegment || '';
    }
    return '';
  }, [ansicht, aktivesModulGruppen, hatOrgAdminSpacePanels, standardSpaceSettingsRoute]);

  const pluginSidebarHintCollapsed =
    ansicht.bereich === 'modul' && aktivesModulPlugin
      ? ermittlePluginSidebarHint(aktivesModulPlugin.manifest.navigation)
      : false;
  const aktiveHintPluginId =
    ansicht.bereich === 'modul' ? aktivesModulPlugin?.manifest.id ?? null : null;

  useEffect(() => {
    setSidebarEingeklappt(
      ermittleEffektivenSidebarZustand({
        pluginId: aktiveHintPluginId,
        pluginDefaultCollapsed: pluginSidebarHintCollapsed,
      })
    );
  }, [aktiveHintPluginId, pluginSidebarHintCollapsed]);

  const handleSidebarToggle = useCallback(() => {
    setSidebarEingeklappt((bisher) => {
      const naechster = !bisher;
      speichereSidebarZustand({
        eingeklappt: naechster,
        pluginId: aktiveHintPluginId,
        pluginDefaultCollapsed: pluginSidebarHintCollapsed,
      });
      return naechster;
    });
  }, [aktiveHintPluginId, pluginSidebarHintCollapsed]);

  // Globale Tastenkürzel: Cmd/Ctrl+K (Suche) & Cmd/Ctrl+B (Seitenleiste)
  useEffect(() => {
    if (!session) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();

      if (key === 'k') {
        e.preventDefault();
        setCommandPaletteOffen((v) => !v);
        return;
      }

      if (key === 'b') {
        const ziel = e.target as HTMLElement | null;
        if (
          ziel &&
          (ziel.tagName === 'INPUT' ||
            ziel.tagName === 'TEXTAREA' ||
            ziel.tagName === 'SELECT' ||
            ziel.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
          setSidebarMobilOffen((v) => !v);
        } else {
          handleSidebarToggle();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session, handleSidebarToggle]);

  const handleBereichWechseln = (
    bereich: CoreBereich,
    subRoute?: string,
    expliziteSpaceId?: string | null
  ) => {
    const ersetzeOverview =
      bereich === 'space-settings' && hatOrgAdminSpacePanels && subRoute === 'overview';
    const standardSubRoute =
      subRoute && !ersetzeOverview
        ? subRoute
        : bereich === 'account'
          ? 'profile'
          : bereich === 'space-settings'
            ? standardSpaceSettingsRoute
            : bereich === 'system-admin'
              ? 'recovery'
              : '';

    const spaceId =
      bereich === 'space-settings'
        ? expliziteSpaceId ?? settingsZielSpace?.id ?? aktiverSpace?.id ?? null
        : bereich === 'space-hub' || bereich === 'space-members'
          ? expliziteSpaceId ?? aktiverSpace?.id ?? null
          : null;

    navigiere({ art: 'app' }, { bereich, spaceId, pluginId: null, subRoute: standardSubRoute });
  };

  const handleModulOeffnen = (
    pluginId: PluginId,
    subRoute?: string,
    expliziteSpaceId?: string | null
  ) => {
    const plugin =
      aktiveScopePlugins.find((p) => p.manifest.id === pluginId) ??
      geladenePlugins.find((p) => p.manifest.id === pluginId);
    const ersteRoute =
      subRoute !== undefined
        ? subRoute
        : plugin?.manifest.navigation.sidebarGroups?.[0]?.items[0]?.routeSegment ?? '';
    const zielSpaceId =
      expliziteSpaceId !== undefined
        ? expliziteSpaceId
        : activeScope.type === 'space'
          ? activeScope.id
          : null;

    navigiere(
      { art: 'app' },
      {
        bereich: 'modul',
        spaceId: zielSpaceId,
        pluginId,
        subRoute: ersteRoute,
      }
    );
  };

  const handleSidebarSegmentWaehlen = (routeSegment: string) => {
    navigiere({ art: 'app' }, { ...ansicht, subRoute: routeSegment });
  };

  const handleNeuerSpaceOeffnen = (parentSpaceId?: string | null) => {
    setWizardParentSpaceId(parentSpaceId ?? null);
    navigiere({ art: 'app' }, { bereich: 'space-new', spaceId: null, pluginId: null, subRoute: '' });
  };

  const handleLogin = async (kennung: string, passwort: string) => {
    try {
      const res = await coreApi.login(kennung, passwort);
      setzeBearerToken(res.token);
      await ladeSessionUndPlugins();
      const ziel: AppAnsichtZiel =
        routeModus.art === 'login' || routeModus.art === 'register'
          ? { bereich: 'me-hub', spaceId: null, pluginId: null, subRoute: '' }
          : ansicht;
      navigiere({ art: 'app' }, ziel, true);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        fehler: err instanceof CoreApiError ? err.message : 'Anmeldung fehlgeschlagen.',
      };
    }
  };

  const handleRegistrieren = async (daten: {
    benutzername: string;
    vollerName: string;
    email: string;
    passwort: string;
  }) => {
    try {
      const res = await coreApi.registriere(daten);
      setzeBearerToken(res.token);
      setScopeModus('user');
      await ladeSessionUndPlugins();
      navigiere(
        { art: 'app' },
        { bereich: 'me-hub', spaceId: null, pluginId: null, subRoute: '' },
        true
      );
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        fehler: err instanceof CoreApiError ? err.message : 'Registrierung fehlgeschlagen.',
      };
    }
  };

  const handlePasswortReset = async (token: string, neuesPasswort: string) => {
    try {
      await coreApi.loesePasswortResetEin(token, neuesPasswort);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        fehler: err instanceof CoreApiError ? err.message : 'Passwort-Reset fehlgeschlagen.',
      };
    }
  };

  const handleErstAdmin = async (daten: {
    benutzername: string;
    vollerName: string;
    email: string;
    passwort: string;
  }) => {
    try {
      const res = await coreApi.erstelleErstAdmin(daten);
      setzeBearerToken(res.token);
      setBootstrap((b) => (b ? { ...b, ersteinrichtungOffen: false } : b));
      await ladeSessionUndPlugins();
      navigiere(
        { art: 'app' },
        { bereich: 'system-admin', spaceId: null, pluginId: null, subRoute: 'recovery' },
        true
      );
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        fehler: err instanceof CoreApiError ? err.message : 'Ersteinrichtung fehlgeschlagen.',
      };
    }
  };

  const handleLogout = async () => {
    try {
      await coreApi.logout();
    } catch {
      // Session lokal beenden
    }
    setzeBearerToken(null);
    setSession(null);
    setGeladenePlugins([]);
    navigiere(
      { art: 'login' },
      { bereich: 'me-hub', spaceId: null, pluginId: null, subRoute: '' },
      true
    );
  };

  const handlePersoenlichesModulUmschalten = async (pluginId: PluginId, enabled: boolean) => {
    const res = await coreApi.setzePersoenlichesModulAktiv(pluginId, enabled);
    setSession((prev) =>
      prev
        ? {
            ...prev,
            scopeModules: {
              ...prev.scopeModules,
              user: res.userModules,
            },
          }
        : prev
    );
  };

  const ladeNotifications = async () => {
    try {
      const res = await coreApi.listeNotifications(25);
      setNotifications(res.notifications);
      setUngeleseneNotifications(res.ungelesen);
    } catch {
      // Ignorieren
    }
  };

  const handleNotificationKlick = async (n: NotificationEintrag) => {
    if (!n.readAt) {
      try {
        const res = await coreApi.markiereNotificationGelesen(n.id);
        setUngeleseneNotifications(res.ungelesen);
        setNotifications((prev) =>
          prev.map((item) =>
            item.id === n.id ? { ...item, readAt: new Date().toISOString() } : item
          )
        );
      } catch {
        // Ignorieren
      }
    }
    if (n.linkPath) {
      if (n.linkPath.startsWith('sideline://')) {
        navigateToUri(n.linkPath);
        return;
      }
      const geparst = parseBrowserPfad(n.linkPath);
      navigiere(geparst.routeModus, geparst.ansicht);
    }
  };

  const handleAlleGelesen = async () => {
    try {
      await coreApi.markiereAlleNotificationsGelesen();
      setUngeleseneNotifications(0);
      setNotifications((prev) =>
        prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() }))
      );
    } catch {
      // Ignorieren
    }
  };

  if (!initialisiert) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-sl-canvas text-xs text-sl-muted">
        SidelineOS wird geladen…
      </div>
    );
  }

  // Öffentlicher Share-Link (/share/:token)
  if (routeModus.art === 'share') {
    const sharePlugin = publicPlugins.find((p) => Boolean(p.OeffentlicheAnsicht));
    const PublicComp = sharePlugin?.OeffentlicheAnsicht;
    return PublicComp ? (
      <PublicComp token={routeModus.token} locale={locale} />
    ) : (
      <div className="flex min-h-screen items-center justify-center bg-sl-canvas px-4 text-xs text-sl-muted">
        Für diesen Freigabelink ist kein öffentlicher Bereich aktiv.
      </div>
    );
  }

  // Token-Gast-Route (/guest/:pluginId/:token/*) — ablenkungsfreie Gast-Shell
  if (routeModus.art === 'guest') {
    const guestPlugin =
      publicPlugins.find((p) => p.manifest.id === routeModus.pluginId) ??
      geladenePlugins.find((p) => p.manifest.id === routeModus.pluginId);
    const GuestComp = guestPlugin?.GuestAnsicht;
    return (
      <div className="sl-canvas-stage flex min-h-screen flex-col">
        <header className="sl-topbar border-b border-sl-border">
          <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
            <span className="font-display text-base font-bold tracking-tight text-sl-heading">
              <BrandWortmarke />
            </span>
            <span className="text-xs text-sl-subtle">Gastzugang</span>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6">
          {GuestComp && guestPlugin ? (
            <GuestComp
              pluginId={guestPlugin.manifest.id}
              token={routeModus.token}
              subPath={routeModus.subPath}
              locale={locale}
              guestApiFetch={bauePluginApiFetch(
                `/api/v3/guest/plugins/${encodeURIComponent(guestPlugin.manifest.id)}/${encodeURIComponent(routeModus.token)}`
              )}
            />
          ) : (
            <div className="sl-panel mx-auto max-w-md py-10 text-center text-xs text-sl-muted">
              Dieser Gast-Link ist nicht mehr gültig oder der zugehörige Bereich ist nicht aktiv.
            </div>
          )}
        </main>
      </div>
    );
  }

  // Öffentliche Plugin-Route (z. B. /u/:username mit `public:routes`)
  if (routeModus.art === 'public-plugin') {
    const passendeRoute = oeffentlicheRouten.find((r) =>
      passtOeffentlicheRoutePraefix(routeModus.path, r.pathPrefix)
    );
    const zielPlugin = passendeRoute
      ? publicPlugins.find((p) => p.manifest.id === passendeRoute.pluginId) ??
        geladenePlugins.find((p) => p.manifest.id === passendeRoute.pluginId)
      : null;

    if (passendeRoute && zielPlugin?.OeffentlicheRouteAnsicht) {
      const PublicRouteComp = zielPlugin.OeffentlicheRouteAnsicht;
      const tabQuellen = publicPlugins.length > 0 ? publicPlugins : geladenePlugins;
      const registeredProfileTabs: PluginPublicRouteProps['registeredProfileTabs'] = [];
      for (const p of tabQuellen) {
        if (!p.ProfileTab || !p.manifest.permissions.includes('ui:profile-tab')) continue;
        for (const tab of p.manifest.profileTabs ?? []) {
          registeredProfileTabs.push({
            pluginId: p.manifest.id,
            tab,
            component: p.ProfileTab,
          });
        }
      }
      registeredProfileTabs.sort((a, b) => (a.tab.order ?? 100) - (b.tab.order ?? 100));

      const publicBaseUrl = `/api/v3/public/plugins/${encodeURIComponent(zielPlugin.manifest.id)}`;
      return (
        <PublicRouteComp
          pluginId={zielPlugin.manifest.id}
          path={routeModus.path}
          locale={locale}
          viewer={session?.user ?? null}
          publicApiFetch={bauePluginApiFetch(publicBaseUrl)}
          navigate={(zielPfad) => {
            const geparst = parseBrowserPfad(zielPfad);
            navigiere(geparst.routeModus, geparst.ansicht);
          }}
          registeredProfileTabs={registeredProfileTabs}
        />
      );
    }
  }

  // Öffentliche Einladung (/invite/:token)
  if (routeModus.art === 'invite') {
    return (
      <InviteAcceptView
        token={routeModus.token}
        onErfolgreichBeigetreten={async (token) => {
          setzeBearerToken(token);
          await ladeSessionUndPlugins();
          navigiere(
            { art: 'app' },
            { bereich: 'me-hub', spaceId: null, pluginId: null, subRoute: '' },
            true
          );
        }}
        onZurAnmeldung={() => navigiere({ art: 'login' }, undefined, true)}
      />
    );
  }

  // Nicht authentifiziert -> Login / Registrierung / Ersteinrichtung
  if (!session) {
    return (
      <LoginView
        ersteinrichtungOffen={Boolean(bootstrap?.ersteinrichtungOffen)}
        initialModus={routeModus.art === 'register' ? 'register' : 'login'}
        registrationMode={bootstrap?.registrationMode ?? 'invite_only'}
        maintenance={bootstrap?.maintenance ?? null}
        onModusGeaendert={(m) =>
          navigiere(m === 'register' ? { art: 'register' } : { art: 'login' }, undefined, true)
        }
        onAnmelden={handleLogin}
        onRegistrieren={handleRegistrieren}
        onPasswortReset={handlePasswortReset}
        onErstAdminErstellen={handleErstAdmin}
      />
    );
  }

  // Aktiver Wartungsmodus sperrt reguläre Nutzer (Sysadmins arbeiten weiter)
  if (session.maintenance?.aktiv && !session.user.istSysadmin) {
    return (
      <div className="sl-canvas-stage flex min-h-screen flex-col items-center justify-center px-4 py-10">
        <div className="sl-panel w-full max-w-md space-y-4 text-center">
          <div className="font-display text-lg font-bold text-sl-heading">
            <BrandWortmarke />
          </div>
          <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-sl-md border border-sl-warning/50 bg-sl-warning/10 text-sl-warning-text">
            <Wrench className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-base font-semibold text-sl-heading">Wartungsmodus aktiv</h1>
          <p className="text-xs leading-relaxed text-sl-muted">
            {session.maintenance.nachricht ||
              'Das System wird derzeit gewartet oder aktualisiert. Bitte versuche es in wenigen Minuten erneut.'}
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => void ladeSessionUndPlugins()}
              className="sl-btn-primary text-xs"
            >
              Erneut prüfen
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="sl-btn-secondary text-xs"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Abmelden</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const darfSpaceAdmin = scopeModus === 'space' && aktiverSpace?.effectiveRole === 'SPACE_ADMIN';

  const wechsleZuMeinBereich = () => {
    setScopeModus('user');
    navigiere({ art: 'app' }, { bereich: 'me-hub', spaceId: null, pluginId: null, subRoute: '' });
  };

  const wechsleZuSpace = (spaceId: string) => {
    setScopeModus('space');
    setAktiveSpaceId(spaceId);
    setZuletztBesuchteSpaceIds(speichereBesuchtenSpaceId(spaceId));
    navigiere({ art: 'app' }, { bereich: 'space-hub', spaceId, pluginId: null, subRoute: '' });
  };

  const renderSettingsPluginPanel = (ziel: SettingsPanelZiel) => {
    const effektiveSubRoute =
      ziel === 'space' &&
      hatOrgAdminSpacePanels &&
      (!ansicht.subRoute || ansicht.subRoute === 'overview')
        ? standardSpaceSettingsRoute
        : ansicht.subRoute;
    const treffer = panelsFuerZiel(ziel).find((p) => p.def.routeSegment === effektiveSubRoute);
    if (!treffer || !treffer.plugin.SettingsPanel) return null;
    const PanelComp = treffer.plugin.SettingsPanel;
    const panelSpace = ziel === 'space' ? settingsZielSpace : aktiverSpace;
    const baseUrl =
      ziel === 'system'
        ? `/api/v3/plugins/${encodeURIComponent(treffer.plugin.manifest.id)}/system`
        : ziel === 'space' && panelSpace
          ? `/api/v3/plugins/${encodeURIComponent(treffer.plugin.manifest.id)}/spaces/${encodeURIComponent(panelSpace.id)}`
          : `/api/v3/plugins/${encodeURIComponent(treffer.plugin.manifest.id)}/me`;
    return (
      <PanelComp
        panelId={treffer.def.id}
        target={ziel}
        space={panelSpace}
        user={session.user}
        locale={locale}
        apiFetch={bauePluginApiFetch(baseUrl)}
        onContextRefresh={async () => {
          await ladeSessionUndPlugins();
        }}
      />
    );
  };

  const renderHauptInhalt = () => {
    if (ansicht.bereich === 'space-new') {
      return (
        <SpaceCreateWizard
          adminSpaces={adminSpaces}
          initialParentSpaceId={wizardParentSpaceId}
          onAbbrechen={() =>
            handleBereichWechseln(scopeModus === 'space' && aktiverSpace ? 'space-hub' : 'me-hub')
          }
          onSpaceErstellt={async (neuerSpaceId) => {
            setWizardParentSpaceId(null);
            await ladeSessionUndPlugins();
            wechsleZuSpace(neuerSpaceId);
          }}
        />
      );
    }

    if (ansicht.bereich === 'space-members') {
      if (!aktiverSpace) {
        return (
          <div className="sl-panel text-xs text-sl-muted">
            Kein Space ausgewählt.{' '}
            <button
              type="button"
              onClick={wechsleZuMeinBereich}
              className="font-medium text-sl-accent hover:text-sl-accent-hover"
            >
              Zu Mein Bereich
            </button>
          </div>
        );
      }
      return (
        <SpaceMembersView
          space={aktiverSpace}
          darfSpaceAdmin={darfSpaceAdmin}
          onEinstellungenOeffnen={() =>
            handleBereichWechseln('space-settings', 'overview', aktiverSpace.id)
          }
        />
      );
    }

    if (ansicht.bereich === 'me-hub' || ansicht.bereich === 'space-hub') {
      return (
        <SidelineHubView
          activeScope={activeScope}
          aktivePlugins={aktiveScopePlugins}
          homeWidgets={hubHomeWidgets}
          pluginsById={geladenePluginsById}
          getPluginCtx={(pid) => {
            const p = geladenePluginsById.get(pid);
            return p ? bauePluginLaufzeitKontext(p, '') : null;
          }}
          spaces={session.spaces}
          aktiverSpace={aktiverSpace}
          verfuegbareUserModule={session.availableUserModules ?? []}
          aktiveUserModulIds={session.scopeModules.user ?? []}
          istSysadmin={session.user.istSysadmin}
          darfSpaceAdmin={darfSpaceAdmin}
          onSpaceWechseln={wechsleZuSpace}
          onNeuerSpace={handleNeuerSpaceOeffnen}
          onMitgliederOeffnen={() =>
            handleBereichWechseln('space-members', '', aktiverSpace?.id ?? null)
          }
          onModulOeffnen={(pid, routeSegment) => {
            if (routeSegment) {
              navigiere(
                { art: 'app' },
                {
                  bereich: 'modul',
                  spaceId: activeScope.type === 'space' ? activeScope.id : null,
                  pluginId: pid,
                  subRoute: routeSegment,
                }
              );
            } else {
              handleModulOeffnen(pid);
            }
          }}
          onOpenUri={(u) => {
            navigateToUri(u);
          }}
          onOpenEntityPicker={(opts) => setEntityPickerRequest(opts)}
          onPersoenlichesModulUmschalten={handlePersoenlichesModulUmschalten}
          onSpaceEinstellungenOeffnen={() =>
            handleBereichWechseln('space-settings', 'overview', aktiverSpace?.id ?? null)
          }
          onSystemOeffnen={() => handleBereichWechseln('system-admin')}
        />
      );
    }

    if (ansicht.bereich === 'account') {
      const pluginPanel = renderSettingsPluginPanel('account');
      if (pluginPanel) return pluginPanel;
      return (
        <AccountPanel
          subRoute={ansicht.subRoute || 'profile'}
          user={session.user}
          instanzThemeRef={session.instanzTheme}
          teamAkzentFarbe={aktiverSpace?.accentColor}
          verfuegbareThemes={verfuegbareThemes}
          previewThemeRef={previewThemeRef}
          onPreviewThemeWechseln={setPreviewThemeRef}
          onProfilAktualisiert={(user) => {
            setPreviewThemeRef(null);
            setSession((prev) => (prev ? { ...prev, user } : prev));
          }}
        />
      );
    }

    if (ansicht.bereich === 'space-settings') {
      if (!settingsZielSpace) {
        return (
          <div className="sl-panel text-xs text-sl-danger-text">
            Keine Berechtigung für Space-Einstellungen.
          </div>
        );
      }
      const pluginPanel = renderSettingsPluginPanel('space');
      if (pluginPanel) return pluginPanel;

      const childSpaces = session.spaces.filter((s) => s.parentSpaceId === settingsZielSpace.id);
      const verfuegbareSpacePlugins = geladenePlugins
        .filter(
          (p) =>
            p.manifest.navigation.surface === 'app' &&
            p.manifest.navigation.scopes.includes('space')
        )
        .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, 'de'));

      const direktAktiveIds = session.scopeModules.spaces[settingsZielSpace.id] ?? [];
      const crumbs = baueSpaceBreadcrumbs(settingsZielSpace, session.spaces);
      const geerbteIds: PluginId[] = [];
      for (const c of crumbs) {
        if (c.id === settingsZielSpace.id) continue;
        for (const pid of session.scopeModules.spaces[c.id] ?? []) {
          if (!geerbteIds.includes(pid)) geerbteIds.push(pid);
        }
      }

      return (
        <ClubAdminHost
          space={settingsZielSpace}
          childSpaces={childSpaces}
          verfuegbareSpacePlugins={verfuegbareSpacePlugins}
          direktAktivePluginIds={direktAktiveIds}
          geerbtePluginIds={geerbteIds}
          hatSpaceAdminPlugins={panelsFuerZiel('space').length > 0}
          onSpaceAktualisiert={async () => {
            await ladeSessionUndPlugins();
          }}
          onSpaceWechseln={wechsleZuSpace}
          onNeuerSubspace={(parentId) => handleNeuerSpaceOeffnen(parentId)}
        />
      );
    }

    if (ansicht.bereich === 'system-admin') {
      if (!session.user.istSysadmin) {
        return (
          <div className="sl-panel text-xs text-sl-danger-text">
            System-Administration ist ausschließlich für Sysadmins freigegeben.
          </div>
        );
      }
      const pluginPanel = renderSettingsPluginPanel('system');
      if (pluginPanel) return pluginPanel;
      return (
        <SystemRecoveryPanel
          verfuegbareThemes={verfuegbareThemes}
          teamAkzentFarbe={aktiverSpace?.accentColor}
          previewThemeRef={previewThemeRef}
          onPreviewThemeWechseln={setPreviewThemeRef}
          onSystemGeaendert={async () => {
            setPreviewThemeRef(null);
            await ladeSessionUndPlugins();
          }}
        />
      );
    }

    if (ansicht.bereich === 'modul' && aktivesModulPlugin?.HauptAnsicht) {
      const PluginComp = aktivesModulPlugin.HauptAnsicht;
      const ersteRoute =
        aktivesModulPlugin.manifest.navigation.sidebarGroups?.[0]?.items[0]?.routeSegment ?? '';
      const ctx = bauePluginLaufzeitKontext(aktivesModulPlugin, ansicht.subRoute || ersteRoute);
      if (ctx) {
        return <PluginComp ctx={ctx} />;
      }
    }

    return (
      <div className="sl-panel text-xs text-sl-muted">
        Dieser Bereich ist im aktuellen Kontext nicht verfügbar.{' '}
        <button
          type="button"
          onClick={() =>
            handleBereichWechseln(scopeModus === 'space' && aktiverSpace ? 'space-hub' : 'me-hub')
          }
          className="font-medium text-sl-accent hover:text-sl-accent-hover"
        >
          Zurück zur Übersicht
        </button>
      </div>
    );
  };

  const zeigeSpaceBreadcrumbs =
    scopeModus === 'space' &&
    aktiverSpace !== null &&
    (ansicht.bereich === 'space-hub' ||
      ansicht.bereich === 'space-members' ||
      (ansicht.bereich === 'modul' && Boolean(aktivesModulPlugin)));

  const breadcrumbAbschnitt =
    ansicht.bereich === 'space-members'
      ? 'Mitglieder'
      : ansicht.bereich === 'modul' && aktivesModulPlugin
        ? aktivesModulPlugin.manifest.name
        : null;

  const istBreitLayout =
    ansicht.bereich === 'modul' &&
    (sidebarEingeklappt || aktivesModulPlugin?.manifest.navigation.layout === 'wide');

  return (
    <div className="sl-canvas-stage min-h-screen">
      {/* Zone 1: Globale Kopfleiste */}
      <CoreTopBar
        user={session.user}
        scopeModus={scopeModus}
        aktiverSpace={aktiverSpace}
        sidebarEingeklappt={sidebarEingeklappt}
        ungeleseneNotifications={ungeleseneNotifications}
        notifications={notifications}
        onSidebarMobilOeffnen={() => setSidebarMobilOffen(true)}
        onSidebarToggle={handleSidebarToggle}
        onSucheOeffnen={() => setCommandPaletteOffen(true)}
        onMobilKontextOeffnen={() => setMobilKontextOffen(true)}
        onMeinBereichWaehlen={wechsleZuMeinBereich}
        onBereichWechseln={(b) => handleBereichWechseln(b)}
        onNotificationsLaden={ladeNotifications}
        onNotificationKlick={handleNotificationKlick}
        onAlleGelesen={handleAlleGelesen}
        onLogout={handleLogout}
      />

      <SystemBanner
        space={aktiverSpace}
        maintenance={session.maintenance}
        istSysadmin={session.user.istSysadmin}
        onSystemOeffnen={
          session.user.istSysadmin ? () => handleBereichWechseln('system-admin') : undefined
        }
        onSpaceSpeicherOeffnen={
          darfSpaceAdmin && aktiverSpace
            ? () => handleBereichWechseln('space-settings', 'overview', aktiverSpace.id)
            : undefined
        }
      />

      {/* Zone 2 (Kontext-Seitenleiste) + Zone 3 (Arbeitsfläche) */}
      <div className="flex min-h-[calc(100vh-var(--sl-topbar-height))] w-full">
        <ContextSidebar
          bereich={ansicht.bereich}
          user={session.user}
          spaces={session.spaces}
          scopeModus={scopeModus}
          aktiverSpace={aktiverSpace}
          zuletztBesuchteSpaceIds={zuletztBesuchteSpaceIds}
          archivSichtbar={archivSichtbar}
          aktiveScopePlugins={aktiveScopePlugins}
          aktivesPluginId={ansicht.pluginId}
          aktivesModulGruppen={aktivesModulGruppen}
          aktivesSegment={aktivesSegment}
          settingsKonfig={settingsSidebarKonfig}
          desktopEingeklappt={sidebarEingeklappt}
          mobilOffen={sidebarMobilOffen}
          onMobilSchliessen={() => setSidebarMobilOffen(false)}
          onArchivSichtbarWechseln={setArchivSichtbar}
          onMeinBereichWaehlen={wechsleZuMeinBereich}
          onSpaceWechseln={wechsleZuSpace}
          onNeuerSpace={handleNeuerSpaceOeffnen}
          onBereichWechseln={handleBereichWechseln}
          onModulOeffnen={(pid) => handleModulOeffnen(pid)}
          onSegmentWaehlen={handleSidebarSegmentWaehlen}
          onSettingsSpaceWechseln={(spaceId) => {
            setSettingsSpaceId(spaceId);
            handleBereichWechseln('space-settings', undefined, spaceId);
          }}
        />

        <main
          className={`min-w-0 flex-1 pb-20 lg:pb-8 ${
            istBreitLayout
              ? 'px-3 py-4 sm:px-6'
              : 'mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8'
          }`}
        >
          {/* Hierarchischer Breadcrumb-Pfad in Zone 3 */}
          {zeigeSpaceBreadcrumbs && (
            <SpaceBreadcrumbs
              breadcrumbs={spaceBreadcrumbs}
              aktuellerAbschnitt={breadcrumbAbschnitt}
              onSpaceWaehlen={wechsleZuSpace}
            />
          )}

          {/* Kompakte Inline-Tabs für Modul-Unteransichten (wenn Sidebar eingeklappt oder mobil) */}
          {ansicht.bereich === 'modul' && aktivesModulGruppen.length > 0 && (
            <nav
              aria-label="Bereichsansichten"
              className={`mb-4 flex items-center gap-1 overflow-x-auto border-b border-sl-border pb-2.5 ${
                sidebarEingeklappt ? 'flex' : 'flex lg:hidden'
              }`}
            >
              {aktivesModulGruppen.map((gruppe, gIdx) => (
                <div key={gruppe.id} className="flex shrink-0 items-center gap-1">
                  {gIdx > 0 && (
                    <span
                      aria-hidden="true"
                      className="mx-1.5 h-3.5 w-px shrink-0 bg-sl-border-strong"
                    />
                  )}
                  {gruppe.items.map((item) => {
                    const aktiv = item.routeSegment === aktivesSegment;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-active={aktiv}
                        aria-current={aktiv ? 'page' : undefined}
                        onClick={() => handleSidebarSegmentWaehlen(item.routeSegment)}
                        className="sl-subnav-tab inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0"
                      >
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          )}

          {renderHauptInhalt()}
        </main>
      </div>

      {/* Mobile Bottom-Tab-Bar (< lg) */}
      <MobileBottomNav
        bereich={ansicht.bereich}
        scopeModus={scopeModus}
        aktiveScopePlugins={aktiveScopePlugins}
        aktivesPluginId={ansicht.pluginId}
        onUebersichtOeffnen={() =>
          handleBereichWechseln(scopeModus === 'space' && aktiverSpace ? 'space-hub' : 'me-hub')
        }
        onMitgliederOeffnen={() =>
          handleBereichWechseln('space-members', '', aktiverSpace?.id ?? null)
        }
        onModulOeffnen={(pid) => handleModulOeffnen(pid)}
        onMehrOeffnen={() => setSidebarMobilOffen(true)}
      />

      {/* Mobiles Kontext-Switcher Bottom-Sheet (< lg) */}
      <MobileSpaceSwitcherSheet
        offen={mobilKontextOffen}
        user={session.user}
        spaces={session.spaces}
        scopeModus={scopeModus}
        aktiverSpace={aktiverSpace}
        zuletztBesuchteSpaceIds={zuletztBesuchteSpaceIds}
        archivSichtbar={archivSichtbar}
        onArchivSichtbarWechseln={setArchivSichtbar}
        onMeinBereichWaehlen={wechsleZuMeinBereich}
        onSpaceWechseln={wechsleZuSpace}
        onNeuerSpace={() => handleNeuerSpaceOeffnen(null)}
        onSchliessen={() => setMobilKontextOffen(false)}
      />

      {/* Globale Command Palette (⌘K / Ctrl+K) */}
      <CommandPalette
        offen={commandPaletteOffen}
        spaces={session.spaces}
        aktiverSpace={aktiverSpace}
        istSysadmin={session.user.istSysadmin}
        darfSpaceAdmin={darfSpaceAdmin}
        onSchliessen={() => setCommandPaletteOffen(false)}
        onMeinBereichWaehlen={wechsleZuMeinBereich}
        onSpaceWechseln={wechsleZuSpace}
        onNeuerSpace={handleNeuerSpaceOeffnen}
        onBereichWechseln={(b) => handleBereichWechseln(b)}
        onModulOeffnen={handleModulOeffnen}
        onUriNavigieren={navigateToUri}
      />

      {/* Globaler Core-Entity- & Preset-Picker */}
      <EntityPickerModal
        open={entityPickerRequest !== null}
        scopeType={
          entityPickerRequest?.spaceId
            ? 'space'
            : activeScope.type === 'space'
              ? 'space'
              : 'user'
        }
        scopeId={
          entityPickerRequest?.spaceId
            ? entityPickerRequest.spaceId
            : activeScope.type === 'space'
              ? activeScope.id
              : session.user.uuid
        }
        title={entityPickerRequest?.title}
        allowedKinds={entityPickerRequest?.allowedKinds}
        allowedTypes={entityPickerRequest?.allowedTypes}
        requiredDataSchema={entityPickerRequest?.requiredDataSchema}
        defaultDisplayMode={entityPickerRequest?.defaultDisplayMode}
        pinnableOnly={entityPickerRequest?.pinnableOnly}
        showSpanSelector={entityPickerRequest?.showSpanSelector}
        onSelect={async (selection) => {
          if (entityPickerRequest?.onSelect) {
            await entityPickerRequest.onSelect(selection);
          }
        }}
        onQuickCreate={(pluginId, routeSegment) => {
          const zielSpaceId =
            entityPickerRequest?.spaceId ??
            (activeScope.type === 'space' ? activeScope.id : null);
          navigiere(
            { art: 'app' },
            {
              bereich: 'modul',
              spaceId: zielSpaceId,
              pluginId,
              subRoute: routeSegment,
            }
          );
        }}
        onClose={() => setEntityPickerRequest(null)}
      />
    </div>
  );
}

export { baueAppAnsichtPfad };
