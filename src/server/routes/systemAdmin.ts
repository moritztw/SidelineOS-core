import { Router } from 'express';
import {
  istPrivilegierteCapability,
  type PrivilegiertePluginPermission,
} from '../../sdk/plugin.ts';
import { STANDARD_THEME_REF } from '../../shared/theme.ts';
import type { CoreServerConfig } from '../config.ts';
import type { CoreDatabaseClient } from '../db/client.ts';
import type { CoreRepository } from '../db/coreRepository.ts';
import type { StorageBroker } from '../gateway/storageBroker.ts';
import { requireAuth, requireSysadmin } from '../middleware/auth.ts';
import type { PluginBackendHost } from '../plugins/backendHost.ts';
import type { PluginRuntimeLoader } from '../plugins/runtimeLoader.ts';
import type { MinimalArchiveInstaller } from '../runtime/archiveInstaller.ts';
import type { AnalyticsService } from '../services/analyticsService.ts';
import type { MaintenanceAndUpdateService } from '../services/maintenanceAndUpdateService.ts';
import {
  listeOeffentlichePluginThemes,
  validiereThemeAuswahlFuerInstanz,
} from '../services/themeService.ts';

/**
 * Minimaler Core-Notfall- & System-Admin-Router (`/api/v3/admin/system/*`):
 * - Ausschließlich für Sysadmins zugänglich.
 * - Strikt OHNE Einsicht in space-interne Fachdaten, Mitgliederlisten oder Playbooks.
 */
