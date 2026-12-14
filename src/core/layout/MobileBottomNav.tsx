import { LayoutGrid, MoreHorizontal, Users } from 'lucide-react';
import type { SidelinePlugin } from '../../sdk/plugin.ts';
import type { CoreBereich, PluginId } from '../../shared/types.ts';
import { holePluginIcon } from './pluginUiHelpers.ts';

interface MobileBottomNavProps {
  bereich: CoreBereich;
  scopeModus: 'user' | 'space';
  aktiveScopePlugins: SidelinePlugin[];
  aktivesPluginId: PluginId | null;
  onUebersichtOeffnen: () => void;
  onMitgliederOeffnen: () => void;
  onModulOeffnen: (pluginId: PluginId) => void;
  onMehrOeffnen: () => void;
}

/**
 * Kompakte mobile Bottom-Tab-Bar (< lg, 56px hoch).
 * Zeigt maximal 4 Einträge (Übersicht + bis zu 2 primäre Bereiche + Mehr).
 */
export function MobileBottomNav({
  bereich,
  scopeModus,
  aktiveScopePlugins,
  aktivesPluginId,
  onUebersichtOeffnen,
  onMitgliederOeffnen,
  onModulOeffnen,
  onMehrOeffnen,
}: MobileBottomNavProps) {
  const appPlugins = aktiveScopePlugins.filter(
    (p) => p.manifest.navigation.surface === 'app' && Boolean(p.HauptAnsicht)
  );
  const primaerPlugins = appPlugins.slice(0, 2);
  const istHubAktiv = bereich === 'me-hub' || bereich === 'space-hub';

  return (
    <nav
      aria-label="Mobile Schnellnavigation"
      className="fixed inset-x-0 bottom-0 z-30 flex h-14 items-center justify-around border-t border-sl-border bg-sl-surface/95 px-2 backdrop-blur-md lg:hidden"
    >
      <button
        type="button"
        onClick={onUebersichtOeffnen}
        aria-current={istHubAktiv ? 'page' : undefined}
        className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium whitespace-nowrap ${
          istHubAktiv ? 'text-sl-accent' : 'text-sl-muted hover:text-sl-heading'
        }`}
      >
        <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">Übersicht</span>
      </button>

      {primaerPlugins.map((plugin) => {
        const Icon = holePluginIcon(plugin.manifest.icon);
        const aktiv = bereich === 'modul' && aktivesPluginId === plugin.manifest.id;
        return (
          <button
            key={plugin.manifest.id}
            type="button"
            onClick={() => onModulOeffnen(plugin.manifest.id)}
            aria-current={aktiv ? 'page' : undefined}
            className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium whitespace-nowrap ${
              aktiv ? 'text-sl-accent' : 'text-sl-muted hover:text-sl-heading'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="max-w-[78px] truncate">{plugin.manifest.name}</span>
          </button>
        );
      })}

      {primaerPlugins.length < 2 && scopeModus === 'space' && (
        <button
          type="button"
          onClick={onMitgliederOeffnen}
          aria-current={bereich === 'space-members' ? 'page' : undefined}
          className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium whitespace-nowrap ${
            bereich === 'space-members' ? 'text-sl-accent' : 'text-sl-muted hover:text-sl-heading'
          }`}
        >
          <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">Mitglieder</span>
        </button>
      )}

      <button
        type="button"
        onClick={onMehrOeffnen}
        className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium text-sl-muted hover:text-sl-heading whitespace-nowrap"
      >
        <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">Mehr</span>
      </button>
    </nav>
  );
}
