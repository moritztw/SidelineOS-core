import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Columns2,
  FolderTree,
  Maximize2,
  Pin,
  Plus,
  Settings,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import type {
  EntityLinkConfig,
  EntityLinkRecord,
  OpenEntityPickerOptions,
  PluginHomeWidgetDef,
  PluginLaufzeitKontext,
  ResolvedEntitySummary,
  SidelinePlugin,
} from '../../sdk/plugin.ts';
import {
  baueHomeSourceUri,
  formatSidelineUri,
  parseSidelineUri,
} from '../../shared/sidelineUri.ts';
import {
  MAX_SPACE_DEPTH,
  holeSpaceKindLabel,
  holeSpaceRollenLabel,
  type ActiveScope,
  type PluginId,
} from '../../shared/types.ts';
import {
  coreApi,
  type SessionSpaceDTO,
  type VerfuegbaresUserModulDTO,
} from '../apiClient.ts';
import { EntityRenderer } from '../entities/EntityRenderer.tsx';
import {
  gruppiereAppPluginsNachSektion,
  holePluginIcon,
  ordneSpacesHierarchisch,
} from '../layout/pluginUiHelpers.ts';

export interface HubHomeWidgetEintrag {
  plugin: SidelinePlugin;
  widget: PluginHomeWidgetDef;
  ctx: PluginLaufzeitKontext;
}

interface DefaultPinEintrag {
  key: string;
  targetUri: string;
  pluginId: PluginId;
  span: 'half' | 'full';
  config: EntityLinkConfig;
}

export interface HubPickerRequestOptions extends OpenEntityPickerOptions {
  showSpanSelector?: boolean;
  pinnableOnly?: boolean;
}

interface SidelineHubViewProps {
  activeScope: ActiveScope;
  aktivePlugins: SidelinePlugin[];
  homeWidgets?: HubHomeWidgetEintrag[];
  pluginsById?: Map<PluginId, SidelinePlugin>;
  getPluginCtx?: (pluginId: PluginId) => PluginLaufzeitKontext | null;
  spaces: SessionSpaceDTO[];
  aktiverSpace: SessionSpaceDTO | null;
  verfuegbareUserModule?: VerfuegbaresUserModulDTO[];
  aktiveUserModulIds?: PluginId[];
  istSysadmin: boolean;
  darfSpaceAdmin: boolean;
  onSpaceWechseln: (spaceId: string) => void;
  onNeuerSpace: (parentSpaceId?: string | null) => void;
  onMitgliederOeffnen: () => void;
  onModulOeffnen: (pluginId: PluginId, routeSegment?: string) => void;
  onOpenUri?: (uri: string) => void;
  onOpenEntityPicker?: (options: HubPickerRequestOptions) => void;
  onPersoenlichesModulUmschalten?: (pluginId: PluginId, enabled: boolean) => Promise<void>;
  onSpaceEinstellungenOeffnen: () => void;
  onSystemOeffnen: () => void;
}

/**
 * Space-zentrierte Startseite für „Mein Bereich“ (`user`) und Space-Arbeitsbereiche (`space`).
 * Unterstützt unbegrenzt viele angeheftete Entities & Presets (`core.entity_links`, `relation = 'pin'`)
 * bei voller Rückwärtskompatibilität zu bestehenden `HomeWidget`-Plugins.
 */