export function erstelleSystemAdminRouter(params: {
  db: CoreDatabaseClient;
  repo: CoreRepository;
  config: CoreServerConfig;
  storageBroker: StorageBroker;
  pluginHost?: PluginBackendHost;
  runtimeLoader: PluginRuntimeLoader;
  archiveInstaller: MinimalArchiveInstaller;
  maintenanceService: MaintenanceAndUpdateService;
  analyticsService?: AnalyticsService;
}): Router {
  const {
    db,
    repo,
    config,
    storageBroker,
    pluginHost,
    runtimeLoader,
    archiveInstaller,
    maintenanceService,
    analyticsService,
  } = params;
  const router = Router();
  const auth = requireAuth(repo, config);
  const sysadmin = requireSysadmin();

  router.use(auth, sysadmin);

  router.get('/status', async (_req, res, next) => {
    try {
      const [plugins, appearance, maintenance, registrationMode, anzahlBenutzer, analyticsEnabled] =
        await Promise.all([
          repo.listeInstalliertePlugins(),
          repo.holeSystemSetting<{ defaultTheme?: string }>('appearance'),
          maintenanceService.holeWartungsModus(),
          repo.holeRegistrierungsModus(),
          repo.zaehleBenutzer(),
          repo.istAnalyticsAktiv(),
        ]);
      res.json({
        coreVersion: config.coreVersion,
        sdkVersion: config.supportedSdkVersion,
        dbDialekt: db.dialekt,
        allowDevPlugins: config.allowDevPlugins,
        storageProvider: storageBroker.holeProviderInfo(),
        storageDrivers: storageBroker.listeDriver(),
        pluginsGesamt: plugins.length,
        pluginsAktiv: plugins.filter((p) => p.enabledGlobally).length,
        instanzTheme: appearance?.defaultTheme?.trim() || STANDARD_THEME_REF,
        maintenance,
        registrationMode,
        anzahlBenutzer,
        analyticsEnabled,
      });
    } catch (err) {
      next(err);
    }
  });

  // ---- Wartungsmodus & Privilege-Separated Core-Updates ----

  router.get('/maintenance', async (_req, res, next) => {
    try {
      const [maintenance, preFlight, updateStatus] = await Promise.all([
        maintenanceService.holeWartungsModus(),
        maintenanceService.pruefeUpdatePreFlight(),
        maintenanceService.leseCoreUpdateStatus(),
      ]);
      res.json({ maintenance, preFlight, updateStatus });
    } catch (err) {
      next(err);
    }
  });

  router.put('/maintenance', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const maintenance = await maintenanceService.setzeWartungsModus({
        aktiv: Boolean(body.aktiv),
        nachricht: typeof body.nachricht === 'string' ? body.nachricht : '',
        voraussichtlichesEnde:
          typeof body.voraussichtlichesEnde === 'string' ? body.voraussichtlichesEnde : null,
      });
      res.json({ maintenance });
    } catch (err) {
      next(err);
    }
  });

  router.get('/updates/check', async (req, res, next) => {
    try {
      const force = req.query.force === '1' || req.query.force === 'true';
      const [release, preFlight, updateStatus] = await Promise.all([
        maintenanceService.pruefeGitHubRelease({ force }),
        maintenanceService.pruefeUpdatePreFlight(),
        maintenanceService.leseCoreUpdateStatus(),
      ]);
      res.json({ release, preFlight, updateStatus });
    } catch (err) {
      next(err);
    }
  });

  router.post('/updates/trigger', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetRef = typeof body.targetRef === 'string' ? body.targetRef.trim() : '';
      if (!targetRef) {
        res.status(400).json({ fehler: 'Bitte eine Ziel-Version/Ref angeben (z. B. v0.3.0 oder dev).' });
        return;
      }
      const ergebnis = await maintenanceService.loeseCoreUpdateAus({
        targetRef,
        ausgeloestVon: req.coreAuth!.user.benutzername,
      });
      res.status(202).json(ergebnis);
    } catch (err) {
      const status =
        err &&
        typeof err === 'object' &&
        'status' in err &&
        typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 400;
      res.status(status).json({
        fehler: err instanceof Error ? err.message : 'Core-Update konnte nicht gestartet werden.',
      });
    }
  });

  // ---- DSGVO-konforme, k-anonymisierte Nutzungsstatistiken ----

  router.get('/analytics', async (req, res, next) => {
    try {
      const enabled = analyticsService
        ? await analyticsService.isEnabled()
        : await repo.istAnalyticsAktiv();
      if (!analyticsService) {
        res.json({ enabled, rollups: [] });
        return;
      }
      const heute = new Date().toISOString().slice(0, 10);
      const vor30Tagen = new Date(Date.now() - 30 * 86400 * 1000).toISOString().slice(0, 10);
      const fromDate =
        typeof req.query.fromDate === 'string' && req.query.fromDate.trim()
          ? req.query.fromDate.trim()
          : vor30Tagen;
      const toDate =
        typeof req.query.toDate === 'string' && req.query.toDate.trim()
          ? req.query.toDate.trim()
          : heute;
      const scopeKey =
        typeof req.query.scopeKey === 'string' && req.query.scopeKey.trim()
          ? req.query.scopeKey.trim()
          : undefined;
      const pluginId =
        typeof req.query.pluginId === 'string' && req.query.pluginId.trim()
          ? req.query.pluginId.trim()
          : undefined;

      const rollups = await analyticsService.queryRollups({
        fromDate,
        toDate,
        scopeKey,
        pluginId,
      });
      res.json({ enabled, fromDate, toDate, rollups });
    } catch (err) {
      res.status(400).json({
        fehler: err instanceof Error ? err.message : 'Analytics-Abfrage fehlgeschlagen.',
      });
    }
  });

  router.put('/analytics/settings', async (req, res, next) => {
    try {
      const enabled = Boolean((req.body as Record<string, unknown> | undefined)?.enabled);
      const aktualisiert = analyticsService
        ? await analyticsService.setEnabled(enabled)
        : await repo.setzeAnalyticsAktiv(enabled);
      res.json({ enabled: aktualisiert });
    } catch (err) {
      next(err);
    }
  });

  // ---- Plugin-Verwaltung inkl. Blue/Green-Upgrade & Rollback ----

  router.get('/plugins', async (_req, res, next) => {
    try {
      const plugins = await repo.listeInstalliertePlugins();
      res.json({ plugins });
    } catch (err) {
      next(err);
    }
  });

  router.post('/plugins/install-archive', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const autoEnable = body.autoEnable !== false;
      const autoApproveCapabilities = body.autoApproveCapabilities === true;

      if (typeof body.archiveBase64 === 'string' && body.archiveBase64.trim()) {
        const buffer = Buffer.from(body.archiveBase64.trim(), 'base64');
        const gespeichert = await archiveInstaller.installiereAusBuffer({
          archiveBuffer: buffer,
          sourceUrl: typeof body.fileName === 'string' ? `upload:${body.fileName}` : 'upload',
          autoEnable,
          autoApproveCapabilities,
        });
        res.status(201).json({ plugin: gespeichert, reloadRequired: true });
        return;
      }

      if (typeof body.archiveUrl === 'string' && body.archiveUrl.trim()) {
        const gespeichert = await archiveInstaller.installiereAusUrl(body.archiveUrl.trim(), {
          autoEnable,
          autoApproveCapabilities,
        });
        res.status(201).json({ plugin: gespeichert, reloadRequired: true });
        return;
      }

      res.status(400).json({
        fehler: 'Bitte ein .tar.gz-Archiv (archiveBase64) oder eine https://-URL (archiveUrl) angeben.',
      });
    } catch (err) {
      res.status(400).json({
        fehler: err instanceof Error ? err.message : 'Plugin-Archiv konnte nicht installiert werden.',
      });
    }
  });

  router.post('/plugins/:pluginId/upgrade', async (req, res, next) => {
    try {
      const pluginId = String(req.params.pluginId ?? '').trim();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const autoApproveCapabilities = body.autoApproveCapabilities === true;

      const ergebnis = await archiveInstaller.upgradePlugin(pluginId, {
        archiveBuffer:
          typeof body.archiveBase64 === 'string' && body.archiveBase64.trim()
            ? Buffer.from(body.archiveBase64.trim(), 'base64')
            : undefined,
        archiveUrl:
          typeof body.archiveUrl === 'string' && body.archiveUrl.trim()
            ? body.archiveUrl.trim()
            : undefined,
        sourceLabel: typeof body.fileName === 'string' ? `upgrade:${body.fileName}` : undefined,
        autoApproveCapabilities,
      });
      const plugin = await repo.findePlugin(pluginId);
      res.json({ plugin, upgrade: ergebnis });
    } catch (err) {
      res.status(400).json({
        fehler: err instanceof Error ? err.message : 'Plugin-Upgrade fehlgeschlagen.',
      });
    }
  });

  router.post('/plugins/:pluginId/rollback', async (req, res, next) => {
    try {
      const pluginId = String(req.params.pluginId ?? '').trim();
      const ergebnis = await archiveInstaller.rollbackPlugin(pluginId);
      const plugin = await repo.findePlugin(pluginId);
      res.json({ plugin, rollback: ergebnis });
    } catch (err) {
      res.status(400).json({
        fehler: err instanceof Error ? err.message : 'Plugin-Rollback fehlgeschlagen.',
      });
    }
  });

  router.patch('/plugins/:pluginId', async (req, res, next) => {
    try {
      const pluginId = String(req.params.pluginId ?? '').trim();
      const vorhanden = await repo.findePlugin(pluginId);
      if (!vorhanden) {
        res.status(404).json({ fehler: `Plugin "${pluginId}" nicht gefunden.` });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const enabledGlobally =
        typeof body.enabledGlobally === 'boolean' ? body.enabledGlobally : vorhanden.enabledGlobally;

      let approvedCapabilities = vorhanden.approvedCapabilities;
      if (Array.isArray(body.approvedCapabilities)) {
        const angefordert = new Set(vorhanden.manifest.permissions);
        approvedCapabilities = body.approvedCapabilities.filter(
          (c): c is PrivilegiertePluginPermission =>
            typeof c === 'string' &&
            angefordert.has(c as PrivilegiertePluginPermission) &&
            istPrivilegierteCapability(c as PrivilegiertePluginPermission)
        );
      }

      const aktualisiert = await repo.aktualisierePluginStatus(pluginId, {
        enabledGlobally,
        approvedCapabilities,
        lastError: null,
      });

      if (enabledGlobally && aktualisiert) {
        try {
          await runtimeLoader.ladeBackendPlugin(pluginId, aktualisiert.activeInstallDir);
        } catch (loadErr) {
          const msg = loadErr instanceof Error ? loadErr.message : String(loadErr);
          await repo.aktualisierePluginStatus(pluginId, { lastError: msg });
          res.status(500).json({ fehler: `Plugin-Backend konnte nicht geladen werden: ${msg}` });
          return;
        }
      } else {
        runtimeLoader.entladeBackendPlugin(pluginId);
      }

      res.json({ plugin: aktualisiert });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/plugins/:pluginId', async (req, res, next) => {
    try {
      const pluginId = String(req.params.pluginId ?? '').trim();
      const ok = await archiveInstaller.deinstallierePlugin(pluginId);
      if (!ok) {
        res.status(404).json({ fehler: `Plugin "${pluginId}" nicht gefunden.` });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/theme', async (_req, res, next) => {
    try {
      const appearance = await repo.holeSystemSetting<{ defaultTheme?: string }>('appearance');
      const pluginThemes = await listeOeffentlichePluginThemes(repo, pluginHost);
      res.json({
        instanzTheme: appearance?.defaultTheme?.trim() || STANDARD_THEME_REF,
        pluginThemes,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/theme', async (req, res, next) => {
    try {
      const raw = (req.body as Record<string, unknown> | undefined)?.instanzTheme;
      const check = await validiereThemeAuswahlFuerInstanz(repo, raw, {
        backendHost: pluginHost,
      });
      if (!check.ok) {
        res.status(check.status).json({ fehler: check.fehler });
        return;
      }
      const nextTheme = check.themeRef ?? STANDARD_THEME_REF;
      await repo.speichereSystemSetting('appearance', { defaultTheme: nextTheme });
      res.json({ instanzTheme: nextTheme });
    } catch (err) {
      next(err);
    }
  });

  // Metadaten-only Speicher-Kontingente & Storage-Node-Zuordnung pro Space
  router.get('/spaces-storage', async (_req, res, next) => {
    try {
      const [spaces, defaultQuota] = await Promise.all([
        repo.listeSpaces({ includeArchived: true }),
        repo.holeStandardSpeicherQuota(),
      ]);
      res.json({
        defaultQuota,
        spaces: spaces.map((s) => ({
          id: s.id,
          parentSpaceId: s.parentSpaceId,
          rootSpaceId: s.rootSpaceId,
          depth: s.depth,
          slug: s.slug,
          name: s.name,
          kind: s.kind,
          status: s.status,
          storageMode: s.storageMode,
          speicher: s.speicher,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/spaces/:spaceId/storage-quota', async (req, res, next) => {
    try {
      const spaceId = String(req.params.spaceId ?? '').trim();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const quotaBytes =
        body.quotaBytes === null || body.quotaBytes === '' ? null : Number(body.quotaBytes);
      if (quotaBytes !== null && (!Number.isFinite(quotaBytes) || quotaBytes <= 0)) {
        res.status(400).json({ fehler: 'quotaBytes muss null (unbegrenzt) oder > 0 sein.' });
        return;
      }
      const softLimitPercent =
        body.softLimitPercent !== undefined ? Number(body.softLimitPercent) : undefined;
      const speicher = await repo.setzeSpaceSpeicherQuota(spaceId, {
        quotaBytes,
        softLimitPercent,
      });
      if (!speicher) {
        res.status(404).json({ fehler: 'Space nicht gefunden.' });
        return;
      }
      res.json({ speicher });
    } catch (err) {
      next(err);
    }
  });

  router.put('/spaces/:spaceId/storage-node', async (req, res, next) => {
    try {
      const spaceId = String(req.params.spaceId ?? '').trim();
      const nodeId = String((req.body as Record<string, unknown> | undefined)?.nodeId ?? '').trim();
      const speicher = await repo.setzeSpaceStorageNode(spaceId, nodeId);
      if (!speicher) {
        res.status(404).json({ fehler: 'Space nicht gefunden.' });
        return;
      }
      res.json({ speicher });
    } catch (err) {
      res.status(400).json({
        fehler: err instanceof Error ? err.message : 'Node-Zuweisung fehlgeschlagen.',
      });
    }
  });

  router.put('/spaces/:spaceId/lock', async (req, res, next) => {
    try {
      const spaceId = String(req.params.spaceId ?? '').trim();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const ownerNode = String(body.ownerNode ?? '').trim();
      if (!ownerNode) {
        res.status(400).json({ fehler: 'ownerNode ist erforderlich.' });
        return;
      }
      const expiresAt = typeof body.expiresAt === 'string' ? body.expiresAt.trim() : null;
      const space = await repo.sperreSpaceFuerCheckout(spaceId, { ownerNode, expiresAt });
      if (!space) {
        res.status(404).json({ fehler: 'Space nicht gefunden.' });
        return;
      }
      res.json({ space });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/spaces/:spaceId/lock', async (req, res, next) => {
    try {
      const spaceId = String(req.params.spaceId ?? '').trim();
      const space = await repo.entsperreSpaceCheckout(spaceId);
      if (!space) {
        res.status(404).json({ fehler: 'Space nicht gefunden.' });
        return;
      }
      res.json({ space });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
