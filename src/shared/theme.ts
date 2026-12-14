/**
 * SidelineOS Theme Engine 2.0 — Semantische Design-Tokens, deklarative Stil-Varianten,
 * sichere Hintergrund-Muster, lokale Plugin-Fonts und Smart Derivation.
 *
 * Alle Core-UI-Komponenten und Fach-Plugins nutzen ausschließlich diese `--sl-*`-Variablen,
 * `data-sl-*`-Attribute und semantischen `.sl-*`-Klassen. Externe Theme-Plugins liefern rein
 * deklarative JSON-Presets (kein Roh-CSS, kein DOM-Override) — 100 % update-stabil und
 * vollständig abwärtskompatibel zu v1-Themes.
 */

export interface SidelineCssTokenDefinition {
  cssVar: `--sl-${string}`;
  tailwindColor?: string;
  defaultValue: string;
  kategorie: 'color' | 'geometry' | 'surface' | 'typography';
  beschreibung: string;
}

export const SIDELINE_CSS_TOKENS = {
  // --- Basis & Farbschema (v1-kompatibel) ---
  colorScheme: {
    cssVar: '--sl-color-scheme',
    defaultValue: 'dark',
    kategorie: 'color',
    beschreibung: 'Browser color-scheme ("dark" oder "light") für native Formulare & Scrollbars',
  },
  bgCanvas: {
    cssVar: '--sl-bg-canvas',
    tailwindColor: 'sl-canvas',
    defaultValue: '#0B0E11',
    kategorie: 'color',
    beschreibung: 'Globaler Seitenhintergrund und vertiefte Eingabeflächen',
  },
  bgTopbar: {
    cssVar: '--sl-bg-topbar',
    tailwindColor: 'sl-topbar',
    defaultValue: '#0F1318',
    kategorie: 'color',
    beschreibung: 'Hintergrund der festen TopBar',
  },
  bgSurface: {
    cssVar: '--sl-bg-surface',
    tailwindColor: 'sl-surface',
    defaultValue: '#13171D',
    kategorie: 'color',
    beschreibung: 'Karten-, Modal-, Sidebar- und Panel-Oberflächen',
  },
  bgElevated: {
    cssVar: '--sl-bg-elevated',
    tailwindColor: 'sl-elevated',
    defaultValue: '#1E2530',
    kategorie: 'color',
    beschreibung: 'Sekundäre Buttons und hervorgehobene Bedienelemente',
  },
  bgHover: {
    cssVar: '--sl-bg-hover',
    tailwindColor: 'sl-hover',
    defaultValue: '#192029',
    kategorie: 'color',
    beschreibung: 'Subtile Hover-Fläche für Listen, Tabellenzeilen und Menüeinträge',
  },
  bgActive: {
    cssVar: '--sl-bg-active',
    tailwindColor: 'sl-active',
    defaultValue: '#222B38',
    kategorie: 'color',
    beschreibung: 'Aktive Auswahlfläche für Navigationseinträge und segmentierte Controls',
  },
  bgOverlay: {
    cssVar: '--sl-bg-overlay',
    tailwindColor: 'sl-overlay',
    defaultValue: '#171C24',
    kategorie: 'color',
    beschreibung: 'Fläche für Popover-Menüs, Dropdowns und Overlays',
  },
  border: {
    cssVar: '--sl-border',
    tailwindColor: 'sl-border',
    defaultValue: '#232933',
    kategorie: 'color',
    beschreibung: 'Standard-Rahmenfarbe für Karten, Inputs und Trennlinien',
  },
  borderStrong: {
    cssVar: '--sl-border-strong',
    tailwindColor: 'sl-border-strong',
    defaultValue: '#36404F',
    kategorie: 'color',
    beschreibung: 'Stärkere Konturen, Hover-Rahmen und Breadcrumb-Trenner',
  },
  textHeading: {
    cssVar: '--sl-text-heading',
    tailwindColor: 'sl-heading',
    defaultValue: '#FFFFFF',
    kategorie: 'color',
    beschreibung: 'Überschriften, aktive Tab-Labels und hervorgehobene Werte',
  },
  textPrimary: {
    cssVar: '--sl-text-primary',
    tailwindColor: 'sl-primary',
    defaultValue: '#E6EDF3',
    kategorie: 'color',
    beschreibung: 'Primärer Fließtext und Formular-Labels',
  },
  textMuted: {
    cssVar: '--sl-text-muted',
    tailwindColor: 'sl-muted',
    defaultValue: '#8B949E',
    kategorie: 'color',
    beschreibung: 'Sekundäre Beschreibungen, Meta-Infos und inaktive Tabs',
  },
  textSubtle: {
    cssVar: '--sl-text-subtle',
    tailwindColor: 'sl-subtle',
    defaultValue: '#6E7681',
    kategorie: 'color',
    beschreibung: 'Platzhalter, leere Zustände und Gruppenüberschriften',
  },
  accent: {
    cssVar: '--sl-accent',
    tailwindColor: 'sl-accent',
    defaultValue: '#F59E0B',
    kategorie: 'color',
    beschreibung: 'Primäre Akzentfarbe (Standard oder aktive Team-Primärfarbe)',
  },
  accentHover: {
    cssVar: '--sl-accent-hover',
    tailwindColor: 'sl-accent-hover',
    defaultValue: '#FBBF24',
    kategorie: 'color',
    beschreibung: 'Hover-Zustand für primäre Akzent-Buttons',
  },
  accentContrast: {
    cssVar: '--sl-accent-contrast',
    tailwindColor: 'sl-accent-contrast',
    defaultValue: '#0B0E11',
    kategorie: 'color',
    beschreibung: 'Kontrast-Textfarbe auf gefüllten Akzent-Buttons',
  },
  accentSoft: {
    cssVar: '--sl-accent-soft',
    tailwindColor: 'sl-accent-soft',
    defaultValue: '#F59E0B24',
    kategorie: 'color',
    beschreibung: 'Getönte, dezente Akzentfläche für Soft-Buttons und aktive Indikatoren',
  },
  ringFocus: {
    cssVar: '--sl-ring-focus',
    tailwindColor: 'sl-ring',
    defaultValue: '#F59E0B',
    kategorie: 'color',
    beschreibung: 'Sichtbare Tastatur-Fokus-Kontur (focus-visible)',
  },
  danger: {
    cssVar: '--sl-danger',
    tailwindColor: 'sl-danger',
    defaultValue: '#DC2626',
    kategorie: 'color',
    beschreibung: 'Fehler- und Lösch-Basis-/Rahmenfarbe',
  },
  dangerText: {
    cssVar: '--sl-danger-text',
    tailwindColor: 'sl-danger-text',
    defaultValue: '#FCA5A5',
    kategorie: 'color',
    beschreibung: 'Textfarbe für Fehlermeldungen und destruktive Hinweise',
  },
  success: {
    cssVar: '--sl-success',
    tailwindColor: 'sl-success',
    defaultValue: '#16A34A',
    kategorie: 'color',
    beschreibung: 'Erfolgs- und Aktiv-Basis-/Rahmenfarbe',
  },
  successText: {
    cssVar: '--sl-success-text',
    tailwindColor: 'sl-success-text',
    defaultValue: '#86EFAC',
    kategorie: 'color',
    beschreibung: 'Textfarbe für Erfolgs- und Aktiv-Hinweise',
  },
  warning: {
    cssVar: '--sl-warning',
    tailwindColor: 'sl-warning',
    defaultValue: '#D97706',
    kategorie: 'color',
    beschreibung: 'Warn-Basis-/Rahmenfarbe für Speicher- und Systemhinweise',
  },
  warningText: {
    cssVar: '--sl-warning-text',
    tailwindColor: 'sl-warning-text',
    defaultValue: '#FDE68A',
    kategorie: 'color',
    beschreibung: 'Textfarbe für Warn-, Update- und Vorschau-Banner',
  },
  info: {
    cssVar: '--sl-info',
    tailwindColor: 'sl-info',
    defaultValue: '#2563EB',
    kategorie: 'color',
    beschreibung: 'Hinweis-Basis-/Rahmenfarbe für neutrale Systeminformationen',
  },
  infoText: {
    cssVar: '--sl-info-text',
    tailwindColor: 'sl-info-text',
    defaultValue: '#93C5FD',
    kategorie: 'color',
    beschreibung: 'Textfarbe für neutrale Systeminformationen',
  },

  // --- Form & Geometrie (v2) ---
  radiusSm: {
    cssVar: '--sl-radius-sm',
    defaultValue: '6px',
    kategorie: 'geometry',
    beschreibung: 'Eckenradius für Eingabefelder, kleine Buttons und Menüeinträge (0–16px)',
  },
  radiusMd: {
    cssVar: '--sl-radius-md',
    defaultValue: '8px',
    kategorie: 'geometry',
    beschreibung: 'Eckenradius für primäre Buttons, Icon-Container und Popovers (0–20px)',
  },
  radiusLg: {
    cssVar: '--sl-radius-lg',
    defaultValue: '10px',
    kategorie: 'geometry',
    beschreibung: 'Eckenradius für Karten, Panels, Modals und die Sidebar (0–28px)',
  },
  borderWidth: {
    cssVar: '--sl-border-width',
    defaultValue: '1px',
    kategorie: 'geometry',
    beschreibung: 'Standard-Rahmenstärke für Oberflächen und Bedienelemente (0px–2px)',
  },
  accentBarHeight: {
    cssVar: '--sl-accent-bar-height',
    defaultValue: '2px',
    kategorie: 'geometry',
    beschreibung: 'Stärke des aktiven Navigations-Indikators in der TopBar (2px–4px)',
  },

  // --- Oberfläche & Glas (v2) ---
  backdropBlur: {
    cssVar: '--sl-backdrop-blur',
    defaultValue: '8px',
    kategorie: 'surface',
    beschreibung: 'Unschärfe für transluzente TopBar- und Glas-Oberflächen (0–24px)',
  },
  surfaceOpacity: {
    cssVar: '--sl-surface-opacity',
    defaultValue: '1',
    kategorie: 'surface',
    beschreibung: 'Deckkraft von Oberflächen im Glas-Modus (0.72–1.0)',
  },
  topbarOpacity: {
    cssVar: '--sl-topbar-opacity',
    defaultValue: '0.95',
    kategorie: 'surface',
    beschreibung: 'Deckkraft der festen TopBar (0.72–1.0)',
  },

  // --- Typografie-Feinsteuerung (v2) ---
  fontWeightHeading: {
    cssVar: '--sl-font-weight-heading',
    defaultValue: '600',
    kategorie: 'typography',
    beschreibung: 'Schriftgewicht für Bereichs- und Kartenüberschriften (500–800)',
  },
  letterSpacingBody: {
    cssVar: '--sl-letter-spacing-body',
    defaultValue: '0.01em',
    kategorie: 'typography',
    beschreibung: 'Buchstabenabstand für Fließtext (-0.02em bis 0.04em)',
  },
  letterSpacingHeading: {
    cssVar: '--sl-letter-spacing-heading',
    defaultValue: '-0.015em',
    kategorie: 'typography',
    beschreibung: 'Buchstabenabstand für Überschriften (-0.04em bis 0.04em)',
  },
} as const satisfies Record<string, SidelineCssTokenDefinition>;

