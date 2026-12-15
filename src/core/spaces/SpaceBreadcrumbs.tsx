import { ChevronRight } from 'lucide-react';
import type { SpaceBreadcrumbEintrag } from '../../shared/types.ts';

interface SpaceBreadcrumbsProps {
  breadcrumbs: SpaceBreadcrumbEintrag[];
  aktuellerAbschnitt?: string | null;
  onSpaceWaehlen: (spaceId: string) => void;
}

/**
 * Hierarchischer Navigationspfad in Zone 3 (`Verein / Team / Unit`),
 * jedes übergeordnete Space-Segment ist direkt klickbar.
 */
export function SpaceBreadcrumbs({
  breadcrumbs,
  aktuellerAbschnitt,
  onSpaceWaehlen,
}: SpaceBreadcrumbsProps) {
  if (breadcrumbs.length === 0) return null;

  return (
    <nav
      aria-label="Space-Pfad"
      className="mb-4 flex items-center gap-1 overflow-x-auto border-b border-sl-border/70 pb-3 text-xs text-sl-muted"
    >
      {breadcrumbs.map((crumb, idx) => {
        const istLetzterSpace = idx === breadcrumbs.length - 1;
        const istEndpunkt = istLetzterSpace && !aktuellerAbschnitt;
        return (
          <div key={crumb.id} className="flex shrink-0 items-center gap-1">
            {idx > 0 && (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-sl-subtle" aria-hidden="true" />
            )}
            {istEndpunkt ? (
              <span
                aria-current="page"
                className="font-medium text-sl-heading whitespace-nowrap"
              >
                {crumb.name}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onSpaceWaehlen(crumb.id)}
                className="rounded-sl-sm px-1.5 py-0.5 text-sl-muted transition-colors hover:bg-sl-hover hover:text-sl-heading whitespace-nowrap"
              >
                {crumb.name}
              </button>
            )}
          </div>
        );
      })}

      {aktuellerAbschnitt && (
        <div className="flex shrink-0 items-center gap-1">
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-sl-subtle" aria-hidden="true" />
          <span aria-current="page" className="font-medium text-sl-heading whitespace-nowrap">
            {aktuellerAbschnitt}
          </span>
        </div>
      )}
    </nav>
  );
}