export function SidelineHubView({
  activeScope,
  aktivePlugins,
  homeWidgets = [],
  pluginsById,
  getPluginCtx,
  spaces,
  aktiverSpace,
  verfuegbareUserModule = [],
  aktiveUserModulIds = [],
  istSysadmin,
  darfSpaceAdmin,
  onSpaceWechseln,
  onNeuerSpace,
  onMitgliederOeffnen,
  onModulOeffnen,
  onOpenUri,
  onOpenEntityPicker,
  onPersoenlichesModulUmschalten,
  onSpaceEinstellungenOeffnen,
  onSystemOeffnen,
}: SidelineHubViewProps) {
  const [persoenlicheFunktionenOffen, setPersoenlicheFunktionenOffen] = useState(false);

  const istUserScope = activeScope.type === 'user';
  const homeSourceUri = useMemo(
    () => baueHomeSourceUri(activeScope.type, activeScope.id),
    [activeScope.type, activeScope.id]
  );

  const darfAnheften = useMemo(() => {
    if (!onOpenEntityPicker) return false;
    if (istUserScope) return true;
    if (!aktiverSpace || aktiverSpace.status !== 'ACTIVE') return false;
    return aktiverSpace.effectiveRole === 'SPACE_ADMIN' || aktiverSpace.effectiveRole === 'STAFF';
  }, [onOpenEntityPicker, istUserScope, aktiverSpace]);

  // Anpassbare Pins aus core.entity_links
  const [pinLinks, setPinLinks] = useState<EntityLinkRecord[]>([]);
  const [pinResolved, setPinResolved] = useState<Record<string, ResolvedEntitySummary>>({});
  const [pinCustomized, setPinCustomized] = useState(false);
  const [pinFehler, setPinFehler] = useState<string | null>(null);
  const [pinBeschaeftigt, setPinBeschaeftigt] = useState(false);

  const ladePins = useCallback(async () => {
    setPinFehler(null);
    try {
      const res = await coreApi.listeEntityLinks({
        scopeType: activeScope.type,
        scopeId: activeScope.id,
        sourceUri: homeSourceUri,
        relation: 'pin',
        includeResolved: true,
      });
      setPinLinks(res.links);
      setPinResolved(res.resolved);
      setPinCustomized(res.customized);
    } catch {
      // Fallback auf unmodifizierte Defaults, ohne die Startseite zu blockieren
      setPinLinks([]);
      setPinResolved({});
      setPinCustomized(false);
    }
  }, [activeScope.type, activeScope.id, homeSourceUri]);

  useEffect(() => {
    void ladePins();
  }, [ladePins]);

  // Initiale Defaults (solange der Nutzer/Space noch nicht manuell angepasst hat):
  // 1) Manifest-Presets mit defaultPinned === true
  // 2) Legacy HomeWidgets als synthetische widget-URIs
  const defaultPinKandidaten = useMemo<DefaultPinEintrag[]>(() => {
    const liste: DefaultPinEintrag[] = [];
    const gesehen = new Set<string>();

    for (const plugin of aktivePlugins) {
      for (const def of plugin.manifest.entities ?? []) {
        if (def.kind !== 'preset' || !def.defaultPinned || !def.presetId) continue;
        if (def.scopes && !def.scopes.includes(activeScope.type)) continue;
        const targetUri = formatSidelineUri({
          pluginSlug: plugin.manifest.id,
          entityType: 'preset',
          id: def.presetId,
        });
        if (gesehen.has(targetUri)) continue;
        gesehen.add(targetUri);
        const defaultSubject =
          def.defaultSubjectMode ?? (activeScope.type === 'space' ? 'space' : 'viewer');
        const span = def.defaultSpan ?? 'half';
        liste.push({
          key: `default:${targetUri}`,
          targetUri,
          pluginId: plugin.manifest.id,
          span,
          config: { subjectMode: defaultSubject, span },
        });
      }
    }

    for (const { plugin, widget } of homeWidgets) {
      const targetUri = formatSidelineUri({
        pluginSlug: plugin.manifest.id,
        entityType: 'widget',
        id: widget.id,
      });
      if (gesehen.has(targetUri)) continue;
      gesehen.add(targetUri);
      const span = widget.size === 'lg' ? 'full' : 'half';
      liste.push({
        key: `default:${targetUri}`,
        targetUri,
        pluginId: plugin.manifest.id,
        span,
        config: {
          subjectMode: activeScope.type === 'space' ? 'space' : 'viewer',
          span,
        },
      });
    }

    return liste;
  }, [aktivePlugins, homeWidgets, activeScope.type]);

  const effectivePluginsById = useMemo(() => {
    if (pluginsById) return pluginsById;
    const map = new Map<PluginId, SidelinePlugin>();
    for (const p of aktivePlugins) map.set(p.manifest.id, p);
    for (const hw of homeWidgets) map.set(hw.plugin.manifest.id, hw.plugin);
    return map;
  }, [pluginsById, aktivePlugins, homeWidgets]);

  const homeWidgetCtxMap = useMemo(() => {
    const map = new Map<PluginId, PluginLaufzeitKontext>();
    for (const hw of homeWidgets) {
      if (!map.has(hw.plugin.manifest.id)) {
        map.set(hw.plugin.manifest.id, hw.ctx);
      }
    }
    return map;
  }, [homeWidgets]);

  const resolvePluginCtx = useCallback(
    (pluginId: PluginId): PluginLaufzeitKontext | null => {
      return getPluginCtx?.(pluginId) ?? homeWidgetCtxMap.get(pluginId) ?? null;
    },
    [getPluginCtx, homeWidgetCtxMap]
  );

  // Materialisiert einmalig die bisherigen Default-Pins in core.entity_links vor der ersten Anpassung
  const materialisiereDefaultsFallsNoetig = useCallback(async (): Promise<EntityLinkRecord[]> => {
    if (pinCustomized) return pinLinks;
    const erstellt: EntityLinkRecord[] = [];
    for (let i = 0; i < defaultPinKandidaten.length; i++) {
      const cand = defaultPinKandidaten[i];
      const res = await coreApi.erstelleEntityLink({
        scopeType: activeScope.type,
        scopeId: activeScope.id,
        sourceUri: homeSourceUri,
        targetUri: cand.targetUri,
        relation: 'pin',
        displayMode: 'card',
        sortOrder: i,
        config: cand.config,
      });
      erstellt.push(res.link);
    }
    setPinLinks(erstellt);
    setPinCustomized(true);
    return erstellt;
  }, [pinCustomized, pinLinks, defaultPinKandidaten, activeScope.type, activeScope.id, homeSourceUri]);

  const handlePinHinzufuegen = () => {
    if (!onOpenEntityPicker || !darfAnheften) return;
    onOpenEntityPicker({
      allowedKinds: ['preset', 'item'],
      defaultDisplayMode: 'card',
      spaceId: activeScope.type === 'space' ? activeScope.id : null,
      title: istUserScope ? 'In „Mein Bereich“ anheften' : 'Im Space anheften',
      showSpanSelector: true,
      pinnableOnly: true,
      onSelect: async (selection) => {
        setPinBeschaeftigt(true);
        setPinFehler(null);
        try {
          const basis = await materialisiereDefaultsFallsNoetig();
          await coreApi.erstelleEntityLink({
            scopeType: activeScope.type,
            scopeId: activeScope.id,
            sourceUri: homeSourceUri,
            targetUri: selection.uri,
            relation: 'pin',
            displayMode: selection.displayMode,
            sortOrder: basis.length,
            config: selection.config,
          });
          await ladePins();
        } catch (err) {
          setPinFehler(err instanceof Error ? err.message : 'Inhalt konnte nicht angeheftet werden.');
          throw err;
        } finally {
          setPinBeschaeftigt(false);
        }
      },
    });
  };

  const handlePinEntfernen = async (index: number) => {
    if (!darfAnheften || pinBeschaeftigt) return;
    setPinBeschaeftigt(true);
    setPinFehler(null);
    try {
      const basis = await materialisiereDefaultsFallsNoetig();
      const ziel = basis[index];
      if (!ziel) return;
      await coreApi.loescheEntityLink(ziel.id);
      await ladePins();
    } catch (err) {
      setPinFehler(err instanceof Error ? err.message : 'Pin konnte nicht entfernt werden.');
    } finally {
      setPinBeschaeftigt(false);
    }
  };

  const handlePinVerschieben = async (index: number, richtung: -1 | 1) => {
    if (!darfAnheften || pinBeschaeftigt) return;
    setPinBeschaeftigt(true);
    setPinFehler(null);
    try {
      const basis = await materialisiereDefaultsFallsNoetig();
      const zielIndex = index + richtung;
      if (zielIndex < 0 || zielIndex >= basis.length) return;
      const neu = [...basis];
      const [element] = neu.splice(index, 1);
      neu.splice(zielIndex, 0, element);
      await coreApi.sortiereEntityLinks({
        scopeType: activeScope.type,
        scopeId: activeScope.id,
        sourceUri: homeSourceUri,
        relation: 'pin',
        orderedIds: neu.map((l) => l.id),
      });
      await ladePins();
    } catch (err) {
      setPinFehler(err instanceof Error ? err.message : 'Reihenfolge konnte nicht gespeichert werden.');
    } finally {
      setPinBeschaeftigt(false);
    }
  };

  const handlePinBreiteUmschalten = async (index: number) => {
    if (!darfAnheften || pinBeschaeftigt) return;
    setPinBeschaeftigt(true);
    setPinFehler(null);
    try {
      const basis = await materialisiereDefaultsFallsNoetig();
      const ziel = basis[index];
      if (!ziel) return;
      const naechsteBreite: 'half' | 'full' = ziel.config.span === 'full' ? 'half' : 'full';
      await coreApi.aktualisiereEntityLink(ziel.id, {
        config: { ...ziel.config, span: naechsteBreite },
      });
      await ladePins();
    } catch (err) {
      setPinFehler(err instanceof Error ? err.message : 'Breite konnte nicht geändert werden.');
    } finally {
      setPinBeschaeftigt(false);
    }
  };

  const sichtbarePins = useMemo(() => {
    if (pinCustomized) {
      return pinLinks.map((link) => ({
        key: link.id,
        targetUri: link.targetUri,
        displayMode: link.displayMode,
        config: link.config,
        createdBy: link.createdBy,
        span: link.config.span === 'full' ? ('full' as const) : ('half' as const),
        resolved: pinResolved[link.targetUri],
      }));
    }
    return defaultPinKandidaten.map((cand) => ({
      key: cand.key,
      targetUri: cand.targetUri,
      displayMode: 'card' as const,
      config: cand.config,
      createdBy: undefined,
      span: cand.span,
      resolved: undefined,
    }));
  }, [pinCustomized, pinLinks, pinResolved, defaultPinKandidaten]);

  const aktiveUserSet = useMemo(() => new Set(aktiveUserModulIds), [aktiveUserModulIds]);
  const sektionen = useMemo(() => gruppiereAppPluginsNachSektion(aktivePlugins), [aktivePlugins]);
  const hatAktiveBereiche = sektionen.length > 0;

  const aktiveSpacesHierarchisch = useMemo(
    () => ordneSpacesHierarchisch(spaces.filter((s) => s.status !== 'ARCHIVED')),
    [spaces]
  );

  const direkteSubspaces = useMemo(() => {
    if (istUserScope || !aktiverSpace) return [];
    return spaces
      .filter((s) => s.parentSpaceId === aktiverSpace.id && s.status !== 'ARCHIVED')
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }, [istUserScope, aktiverSpace, spaces]);

  const kannSubspaceAnlegen =
    !istUserScope &&
    darfSpaceAdmin &&
    aktiverSpace !== null &&
    aktiverSpace.status === 'ACTIVE' &&
    aktiverSpace.depth < MAX_SPACE_DEPTH;

  return (
    <section aria-label="Übersicht" className="mx-auto max-w-5xl space-y-8">
      {/* Kopfzeile */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-sl-border pb-4">
        <div className="min-w-0 space-y-1">
          <h1 className="font-display text-xl font-semibold text-sl-heading">
            {istUserScope
              ? 'Mein Bereich'
              : aktiverSpace
                ? aktiverSpace.name
                : 'Arbeitsbereich'}
          </h1>
          <p className="text-xs text-sl-muted">
            {istUserScope
              ? 'Dein persönlicher Arbeitsbereich und Zugang zu allen deinen Spaces'
              : aktiverSpace
                ? [
                    holeSpaceKindLabel(aktiverSpace.kind),
                    holeSpaceRollenLabel(aktiverSpace.effectiveRole),
                    aktiverSpace.tags.length > 0 ? aktiverSpace.tags.join(', ') : null,
                    aktiverSpace.status === 'ARCHIVED' ? 'Archiviert (Lesemodus)' : null,
                    aktiverSpace.status === 'LOCKED' ? 'Gesperrt (Lesemodus)' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : ''}
          </p>
          {!istUserScope && aktiverSpace?.description && (
            <p className="max-w-2xl pt-1 text-xs leading-relaxed text-sl-primary">
              {aktiverSpace.description}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {darfAnheften && (
            <button
              type="button"
              onClick={handlePinHinzufuegen}
              disabled={pinBeschaeftigt}
              className="sl-btn-secondary text-xs whitespace-nowrap"
            >
              <Pin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Anheften</span>
            </button>
          )}
          {istUserScope ? (
            <button
              type="button"
              onClick={() => onNeuerSpace(null)}
              className="sl-btn-primary text-xs whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Neuen Space erstellen</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onMitgliederOeffnen}
                className="sl-btn-secondary text-xs whitespace-nowrap"
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mitglieder</span>
              </button>
              {darfSpaceAdmin && (
                <button
                  type="button"
                  onClick={onSpaceEinstellungenOeffnen}
                  className="sl-btn-secondary text-xs whitespace-nowrap"
                >
                  <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Einstellungen</span>
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* Angeheftete Inhalte & Presets (`core.entity_links`, unbegrenzte Anzahl) */}
      {(sichtbarePins.length > 0 || pinFehler) && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-sl-heading">
              Angeheftete Inhalte
            </h2>
            {sichtbarePins.length > 0 && (
              <span className="font-mono text-xs text-sl-subtle tabular-nums">
                {sichtbarePins.length}
              </span>
            )}
          </div>

          {pinFehler && (
            <div className="rounded-sl-sm border border-sl-danger/40 bg-sl-danger/10 px-3 py-2 text-xs text-sl-danger-text">
              {pinFehler}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {sichtbarePins.map((pin, index) => {
              const parsed = parseSidelineUri(pin.targetUri);
              const zielPlugin = parsed ? effectivePluginsById.get(parsed.pluginSlug) ?? null : null;
              const zielCtx = parsed ? resolvePluginCtx(parsed.pluginSlug) : null;

              const headerActions = darfAnheften ? (
                <>
                  {index > 0 && (
                    <button
                      type="button"
                      disabled={pinBeschaeftigt}
                      onClick={() => void handlePinVerschieben(index, -1)}
                      title="Nach oben"
                      aria-label="Nach oben verschieben"
                      className="rounded-sl-sm p-1 text-sl-subtle hover:bg-sl-canvas hover:text-sl-heading"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {index < sichtbarePins.length - 1 && (
                    <button
                      type="button"
                      disabled={pinBeschaeftigt}
                      onClick={() => void handlePinVerschieben(index, 1)}
                      title="Nach unten"
                      aria-label="Nach unten verschieben"
                      className="rounded-sl-sm p-1 text-sl-subtle hover:bg-sl-canvas hover:text-sl-heading"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={pinBeschaeftigt}
                    onClick={() => void handlePinBreiteUmschalten(index)}
                    title={pin.span === 'full' ? 'Halbe Breite' : 'Volle Breite'}
                    aria-label={pin.span === 'full' ? 'Auf halbe Breite umschalten' : 'Auf volle Breite umschalten'}
                    className="rounded-sl-sm p-1 text-sl-subtle hover:bg-sl-canvas hover:text-sl-heading"
                  >
                    {pin.span === 'full' ? (
                      <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </>
              ) : undefined;

              return (
                <div
                  key={pin.key}
                  className={pin.span === 'full' ? 'md:col-span-2' : ''}
                >
                  <EntityRenderer
                    uri={pin.targetUri}
                    mode={pin.displayMode}
                    scopeType={activeScope.type}
                    scopeId={activeScope.id}
                    config={pin.config}
                    resolved={pin.resolved}
                    createdBy={pin.createdBy}
                    plugin={zielPlugin}
                    pluginCtx={zielCtx}
                    onOpenUri={onOpenUri}
                    onOpenPlugin={(pluginId, routeSegment) => onModulOeffnen(pluginId, routeSegment)}
                    onRemove={darfAnheften ? () => void handlePinEntfernen(index) : undefined}
                    headerActions={headerActions}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* In „Mein Bereich“: Meine Spaces */}
      {istUserScope && (
        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-sl-heading">Meine Spaces</h2>
            <span className="font-mono text-xs text-sl-subtle tabular-nums">
              {aktiveSpacesHierarchisch.length}
            </span>
          </div>

          {aktiveSpacesHierarchisch.length === 0 ? (
            <div className="sl-panel flex flex-col items-center justify-center py-8 text-center">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-sl-md border border-sl-border bg-sl-canvas text-sl-muted">
                <FolderTree className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-sl-heading">
                Noch kein Space vorhanden
              </h3>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-sl-muted">
                Erstelle einen Space für dein Team, deinen Verein, eine Trainingsgruppe oder ein
                Projekt – oder tritt über einen Einladungslink bei.
              </p>
              <button
                type="button"
                onClick={() => onNeuerSpace(null)}
                className="sl-btn-primary mt-4 text-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ersten Space erstellen</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {aktiveSpacesHierarchisch.map(({ space, pfadNamen }) => (
                <button
                  key={space.id}
                  type="button"
                  onClick={() => onSpaceWechseln(space.id)}
                  className="sl-card sl-card-interactive group flex flex-col justify-between gap-4 text-left"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-canvas text-sl-accent">
                        <FolderTree
                          className="h-4 w-4"
                          style={space.accentColor ? { color: space.accentColor } : undefined}
                          aria-hidden="true"
                        />
                      </span>
                      <span className="text-[11px] text-sl-subtle">
                        {holeSpaceKindLabel(space.kind)}
                      </span>
                    </div>

                    <div className="pt-1">
                      {pfadNamen.length > 0 && (
                        <div className="truncate text-[11px] text-sl-subtle">
                          {pfadNamen.join(' / ')}
                        </div>
                      )}
                      <h3 className="truncate font-display text-sm font-semibold text-sl-heading group-hover:text-sl-accent">
                        {space.name}
                      </h3>
                    </div>

                    {space.description && (
                      <p className="line-clamp-2 text-xs leading-relaxed text-sl-muted">
                        {space.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-sl-border/70 pt-2.5 text-[11px] text-sl-subtle">
                    <span>{holeSpaceRollenLabel(space.effectiveRole)}</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 text-sl-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-sl-accent"
                      aria-hidden="true"
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Aktive fachliche Arbeitsbereiche */}
      <div className="space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-sl-heading">
            {istUserScope ? 'Persönliche Bereiche' : 'Arbeitsbereiche'}
          </h2>
        </div>

        {!hatAktiveBereiche ? (
          <div className="sl-panel py-8 text-center">
            <h3 className="text-sm font-semibold text-sl-heading">
              {istUserScope
                ? 'Noch keine persönlichen Bereiche aktiv'
                : 'Noch keine Arbeitsbereiche freigeschaltet'}
            </h3>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-sl-muted">
              {istUserScope
                ? verfuegbareUserModule.length > 0
                  ? 'Aktiviere unten die Funktionen, die du in deinem persönlichen Bereich nutzen möchtest.'
                  : 'Nutze einen deiner Spaces oben oder frage deinen Administrator nach zusätzlichen Funktionen.'
                : darfSpaceAdmin
                  ? 'Aktiviere in den Space-Einstellungen die gewünschten Bereiche für dieses Team.'
                  : 'Für diesen Space wurden noch keine Arbeitsbereiche aktiviert.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              {!istUserScope && darfSpaceAdmin && (
                <button
                  type="button"
                  onClick={onSpaceEinstellungenOeffnen}
                  className="sl-btn-primary text-xs"
                >
                  <span>Bereiche im Space einrichten</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              {istSysadmin && (
                <button
                  type="button"
                  onClick={onSystemOeffnen}
                  className="sl-btn-secondary text-xs"
                >
                  <span>System-Administration</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {sektionen.map((sek) => (
              <div key={sek.section} className="space-y-2.5">
                {sektionen.length > 1 && (
                  <h3 className="text-xs font-semibold text-sl-subtle">{sek.label}</h3>
                )}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {sek.plugins.map((plugin) => {
                    const { manifest } = plugin;
                    const Icon = holePluginIcon(manifest.icon);
                    return (
                      <button
                        key={manifest.id}
                        type="button"
                        onClick={() => onModulOeffnen(manifest.id)}
                        className="sl-card sl-card-interactive group flex min-h-[144px] flex-col justify-between text-left"
                      >
                        <div>
                          <div className="inline-flex rounded-sl-sm border border-sl-border bg-sl-canvas p-2 text-sl-accent">
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <h4 className="mt-3 font-display text-sm font-semibold text-sl-heading group-hover:text-sl-accent">
                            {manifest.name}
                          </h4>
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-sl-muted">
                            {manifest.kurzbeschreibung}
                          </p>
                        </div>

                        <div className="mt-4 flex items-center justify-end">
                          <ArrowRight
                            className="h-4 w-4 text-sl-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-sl-accent"
                            aria-hidden="true"
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Im Space: Direkte Unter-Spaces */}
      {!istUserScope && aktiverSpace && (direkteSubspaces.length > 0 || kannSubspaceAnlegen) && (
        <div className="space-y-3 border-t border-sl-border pt-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-sl-heading">Unter-Spaces</h2>
              <p className="text-xs text-sl-muted">
                Direkte Untergruppen und Teams innerhalb von {aktiverSpace.name}.
              </p>
            </div>
            {kannSubspaceAnlegen && (
              <button
                type="button"
                onClick={() => onNeuerSpace(aktiverSpace.id)}
                className="sl-btn-secondary text-xs whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Unter-Space anlegen</span>
              </button>
            )}
          </div>

          {direkteSubspaces.length === 0 ? (
            <p className="text-xs text-sl-subtle">Noch keine Unter-Spaces angelegt.</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {direkteSubspaces.map((child) => (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => onSpaceWechseln(child.id)}
                  className="sl-card sl-card-interactive group flex items-center justify-between gap-3 py-3 text-left"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <FolderTree
                      className="h-4 w-4 shrink-0 text-sl-accent"
                      style={child.accentColor ? { color: child.accentColor } : undefined}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-sl-heading group-hover:text-sl-accent">
                        {child.name}
                      </div>
                      <div className="truncate text-[11px] text-sl-muted">
                        {holeSpaceKindLabel(child.kind)} · {holeSpaceRollenLabel(child.effectiveRole)}
                      </div>
                    </div>
                  </div>
                  <ArrowRight
                    className="h-3.5 w-3.5 shrink-0 text-sl-subtle group-hover:text-sl-accent"
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sekundärer Bereich in „Mein Bereich“: Persönliche Funktionen ein-/ausschalten */}
      {istUserScope && verfuegbareUserModule.length > 0 && onPersoenlichesModulUmschalten && (
        <div className="border-t border-sl-border pt-5">
          <button
            type="button"
            onClick={() => setPersoenlicheFunktionenOffen((v) => !v)}
            aria-expanded={persoenlicheFunktionenOffen}
            className="inline-flex items-center gap-2 text-xs font-medium text-sl-muted hover:text-sl-heading"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Persönliche Funktionen anpassen</span>
            {persoenlicheFunktionenOffen ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          {persoenlicheFunktionenOffen && (
            <div className="sl-panel mt-3 divide-y divide-sl-border">
              {verfuegbareUserModule.map((mod) => {
                const aktiv = aktiveUserSet.has(mod.pluginId);
                return (
                  <div
                    key={mod.pluginId}
                    className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-sl-heading">{mod.name}</div>
                      <p className="text-[11px] text-sl-muted">{mod.kurzbeschreibung}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onPersoenlichesModulUmschalten(mod.pluginId, !aktiv)}
                      className={`rounded-sl-sm border px-3 py-1 text-xs font-medium whitespace-nowrap ${
                        aktiv
                          ? 'border-sl-success/50 bg-sl-success/10 text-sl-success-text'
                          : 'border-sl-border bg-sl-canvas text-sl-muted hover:text-sl-heading'
                      }`}
                    >
                      {aktiv ? 'Aktiv' : 'Aktivieren'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
