import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronsUpDown,
  FolderTree,
  Home,
  LayoutGrid,
  Plus,
  Settings,
  Shield,
  User,
  Users,
  X,
} from 'lucide-react';
import type { SidelinePlugin } from '../../sdk/plugin.ts';
import {
  MAX_SPACE_DEPTH,
  holeSpaceKindLabel,
  type BenutzerKonto,
  type CoreBereich,
  type PluginId,
} from '../../shared/types.ts';
import type { SessionSpaceDTO } from '../apiClient.ts';
import { BrandWortmarke } from '../i18n/I18nContext.tsx';
import { SpaceSwitcherContent } from './SpaceSwitcherPopover.tsx';
import { gruppiereAppPluginsNachSektion, holePluginIcon } from './pluginUiHelpers.ts';

export interface SidebarNavEintrag {
  id: string;
  label: string;
  routeSegment: string;
  badge?: number;
}

export interface SidebarNavGruppe {
  id: string;
  label: string;
  items: SidebarNavEintrag[];
}

export interface SettingsSidebarKonfig {
  accountGruppen: SidebarNavGruppe[];
  spaceGruppen: SidebarNavGruppe[];
  systemGruppen: SidebarNavGruppe[];
  adminSpaces: SessionSpaceDTO[];
  ausgewaehlterSettingsSpace: SessionSpaceDTO | null;
}

interface ContextSidebarProps {
  bereich: CoreBereich;
  user: BenutzerKonto;
  spaces: SessionSpaceDTO[];
  scopeModus: 'user' | 'space';
  aktiverSpace: SessionSpaceDTO | null;
  zuletztBesuchteSpaceIds: string[];
  archivSichtbar: boolean;
  aktiveScopePlugins: SidelinePlugin[];
  aktivesPluginId: PluginId | null;
  aktivesModulGruppen: SidebarNavGruppe[];
  aktivesSegment: string;
  settingsKonfig: SettingsSidebarKonfig;
  desktopEingeklappt: boolean;
  mobilOffen: boolean;
  onMobilSchliessen: () => void;
  onArchivSichtbarWechseln: (sichtbar: boolean) => void;
  onMeinBereichWaehlen: () => void;
  onSpaceWechseln: (spaceId: string) => void;
  onNeuerSpace: (parentSpaceId?: string | null) => void;
  onBereichWechseln: (bereich: CoreBereich, subRoute?: string, spaceId?: string | null) => void;
  onModulOeffnen: (pluginId: PluginId) => void;
  onSegmentWaehlen: (routeSegment: string) => void;
  onSettingsSpaceWechseln: (spaceId: string) => void;
}

/**
 * Zone 2 — Persistente Kontext-Seitenleiste (256px Desktop, Drawer auf Mobilgeräten).
 * - Zone 2A (oben fix): Kontext-Switcher (Mein Bereich / Space-Baum / + Neuen Space erstellen)
 * - Zone 2B (Mitte): Fachliche Themen-Navigation (ohne Plugin-Jargon) oder 3-teilige Einstellungen
 * - Zone 2C (Mitte unten): Direkte Unter-Spaces des aktiven Spaces (+ Subspace bis Tiefe 3)
 * - Zone 2D (unten fix): Space-Einstellungen (für SPACE_ADMIN) bzw. Neuer Space
 */
