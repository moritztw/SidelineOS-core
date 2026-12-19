import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Loader2,
  Plus,
  Search,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  EntityDisplayMode,
  EntityKind,
  EntityLinkConfig,
  EntityPickerSelection,
  EntityPresetSubjectMode,
  PickableEntityItem,
} from '../../sdk/plugin.ts';
import type { PluginId, ScopeTyp } from '../../shared/types.ts';
import {
  coreApi,
  type EntitySpaceMemberOptionDTO,
  type EntityTypeCatalogDTO,
} from '../apiClient.ts';
import { holePluginIcon } from '../layout/pluginUiHelpers.ts';
import {
  holeSubjectModeOptionText,
  istSichereThumbnailUrl,
} from './entityHelpers.ts';

export interface EntityPickerModalProps {
  open: boolean;
  scopeType: ScopeTyp;
  scopeId: string;
  title?: string;
  allowedKinds?: EntityKind[];
  allowedTypes?: string[];
  requiredDataSchema?: string;
  defaultDisplayMode?: EntityDisplayMode;
  pinnableOnly?: boolean;
  showSpanSelector?: boolean;
  onSelect: (selection: EntityPickerSelection) => void | Promise<void>;
  onQuickCreate?: (pluginId: PluginId, routeSegment: string) => void;
  onClose: () => void;
}

/**
 * Globaler Core-Entity-Picker:
 * - Tab „Presets“: Dynamische Ansichten & Legacy-Widgets inkl. explizitem Bezugskontext (`subjectMode`)
 * - Tab „Inhalte“: Durchsuchbare konkrete Entities aller aktiven Plugins inkl. Typ-Filter & Quick-Create
 */
