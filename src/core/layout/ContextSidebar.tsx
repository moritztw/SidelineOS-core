import { ArrowLeft, X } from 'lucide-react';
import type { SessionSpaceDTO } from '../apiClient.ts';
import type { CoreBereich } from '../../shared/types.ts';
import { BrandWortmarke } from '../i18n/I18nContext.tsx';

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

interface ContextSidebarProps {
  bereich: CoreBereich;
  darfSpaceAdmin: boolean;
  istSysadmin: boolean;
  spaces: SessionSpaceDTO[];
  scopeModus: 'user' | 'space';
  aktiverSpace: SessionSpaceDTO | null;
  archivSichtbar: boolean;
  bereichTitel?: string;
  bereichUntertitel?: string;
  gruppen: SidebarNavGruppe[];
  aktivesSegment: string;
  desktopEingeklappt?: boolean;
  mobilOffen: boolean;
  onMobilSchliessen: () => void;
  onArchivSichtbarWechseln: (sichtbar: boolean) => void;
  onMeinBereichWaehlen: () => void;
  onSpaceWechseln: (spaceId: string) => void;
  onBereichWechseln: (bereich: CoreBereich) => void;
  onSegmentWaehlen: (routeSegment: string) => void;
  onZurueckZumHub: () => void;
}

/**
 * Einheitliche linke Kontext-Sidebar + mobiles Burger-Menü (Phase-1-Bridge für Unified Spaces).
 */
