import { useCallback, useEffect, useMemo, useState } from 'react';
import { LogOut, Wrench } from 'lucide-react';
import type {
  PluginLaufzeitKontext,
  PluginPublicRouteProps,
  PluginSettingsPanelDef,
  SettingsPanelZiel,
  SidelinePlugin,
} from './sdk/plugin.ts';
import { loeseSidelineUriAuf } from './shared/sidelineUri.ts';
import {
  loeseAktivesThemeAuf,
  sammleVerfuegbareThemes,
} from './shared/theme.ts';
import { wendeThemeAufDokumentAn } from './core/theme/themeApplier.ts';
import type {
  ActiveScope,
  AppRouteModus,
  CoreBereich,
  NotificationEintrag,
  PluginId,
} from './shared/types.ts';
import {
  CoreApiError,
  bauePluginApiFetch,
  coreApi,
  setzeBearerToken,
  type AuthMeDTO,
  type BootstrapStatusDTO,
  type PublicPluginRouteEintragDTO,
} from './core/apiClient.ts';
import { InviteAcceptView } from './core/auth/InviteAcceptView.tsx';
import { LoginView } from './core/auth/LoginView.tsx';
import { SidelineHubView, type HubHomeWidgetEintrag } from './core/hub/SidelineHubView.tsx';
import { BrandWortmarke, useI18n } from './core/i18n/I18nContext.tsx';
import {
  ContextSidebar,
  type SidebarNavGruppe,
} from './core/layout/ContextSidebar.tsx';
import { CoreTopBar } from './core/layout/CoreTopBar.tsx';
import { SystemBanner } from './core/layout/SystemBanner.tsx';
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
import { ladeRuntimePluginBundles } from './plugins/pluginLoader.ts';

interface RegistriertesSettingsPanel {
  plugin: SidelinePlugin;
  def: PluginSettingsPanelDef;
}

