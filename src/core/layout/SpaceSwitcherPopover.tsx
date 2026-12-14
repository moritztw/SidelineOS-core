import { useMemo, useState } from 'react';
import { Check, Clock, FolderTree, Home, Plus, Search, X } from 'lucide-react';
import { holeSpaceKindLabel, type BenutzerKonto } from '../../shared/types.ts';
import type { SessionSpaceDTO } from '../apiClient.ts';
import { ordneSpacesHierarchisch } from './pluginUiHelpers.ts';

interface SpaceSwitcherContentProps {
  user: BenutzerKonto;
  spaces: SessionSpaceDTO[];
  scopeModus: 'user' | 'space';
  aktiverSpace: SessionSpaceDTO | null;
  zuletztBesuchteSpaceIds: string[];
  archivSichtbar: boolean;
  onArchivSichtbarWechseln: (sichtbar: boolean) => void;
  onMeinBereichWaehlen: () => void;
  onSpaceWechseln: (spaceId: string) => void;
  onNeuerSpace: () => void;
  onSchliessen: () => void;
}

/**
 * Wiederverwendbarer Inhalt des Kontext-Switchers (Zone 2A Desktop-Popover & Mobiles Bottom-Sheet):
 * 1. Anker „Mein Bereich“
 * 2. Zuletzt besuchte Spaces
 * 3. Hierarchischer Space-Baum (Ebenen 0..3) mit Filter
 * 4. Primäre Fußzeilen-Aktion „+ Neuen Space erstellen“
 */
