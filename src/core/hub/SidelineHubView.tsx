import { Component, type ReactNode } from 'react';
import {
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  Film,
  GitBranch,
  HardDrive,
  Layers,
  Mail,
  Puzzle,
  Shield,
  Store,
  Users,
} from 'lucide-react';
import type {
  PluginHomeWidgetDef,
  PluginIconName,
  PluginLaufzeitKontext,
  SidelinePlugin,
} from '../../sdk/plugin.ts';
import type { ActiveScope, PluginId } from '../../shared/types.ts';
import type { SessionClubDTO, SessionTeamDTO, VerfuegbaresUserModulDTO } from '../apiClient.ts';

interface WidgetErrorBoundaryProps {
  widgetTitle: string;
  children: ReactNode;
}

interface WidgetErrorBoundaryState {
  hatFehler: boolean;
}

/**
 * Isoliert einzelne Plugin-Widgets auf dem Start-Hub (#33), damit ein fehlerhaftes
 * Drittanbieter-Widget niemals den gesamten Hub abstürzen lässt.
 */
class WidgetErrorBoundary extends Component<WidgetErrorBoundaryProps, WidgetErrorBoundaryState> {
  state: WidgetErrorBoundaryState = { hatFehler: false };

  static getDerivedStateFromError(): WidgetErrorBoundaryState {
    return { hatFehler: true };
  }

  render() {
    if (this.state.hatFehler) {
      return (
        <div className="sl-card border-sl-danger/40 text-xs text-sl-danger-text">
          Widget „{this.props.widgetTitle}“ konnte nicht geladen werden.
        </div>
      );
    }
    return this.props.children;
  }
}

export interface HubHomeWidgetEintrag {
  plugin: SidelinePlugin;
  widget: PluginHomeWidgetDef;
  ctx: PluginLaufzeitKontext;
}

interface SidelineHubViewProps {
  activeScope: ActiveScope;
  aktivePlugins: SidelinePlugin[];
  homeWidgets?: HubHomeWidgetEintrag[];
  aktiverClub: SessionClubDTO | null;
  aktivesTeam: SessionTeamDTO | null;
  verfuegbareUserModule?: VerfuegbaresUserModulDTO[];
  aktiveUserModulIds?: PluginId[];
  istSysadmin: boolean;
  darfClubAdmin: boolean;
  onModulOeffnen: (pluginId: PluginId) => void;
  onPersoenlichesModulUmschalten?: (pluginId: PluginId, enabled: boolean) => Promise<void>;
  onClubModuleOeffnen: () => void;
  onSystemOeffnen: () => void;
}

const ICON_MAP: Record<PluginIconName, typeof Film> = {
  film: Film,
  'book-open': BookOpen,
  'clipboard-check': ClipboardCheck,
  layers: Layers,
  puzzle: Puzzle,
  users: Users,
  'hard-drive': HardDrive,
  mail: Mail,
  store: Store,
  'git-branch': GitBranch,
  shield: Shield,
};

/**
 * Ebene 1 — Start-Hub:
 * - Zeigt Kacheln für freigeschaltete Fach-Plugins (`surface === 'app'`) im aktiven Scope
 *   (persönlicher Bereich „Mein Bereich“, Verein oder Team).
 * - Rendert registrierte `home:widget`-Karten isoliert über ErrorBoundaries (#33).
 */
