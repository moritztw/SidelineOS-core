import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CORE_STANDARD_THEME_PRESET,
  STANDARD_THEME_REF,
  berechneAufgeloesteThemeVariablen,
  berechneKontrastVerhaeltnis,
  bereinigePluginThemePresets,
  erzeugeSicheresBackdropCss,
  loeseAktivesThemeAuf,
  sammleVerfuegbareThemes,
  validiereThemeTokenWert,
} from '../../src/shared/theme.ts';

test('Theme Engine 2.0: Bereinigt v2-Presets vollständig und blockiert CSS-/Pfad-Injections', () => {
  const roh = [
    {
      id: 'matchday-glass',
      name: 'Matchday Glass',
      beschreibung: 'Transluzentes Analyse-Theme',
      colorScheme: 'dark',
      tokens: {
        '--sl-bg-canvas': '#090c10',
        '--sl-bg-surface': '#121821',
        '--sl-accent': '#38bdf8',
        '--sl-radius-sm': '99px', // wird auf 16px geklemmt
        '--sl-radius-lg': '14px',
        '--sl-border-width': '2px',
        '--sl-backdrop-blur': '16px',
        '--sl-surface-opacity': '0.5', // wird auf 0.72 geklemmt
        '--sl-font-weight-heading': '700',
        '--sl-letter-spacing-body': '0.02em',
        // Angriffsvektoren müssen verworfen werden:
        '--sl-bg-hover': 'url(https://evil.example/leak.png)',
        '--sl-border': '1px solid red; background: url(javascript:alert(1))',
        __proto__: '#ffffff',
      },
      style: {
        cardStyle: 'glass',
        navStyle: 'segmented',
        sidebarStyle: 'docked',
        buttonStyle: 'soft',
        density: 'compact',
        shadow: 'soft',
        motion: 'snappy',
      },
      backdrop: {
        type: 'subtle-grid',
        colorA: '#38bdf8',
        opacity: 0.9, // wird auf 0.25 geklemmt
        scale: 120, // wird auf 64 geklemmt
      },
      fonts: [
        { family: 'ClubDisplay', file: 'fonts/club-display.woff2', weight: '700', style: 'normal' },
        { family: 'EvilFont', file: '../../../etc/passwd.woff2', weight: '400' },
        { family: 'BadExt', file: 'fonts/script.js', weight: '400' },
        { family: 'Bad;Injection', file: 'fonts/x.woff2', weight: '400' },
      ],
      typography: {
        display: 'ClubDisplay',
        sans: 'manrope',
        mono: 'unbekannte-schrift', // wird verworfen
      },
    },
  ];

  const bereinigt = bereinigePluginThemePresets(roh);
  assert.equal(bereinigt.length, 1);

  const preset = bereinigt[0];
  assert.equal(preset.schemaVersion, 2);
  assert.equal(preset.tokens['--sl-radius-sm'], '16px');
  assert.equal(preset.tokens['--sl-radius-lg'], '14px');
  assert.equal(preset.tokens['--sl-surface-opacity'], '0.72');
  assert.equal(preset.tokens['--sl-bg-hover'], undefined);
  assert.equal(preset.tokens['--sl-border'], undefined);

  assert.equal(preset.style?.cardStyle, 'glass');
  assert.equal(preset.style?.navStyle, 'segmented');
  assert.equal(preset.style?.sidebarStyle, 'docked');
  assert.equal(preset.style?.buttonStyle, 'soft');
  assert.equal(preset.style?.density, 'compact');

  assert.equal(preset.backdrop?.type, 'subtle-grid');
  assert.equal(preset.backdrop?.opacity, 0.25);
  assert.equal(preset.backdrop?.scale, 64);

  // Nur die saubere .woff2-Deklaration überlebt
  assert.equal(preset.fonts?.length, 1);
  assert.equal(preset.fonts?.[0].family, 'ClubDisplay');
  assert.equal(preset.typography?.display, 'ClubDisplay');
  assert.equal(preset.typography?.sans, 'manrope');
  assert.equal(preset.typography?.mono, undefined);

  // Direkte Token-Validator-Stichproben
  assert.equal(validiereThemeTokenWert('--sl-radius-md', 'calc(100% - 2px)'), null);
  assert.equal(validiereThemeTokenWert('--sl-border-width', '8px'), null);
  assert.equal(validiereThemeTokenWert('--sl-font-weight-heading', '900'), null);
});

