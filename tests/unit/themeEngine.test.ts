import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {
  SIDELINE_SDK_VERSION,
  definiereBackendPlugin,
  type PluginThemePreset,
} from '../../src/sdk/plugin.ts';
import { erstelleCoreApp } from '../../src/server/app.ts';
import { bootstrapCoreInstance } from '../../src/server/bootstrap.ts';
import { loadCoreConfig } from '../../src/server/config.ts';
import { erstelleDatenbankClient } from '../../src/server/db/client.ts';
import { hashPasswort } from '../../src/server/security.ts';
import {
  listeOeffentlichePluginThemes,
  validiereThemeAuswahlFuerInstanz,
} from '../../src/server/services/themeService.ts';
import {
  CORE_STANDARD_THEME_PRESET,
  MAX_DYNAMISCHE_PLUGIN_THEMES,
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

test('Theme Engine 2.0 (Issue #36): Dynamische listThemePresets (Merge, Deduplizierung, Limit > 20, Fehler-/Timeout-Fallback & Routen)', async () => {
  // 1) Konfigurierbares Limit in bereinigePluginThemePresets & sammleVerfuegbareThemes
  const vierzigThemes: PluginThemePreset[] = Array.from({ length: 40 }, (_, i) => ({
    id: `catalog-theme-${String(i + 1).padStart(2, '0')}`,
    name: `Catalog Theme ${i + 1}`,
    schemaVersion: 2,
    colorScheme: i % 2 === 0 ? 'dark' : 'light',
    tokens: {
      '--sl-bg-canvas': i % 2 === 0 ? '#090C10' : '#F8FAFC',
      '--sl-accent': '#38BDF8',
    },
  }));
  assert.equal(bereinigePluginThemePresets(vierzigThemes).length, 20);
  assert.equal(
    bereinigePluginThemePresets(vierzigThemes, MAX_DYNAMISCHE_PLUGIN_THEMES).length,
    40
  );
  assert.equal(
    sammleVerfuegbareThemes([
      { pluginId: 'themepack', pluginName: 'ThemePack', themes: vierzigThemes },
    ]).length,
    40
  );

  // 2) Core-App + PGlite für vollständige Service-, Timeout- & HTTP-Routen-Tests
  const config = loadCoreConfig({
    NODE_ENV: 'test',
    DATABASE_URL: '',
    PGLITE_DATA_DIR: 'memory://',
    SESSION_SECRET: 'theme-engine-test-secret-mindestens-32-zeichen',
  });
  const db = await erstelleDatenbankClient(config);
  await bootstrapCoreInstance(db, config);
  const appBundle = erstelleCoreApp({ db, config });

  const server = http.createServer(appBundle.app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Server-Adresse fehlt.');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const statischeThemes: PluginThemePreset[] = [
      {
        id: 'ashe-warm',
        name: 'Ashe Warm Static',
        schemaVersion: 2,
        colorScheme: 'light',
        tokens: { '--sl-bg-canvas': '#FAF7F2', '--sl-accent': '#D97706' },
      },
      {
        id: 'obsidian-core',
        name: 'Obsidian Static',
        schemaVersion: 2,
        colorScheme: 'dark',
        tokens: { '--sl-bg-canvas': '#090C10', '--sl-accent': '#38BDF8' },
      },
    ];

    const themepackPlugin = definiereBackendPlugin({
      manifest: {
        id: 'themepack',
        name: 'ThemePack',
        kurzbeschreibung: 'Statische + dynamische Katalog-Themes',
        version: '0.4.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'layers',
        permissions: ['theme:presets', 'db:plugin-schema', 'ui:system-panel'],
        navigation: { surface: 'headless', scopes: ['global'] },
        themes: statischeThemes,
      },
      migrations: [
        {
          name: '001_init.sql',
          sql: 'CREATE TABLE IF NOT EXISTS cached_themes (id TEXT PRIMARY KEY, name TEXT NOT NULL)',
        },
      ],
      async listThemePresets({ db: pluginDb }) {
        const res = await pluginDb.query<{ id: string; name: string }>(
          'SELECT id, name FROM cached_themes ORDER BY id ASC'
        );
        return [
          // Duplikat einer statischen ID darf das statische Preset nicht überschreiben
          {
            id: 'ashe-warm',
            name: 'Überschreibversuch',
            schemaVersion: 2,
            colorScheme: 'dark',
            tokens: { '--sl-bg-canvas': '#000000' },
          },
          // Dynamische DB-Themes
          ...res.rows.map(
            (r): PluginThemePreset => ({
              id: r.id,
              name: r.name,
              schemaVersion: 2,
              colorScheme: 'dark',
              tokens: {
                '--sl-bg-canvas': '#0B1220',
                '--sl-accent': '#38BDF8',
              },
            })
          ),
          // 25 zusätzliche Katalog-Themes (> 20)
          ...vierzigThemes.slice(0, 25),
        ];
      },
    });

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: themepackPlugin.manifest,
      enabledGlobally: true,
    });
    await appBundle.pluginHost.registriereBackendPlugin(themepackPlugin);

    // Dynamische Katalog-Themes ins isolierte Plugin-Schema einfügen
    const pluginDb = appBundle.pluginHost.erstelleDbScope('themepack');
    await pluginDb.query(
      `INSERT INTO cached_themes (id, name) VALUES ('nordic-frost', 'Nordic Frost'), ('flutlicht-slate', 'Flutlicht Slate')`
    );

    // Plugin OHNE Permission `theme:presets` darf nicht über listThemePresets einspeisen
    const unberechtigtesPlugin = definiereBackendPlugin({
      manifest: {
        id: 'no-theme-perm',
        name: 'Kein Theme Recht',
        kurzbeschreibung: 'Darf keine dynamischen Themes liefern',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'puzzle',
        permissions: ['db:plugin-schema'],
        navigation: { surface: 'headless', scopes: ['global'] },
      },
      async listThemePresets() {
        return [
          {
            id: 'illegal-theme',
            name: 'Illegal Theme',
            colorScheme: 'dark',
            tokens: { '--sl-bg-canvas': '#000000' },
          },
        ];
      },
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: unberechtigtesPlugin.manifest,
      enabledGlobally: true,
    });
    await appBundle.pluginHost.registriereBackendPlugin(unberechtigtesPlugin);

    // Fehlerhaftes Theme-Plugin fällt sauber auf statische manifest.themes zurück
    const fehlerPlugin = definiereBackendPlugin({
      manifest: {
        id: 'broken-themepack',
        name: 'Broken ThemePack',
        kurzbeschreibung: 'Wirft Fehler im Hook',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'layers',
        permissions: ['theme:presets'],
        navigation: { surface: 'headless', scopes: ['global'] },
        themes: [
          {
            id: 'fallback-safe',
            name: 'Fallback Safe',
            colorScheme: 'light',
            tokens: { '--sl-bg-canvas': '#FFFFFF' },
          },
        ],
      },
      async listThemePresets() {
        throw new Error('DB temporär nicht erreichbar');
      },
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: fehlerPlugin.manifest,
      enabledGlobally: true,
    });
    await appBundle.pluginHost.registriereBackendPlugin(fehlerPlugin);

    // Service-Prüfung: Merge + Deduplizierung + >20 Presets + Fallback + Permission-Gate
    const allePlugins = await listeOeffentlichePluginThemes(appBundle.repo, appBundle.pluginHost);
    const tp = allePlugins.find((p) => p.pluginId === 'themepack');
    assert.ok(tp);
    assert.equal(tp.themes.length, 2 + 2 + 25); // 2 statische + 2 DB + 25 Katalog = 29 (> 20!)
    assert.equal(tp.themes[0]?.id, 'ashe-warm');
    assert.equal(tp.themes[0]?.name, 'Ashe Warm Static'); // statisches Preset gewinnt bei Duplikat
    assert.ok(tp.themes.some((t) => t.id === 'nordic-frost'));
    assert.ok(tp.themes.some((t) => t.id === 'catalog-theme-25'));

    assert.equal(allePlugins.find((p) => p.pluginId === 'no-theme-perm'), undefined);
    const broken = allePlugins.find((p) => p.pluginId === 'broken-themepack');
    assert.ok(broken);
    assert.deepEqual(
      broken.themes.map((t) => t.id),
      ['fallback-safe']
    );

    // Timeout-Guard-Test (50 ms Timeout gegen hängenden Hook -> Fallback auf null / statisch)
    const langsamesPlugin = definiereBackendPlugin({
      manifest: {
        id: 'slow-themepack',
        name: 'Slow ThemePack',
        kurzbeschreibung: 'Hängt im Hook',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'layers',
        permissions: ['theme:presets'],
        navigation: { surface: 'headless', scopes: ['global'] },
      },
      async listThemePresets() {
        await new Promise((resolve) => setTimeout(resolve, 400));
        return [];
      },
    });
    await appBundle.pluginHost.registriereBackendPlugin(langsamesPlugin);
    const timeoutErgebnis = await appBundle.pluginHost.listeDynamischePluginThemes(
      'slow-themepack',
      60
    );
    assert.equal(timeoutErgebnis, null);
    appBundle.pluginHost.entferneBackendPlugin('slow-themepack');

    // Validierung akzeptiert dynamische Presets und lehnt unbekannte IDs weiterhin mit 404 ab
    const validOk = await validiereThemeAuswahlFuerInstanz(
      appBundle.repo,
      'themepack:nordic-frost',
      { backendHost: appBundle.pluginHost }
    );
    assert.deepEqual(validOk, { ok: true, themeRef: 'themepack:nordic-frost' });

    const validUnbekannt = await validiereThemeAuswahlFuerInstanz(
      appBundle.repo,
      'themepack:gibt-es-nicht',
      { backendHost: appBundle.pluginHost }
    );
    assert.equal(validUnbekannt.ok, false);
    if (!validUnbekannt.ok) assert.equal(validUnbekannt.status, 404);

    // 3) HTTP-Endpunkte prüfen: /runtime/themes, /auth/bootstrap-status, /auth/me, /admin/system/theme
    const runtimeThemes = (await fetch(`${baseUrl}/api/v3/plugins/runtime/themes`).then((r) =>
      r.json()
    )) as { plugins: Array<{ pluginId: string; themes: PluginThemePreset[] }> };
    const runtimeTp = runtimeThemes.plugins.find((p) => p.pluginId === 'themepack');
    assert.equal(runtimeTp?.themes.length, 29);

    const bootstrapStatus = (await fetch(`${baseUrl}/api/v3/auth/bootstrap-status`).then((r) =>
      r.json()
    )) as { pluginThemes: Array<{ pluginId: string; themes: PluginThemePreset[] }> };
    const bootTp = bootstrapStatus.pluginThemes.find((p) => p.pluginId === 'themepack');
    assert.equal(bootTp?.themes.length, 29);

    // Sysadmin + regulärer Nutzer anlegen & einloggen
    await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'theme_sysadmin',
        vollerName: 'Theme Sysadmin',
        email: 'theme-sys@test.de',
        istSysadmin: true,
      },
      hashPasswort('Geheim1234!')
    );
    const sysLogin = (await fetch(`${baseUrl}/api/v3/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'theme_sysadmin', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    // Nutzer speichert dynamisches Theme per PATCH /api/v3/auth/me
    const patchMe = await fetch(`${baseUrl}/api/v3/auth/me`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${sysLogin.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ preferredTheme: 'themepack:nordic-frost' }),
    });
    assert.equal(patchMe.status, 200);
    const meNachPatch = (await fetch(`${baseUrl}/api/v3/auth/me`, {
      headers: { Authorization: `Bearer ${sysLogin.token}` },
    }).then((r) => r.json())) as {
      user: { preferredTheme?: string };
      pluginThemes: Array<{ pluginId: string; themes: PluginThemePreset[] }>;
    };
    assert.equal(meNachPatch.user.preferredTheme, 'themepack:nordic-frost');
    assert.equal(
      meNachPatch.pluginThemes.find((p) => p.pluginId === 'themepack')?.themes.length,
      29
    );

    // Sysadmin setzt dynamisches Theme als Instanz-Standard per PUT /api/v3/admin/system/theme
    const putSysTheme = await fetch(`${baseUrl}/api/v3/admin/system/theme`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${sysLogin.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ instanzTheme: 'themepack:flutlicht-slate' }),
    });
    assert.equal(putSysTheme.status, 200);

    const getSysTheme = (await fetch(`${baseUrl}/api/v3/admin/system/theme`, {
      headers: { Authorization: `Bearer ${sysLogin.token}` },
    }).then((r) => r.json())) as {
      instanzTheme: string;
      pluginThemes: Array<{ pluginId: string; themes: PluginThemePreset[] }>;
    };
    assert.equal(getSysTheme.instanzTheme, 'themepack:flutlicht-slate');
    assert.equal(
      getSysTheme.pluginThemes.find((p) => p.pluginId === 'themepack')?.themes.length,
      29
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
