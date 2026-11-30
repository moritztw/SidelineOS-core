import { AlertTriangle, Check, Eye, RotateCcw } from 'lucide-react';
import {
  CORE_STANDARD_THEME_PRESET,
  STANDARD_THEME_REF,
  berechneAufgeloesteThemeVariablen,
  type PluginThemePreset,
  type VerfuegbaresThemeEintrag,
} from '../../shared/theme.ts';

interface ThemeGalleryProps {
  /** Aktuell gewählte Referenz ("" = Instanz-Standard, sofern `zeigeInstanzOption` aktiv) */
  ausgewaehltRef: string;
  /** Zeigt die Option „Instanz-Standard verwenden“ (im Benutzerprofil) */
  zeigeInstanzOption?: boolean;
  /** Aktuell aktives Instanz-Standard-Theme (zur Vorschau der Instanz-Standard-Karte) */
  instanzThemeRef?: string;
  /** Optionale Team-Akzentfarbe zur realistischen Vorschau */
  teamAkzentFarbe?: string | null;
  verfuegbareThemes: VerfuegbaresThemeEintrag[];
  /** Aktive Live-Vorschau-Referenz, sofern gerade ungespeichert getestet wird */
  previewThemeRef?: string | null;
  disabled?: boolean;
  onAuswaehlen: (themeRef: string) => void;
  onVorschauVerwerfen?: () => void;
}

const CARD_STYLE_LABELS: Record<string, string> = {
  bordered: 'Rahmen',
  elevated: 'Tiefenschatten',
  glass: 'Glas',
  brutalist: 'Brutalist',
};

const DENSITY_LABELS: Record<string, string> = {
  compact: 'Kompakt',
  comfortable: 'Standard',
  spacious: 'Luftig',
};

function MiniThemeVorschau({
  preset,
  teamAkzentFarbe,
}: {
  preset: PluginThemePreset;
  teamAkzentFarbe?: string | null;
}) {
  const berechnet = berechneAufgeloesteThemeVariablen(preset, teamAkzentFarbe);
  const v = berechnet.cssVariablen;
  const istBrutalist = berechnet.style.cardStyle === 'brutalist';

  return (
    <div
      aria-hidden="true"
      className="relative h-24 w-full overflow-hidden border"
      style={{
        backgroundColor: v['--sl-bg-canvas'],
        backgroundImage: v['--sl-canvas-bg-image'],
        backgroundSize: v['--sl-canvas-bg-size'],
        borderColor: v['--sl-border'],
        borderRadius: v['--sl-radius-md'],
        fontFamily: v['--sl-font-sans'],
      }}
    >
      {/* Mini-TopBar */}
      <div
        className="flex h-6 items-center justify-between px-2.5"
        style={{
          backgroundColor: v['--sl-bg-topbar-rendered'],
          borderBottom: `${v['--sl-border-width']} solid ${v['--sl-border']}`,
        }}
      >
        <span
          className="text-[9px] font-bold tracking-tight"
          style={{
            color: v['--sl-text-heading'],
            fontFamily: v['--sl-font-display'],
          }}
        >
          SidelineOS
        </span>
        <div className="flex items-center gap-1.5">
          <span
            className="h-1 w-4"
            style={{
              backgroundColor: v['--sl-accent'],
              borderRadius: v['--sl-radius-sm'],
            }}
          />
          <span
            className="h-1 w-3 opacity-60"
            style={{
              backgroundColor: v['--sl-text-muted'],
              borderRadius: v['--sl-radius-sm'],
            }}
          />
        </div>
      </div>

      {/* Mini-Arbeitsbereich */}
      <div className="grid grid-cols-3 gap-2 p-2.5">
        <div
          className="col-span-2 p-2"
          style={{
            backgroundColor: v['--sl-bg-surface-rendered'],
            border: `${istBrutalist ? '2px' : v['--sl-border-width']} solid ${istBrutalist ? v['--sl-border-strong'] : v['--sl-border']}`,
            borderRadius: v['--sl-radius-sm'],
            boxShadow: v['--sl-shadow-surface'],
          }}
        >
          <div
            className="text-[9px] leading-tight"
            style={{
              color: v['--sl-text-heading'],
              fontFamily: v['--sl-font-display'],
              fontWeight: Number(v['--sl-font-weight-heading']) || 600,
            }}
          >
            Übersicht
          </div>
          <div
            className="mt-1 h-1.5 w-3/4 rounded-xs opacity-70"
            style={{ backgroundColor: v['--sl-text-muted'] }}
          />
          <div className="mt-2 flex items-center gap-1.5">
            <span
              className="inline-block px-1.5 py-0.5 text-[8px] font-semibold"
              style={{
                borderRadius: v['--sl-radius-sm'],
                backgroundColor:
                  berechnet.style.buttonStyle === 'soft'
                    ? v['--sl-accent-soft']
                    : berechnet.style.buttonStyle === 'outline'
                      ? 'transparent'
                      : v['--sl-accent'],
                color:
                  berechnet.style.buttonStyle === 'solid'
                    ? v['--sl-accent-contrast']
                    : v['--sl-accent'],
                border:
                  berechnet.style.buttonStyle === 'outline'
                    ? `1px solid ${v['--sl-accent']}`
                    : '1px solid transparent',
              }}
            >
              Aktion
            </span>
          </div>
        </div>

        <div
          className="space-y-1.5 p-2"
          style={{
            backgroundColor: v['--sl-bg-surface-rendered'],
            border: `${v['--sl-border-width']} solid ${v['--sl-border']}`,
            borderRadius: v['--sl-radius-sm'],
          }}
        >
          <div className="h-1.5 w-full rounded-xs" style={{ backgroundColor: v['--sl-bg-active'] }} />
          <div className="h-1.5 w-2/3 rounded-xs opacity-60" style={{ backgroundColor: v['--sl-text-subtle'] }} />
          <div className="h-1.5 w-4/5 rounded-xs opacity-60" style={{ backgroundColor: v['--sl-text-subtle'] }} />
        </div>
      </div>
    </div>
  );
}