export function ContextSidebar({
  bereich,
  user,
  spaces,
  scopeModus,
  aktiverSpace,
  zuletztBesuchteSpaceIds,
  archivSichtbar,
  aktiveScopePlugins,
  aktivesPluginId,
  aktivesModulGruppen,
  aktivesSegment,
  settingsKonfig,
  desktopEingeklappt,
  mobilOffen,
  onMobilSchliessen,
  onArchivSichtbarWechseln,
  onMeinBereichWaehlen,
  onSpaceWechseln,
  onNeuerSpace,
  onBereichWechseln,
  onModulOeffnen,
  onSegmentWaehlen,
  onSettingsSpaceWechseln,
}: ContextSidebarProps) {
  const [switcherOffen, setSwitcherOffen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!switcherOffen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOffen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [switcherOffen]);

  const istSettingsAnsicht =
    bereich === 'account' || bereich === 'space-settings' || bereich === 'system-admin';

  const darfSpaceAdmin = scopeModus === 'space' && aktiverSpace?.effectiveRole === 'SPACE_ADMIN';

  const sektionen = useMemo(
    () => gruppiereAppPluginsNachSektion(aktiveScopePlugins),
    [aktiveScopePlugins]
  );

  const direkteSubspaces = useMemo(() => {
    if (scopeModus !== 'space' || !aktiverSpace) return [];
    return spaces
      .filter(
        (s) =>
          s.parentSpaceId === aktiverSpace.id &&
          (archivSichtbar || s.status !== 'ARCHIVED')
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }, [spaces, scopeModus, aktiverSpace, archivSichtbar]);

  const kannSubspaceAnlegen =
    darfSpaceAdmin &&
    aktiverSpace !== null &&
    aktiverSpace.status === 'ACTIVE' &&
    aktiverSpace.depth < MAX_SPACE_DEPTH;

  const renderSettingsNavigation = (istMobil: boolean) => {
    const schliesse = () => {
      if (istMobil) onMobilSchliessen();
    };

    return (
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
        <button
          type="button"
          onClick={() => {
            onBereichWechseln(scopeModus === 'space' && aktiverSpace ? 'space-hub' : 'me-hub');
            schliesse();
          }}
          className="sl-btn-ghost w-full justify-start px-2 py-1.5 text-xs font-medium whitespace-nowrap"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            Zurück zu {scopeModus === 'space' && aktiverSpace ? aktiverSpace.name : 'Mein Bereich'}
          </span>
        </button>

        {/* 1. Mein Account */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 px-2 text-[11px] font-semibold text-sl-subtle">
            <User className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Mein Account</span>
          </div>
          {settingsKonfig.accountGruppen.map((gruppe) => (
            <ul key={gruppe.id} className="space-y-0.5">
              {gruppe.items.map((item) => {
                const aktiv = bereich === 'account' && aktivesSegment === item.routeSegment;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      data-active={aktiv}
                      aria-current={aktiv ? 'page' : undefined}
                      onClick={() => {
                        onBereichWechseln('account', item.routeSegment);
                        schliesse();
                      }}
                      className="sl-nav-item flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs font-medium whitespace-nowrap"
                    >
                      <span className="truncate">{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ))}
        </div>

        {/* 2. Space-Einstellungen (sichtbar ab ≥ 1 Admin-Space) */}
        {settingsKonfig.adminSpaces.length > 0 && (
          <div className="space-y-2 border-t border-sl-border pt-4">
            <div className="flex items-center gap-1.5 px-2 text-[11px] font-semibold text-sl-subtle">
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Space-Einstellungen</span>
            </div>

            {settingsKonfig.adminSpaces.length > 1 ? (
              <div className="px-1">
                <select
                  aria-label="Space für Einstellungen auswählen"
                  value={settingsKonfig.ausgewaehlterSettingsSpace?.id ?? ''}
                  onChange={(e) => {
                    if (e.target.value) onSettingsSpaceWechseln(e.target.value);
                  }}
                  className="sl-input w-full px-2.5 py-1.5 text-xs"
                >
                  {settingsKonfig.adminSpaces.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              settingsKonfig.ausgewaehlterSettingsSpace && (
                <div className="truncate px-2 text-xs font-medium text-sl-primary">
                  {settingsKonfig.ausgewaehlterSettingsSpace.name}
                </div>
              )
            )}

            {settingsKonfig.spaceGruppen.map((gruppe) => (
              <ul key={gruppe.id} className="space-y-0.5">
                {gruppe.items.map((item) => {
                  const aktiv = bereich === 'space-settings' && aktivesSegment === item.routeSegment;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        data-active={aktiv}
                        aria-current={aktiv ? 'page' : undefined}
                        onClick={() => {
                          onBereichWechseln(
                            'space-settings',
                            item.routeSegment,
                            settingsKonfig.ausgewaehlterSettingsSpace?.id ?? null
                          );
                          schliesse();
                        }}
                        className="sl-nav-item flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs font-medium whitespace-nowrap"
                      >
                        <span className="truncate">{item.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ))}
          </div>
        )}

        {/* 3. System (nur für System-Administratoren) */}
        {user.istSysadmin && (
          <div className="space-y-1.5 border-t border-sl-border pt-4">
            <div className="flex items-center gap-1.5 px-2 text-[11px] font-semibold text-sl-subtle">
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span>System</span>
            </div>
            {settingsKonfig.systemGruppen.map((gruppe) => (
              <div key={gruppe.id} className="space-y-0.5">
                {settingsKonfig.systemGruppen.length > 1 && (
                  <div className="px-2.5 pt-1 text-[10px] font-medium text-sl-subtle">
                    {gruppe.label}
                  </div>
                )}
                <ul className="space-y-0.5">
                  {gruppe.items.map((item) => {
                    const aktiv =
                      bereich === 'system-admin' && aktivesSegment === item.routeSegment;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          data-active={aktiv}
                          aria-current={aktiv ? 'page' : undefined}
                          onClick={() => {
                            onBereichWechseln('system-admin', item.routeSegment);
                            schliesse();
                          }}
                          className="sl-nav-item flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs font-medium whitespace-nowrap"
                        >
                          <span className="truncate">{item.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderWorkspaceNavigation = (istMobil: boolean) => {
    const schliesse = () => {
      if (istMobil) onMobilSchliessen();
    };

    const istHubAktiv = bereich === 'me-hub' || bereich === 'space-hub';

    return (
      <>
        {/* Zone 2A: Kontext-Switcher */}
        <div ref={!istMobil ? switcherRef : undefined} className="relative border-b border-sl-border p-3">
          <button
            type="button"
            onClick={() => setSwitcherOffen((v) => !v)}
            aria-expanded={switcherOffen}
            className="flex w-full items-center justify-between gap-2 rounded-sl-sm border border-sl-border bg-sl-canvas/70 px-2.5 py-2 text-left transition-colors hover:border-sl-border-strong hover:bg-sl-hover"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-surface text-sl-accent">
                {scopeModus === 'space' && aktiverSpace ? (
                  <FolderTree
                    className="h-4 w-4"
                    style={
                      aktiverSpace.accentColor ? { color: aktiverSpace.accentColor } : undefined
                    }
                    aria-hidden="true"
                  />
                ) : (
                  <Home className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-sl-heading">
                  {scopeModus === 'space' && aktiverSpace ? aktiverSpace.name : 'Mein Bereich'}
                </div>
                <div className="truncate text-[11px] text-sl-muted">
                  {scopeModus === 'space' && aktiverSpace
                    ? holeSpaceKindLabel(aktiverSpace.kind)
                    : `@${user.benutzername}`}
                </div>
              </div>
            </div>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-sl-subtle" aria-hidden="true" />
          </button>

          {switcherOffen && (
            <div className="sl-popover absolute left-3 right-3 top-[calc(100%-4px)] z-40 mt-1">
              <SpaceSwitcherContent
                user={user}
                spaces={spaces}
                scopeModus={scopeModus}
                aktiverSpace={aktiverSpace}
                zuletztBesuchteSpaceIds={zuletztBesuchteSpaceIds}
                archivSichtbar={archivSichtbar}
                onArchivSichtbarWechseln={onArchivSichtbarWechseln}
                onMeinBereichWaehlen={() => {
                  onMeinBereichWaehlen();
                  schliesse();
                }}
                onSpaceWechseln={(id) => {
                  onSpaceWechseln(id);
                  schliesse();
                }}
                onNeuerSpace={() => {
                  onNeuerSpace(null);
                  schliesse();
                }}
                onSchliessen={() => setSwitcherOffen(false)}
              />
            </div>
          )}
        </div>

        {/* Zone 2B + Zone 2C: Fachliche Themen-Navigation & Subspaces */}
        <div className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          <nav aria-label="Arbeitsbereichs-Navigation" className="space-y-4">
            {/* Primärer Startpunkt */}
            <ul className="space-y-0.5">
              <li>
                <button
                  type="button"
                  data-active={istHubAktiv}
                  aria-current={istHubAktiv ? 'page' : undefined}
                  onClick={() => {
                    onBereichWechseln(
                      scopeModus === 'space' && aktiverSpace ? 'space-hub' : 'me-hub'
                    );
                    schliesse();
                  }}
                  className="sl-nav-item flex w-full items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium whitespace-nowrap"
                >
                  <LayoutGrid className="h-4 w-4 shrink-0 text-sl-muted" aria-hidden="true" />
                  <span className="truncate">Übersicht</span>
                </button>
              </li>

              {scopeModus === 'space' && aktiverSpace && (
                <li>
                  <button
                    type="button"
                    data-active={bereich === 'space-members'}
                    aria-current={bereich === 'space-members' ? 'page' : undefined}
                    onClick={() => {
                      onBereichWechseln('space-members', '', aktiverSpace.id);
                      schliesse();
                    }}
                    className="sl-nav-item flex w-full items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium whitespace-nowrap"
                  >
                    <Users className="h-4 w-4 shrink-0 text-sl-muted" aria-hidden="true" />
                    <span className="truncate">Mitglieder</span>
                  </button>
                </li>
              )}
            </ul>

            {/* Dynamische fachliche Sektionen (strikt aus manifest.navigation.section) */}
            {sektionen.map((sek) => (
              <div key={sek.section} className="space-y-1">
                <div className="px-2.5 text-[11px] font-semibold text-sl-subtle">{sek.label}</div>
                <ul className="space-y-0.5">
                  {sek.plugins.map((plugin) => {
                    const istAktiv = bereich === 'modul' && aktivesPluginId === plugin.manifest.id;
                    const Icon = holePluginIcon(plugin.manifest.icon);
                    return (
                      <li key={plugin.manifest.id}>
                        <button
                          type="button"
                          data-active={istAktiv}
                          aria-current={istAktiv ? 'page' : undefined}
                          onClick={() => {
                            onModulOeffnen(plugin.manifest.id);
                            schliesse();
                          }}
                          className="sl-nav-item flex w-full items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium whitespace-nowrap"
                        >
                          <Icon className="h-4 w-4 shrink-0 text-sl-muted" aria-hidden="true" />
                          <span className="truncate">{plugin.manifest.name}</span>
                        </button>

                        {/* Unteransichten des aktuell geöffneten Bereichs */}
                        {istAktiv && aktivesModulGruppen.length > 0 && (
                          <div className="mt-1 space-y-2 border-l border-sl-border pl-3 ml-4">
                            {aktivesModulGruppen.map((gruppe) => (
                              <div key={gruppe.id} className="space-y-0.5">
                                {aktivesModulGruppen.length > 1 && (
                                  <div className="px-2 py-0.5 text-[10px] font-medium text-sl-subtle">
                                    {gruppe.label}
                                  </div>
                                )}
                                {gruppe.items.map((item) => {
                                  const subAktiv = item.routeSegment === aktivesSegment;
                                  return (
                                    <button
                                      key={item.id}
                                      type="button"
                                      data-active={subAktiv}
                                      aria-current={subAktiv ? 'page' : undefined}
                                      onClick={() => {
                                        onSegmentWaehlen(item.routeSegment);
                                        schliesse();
                                      }}
                                      className={`flex w-full items-center justify-between gap-2 rounded-sl-sm px-2 py-1.5 text-left text-xs transition-colors whitespace-nowrap ${
                                        subAktiv
                                          ? 'bg-sl-canvas font-semibold text-sl-heading'
                                          : 'text-sl-muted hover:bg-sl-hover hover:text-sl-heading'
                                      }`}
                                    >
                                      <span className="truncate">{item.label}</span>
                                      {item.badge !== undefined && item.badge > 0 && (
                                        <span className="font-mono text-[10px] text-sl-accent tabular-nums">
                                          {item.badge}
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          {/* Zone 2C: Direkte Unter-Spaces (nur im Space-Kontext) */}
          {scopeModus === 'space' && aktiverSpace && (direkteSubspaces.length > 0 || kannSubspaceAnlegen) && (
            <div className="space-y-1.5 border-t border-sl-border pt-4">
              <div className="flex items-center justify-between px-2.5">
                <span className="text-[11px] font-semibold text-sl-subtle">Unter-Spaces</span>
                {kannSubspaceAnlegen && (
                  <button
                    type="button"
                    onClick={() => {
                      onNeuerSpace(aktiverSpace.id);
                      schliesse();
                    }}
                    title="Neuen Unter-Space anlegen"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-sl-accent hover:text-sl-accent-hover whitespace-nowrap"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Neu</span>
                  </button>
                )}
              </div>

              {direkteSubspaces.length === 0 ? (
                <p className="px-2.5 text-[11px] text-sl-subtle">
                  Noch keine Unter-Spaces angelegt.
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {direkteSubspaces.map((child) => (
                    <li key={child.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onSpaceWechseln(child.id);
                          schliesse();
                        }}
                        className="sl-nav-item flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs whitespace-nowrap"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <FolderTree
                            className="h-3.5 w-3.5 shrink-0 text-sl-subtle"
                            style={child.accentColor ? { color: child.accentColor } : undefined}
                            aria-hidden="true"
                          />
                          <span className="truncate">{child.name}</span>
                        </span>
                        <span className="shrink-0 text-[10px] text-sl-subtle">
                          {child.status === 'ARCHIVED'
                            ? 'Archiv'
                            : holeSpaceKindLabel(child.kind)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Zone 2D: Fixierter Fußbereich */}
        <div className="border-t border-sl-border p-3">
          {darfSpaceAdmin && aktiverSpace ? (
            <button
              type="button"
              onClick={() => {
                onBereichWechseln('space-settings', 'overview', aktiverSpace.id);
                schliesse();
              }}
              className="sl-nav-item flex w-full items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium whitespace-nowrap"
            >
              <Settings className="h-4 w-4 shrink-0 text-sl-muted" aria-hidden="true" />
              <span className="truncate">Space-Einstellungen</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onNeuerSpace(null);
                schliesse();
              }}
              className="sl-nav-item flex w-full items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0 text-sl-accent" aria-hidden="true" />
              <span className="truncate">Neuen Space erstellen</span>
            </button>
          )}
        </div>
      </>
    );
  };

  return (
    <>
      {/* Desktop Zone 2: Persistente linke Seitenleiste (256px) */}
      {!desktopEingeklappt && (
        <aside className="hidden lg:sticky lg:top-[var(--sl-topbar-height)] lg:flex lg:h-[calc(100vh-var(--sl-topbar-height))] lg:w-[256px] lg:shrink-0 lg:flex-col lg:border-r lg:border-sl-border lg:bg-sl-surface/90">
          {istSettingsAnsicht
            ? renderSettingsNavigation(false)
            : renderWorkspaceNavigation(false)}
        </aside>
      )}

      {/* Mobil / Tablet (< lg): Slide-over Drawer */}
      {mobilOffen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/55"
            onClick={onMobilSchliessen}
            aria-hidden="true"
          />
          <aside className="relative z-50 flex h-full w-72 max-w-[85vw] flex-col border-r border-sl-border bg-sl-surface">
            <div className="flex h-[var(--sl-topbar-height)] items-center justify-between gap-2 border-b border-sl-border px-4">
              <span className="font-display text-base font-bold tracking-tight text-sl-heading">
                <BrandWortmarke />
              </span>
              <button
                type="button"
                onClick={onMobilSchliessen}
                aria-label="Menü schließen"
                className="inline-flex h-8 w-8 items-center justify-center rounded-sl-sm text-sl-muted hover:bg-sl-hover hover:text-sl-heading"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {istSettingsAnsicht
              ? renderSettingsNavigation(true)
              : renderWorkspaceNavigation(true)}
          </aside>
        </div>
      )}
    </>
  );
}
