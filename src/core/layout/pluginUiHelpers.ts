import {
  Activity,
  BarChart3,
  BookOpen,
  Building2,
  Calendar,
  ClipboardCheck,
  Clock,
  FileText,
  Film,
  FolderTree,
  GitBranch,
  Globe,
  HardDrive,
  Layers,
  Mail,
  Puzzle,
  Share2,
  Shield,
  Sparkles,
  Store,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type {
  PluginIconName,
  PluginNavigationSection,
  SidelinePlugin,
} from '../../sdk/plugin.ts';
import type { SessionSpaceDTO } from '../apiClient.ts';

export const PLUGIN_ICON_MAP: Record<PluginIconName, LucideIcon> = {
  film: Film,
  'book-open': BookOpen,
  'clipboard-check': ClipboardCheck,
  layers: Layers,
  puzzle: Puzzle,
  users: Users,
  'hard-drive': HardDrive,
  mail: Mail,
  store: Store,
  'git-branch': GitBranch,
  shield: Shield,
  calendar: Calendar,
  'bar-chart-3': BarChart3,
  activity: Activity,
  'share-2': Share2,
  clock: Clock,
  'file-text': FileText,
  globe: Globe,
  'building-2': Building2,
  'folder-tree': FolderTree,
  sparkles: Sparkles,
};

export function holePluginIcon(icon: PluginIconName): LucideIcon {
  return PLUGIN_ICON_MAP[icon] ?? Layers;
}

export interface SektionsMeta {
  id: PluginNavigationSection;
  label: string;
  kurzLabel: string;
  order: number;
}

export const NAV_SEKTIONEN: Record<PluginNavigationSection, SektionsMeta> = {
  overview: { id: 'overview', label: 'Übersicht', kurzLabel: 'Übersicht', order: 10 },
  organisation: { id: 'organisation', label: 'Organisation', kurzLabel: 'Organisation', order: 20 },
  tactics: { id: 'tactics', label: 'Taktik & Analyse', kurzLabel: 'Taktik', order: 30 },
  creation: { id: 'creation', label: 'Playbooks & Erstellung', kurzLabel: 'Playbooks', order: 40 },
  members: { id: 'members', label: 'Mitglieder', kurzLabel: 'Mitglieder', order: 50 },
  community: { id: 'community', label: 'Community & Teilen', kurzLabel: 'Community', order: 60 },
  tools: { id: 'tools', label: 'Werkzeuge', kurzLabel: 'Werkzeuge', order: 70 },
};

export interface GruppiertePluginSektion {
  section: PluginNavigationSection;
  label: string;
  plugins: SidelinePlugin[];
}

/**
 * Gruppiert aktive App-Plugins strikt dynamisch nach `manifest.navigation.section`
 * ohne hartcodierte Plugin-IDs.
 */
export function gruppiereAppPluginsNachSektion(
  plugins: readonly SidelinePlugin[]
): GruppiertePluginSektion[] {
  const appPlugins = plugins.filter(
    (p) => p.manifest.navigation.surface === 'app' && Boolean(p.HauptAnsicht)
  );
  const buckets = new Map<PluginNavigationSection, SidelinePlugin[]>();

  for (const plugin of appPlugins) {
    const raw = plugin.manifest.navigation.section;
    const section: PluginNavigationSection = raw && raw in NAV_SEKTIONEN ? raw : 'tools';
    const list = buckets.get(section) ?? [];
    list.push(plugin);
    buckets.set(section, list);
  }

  return Array.from(buckets.entries())
    .sort(([a], [b]) => NAV_SEKTIONEN[a].order - NAV_SEKTIONEN[b].order)
    .map(([section, liste]) => ({
      section,
      label: NAV_SEKTIONEN[section].label,
      plugins: liste.sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, 'de')),
    }));
}

export interface HierarchischerSpaceEintrag {
  space: SessionSpaceDTO;
  pfadNamen: string[];
  hatKinder: boolean;
}

/**
 * Sortiert Spaces in eine saubere hierarchische Baumreihenfolge (Tiefe 0..3),
 * sodass Unter-Spaces immer direkt unter ihrem übergeordneten Space erscheinen.
 */
export function ordneSpacesHierarchisch(
  spaces: readonly SessionSpaceDTO[]
): HierarchischerSpaceEintrag[] {
  const byId = new Map<string, SessionSpaceDTO>();
  const childrenByParent = new Map<string | null, SessionSpaceDTO[]>();

  for (const s of spaces) {
    byId.set(s.id, s);
  }

  for (const s of spaces) {
    const parentKey = s.parentSpaceId && byId.has(s.parentSpaceId) ? s.parentSpaceId : null;
    const list = childrenByParent.get(parentKey) ?? [];
    list.push(s);
    childrenByParent.set(parentKey, list);
  }

  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  const ergebnis: HierarchischerSpaceEintrag[] = [];
  const besucht = new Set<string>();

  const traversiere = (parentId: string | null, vorfahrenNamen: string[]) => {
    const kinder = childrenByParent.get(parentId) ?? [];
    for (const space of kinder) {
      if (besucht.has(space.id)) continue;
      besucht.add(space.id);
      const eigeneKinder = childrenByParent.get(space.id) ?? [];
      ergebnis.push({
        space,
        pfadNamen: vorfahrenNamen,
        hatKinder: eigeneKinder.length > 0,
      });
      traversiere(space.id, [...vorfahrenNamen, space.name]);
    }
  };

  traversiere(null, []);

  // Sicherheitsnetz für verwaiste Einträge
  for (const s of spaces) {
    if (!besucht.has(s.id)) {
      ergebnis.push({ space: s, pfadNamen: [], hatKinder: false });
    }
  }

  return ergebnis;
}

const RECENT_SPACES_KEY = 'sidelineos.recentSpaces';
const MAX_RECENT_SPACES = 5;

export function leseZuletztBesuchteSpaceIds(): string[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const roh = window.localStorage.getItem(RECENT_SPACES_KEY);
    if (!roh) return [];
    const parsed = JSON.parse(roh) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(0, MAX_RECENT_SPACES);
  } catch {
    return [];
  }
}

export function speichereBesuchtenSpaceId(spaceId: string): string[] {
  const aktuell = leseZuletztBesuchteSpaceIds().filter((id) => id !== spaceId);
  const neu = [spaceId, ...aktuell].slice(0, MAX_RECENT_SPACES);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(RECENT_SPACES_KEY, JSON.stringify(neu));
    }
  } catch {
    // Storage-Fehler still ignorieren
  }
  return neu;
}
