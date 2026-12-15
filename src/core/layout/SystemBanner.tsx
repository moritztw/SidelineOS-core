import { AlertTriangle, Archive, Lock, Wrench } from 'lucide-react';
import type { WartungsModusStatus } from '../../shared/types.ts';
import type { SessionSpaceDTO } from '../apiClient.ts';

interface SystemBannerProps {
  space: SessionSpaceDTO | null;
  maintenance?: WartungsModusStatus | null;
  istSysadmin?: boolean;
  onSpaceSpeicherOeffnen?: () => void;
  onSystemOeffnen?: () => void;
}

export function formatiereBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KiB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MiB`;
  return `${(mb / 1024).toFixed(2)} GiB`;
}

/**
 * Globaler Core-System-Banner unterhalb der TopBar:
 * - Aktiver Wartungsmodus-Hinweis für Sysadmins.
 * - 90 %-Soft-Limit Warnung & 100 %-Hard-Limit Upload-Stopp für Space-Admins.
 * - Hinweis auf aktiven Archiv-Lesemodus (HTTP 409) und Checkout-Lock (HTTP 423).
 */
export function SystemBanner({
  space,
  maintenance,
  istSysadmin = false,
  onSpaceSpeicherOeffnen,
  onSystemOeffnen,
}: SystemBannerProps) {
  const istAdmin = space?.effectiveRole === 'SPACE_ADMIN';

  const zeigeWartungsHinweis = Boolean(istSysadmin && maintenance?.aktiv);
  const zeigeSpeicherWarnung = Boolean(
    istAdmin &&
      space &&
      !space.speicher.istByoNode &&
      (space.speicher.softLimitErreicht || space.speicher.hardLimitErreicht)
  );
  const zeigeArchivHinweis = space?.status === 'ARCHIVED';
  const zeigeLockHinweis = space?.status === 'LOCKED';

  if (
    !zeigeWartungsHinweis &&
    !zeigeSpeicherWarnung &&
    !zeigeArchivHinweis &&
    !zeigeLockHinweis
  ) {
    return null;
  }

  return (
    <div className="border-b border-sl-border bg-sl-surface">
      <div className="mx-auto flex max-w-[1440px] flex-col divide-y divide-sl-border px-4 sm:px-6">
        {zeigeWartungsHinweis && maintenance && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
          >
            <div className="flex items-center gap-2.5">
              <Wrench className="h-4 w-4 shrink-0 text-sl-warning-text" aria-hidden="true" />
              <span className="text-sl-primary">
                <strong className="font-semibold text-sl-warning-text">
                  Wartungsmodus aktiv:
                </strong>{' '}
                Reguläre Nutzer erhalten HTTP 503.{' '}
                {maintenance.nachricht ? `Nachricht: „${maintenance.nachricht}“` : ''}
              </span>
            </div>
            {onSystemOeffnen && (
              <button
                type="button"
                onClick={onSystemOeffnen}
                className="text-xs font-medium text-sl-accent hover:text-sl-accent-hover whitespace-nowrap"
              >
                Wartung verwalten
              </button>
            )}
          </div>
        )}

        {zeigeSpeicherWarnung && space && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle
                className={`h-4 w-4 shrink-0 ${
                  space.speicher.hardLimitErreicht ? 'text-sl-danger-text' : 'text-sl-accent'
                }`}
                aria-hidden="true"
              />
              <span className="text-sl-primary">
                {space.speicher.hardLimitErreicht ? (
                  <>
                    <strong className="font-semibold text-sl-danger-text">
                      Speicherlimit erreicht (100 % · Upload-Stopp):
                    </strong>{' '}
                    Neue Uploads für {space.name} sind gesperrt; Lese- und Analysefunktionen bleiben
                    verfügbar.
                  </>
                ) : (
                  <>
                    <strong className="font-semibold text-sl-warning-text">
                      Space-Speicherpool bei{' '}
                      <span className="font-mono tabular-nums">
                        {space.speicher.auslastungProzent ?? space.speicher.softLimitPercent} %
                      </span>
                      :
                    </strong>{' '}
                    <span className="font-mono tabular-nums">
                      {formatiereBytes(space.speicher.usedBytes)} /{' '}
                      {formatiereBytes(space.speicher.quotaBytes ?? 0)}
                    </span>{' '}
                    belegt.
                  </>
                )}
              </span>
            </div>
            {onSpaceSpeicherOeffnen && (
              <button
                type="button"
                onClick={onSpaceSpeicherOeffnen}
                className="text-xs font-medium text-sl-accent hover:text-sl-accent-hover whitespace-nowrap"
              >
                Speicher prüfen
              </button>
            )}
          </div>
        )}

        {zeigeArchivHinweis && space && (
          <div role="status" className="flex items-center gap-2.5 py-2 text-xs text-sl-muted">
            <Archive className="h-3.5 w-3.5 shrink-0 text-sl-subtle" aria-hidden="true" />
            <span>
              <strong className="font-semibold text-sl-primary">Archiv-Lesemodus:</strong> Der Space
              „{space.name}“ ist archiviert. Historische Inhalte bleiben lesbar, Änderungen und
              Uploads sind gesperrt.
            </span>
          </div>
        )}

        {zeigeLockHinweis && space && (
          <div role="status" className="flex items-center gap-2.5 py-2 text-xs text-sl-muted">
            <Lock className="h-3.5 w-3.5 shrink-0 text-sl-warning-text" aria-hidden="true" />
            <span>
              <strong className="font-semibold text-sl-warning-text">
                Space ausgecheckt (Schreibsperre):
              </strong>{' '}
              Der Space „{space.name}“ wird aktuell extern bearbeitet
              {space.lockOwnerNode ? ` (${space.lockOwnerNode})` : ''}. Lesezugriffe bleiben offen;
              Änderungen sind bis zum Zurückspielen gesperrt.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