test('Theme Engine 2.0: 100 % Abwärtskompatibilität für v1-Themes inkl. Smart Derivation & Team-Akzent', () => {
  const [v1Light] = bereinigePluginThemePresets([
    {
      id: 'daylight-v1',
      name: 'Daylight Classic',
      colorScheme: 'light',
      tokens: {
        '--sl-bg-canvas': '#F8FAFC',
        '--sl-bg-topbar': '#FFFFFF',
        '--sl-bg-surface': '#FFFFFF',
        '--sl-border': '#E2E8F0',
        '--sl-text-heading': '#0F172A',
        '--sl-text-primary': '#1E293B',
        '--sl-text-muted': '#475569',
        '--sl-accent': '#2563EB',
      },
    },
  ]);

  assert.equal(v1Light.schemaVersion, 1);

  const mitTeamAkzent = berechneAufgeloesteThemeVariablen(v1Light, '#16A34A');
  assert.equal(mitTeamAkzent.tokens['--sl-accent'], '#16A34A');
  assert.equal(mitTeamAkzent.tokens['--sl-ring-focus'], '#16A34A');
  assert.ok(mitTeamAkzent.tokens['--sl-accent-soft'].startsWith('#16A34A'));
  assert.notEqual(mitTeamAkzent.tokens['--sl-bg-hover'], '#FFFFFF');
  assert.equal(mitTeamAkzent.dataAttributes['data-sl-color-scheme'], 'light');
  assert.equal(mitTeamAkzent.dataAttributes['data-sl-card'], 'bordered');
  assert.equal(mitTeamAkzent.kontrast.ok, true);

  // overrideTeamAccent: true sperrt die Team-Akzentfarbe zuverlässig
  const gesperrt = berechneAufgeloesteThemeVariablen(
    { ...v1Light, overrideTeamAccent: true },
    '#16A34A'
  );
  assert.equal(gesperrt.tokens['--sl-accent'], '#2563EB');
});

test('Theme Engine 2.0: Brutalist-Stil, Backdrop-Generator, WCAG-Kontrast-Warnung & Auflösungs-Hierarchie', () => {
  const [brutalist] = bereinigePluginThemePresets([
    {
      id: 'court-brutalist',
      name: 'Court Brutalist',
      colorScheme: 'light',
      tokens: {
        '--sl-bg-canvas': '#F4F4F0',
        '--sl-bg-surface': '#FFFFFF',
        '--sl-border-strong': '#111111',
        '--sl-text-primary': '#D4D4D4', // absichtlich zu geringer Kontrast auf Weiß
      },
      style: {
        cardStyle: 'brutalist',
        density: 'spacious',
        motion: 'reduced',
      },
      backdrop: {
        type: 'radial-glow',
        colorA: '#F59E0B',
        opacity: 0.14,
      },
    },
  ]);

  const berechnet = berechneAufgeloesteThemeVariablen(brutalist);
  assert.equal(berechnet.style.shadow, 'hard');
  assert.equal(berechnet.cssVariablen['--sl-shadow-surface'], '4px 4px 0px 0px #111111');
  assert.equal(berechnet.cssVariablen['--sl-transition-duration'], '0ms');
  assert.equal(berechnet.dataAttributes['data-sl-density'], 'spacious');
  assert.equal(berechnet.kontrast.ok, false);
  assert.ok(berechnet.kontrast.hinweise.length > 0);
  assert.ok(berechneKontrastVerhaeltnis('#FFFFFF', '#0B0E11') > 15);

  const backdropCss = erzeugeSicheresBackdropCss(brutalist.backdrop, berechnet.tokens);
  assert.ok(backdropCss.image.startsWith('radial-gradient('));
  assert.equal(backdropCss.size, '100% 100%');

  // Auflösungs-Hierarchie: Live-Vorschau > Benutzer > Instanz > Core-Standard (mit Fallback)
  const verfuegbar = sammleVerfuegbareThemes([
    {
      pluginId: 'sideline-themes',
      pluginName: 'Sideline Themes',
      pluginVersion: '1.2.0',
      themes: [brutalist],
    },
  ]);

  const previewAktiv = loeseAktivesThemeAuf({
    previewThemeRef: 'sideline-themes:court-brutalist',
    userPreferredTheme: STANDARD_THEME_REF,
    instanceDefaultTheme: STANDARD_THEME_REF,
    verfuegbareThemes: verfuegbar,
  });
  assert.equal(previewAktiv.quelle, 'preview');
  assert.equal(previewAktiv.pluginVersion, '1.2.0');

  // Deinstalliertes Plugin fällt sicher auf Core-Standard zurück
  const fallback = loeseAktivesThemeAuf({
    userPreferredTheme: 'entferntes-plugin:altes-theme',
    instanceDefaultTheme: 'auch-weg:default',
    verfuegbareThemes: verfuegbar,
  });
  assert.equal(fallback.quelle, 'core');
  assert.equal(fallback.preset.id, CORE_STANDARD_THEME_PRESET.id);
});