export function ContextSidebar({
  bereich,
  darfSpaceAdmin,
  istSysadmin,
  spaces,
  scopeModus,
  aktiverSpace,
  archivSichtbar,
  bereichTitel,
  bereichUntertitel,
  gruppen,
  aktivesSegment,
  desktopEingeklappt = false,
  mobilOffen,
  onMobilSchliessen,
  onArchivSichtbarWechseln,
  onMeinBereichWaehlen,
  onSpaceWechseln,
  onBereichWechseln,
  onSegmentWaehlen,
  onZurueckZumHub,
}: ContextSidebarProps) {
  const hatKontextSidebar = gruppen.length > 0 && Boolean(bereichTitel);

  const darfArchivSehen = spaces.some(
    (s) =>
      s.status === 'ARCHIVED' && (s.effectiveRole === 'SPACE_ADMIN' || s.effectiveRole === 'STAFF')
  );

  const sichtbareSpaces = spaces.filter((s) => archivSichtbar || s.status !== 'ARCHIVED');
  const istStartAktiv = bereich === 'me-hub' || bereich === 'space-hub';

  const renderBereichsNavigation = () => (
    <nav aria-label="Bereichsnavigation" className="space-y-5">
      {gruppen.map((gruppe) => (
        <div key={gruppe.id} className="space-y-1">
          <div className="px-2.5 text-[11px] font-semibold text-sl-subtle">{gruppe.label}</div>
          <ul className="space-y-0.5">
            {gruppe.items.map((item) => {
              const aktiv = item.routeSegment === aktivesSegment;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSegmentWaehlen(item.routeSegment);
                      onMobilSchliessen();
                    }}
                    aria-current={aktiv ? 'page' : undefined}
                    data-active={aktiv}
                    className="sl-nav-item flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs font-medium whitespace-nowrap"
                  >
                    <span className="truncate">{item.label}</span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="font-mono text-[11px] text-sl-accent tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <>
      {hatKontextSidebar && !desktopEingeklappt && (
        <aside className="sl-sidebar hidden lg:sticky lg:top-20 lg:block lg:w-[248px] lg:shrink-0">
          <div className="flex flex-col justify-between gap-6">
            <div className="space-y-5">
              <div className="border-b border-sl-border pb-3">
                <div className="truncate font-display text-sm font-semibold text-sl-heading">
                  {bereichTitel}
                </div>
                {bereichUntertitel && (
                  <div className="mt-0.5 truncate text-xs text-sl-muted">{bereichUntertitel}</div>
                )}
              </div>
              {renderBereichsNavigation()}
            </div>

            <div className="border-t border-sl-border pt-3">
              <button
                type="button"
                onClick={onZurueckZumHub}
                className="sl-btn-ghost w-full justify-start px-2.5 py-2 text-xs font-medium"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Zum Start-Hub</span>
              </button>
            </div>
          </div>
        </aside>
      )}

      {mobilOffen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={onMobilSchliessen}
            aria-hidden="true"
          />
          <aside className="relative z-50 flex h-full w-72 max-w-[85vw] flex-col border-r border-sl-border bg-sl-surface p-4">
            <div className="flex items-center justify-between gap-2 border-b border-sl-border pb-3">
              <span className="font-display text-base font-bold tracking-tight text-sl-heading">
                <BrandWortmarke />
              </span>
              <button
                type="button"
                onClick={onMobilSchliessen}
                aria-label="Menü schließen"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-sl-muted hover:text-sl-heading"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 flex-1 space-y-6 overflow-y-auto pr-0.5">
              <nav aria-label="Mobile Hauptnavigation" className="space-y-1 md:hidden">
                <div className="px-2.5 text-[11px] font-semibold text-sl-subtle">Navigation</div>
                <button
                  type="button"
                  onClick={() => {
                    onBereichWechseln(
                      scopeModus === 'space' && aktiverSpace ? 'space-hub' : 'me-hub'
                    );
                    onMobilSchliessen();
                  }}
                  aria-current={istStartAktiv ? 'page' : undefined}
                  className={`flex w-full items-center rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                    istStartAktiv
                      ? 'bg-sl-elevated text-sl-heading'
                      : 'text-sl-muted hover:bg-sl-canvas/60 hover:text-sl-primary'
                  }`}
                >
                  Start
                </button>
                {darfSpaceAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      onBereichWechseln('space-settings');
                      onMobilSchliessen();
                    }}
                    aria-current={bereich === 'space-settings' ? 'page' : undefined}
                    className={`flex w-full items-center rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                      bereich === 'space-settings'
                        ? 'bg-sl-elevated text-sl-heading'
                        : 'text-sl-muted hover:bg-sl-canvas/60 hover:text-sl-primary'
                    }`}
                  >
                    Space
                  </button>
                )}
                {istSysadmin && (
                  <button
                    type="button"
                    onClick={() => {
                      onBereichWechseln('system-admin');
                      onMobilSchliessen();
                    }}
                    aria-current={bereich === 'system-admin' ? 'page' : undefined}
                    className={`flex w-full items-center rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                      bereich === 'system-admin'
                        ? 'bg-sl-elevated text-sl-heading'
                        : 'text-sl-muted hover:bg-sl-canvas/60 hover:text-sl-primary'
                    }`}
                  >
                    System
                  </button>
                )}
              </nav>

              {hatKontextSidebar && (
                <div className="space-y-3 border-t border-sl-border pt-4 md:border-t-0 md:pt-0">
                  <div className="px-2.5">
                    <div className="truncate font-display text-xs font-semibold text-sl-heading">
                      {bereichTitel}
                    </div>
                    {bereichUntertitel && (
                      <div className="mt-0.5 truncate text-[11px] text-sl-muted">
                        {bereichUntertitel}
                      </div>
                    )}
                  </div>
                  {renderBereichsNavigation()}
                </div>
              )}

              <div className="space-y-3 border-t border-sl-border pt-4 md:hidden">
                <div className="px-2.5 text-[11px] font-semibold text-sl-subtle">
                  Arbeitsbereich
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onMeinBereichWaehlen();
                    onMobilSchliessen();
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                    scopeModus === 'user'
                      ? 'bg-sl-elevated font-semibold text-sl-heading'
                      : 'text-sl-muted hover:bg-sl-canvas/60 hover:text-sl-primary'
                  }`}
                >
                  <span>Mein Bereich</span>
                </button>

                {sichtbareSpaces.length > 0 && (
                  <div className="space-y-1 border-t border-sl-border pt-3">
                    <div className="px-2.5 text-[11px] font-medium text-sl-muted">Spaces</div>
                    {sichtbareSpaces.map((sp) => {
                      const aktiv = scopeModus === 'space' && aktiverSpace?.id === sp.id;
                      const einrueckung =
                        sp.depth === 0
                          ? 'pl-2.5'
                          : sp.depth === 1
                            ? 'pl-5'
                            : sp.depth === 2
                              ? 'pl-8'
                              : 'pl-10';
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          onClick={() => {
                            onSpaceWechseln(sp.id);
                            onMobilSchliessen();
                          }}
                          className={`flex w-full items-center justify-between rounded-md py-1.5 pr-2.5 ${einrueckung} text-left text-xs transition-colors ${
                            aktiv
                              ? 'bg-sl-elevated font-semibold text-sl-heading'
                              : 'text-sl-muted hover:bg-sl-canvas/60 hover:text-sl-primary'
                          }`}
                        >
                          <span className="truncate">{sp.name}</span>
                          {sp.status === 'ARCHIVED' && (
                            <span className="font-mono text-[10px] text-sl-subtle">Archiv</span>
                          )}
                          {sp.status === 'LOCKED' && (
                            <span className="font-mono text-[10px] text-sl-warning-text">
                              Gesperrt
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {darfArchivSehen && (
                  <label className="flex cursor-pointer items-center justify-between px-2.5 pt-1 text-xs text-sl-muted">
                    <span>Archivierte Spaces zeigen</span>
                    <input
                      type="checkbox"
                      checked={archivSichtbar}
                      onChange={(e) => onArchivSichtbarWechseln(e.target.checked)}
                      className="accent-sl-accent"
                    />
                  </label>
                )}
              </div>
            </div>

            {!istStartAktiv && (
              <div className="mt-4 border-t border-sl-border pt-3">
                <button
                  type="button"
                  onClick={() => {
                    onZurueckZumHub();
                    onMobilSchliessen();
                  }}
                  className="inline-flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-sl-muted transition-colors hover:bg-sl-canvas hover:text-sl-heading"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Zum Start-Hub</span>
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