/**
 * Visuelle Theme-Galerie mit isolierten Mini-Vorschaukarten, WCAG-Kontrasthinweis
 * und Live-Vorschau-Leiste (eingesetzt in Profil & System-Administration).
 */
export function ThemeGallery({
  ausgewaehltRef,
  zeigeInstanzOption = false,
  instanzThemeRef = STANDARD_THEME_REF,
  teamAkzentFarbe,
  verfuegbareThemes,
  previewThemeRef,
  disabled = false,
  onAuswaehlen,
  onVorschauVerwerfen,
}: ThemeGalleryProps) {
  const instanzPreset =
    verfuegbareThemes.find((t) => t.themeRef === instanzThemeRef)?.preset ??
    CORE_STANDARD_THEME_PRESET;

  const eintraege: Array<{
    key: string;
    refValue: string;
    titel: string;
    quelle: string;
    beschreibung?: string;
    preset: PluginThemePreset;
  }> = [];

  if (zeigeInstanzOption) {
    eintraege.push({
      key: '__instance__',
      refValue: '',
      titel: 'Instanz-Standard',
      quelle: `Aktiv: ${instanzPreset.name}`,
      beschreibung: 'Folgt automatisch dem von der Administration gesetzten Standard-Theme.',
      preset: instanzPreset,
    });
  }

  eintraege.push({
    key: STANDARD_THEME_REF,
    refValue: STANDARD_THEME_REF,
    titel: CORE_STANDARD_THEME_PRESET.name,
    quelle: 'Core',
    beschreibung: CORE_STANDARD_THEME_PRESET.beschreibung,
    preset: CORE_STANDARD_THEME_PRESET,
  });

  for (const eintrag of verfuegbareThemes) {
    eintraege.push({
      key: eintrag.themeRef,
      refValue: eintrag.themeRef,
      titel: eintrag.preset.name,
      quelle: eintrag.pluginName ?? eintrag.pluginId ?? 'Plugin',
      beschreibung: eintrag.preset.beschreibung,
      preset: eintrag.preset,
    });
  }

  return (
    <div className="space-y-3">
      {previewThemeRef !== undefined && previewThemeRef !== null && onVorschauVerwerfen && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-sl-md border border-sl-warning/50 bg-sl-warning/10 px-3 py-2 text-xs text-sl-warning-text"
        >
          <span className="inline-flex items-center gap-2">
            <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Live-Vorschau aktiv – Änderungen erst nach dem Speichern dauerhaft übernehmen.</span>
          </span>
          <button
            type="button"
            onClick={onVorschauVerwerfen}
            className="inline-flex items-center gap-1 font-medium text-sl-heading underline-offset-2 hover:underline"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Vorschau verwerfen</span>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {eintraege.map((eintrag) => {
          const aktiv = ausgewaehltRef === eintrag.refValue;
          const berechnet = berechneAufgeloesteThemeVariablen(eintrag.preset, teamAkzentFarbe);
          const metaTeile = [
            eintrag.preset.colorScheme === 'light' ? 'Hell' : 'Dunkel',
            CARD_STYLE_LABELS[berechnet.style.cardStyle] ?? berechnet.style.cardStyle,
            DENSITY_LABELS[berechnet.style.density] ?? berechnet.style.density,
          ];

          return (
            <button
              key={eintrag.key}
              type="button"
              disabled={disabled}
              aria-pressed={aktiv}
              onClick={() => onAuswaehlen(eintrag.refValue)}
              className={`group flex flex-col gap-2.5 rounded-sl-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sl-ring disabled:opacity-60 ${
                aktiv
                  ? 'border-sl-accent bg-sl-active/60'
                  : 'border-sl-border bg-sl-canvas/60 hover:border-sl-border-strong hover:bg-sl-hover/60'
              }`}
            >
              <MiniThemeVorschau preset={eintrag.preset} teamAkzentFarbe={teamAkzentFarbe} />

              <div className="min-w-0 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-display text-xs font-semibold text-sl-heading">
                    {eintrag.titel}
                  </span>
                  {aktiv && (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-sl-accent">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Aktiv</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-sl-subtle">
                  <span>{eintrag.quelle}</span>
                  <span aria-hidden="true">·</span>
                  <span>{metaTeile.join(' · ')}</span>
                </div>

                {eintrag.beschreibung && (
                  <p className="line-clamp-2 text-[11px] leading-relaxed text-sl-muted">
                    {eintrag.beschreibung}
                  </p>
                )}

                {!berechnet.kontrast.ok && (
                  <div className="flex items-center gap-1 pt-0.5 text-[11px] text-sl-warning-text">
                    <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      Kontrast-Hinweis: {berechnet.kontrast.hinweise[0]}
                    </span>
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