export function SpaceSwitcherContent({
  user,
  spaces,
  scopeModus,
  aktiverSpace,
  zuletztBesuchteSpaceIds,
  archivSichtbar,
  onArchivSichtbarWechseln,
  onMeinBereichWaehlen,
  onSpaceWechseln,
  onNeuerSpace,
  onSchliessen,
}: SpaceSwitcherContentProps) {
  const [filter, setFilter] = useState('');

  const darfArchivSehen = useMemo(
    () =>
      spaces.some(
        (s) =>
          s.status === 'ARCHIVED' &&
          (s.effectiveRole === 'SPACE_ADMIN' || s.effectiveRole === 'STAFF')
      ),
    [spaces]
  );

  const sichtbareSpaces = useMemo(
    () => spaces.filter((s) => archivSichtbar || s.status !== 'ARCHIVED'),
    [spaces, archivSichtbar]
  );

  const hierarchisch = useMemo(() => ordneSpacesHierarchisch(sichtbareSpaces), [sichtbareSpaces]);

  const q = filter.trim().toLowerCase();
  const gefiltert = useMemo(() => {
    if (!q) return hierarchisch;
    return hierarchisch.filter(({ space, pfadNamen }) => {
      const text = `${space.name} ${space.slug} ${holeSpaceKindLabel(space.kind)} ${pfadNamen.join(' ')}`.toLowerCase();
      return text.includes(q);
    });
  }, [hierarchisch, q]);

  const zuletztBesucht = useMemo(() => {
    if (q) return [];
    const byId = new Map(sichtbareSpaces.map((s) => [s.id, s]));
    return zuletztBesuchteSpaceIds
      .map((id) => byId.get(id))
      .filter((s): s is SessionSpaceDTO => s !== undefined && s.status !== 'ARCHIVED')
      .slice(0, 3);
  }, [sichtbareSpaces, zuletztBesuchteSpaceIds, q]);

  return (
    <div className="flex flex-col">
      {/* Filterleiste ab 5 Spaces */}
      {sichtbareSpaces.length >= 5 && (
        <div className="border-b border-sl-border px-3 py-2">
          <div className="flex items-center gap-2 rounded-sl-sm border border-sl-border bg-sl-canvas px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-sl-subtle" aria-hidden="true" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Spaces filtern…"
              className="w-full bg-transparent text-xs text-sl-heading placeholder:text-sl-subtle focus:outline-none"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter('')}
                aria-label="Filter leeren"
                className="text-sl-subtle hover:text-sl-heading"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="max-h-[min(58vh,360px)] space-y-3 overflow-y-auto p-2.5">
        {/* 1. Anker: Mein Bereich */}
        <div className="space-y-0.5">
          <div className="px-2 py-0.5 text-[11px] font-semibold text-sl-subtle">Persönlich</div>
          <button
            type="button"
            onClick={() => {
              onMeinBereichWaehlen();
              onSchliessen();
            }}
            className={`flex w-full items-center justify-between gap-2 rounded-sl-sm px-2 py-2 text-left text-xs transition-colors ${
              scopeModus === 'user'
                ? 'bg-sl-elevated font-semibold text-sl-heading'
                : 'text-sl-primary hover:bg-sl-hover'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Home className="h-3.5 w-3.5 shrink-0 text-sl-accent" aria-hidden="true" />
              <span className="truncate">Mein Bereich</span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="font-mono text-[10px] text-sl-subtle">@{user.benutzername}</span>
              {scopeModus === 'user' && (
                <Check className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
              )}
            </span>
          </button>
        </div>

        {/* 2. Zuletzt besucht */}
        {zuletztBesucht.length > 0 && sichtbareSpaces.length > 3 && (
          <div className="space-y-0.5 border-t border-sl-border pt-2.5">
            <div className="flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold text-sl-subtle">
              <Clock className="h-3 w-3" aria-hidden="true" />
              <span>Zuletzt besucht</span>
            </div>
            {zuletztBesucht.map((sp) => {
              const aktiv = scopeModus === 'space' && aktiverSpace?.id === sp.id;
              return (
                <button
                  key={`recent-${sp.id}`}
                  type="button"
                  onClick={() => {
                    onSpaceWechseln(sp.id);
                    onSchliessen();
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-sl-sm px-2 py-1.5 text-left text-xs transition-colors ${
                    aktiv
                      ? 'bg-sl-elevated font-semibold text-sl-heading'
                      : 'text-sl-primary hover:bg-sl-hover'
                  }`}
                >
                  <span className="truncate">{sp.name}</span>
                  <span className="shrink-0 text-[10px] text-sl-subtle">
                    {holeSpaceKindLabel(sp.kind)}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* 3. Hierarchischer Space-Baum */}
        <div className="space-y-0.5 border-t border-sl-border pt-2.5">
          <div className="flex items-center justify-between px-2 py-0.5">
            <span className="text-[11px] font-semibold text-sl-subtle">Meine Spaces</span>
            <span className="font-mono text-[10px] text-sl-subtle tabular-nums">
              {sichtbareSpaces.length}
            </span>
          </div>

          {gefiltert.length === 0 ? (
            <p className="px-2 py-3 text-xs text-sl-muted">
              {q ? 'Kein passender Space gefunden.' : 'Du bist noch keinem Space beigetreten.'}
            </p>
          ) : (
            gefiltert.map(({ space }) => {
              const aktiv = scopeModus === 'space' && aktiverSpace?.id === space.id;
              const einrueckung =
                space.depth === 0
                  ? 'pl-2'
                  : space.depth === 1
                    ? 'pl-5'
                    : space.depth === 2
                      ? 'pl-8'
                      : 'pl-11';
              return (
                <button
                  key={space.id}
                  type="button"
                  onClick={() => {
                    onSpaceWechseln(space.id);
                    onSchliessen();
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-sl-sm py-1.5 pr-2 ${einrueckung} text-left text-xs transition-colors ${
                    aktiv
                      ? 'bg-sl-elevated font-semibold text-sl-heading'
                      : 'text-sl-primary hover:bg-sl-hover'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <FolderTree
                      className="h-3.5 w-3.5 shrink-0 text-sl-subtle"
                      style={space.accentColor ? { color: space.accentColor } : undefined}
                      aria-hidden="true"
                    />
                    <span className="truncate">{space.name}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {space.status === 'ARCHIVED' && (
                      <span className="font-mono text-[10px] text-sl-subtle">Archiv</span>
                    )}
                    {space.status === 'LOCKED' && (
                      <span className="font-mono text-[10px] text-sl-warning-text">Gesperrt</span>
                    )}
                    {aktiv && <Check className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {darfArchivSehen && (
          <div className="border-t border-sl-border pt-2">
            <label className="flex cursor-pointer items-center justify-between px-2 py-1 text-xs text-sl-muted">
              <span>Archivierte Spaces zeigen</span>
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

      {/* 4. Fußzeilen-CTA: Neuen Space erstellen */}
      <div className="border-t border-sl-border p-2">
        <button
          type="button"
          onClick={() => {
            onNeuerSpace();
            onSchliessen();
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-sl-sm border border-sl-border bg-sl-canvas px-3 py-2 text-xs font-medium text-sl-heading transition-colors hover:border-sl-border-strong hover:bg-sl-hover whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
          <span>Neuen Space erstellen</span>
        </button>
      </div>
    </div>
  );
}

interface MobileSpaceSwitcherSheetProps extends SpaceSwitcherContentProps {
  offen: boolean;
}

export function MobileSpaceSwitcherSheet({
  offen,
  onSchliessen,
  ...props
}: MobileSpaceSwitcherSheetProps) {
  if (!offen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Arbeitsbereich wechseln"
      className="fixed inset-0 z-50 flex items-end lg:hidden"
    >
      <div
        className="fixed inset-0 bg-black/55"
        onClick={onSchliessen}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full rounded-t-sl-lg border-t border-sl-border bg-sl-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-sl-border px-4 py-3">
          <span className="font-display text-sm font-semibold text-sl-heading">
            Arbeitsbereich wechseln
          </span>
          <button
            type="button"
            onClick={onSchliessen}
            aria-label="Schließen"
            className="inline-flex h-8 w-8 items-center justify-center rounded-sl-sm text-sl-muted hover:bg-sl-hover hover:text-sl-heading"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <SpaceSwitcherContent {...props} onSchliessen={onSchliessen} />
      </div>
    </div>
  );
}
