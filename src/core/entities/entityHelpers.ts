import type {
  EntityLinkConfig,
  EntityPresetSubjectMode,
} from '../../sdk/plugin.ts';
import { parseSidelineUri } from '../../shared/sidelineUri.ts';
import type { ScopeTyp } from '../../shared/types.ts';

/**
 * Clientseitige Absicherung für Thumbnail-URLs (nur https://, http:// oder /api/...).
 */
export function istSichereThumbnailUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  if (trimmed.startsWith('/api/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Liefert eine verständliche Beschriftung für den Bezugskontext eines angehefteten Presets,
 * damit Betrachter und Space-Admins jederzeit transparent sehen, auf wen sich "zuletzt..." bezieht.
 */
export function formatiereBezugskontextLabel(
  config?: EntityLinkConfig | null,
  scopeType?: ScopeTyp
): string | null {
  const mode = config?.subjectMode;
  if (!mode) {
    return scopeType === 'user' ? 'Für dich' : null;
  }
  switch (mode) {
    case 'viewer':
      return 'Für dich';
    case 'space':
      return 'Im Space';
    case 'pin_creator':
      return config?.subjectUserLabel
        ? `Von ${config.subjectUserLabel}`
        : 'Vom Ersteller';
    case 'member':
      return config?.subjectUserLabel
        ? `Für ${config.subjectUserLabel}`
        : 'Für ausgewähltes Mitglied';
    default:
      return null;
  }
}

export function holeSubjectModeOptionText(mode: EntityPresetSubjectMode): {
  label: string;
  beschreibung: string;
} {
  switch (mode) {
    case 'viewer':
      return {
        label: 'Jeweiliger Betrachter (persönlich)',
        beschreibung: 'Jede Person sieht hier ihre eigenen zuletzt genutzten Inhalte.',
      };
    case 'space':
      return {
        label: 'Gesamter Space',
        beschreibung: 'Zeigt die aktuellsten Inhalte aus diesem Space für alle Mitglieder.',
      };
    case 'pin_creator':
      return {
        label: 'Ersteller dieses Pins (du)',
        beschreibung: 'Zeigt deine Inhalte, sofern der jeweilige Betrachter Zugriff darauf hat.',
      };
    case 'member':
      return {
        label: 'Bestimmte Person im Space',
        beschreibung: 'Zeigt Inhalte eines ausgewählten Mitglieds (nur mit entsprechender Freigabe).',
      };
  }
}

export function leseSynthetischeWidgetUri(
  uri: string
): { pluginId: string; widgetId: string } | null {
  const parsed = parseSidelineUri(uri);
  if (!parsed || parsed.entityType !== 'widget') return null;
  return { pluginId: parsed.pluginSlug, widgetId: parsed.id };
}
