import { useState } from 'react';
import {
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  User,
} from 'lucide-react';
import type { SessionClubDTO, SessionTeamDTO } from '../apiClient.ts';
import type { BenutzerKonto, CoreBereich, NotificationEintrag } from '../../shared/types.ts';
import { BrandWortmarke } from '../i18n/I18nContext.tsx';
import type { SidebarNavGruppe } from './ContextSidebar.tsx';

interface CoreTopBarProps {
  bereich: CoreBereich;
  aktivesModulName: string | null;
  user: BenutzerKonto;
  clubs: SessionClubDTO[];
  teams: SessionTeamDTO[];
  scopeModus: 'user' | 'club';
  aktiverClub: SessionClubDTO | null;
  aktivesTeam: SessionTeamDTO | null;
  archivSichtbar: boolean;
  hatSidebar: boolean;
  sidebarEingeklappt: boolean;
  breitLayout: boolean;
  subNavGruppen?: SidebarNavGruppe[];
  aktivesSubSegment?: string;
  ungeleseneNotifications: number;
  notifications: NotificationEintrag[];
  onSidebarMobilOeffnen: () => void;
  onSidebarToggle: () => void;
  onSubSegmentWaehlen?: (routeSegment: string) => void;
  onArchivSichtbarWechseln: (sichtbar: boolean) => void;
  onMeinBereichWaehlen: () => void;
  onKontextWechseln: (clubId: string, teamId: string | null) => void;
  onBereichWechseln: (bereich: CoreBereich) => void;
  onNotificationsLaden: () => Promise<void>;
  onNotificationKlick: (n: NotificationEintrag) => void;
  onAlleGelesen: () => void;
  onLogout: () => void;
}

/**
 * Ebene 0 — Feste TopBar (56px, sticky, 3 Zonen):
 * - Mobil (< md): kompakt mit Burger-Menü, Wortmarke, Glocke und Benutzermenü (kein Überlauf).
 * - Desktop (>= md): 3 Zonen inkl. globaler Navigation und Bereichs-/Club-/Team-Wechsler.
 * Bleibt in Core-Ansichten, Einstellungen und Plugins unverändert (kein TopBar-Hijacking).
 */
