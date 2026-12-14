import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Shield,
  User,
} from 'lucide-react';
import type { SessionSpaceDTO } from '../apiClient.ts';
import type { BenutzerKonto, CoreBereich, NotificationEintrag } from '../../shared/types.ts';
import { BrandWortmarke } from '../i18n/I18nContext.tsx';

interface CoreTopBarProps {
  user: BenutzerKonto;
  scopeModus: 'user' | 'space';
  aktiverSpace: SessionSpaceDTO | null;
  sidebarEingeklappt: boolean;
  ungeleseneNotifications: number;
  notifications: NotificationEintrag[];
  onSidebarMobilOeffnen: () => void;
  onSidebarToggle: () => void;
  onSucheOeffnen: () => void;
  onMobilKontextOeffnen: () => void;
  onMeinBereichWaehlen: () => void;
  onBereichWechseln: (bereich: CoreBereich) => void;
  onNotificationsLaden: () => Promise<void>;
  onNotificationKlick: (n: NotificationEintrag) => void;
  onAlleGelesen: () => void;
  onLogout: () => void;
}

/**
 * Zone 1 — Globale Kopfleiste (einzeilig, kontextunabhängig, 56px sticky).
 * Links: Logo (→ Mein Bereich) & Sidebar-Toggle · Mitte: Globale Suche (⌘K) · Rechts: Posteingang & Konto.
 */