export type SidelineCssToken = (typeof SIDELINE_CSS_TOKENS)[keyof typeof SIDELINE_CSS_TOKENS]['cssVar'];

export const SIDELINE_STANDARD_THEME_TOKENS: Record<SidelineCssToken, string> = {
  '--sl-color-scheme': SIDELINE_CSS_TOKENS.colorScheme.defaultValue,
  '--sl-bg-canvas': SIDELINE_CSS_TOKENS.bgCanvas.defaultValue,
  '--sl-bg-topbar': SIDELINE_CSS_TOKENS.bgTopbar.defaultValue,
  '--sl-bg-surface': SIDELINE_CSS_TOKENS.bgSurface.defaultValue,
  '--sl-bg-elevated': SIDELINE_CSS_TOKENS.bgElevated.defaultValue,
  '--sl-bg-hover': SIDELINE_CSS_TOKENS.bgHover.defaultValue,
  '--sl-bg-active': SIDELINE_CSS_TOKENS.bgActive.defaultValue,
  '--sl-bg-overlay': SIDELINE_CSS_TOKENS.bgOverlay.defaultValue,
  '--sl-border': SIDELINE_CSS_TOKENS.border.defaultValue,
  '--sl-border-strong': SIDELINE_CSS_TOKENS.borderStrong.defaultValue,
  '--sl-text-heading': SIDELINE_CSS_TOKENS.textHeading.defaultValue,
  '--sl-text-primary': SIDELINE_CSS_TOKENS.textPrimary.defaultValue,
  '--sl-text-muted': SIDELINE_CSS_TOKENS.textMuted.defaultValue,
  '--sl-text-subtle': SIDELINE_CSS_TOKENS.textSubtle.defaultValue,
  '--sl-accent': SIDELINE_CSS_TOKENS.accent.defaultValue,
  '--sl-accent-hover': SIDELINE_CSS_TOKENS.accentHover.defaultValue,
  '--sl-accent-contrast': SIDELINE_CSS_TOKENS.accentContrast.defaultValue,
  '--sl-accent-soft': SIDELINE_CSS_TOKENS.accentSoft.defaultValue,
  '--sl-ring-focus': SIDELINE_CSS_TOKENS.ringFocus.defaultValue,
  '--sl-danger': SIDELINE_CSS_TOKENS.danger.defaultValue,
  '--sl-danger-text': SIDELINE_CSS_TOKENS.dangerText.defaultValue,
  '--sl-success': SIDELINE_CSS_TOKENS.success.defaultValue,
  '--sl-success-text': SIDELINE_CSS_TOKENS.successText.defaultValue,
  '--sl-warning': SIDELINE_CSS_TOKENS.warning.defaultValue,
  '--sl-warning-text': SIDELINE_CSS_TOKENS.warningText.defaultValue,
  '--sl-info': SIDELINE_CSS_TOKENS.info.defaultValue,
  '--sl-info-text': SIDELINE_CSS_TOKENS.infoText.defaultValue,
  '--sl-radius-sm': SIDELINE_CSS_TOKENS.radiusSm.defaultValue,
  '--sl-radius-md': SIDELINE_CSS_TOKENS.radiusMd.defaultValue,
  '--sl-radius-lg': SIDELINE_CSS_TOKENS.radiusLg.defaultValue,
  '--sl-border-width': SIDELINE_CSS_TOKENS.borderWidth.defaultValue,
  '--sl-accent-bar-height': SIDELINE_CSS_TOKENS.accentBarHeight.defaultValue,
  '--sl-backdrop-blur': SIDELINE_CSS_TOKENS.backdropBlur.defaultValue,
  '--sl-surface-opacity': SIDELINE_CSS_TOKENS.surfaceOpacity.defaultValue,
  '--sl-topbar-opacity': SIDELINE_CSS_TOKENS.topbarOpacity.defaultValue,
  '--sl-font-weight-heading': SIDELINE_CSS_TOKENS.fontWeightHeading.defaultValue,
  '--sl-letter-spacing-body': SIDELINE_CSS_TOKENS.letterSpacingBody.defaultValue,
  '--sl-letter-spacing-heading': SIDELINE_CSS_TOKENS.letterSpacingHeading.defaultValue,
};