export function EntityPickerModal({
  open,
  scopeType,
  scopeId,
  title,
  allowedKinds = ['item'],
  allowedTypes,
  requiredDataSchema,
  defaultDisplayMode = 'card',
  pinnableOnly = false,
  showSpanSelector = false,
  onSelect,
  onQuickCreate,
  onClose,
}: EntityPickerModalProps) {
  const erlaubtPresets = allowedKinds.includes('preset');
  const erlaubtItems = allowedKinds.includes('item');
  const initialTab: EntityKind = erlaubtPresets && !erlaubtItems ? 'preset' : erlaubtPresets ? 'preset' : 'item';

  const [aktiverTab, setAktiverTab] = useState<EntityKind>(initialTab);
  const [katalog, setKatalog] = useState<EntityTypeCatalogDTO[]>([]);
  const [spaceMembers, setSpaceMembers] = useState<EntitySpaceMemberOptionDTO[]>([]);
  const [laedtTypen, setLaedtTypen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  // Inhalte-Suche
  const [suchbegriff, setSuchbegriff] = useState('');
  const [gewaehlterTyp, setGewaehlterTyp] = useState<string>('');
  const [treffer, setTreffer] = useState<Array<PickableEntityItem & { pluginName: string }>>([]);
  const [laedtTreffer, setLaedtTreffer] = useState(false);

  // Preset-Konfiguration (insb. Bezugskontext)
  const [ausgewaehltesPreset, setAusgewaehltesPreset] = useState<EntityTypeCatalogDTO | null>(null);
  const [subjectMode, setSubjectMode] = useState<EntityPresetSubjectMode>(
    scopeType === 'space' ? 'space' : 'viewer'
  );
  const [subjectUserUuid, setSubjectUserUuid] = useState<string>('');
  const [span, setSpan] = useState<'half' | 'full'>('half');
  const [speichert, setSpeichert] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAktiverTab(erlaubtPresets && !erlaubtItems ? 'preset' : erlaubtPresets ? 'preset' : 'item');
    setSuchbegriff('');
    setGewaehlterTyp('');
    setAusgewaehltesPreset(null);
    setFehler(null);

    let abgebrochen = false;
    setLaedtTypen(true);
    void coreApi
      .holeEntityTypen({
        scopeType,
        scopeId,
        schema: requiredDataSchema,
        pinnableOnly,
      })
      .then((res) => {
        if (abgebrochen) return;
        setKatalog(res.types);
        setSpaceMembers(res.spaceMembers);
      })
      .catch((err) => {
        if (!abgebrochen) {
          setFehler(err instanceof Error ? err.message : 'Inhaltstypen konnten nicht geladen werden.');
        }
      })
      .finally(() => {
        if (!abgebrochen) setLaedtTypen(false);
      });

    return () => {
      abgebrochen = true;
    };
  }, [open, scopeType, scopeId, requiredDataSchema, pinnableOnly, erlaubtPresets, erlaubtItems]);

  // Escape schließt Dialog
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const presetEintraege = useMemo(() => {
    return katalog.filter((item) => {
      if (item.definition.kind !== 'preset') return false;
      if (allowedTypes && allowedTypes.length > 0) {
        return (
          allowedTypes.includes(item.definition.type) ||
          (item.definition.presetId ? allowedTypes.includes(item.definition.presetId) : false)
        );
      }
      return true;
    });
  }, [katalog, allowedTypes]);

  const itemTypen = useMemo(() => {
    return katalog.filter((item) => {
      if (item.definition.kind === 'preset') return false;
      if (allowedTypes && allowedTypes.length > 0) {
        return allowedTypes.includes(item.definition.type);
      }
      return true;
    });
  }, [katalog, allowedTypes]);

  const quickCreateEintraege = useMemo(
    () => itemTypen.filter((t) => Boolean(t.definition.quickCreate?.routeSegment)),
    [itemTypen]
  );

  // Debounced Suche im Tab „Inhalte“
  useEffect(() => {
    if (!open || aktiverTab !== 'item' || !erlaubtItems) return;

    let abgebrochen = false;
    const timer = window.setTimeout(() => {
      setLaedtTreffer(true);
      setFehler(null);
      void coreApi
        .suchePickableEntities({
          scopeType,
          scopeId,
          q: suchbegriff.trim(),
          entityType: gewaehlterTyp || undefined,
          schema: requiredDataSchema,
          limit: 25,
        })
        .then((res) => {
          if (abgebrochen) return;
          const gefiltert =
            allowedTypes && allowedTypes.length > 0
              ? res.items.filter((i) => allowedTypes.includes(i.entityType))
              : res.items;
          setTreffer(gefiltert);
        })
        .catch((err) => {
          if (!abgebrochen) {
            setFehler(err instanceof Error ? err.message : 'Inhalte konnten nicht geladen werden.');
          }
        })
        .finally(() => {
          if (!abgebrochen) setLaedtTreffer(false);
        });
    }, 180);

    return () => {
      abgebrochen = true;
      window.clearTimeout(timer);
    };
  }, [
    open,
    aktiverTab,
    erlaubtItems,
    scopeType,
    scopeId,
    suchbegriff,
    gewaehlterTyp,
    requiredDataSchema,
    allowedTypes,
  ]);

  if (!open) return null;

  const waehlePresetFuerKonfig = (entry: EntityTypeCatalogDTO) => {
    setAusgewaehltesPreset(entry);
    const erlaubteModi = entry.definition.allowedSubjectModes ?? [
      scopeType === 'space' ? 'space' : 'viewer',
    ];
    const standardModus =
      entry.definition.defaultSubjectMode && erlaubteModi.includes(entry.definition.defaultSubjectMode)
        ? entry.definition.defaultSubjectMode
        : erlaubteModi[0] ?? 'viewer';
    setSubjectMode(standardModus);
    setSubjectUserUuid(spaceMembers[0]?.uuid ?? '');
    setSpan(entry.definition.defaultSpan ?? 'half');
    setFehler(null);
  };

  const bestaetigePresetAuswahl = async (entry: EntityTypeCatalogDTO) => {
    if (!entry.presetUri) return;
    if (subjectMode === 'member' && !subjectUserUuid) {
      setFehler('Bitte wähle ein Mitglied als Bezugsperson aus.');
      return;
    }

    const mitglied = spaceMembers.find((m) => m.uuid === subjectUserUuid);
    const config: EntityLinkConfig = {
      subjectMode,
      ...(subjectMode === 'member' && mitglied
        ? { subjectUserUuid: mitglied.uuid, subjectUserLabel: mitglied.displayName }
        : {}),
      ...(showSpanSelector ? { span } : {}),
    };

    setSpeichert(true);
    setFehler(null);
    try {
      await onSelect({
        uri: entry.presetUri,
        kind: 'preset',
        pluginId: entry.pluginId,
        entityType: entry.isLegacyWidget ? 'widget' : 'preset',
        id: entry.definition.presetId ?? entry.definition.type,
        title: entry.definition.label,
        displayMode: defaultDisplayMode,
        config,
      });
      onClose();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Auswahl konnte nicht gespeichert werden.');
    } finally {
      setSpeichert(false);
    }
  };

  const bestaetigeItemAuswahl = async (item: PickableEntityItem) => {
    setSpeichert(true);
    setFehler(null);
    try {
      await onSelect({
        uri: item.uri,
        kind: 'item',
        pluginId: item.pluginId,
        entityType: item.entityType,
        id: item.id,
        title: item.title,
        displayMode: defaultDisplayMode,
        ...(showSpanSelector ? { config: { span } } : {}),
      });
      onClose();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Inhalt konnte nicht verknüpft werden.');
    } finally {
      setSpeichert(false);
    }
  };

  const erlaubteModiAktuell: EntityPresetSubjectMode[] = ausgewaehltesPreset
    ? ausgewaehltesPreset.definition.allowedSubjectModes ?? [
        scopeType === 'space' ? 'space' : 'viewer',
      ]
    : ['viewer'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="presentation"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title ?? 'Inhalt auswählen'}
        className="sl-panel flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden p-0 shadow-2xl"
      >
        {/* Dialog-Kopf */}
        <div className="flex items-center justify-between gap-3 border-b border-sl-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-sl-heading">
              {title ?? (erlaubtPresets ? 'Inhalt oder Preset anheften' : 'Inhalt auswählen')}
            </h2>
            <p className="text-xs text-sl-muted">
              {erlaubtPresets && erlaubtItems
                ? 'Wähle ein dynamisches Preset oder verknüpfe einen konkreten Inhalt.'
                : erlaubtPresets
                  ? 'Wähle ein dynamisches Preset für diese Ansicht.'
                  : 'Durchsuche verfügbare Inhalte aus deinen aktiven Bereichen.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="rounded-sl-sm p-1.5 text-sl-subtle hover:bg-sl-canvas hover:text-sl-heading"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs */}
        {erlaubtPresets && erlaubtItems && (
          <div className="flex border-b border-sl-border bg-sl-canvas/50 px-5">
            <button
              type="button"
              onClick={() => {
                setAktiverTab('preset');
                setAusgewaehltesPreset(null);
              }}
              className={`border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${
                aktiverTab === 'preset'
                  ? 'border-sl-accent text-sl-heading'
                  : 'border-transparent text-sl-muted hover:text-sl-heading'
              }`}
            >
              Dynamische Presets ({presetEintraege.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setAktiverTab('item');
                setAusgewaehltesPreset(null);
              }}
              className={`border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${
                aktiverTab === 'item'
                  ? 'border-sl-accent text-sl-heading'
                  : 'border-transparent text-sl-muted hover:text-sl-heading'
              }`}
            >
              Konkrete Inhalte
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {fehler && (
            <div className="mb-4 rounded-sl-sm border border-sl-danger/40 bg-sl-danger/10 px-3 py-2 text-xs text-sl-danger-text">
              {fehler}
            </div>
          )}

          {laedtTypen ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-sl-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Verfügbare Inhalte werden geladen …</span>
            </div>
          ) : aktiverTab === 'preset' && erlaubtPresets ? (
            ausgewaehltesPreset ? (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3 rounded-sl-sm border border-sl-border bg-sl-canvas/60 p-3.5">
                  <div className="min-w-0">
                    <div className="text-[11px] text-sl-subtle">{ausgewaehltesPreset.pluginName}</div>
                    <div className="text-sm font-semibold text-sl-heading">
                      {ausgewaehltesPreset.definition.label}
                    </div>
                    {ausgewaehltesPreset.definition.description && (
                      <p className="mt-0.5 text-xs text-sl-muted">
                        {ausgewaehltesPreset.definition.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setAusgewaehltesPreset(null)}
                    className="text-xs text-sl-muted hover:text-sl-heading"
                  >
                    Ändern
                  </button>
                </div>

                {/* Bezugskontext-Konfiguration */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-sl-heading">
                    <UserCheck className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
                    <span>Bezugskontext</span>
                  </div>

                  {erlaubteModiAktuell.length === 1 ? (
                    <div className="rounded-sl-sm border border-sl-border bg-sl-canvas/50 px-3.5 py-2.5 text-xs">
                      <div className="font-medium text-sl-heading">
                        {holeSubjectModeOptionText(erlaubteModiAktuell[0]).label}
                      </div>
                      <p className="mt-0.5 text-[11px] text-sl-muted">
                        {holeSubjectModeOptionText(erlaubteModiAktuell[0]).beschreibung}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {erlaubteModiAktuell.map((modeOption) => {
                        const info = holeSubjectModeOptionText(modeOption);
                        const aktiv = subjectMode === modeOption;
                        return (
                          <button
                            key={modeOption}
                            type="button"
                            onClick={() => setSubjectMode(modeOption)}
                            className={`flex w-full items-start justify-between gap-3 rounded-sl-sm border px-3.5 py-2.5 text-left transition-colors ${
                              aktiv
                                ? 'border-sl-accent bg-sl-accent/10'
                                : 'border-sl-border bg-sl-surface hover:border-sl-muted'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-sl-heading">{info.label}</div>
                              <div className="mt-0.5 text-[11px] text-sl-muted">
                                {info.beschreibung}
                              </div>
                            </div>
                            {aktiv && (
                              <Check
                                className="mt-0.5 h-4 w-4 shrink-0 text-sl-accent"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {subjectMode === 'member' && scopeType === 'space' && (
                    <div className="pt-1">
                      <label
                        htmlFor="sl-entity-picker-member"
                        className="mb-1 block text-xs font-medium text-sl-heading"
                      >
                        Bezugsperson im Space
                      </label>
                      <select
                        id="sl-entity-picker-member"
                        value={subjectUserUuid}
                        onChange={(ev) => setSubjectUserUuid(ev.target.value)}
                        className="sl-input w-full text-xs"
                      >
                        {spaceMembers.length === 0 ? (
                          <option value="">Keine aktiven Mitglieder verfügbar</option>
                        ) : (
                          spaceMembers.map((m) => (
                            <option key={m.uuid} value={m.uuid}>
                              {m.displayName} (@{m.username})
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}
                </div>

                {/* Optionale Breite auf Startseite */}
                {showSpanSelector && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-sl-heading">Darstellungsbreite</div>
                    <div className="grid grid-cols-2 gap-2">
                      {(['half', 'full'] as const).map((option) => (
                        <button
                          key={option}
                          type="button"
                          onClick={() => setSpan(option)}
                          className={`rounded-sl-sm border px-3 py-2 text-xs font-medium ${
                            span === option
                              ? 'border-sl-accent bg-sl-accent/10 text-sl-heading'
                              : 'border-sl-border bg-sl-surface text-sl-muted hover:text-sl-heading'
                          }`}
                        >
                          {option === 'half' ? 'Halbe Breite (1 Spalte)' : 'Volle Breite (2 Spalten)'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 border-t border-sl-border pt-4">
                  <button
                    type="button"
                    onClick={() => setAusgewaehltesPreset(null)}
                    className="sl-btn-secondary text-xs"
                  >
                    Zurück
                  </button>
                  <button
                    type="button"
                    disabled={speichert}
                    onClick={() => void bestaetigePresetAuswahl(ausgewaehltesPreset)}
                    className="sl-btn-primary text-xs"
                  >
                    {speichert ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Anheften</span>
                  </button>
                </div>
              </div>
            ) : presetEintraege.length === 0 ? (
              <div className="py-10 text-center text-xs text-sl-muted">
                Für diesen Bereich stehen aktuell keine dynamischen Presets zur Verfügung.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {presetEintraege.map((entry) => {
                  const Icon = holePluginIcon(entry.definition.icon ?? entry.pluginIcon);
                  return (
                    <button
                      key={`${entry.pluginId}:${entry.definition.presetId ?? entry.definition.type}`}
                      type="button"
                      onClick={() => waehlePresetFuerKonfig(entry)}
                      className="sl-card sl-card-interactive flex items-start gap-3 text-left"
                    >
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-canvas text-sl-accent">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-sl-heading">
                            {entry.definition.label}
                          </span>
                          <Sparkles className="h-3 w-3 shrink-0 text-sl-subtle" aria-hidden="true" />
                        </div>
                        <div className="text-[11px] text-sl-subtle">{entry.pluginName}</div>
                        {entry.definition.description && (
                          <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-sl-muted">
                            {entry.definition.description}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : (
            <div className="space-y-4">
              {/* Suchleiste */}
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sl-subtle"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={suchbegriff}
                  onChange={(ev) => setSuchbegriff(ev.target.value)}
                  placeholder="Nach Titel oder Inhalt suchen …"
                  className="sl-input w-full pl-9 text-xs"
                  autoFocus
                />
              </div>

              {/* Typ-Filter */}
              {itemTypen.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGewaehlterTyp('')}
                    className={`rounded-sl-sm border px-2.5 py-1 text-[11px] font-medium ${
                      gewaehlterTyp === ''
                        ? 'border-sl-accent bg-sl-accent/10 text-sl-heading'
                        : 'border-sl-border bg-sl-canvas text-sl-muted hover:text-sl-heading'
                    }`}
                  >
                    Alle
                  </button>
                  {itemTypen.map((t) => (
                    <button
                      key={`${t.pluginId}:${t.definition.type}`}
                      type="button"
                      onClick={() => setGewaehlterTyp(t.definition.type)}
                      className={`rounded-sl-sm border px-2.5 py-1 text-[11px] font-medium ${
                        gewaehlterTyp === t.definition.type
                          ? 'border-sl-accent bg-sl-accent/10 text-sl-heading'
                          : 'border-sl-border bg-sl-canvas text-sl-muted hover:text-sl-heading'
                      }`}
                    >
                      {t.definition.pluralLabel ?? t.definition.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Trefferliste */}
              {laedtTreffer ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-sl-muted">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Suche läuft …</span>
                </div>
              ) : treffer.length === 0 ? (
                <div className="rounded-sl-sm border border-dashed border-sl-border py-8 text-center text-xs text-sl-muted">
                  {suchbegriff.trim()
                    ? `Keine passenden Inhalte für „${suchbegriff.trim()}“ gefunden.`
                    : 'Gib einen Suchbegriff ein oder wähle unten eine Schnellaktion.'}
                </div>
              ) : (
                <div className="divide-y divide-sl-border rounded-sl-sm border border-sl-border bg-sl-surface">
                  {treffer.map((item) => {
                    const Icon = holePluginIcon(item.icon ?? 'layers');
                    const safeThumb = istSichereThumbnailUrl(item.thumbnailUrl);
                    return (
                      <button
                        key={item.uri}
                        type="button"
                        disabled={speichert}
                        onClick={() => void bestaetigeItemAuswahl(item)}
                        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-sl-canvas"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          {safeThumb ? (
                            <img
                              src={safeThumb}
                              alt=""
                              className="h-9 w-12 shrink-0 rounded-sl-sm border border-sl-border object-cover"
                            />
                          ) : (
                            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sl-sm border border-sl-border bg-sl-canvas text-sl-accent">
                              <Icon className="h-4 w-4" aria-hidden="true" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-sl-heading">
                              {item.title}
                            </div>
                            <div className="truncate text-[11px] text-sl-muted">
                              {[item.pluginName, item.badge, item.subtitle]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-sl-subtle" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Quick-Create-Aktionen */}
              {quickCreateEintraege.length > 0 && onQuickCreate && (
                <div className="border-t border-sl-border pt-3">
                  <div className="mb-2 text-[11px] font-medium text-sl-subtle">
                    Neuen Inhalt anlegen
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {quickCreateEintraege.map((entry) => (
                      <button
                        key={`qc:${entry.pluginId}:${entry.definition.type}`}
                        type="button"
                        onClick={() => {
                          onClose();
                          onQuickCreate(entry.pluginId, entry.definition.quickCreate!.routeSegment);
                        }}
                        className="sl-btn-secondary text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{entry.definition.quickCreate!.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
