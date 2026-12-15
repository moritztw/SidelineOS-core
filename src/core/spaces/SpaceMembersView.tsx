import { useEffect, useMemo, useState } from 'react';
import { Lock, Search, Settings, Users } from 'lucide-react';
import { holeSpaceKindLabel, holeSpaceRollenLabel } from '../../shared/types.ts';
import {
  CoreApiError,
  coreApi,
  type SessionSpaceDTO,
  type SpaceMitgliedAnsichtDTO,
} from '../apiClient.ts';

interface SpaceMembersViewProps {
  space: SessionSpaceDTO;
  darfSpaceAdmin: boolean;
  onEinstellungenOeffnen: () => void;
}

/**
 * Mitglieder-Ansicht eines Spaces (`/spaces/:spaceId/members`).
 * Respektiert `memberListVisibility` (`members` vs. `admins_only`).
 */
export function SpaceMembersView({
  space,
  darfSpaceAdmin,
  onEinstellungenOeffnen,
}: SpaceMembersViewProps) {
  const [mitglieder, setMitglieder] = useState<SpaceMitgliedAnsichtDTO[]>([]);
  const [laedt, setLaedt] = useState(true);
  const [eingeschraenkt, setEingeschraenkt] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    let aktiv = true;
    setLaedt(true);
    setFehler(null);
    setEingeschraenkt(false);

    (async () => {
      try {
        const res = await coreApi.listeSpaceMitglieder(space.id);
        if (aktiv) setMitglieder(res.members);
      } catch (err) {
        if (!aktiv) return;
        if (err instanceof CoreApiError && err.status === 403) {
          setEingeschraenkt(true);
        } else {
          setFehler(
            err instanceof CoreApiError
              ? err.message
              : 'Mitgliederliste konnte nicht geladen werden.'
          );
        }
      } finally {
        if (aktiv) setLaedt(false);
      }
    })();

    return () => {
      aktiv = false;
    };
  }, [space.id]);

  const gefiltert = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return mitglieder;
    return mitglieder.filter((m) => {
      const text = `${m.vollerName} ${m.benutzername} ${holeSpaceRollenLabel(m.rolle)} ${m.tags.join(' ')}`.toLowerCase();
      return text.includes(q);
    });
  }, [mitglieder, filter]);

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-sl-border pb-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-sl-heading">Mitglieder</h1>
          <p className="mt-1 text-xs text-sl-muted">
            {space.name} · {holeSpaceKindLabel(space.kind)}
            {!laedt && !eingeschraenkt && !fehler ? (
              <span className="font-mono tabular-nums"> · {mitglieder.length} Personen</span>
            ) : null}
          </p>
        </div>

        {darfSpaceAdmin && (
          <button
            type="button"
            onClick={onEinstellungenOeffnen}
            className="sl-btn-secondary text-xs whitespace-nowrap"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Space-Einstellungen</span>
          </button>
        )}
      </header>

      {laedt ? (
        <div className="sl-panel py-10 text-center text-xs text-sl-muted">
          Mitglieder werden geladen…
        </div>
      ) : eingeschraenkt ? (
        <div className="sl-panel space-y-2 py-10 text-center">
          <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-sl-md border border-sl-border bg-sl-canvas text-sl-muted">
            <Lock className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-semibold text-sl-heading">
            Mitgliederliste eingeschränkt
          </h2>
          <p className="mx-auto max-w-md text-xs text-sl-muted">
            In diesem Space ist die Mitgliederliste aus Datenschutzgründen nur für Administratoren
            einsehbar.
          </p>
        </div>
      ) : fehler ? (
        <div className="sl-panel text-xs text-sl-danger-text">{fehler}</div>
      ) : mitglieder.length === 0 ? (
        <div className="sl-panel space-y-2 py-10 text-center">
          <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-sl-md border border-sl-border bg-sl-canvas text-sl-muted">
            <Users className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-xs text-sl-muted">Noch keine aktiven Mitglieder in diesem Space.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Suchfeld */}
          <div className="flex items-center gap-2 rounded-sl-sm border border-sl-border bg-sl-surface px-3 py-2 sm:max-w-sm">
            <Search className="h-3.5 w-3.5 shrink-0 text-sl-subtle" aria-hidden="true" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Nach Name, Rolle oder Tag suchen…"
              className="w-full bg-transparent text-xs text-sl-heading placeholder:text-sl-subtle focus:outline-none"
            />
          </div>

          {/* Mitgliederliste */}
          <div className="sl-panel overflow-x-auto p-0">
            <table className="sl-table w-full text-left text-xs">
              <thead>
                <tr className="border-b border-sl-border text-[11px] font-semibold text-sl-subtle">
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Rolle</th>
                  <th className="px-4 py-3">Tags</th>
                  <th className="px-4 py-3 text-right">Beigetreten</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sl-border">
                {gefiltert.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-xs text-sl-muted">
                      Keine passenden Mitglieder für „{filter}“.
                    </td>
                  </tr>
                ) : (
                  gefiltert.map((m) => (
                    <tr key={m.id} className="hover:bg-sl-hover/60">
                      <td className="px-4 py-3">
                        <div className="font-medium text-sl-heading">{m.vollerName}</div>
                        <div className="font-mono text-[11px] text-sl-subtle">
                          @{m.benutzername}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sl-primary whitespace-nowrap">
                        {holeSpaceRollenLabel(m.rolle)}
                      </td>
                      <td className="px-4 py-3 text-sl-muted">
                        {m.tags.length > 0 ? m.tags.join(' · ') : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[11px] text-sl-subtle tabular-nums whitespace-nowrap">
                        {new Date(m.beigetretenAm).toLocaleDateString('de-DE')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
