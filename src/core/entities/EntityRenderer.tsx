import { Component, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Lock,
  Trash2,
} from 'lucide-react';
import type {
  EntityDisplayMode,
  EntityLinkConfig,
  EntityLiveSessionBridge,
  PluginLaufzeitKontext,
  ResolvedEntitySummary,
  SidelinePlugin,
} from '../../sdk/plugin.ts';
import { parseSidelineUri } from '../../shared/sidelineUri.ts';
import type { ScopeTyp } from '../../shared/types.ts';
import { coreApi } from '../apiClient.ts';
import { holePluginIcon } from '../layout/pluginUiHelpers.ts';
import {
  formatiereBezugskontextLabel,
  istSichereThumbnailUrl,
  leseSynthetischeWidgetUri,
} from './entityHelpers.ts';

interface EntityEmbedErrorBoundaryProps {
  titel: string;
  children: ReactNode;
}

interface EntityEmbedErrorBoundaryState {
  hatFehler: boolean;
}

class EntityEmbedErrorBoundary extends Component<
  EntityEmbedErrorBoundaryProps,
  EntityEmbedErrorBoundaryState
> {
  state: EntityEmbedErrorBoundaryState = { hatFehler: false };

  static getDerivedStateFromError(): EntityEmbedErrorBoundaryState {
    return { hatFehler: true };
  }

  render() {
    if (this.state.hatFehler) {
      return (
        <div className="sl-card border-sl-danger/40 text-xs text-sl-danger-text">
          Inhalt „{this.props.titel}“ konnte nicht dargestellt werden.
        </div>
      );
    }
    return this.props.children;
  }
}

export interface EntityRendererProps {
  uri: string;
  mode?: EntityDisplayMode;
  scopeType: ScopeTyp;
  scopeId: string;
  config?: EntityLinkConfig;
  resolved?: ResolvedEntitySummary | null;
  createdBy?: string;
  liveSession?: EntityLiveSessionBridge;
  plugin?: SidelinePlugin | null;
  pluginCtx?: PluginLaufzeitKontext | null;
  onOpenUri?: (uri: string) => void;
  onOpenPlugin?: (pluginId: string, routeSegment?: string) => void;
  onRemove?: () => void;
  headerActions?: ReactNode;
}

/**
 * Universeller Core-Renderer für jede `sideline://`-Entity-URI:
 * 1) Synthetische Legacy-HomeWidgets (`widget`) -> native `HomeWidget`
 * 2) Plugins mit nativer `EntityEmbed`-Komponente -> isolierte `EntityEmbed`
 * 3) Core-Fallback-Rendering (`chip` | `card` | `embed` | `stage`) anhand von `ResolvedEntitySummary`
 */
