import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { loeseSidelineUriAuf } from '../../shared/sidelineUri.ts';
import type { CoreServerConfig } from '../config.ts';
import type { CoreRepository } from '../db/coreRepository.ts';
import { requireAuth } from '../middleware/auth.ts';
import type { PluginBackendHost } from '../plugins/backendHost.ts';
import type { PluginRuntimeLoader } from '../plugins/runtimeLoader.ts';
import { listeOeffentlichePluginThemes } from '../services/themeService.ts';

type SharedModuleKey =
  | 'react'
  | 'reactJsxRuntime'
  | 'reactDom'
  | 'reactDomClient'
  | 'lucideReact'
  | 'pluginSdk';

const SHIM_KONFIG: Record<
  string,
  { runtimeKey: SharedModuleKey; importPath: string }
> = {
  'react.js': { runtimeKey: 'react', importPath: 'react' },
  'react-jsx-runtime.js': { runtimeKey: 'reactJsxRuntime', importPath: 'react/jsx-runtime' },
  'react-dom.js': { runtimeKey: 'reactDom', importPath: 'react-dom' },
  'react-dom-client.js': { runtimeKey: 'reactDomClient', importPath: 'react-dom/client' },
  'lucide-react.js': { runtimeKey: 'lucideReact', importPath: 'lucide-react' },
  'sdk.js': { runtimeKey: 'pluginSdk', importPath: '../../sdk/plugin.ts' },
};

const RESERVIERTE_JS_WOERTER = new Set([
  'default',
  '__esModule',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'new',
  'null',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
  'let',
  'static',
  'implements',
  'interface',
  'package',
  'private',
  'protected',
  'public',
  'await',
]);

const GUELTIGER_JS_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const MIME_TYPEN: Record<string, string> = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

const shimCache = new Map<string, string>();

async function baueSharedShimCode(shimName: string): Promise<string | null> {
  const gecached = shimCache.get(shimName);
  if (gecached) return gecached;

  const konfig = SHIM_KONFIG[shimName];
  if (!konfig) return null;

  const geladen = (await import(konfig.importPath)) as Record<string, unknown>;
  const defaultBasis =
    geladen.default && typeof geladen.default === 'object'
      ? (geladen.default as Record<string, unknown>)
      : geladen;

  const alleKeys = new Set<string>([
    ...Object.keys(geladen),
    ...Object.keys(defaultBasis),
  ]);

  const benannteExporte = Array.from(alleKeys)
    .filter((k) => GUELTIGER_JS_IDENT.test(k) && !RESERVIERTE_JS_WOERTER.has(k))
    .sort();

  const zeilen = [
    `const __rt = globalThis.__SIDELINE_RUNTIME__;`,
    `if (!__rt || !__rt.${konfig.runtimeKey}) {`,
    `  throw new Error("SidelineOS Shared Runtime (${konfig.runtimeKey}) ist nicht initialisiert.");`,
    `}`,
    `const __mod = __rt.${konfig.runtimeKey};`,
    `export default (__mod && __mod.default !== undefined ? __mod.default : __mod);`,
    ...benannteExporte.map(
      (key) => `export const ${key} = __mod?.${key} ?? __mod?.default?.${key};`
    ),
  ];

  const code = zeilen.join('\n') + '\n';
  shimCache.set(shimName, code);
  return code;
}

/**
 * Stellt geschützte Client-Bundles installierter Plugins sowie gemeinsame Browser-ESM-Shims bereit,
 * sodass externe Plugins exakt dieselbe React-/SDK-Instanz wie der Core teilen.
 */
