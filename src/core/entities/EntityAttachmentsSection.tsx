import { useCallback, useEffect, useState } from 'react';
import { Loader2, Paperclip, Plus } from 'lucide-react';
import type {
  EntityDisplayMode,
  EntityKind,
  EntityLinkRecord,
  EntityLinkRelation,
  OpenEntityPickerOptions,
  PluginLaufzeitKontext,
  ResolvedEntitySummary,
  SidelinePlugin,
} from '../../sdk/plugin.ts';
import { parseSidelineUri } from '../../shared/sidelineUri.ts';
import type { PluginId, ScopeTyp } from '../../shared/types.ts';
import { coreApi } from '../apiClient.ts';
import { EntityRenderer } from './EntityRenderer.tsx';

export interface EntityAttachmentsSectionProps {
  sourceUri: string;
  scopeType: ScopeTyp;
  scopeId: string;
  relation?: EntityLinkRelation;
  defaultDisplayMode?: EntityDisplayMode;
  allowedKinds?: EntityKind[];
  allowedTypes?: string[];
  editable?: boolean;
  isReadOnly?: boolean;
  title?: string;
  addButtonLabel?: string;
  emptyText?: string;
  pluginsById: Map<PluginId, SidelinePlugin>;
  getPluginCtx: (pluginId: PluginId) => PluginLaufzeitKontext | null;
  openEntityPicker: (options: OpenEntityPickerOptions) => void;
  onOpenUri?: (uri: string) => void;
  onOpenPlugin?: (pluginId: string, routeSegment?: string) => void;
}

/**
 * Wiederverwendbarer Core-Anhangs-Bereich (`ctx.renderEntityAttachments`):
 * Lädt zentral gespeicherte Verknüpfungen aus `core.entity_links`, rendert alle
 * angehängten Entities (Plays, Clips, Videos, Dokumente ...) über `EntityRenderer`
 * und öffnet per Klick den globalen Entity-Picker.
 */
export function EntityAttachmentsSection({
  sourceUri,
  scopeType,
  scopeId,
  relation = 'attachment',
  defaultDisplayMode = 'card',
  allowedKinds = ['item'],
  allowedTypes,
  editable = true,
  isReadOnly = false,
  title = 'Anhänge',
  addButtonLabel = 'Anhang hinzufügen',
  emptyText = 'Noch keine Inhalte angehängt.',
  pluginsById,
  getPluginCtx,
  openEntityPicker,
  onOpenUri,
  onOpenPlugin,
}: EntityAttachmentsSectionProps) {
  const [links, setLinks] = useState<EntityLinkRecord[]>([]);
  const [resolved, setResolved] = useState<Record<string, ResolvedEntitySummary>>({});
  const [laedt, setLaedt] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);

  const ladeAnhaenge = useCallback(async () => {
    setLaedt(true);
    setFehler(null);
    try {
      const res = await coreApi.listeEntityLinks({
        scopeType,
        scopeId,
        sourceUri,
        relation,
        includeResolved: true,
      });
      setLinks(res.links);
      setResolved(res.resolved);
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Anhänge konnten nicht geladen werden.');
    } finally {
      setLaedt(false);
    }
  }, [scopeType, scopeId, sourceUri, relation]);

  useEffect(() => {
    void ladeAnhaenge();
  }, [ladeAnhaenge]);

  const darfBearbeiten = editable && !isReadOnly;

  const handleHinzufuegen = () => {
    openEntityPicker({
      allowedKinds,
      allowedTypes,
      defaultDisplayMode,
      spaceId: scopeType === 'space' ? scopeId : null,
      title: addButtonLabel,
      onSelect: async (selection) => {
        await coreApi.erstelleEntityLink({
          scopeType,
          scopeId,
          sourceUri,
          targetUri: selection.uri,
          relation,
          displayMode: selection.displayMode,
          config: selection.config,
        });
        await ladeAnhaenge();
      },
    });
  };

  const handleEntfernen = async (linkId: string) => {
    setFehler(null);
    try {
      await coreApi.loescheEntityLink(linkId);
      setLinks((prev) => prev.filter((l) => l.id !== linkId));
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Anhang konnte nicht entfernt werden.');
    }
  };

  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Paperclip className="h-3.5 w-3.5 text-sl-subtle" aria-hidden="true" />
          <h3 className="text-xs font-semibold text-sl-heading">{title}</h3>
          {links.length > 0 && (
            <span className="font-mono text-[11px] text-sl-subtle tabular-nums">
              {links.length}
            </span>
          )}
        </div>

        {darfBearbeiten && (
          <button
            type="button"
            onClick={handleHinzufuegen}
            className="sl-btn-secondary text-xs whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{addButtonLabel}</span>
          </button>
        )}
      </div>

      {fehler && (
        <div className="rounded-sl-sm border border-sl-danger/40 bg-sl-danger/10 px-3 py-2 text-xs text-sl-danger-text">
          {fehler}
        </div>
      )}

      {laedt ? (
        <div className="flex items-center gap-2 py-3 text-xs text-sl-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span>Anhänge werden geladen …</span>
        </div>
      ) : links.length === 0 ? (
        <p className="text-xs text-sl-subtle">{emptyText}</p>
      ) : (
        <div
          className={
            defaultDisplayMode === 'chip'
              ? 'flex flex-wrap gap-2'
              : 'grid grid-cols-1 gap-3 sm:grid-cols-2'
          }
        >
          {links.map((link) => {
            const parsed = parseSidelineUri(link.targetUri);
            const zielPlugin = parsed ? pluginsById.get(parsed.pluginSlug) ?? null : null;
            const zielCtx = parsed ? getPluginCtx(parsed.pluginSlug) : null;
            return (
              <EntityRenderer
                key={link.id}
                uri={link.targetUri}
                mode={link.displayMode}
                scopeType={scopeType}
                scopeId={scopeId}
                config={link.config}
                resolved={resolved[link.targetUri] ?? null}
                createdBy={link.createdBy}
                plugin={zielPlugin}
                pluginCtx={zielCtx}
                onOpenUri={onOpenUri}
                onOpenPlugin={onOpenPlugin}
                onRemove={darfBearbeiten ? () => void handleEntfernen(link.id) : undefined}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