export function CoreTopBar({
  user,
  scopeModus,
  aktiverSpace,
  sidebarEingeklappt,
  ungeleseneNotifications,
  notifications,
  onSidebarMobilOeffnen,
  onSidebarToggle,
  onSucheOeffnen,
  onMobilKontextOeffnen,
  onMeinBereichWaehlen,
  onBereichWechseln,
  onNotificationsLaden,
  onNotificationKlick,
  onAlleGelesen,
  onLogout,
}: CoreTopBarProps) {
  const [glockeOffen, setGlockeOffen] = useState(false);
  const [kontoOffen, setKontoOffen] = useState(false);
  const glockeRef = useRef<HTMLDivElement>(null);
  const kontoRef = useRef<HTMLDivElement>(null);

  // Popover bei Außenklick schließen
  useEffect(() => {
    if (!glockeOffen && !kontoOffen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (glockeOffen && glockeRef.current && !glockeRef.current.contains(target)) {
        setGlockeOffen(false);
      }
      if (kontoOffen && kontoRef.current && !kontoRef.current.contains(target)) {
        setKontoOffen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [glockeOffen, kontoOffen]);

  const oeffneGlocke = () => {
    const naechster = !glockeOffen;
    setGlockeOffen(naechster);
    setKontoOffen(false);
    if (naechster) {
      void onNotificationsLaden();
    }
  };

  const kontextLabel =
    scopeModus === 'space' && aktiverSpace ? aktiverSpace.name : 'Mein Bereich';

  return (
    <header className="sl-topbar sticky top-0 z-30">
      <div className="flex h-[var(--sl-topbar-height)] w-full items-center justify-between gap-2 px-3 sm:gap-4 sm:px-5">
        {/* Links: Mobile Drawer-Trigger, Desktop Sidebar-Toggle, Brand-Logo & mobiler Kontext-Trigger */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={() => {
              setGlockeOffen(false);
              setKontoOffen(false);
              onSidebarMobilOeffnen();
            }}
            aria-label="Navigation öffnen"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-surface text-sl-muted hover:bg-sl-hover hover:text-sl-heading lg:hidden"
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setGlockeOffen(false);
              setKontoOffen(false);
              onSidebarToggle();
            }}
            aria-label={sidebarEingeklappt ? 'Seitenleiste einblenden' : 'Seitenleiste ausblenden'}
            aria-expanded={!sidebarEingeklappt}
            title={
              sidebarEingeklappt
                ? 'Seitenleiste einblenden (Strg/Cmd+B)'
                : 'Seitenleiste ausblenden (Strg/Cmd+B)'
            }
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-surface text-sl-muted hover:bg-sl-hover hover:text-sl-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sl-ring lg:inline-flex"
          >
            {sidebarEingeklappt ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onMeinBereichWaehlen}
            className="hidden font-display text-base font-bold tracking-tight text-sl-heading whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sl-ring sm:inline-block"
          >
            <BrandWortmarke />
          </button>

          {/* Mobiler Kontext-Wechsler (< lg), ersetzt doppelte Kopfleisten */}
          <button
            type="button"
            onClick={() => {
              setGlockeOffen(false);
              setKontoOffen(false);
              onMobilKontextOeffnen();
            }}
            className="inline-flex h-9 max-w-[190px] items-center gap-1.5 rounded-sl-sm border border-sl-border bg-sl-surface px-2.5 text-xs font-medium text-sl-heading hover:bg-sl-hover whitespace-nowrap lg:hidden"
          >
            <span className="truncate">{kontextLabel}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-sl-muted" aria-hidden="true" />
          </button>
        </div>

        {/* Mitte: Globale Suche / Command Palette (⌘K) */}
        <div className="flex flex-1 justify-end sm:justify-center">
          <button
            type="button"
            onClick={onSucheOeffnen}
            aria-label="Suche und Schnellnavigation öffnen (Cmd+K)"
            className="inline-flex h-9 w-9 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-canvas/80 text-sl-muted transition-colors hover:border-sl-border-strong hover:bg-sl-surface hover:text-sl-heading sm:w-full sm:max-w-md sm:justify-between sm:px-3"
          >
            <span className="inline-flex min-w-0 items-center gap-2">
              <Search className="h-4 w-4 shrink-0 text-sl-muted" aria-hidden="true" />
              <span className="hidden truncate text-xs text-sl-subtle sm:inline">
                Spaces, Inhalte oder Aktionen suchen…
              </span>
            </span>
            <kbd className="hidden shrink-0 font-mono text-[11px] text-sl-subtle sm:inline">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Rechts: Posteingang & Benutzerprofil */}
        <div className="flex shrink-0 items-center gap-2">
          {/* In-App-Posteingang */}
          <div ref={glockeRef} className="relative">
            <button
              type="button"
              onClick={oeffneGlocke}
              aria-label="Benachrichtigungen"
              aria-expanded={glockeOffen}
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
              <div className="sl-popover absolute right-0 z-40 mt-2 w-[min(21rem,calc(100vw-1.5rem))] p-3">
                <div className="flex items-center justify-between border-b border-sl-border pb-2">
                  <span className="text-xs font-semibold text-sl-heading">Benachrichtigungen</span>
                  {ungeleseneNotifications > 0 && (
                    <button
                      type="button"
                      onClick={onAlleGelesen}
                      className="text-[11px] font-medium text-sl-accent hover:text-sl-accent-hover whitespace-nowrap"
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
                        className={`block w-full rounded-sl-sm px-2.5 py-2 text-left transition-colors hover:bg-sl-hover ${
                          n.readAt ? 'text-sl-muted' : 'bg-sl-canvas/80 text-sl-primary'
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

          {/* Benutzer-Menü */}
          <div ref={kontoRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setKontoOffen((v) => !v);
                setGlockeOffen(false);
              }}
              aria-label={`Benutzermenü (${user.vollerName})`}
              aria-expanded={kontoOffen}
              className="inline-flex h-9 w-9 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-surface text-xs font-medium text-sl-primary hover:border-sl-border-strong hover:bg-sl-hover whitespace-nowrap md:w-auto md:gap-2 md:px-3"
            >
              <User className="h-4 w-4 text-sl-muted md:hidden" aria-hidden="true" />
              <span className="hidden max-w-[132px] truncate md:inline">{user.vollerName}</span>
              <ChevronDown className="hidden h-3.5 w-3.5 text-sl-muted md:inline" aria-hidden="true" />
            </button>

            {kontoOffen && (
              <div className="sl-popover absolute right-0 z-40 mt-2 w-60 p-2">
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
                    className="flex w-full items-center gap-2 rounded-sl-sm px-2.5 py-2 text-xs text-sl-primary hover:bg-sl-hover whitespace-nowrap"
                  >
                    <Settings className="h-3.5 w-3.5 shrink-0 text-sl-muted" aria-hidden="true" />
                    <span>Einstellungen</span>
                  </button>
                  {user.istSysadmin && (
                    <button
                      type="button"
                      onClick={() => {
                        onBereichWechseln('system-admin');
                        setKontoOffen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-sl-sm px-2.5 py-2 text-xs text-sl-primary hover:bg-sl-hover whitespace-nowrap"
                    >
                      <Shield className="h-3.5 w-3.5 shrink-0 text-sl-muted" aria-hidden="true" />
                      <span>System-Administration</span>
                    </button>
                  )}
                  <div className="my-1 border-t border-sl-border" />
                  <button
                    type="button"
                    onClick={() => {
                      setKontoOffen(false);
                      onLogout();
                    }}
                    className="flex w-full items-center gap-2 rounded-sl-sm px-2.5 py-2 text-xs text-sl-danger-text hover:bg-sl-hover whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Abmelden</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