export function erstellePluginRuntimeRouter(
  repo: CoreRepository,
  config: CoreServerConfig,
  runtimeLoader: PluginRuntimeLoader,
  pluginHost?: PluginBackendHost
): Router {
  const router = Router();
  const auth = requireAuth(repo, config);

  router.get('/_shared/:shimName', async (req, res, next) => {
    try {
      const shimName = String(req.params.shimName ?? '').trim();
      const code = await baueSharedShimCode(shimName);
      if (!code) {
        res.status(404).type('text/plain').send('Shared runtime shim not found.');
        return;
      }
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.status(200).send(code);
    } catch (err) {
      next(err);
    }
  });

  router.get('/manifest', auth, async (_req, res, next) => {
    try {
      const daten = await runtimeLoader.listeFrontendRuntimeEintraege({ nurPublicShare: false });
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.status(200).json(daten);
    } catch (err) {
      next(err);
    }
  });

  router.get('/public-manifest', async (_req, res, next) => {
    try {
      const daten = await runtimeLoader.listeFrontendRuntimeEintraege({ nurPublicShare: true });
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.status(200).json({ bundles: daten.bundles });
    } catch (err) {
      next(err);
    }
  });

  // Generische Extension-Points (home:widget, profile:tab, entitySlots, entityRoutes)
  router.get('/extensions', auth, async (_req, res, next) => {
    try {
      const installierte = await repo.listeInstalliertePlugins();
      const homeWidgets = [];
      const profileTabs = [];
      const entitySlots = [];
      const entityRoutes = [];

      for (const p of installierte) {
        if (!p.enabledGlobally) continue;
        if (p.manifest.permissions.includes('ui:home-widget')) {
          for (const widget of p.manifest.widgets ?? []) {
            homeWidgets.push({ pluginId: p.pluginId, pluginName: p.manifest.name, widget });
          }
        }
        if (p.manifest.permissions.includes('ui:profile-tab')) {
          for (const tab of p.manifest.profileTabs ?? []) {
            profileTabs.push({ pluginId: p.pluginId, pluginName: p.manifest.name, tab });
          }
        }
        if (p.manifest.permissions.includes('ui:entity-slot')) {
          for (const slot of p.manifest.entitySlots ?? []) {
            entitySlots.push({ pluginId: p.pluginId, pluginName: p.manifest.name, slot });
          }
        }
        for (const route of p.manifest.entityRoutes ?? []) {
          entityRoutes.push({ pluginId: p.pluginId, route });
        }
      }

      homeWidgets.sort((a, b) => (a.widget.order ?? 100) - (b.widget.order ?? 100));
      profileTabs.sort((a, b) => (a.tab.order ?? 100) - (b.tab.order ?? 100));
      entitySlots.sort((a, b) => (a.slot.order ?? 100) - (b.slot.order ?? 100));

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.json({ homeWidgets, profileTabs, entitySlots, entityRoutes });
    } catch (err) {
      next(err);
    }
  });

  // Öffentliche Routen- & Gast-Routen-Registry
  router.get('/public-routes', async (_req, res, next) => {
    try {
      const installierte = await repo.listeInstalliertePlugins();
      const routes = [];
      const guestRoutes = [];
      const profileTabs = [];

      for (const p of installierte) {
        if (!p.enabledGlobally) continue;
        if (
          p.manifest.permissions.includes('public:routes') &&
          p.approvedCapabilities.includes('public:routes')
        ) {
          for (const pr of p.manifest.publicRoutes ?? []) {
            routes.push({
              pluginId: p.pluginId,
              pluginName: p.manifest.name,
              pathPrefix: pr.pathPrefix,
              label: pr.label ?? p.manifest.name,
            });
          }
        }
        if (p.manifest.guestRoute?.enabled) {
          guestRoutes.push({
            pluginId: p.pluginId,
            pluginName: p.manifest.name,
            label: p.manifest.guestRoute.label ?? p.manifest.name,
          });
        }
        if (p.manifest.permissions.includes('ui:profile-tab')) {
          for (const tab of p.manifest.profileTabs ?? []) {
            profileTabs.push({ pluginId: p.pluginId, pluginName: p.manifest.name, tab });
          }
        }
      }

      profileTabs.sort((a, b) => (a.tab.order ?? 100) - (b.tab.order ?? 100));
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.json({ routes, guestRoutes, profileTabs });
    } catch (err) {
      next(err);
    }
  });

  // Generischer sideline://-URI-Resolver (#33)
  router.get('/resolve-uri', auth, async (req, res, next) => {
    try {
      const rawUri = String(req.query.uri ?? '').trim();
      const installierte = await repo.listeInstalliertePlugins();
      const ergebnis = loeseSidelineUriAuf(rawUri, installierte);
      if (!ergebnis.ok) {
        res.status(ergebnis.grund === 'INVALID_URI' ? 400 : 404).json(ergebnis);
        return;
      }
      res.json(ergebnis);
    } catch (err) {
      next(err);
    }
  });

  router.get('/themes', async (_req, res, next) => {
    try {
      const [appearance, plugins] = await Promise.all([
        repo.holeSystemSetting<{ defaultTheme?: string }>('appearance'),
        listeOeffentlichePluginThemes(repo, pluginHost),
      ]);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.status(200).json({
        instanceDefaultTheme: appearance?.defaultTheme?.trim() || 'core:default',
        plugins,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/bundles/:pluginId/:version/*', async (req, res, next) => {
    try {
      const pluginId = String(req.params.pluginId ?? '').trim();
      const version = String(req.params.version ?? '').trim();
      const wildcardPfad = String((req.params as Record<string, string>)[0] ?? '').trim();

      if (!wildcardPfad || wildcardPfad.includes('..') || wildcardPfad.includes('\\')) {
        res.status(400).json({ fehler: 'Ungültiger Bundle-Dateipfad.' });
        return;
      }

      const status = await repo.findePlugin(pluginId);
      if (!status || !status.enabledGlobally || status.version !== version) {
        res.status(404).json({ fehler: 'Plugin-Bundle nicht gefunden oder deaktiviert.' });
        return;
      }

      const versionDir = runtimeLoader.loesePluginVersionVerzeichnisAuf(
        pluginId,
        status.activeInstallDir
      );
      if (!versionDir) {
        res.status(400).json({ fehler: 'Ungültige Plugin-Version.' });
        return;
      }

      const distBasis = path.resolve(versionDir, 'dist');
      const relBereinigt = wildcardPfad.replace(/^\/+/, '');
      const vollPfad = path.resolve(distBasis, relBereinigt);
      if (!vollPfad.startsWith(distBasis + path.sep)) {
        res.status(403).json({ fehler: 'Zugriff außerhalb des Plugin-dist-Verzeichnisses verboten.' });
        return;
      }

      const ext = path.extname(vollPfad).toLowerCase();
      let inhalt: Buffer;
      try {
        const stat = await fs.stat(vollPfad);
        if (!stat.isFile()) {
          res.status(404).json({ fehler: 'Bundle-Datei nicht gefunden.' });
          return;
        }
        if (ext === '.woff2' && stat.size > 512 * 1024) {
          res.status(413).json({ fehler: 'Plugin-Font überschreitet das Limit von 512 KiB.' });
          return;
        }
        inhalt = await fs.readFile(vollPfad);
      } catch {
        res.status(404).json({ fehler: 'Bundle-Datei nicht gefunden.' });
        return;
      }

      res.setHeader('Content-Type', MIME_TYPEN[ext] ?? 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Cache-Control',
        ext === '.woff2'
          ? 'public, max-age=31536000, immutable'
          : 'private, no-cache, must-revalidate'
      );
      res.status(200).send(inhalt);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