export default function App() {
  const { locale, setLocale } = useI18n();
  const initialRoute = useMemo(
    () =>
      parseBrowserPfad(
        typeof window !== 'undefined' ? window.location.pathname : '/'
      ),
    []
  );

  const [routeModus, setRouteModus] = useState<AppRouteModus>(initialRoute.routeModus);
  const [ansicht, setAnsicht] = useState<AppAnsichtZiel>(initialRoute.ansicht);

  const [bootstrap, setBootstrap] = useState<BootstrapStatusDTO | null>(null);
  const [session, setSession] = useState<AuthMeDTO | null>(null);
  const [initialisiert, setInitialisiert] = useState(false);

  const [scopeModus, setScopeModus] = useState<'user' | 'club'>('club');
  const [aktiveClubId, setAktiveClubId] = useState<string | null>(null);
  const [aktiveTeamId, setAktiveTeamId] = useState<string | null>(null);
  const [archivSichtbar, setArchivSichtbar] = useState(false);
  const [sidebarMobilOffen, setSidebarMobilOffen] = useState(false);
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
      if (zielAnsicht) setAnsicht(zielAnsicht);

      if (typeof window !== 'undefined') {
        const pfad = baueRoutePfad(zielModus, naechsteAnsicht);
        if (window.location.pathname !== pfad) {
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
      const geparst = parseBrowserPfad(window.location.pathname);
      setRouteModus(geparst.routeModus);
      setAnsicht(geparst.ansicht);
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

      if (me.clubs.length === 0) {
        setScopeModus('user');
      }
      setAktiveClubId((prev) =>
        prev && me.clubs.some((c) => c.id === prev) ? prev : me.clubs[0]?.id ?? null
      );
      setAktiveTeamId((prev) => {
        if (prev && me.teams.some((t) => t.id === prev)) return prev;
        const erstesAktives = me.teams.find((t) => t.status === 'ACTIVE');
        return erstesAktives?.id ?? me.teams[0]?.id ?? null;
      });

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
        // Ignorieren — Fallback auf Login
      }

      if (initialRoute.routeModus.art === 'share') {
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
        const treffer = routen.find((r) =>
          passtOeffentlicheRoutePraefix(zielPfad, r.pathPrefix)
        );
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

  const aktiverClub = useMemo(
    () =>
      scopeModus === 'club'
        ? session?.clubs.find((c) => c.id === aktiveClubId) ?? session?.clubs[0] ?? null
        : null,
    [session, aktiveClubId, scopeModus]
  );

  const aktivesTeam = useMemo(() => {
    if (!session || scopeModus !== 'club') return null;
    const treffer = session.teams.find((t) => t.id === aktiveTeamId);
    if (treffer && (!aktiverClub || treffer.clubId === aktiverClub.id)) return treffer;
    if (!aktiverClub) return null;
    return (
      session.teams.find((t) => t.clubId === aktiverClub.id && t.status === 'ACTIVE') ??
      session.teams.find((t) => t.clubId === aktiverClub.id) ??
      null
    );
  }, [session, aktiveTeamId, aktiverClub, scopeModus]);

  const activeScope = useMemo<ActiveScope>(() => {
    if (!session || scopeModus === 'user' || !aktiverClub) {
      return { type: 'user', id: session?.user.uuid ?? '' };
    }
    if (aktivesTeam) {
      return { type: 'team', id: aktivesTeam.id };
    }
    return { type: 'club', id: aktiverClub.id };
  }, [session, scopeModus, aktiverClub, aktivesTeam]);

  // Verfuegbare Themes aus Bootstrap/Session + geladenen Plugins zusammenfuehren
  const verfuegbareThemes = useMemo(() => {
    const quellen = (session?.pluginThemes ?? bootstrap?.pluginThemes ?? []).map((p) => ({
      pluginId: p.pluginId,
      pluginName: p.pluginName,
      pluginVersion: p.pluginVersion,
      themes: p.themes,
    }));
    return sammleVerfuegbareThemes(quellen);
  }, [session?.pluginThemes, bootstrap?.pluginThemes]);

  // Live-Vorschau beim Verlassen von Konto-/System-Einstellungen sauber zurücksetzen
  useEffect(() => {
    if (ansicht.bereich !== 'account' && ansicht.bereich !== 'system-admin') {
      setPreviewThemeRef(null);
    }
  }, [ansicht.bereich]);

  // Aktives Theme + Stil-Varianten + lokale Plugin-Fonts + Team-Akzent auf :root anwenden
  useEffect(() => {
    const aufgeloest = loeseAktivesThemeAuf({
      previewThemeRef,
      userPreferredTheme: session?.user.preferredTheme,
      instanceDefaultTheme: session?.instanzTheme ?? bootstrap?.instanzTheme,
      verfuegbareThemes,
    });
    wendeThemeAufDokumentAn(aufgeloest, aktivesTeam?.akzentFarbe);
  }, [
    previewThemeRef,
    session?.user.preferredTheme,
    session?.instanzTheme,
    bootstrap?.instanzTheme,
    verfuegbareThemes,
    aktivesTeam?.akzentFarbe,
  ]);

  // Freigeschaltete Fach-Plugins im aktuellen Scope (`user` / `club` / `team`, identisch zu pluginGateway.ts)
  const aktiveScopePlugins = useMemo(() => {
    if (!session) return [];
    const userSet = new Set(session.scopeModules.user ?? []);
    const clubSet = new Set(aktiverClub ? session.scopeModules.clubs[aktiverClub.id] ?? [] : []);
    const teamSet = new Set(aktivesTeam ? session.scopeModules.teams[aktivesTeam.id] ?? [] : []);

    return geladenePlugins.filter((plugin) => {
      const { scopes } = plugin.manifest.navigation;
      if (scopes.includes('global')) return true;

      if (activeScope.type === 'user') {
        return scopes.includes('user') && userSet.has(plugin.manifest.id);
      }

      const imClubAktiv = clubSet.has(plugin.manifest.id);
      const imTeamAktiv = Boolean(aktivesTeam) && (teamSet.has(plugin.manifest.id) || imClubAktiv);
      return (
        (scopes.includes('club') && imClubAktiv) ||
        (scopes.includes('team') && imTeamAktiv)
      );
    });
  }, [session, activeScope.type, aktiverClub, aktivesTeam, geladenePlugins]);

  const aktiveScopePluginIds = useMemo(
    () => new Set(aktiveScopePlugins.map((p) => p.manifest.id)),
    [aktiveScopePlugins]
  );

  // Generische Cross-Plugin-URI-Navigation (`sideline://<pluginSlug>/<entityType>/<id>`, #33)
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
          pluginId: aufgeloest.pluginId,
          subRoute: aufgeloest.routeSegment,
        }
      );
      return true;
    },
    [geladenePlugins, publicPlugins, navigiere]
  );

  const bauePluginLaufzeitKontext = useCallback(
    (plugin: SidelinePlugin, activeView: string): PluginLaufzeitKontext | null => {
      if (!session) return null;
      const nutztUserScope =
        activeScope.type === 'user' && plugin.manifest.navigation.scopes.includes('user');
      const nutztTeamScope =
        activeScope.type === 'team' &&
        plugin.manifest.navigation.scopes.includes('team') &&
        Boolean(aktivesTeam);
      const apiBaseUrl = nutztUserScope
        ? `/api/v2/plugins/${encodeURIComponent(plugin.manifest.id)}/me`
        : nutztTeamScope && aktivesTeam
          ? `/api/v2/plugins/${encodeURIComponent(plugin.manifest.id)}/teams/${encodeURIComponent(aktivesTeam.id)}`
          : aktiverClub
            ? `/api/v2/plugins/${encodeURIComponent(plugin.manifest.id)}/clubs/${encodeURIComponent(aktiverClub.id)}`
            : `/api/v2/plugins/${encodeURIComponent(plugin.manifest.id)}/system`;

      return {
        pluginId: plugin.manifest.id,
        activeScope,
        club: aktiverClub,
        team: aktivesTeam,
        isReadOnly: aktivesTeam?.status === 'ARCHIVED',
        clubRolle: aktiverClub?.clubRolle ?? null,
        effektiveTeamRolle: aktivesTeam?.effektiveTeamRolle ?? null,
        user: session.user,
        userGroups: aktivesTeam?.groups ?? [],
        activeView,
        navigateToView: (routeSegment) =>
          navigiere(
            { art: 'app' },
            { bereich: 'modul', pluginId: plugin.manifest.id, subRoute: routeSegment }
          ),
        navigateToUri,
        locale,
        apiBaseUrl,
        apiFetch: bauePluginApiFetch(apiBaseUrl),
      };
    },
    [session, activeScope, aktiverClub, aktivesTeam, locale, navigiere, navigateToUri]
  );

  // Start-Hub home:widget-Karten sammeln (#33)
  const hubHomeWidgets = useMemo<HubHomeWidgetEintrag[]>(() => {
    if (!session) return [];
    const liste: HubHomeWidgetEintrag[] = [];
    for (const plugin of aktiveScopePlugins) {
      if (!plugin.HomeWidget) continue;
      if (!plugin.manifest.permissions.includes('ui:home-widget')) continue;
      for (const widget of plugin.manifest.widgets ?? []) {
        const zielScopes = widget.scopes?.length ? widget.scopes : ['user', 'club', 'team'];
        if (!zielScopes.includes(activeScope.type)) continue;
        const ctx = bauePluginLaufzeitKontext(plugin, '');
        if (!ctx) continue;
        liste.push({ plugin, widget, ctx });
      }
    }
    liste.sort((a, b) => (a.widget.order ?? 100) - (b.widget.order ?? 100));
    return liste;
  }, [session, aktiveScopePlugins, activeScope.type, bauePluginLaufzeitKontext]);

  // Settings-Panels aus allen geladenen Plugins nach Ziel (account / club / system)
  const panelsFuerZiel = useCallback(
    (ziel: SettingsPanelZiel): RegistriertesSettingsPanel[] => {
      const liste: RegistriertesSettingsPanel[] = [];
      for (const plugin of geladenePlugins) {
        if (!plugin.SettingsPanel) continue;
        // Fachmodule (surface: 'app') zeigen Club-Settings-Panels nur an, wenn sie im Scope aktiviert sind (#28)
        if (
          ziel === 'club' &&
          plugin.manifest.navigation.surface === 'app' &&
          !aktiveScopePluginIds.has(plugin.manifest.id)
        ) {
          continue;
        }
        for (const def of plugin.manifest.navigation.settingsPanels ?? []) {
          if (def.target !== ziel) continue;
          if (
            ziel === 'club' &&
            def.requiredClubRoles?.length &&
            (!aktiverClub || !def.requiredClubRoles.includes(aktiverClub.clubRolle))
          ) {
            continue;
          }
          if (
            ziel === 'club' &&
            def.requiredTeamRoles?.length &&
            (!aktivesTeam || !def.requiredTeamRoles.includes(aktivesTeam.effektiveTeamRolle))
          ) {
            continue;
          }
          liste.push({ plugin, def });
        }
      }
      return liste;
    },
    [geladenePlugins, aktiveScopePluginIds, aktiverClub, aktivesTeam]
  );

  const aktivesModulPlugin = useMemo(
    () =>
      ansicht.bereich === 'modul' && ansicht.pluginId
        ? aktiveScopePlugins.find((p) => p.manifest.id === ansicht.pluginId) ?? null
        : null,
    [ansicht, aktiveScopePlugins]
  );

  // Einheitliche Ebene-2 Kontext-Sidebar dynamisch nach aktuellem Bereich aufbauen
  const sidebarKonfig = useMemo<{
    titel: string;
    untertitel?: string;
    gruppen: SidebarNavGruppe[];
    aktivesSegment: string;
  } | null>(() => {
    if (!session) return null;

    if (ansicht.bereich === 'account') {
      const pluginPanels = panelsFuerZiel('account');
      const gruppen: SidebarNavGruppe[] = [
        {
          id: 'core-account',
          label: 'Konto',
          items: [
            { id: 'profile', label: 'Profil & Darstellung', routeSegment: 'profile' },
            { id: 'security', label: 'Passwort & Sicherheit', routeSegment: 'security' },
          ],
        },
      ];
      if (pluginPanels.length > 0) {
        gruppen.push({
          id: 'plugin-account',
          label: 'Module',
          items: pluginPanels.map((p) => ({
            id: p.def.id,
            label: p.def.label,
            routeSegment: p.def.routeSegment,
          })),
        });
      }
      return {
        titel: 'Persönliches Konto',
        untertitel: `@${session.user.benutzername}`,
        gruppen,
        aktivesSegment: ansicht.subRoute || 'profile',
      };
    }

    if (ansicht.bereich === 'club-admin') {
      const pluginPanels = panelsFuerZiel('club');
      const gruppenMap = new Map<string, SidebarNavGruppe>();
      gruppenMap.set('Verein', {
        id: 'club-core',
        label: 'Verein',
        items: [{ id: 'overview', label: 'Übersicht & Speicher', routeSegment: 'overview' }],
      });
      for (const p of pluginPanels) {
        const gruppe = gruppenMap.get(p.def.group) ?? {
          id: `club-${p.def.group}`,
          label: p.def.group,
          items: [],
        };
        gruppe.items.push({
          id: p.def.id,
          label: p.def.label,
          routeSegment: p.def.routeSegment,
        });
        gruppenMap.set(p.def.group, gruppe);
      }
      return {
        titel: 'Vereins-Administration',
        untertitel: aktiverClub?.name,
        gruppen: Array.from(gruppenMap.values()),
        aktivesSegment: ansicht.subRoute || 'overview',
      };
    }

    if (ansicht.bereich === 'system-admin') {
      const pluginPanels = panelsFuerZiel('system');
      const gruppenMap = new Map<string, SidebarNavGruppe>();
      gruppenMap.set('System', {
        id: 'system-core',
        label: 'System',
        items: [{ id: 'recovery', label: 'Status & Archive', routeSegment: 'recovery' }],
      });
      for (const p of pluginPanels) {
        const gruppe = gruppenMap.get(p.def.group) ?? {
          id: `sys-${p.def.group}`,
          label: p.def.group,
          items: [],
        };
        gruppe.items.push({
          id: p.def.id,
          label: p.def.label,
          routeSegment: p.def.routeSegment,
        });
        gruppenMap.set(p.def.group, gruppe);
      }
      return {
        titel: 'System-Administration',
        untertitel: bootstrap?.coreVersion ? `Core v${bootstrap.coreVersion}` : 'Core',
        gruppen: Array.from(gruppenMap.values()),
        aktivesSegment: ansicht.subRoute || 'recovery',
      };
    }

    if (ansicht.bereich === 'modul' && aktivesModulPlugin) {
      const gruppen = (aktivesModulPlugin.manifest.navigation.sidebarGroups ?? [])
        .slice(0, 3)
        .map((g) => ({
          id: g.id,
          label: g.label,
          items: g.items
            .filter((item) => {
              if (
                item.requiredClubRoles?.length &&
                (!aktiverClub || !item.requiredClubRoles.includes(aktiverClub.clubRolle))
              ) {
                return false;
              }
              if (
                item.requiredTeamRoles?.length &&
                (!aktivesTeam || !item.requiredTeamRoles.includes(aktivesTeam.effektiveTeamRolle))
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

      if (gruppen.length === 0) return null;
      const ersteRoute = gruppen[0]?.items[0]?.routeSegment ?? '';
      return {
        titel: aktivesModulPlugin.manifest.name,
        untertitel:
          activeScope.type === 'user'
            ? 'Mein Bereich'
            : aktivesTeam?.name ?? aktiverClub?.name,
        gruppen,
        aktivesSegment: ansicht.subRoute || ersteRoute,
      };
    }

    return null;
  }, [
    session,
    ansicht,
    panelsFuerZiel,
    aktiverClub,
    aktivesTeam,
    aktivesModulPlugin,
    activeScope.type,
    bootstrap?.coreVersion,
  ]);

  const pluginSidebarHintCollapsed =
    ansicht.bereich === 'modul' && aktivesModulPlugin
      ? ermittlePluginSidebarHint(aktivesModulPlugin.manifest.navigation)
      : false;
  const aktiveHintPluginId =
    ansicht.bereich === 'modul' ? aktivesModulPlugin?.manifest.id ?? null : null;

  // Sidebar-Zustand bei Wechsel zwischen Bereichen / Plugins mit SDK-Hint aus localStorage synchronisieren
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

  // Tastaturkürzel Strg+B / Cmd+B für schnelles Ein-/Ausblenden der Menüleiste
  useEffect(() => {
    if (!sidebarKonfig) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== 'b') return;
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
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarKonfig, handleSidebarToggle]);

  const handleBereichWechseln = (bereich: CoreBereich) => {
    const standardSubRoute =
      bereich === 'account'
        ? 'profile'
        : bereich === 'club-admin'
          ? 'overview'
          : bereich === 'system-admin'
            ? 'recovery'
            : '';
    navigiere({ art: 'app' }, { bereich, pluginId: null, subRoute: standardSubRoute });
  };

  const handleModulOeffnen = (pluginId: PluginId) => {
    const plugin = aktiveScopePlugins.find((p) => p.manifest.id === pluginId);
    const ersteRoute = plugin?.manifest.navigation.sidebarGroups?.[0]?.items[0]?.routeSegment ?? '';
    navigiere({ art: 'app' }, { bereich: 'modul', pluginId, subRoute: ersteRoute });
  };

  const handleSidebarSegmentWaehlen = (routeSegment: string) => {
    navigiere({ art: 'app' }, { ...ansicht, subRoute: routeSegment });
  };

  const handleLogin = async (kennung: string, passwort: string) => {
    try {
      const res = await coreApi.login(kennung, passwort);
      setzeBearerToken(res.token);
      await ladeSessionUndPlugins();
      const ziel =
        routeModus.art === 'login' || routeModus.art === 'register'
          ? { bereich: 'hub' as const, pluginId: null, subRoute: '' }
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
      navigiere({ art: 'app' }, { bereich: 'hub', pluginId: null, subRoute: '' }, true);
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
      navigiere({ art: 'app' }, { bereich: 'system-admin', pluginId: null, subRoute: 'recovery' }, true);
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
      // Session lokal trotzdem beenden
    }
    setzeBearerToken(null);
    setSession(null);
    setGeladenePlugins([]);
    navigiere({ art: 'login' }, { bereich: 'hub', pluginId: null, subRoute: '' }, true);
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
          prev.map((item) => (item.id === n.id ? { ...item, readAt: new Date().toISOString() } : item))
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
        Für diesen Freigabelink ist kein öffentliches Modul aktiv.
      </div>
    );
  }

  // Öffentliche Plugin-Route (z. B. /u/:username aus externem Social-Media-Plugin mit `public:routes`, #33)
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

      const publicBaseUrl = `/api/v2/public/plugins/${encodeURIComponent(zielPlugin.manifest.id)}`;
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
          navigiere({ art: 'app' }, { bereich: 'hub', pluginId: null, subRoute: '' }, true);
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

  // Aktiver Wartungsmodus sperrt angemeldete reguläre Nutzer (Sysadmins arbeiten normal weiter, #34)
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

  const darfClubAdmin =
    scopeModus === 'club' &&
    (aktiverClub?.clubRolle === 'CLUB_ADMIN' ||
      aktivesTeam?.effektiveTeamRolle === 'TEAM_ADMIN');

  const renderSettingsPluginPanel = (ziel: SettingsPanelZiel) => {
    const treffer = panelsFuerZiel(ziel).find((p) => p.def.routeSegment === ansicht.subRoute);
    if (!treffer || !treffer.plugin.SettingsPanel) return null;
    const PanelComp = treffer.plugin.SettingsPanel;
    const baseUrl =
      ziel === 'system'
        ? `/api/v2/plugins/${encodeURIComponent(treffer.plugin.manifest.id)}/system`
        : ziel === 'club' && aktiverClub
          ? `/api/v2/plugins/${encodeURIComponent(treffer.plugin.manifest.id)}/clubs/${encodeURIComponent(aktiverClub.id)}`
          : `/api/v2/plugins/${encodeURIComponent(treffer.plugin.manifest.id)}/me`;
    return (
      <PanelComp
        panelId={treffer.def.id}
        target={ziel}
        club={aktiverClub}
        team={aktivesTeam}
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
    if (ansicht.bereich === 'hub') {
      const hatClubModulesPanel = panelsFuerZiel('club').some(
        (p) => p.def.routeSegment === 'modules'
      );
      return (
        <SidelineHubView
          activeScope={activeScope}
          aktivePlugins={aktiveScopePlugins}
          homeWidgets={hubHomeWidgets}
          aktiverClub={aktiverClub}
          aktivesTeam={aktivesTeam}
          verfuegbareUserModule={session.availableUserModules ?? []}
          aktiveUserModulIds={session.scopeModules.user ?? []}
          istSysadmin={session.user.istSysadmin}
          darfClubAdmin={darfClubAdmin}
          onModulOeffnen={handleModulOeffnen}
          onPersoenlichesModulUmschalten={handlePersoenlichesModulUmschalten}
          onClubModuleOeffnen={() =>
            navigiere(
              { art: 'app' },
              {
                bereich: 'club-admin',
                pluginId: null,
                subRoute: hatClubModulesPanel ? 'modules' : 'overview',
              }
            )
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
          teamAkzentFarbe={aktivesTeam?.akzentFarbe}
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

    if (ansicht.bereich === 'club-admin') {
      if (!darfClubAdmin) {
        return (
          <div className="sl-panel text-xs text-sl-danger-text">
            Keine Berechtigung für die Vereins-Administration.
          </div>
        );
      }
      const pluginPanel = renderSettingsPluginPanel('club');
      if (pluginPanel) return pluginPanel;
      const clubTeams = aktiverClub
        ? session.teams.filter((t) => t.clubId === aktiverClub.id)
        : [];
      return (
        <ClubAdminHost
          club={aktiverClub}
          clubTeams={clubTeams}
          hatClubAdminPlugins={panelsFuerZiel('club').length > 0}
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
          aktuellerUserUuid={session.user.uuid}
          verfuegbareThemes={verfuegbareThemes}
          teamAkzentFarbe={aktivesTeam?.akzentFarbe}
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
        Das angeforderte Modul ist in diesem Kontext nicht verfügbar.{' '}
        <button
          type="button"
          onClick={() => handleBereichWechseln('hub')}
          className="font-medium text-sl-accent hover:text-sl-accent-hover"
        >
          Zurück zum Start-Hub
        </button>
      </div>
    );
  };

  const zeigeDesktopSidebar = Boolean(sidebarKonfig) && !sidebarEingeklappt;
  const istBreitContainer =
    ansicht.bereich === 'modul' &&
    (!zeigeDesktopSidebar || aktivesModulPlugin?.manifest.navigation.layout === 'wide');

  const wechsleZuMeinBereich = () => {
    setScopeModus('user');
    if (ansicht.bereich === 'club-admin') {
      handleBereichWechseln('hub');
    }
  };

  const wechsleZuClubKontext = (clubId: string, teamId: string | null) => {
    setScopeModus('club');
    setAktiveClubId(clubId);
    setAktiveTeamId(teamId);
  };

  return (
    <div className="sl-canvas-stage min-h-screen">
      <CoreTopBar
        bereich={ansicht.bereich}
        aktivesModulName={aktivesModulPlugin?.manifest.name ?? null}
        user={session.user}
        clubs={session.clubs}
        teams={session.teams}
        scopeModus={scopeModus}
        aktiverClub={aktiverClub}
        aktivesTeam={aktivesTeam}
        archivSichtbar={archivSichtbar}
        hatSidebar={Boolean(sidebarKonfig)}
        sidebarEingeklappt={sidebarEingeklappt}
        breitLayout={istBreitContainer}
        subNavGruppen={sidebarKonfig?.gruppen}
        aktivesSubSegment={sidebarKonfig?.aktivesSegment}
        ungeleseneNotifications={ungeleseneNotifications}
        notifications={notifications}
        onSidebarMobilOeffnen={() => setSidebarMobilOffen(true)}
        onSidebarToggle={handleSidebarToggle}
        onSubSegmentWaehlen={handleSidebarSegmentWaehlen}
        onArchivSichtbarWechseln={setArchivSichtbar}
        onMeinBereichWaehlen={wechsleZuMeinBereich}
        onKontextWechseln={wechsleZuClubKontext}
        onBereichWechseln={handleBereichWechseln}
        onNotificationsLaden={ladeNotifications}
        onNotificationKlick={handleNotificationKlick}
        onAlleGelesen={handleAlleGelesen}
        onLogout={handleLogout}
      />

      <SystemBanner
        club={aktiverClub}
        team={aktivesTeam}
        maintenance={session.maintenance}
        istSysadmin={session.user.istSysadmin}
        onSystemOeffnen={
          session.user.istSysadmin ? () => handleBereichWechseln('system-admin') : undefined
        }
        onClubSpeicherOeffnen={
          darfClubAdmin
            ? () => {
                const ziel: AppAnsichtZiel = {
                  bereich: 'club-admin',
                  pluginId: null,
                  subRoute: 'overview',
                };
                navigiere({ art: 'app' }, ziel);
              }
            : undefined
        }
      />

      <main
        className={
          istBreitContainer
            ? 'w-full min-w-0 px-3 py-4 sm:px-6'
            : 'mx-auto w-full max-w-[1440px] min-w-0 px-4 py-6 sm:px-6'
        }
      >
        <div
          className={
            zeigeDesktopSidebar
              ? 'flex w-full min-w-0 items-start gap-6'
              : 'w-full min-w-0'
          }
        >
          <ContextSidebar
            bereich={ansicht.bereich}
            darfClubAdmin={darfClubAdmin}
            istSysadmin={session.user.istSysadmin}
            clubs={session.clubs}
            teams={session.teams}
            scopeModus={scopeModus}
            aktiverClub={aktiverClub}
            aktivesTeam={aktivesTeam}
            archivSichtbar={archivSichtbar}
            bereichTitel={sidebarKonfig?.titel}
            bereichUntertitel={sidebarKonfig?.untertitel}
            gruppen={sidebarKonfig?.gruppen ?? []}
            aktivesSegment={sidebarKonfig?.aktivesSegment ?? ''}
            desktopEingeklappt={sidebarEingeklappt}
            mobilOffen={sidebarMobilOffen}
            onMobilSchliessen={() => setSidebarMobilOffen(false)}
            onArchivSichtbarWechseln={setArchivSichtbar}
            onMeinBereichWaehlen={wechsleZuMeinBereich}
            onKontextWechseln={wechsleZuClubKontext}
            onBereichWechseln={handleBereichWechseln}
            onSegmentWaehlen={handleSidebarSegmentWaehlen}
            onZurueckZumHub={() => handleBereichWechseln('hub')}
          />
          <div className="min-w-0 flex-1 w-full">{renderHauptInhalt()}</div>
        </div>
      </main>
    </div>
  );
}

export { baueAppAnsichtPfad };