// ============================================================================
// Deklarative Stil-Varianten, Backdrop-Presets & Kuratierte Font-Allowlist (v2)
// ============================================================================

export type ThemeCardStyle = 'bordered' | 'elevated' | 'glass' | 'brutalist';
export type ThemeNavStyle = 'underline' | 'segmented' | 'minimal';
export type ThemeSidebarStyle = 'floating' | 'docked';
export type ThemeButtonStyle = 'solid' | 'soft' | 'outline';
export type ThemeDensity = 'compact' | 'comfortable' | 'spacious';
export type ThemeShadowPreset = 'none' | 'subtle' | 'soft' | 'crisp' | 'hard';
export type ThemeMotionPreset = 'smooth' | 'snappy' | 'reduced';

export interface PluginThemeStyleConfig {
  cardStyle?: ThemeCardStyle;
  navStyle?: ThemeNavStyle;
  sidebarStyle?: ThemeSidebarStyle;
  buttonStyle?: ThemeButtonStyle;
  density?: ThemeDensity;
  shadow?: ThemeShadowPreset;
  motion?: ThemeMotionPreset;
}

export type ResolvedThemeStyleConfig = Required<PluginThemeStyleConfig>;

export const STANDARD_THEME_STYLE_CONFIG: ResolvedThemeStyleConfig = {
  cardStyle: 'bordered',
  navStyle: 'underline',
  sidebarStyle: 'floating',
  buttonStyle: 'solid',
  density: 'comfortable',
  shadow: 'subtle',
  motion: 'smooth',
};

export type ThemeBackdropType =
  | 'none'
  | 'radial-glow'
  | 'linear-gradient'
  | 'subtle-grid'
  | 'subtle-dots';

export interface PluginThemeBackdropConfig {
  type: ThemeBackdropType;
  /** Primäre Akzent-/Musterfarbe (Hex `#RGB` oder `#RRGGBB`) */
  colorA?: string;
  /** Optionale Sekundärfarbe für Gradienten (Hex `#RGB` oder `#RRGGBB`) */
  colorB?: string;
  /** Streng begrenzte Deckkraft (0 bis 0.25) zur Kontrastwahrung */
  opacity?: number;
  /** Winkel in Grad für `linear-gradient` (0 bis 360) */
  angle?: number;
  /** Rastergröße in Pixel für `subtle-grid` / `subtle-dots` (16 bis 64) */
  scale?: number;
}

export const ERLAUBTE_CORE_FONT_PRESETS = {
  'plus-jakarta-sans': '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
  'dm-sans': '"DM Sans", ui-sans-serif, system-ui, sans-serif',
  manrope: '"Manrope", ui-sans-serif, system-ui, sans-serif',
  outfit: '"Outfit", ui-sans-serif, system-ui, sans-serif',
  'bricolage-grotesque': '"Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif',
  'barlow-condensed': '"Barlow Condensed", ui-sans-serif, system-ui, sans-serif',
  'public-sans': '"Public Sans", ui-sans-serif, system-ui, sans-serif',
  fraunces: '"Fraunces", ui-serif, Georgia, serif',
  lora: '"Lora", ui-serif, Georgia, serif',
  'jetbrains-mono': '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  'ibm-plex-mono': '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace',
  'system-sans': 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
  'system-serif': 'ui-serif, Georgia, Cambria, "Times New Roman", serif',
  'system-mono': 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
} as const;

export type CoreFontPresetId = keyof typeof ERLAUBTE_CORE_FONT_PRESETS;

export interface PluginThemeFontDeclaration {
  /** Eindeutiger Font-Familienname (z. B. "ClubDisplay", nur Buchstaben/Ziffern/Leerzeichen/-/_) */
  family: string;
  /** Relativer `.woff2`-Pfad innerhalb von `dist/` des Theme-Plugins (z. B. "fonts/club-display.woff2") */
  file: string;
  /** CSS font-weight (z. B. "400", "600", "400 700") */
  weight?: string;
  /** CSS font-style */
  style?: 'normal' | 'italic';
}

export interface PluginThemeTypographyConfig {
  /** Kuratierte Core-Font-ID oder lokal im selben Preset deklarierte `fonts[].family` */
  display?: string;
  /** Kuratierte Core-Font-ID oder lokal im selben Preset deklarierte `fonts[].family` */
  sans?: string;
  /** Kuratierte Core-Font-ID oder lokal im selben Preset deklarierte `fonts[].family` */
  mono?: string;
}

export interface TeamAkzentTokens {
  '--sl-accent': string;
  '--sl-accent-hover': string;
  '--sl-accent-contrast': '#0B0E11' | '#FFFFFF';
  '--sl-accent-soft': string;
  '--sl-ring-focus': string;
}

// ============================================================================
// Farbarithmetik, Kontrast-Wächter & Smart Derivation
// ============================================================================

/**
 * Validiert und normalisiert einen CSS-Hex-Farbwert (`#RGB` oder `#RRGGBB`) auf `#RRGGBB`.
 */