export function SidelineHubView({
  activeScope,
  aktivePlugins,
  homeWidgets = [],
  aktiverClub,
  aktivesTeam,
  verfuegbareUserModule = [],
  aktiveUserModulIds = [],
  istSysadmin,
  darfClubAdmin,
  onModulOeffnen,
  onPersoenlichesModulUmschalten,
  onClubModuleOeffnen,
  onSystemOeffnen,
}: SidelineHubViewProps) {
  const appPlugins = aktivePlugins.filter(
    (plugin) => plugin.manifest.navigation.surface === 'app' && Boolean(plugin.HauptAnsicht)
  );
  const istUserScope = activeScope.type === 'user';
  const aktiveUserSet = new Set(aktiveUserModulIds);

  return (
    <section aria-label="Start-Hub" className="mx-auto max-w-5xl space-y-6 py-4 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-sl-border pb-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-sl-heading">
            {istUserScope
              ? 'Mein Bereich'
              : aktivesTeam
                ? aktivesTeam.name
                : aktiverClub
                  ? aktiverClub.name
                  : 'Arbeitsbereich'}
          </h1>
          <p className="mt-1 text-xs text-sl-muted">
            {istUserScope
              ? 'Persönlicher Arbeitsbereich · Aktivierte Module & Widgets'
              : aktiverClub && aktivesTeam
                ? `${aktiverClub.name} · Aktivierte Module`
                : 'Wähle ein freigeschaltetes Modul aus.'}
          </p>
        </div>
        {!istUserScope && aktivesTeam && (
          <div className="font-mono text-xs text-sl-subtle">
            Rolle: {aktivesTeam.effektiveTeamRolle}
            {aktivesTeam.groups.length > 0 ? ` · ${aktivesTeam.groups.join(', ')}` : ''}
          </div>
        )}
      </div>

      {/* Erweiterungs-Slot: home:widget (#33) */}
      {homeWidgets.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {homeWidgets.map(({ plugin, widget, ctx }) => {
            const WidgetComp = plugin.HomeWidget;
            if (!WidgetComp) return null;
            return (
              <div
                key={`${plugin.manifest.id}:${widget.id}`}
                className={widget.size === 'lg' ? 'md:col-span-2' : ''}
              >
                <WidgetErrorBoundary widgetTitle={widget.title}>
                  <div className="sl-panel space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-sl-border pb-2">
                      <h2 className="text-xs font-semibold text-sl-heading">{widget.title}</h2>
                      <span className="font-mono text-[10px] text-sl-subtle">
                        {plugin.manifest.name}
                      </span>
                    </div>
                    <WidgetComp
                      widgetId={widget.id}
                      ctx={ctx}
                      openPlugin={(routeSegment) => {
                        onModulOeffnen(plugin.manifest.id);
                        if (routeSegment ?? widget.routeSegment) {
                          ctx.navigateToView(routeSegment ?? widget.routeSegment ?? '');
                        }
                      }}
                    />
                  </div>
                </WidgetErrorBoundary>
              </div>
            );
          })}
        </div>
      )}

      {appPlugins.length === 0 ? (
        <div className="sl-panel p-8 text-center">
          <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-sl-md border border-sl-border bg-sl-canvas text-sl-muted">
            <Puzzle className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-sl-heading">
            {istUserScope
              ? 'Noch keine persönlichen Module aktiviert'
              : 'Noch keine Fach-Module aktiviert'}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-sl-muted">
            {istUserScope
              ? verfuegbareUserModule.length > 0
                ? 'Aktiviere unten ein für den persönlichen Bereich freigegebenes Modul.'
                : 'Aktuell sind keine Module für den persönlichen Bereich installiert.'
              : darfClubAdmin
                ? 'Aktiviere installierte Fachmodule unter Verein → Module für diesen Verein oder einzelne Teams.'
                : istSysadmin
                  ? 'Installiere System- oder Fach-Plugins über die System-Administration oder konfiguriere CORE_BOOTSTRAP_PLUGINS.'
                  : 'Für diesen Verein oder dieses Team wurden noch keine Module freigeschaltet.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {!istUserScope && darfClubAdmin && (
              <button
                type="button"
                onClick={onClubModuleOeffnen}
                className="sl-btn-primary text-xs"
              >
                <span>Module im Verein verwalten</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            {istSysadmin && (
              <button
                type="button"
                onClick={onSystemOeffnen}
                className="sl-btn-secondary text-xs"
              >
                <span>System-Administration öffnen</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {appPlugins.map((plugin) => {
            const { manifest } = plugin;
            const Icon = ICON_MAP[manifest.icon] ?? Puzzle;

            return (
              <button
                key={manifest.id}
                type="button"
                onClick={() => onModulOeffnen(manifest.id)}
                className="sl-card sl-card-interactive group flex min-h-[172px] flex-col justify-between text-left"
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="rounded-sl-md border border-sl-border bg-sl-canvas p-2.5 text-sl-accent">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-[11px] text-sl-subtle tabular-nums">
                      v{manifest.version}
                    </span>
                  </div>

                  <h2 className="mt-4 font-display text-base text-sl-heading group-hover:text-sl-accent">
                    {manifest.name}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-sl-muted">
                    {manifest.kurzbeschreibung}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-end">
                  <ArrowRight
                    className="h-4 w-4 text-sl-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-sl-accent"
                    aria-hidden="true"
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Persönliche Modul-Verwaltung im user-Scope (#31) */}
      {istUserScope && verfuegbareUserModule.length > 0 && onPersoenlichesModulUmschalten && (
        <div className="sl-panel space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-sl-heading">
              Verfügbare persönliche Module
            </h2>
            <p className="mt-0.5 text-xs text-sl-muted">
              Aktiviere oder deaktiviere Module für deinen persönlichen Bereich.
            </p>
          </div>
          <div className="divide-y divide-sl-border">
            {verfuegbareUserModule.map((mod) => {
              const aktiv = aktiveUserSet.has(mod.pluginId);
              return (
                <div
                  key={mod.pluginId}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div>
                    <div className="text-xs font-semibold text-sl-heading">
                      {mod.name}{' '}
                      <span className="font-mono text-[11px] font-normal text-sl-subtle">
                        v{mod.version}
                      </span>
                    </div>
                    <p className="text-[11px] text-sl-muted">{mod.kurzbeschreibung}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onPersoenlichesModulUmschalten(mod.pluginId, !aktiv)}
                    className={`rounded-md border px-3 py-1 text-xs font-medium ${
                      aktiv
                        ? 'border-sl-success/50 bg-sl-success/10 text-sl-success-text'
                        : 'border-sl-border bg-sl-canvas text-sl-muted hover:text-sl-heading'
                    }`}
                  >
                    {aktiv ? 'Aktiviert' : 'Aktivieren'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
