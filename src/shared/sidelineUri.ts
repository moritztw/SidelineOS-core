import type { PluginManifest } from '../sdk/plugin.ts';
import type { PluginId } from './types.ts';

export interface SidelineUriRef {
  raw: string;
  originInstance?: string;
  pluginSlug: PluginId;
  entityType: string;
  id: string;
}

export type SidelineUriAufloesung =
  | {
      ok: true;
      uri: SidelineUriRef;
      pluginId: PluginId;
      routeSegment: string;
      href: string;
    }
  | {
      ok: false;
      fehler: string;
      grund: 'INVALID_URI' | 'PLUGIN_NOT_INSTALLED' | 'PLUGIN_DISABLED' | 'ENTITY_UNSUPPORTED';
      pluginId?: PluginId;
    };

const ORIGIN_INSTANCE_REGEX = /^[a-z0-9][a-z0-9.-]{1,120}[a-z0-9]$/i;
const PLUGIN_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/;
const ENTITY_TYPE_REGEX = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const ENTITY_ID_REGEX = /^[a-zA-Z0-9._:@-]{1,128}$/;

/**
 * Parst und validiert eine generische Cross-Plugin-URI:
 * - Lokal:     `sideline://<pluginSlug>/<entityType>/<id>`
 * - Föderiert: `sideline://@<originInstance>/<pluginSlug>/<entityType>/<id>`
 * Verhindert Path-Traversal, Kontrollzeichen und fremde Protokolle.
 */
export function parseSidelineUri(raw: string): SidelineUriRef | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('sideline://')) return null;

  const rest = trimmed.slice('sideline://'.length);
  const segmente = rest.split('/');

  let originInstance: string | undefined;
  let pluginRaw: string;
  let entityTypeRaw: string;
  let idRaw: string;

  if (segmente.length === 4 && segmente[0].startsWith('@')) {
    originInstance = segmente[0].slice(1).trim().toLowerCase();
    if (!ORIGIN_INSTANCE_REGEX.test(originInstance) || originInstance.includes('..')) {
      return null;
    }
    [, pluginRaw, entityTypeRaw, idRaw] = segmente;
  } else if (segmente.length === 3) {
    [pluginRaw, entityTypeRaw, idRaw] = segmente;
  } else {
    return null;
  }

  const [pluginSlug, entityType, id] = [pluginRaw, entityTypeRaw, idRaw].map((s) => {
    try {
      return decodeURIComponent(s).trim();
    } catch {
      return '';
    }
  });

  if (
    !PLUGIN_SLUG_REGEX.test(pluginSlug) ||
    !ENTITY_TYPE_REGEX.test(entityType) ||
    !ENTITY_ID_REGEX.test(id) ||
    id === '.' ||
    id === '..' ||
    id.includes('..')
  ) {
    return null;
  }

  const prefix = originInstance ? `sideline://@${originInstance}` : 'sideline:/';
  return {
    raw: `${prefix}/${pluginSlug}/${entityType}/${encodeURIComponent(id)}`,
    ...(originInstance ? { originInstance } : {}),
    pluginSlug,
    entityType,
    id,
  };
}

export function formatSidelineUri(params: {
  originInstance?: string;
  pluginSlug: PluginId;
  entityType: string;
  id: string;
}): string {
  const prefix = params.originInstance ? `sideline://@${params.originInstance}` : 'sideline:/';
  const parsed = parseSidelineUri(
    `${prefix}/${params.pluginSlug}/${params.entityType}/${encodeURIComponent(params.id)}`
  );
  if (!parsed) {
    throw new Error('Ungültige Parameter für sideline://-URI.');
  }
  return parsed.raw;
}

/** Kanonische Source-URI für angepinnte Startseiten-Inhalte (Mein Bereich / Space-Hub). */
export function baueHomeSourceUri(scopeType: 'user' | 'space', scopeId: string): string {
  return formatSidelineUri({
    pluginSlug: 'core',
    entityType: scopeType === 'user' ? 'user-home' : 'space-home',
    id: scopeId,
  });
}

/**
 * Löst eine `sideline://`-URI fachlogikfrei anhand der installierten Plugin-Manifeste auf.
 * Unterstützt optionale `entityRoutes`-Templates im Manifest (z. B. `editor/:id`) sowie einen
 * deterministischen Fallback (`<entityType>/<id>`).
 */
export function loeseSidelineUriAuf(
  rawUri: string,
  plugins: ReadonlyArray<{ pluginId: PluginId; enabledGlobally: boolean; manifest: PluginManifest }>
): SidelineUriAufloesung {
  const parsed = parseSidelineUri(rawUri);
  if (!parsed) {
    return {
      ok: false,
      grund: 'INVALID_URI',
      fehler: 'Ungültige sideline://-URI (erwartet: sideline://<plugin>/<entityType>/<id>).',
    };
  }

  const treffer = plugins.find((p) => p.pluginId === parsed.pluginSlug);
  if (!treffer) {
    return {
      ok: false,
      grund: 'PLUGIN_NOT_INSTALLED',
      pluginId: parsed.pluginSlug,
      fehler: `Ziel-Plugin "${parsed.pluginSlug}" ist nicht installiert.`,
    };
  }

  if (!treffer.enabledGlobally) {
    return {
      ok: false,
      grund: 'PLUGIN_DISABLED',
      pluginId: parsed.pluginSlug,
      fehler: `Ziel-Plugin "${parsed.pluginSlug}" ist derzeit deaktiviert.`,
    };
  }

  const definierteRouten = treffer.manifest.entityRoutes ?? [];
  let routeSegment: string;

  if (definierteRouten.length > 0) {
    const passend = definierteRouten.find((r) => r.entityType === parsed.entityType);
    if (!passend) {
      return {
        ok: false,
        grund: 'ENTITY_UNSUPPORTED',
        pluginId: parsed.pluginSlug,
        fehler: `Plugin "${parsed.pluginSlug}" unterstützt den Entitätstyp "${parsed.entityType}" nicht.`,
      };
    }
    routeSegment = passend.routeTemplate
      .replace(/^\/+/, '')
      .replace(':id', encodeURIComponent(parsed.id));
  } else {
    routeSegment = `${encodeURIComponent(parsed.entityType)}/${encodeURIComponent(parsed.id)}`;
  }

  return {
    ok: true,
    uri: parsed,
    pluginId: parsed.pluginSlug,
    routeSegment,
    href: `/modules/${encodeURIComponent(parsed.pluginSlug)}/${routeSegment}`,
  };
}