export function CoreTopBar({
  bereich,
  aktivesModulName,
  user,
  clubs,
  teams,
  scopeModus,
  aktiverClub,
  aktivesTeam,
  archivSichtbar,
  hatSidebar,
  sidebarEingeklappt,
  breitLayout,
  subNavGruppen = [],
  aktivesSubSegment = '',
  ungeleseneNotifications,
  notifications,
  onSidebarMobilOeffnen,
  onSidebarToggle,
  onSubSegmentWaehlen,
  onArchivSichtbarWechseln,
  onMeinBereichWaehlen,
  onKontextWechseln,
  onBereichWechseln,
  onNotificationsLaden,
  onNotificationKlick,
  onAlleGelesen,
  onLogout,
}: CoreTopBarProps) {
  const [kontextOffen, setKontextOffen] = useState(false);
  const [glockeOffen, setGlockeOffen] = useState(false);
  const [kontoOffen, setKontoOffen] = useState(false);

  const darfClubAdmin =
    scopeModus === 'club' &&
    (aktiverClub?.clubRolle === 'CLUB_ADMIN' ||
      aktivesTeam?.effektiveTeamRolle === 'TEAM_ADMIN');

  const darfArchivSehen =
    aktiverClub?.clubRolle === 'CLUB_ADMIN' ||
    teams.some(
      (t) =>
        t.status === 'ARCHIVED' &&
        (t.effektiveTeamRolle === 'TEAM_ADMIN' || t.effektiveTeamRolle === 'STAFF')
    );

  const sichtbareTeamsFuerClub = (clubId: string) =>
    teams.filter(
      (t) => t.clubId === clubId && (archivSichtbar || t.status === 'ACTIVE')
    );

  const oeffneGlocke = () => {
    const naechster = !glockeOffen;
    setGlockeOffen(naechster);
    setKontextOffen(false);
    setKontoOffen(false);
    if (naechster) {
      void onNotificationsLaden();
    }
  };

  const aktiveSubGruppen = subNavGruppen.filter((g) => g.items.length > 0);
  const containerBreiteKlasse = breitLayout ? 'w-full' : 'mx-auto max-w-[1440px]';

  const kontextLabel =
    scopeModus === 'user' || !aktiverClub
      ? 'Mein Bereich'
      : `${aktiverClub.name}${aktivesTeam ? ` · ${aktivesTeam.name}` : ''}`;

  return (
    <header className="sl-topbar sticky top-0 z-30">
      <div
        className={`${containerBreiteKlasse} flex h-[var(--sl-topbar-height)] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6 lg:gap-8`}
      >
        {/* Zone 1: Burger-Menü (mobil/Tablet), Desktop-Sidebar-Toggle + Wortmarke */}
        <div className="flex min-w-0 items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setKontextOffen(false);
              setGlockeOffen(false);
              setKontoOffen(false);
              onSidebarMobilOeffnen();
            }}
            aria-label="Menü öffnen"
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-surface text-sl-muted hover:bg-sl-hover hover:text-sl-heading ${
              hatSidebar ? 'lg:hidden' : 'md:hidden'
            }`}
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
          </button>

          {hatSidebar && (
            <button
              type="button"
              onClick={() => {
                setKontextOffen(false);
                setGlockeOffen(false);
                setKontoOffen(false);
                onSidebarToggle();
              }}
              aria-label={sidebarEingeklappt ? 'Menüleiste einblenden' : 'Menüleiste ausblenden'}
              aria-expanded={!sidebarEingeklappt}
              title={
                sidebarEingeklappt
                  ? 'Menüleiste einblenden (Strg/Cmd+B)'
                  : 'Menüleiste ausblenden (Strg/Cmd+B)'
              }
              className="hidden lg:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-surface text-sl-muted hover:bg-sl-hover hover:text-sl-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sl-ring"
            >
              {sidebarEingeklappt ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => onBereichWechseln('hub')}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-sl-heading whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sl-ring"
          >
            <BrandWortmarke />
          </button>

          {aktivesModulName && bereich === 'modul' && (
            <span className="hidden items-center gap-2 text-xs text-sl-muted md:inline-flex whitespace-nowrap">
              <span aria-hidden="true" className="text-sl-border-strong">/</span>
              <span className="font-medium text-sl-primary">{aktivesModulName}</span>
            </span>
          )}
        </div>

        {/* Zone 2: Globale einzeilige Text-Navigation (reagiert auf data-sl-nav) */}
        <nav aria-label="Hauptnavigation" className="hidden md:flex items-center gap-5">
          <button
            type="button"
            data-active={bereich === 'hub'}
            onClick={() => onBereichWechseln('hub')}
            className="sl-nav-link text-sm font-medium whitespace-nowrap shrink-0"
          >
            Start
          </button>

          {darfClubAdmin && (
            <button
              type="button"
              data-active={bereich === 'club-admin'}
              onClick={() => onBereichWechseln('club-admin')}
              className="sl-nav-link text-sm font-medium whitespace-nowrap shrink-0"
            >
              Verein
            </button>
          )}

          {user.istSysadmin && (
            <button
              type="button"
              data-active={bereich === 'system-admin'}
              onClick={() => onBereichWechseln('system-admin')}
              className="sl-nav-link text-sm font-medium whitespace-nowrap shrink-0"
            >
              System
            </button>
          )}
        </nav>

        {/* Zone 3: Bereichs- & Kontextwechsler (immer verfügbar inkl. „Mein Bereich“) + Glocke + Benutzerkonto */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div className="relative hidden md:block">
            <button
              type="button"
              onClick={() => {
                setKontextOffen((v) => !v);
                setGlockeOffen(false);
                setKontoOffen(false);
              }}
              className="inline-flex h-9 max-w-[220px] items-center gap-2 rounded-sl-sm border border-sl-border bg-sl-surface px-3 text-xs font-medium text-sl-primary hover:border-sl-border-strong hover:bg-sl-hover whitespace-nowrap"
            >
              <span className="truncate">{kontextLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-sl-muted" aria-hidden="true" />
            </button>

            {kontextOffen && (
              <div className="sl-popover absolute right-0 mt-2 w-72 p-3 z-40">
                <div className="space-y-3 max-h-80 overflow-y-auto">
                  <div className="space-y-1">
                    <div className="px-2 text-[11px] font-semibold text-sl-subtle">Persönlich</div>
                    <button
                      type="button"
                      onClick={() => {
                        onMeinBereichWaehlen();
                        setKontextOffen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                        scopeModus === 'user'
                          ? 'bg-sl-canvas font-semibold text-sl-heading'
                          : 'text-sl-muted hover:bg-sl-canvas/60 hover:text-sl-primary'
                      }`}
                    >
                      <span>Mein Bereich</span>
                      <span className="font-mono text-[10px] text-sl-subtle">@{user.benutzername}</span>
                    </button>
                  </div>

                  {clubs.length > 0 && (
                    <div className="space-y-3 border-t border-sl-border pt-2.5">
                      {clubs.map((club) => {
                        const clubTeams = sichtbareTeamsFuerClub(club.id);
                        return (
                          <div key={club.id} className="space-y-1">
                            <div className="px-2 text-[11px] font-semibold text-sl-subtle">
                              {club.name}
                            </div>
                            {clubTeams.length === 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onKontextWechseln(club.id, null);
                                  setKontextOffen(false);
                                }}
                                className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                                  scopeModus === 'club' && aktiverClub?.id === club.id && !aktivesTeam
                                    ? 'bg-sl-canvas font-semibold text-sl-heading'
                                    : 'text-sl-muted hover:bg-sl-canvas/60 hover:text-sl-primary'
                                }`}
                              >
                                <span>Vereinskontext öffnen</span>
                              </button>
                            ) : (
                              clubTeams.map((team) => {
                                const aktiv = scopeModus === 'club' && aktivesTeam?.id === team.id;
                                return (
                                  <button
                                    key={team.id}
                                    type="button"
                                    onClick={() => {
                                      onKontextWechseln(club.id, team.id);
                                      setKontextOffen(false);
                                    }}
                                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                                      aktiv
                                        ? 'bg-sl-canvas font-semibold text-sl-heading'
                                        : 'text-sl-muted hover:bg-sl-canvas/60 hover:text-sl-primary'
                                    }`}
                                  >
                                    <span className="truncate">{team.name}</span>
                                    {team.status === 'ARCHIVED' && (
                                      <span className="font-mono text-[10px] text-sl-subtle">
                                        Archiv
                                      </span>
                                    )}
                                  </button>
                                );
                              })
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {darfArchivSehen && (
                  <div className="mt-3 border-t border-sl-border pt-2.5">
                    <label className="flex cursor-pointer items-center justify-between px-2 text-xs text-sl-muted">
                      <span>Archivierte Teams zeigen</span>
                      <input
                        type="checkbox"
                        checked={archivSichtbar}
                        onChange={(e) => onArchivSichtbarWechseln(e.target.checked)}
                        className="accent-sl-accent"
                      />
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* In-App-Posteingang */}
          <div className="relative">
            <button
              type="button"
              onClick={oeffneGlocke}
              aria-label="Benachrichtigungen"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-surface text-sl-muted hover:bg-sl-hover hover:text-sl-heading"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {ungeleseneNotifications > 0 && (
                <span className="absolute -right-1 -top-1 rounded-sl-sm bg-sl-accent px-1 font-mono text-[10px] font-semibold text-sl-accent-contrast tabular-nums">
                  {ungeleseneNotifications > 9 ? '9+' : ungeleseneNotifications}
                </span>
              )}
            </button>

            {glockeOffen && (
              <div className="sl-popover absolute right-0 mt-2 w-[min(20rem,calc(100vw-1.5rem))] p-3 z-40">
                <div className="flex items-center justify-between border-b border-sl-border pb-2">
                  <span className="text-xs font-semibold text-sl-heading">Posteingang</span>
                  {ungeleseneNotifications > 0 && (
                    <button
                      type="button"
                      onClick={onAlleGelesen}
                      className="text-[11px] font-medium text-sl-accent hover:text-sl-accent-hover"
                    >
                      Alle gelesen
                    </button>
                  )}
                </div>
                <div className="mt-2 max-h-72 space-y-1 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="py-6 text-center text-xs text-sl-muted">
                      Keine Benachrichtigungen vorhanden.
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          onNotificationKlick(n);
                          setGlockeOffen(false);
                        }}
                        className={`block w-full rounded-md px-2.5 py-2 text-left transition-colors hover:bg-sl-canvas ${
                          n.readAt ? 'text-sl-muted' : 'bg-sl-canvas/70 text-sl-primary'
                        }`}
                      >
                        <div className="text-xs font-medium text-sl-heading">{n.title}</div>
                        <div className="mt-0.5 line-clamp-2 text-[11px] text-sl-muted">
                          {n.message}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Benutzer-Menü: mobil kompakt (Icon), ab md mit Namen */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setKontoOffen((v) => !v);
                setKontextOffen(false);
                setGlockeOffen(false);
              }}
              aria-label={`Benutzermenü (${user.vollerName})`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-surface text-xs font-medium text-sl-primary hover:border-sl-border-strong hover:bg-sl-hover whitespace-nowrap md:w-auto md:gap-2 md:px-3"
            >
              <User className="h-4 w-4 text-sl-muted md:hidden" aria-hidden="true" />
              <span className="hidden max-w-[120px] truncate md:inline">{user.vollerName}</span>
              <ChevronDown className="hidden h-3.5 w-3.5 text-sl-muted md:inline" aria-hidden="true" />
            </button>

            {kontoOffen && (
              <div className="sl-popover absolute right-0 mt-2 w-56 p-2 z-40">
                <div className="border-b border-sl-border px-2.5 py-2">
                  <div className="truncate text-xs font-semibold text-sl-heading">
                    {user.vollerName}
                  </div>
                  <div className="truncate text-[11px] text-sl-muted">@{user.benutzername}</div>
                </div>
                <div className="mt-1 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onBereichWechseln('account');
                      setKontoOffen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-sl-primary hover:bg-sl-canvas"
                  >
                    <Settings className="h-3.5 w-3.5 text-sl-muted" aria-hidden="true" />
                    <span>Persönliches Konto</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setKontoOffen(false);
                      onLogout();
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-sl-danger-text hover:bg-sl-canvas"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Abmelden</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Kompakte horizontale Subnavigation-Tabs (bei ausgeblendeter Desktop-Sidebar sowie auf Tablets) */}
      {hatSidebar && aktiveSubGruppen.length > 0 && onSubSegmentWaehlen && (
        <div
          className={`border-t border-sl-border/70 ${
            sidebarEingeklappt ? 'hidden md:block' : 'hidden md:block lg:hidden'
          }`}
        >
          <nav
            aria-label="Modul- und Bereichsansichten"
            className={`${containerBreiteKlasse} flex items-center gap-1 overflow-x-auto px-3 py-1.5 sm:px-6`}
          >
            {aktiveSubGruppen.map((gruppe, gIdx) => (
              <div key={gruppe.id} className="flex items-center gap-1 shrink-0">
                {gIdx > 0 && (
                  <span
                    aria-hidden="true"
                    className="mx-1.5 h-3.5 w-px shrink-0 bg-sl-border-strong"
                  />
                )}
                {gruppe.items.map((item) => {
                  const aktiv = item.routeSegment === aktivesSubSegment;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-active={aktiv}
                      aria-current={aktiv ? 'page' : undefined}
                      onClick={() => onSubSegmentWaehlen(item.routeSegment)}
                      className="sl-subnav-tab inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0"
                    >
                      <span>{item.label}</span>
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
          </nav>
        </div>
      )}
    </header>
  );
}
