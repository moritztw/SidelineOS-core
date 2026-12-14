import { Archive, FolderTree, HardDrive } from 'lucide-react';
import { holeSpaceKindLabel } from '../../shared/types.ts';
import type { SessionSpaceDTO } from '../apiClient.ts';
import { formatiereBytes } from '../layout/SystemBanner.tsx';

interface ClubAdminHostProps {
  space: SessionSpaceDTO | null;
  childSpaces: SessionSpaceDTO[];
  hatSpaceAdminPlugins: boolean;
}

/**
 * Schlanker Core-Host für Space-Einstellungen (`/spaces/:spaceId/settings`):
 * Zeigt Space-Metadaten, Unter-Spaces (aktiv vs. archiviert) und Speicherpool.
 */
export function ClubAdminHost({
  space,
  childSpaces,
  hatSpaceAdminPlugins,
}: ClubAdminHostProps) {
  if (!space) {
    return (
      <div className="sl-panel text-xs text-sl-muted">
        Kein aktiver Space im aktuellen Benutzerkontext ausgewählt.
      </div>
    );
  }

  const aktiveSubSpaces = childSpaces.filter((s) => s.status === 'ACTIVE');
  const archivierteSubSpaces = childSpaces.filter((s) => s.status === 'ARCHIVED');
  const { speicher } = space;
  const balkenBreite = Math.min(100, speicher.auslastungProzent ?? 0);

  return (
    <section className="max-w-4xl space-y-6">
      <header className="border-b border-sl-border pb-4">
        <h1 className="font-display text-lg text-sl-heading">{space.name}</h1>
        <p className="mt-1 text-xs text-sl-muted">
          Space-Übersicht ({holeSpaceKindLabel(space.kind)}, Ebene {space.depth}) · Rolle:{' '}
          <span className="font-mono text-sl-primary">{space.effectiveRole}</span>
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="sl-card">
          <div className="flex items-center gap-2 text-xs text-sl-muted">
            <FolderTree className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
            <span>Aktive Unter-Spaces</span>
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-sl-heading tabular-nums">
            {aktiveSubSpaces.length}
          </div>
        </div>

        <div className="sl-card">
          <div className="flex items-center gap-2 text-xs text-sl-muted">
            <Archive className="h-3.5 w-3.5 text-sl-subtle" aria-hidden="true" />
            <span>Archivierte Unter-Spaces</span>
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-sl-heading tabular-nums">
            {archivierteSubSpaces.length}
          </div>
        </div>

        <div className="sl-card">
          <div className="flex items-center gap-2 text-xs text-sl-muted">
            <HardDrive className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
            <span>Storage-Node</span>
          </div>
          <div className="mt-2 font-mono text-sm font-semibold text-sl-heading">
            {speicher.nodeId}
          </div>
        </div>
      </div>

      {/* Space-Speicherpool */}
      <div className="sl-panel space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-sl-heading">Space-Speicherpool</h2>
          <span className="font-mono text-xs text-sl-primary tabular-nums">
            {speicher.istByoNode
              ? `${formatiereBytes(speicher.usedBytes)} · Eigener Speicher (BYO)`
              : `${formatiereBytes(speicher.usedBytes)} / ${
                  speicher.quotaBytes !== null ? formatiereBytes(speicher.quotaBytes) : 'Unbegrenzt'
                }${speicher.auslastungProzent !== null ? ` (${speicher.auslastungProzent} %)` : ''}`}
          </span>
        </div>

        {!speicher.istByoNode && speicher.quotaBytes !== null && (
          <div className="h-2 w-full overflow-hidden rounded-sl-sm bg-sl-canvas">
            <div
              className={`h-full transition-all ${
                speicher.hardLimitErreicht
                  ? 'bg-sl-danger'
                  : speicher.softLimitErreicht
                    ? 'bg-sl-accent'
                    : 'bg-sl-success'
              }`}
              style={{ width: `${balkenBreite}%` }}
            />
          </div>
        )}

        <p className="text-xs text-sl-muted">
          {speicher.istByoNode
            ? 'Dieser Space nutzt einen eigenen BYO-Storage-Node. Das System-Pool-Limit greift nicht.'
            : space.storageMode === 'inherit_parent'
              ? 'Dieser Space teilt sich den Speicherpool seines übergeordneten Spaces.'
              : `Ab ${speicher.softLimitPercent} % wird ein Warnbanner angezeigt; bei 100 % werden neue Uploads automatisch gestoppt, während Downloads und Lesefunktionen offen bleiben.`}
        </p>
      </div>

      {!hatSpaceAdminPlugins && (
        <div className="sl-panel text-xs leading-relaxed text-sl-muted">
          Für die vollständige Verwaltung von Spaces, Unter-Spaces, Mitgliedern, Rollen, Tags und
          Einladungslinks installiere das System-Plugin{' '}
          <span className="font-mono text-sl-primary">SidelineOS-org-admin</span>.
        </div>
      )}
    </section>
  );
}