export function normalisiereHexFarbe(raw?: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  const shortMatch = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(trimmed);
  if (shortMatch) {
    const [, r, g, b] = shortMatch;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

function parseRgb(hex: string): [number, number, number] {
  const norm = normalisiereHexFarbe(hex.slice(0, 7)) ?? '#F59E0B';
  return [
    parseInt(norm.slice(1, 3), 16),
    parseInt(norm.slice(3, 5), 16),
    parseInt(norm.slice(5, 7), 16),
  ];
}

function hexMitAlpha(hex: string, alpha01: number): string {
  const norm = normalisiereHexFarbe(hex.slice(0, 7)) ?? '#F59E0B';
  const clamped = Math.max(0, Math.min(1, alpha01));
  const alphaHex = Math.round(clamped * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `${norm}${alphaHex}`;
}

function hexZuRgba(hex: string, alpha01: number): string {
  const [r, g, b] = parseRgb(hex);
  const clamped = Math.max(0, Math.min(1, alpha01));
  return `rgba(${r}, ${g}, ${b}, ${Number(clamped.toFixed(3))})`;
}

function linearisiereKanal(wert255: number): number {
  const srgb = wert255 / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/**
 * Berechnet die relative WCAG-2.1-Luminanz (0 = Schwarz, 1 = Weiß) einer Hex-Farbe.
 */
export function berechneRelativeLuminanz(hex: string): number {
  const [r, g, b] = parseRgb(hex);
  return 0.2126 * linearisiereKanal(r) + 0.7152 * linearisiereKanal(g) + 0.0722 * linearisiereKanal(b);
}

/**
 * Berechnet das WCAG-2.1-Kontrastverhältnis zwischen zwei Hex-Farben (1.0 bis 21.0).
 */
export function berechneKontrastVerhaeltnis(hexA: string, hexB: string): number {
  const lumA = berechneRelativeLuminanz(hexA);
  const lumB = berechneRelativeLuminanz(hexB);
  const hell = Math.max(lumA, lumB);
  const dunkel = Math.min(lumA, lumB);
  return Number(((hell + 0.05) / (dunkel + 0.05)).toFixed(2));
}

const DUNKEL_KONTRAST_LUMINANZ = berechneRelativeLuminanz('#0B0E11');

/**
 * Ermittelt für eine Akzentfarbe die kontrastreichere Textfarbe (`#0B0E11` oder `#FFFFFF`).
 */
export function ermittleKontrastTextFarbe(hex: string): '#0B0E11' | '#FFFFFF' {
  const luminanz = berechneRelativeLuminanz(hex);
  const kontrastHell = (1.0 + 0.05) / (luminanz + 0.05);
  const kontrastDunkel = (luminanz + 0.05) / (DUNKEL_KONTRAST_LUMINANZ + 0.05);
  return kontrastDunkel >= kontrastHell ? '#0B0E11' : '#FFFFFF';
}

function mischeHex(hex: string, zielHex: string, anteil: number): string {
  const [r1, g1, b1] = parseRgb(hex);
  const [r2, g2, b2] = parseRgb(zielHex);
  const r = Math.round(r1 + (r2 - r1) * anteil);
  const g = Math.round(g1 + (g2 - g1) * anteil);
  const b = Math.round(b1 + (b2 - b1) * anteil);
  const zuHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${zuHex(r)}${zuHex(g)}${zuHex(b)}`.toUpperCase();
}

/**
 * Leitet eine abgesetzte Hover-Farbe aus einer beliebigen Team-Primärfarbe ab.
 */
export function ermittleHoverAkzentFarbe(hex: string): string {
  const norm = normalisiereHexFarbe(hex);
  if (!norm) return SIDELINE_CSS_TOKENS.accentHover.defaultValue;
  if (norm === SIDELINE_CSS_TOKENS.accent.defaultValue) {
    return SIDELINE_CSS_TOKENS.accentHover.defaultValue;
  }
  const luminanz = berechneRelativeLuminanz(norm);
  return luminanz >= 0.5 ? mischeHex(norm, '#0B0E11', 0.14) : mischeHex(norm, '#FFFFFF', 0.16);
}

/**
 * Erzeugt die abgeleiteten Akzent-CSS-Tokens für `aktivesTeam.primaerFarbe`.
 * Gibt `null` zurück, falls keine gültige Hex-Farbe hinterlegt ist.
 */
export function ermittleTeamAkzentTokens(primaerFarbe?: string): TeamAkzentTokens | null {
  const norm = normalisiereHexFarbe(primaerFarbe);
  if (!norm) return null;
  return {
    '--sl-accent': norm,
    '--sl-accent-hover': ermittleHoverAkzentFarbe(norm),
    '--sl-accent-contrast': ermittleKontrastTextFarbe(norm),
    '--sl-accent-soft': hexMitAlpha(norm, 0.16),
    '--sl-ring-focus': norm,
  };
}

export interface ThemeKontrastPruefung {
  ok: boolean;
  textAufSurface: number;
  textAufCanvas: number;
  accentKontrast: number;
  hinweise: string[];
}

/**
 * Prüft WCAG-AA-Basiskontraste eines vollständig aufgelösten Theme-Token-Satzes.
 */
export function pruefeThemeKontrast(
  tokens: Record<SidelineCssToken, string>
): ThemeKontrastPruefung {
  const textAufSurface = berechneKontrastVerhaeltnis(
    tokens['--sl-text-primary'],
    tokens['--sl-bg-surface']
  );
  const textAufCanvas = berechneKontrastVerhaeltnis(
    tokens['--sl-text-primary'],
    tokens['--sl-bg-canvas']
  );
  const accentKontrast = berechneKontrastVerhaeltnis(
    tokens['--sl-accent-contrast'],
    tokens['--sl-accent']
  );

  const hinweise: string[] = [];
  if (textAufSurface < 4.5) {
    hinweise.push(`Fließtext auf Karten (${textAufSurface}:1 < 4.5:1)`);
  }
  if (textAufCanvas < 4.5) {
    hinweise.push(`Fließtext auf Hintergrund (${textAufCanvas}:1 < 4.5:1)`);
  }
  if (accentKontrast < 3.0) {
    hinweise.push(`Button-Kontrast (${accentKontrast}:1 < 3.0:1)`);
  }

  return {
    ok: hinweise.length === 0,
    textAufSurface,
    textAufCanvas,
    accentKontrast,
    hinweise,
  };
}

// ============================================================================
// Theme-Preset-Typen, Validierung & Bereinigung (v1 + v2)
// ============================================================================

export const STANDARD_THEME_REF = 'core:default';
export const SYSTEM_THEME_SETTING_KEY = 'default_theme';

export interface PluginThemePreset {
  /** Eindeutige Theme-ID innerhalb des Plugins (z. B. "daylight", "high-contrast") */
  id: string;
  /** Anzeigename im Core-Theme-Auswahlmenü */
  name: string;
  /** Optionale kurze Beschreibung */
  beschreibung?: string;
  /** Optionale Schema-Version (`1` für reine Farb-Themes, `2` für Theme Engine 2.0) */
  schemaVersion?: 1 | 2;
  /** Basis-Farbschema für Browser-UI ("dark" oder "light") */
  colorScheme: 'dark' | 'light';
  /** Semantische `--sl-*` CSS Custom Properties (Farben, Radien, Rahmen, Blur, Tracking) */
  tokens: Partial<Record<SidelineCssToken, string>>;
  /** Optional: überschreibt auch die Team-Primärfarbe (`--sl-accent`), wenn true */
  overrideTeamAccent?: boolean;
  /** Deklarative Stil-Varianten für Karten, Navigation, Sidebar, Buttons, Dichte & Bewegung */
  style?: PluginThemeStyleConfig;
  /** Strukturiertes Hintergrund-Muster / subtile Canvas-Atmosphäre */
  backdrop?: PluginThemeBackdropConfig;
  /** Schriftfamilien-Auswahl (kuratierte Core-Presets oder lokale Plugin-Fonts) */
  typography?: PluginThemeTypographyConfig;
  /** Lokale `.woff2`-Font-Dateien aus `dist/` des Theme-Plugins (max. 6 Schnitte) */
  fonts?: PluginThemeFontDeclaration[];
}

export interface VerfuegbaresThemeEintrag {
  themeRef: string;
  pluginId: string | null;
  pluginName: string | null;
  pluginVersion?: string | null;
  preset: PluginThemePreset;
}

export const CORE_STANDARD_THEME_PRESET: PluginThemePreset = {
  id: 'default',
  name: 'SidelineOS Standard (Dark)',
  beschreibung: 'Klares, kontrastreiches Standard-Design mit feinen 1px-Rahmen.',
  schemaVersion: 2,
  colorScheme: 'dark',
  tokens: { ...SIDELINE_STANDARD_THEME_TOKENS },
  style: { ...STANDARD_THEME_STYLE_CONFIG },
  backdrop: { type: 'none' },
  typography: {
    display: 'plus-jakarta-sans',
    sans: 'dm-sans',
    mono: 'jetbrains-mono',
  },
};

const ERLAUBTE_THEME_TOKENS = new Set<string>(Object.keys(SIDELINE_STANDARD_THEME_TOKENS));
const VERBOTENE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const THEME_SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;
const FONT_FAMILY_REGEX = /^[A-Za-z0-9][A-Za-z0-9 _-]{1,47}$/;
const FONT_WEIGHT_REGEX = /^(?:[1-9]00)(?:\s+[1-9]00)?$/;
const FONT_FILE_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,120}\.woff2$/;

const ERLAUBTE_CARD_STYLES = new Set<ThemeCardStyle>(['bordered', 'elevated', 'glass', 'brutalist']);
const ERLAUBTE_NAV_STYLES = new Set<ThemeNavStyle>(['underline', 'segmented', 'minimal']);
const ERLAUBTE_SIDEBAR_STYLES = new Set<ThemeSidebarStyle>(['floating', 'docked']);
const ERLAUBTE_BUTTON_STYLES = new Set<ThemeButtonStyle>(['solid', 'soft', 'outline']);
const ERLAUBTE_DENSITIES = new Set<ThemeDensity>(['compact', 'comfortable', 'spacious']);
const ERLAUBTE_SHADOWS = new Set<ThemeShadowPreset>(['none', 'subtle', 'soft', 'crisp', 'hard']);
const ERLAUBTE_MOTIONS = new Set<ThemeMotionPreset>(['smooth', 'snappy', 'reduced']);
const ERLAUBTE_BACKDROP_TYPES = new Set<ThemeBackdropType>([
  'none',
  'radial-glow',
  'linear-gradient',
  'subtle-grid',
  'subtle-dots',
]);
const ERLAUBTE_BORDER_WIDTHS = new Set(['0px', '1px', '1.5px', '2px']);
const ERLAUBTE_HEADING_WEIGHTS = new Set(['500', '600', '700', '800']);

export function validiereThemeSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  if (!THEME_SLUG_REGEX.test(norm)) return null;
  return norm;
}

export function bauePluginThemeRef(pluginId: string, themeId: string): string {
  const p = validiereThemeSlug(pluginId);
  const t = validiereThemeSlug(themeId);
  if (!p || !t) {
    throw new Error(`Ungültige Theme-Referenz: "${pluginId}:${themeId}"`);
  }
  return `${p}:${t}`;
}

export type GeparsteThemeRef =
  | { typ: 'core' }
  | { typ: 'plugin'; pluginId: string; themeId: string };

export function parseThemeRef(raw: unknown): GeparsteThemeRef | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed === STANDARD_THEME_REF) {
    return { typ: 'core' };
  }
  const teile = trimmed.split(':');
  if (teile.length !== 2) return null;
  const pluginId = validiereThemeSlug(teile[0]);
  const themeId = validiereThemeSlug(teile[1]);
  if (!pluginId || !themeId || pluginId === 'core') return null;
  return { typ: 'plugin', pluginId, themeId };
}

function parsePixelWert(raw: string, min: number, max: number): string | null {
  const match = /^(\d+(?:\.\d+)?)\s*px$/i.exec(raw);
  if (!match) {
    if (raw === '0') return '0px';
    return null;
  }
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const clamped = Math.max(min, Math.min(max, Math.round(num * 2) / 2));
  return `${clamped}px`;
}

function parseEmWert(raw: string, min: number, max: number): string | null {
  const match = /^(-?\d+(?:\.\d+)?)\s*em$/i.exec(raw);
  if (!match) {
    if (raw === '0') return '0em';
    return null;
  }
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const clamped = Math.max(min, Math.min(max, Number(num.toFixed(4))));
  return `${clamped}em`;
}

function parseOpacityWert(raw: string, min: number, max: number): string | null {
  const match = /^(\d+(?:\.\d+)?)$/.exec(raw);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const clamped = Math.max(min, Math.min(max, Number(num.toFixed(2))));
  return String(clamped);
}

/**
 * Validiert einen CSS-Token-Wert gegen die strikte `--sl-*` Allowlist & Wertebereiche,
 * sodass niemals beliebige CSS-Strings, `url()`-Ausdrücke oder Injection-Payloads angewendet werden können.
 */
export function validiereThemeTokenWert(token: string, rawWert: unknown): string | null {
  if (!ERLAUBTE_THEME_TOKENS.has(token) || typeof rawWert !== 'string') return null;
  const trimmed = rawWert.trim();
  if (!trimmed || trimmed.length > 32) return null;

  if (token === '--sl-color-scheme') {
    const lower = trimmed.toLowerCase();
    return lower === 'dark' || lower === 'light' ? lower : null;
  }

  if (token === '--sl-radius-sm') return parsePixelWert(trimmed, 0, 16);
  if (token === '--sl-radius-md') return parsePixelWert(trimmed, 0, 20);
  if (token === '--sl-radius-lg') return parsePixelWert(trimmed, 0, 28);
  if (token === '--sl-accent-bar-height') return parsePixelWert(trimmed, 2, 4);
  if (token === '--sl-backdrop-blur') return parsePixelWert(trimmed, 0, 24);

  if (token === '--sl-border-width') {
    const norm = trimmed === '0' ? '0px' : trimmed.toLowerCase();
    return ERLAUBTE_BORDER_WIDTHS.has(norm) ? norm : null;
  }

  if (token === '--sl-surface-opacity' || token === '--sl-topbar-opacity') {
    return parseOpacityWert(trimmed, 0.72, 1);
  }

  if (token === '--sl-font-weight-heading') {
    return ERLAUBTE_HEADING_WEIGHTS.has(trimmed) ? trimmed : null;
  }

  if (token === '--sl-letter-spacing-body') return parseEmWert(trimmed, -0.02, 0.04);
  if (token === '--sl-letter-spacing-heading') return parseEmWert(trimmed, -0.04, 0.04);

  // Alle übrigen Tokens sind strikte Hex-Farben (#RGB, #RRGGBB oder #RRGGBBAA)
  const hex6 = normalisiereHexFarbe(trimmed);
  if (hex6) return hex6;
  if (/^#[0-9a-fA-F]{8}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return null;
}

export function bereinigeThemeStyleConfig(raw: unknown): PluginThemeStyleConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const ergebnis: PluginThemeStyleConfig = {};

  if (typeof rec.cardStyle === 'string' && ERLAUBTE_CARD_STYLES.has(rec.cardStyle as ThemeCardStyle)) {
    ergebnis.cardStyle = rec.cardStyle as ThemeCardStyle;
  }
  if (typeof rec.navStyle === 'string' && ERLAUBTE_NAV_STYLES.has(rec.navStyle as ThemeNavStyle)) {
    ergebnis.navStyle = rec.navStyle as ThemeNavStyle;
  }
  if (typeof rec.sidebarStyle === 'string' && ERLAUBTE_SIDEBAR_STYLES.has(rec.sidebarStyle as ThemeSidebarStyle)) {
    ergebnis.sidebarStyle = rec.sidebarStyle as ThemeSidebarStyle;
  }
  if (typeof rec.buttonStyle === 'string' && ERLAUBTE_BUTTON_STYLES.has(rec.buttonStyle as ThemeButtonStyle)) {
    ergebnis.buttonStyle = rec.buttonStyle as ThemeButtonStyle;
  }
  if (typeof rec.density === 'string' && ERLAUBTE_DENSITIES.has(rec.density as ThemeDensity)) {
    ergebnis.density = rec.density as ThemeDensity;
  }
  if (typeof rec.shadow === 'string' && ERLAUBTE_SHADOWS.has(rec.shadow as ThemeShadowPreset)) {
    ergebnis.shadow = rec.shadow as ThemeShadowPreset;
  }
  if (typeof rec.motion === 'string' && ERLAUBTE_MOTIONS.has(rec.motion as ThemeMotionPreset)) {
    ergebnis.motion = rec.motion as ThemeMotionPreset;
  }

  return Object.keys(ergebnis).length > 0 ? ergebnis : undefined;
}

export function bereinigeThemeBackdropConfig(raw: unknown): PluginThemeBackdropConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.type !== 'string' || !ERLAUBTE_BACKDROP_TYPES.has(rec.type as ThemeBackdropType)) {
    return undefined;
  }

  const type = rec.type as ThemeBackdropType;
  if (type === 'none') return { type: 'none' };

  const colorA = normalisiereHexFarbe(typeof rec.colorA === 'string' ? rec.colorA : undefined) ?? undefined;
  const colorB = normalisiereHexFarbe(typeof rec.colorB === 'string' ? rec.colorB : undefined) ?? undefined;

  const rawOpacity = typeof rec.opacity === 'number' ? rec.opacity : Number(rec.opacity);
  const opacity = Number.isFinite(rawOpacity)
    ? Math.max(0.02, Math.min(0.25, Number(rawOpacity.toFixed(3))))
    : undefined;

  const rawAngle = typeof rec.angle === 'number' ? rec.angle : Number(rec.angle);
  const angle = Number.isFinite(rawAngle)
    ? Math.max(0, Math.min(360, Math.round(rawAngle)))
    : undefined;

  const rawScale = typeof rec.scale === 'number' ? rec.scale : Number(rec.scale);
  const scale = Number.isFinite(rawScale)
    ? Math.max(16, Math.min(64, Math.round(rawScale)))
    : undefined;

  return {
    type,
    ...(colorA ? { colorA } : {}),
    ...(colorB ? { colorB } : {}),
    ...(opacity !== undefined ? { opacity } : {}),
    ...(angle !== undefined ? { angle } : {}),
    ...(scale !== undefined ? { scale } : {}),
  };
}

export function bereinigeThemeFontDeklarationen(raw: unknown): PluginThemeFontDeclaration[] {
  if (!Array.isArray(raw)) return [];
  const ergebnis: PluginThemeFontDeclaration[] = [];
  const gesehen = new Set<string>();

  for (const eintrag of raw) {
    if (!eintrag || typeof eintrag !== 'object' || Array.isArray(eintrag)) continue;
    const rec = eintrag as Record<string, unknown>;
    const family = typeof rec.family === 'string' ? rec.family.trim() : '';
    const file = typeof rec.file === 'string' ? rec.file.trim().replace(/^\.\//, '') : '';

    if (!FONT_FAMILY_REGEX.test(family)) continue;
    if (!FONT_FILE_REGEX.test(file) || file.includes('..') || file.includes('\\')) continue;

    const rawWeight = typeof rec.weight === 'string' ? rec.weight.trim() : '400';
    const weight = FONT_WEIGHT_REGEX.test(rawWeight) ? rawWeight : '400';
    const style: 'normal' | 'italic' = rec.style === 'italic' ? 'italic' : 'normal';

    const key = `${family.toLowerCase()}|${weight}|${style}|${file}`;
    if (gesehen.has(key)) continue;
    gesehen.add(key);

    ergebnis.push({ family, file, weight, style });
    if (ergebnis.length >= 6) break;
  }

  return ergebnis;
}

function validiereFontAuswahl(
  raw: unknown,
  lokaleFamilien: ReadonlySet<string>
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower in ERLAUBTE_CORE_FONT_PRESETS) {
    return lower;
  }
  if (FONT_FAMILY_REGEX.test(trimmed) && lokaleFamilien.has(trimmed)) {
    return trimmed;
  }
  return undefined;
}

export function bereinigeThemeTypographyConfig(
  raw: unknown,
  fonts: readonly PluginThemeFontDeclaration[]
): PluginThemeTypographyConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const lokaleFamilien = new Set(fonts.map((f) => f.family));

  const display = validiereFontAuswahl(rec.display, lokaleFamilien);
  const sans = validiereFontAuswahl(rec.sans, lokaleFamilien);
  const mono = validiereFontAuswahl(rec.mono, lokaleFamilien);

  const ergebnis: PluginThemeTypographyConfig = {
    ...(display ? { display } : {}),
    ...(sans ? { sans } : {}),
    ...(mono ? { mono } : {}),
  };

  return Object.keys(ergebnis).length > 0 ? ergebnis : undefined;
}

export const MAX_STATISCHE_PLUGIN_THEMES = 20;
export const MAX_DYNAMISCHE_PLUGIN_THEMES = 100;
const MAX_ERLAUBTE_PLUGIN_THEMES_OBERGRENZE = 200;

/**
 * Bereinigt ein Array roher `PluginThemePreset`-Objekte (aus Manifest, Bundle oder `listThemePresets`).
 * Ungültige Presets, unsichere Tokens oder unerlaubte Pfade werden verworfen.
 */
export function bereinigePluginThemePresets(
  raw: unknown,
  maxAnzahl: number = MAX_STATISCHE_PLUGIN_THEMES
): PluginThemePreset[] {
  if (!Array.isArray(raw)) return [];
  const limit = Math.max(
    1,
    Math.min(
      MAX_ERLAUBTE_PLUGIN_THEMES_OBERGRENZE,
      Math.floor(Number.isFinite(maxAnzahl) ? maxAnzahl : MAX_STATISCHE_PLUGIN_THEMES)
    )
  );
  const gesehen = new Set<string>();
  const ergebnis: PluginThemePreset[] = [];

  for (const eintrag of raw) {
    if (!eintrag || typeof eintrag !== 'object') continue;
    const rec = eintrag as Record<string, unknown>;
    const id = validiereThemeSlug(rec.id);
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 64) : '';
    if (!id || !name || gesehen.has(id)) continue;

    const colorScheme: 'dark' | 'light' = rec.colorScheme === 'light' ? 'light' : 'dark';
    const beschreibung =
      typeof rec.beschreibung === 'string' && rec.beschreibung.trim()
        ? rec.beschreibung.trim().slice(0, 180)
        : undefined;

    const tokens: Partial<Record<SidelineCssToken, string>> = {};
    if (rec.tokens && typeof rec.tokens === 'object' && !Array.isArray(rec.tokens)) {
      for (const [key, val] of Object.entries(rec.tokens as Record<string, unknown>)) {
        if (VERBOTENE_OBJECT_KEYS.has(key)) continue;
        const bereinigt = validiereThemeTokenWert(key, val);
        if (bereinigt) {
          tokens[key as SidelineCssToken] = bereinigt;
        }
      }
    }
    if (!tokens['--sl-color-scheme']) {
      tokens['--sl-color-scheme'] = colorScheme;
    }

    const style = bereinigeThemeStyleConfig(rec.style);
    const backdrop = bereinigeThemeBackdropConfig(rec.backdrop);
    const fonts = bereinigeThemeFontDeklarationen(rec.fonts);
    const typography = bereinigeThemeTypographyConfig(rec.typography, fonts);
    const schemaVersion: 1 | 2 =
      rec.schemaVersion === 2 || Boolean(style || backdrop || typography || fonts.length > 0) ? 2 : 1;

    gesehen.add(id);
    ergebnis.push({
      id,
      name,
      ...(beschreibung ? { beschreibung } : {}),
      schemaVersion,
      colorScheme,
      tokens,
      ...(rec.overrideTeamAccent === true ? { overrideTeamAccent: true } : {}),
      ...(style ? { style } : {}),
      ...(backdrop ? { backdrop } : {}),
      ...(typography ? { typography } : {}),
      ...(fonts.length > 0 ? { fonts } : {}),
    });

    if (ergebnis.length >= limit) break;
  }

  return ergebnis;
}

export function sammleVerfuegbareThemes(
  quellen: ReadonlyArray<{
    pluginId: string;
    pluginName: string;
    pluginVersion?: string;
    themes?: readonly PluginThemePreset[];
  }>,
  maxProPlugin: number = MAX_DYNAMISCHE_PLUGIN_THEMES
): VerfuegbaresThemeEintrag[] {
  const ergebnis: VerfuegbaresThemeEintrag[] = [];
  const geseheneRefs = new Set<string>();

  for (const quelle of quellen) {
    const pluginId = validiereThemeSlug(quelle.pluginId);
    if (!pluginId || pluginId === 'core') continue;
    const bereinigt = bereinigePluginThemePresets(quelle.themes, maxProPlugin);
    for (const preset of bereinigt) {
      const themeRef = `${pluginId}:${preset.id}`;
      if (geseheneRefs.has(themeRef)) continue;
      geseheneRefs.add(themeRef);
      ergebnis.push({
        themeRef,
        pluginId,
        pluginName: quelle.pluginName,
        pluginVersion: quelle.pluginVersion ?? null,
        preset,
      });
    }
  }

  return ergebnis;
}

// ============================================================================
// Auflösung, Smart Derivation & Sichere CSS-Variablen-Berechnung
// ============================================================================

export interface AufgeloestesThemeErgebnis {
  themeRef: string;
  quelle: 'preview' | 'user' | 'instance' | 'core';
  pluginId: string | null;
  pluginName: string | null;
  pluginVersion: string | null;
  preset: PluginThemePreset;
}

/**
 * Löst das effektiv anzuwendende Theme entlang der Hierarchie auf:
 * Live-Vorschau (`previewThemeRef`) -> Benutzer-Präferenz -> Instanz-Standard -> Core-Standard.
 */
export function loeseAktivesThemeAuf(optionen: {
  previewThemeRef?: string | null;
  userPreferredTheme?: string | null;
  instanceDefaultTheme?: string | null;
  verfuegbareThemes: readonly VerfuegbaresThemeEintrag[];
}): AufgeloestesThemeErgebnis {
  const findePluginTheme = (ref: string) =>
    optionen.verfuegbareThemes.find((t) => t.themeRef === ref) ?? null;

  const pruefeKandidat = (
    raw: string | null | undefined,
    quelle: 'preview' | 'user' | 'instance'
  ): AufgeloestesThemeErgebnis | null => {
    const parsed = parseThemeRef(raw);
    if (!parsed) return null;
    if (parsed.typ === 'core') {
      return {
        themeRef: STANDARD_THEME_REF,
        quelle,
        pluginId: null,
        pluginName: null,
        pluginVersion: null,
        preset: CORE_STANDARD_THEME_PRESET,
      };
    }
    const treffer = findePluginTheme(`${parsed.pluginId}:${parsed.themeId}`);
    if (treffer) {
      return {
        themeRef: treffer.themeRef,
        quelle,
        pluginId: treffer.pluginId,
        pluginName: treffer.pluginName,
        pluginVersion: treffer.pluginVersion ?? null,
        preset: treffer.preset,
      };
    }
    return null;
  };

  return (
    pruefeKandidat(optionen.previewThemeRef, 'preview') ??
    pruefeKandidat(optionen.userPreferredTheme, 'user') ??
    pruefeKandidat(optionen.instanceDefaultTheme, 'instance') ?? {
      themeRef: STANDARD_THEME_REF,
      quelle: 'core',
      pluginId: null,
      pluginName: null,
      pluginVersion: null,
      preset: CORE_STANDARD_THEME_PRESET,
    }
  );
}

function loeseSchattenVariablen(
  shadow: ThemeShadowPreset,
  colorScheme: 'dark' | 'light',
  borderStrong: string
): { surface: string; popover: string } {
  const istHell = colorScheme === 'light';
  switch (shadow) {
    case 'none':
      return {
        surface: 'none',
        popover: istHell ? '0 4px 12px rgba(15, 23, 42, 0.08)' : '0 4px 14px rgba(0, 0, 0, 0.35)',
      };
    case 'soft':
      return {
        surface: istHell
          ? '0 4px 16px -2px rgba(15, 23, 42, 0.08), 0 1px 3px rgba(15, 23, 42, 0.04)'
          : '0 8px 24px -6px rgba(0, 0, 0, 0.48), 0 1px 2px rgba(0, 0, 0, 0.35)',
        popover: istHell
          ? '0 14px 32px -6px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.06)'
          : '0 18px 40px -8px rgba(0, 0, 0, 0.65), 0 2px 8px rgba(0, 0, 0, 0.45)',
      };
    case 'crisp':
      return {
        surface: istHell
          ? '0 1px 2px rgba(15, 23, 42, 0.08), 0 2px 6px rgba(15, 23, 42, 0.05)'
          : '0 1px 2px rgba(0, 0, 0, 0.5), 0 3px 10px rgba(0, 0, 0, 0.38)',
        popover: istHell
          ? '0 8px 20px rgba(15, 23, 42, 0.12)'
          : '0 10px 26px rgba(0, 0, 0, 0.6)',
      };
    case 'hard':
      return {
        surface: `4px 4px 0px 0px ${borderStrong}`,
        popover: `6px 6px 0px 0px ${borderStrong}`,
      };
    case 'subtle':
    default:
      return {
        surface: istHell
          ? '0 1px 2px rgba(15, 23, 42, 0.05)'
          : '0 1px 2px rgba(0, 0, 0, 0.25)',
        popover: istHell
          ? '0 10px 25px -5px rgba(15, 23, 42, 0.12)'
          : '0 12px 28px -6px rgba(0, 0, 0, 0.55)',
      };
  }
}

function loeseDichteVariablen(density: ThemeDensity): {
  cardPad: string;
  panelPad: string;
  controlHeight: string;
  topbarHeight: string;
  sectionGap: string;
} {
  switch (density) {
    case 'compact':
      return {
        cardPad: '0.875rem',
        panelPad: '1rem',
        controlHeight: '2rem',
        topbarHeight: '3.25rem',
        sectionGap: '1rem',
      };
    case 'spacious':
      return {
        cardPad: '1.5rem',
        panelPad: '1.75rem',
        controlHeight: '2.5rem',
        topbarHeight: '3.75rem',
        sectionGap: '1.75rem',
      };
    case 'comfortable':
    default:
      return {
        cardPad: '1.25rem',
        panelPad: '1.5rem',
        controlHeight: '2.25rem',
        topbarHeight: '3.5rem',
        sectionGap: '1.5rem',
      };
  }
}

function loeseMotionVariablen(motion: ThemeMotionPreset): {
  duration: string;
  easing: string;
} {
  switch (motion) {
    case 'snappy':
      return { duration: '110ms', easing: 'cubic-bezier(0.2, 0, 0, 1)' };
    case 'reduced':
      return { duration: '0ms', easing: 'linear' };
    case 'smooth':
    default:
      return { duration: '165ms', easing: 'cubic-bezier(0.16, 1, 0.3, 1)' };
  }
}

function loeseFontStack(
  auswahl: string | undefined,
  fallbackPreset: CoreFontPresetId,
  lokaleFallbackTyp: 'sans' | 'mono'
): string {
  if (!auswahl) {
    return ERLAUBTE_CORE_FONT_PRESETS[fallbackPreset];
  }
  const lower = auswahl.toLowerCase();
  if (lower in ERLAUBTE_CORE_FONT_PRESETS) {
    return ERLAUBTE_CORE_FONT_PRESETS[lower as CoreFontPresetId];
  }
  if (FONT_FAMILY_REGEX.test(auswahl)) {
    const fallbackStack =
      lokaleFallbackTyp === 'mono'
        ? ERLAUBTE_CORE_FONT_PRESETS['system-mono']
        : ERLAUBTE_CORE_FONT_PRESETS['system-sans'];
    return `"${auswahl}", ${fallbackStack}`;
  }
  return ERLAUBTE_CORE_FONT_PRESETS[fallbackPreset];
}

/**
 * Generiert sicheres, deterministisches CSS für das strukturierte `backdrop`-Preset
 * (niemals rohe CSS-Strings aus Theme-Dateien).
 */
export function erzeugeSicheresBackdropCss(
  backdrop: PluginThemeBackdropConfig | undefined,
  tokens: Record<SidelineCssToken, string>
): { image: string; size: string } {
  if (!backdrop || backdrop.type === 'none') {
    return { image: 'none', size: 'auto' };
  }

  const colorA = backdrop.colorA ?? tokens['--sl-accent'];
  const colorB = backdrop.colorB ?? tokens['--sl-border-strong'];
  const opacity = backdrop.opacity ?? (tokens['--sl-color-scheme'] === 'light' ? 0.08 : 0.12);
  const angle = backdrop.angle ?? 135;
  const scale = backdrop.scale ?? 28;

  switch (backdrop.type) {
    case 'radial-glow':
      return {
        image: `radial-gradient(ellipse 75% 45% at 50% -10%, ${hexZuRgba(colorA, opacity)}, transparent 70%)`,
        size: '100% 100%',
      };
    case 'linear-gradient':
      return {
        image: `linear-gradient(${angle}deg, ${hexZuRgba(colorA, opacity)} 0%, ${hexZuRgba(colorB, opacity * 0.45)} 50%, transparent 100%)`,
        size: '100% 100%',
      };
    case 'subtle-grid': {
      const linie = hexZuRgba(colorA, Math.min(opacity, 0.14));
      return {
        image: `linear-gradient(to right, ${linie} 1px, transparent 1px), linear-gradient(to bottom, ${linie} 1px, transparent 1px)`,
        size: `${scale}px ${scale}px`,
      };
    }
    case 'subtle-dots': {
      const punkt = hexZuRgba(colorA, Math.min(opacity, 0.18));
      return {
        image: `radial-gradient(${punkt} 1px, transparent 1px)`,
        size: `${scale}px ${scale}px`,
      };
    }
    default:
      return { image: 'none', size: 'auto' };
  }
}

export interface BerechnetesThemeErgebnis {
  tokens: Record<SidelineCssToken, string>;
  cssVariablen: Record<string, string>;
  style: ResolvedThemeStyleConfig;
  dataAttributes: Record<string, string>;
  kontrast: ThemeKontrastPruefung;
}

/**
 * Berechnet den vollständigen, abgeleiteten Satz aus CSS Custom Properties und
 * deklarativen `data-sl-*`-Attributen für ein Preset (inkl. v1-Smart-Derivation & Team-Akzent).
 */
export function berechneAufgeloesteThemeVariablen(
  preset: PluginThemePreset,
  teamAkzentFarbe?: string | null
): BerechnetesThemeErgebnis {
  const istHell = preset.colorScheme === 'light';
  const rawTokens = preset.tokens ?? {};

  // 1. Basis-Tokens zusammenführen
  const tokens: Record<SidelineCssToken, string> = {
    ...SIDELINE_STANDARD_THEME_TOKENS,
    ...rawTokens,
    '--sl-color-scheme': preset.colorScheme,
  };

  // 2. Smart Derivation für v1-Themes oder minimalistische Presets (nur falls nicht explizit gesetzt)
  const mischZiel = istHell ? '#0B0E11' : '#FFFFFF';
  if (!rawTokens['--sl-bg-hover']) {
    tokens['--sl-bg-hover'] = mischeHex(tokens['--sl-bg-surface'], mischZiel, istHell ? 0.04 : 0.06);
  }
  if (!rawTokens['--sl-bg-active']) {
    tokens['--sl-bg-active'] = mischeHex(tokens['--sl-bg-surface'], mischZiel, istHell ? 0.08 : 0.11);
  }
  if (!rawTokens['--sl-bg-overlay']) {
    tokens['--sl-bg-overlay'] = istHell
      ? mischeHex(tokens['--sl-bg-surface'], '#FFFFFF', 0.4)
      : mischeHex(tokens['--sl-bg-surface'], '#FFFFFF', 0.04);
  }
  if (!rawTokens['--sl-accent-hover'] && rawTokens['--sl-accent']) {
    tokens['--sl-accent-hover'] = ermittleHoverAkzentFarbe(tokens['--sl-accent']);
  }
  if (!rawTokens['--sl-accent-contrast'] && rawTokens['--sl-accent']) {
    tokens['--sl-accent-contrast'] = ermittleKontrastTextFarbe(tokens['--sl-accent']);
  }
  if (!rawTokens['--sl-accent-soft']) {
    tokens['--sl-accent-soft'] = hexMitAlpha(tokens['--sl-accent'], istHell ? 0.12 : 0.16);
  }
  if (!rawTokens['--sl-ring-focus']) {
    tokens['--sl-ring-focus'] = tokens['--sl-accent'];
  }
  if (!rawTokens['--sl-warning-text'] && istHell) {
    tokens['--sl-warning-text'] = '#92400E';
  }
  if (!rawTokens['--sl-danger-text'] && istHell) {
    tokens['--sl-danger-text'] = '#B91C1C';
  }
  if (!rawTokens['--sl-success-text'] && istHell) {
    tokens['--sl-success-text'] = '#15803D';
  }
  if (!rawTokens['--sl-info-text'] && istHell) {
    tokens['--sl-info-text'] = '#1D4ED8';
  }

  // 3. Team-Akzentfarbe anwenden (sofern vom Theme nicht explizit gesperrt)
  if (!preset.overrideTeamAccent && teamAkzentFarbe) {
    const akzent = ermittleTeamAkzentTokens(teamAkzentFarbe);
    if (akzent) {
      Object.assign(tokens, akzent);
      tokens['--sl-accent-soft'] = hexMitAlpha(akzent['--sl-accent'], istHell ? 0.12 : 0.16);
    }
  }

  // 4. Deklarative Stil-Modi mit sicheren Defaults
  const style: ResolvedThemeStyleConfig = {
    ...STANDARD_THEME_STYLE_CONFIG,
    ...preset.style,
  };

  // Bei Brutalist-Stil automatisch harte Schatten wählen, falls kein anderer Schatten explizit gesetzt wurde
  if (style.cardStyle === 'brutalist' && !preset.style?.shadow) {
    style.shadow = 'hard';
  }
  if (style.cardStyle === 'elevated' && !preset.style?.shadow) {
    style.shadow = 'soft';
  }
  if (style.cardStyle === 'glass' && !rawTokens['--sl-surface-opacity']) {
    tokens['--sl-surface-opacity'] = istHell ? '0.82' : '0.78';
  }

  const schatten = loeseSchattenVariablen(style.shadow, preset.colorScheme, tokens['--sl-border-strong']);
  const dichte = loeseDichteVariablen(style.density);
  const motion = loeseMotionVariablen(style.motion);
  const backdropCss = erzeugeSicheresBackdropCss(preset.backdrop, tokens);

  const fontDisplay = loeseFontStack(preset.typography?.display, 'plus-jakarta-sans', 'sans');
  const fontSans = loeseFontStack(preset.typography?.sans, 'dm-sans', 'sans');
  const fontMono = loeseFontStack(preset.typography?.mono, 'jetbrains-mono', 'mono');

  const surfaceOpacityNum = Number(tokens['--sl-surface-opacity']) || 1;
  const topbarOpacityNum = Number(tokens['--sl-topbar-opacity']) || 0.95;

  const cssVariablen: Record<string, string> = {
    ...tokens,
    '--sl-bg-surface-rendered':
      style.cardStyle === 'glass'
        ? hexZuRgba(tokens['--sl-bg-surface'], surfaceOpacityNum)
        : tokens['--sl-bg-surface'],
    '--sl-bg-topbar-rendered': hexZuRgba(tokens['--sl-bg-topbar'], topbarOpacityNum),
    '--sl-shadow-surface': schatten.surface,
    '--sl-shadow-popover': schatten.popover,
    '--sl-space-card': dichte.cardPad,
    '--sl-space-panel': dichte.panelPad,
    '--sl-control-height': dichte.controlHeight,
    '--sl-topbar-height': dichte.topbarHeight,
    '--sl-section-gap': dichte.sectionGap,
    '--sl-transition-duration': motion.duration,
    '--sl-transition-easing': motion.easing,
    '--sl-font-display': fontDisplay,
    '--sl-font-sans': fontSans,
    '--sl-font-mono': fontMono,
    '--sl-canvas-bg-image': backdropCss.image,
    '--sl-canvas-bg-size': backdropCss.size,
  };

  const dataAttributes: Record<string, string> = {
    'data-sl-color-scheme': preset.colorScheme,
    'data-sl-card': style.cardStyle,
    'data-sl-nav': style.navStyle,
    'data-sl-sidebar': style.sidebarStyle,
    'data-sl-button': style.buttonStyle,
    'data-sl-density': style.density,
    'data-sl-motion': style.motion,
  };

  return {
    tokens,
    cssVariablen,
    style,
    dataAttributes,
    kontrast: pruefeThemeKontrast(tokens),
  };
}