export function EntityRenderer({
  uri,
  mode = 'card',
  scopeType,
  scopeId,
  config,
  resolved: preResolved,
  createdBy,
  liveSession,
  plugin,
  pluginCtx,
  onOpenUri,
  onOpenPlugin,
  onRemove,
  headerActions,
}: EntityRendererProps) {
  const parsed = useMemo(() => parseSidelineUri(uri), [uri]);
  const legacyWidgetRef = useMemo(() => leseSynthetischeWidgetUri(uri), [uri]);
  const [lokalAufgeloest, setLokalAufgeloest] = useState<ResolvedEntitySummary | null>(
    preResolved ?? null
  );
  const [laedt, setLaedt] = useState(false);

  useEffect(() => {
    if (preResolved !== undefined) {
      setLokalAufgeloest(preResolved);
      return;
    }
    if (!parsed || legacyWidgetRef) return;

    let abgebrochen = false;
    setLaedt(true);
    void coreApi
      .loeseEntitiesAuf({
        scopeType,
        scopeId,
        items: [
          {
            uri,
            config,
            subjectMode: config?.subjectMode,
            subjectUserUuid: config?.subjectUserUuid ?? null,
            createdBy,
          },
        ],
      })
      .then((res) => {
        if (!abgebrochen) {
          setLokalAufgeloest(res.entities[uri] ?? null);
        }
      })
      .catch(() => {
        if (!abgebrochen) {
          setLokalAufgeloest(null);
        }
      })
      .finally(() => {
        if (!abgebrochen) setLaedt(false);
      });

    return () => {
      abgebrochen = true;
    };
  }, [preResolved, parsed, legacyWidgetRef, scopeType, scopeId, uri, config, createdBy]);

  const resolved = preResolved !== undefined ? preResolved : lokalAufgeloest;
  const bezugsLabel =
    parsed && (parsed.entityType === 'preset' || parsed.entityType === 'widget')
      ? formatiereBezugskontextLabel(config, scopeType)
      : null;

  const handleOpenFull = () => {
    if (resolved?.routeSegment && onOpenPlugin && parsed) {
      onOpenPlugin(parsed.pluginSlug, resolved.routeSegment);
      return;
    }
    if (onOpenUri) {
      onOpenUri(uri);
    } else if (pluginCtx?.navigateToUri) {
      pluginCtx.navigateToUri(uri);
    }
  };

  // 1) Rückwärtskompatibilität: Legacy-HomeWidget als Pin
  if (legacyWidgetRef && plugin?.HomeWidget && pluginCtx) {
    const WidgetComp = plugin.HomeWidget;
    const widgetDef = (plugin.manifest.widgets ?? []).find(
      (w) => w.id === legacyWidgetRef.widgetId
    );
    const titel = config?.titleOverride?.trim() || widgetDef?.title || plugin.manifest.name;

    return (
      <EntityEmbedErrorBoundary titel={titel}>
        <div className="sl-panel space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-sl-border pb-2">
            <div className="min-w-0">
              <h3 className="truncate text-xs font-semibold text-sl-heading">{titel}</h3>
              <div className="flex items-center gap-1.5 text-[11px] text-sl-subtle">
                <span className="truncate">{plugin.manifest.name}</span>
                {bezugsLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{bezugsLabel}</span>
                  </>
                )}
              </div>
            </div>
            {(headerActions || onRemove) && (
              <div className="flex shrink-0 items-center gap-1">
                {headerActions}
                {onRemove && (
                  <button
                    type="button"
                    onClick={onRemove}
                    title="Entfernen"
                    aria-label={`${titel} entfernen`}
                    className="rounded-sl-sm p-1 text-sl-subtle hover:bg-sl-canvas hover:text-sl-danger-text"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
          <WidgetComp
            widgetId={legacyWidgetRef.widgetId}
            ctx={pluginCtx}
            openPlugin={(routeSegment) => {
              if (onOpenPlugin) {
                onOpenPlugin(plugin.manifest.id, routeSegment ?? widgetDef?.routeSegment);
              } else if (routeSegment ?? widgetDef?.routeSegment) {
                pluginCtx.navigateToView(routeSegment ?? widgetDef?.routeSegment ?? '');
              }
            }}
          />
        </div>
      </EntityEmbedErrorBoundary>
    );
  }

  // 2) Native Plugin-`EntityEmbed`-Komponente (wenn erreichbar)
  if (parsed && plugin?.EntityEmbed && pluginCtx && resolved?.accessible !== false) {
    const EmbedComp = plugin.EntityEmbed;
    const titel =
      config?.titleOverride?.trim() || resolved?.title || plugin.manifest.name;
    const resolvedSubjectUserUuid =
      config?.subjectMode === 'viewer'
        ? pluginCtx.user.uuid
        : config?.subjectMode === 'pin_creator'
          ? createdBy ?? pluginCtx.user.uuid
          : config?.subjectMode === 'member'
            ? config.subjectUserUuid ?? null
            : null;

    const embedNode = (
      <EntityEmbedErrorBoundary titel={titel}>
        <EmbedComp
          uri={uri}
          entityType={parsed.entityType}
          entityId={parsed.id}
          kind={parsed.entityType === 'preset' ? 'preset' : 'item'}
          mode={mode}
          config={config}
          resolved={resolved}
          subjectMode={config?.subjectMode}
          subjectUserUuid={resolvedSubjectUserUuid}
          liveSession={liveSession}
          ctx={pluginCtx}
          onOpenFull={handleOpenFull}
        />
      </EntityEmbedErrorBoundary>
    );

    if (mode === 'chip' || mode === 'stage') {
      return (
        <div className="inline-flex max-w-full items-center gap-1">
          {embedNode}
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              title="Entfernen"
              aria-label={`${titel} entfernen`}
              className="rounded-sl-sm p-1 text-sl-subtle hover:bg-sl-canvas hover:text-sl-danger-text"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      );
    }

    if (headerActions || onRemove || bezugsLabel) {
      return (
        <div className="sl-panel space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-sl-border pb-2">
            <div className="min-w-0">
              <h3 className="truncate text-xs font-semibold text-sl-heading">{titel}</h3>
              <div className="flex items-center gap-1.5 text-[11px] text-sl-subtle">
                <span className="truncate">{resolved?.badge ?? plugin.manifest.name}</span>
                {bezugsLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{bezugsLabel}</span>
                  </>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {headerActions}
              <button
                type="button"
                onClick={handleOpenFull}
                title="Öffnen"
                aria-label={`${titel} öffnen`}
                className="rounded-sl-sm p-1 text-sl-subtle hover:bg-sl-canvas hover:text-sl-accent"
              >
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {onRemove && (
                <button
                  type="button"
                  onClick={onRemove}
                  title="Entfernen"
                  aria-label={`${titel} entfernen`}
                  className="rounded-sl-sm p-1 text-sl-subtle hover:bg-sl-canvas hover:text-sl-danger-text"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          {embedNode}
        </div>
      );
    }

    return embedNode;
  }

  // 3) Ladezustand
  if (laedt && !resolved) {
    return (
      <div className="sl-card animate-pulse space-y-2 py-3">
        <div className="h-3.5 w-1/3 rounded bg-sl-border/60" />
        <div className="h-3 w-2/3 rounded bg-sl-border/40" />
      </div>
    );
  }

  // 4) Nicht verfügbar / Kein Zugriff / Modul deaktiviert
  if (resolved && !resolved.accessible) {
    const istGesperrt = resolved.unavailableReason === 'FORBIDDEN';
    const grundText =
      resolved.subtitle ||
      (istGesperrt
        ? 'Für diesen Inhalt liegt keine Freigabe vor.'
        : resolved.unavailableReason === 'PLUGIN_DISABLED'
          ? 'Das zugehörige Modul ist in diesem Bereich nicht aktiv.'
          : resolved.unavailableReason === 'TIMEOUT'
            ? 'Zeitüberschreitung beim Laden des Inhalts.'
            : 'Dieser Inhalt ist nicht mehr verfügbar.');

    return (
      <div className="sl-card flex items-center justify-between gap-3 border-sl-border/80 bg-sl-canvas/60 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-surface text-sl-subtle">
            {istGesperrt ? (
              <Lock className="h-4 w-4" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-sl-muted">{resolved.title}</div>
            <div className="truncate text-[11px] text-sl-subtle">{grundText}</div>
          </div>
        </div>
        {(headerActions || onRemove) && (
          <div className="flex shrink-0 items-center gap-1">
            {headerActions}
            {onRemove && (
              <button
                type="button"
                onClick={onRemove}
                title="Entfernen"
                aria-label="Verknüpfung entfernen"
                className="rounded-sl-sm p-1 text-sl-subtle hover:bg-sl-surface hover:text-sl-danger-text"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // 5) Generisches Core-Fallback (`chip` | `card` | `embed` | `stage`)
  const titel =
    config?.titleOverride?.trim() ||
    resolved?.title ||
    (parsed ? `${parsed.pluginSlug} · ${parsed.entityType}` : uri);
  const subtitle = resolved?.subtitle;
  const badge = resolved?.badge || plugin?.manifest.name || parsed?.pluginSlug;
  const Icon = holePluginIcon(resolved?.icon ?? plugin?.manifest.icon ?? 'layers');
  const safeThumb = istSichereThumbnailUrl(resolved?.thumbnailUrl);

  if (mode === 'chip') {
    return (
      <span className="inline-flex max-w-full items-center gap-1.5 rounded-sl-sm border border-sl-border bg-sl-surface px-2.5 py-1 text-xs text-sl-heading">
        <button
          type="button"
          onClick={handleOpenFull}
          className="inline-flex min-w-0 items-center gap-1.5 text-left hover:text-sl-accent"
        >
          <Icon className="h-3.5 w-3.5 shrink-0 text-sl-accent" aria-hidden="true" />
          <span className="truncate font-medium">{titel}</span>
          {badge && <span className="shrink-0 text-[11px] text-sl-subtle">· {badge}</span>}
        </button>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            title="Entfernen"
            aria-label={`${titel} entfernen`}
            className="ml-0.5 rounded p-0.5 text-sl-subtle hover:text-sl-danger-text"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </span>
    );
  }

  return (
    <div className="sl-panel flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {safeThumb ? (
            <img
              src={safeThumb}
              alt=""
              className="h-12 w-16 shrink-0 rounded-sl-sm border border-sl-border object-cover"
              loading="lazy"
            />
          ) : (
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-canvas text-sl-accent">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-sl-subtle">
              {badge && <span>{badge}</span>}
              {bezugsLabel && (
                <>
                  {badge && <span aria-hidden="true">·</span>}
                  <span>{bezugsLabel}</span>
                </>
              )}
            </div>
            <h3 className="truncate text-xs font-semibold text-sl-heading">{titel}</h3>
            {subtitle && (
              <p className="line-clamp-2 text-xs leading-relaxed text-sl-muted">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {headerActions}
          <button
            type="button"
            onClick={handleOpenFull}
            title="Öffnen"
            aria-label={`${titel} öffnen`}
            className="rounded-sl-sm p-1 text-sl-subtle hover:bg-sl-canvas hover:text-sl-accent"
          >
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              title="Entfernen"
              aria-label={`${titel} entfernen`}
              className="rounded-sl-sm p-1 text-sl-subtle hover:bg-sl-canvas hover:text-sl-danger-text"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {resolved?.summaryFields && resolved.summaryFields.length > 0 && (
        <dl className="grid grid-cols-2 gap-2 border-t border-sl-border/70 pt-2.5 sm:grid-cols-3">
          {resolved.summaryFields.map((field, idx) => (
            <div key={`${field.label}-${idx}`} className="min-w-0">
              <dt className="truncate text-[10px] font-medium uppercase tracking-wide text-sl-subtle">
                {field.label}
              </dt>
              <dd className="truncate text-xs font-medium text-sl-heading">{field.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
