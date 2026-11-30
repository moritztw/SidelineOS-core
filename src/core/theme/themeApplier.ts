import {
  berechneAufgeloesteThemeVariablen,
  type AufgeloestesThemeErgebnis,
  type BerechnetesThemeErgebnis,
  type PluginThemeFontDeclaration,
} from '../../shared/theme.ts';

const geladenePluginFonts = new Set<string>();

function bauePluginFontUrl(pluginId: string, pluginVersion: string, relFile: string): string {
  const bereinigt = relFile
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `/api/plugins/runtime/bundles/${encodeURIComponent(pluginId)}/${encodeURIComponent(pluginVersion)}/${bereinigt}`;
}

/**
 * Lädt lokale `.woff2`-Schriften eines aktivierten Theme-Plugins genau einmal über die
 * native Browser-`FontFace`-API (ohne externe CDNs und ohne injizierte `<style>`-Strings).
 */
export async function ladePluginThemeFonts(
  pluginId: string | null,
  pluginVersion: string | null,
  fonts?: readonly PluginThemeFontDeclaration[]
): Promise<void> {
  if (
    !pluginId ||
    !pluginVersion ||
    !fonts ||
    fonts.length === 0 ||
    typeof document === 'undefined' ||
    typeof FontFace === 'undefined' ||
    !document.fonts
  ) {
    return;
  }

  await Promise.all(
    fonts.map(async (font) => {
      const cacheKey = `${pluginId}@${pluginVersion}:${font.family}:${font.weight ?? '400'}:${font.style ?? 'normal'}:${font.file}`;
      if (geladenePluginFonts.has(cacheKey)) return;
      geladenePluginFonts.add(cacheKey);

      try {
        const url = bauePluginFontUrl(pluginId, pluginVersion, font.file);
        const face = new FontFace(font.family, `url("${url}") format("woff2")`, {
          weight: font.weight ?? '400',
          style: font.style ?? 'normal',
          display: 'swap',
        });
        const geladen = await face.load();
        document.fonts.add(geladen);
      } catch {
        // Fallback auf die sichere Core-System-Schrift ohne UI-Abbruch
        geladenePluginFonts.delete(cacheKey);
      }
    })
  );
}

/**
 * Wendet ein aufgelöstes Theme atomar auf `document.documentElement` an
 * (CSS Custom Properties + deklarative `data-sl-*`-Attribute + optionale lokale Plugin-Fonts).
 */
export function wendeThemeAufDokumentAn(
  aufgeloest: AufgeloestesThemeErgebnis,
  teamAkzentFarbe?: string | null
): BerechnetesThemeErgebnis {
  const berechnet = berechneAufgeloesteThemeVariablen(aufgeloest.preset, teamAkzentFarbe);

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    for (const [key, wert] of Object.entries(berechnet.cssVariablen)) {
      root.style.setProperty(key, wert);
    }
    for (const [attr, wert] of Object.entries(berechnet.dataAttributes)) {
      root.setAttribute(attr, wert);
    }
    void ladePluginThemeFonts(
      aufgeloest.pluginId,
      aufgeloest.pluginVersion,
      aufgeloest.preset.fonts
    );
  }

  return berechnet;
}
