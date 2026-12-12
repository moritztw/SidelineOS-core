import {
  MAX_DYNAMISCHE_PLUGIN_THEMES,
  MAX_STATISCHE_PLUGIN_THEMES,
  STANDARD_THEME_REF,
  bereinigePluginThemePresets,
  parseThemeRef,
  type PluginThemePreset,
} from '../../shared/theme.ts';
import type { CoreRepository, InstalliertesPluginDatensatz } from '../db/coreRepository.ts';
import type { PluginBackendHost } from '../plugins/backendHost.ts';

export interface PublicThemePluginInfo {
  pluginId: string;
  pluginName: string;
  pluginVersion: string;
  themes: PluginThemePreset[];
}

async function ladeUndBereinigePluginThemes(
  eintrag: InstalliertesPluginDatensatz,
  backendHost?: PluginBackendHost
): Promise<PluginThemePreset[]> {
  const statische = Array.isArray(eintrag.manifest.themes) ? eintrag.manifest.themes : [];
  const dynamische =
    backendHost && eintrag.manifest.permissions.includes('theme:presets')
      ? await backendHost.listeDynamischePluginThemes(eintrag.pluginId)
      : null;

  if (dynamische === null) {
    return bereinigePluginThemePresets(statische, MAX_STATISCHE_PLUGIN_THEMES);
  }

  // Statische Manifest-Presets bleiben in stabiler Reihenfolge zuerst geschützt;
  // dynamische Katalog-Presets werden nach `id` dedupliziert dahinter ergänzt.
  const kombiniert: unknown[] = [...statische, ...dynamische];
  return bereinigePluginThemePresets(kombiniert, MAX_DYNAMISCHE_PLUGIN_THEMES);
}

export async function listeOeffentlichePluginThemes(
  repo: CoreRepository,
  backendHost?: PluginBackendHost
): Promise<PublicThemePluginInfo[]> {
  const installierte = await repo.listeInstalliertePlugins();
  const ergebnis: PublicThemePluginInfo[] = [];

  for (const eintrag of installierte) {
    if (!eintrag.enabledGlobally) continue;
    const bereinigt = await ladeUndBereinigePluginThemes(eintrag, backendHost);
    if (bereinigt.length === 0) continue;
    ergebnis.push({
      pluginId: eintrag.pluginId,
      pluginName: eintrag.manifest.name,
      pluginVersion: eintrag.version,
      themes: bereinigt,
    });
  }

  return ergebnis;
}

export async function validiereThemeAuswahlFuerInstanz(
  repo: CoreRepository,
  rawThemeRef: unknown,
  optionen: { erlaubeLeer?: boolean; backendHost?: PluginBackendHost } = {}
): Promise<
  | { ok: true; themeRef: string | undefined }
  | { ok: false; status: number; fehler: string }
> {
  if (rawThemeRef === null || rawThemeRef === '') {
    return { ok: true, themeRef: optionen.erlaubeLeer ? undefined : STANDARD_THEME_REF };
  }

  if (typeof rawThemeRef !== 'string') {
    return { ok: false, status: 400, fehler: 'Ungültige Theme-Referenz.' };
  }

  const trimmed = rawThemeRef.trim();
  if (!trimmed) {
    return { ok: true, themeRef: optionen.erlaubeLeer ? undefined : STANDARD_THEME_REF };
  }

  const parsed = parseThemeRef(trimmed);
  if (!parsed) {
    return {
      ok: false,
      status: 400,
      fehler: 'Ungültiges Theme-Format (erwartet "core:default" oder "<pluginId>:<themeId>").',
    };
  }

  if (parsed.typ === 'core') {
    return { ok: true, themeRef: STANDARD_THEME_REF };
  }

  const pluginStatus = await repo.findePlugin(parsed.pluginId);
  if (!pluginStatus) {
    return {
      ok: false,
      status: 404,
      fehler: `Theme-Plugin "${parsed.pluginId}" ist nicht installiert.`,
    };
  }
  if (!pluginStatus.enabledGlobally) {
    return {
      ok: false,
      status: 409,
      fehler: `Theme-Plugin "${parsed.pluginId}" ist global deaktiviert.`,
    };
  }

  const alleThemes = await ladeUndBereinigePluginThemes(pluginStatus, optionen.backendHost);
  if (alleThemes.length > 0 && !alleThemes.some((t) => t.id === parsed.themeId)) {
    return {
      ok: false,
      status: 404,
      fehler: `Theme-Preset "${parsed.themeId}" wurde in Plugin "${parsed.pluginId}" nicht gefunden.`,
    };
  }

  return { ok: true, themeRef: `${parsed.pluginId}:${parsed.themeId}` };
}
