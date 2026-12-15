import { Router, type Request, type Response } from 'express';
import type {
  PluginPublicKontext,
  PluginStorageScope,
  StorageMultipartPartRef,
} from '../../sdk/plugin.ts';
import type { SpaceKontext } from '../../shared/types.ts';
import type { CoreServerConfig } from '../config.ts';
import type { CoreRepository } from '../db/coreRepository.ts';
import { StoragePolicyError, type StorageBroker } from '../gateway/storageBroker.ts';
import { ermittleOptionalenBenutzer, requireAuth } from '../middleware/auth.ts';
import { erstelleRateLimiter } from '../middleware/rateLimit.ts';
import type { PluginBackendHost } from '../plugins/backendHost.ts';
import type { NotificationService } from '../services/notificationService.ts';

const GUELTIGER_GUEST_TOKEN_REGEX = /^[a-zA-Z0-9._-]{8,128}$/;

function normalisiereSubPfad(rawParam: unknown): string {
  const teil = typeof rawParam === 'string' ? rawParam.replace(/^\/+/, '') : '';
  return teil ? `/${teil}` : '/';
}

function istSchreibMethode(method: string): boolean {
  const m = method.toUpperCase();
  return m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS';
}

function sendeStorageFehler(res: Response, err: unknown, fallback: string): void {
  if (err instanceof StoragePolicyError) {
    res.status(err.status).json({ fehler: err.message, code: err.code });
    return;
  }
  res.status(400).json({ fehler: err instanceof Error ? err.message : fallback });
}

/**
 * Zentrales Plugin-Gateway (SDK v3.0):
 * - Erzwingt Auth, globale + Space-Freischaltung, rekursive Space-Admin-Vererbung,
 *   Archiv-Lesemodus (`409 SPACE_ARCHIVED`), Checkout-Lock (`423 SPACE_LOCKED`),
 *   Storage-Pool-Hard-Limit, Multi-Node-Routing sowie ablenkungsfreie Gast-Routen.
 */
export function erstellePluginGatewayRouter(params: {
  repo: CoreRepository;
  config: CoreServerConfig;
  pluginHost: PluginBackendHost;
  storageBroker: StorageBroker;
  notificationService: NotificationService;
}): { protectedRouter: Router; publicRouter: Router; guestRouter: Router } {
  const { repo, config, pluginHost, storageBroker, notificationService } = params;
  const protectedRouter = Router();
  const publicRouter = Router();
  const guestRouter = Router();
  const auth = requireAuth(repo, config);

  async function istModulFuerSpaceAktiv(space: SpaceKontext, pluginId: string): Promise<boolean> {
    if (await repo.istScopeModulAktiv('space', space.id, pluginId)) {
      return true;
    }
    if (space.parentSpaceId) {
      const kette = await repo.holeSpaceVorfahrenKette(space.id);
      for (const vorfahre of kette) {
        if (vorfahre.id === space.id) continue;
        if (await repo.istScopeModulAktiv('space', vorfahre.id, pluginId)) {
          return true;
        }
      }
    }
    return false;
  }

  async function fuehreStorageSubRouteAus(subParams: {
    req: Request;
    res: Response;
    subPfad: string;
    scope: PluginStorageScope;
    darfSchreiben: boolean;
  }): Promise<boolean> {
    const { req, res, subPfad, scope, darfSchreiben } = subParams;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const objectPath = typeof body.objectPath === 'string' ? body.objectPath : '';
    const expiresInSeconds =
      typeof body.expiresInSeconds === 'number' ? body.expiresInSeconds : undefined;

    const targetNodeId =
      typeof body.targetNodeId === 'string' ? body.targetNodeId : undefined;
    const entityUri = typeof body.entityUri === 'string' ? body.entityUri : undefined;
    const objectKeys = Array.isArray(body.objectKeys)
      ? body.objectKeys.filter((k): k is string => typeof k === 'string')
      : undefined;
    const prefix = typeof body.prefix === 'string' ? body.prefix : undefined;

    try {
      if (req.method === 'GET' && subPfad === '/_storage/pools') {
        const pools = await scope.listAvailablePools();
        res.json({ pools });
        return true;
      }

      if (req.method === 'POST' && subPfad === '/_storage/locations') {
        const locations = await scope.getObjectLocations({
          objectKeys,
          entityUri,
          prefix,
        });
        res.json({ locations });
        return true;
      }

      if (req.method === 'POST' && subPfad === '/_storage/presign-download') {
        const result = await scope.getSignedDownloadUrl({ objectPath, expiresInSeconds });
        res.json(result);
        return true;
      }

      // Ebene 2: Cross-Scope-Kopie liest aus dem Quell-Scope (auch bei ARCHIVED/LOCKED oder MEMBER-Rolle)
      // und prüft Schreibrechte, Modul-Aktivierung & Quota strikt im Ziel-Scope im StorageBroker.
      if (req.method === 'POST' && subPfad === '/_storage/copy-to-scope') {
        const result = await scope.copyObjectsToScope({
          targetOwnerScope:
            typeof body.targetOwnerScope === 'string'
              ? (body.targetOwnerScope as `space:${string}` | `user:${string}`)
              : ('' as `space:${string}`),
          targetNodeId,
          items: Array.isArray(body.items) ? body.items : [],
        });
        res.json(result);
        return true;
      }

      if (!darfSchreiben) {
        res.status(403).json({ fehler: 'Keine Schreibberechtigung für Storage-Operationen.' });
        return true;
      }

      if (req.method === 'POST' && subPfad === '/_storage/presign-upload') {
        const result = await scope.getSignedUploadUrl({
          objectPath,
          contentType: typeof body.contentType === 'string' ? body.contentType : undefined,
          fileSizeBytes: typeof body.fileSizeBytes === 'number' ? body.fileSizeBytes : undefined,
          sizeBytes: typeof body.sizeBytes === 'number' ? body.sizeBytes : undefined,
          expiresInSeconds,
          targetNodeId,
          entityUri,
        });
        res.json(result);
        return true;
      }

      if (req.method === 'POST' && subPfad === '/_storage/multipart/init') {
        const result = await scope.initiateMultipartUpload({
          objectPath,
          contentType: typeof body.contentType === 'string' ? body.contentType : undefined,
          fileSizeBytes: typeof body.fileSizeBytes === 'number' ? body.fileSizeBytes : undefined,
          sizeBytes: typeof body.sizeBytes === 'number' ? body.sizeBytes : undefined,
          targetNodeId,
          entityUri,
        });
        res.json(result);
        return true;
      }

      if (req.method === 'POST' && subPfad === '/_storage/multipart/sign-part') {
        const result = await scope.getSignedMultipartPartUrl({
          objectPath,
          uploadId: typeof body.uploadId === 'string' ? body.uploadId : '',
          partNumber: typeof body.partNumber === 'number' ? body.partNumber : 0,
          expiresInSeconds,
          targetNodeId,
        });
        res.json(result);
        return true;
      }

      if (req.method === 'POST' && subPfad === '/_storage/multipart/complete') {
        const result = await scope.completeMultipartUpload({
          objectPath,
          uploadId: typeof body.uploadId === 'string' ? body.uploadId : '',
          parts: Array.isArray(body.parts) ? (body.parts as StorageMultipartPartRef[]) : [],
          targetNodeId,
        });
        res.json(result);
        return true;
      }

      if (req.method === 'POST' && subPfad === '/_storage/multipart/abort') {
        await scope.abortMultipartUpload({
          objectPath,
          uploadId: typeof body.uploadId === 'string' ? body.uploadId : '',
          targetNodeId,
        });
        res.json({ ok: true });
        return true;
      }

      if (req.method === 'POST' && subPfad === '/_storage/migrate') {
        const result = await scope.migrateObjects({
          objectKeys,
          entityUri,
          prefix,
          targetNodeId: targetNodeId ?? '',
          cleanupDelayMinutes:
            typeof body.cleanupDelayMinutes === 'number' ? body.cleanupDelayMinutes : undefined,
        });
        res.json(result);
        return true;
      }

      if (req.method === 'DELETE' && subPfad === '/_storage/object') {
        const estimatedBytes =
          typeof body.estimatedBytes === 'number' ? body.estimatedBytes : undefined;
        await scope.deleteObject(objectPath, estimatedBytes);
        res.json({ ok: true });
        return true;
      }

      res.status(404).json({ fehler: 'Unbekannter Core-Storage-Endpunkt.' });
      return true;
    } catch (err) {
      sendeStorageFehler(res, err, 'Storage-Anfrage fehlgeschlagen.');
      return true;
    }
  }

  async function handleNotificationSubRoute(subParams: {
    req: Request;
    res: Response;
    subPfad: string;
    pluginId: string;
    spaceId?: string;
  }): Promise<boolean> {
    const { req, res, subPfad, pluginId, spaceId } = subParams;
    if (!subPfad.startsWith('/_notifications/')) return false;

    const status = await repo.findePlugin(pluginId);
    if (!status) return false;

    if (req.method === 'GET' && subPfad === '/_notifications/channels') {
      const channels = await notificationService.listeKanaele({ spaceId });
      res.json({ channels });
      return true;
    }

    if (req.method === 'POST' && subPfad === '/_notifications/send') {
      if (!status.manifest.permissions.includes('notifications:send')) {
        res.status(403).json({
          fehler: `Plugin "${pluginId}" besitzt keine Berechtigung ("notifications:send").`,
        });
        return true;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const ergebnis = await notificationService.dispatch({
          sourcePluginId: pluginId,
          spaceId,
          payload: {
            eventType: typeof body.eventType === 'string' ? body.eventType : 'plugin.event',
            title: typeof body.title === 'string' ? body.title : '',
            message: typeof body.message === 'string' ? body.message : '',
            linkPath: typeof body.linkPath === 'string' ? body.linkPath : undefined,
            priority:
              body.priority === 'warning' || body.priority === 'urgent' ? body.priority : 'info',
            recipientUserUuids: Array.isArray(body.recipientUserUuids)
              ? (body.recipientUserUuids as unknown[]).filter(
                  (u): u is string => typeof u === 'string'
                )
              : undefined,
            channels: Array.isArray(body.channels)
              ? (body.channels as unknown[]).filter((c): c is string => typeof c === 'string')
              : undefined,
            metadata:
              body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
                ? (body.metadata as Record<string, unknown>)
                : undefined,
          },
        });
        res.json(ergebnis);
      } catch (err) {
        res.status(400).json({
          fehler: err instanceof Error ? err.message : 'Notification fehlgeschlagen.',
        });
      }
      return true;
    }

    res.status(404).json({ fehler: 'Unbekannter Notification-Endpunkt.' });
    return true;
  }

  // ---- 1. Unified Space-Scope: /api/v3/plugins/:pluginId/spaces/:spaceId/* ----
  const handleSpaceScope = async (req: Request, res: Response) => {
    const pluginId = String(req.params.pluginId ?? '').trim();
    const spaceId = String(req.params.spaceId ?? '').trim();
    const subPfad = normalisiereSubPfad(req.params[0]);
    const user = req.coreAuth!.user;

    const status = await repo.findePlugin(pluginId);
    if (!status) {
      res.status(404).json({ fehler: `Plugin "${pluginId}" ist nicht registriert.` });
      return;
    }
    if (!status.enabledGlobally) {
      res.status(403).json({ fehler: `Plugin "${pluginId}" ist global deaktiviert.` });
      return;
    }

    const space = await repo.findeSpaceNachId(spaceId);
    if (!space) {
      res.status(404).json({ fehler: 'Space nicht gefunden.' });
      return;
    }

    const berechtigung = await repo.ermittleEffektiveSpaceBerechtigung(user.uuid, spaceId);
    const istSystemPanel = status.manifest.navigation.surface === 'system';

    if (!berechtigung?.effektiveRolle && !(user.istSysadmin && istSystemPanel)) {
      res.status(403).json({ fehler: 'Keine aktive Mitgliedschaft in diesem Space.' });
      return;
    }

    const aktiv = istSystemPanel || (await istModulFuerSpaceAktiv(space, pluginId));
    if (!aktiv) {
      res.status(403).json({
        fehler: `Modul "${pluginId}" ist für diesen Space nicht freigeschaltet.`,
      });
      return;
    }

    const istLeseErlaubteStoragePostRoute =
      req.method === 'POST' &&
      (subPfad === '/_storage/presign-download' ||
        subPfad === '/_storage/locations' ||
        subPfad === '/_storage/copy-to-scope');
    if (istSchreibMethode(req.method) && !istLeseErlaubteStoragePostRoute) {
      if (space.status === 'ARCHIVED') {
        res.status(409).json({
          fehler: 'Dieser Space ist archiviert und befindet sich im Lesemodus.',
          code: 'SPACE_ARCHIVED',
        });
        return;
      }
      if (space.status === 'LOCKED') {
        res.status(423).json({
          fehler: 'Dieser Space ist derzeit für eine externe Sitzung gesperrt (Checkout-Lock).',
          code: 'SPACE_LOCKED',
          lockOwnerNode: space.lockOwnerNode ?? null,
          lockExpiresAt: space.lockExpiresAt ?? null,
        });
        return;
      }
    }

    const effectiveRole = berechtigung?.effektiveRolle ?? null;
    const darfStorageSchreiben =
      effectiveRole === 'SPACE_ADMIN' || effectiveRole === 'STAFF';

    if (subPfad.startsWith('/_storage/')) {
      const plugin = pluginHost.holePlugin(pluginId);
      const manifest = plugin?.manifest ?? status.manifest;
      if (!manifest.permissions.includes('storage:space-rw')) {
        res.status(403).json({
          fehler: `Plugin "${pluginId}" besitzt keine Berechtigung ("storage:space-rw").`,
        });
        return;
      }
      const spaceStorage = storageBroker.erstelleSpacePluginScope({
        space,
        manifest,
        user,
        effectiveRole,
      });
      await fuehreStorageSubRouteAus({
        req,
        res,
        subPfad,
        scope: spaceStorage,
        darfSchreiben: darfStorageSchreiben,
      });
      return;
    }

    if (
      await handleNotificationSubRoute({
        req,
        res,
        subPfad,
        pluginId,
        spaceId: space.id,
      })
    ) {
      return;
    }

    const plugin = pluginHost.holePlugin(pluginId);
    if (!plugin?.handleRequest) {
      res.status(501).json({ fehler: 'Plugin stellt keinen Backend-Handler bereit.' });
      return;
    }

    const [spaceBreadcrumbs, benutzerSpaces] = await Promise.all([
      repo.holeSpaceBreadcrumbs(space.id),
      repo.ladeBenutzerSpaces(user.uuid),
    ]);

    const ctx = pluginHost.erstelleKontext({
      plugin,
      approvedCapabilities: status.approvedCapabilities,
      user,
      activeScope: { type: 'space', id: space.id },
      space,
      spaceBreadcrumbs,
      effectiveRole,
      userTags: berechtigung?.tags ?? [],
      memberSpaces: benutzerSpaces.memberSpaces,
    });

    const ergebnis = await plugin.handleRequest(
      {
        method: req.method,
        path: subPfad,
        scope: 'space',
        params: { pluginId, spaceId: space.id },
        query: req.query as Record<string, unknown>,
        body: req.body,
      },
      ctx
    );
    res.status(ergebnis.status).json(ergebnis.body);
  };

  // ---- 2. Persönlicher User-Scope: /api/v3/plugins/:pluginId/me/* (und /users/:userId/*) ----
  const handleUserScope = async (req: Request, res: Response) => {
    const pluginId = String(req.params.pluginId ?? '').trim();
    const paramUserId = typeof req.params.userId === 'string' ? req.params.userId.trim() : null;
    const user = req.coreAuth!.user;

    if (paramUserId && paramUserId !== user.uuid) {
      res.status(403).json({
        fehler: 'Zugriff auf den persönlichen Bereich eines anderen Benutzers ist verboten.',
      });
      return;
    }

    const subPfad = normalisiereSubPfad(req.params[0]);
    const status = await repo.findePlugin(pluginId);
    if (!status || !status.enabledGlobally) {
      res.status(status ? 403 : 404).json({ fehler: `Plugin "${pluginId}" ist nicht aktiv.` });
      return;
    }

    const istAccountSystemPanel =
      status.manifest.navigation.surface === 'system' &&
      status.manifest.permissions.includes('ui:account-panel') &&
      Boolean(status.manifest.navigation.settingsPanels?.some((p) => p.target === 'account'));

    if (!istAccountSystemPanel && !status.manifest.navigation.scopes.includes('user')) {
      res.status(403).json({
        fehler: `Plugin "${pluginId}" unterstützt den persönlichen Bereich ("user") nicht.`,
      });
      return;
    }

    const aktivFuerUser =
      istAccountSystemPanel || (await repo.istScopeModulAktiv('user', user.uuid, pluginId));
    if (!aktivFuerUser) {
      res.status(403).json({
        fehler: `Modul "${pluginId}" ist in deinem persönlichen Bereich nicht aktiviert.`,
      });
      return;
    }

    if (subPfad.startsWith('/_storage/')) {
      const plugin = pluginHost.holePlugin(pluginId);
      const manifest = plugin?.manifest ?? status.manifest;
      if (!manifest.permissions.includes('storage:user-rw')) {
        res.status(403).json({
          fehler: `Plugin "${pluginId}" besitzt keine Berechtigung ("storage:user-rw").`,
        });
        return;
      }
      const userScope = storageBroker.erstelleUserPluginScope({ user, manifest });
      await fuehreStorageSubRouteAus({
        req,
        res,
        subPfad,
        scope: userScope,
        darfSchreiben: true,
      });
      return;
    }

    if (
      await handleNotificationSubRoute({
        req,
        res,
        subPfad,
        pluginId,
      })
    ) {
      return;
    }

    const plugin = pluginHost.holePlugin(pluginId);
    if (!plugin?.handleRequest) {
      res.status(501).json({
        fehler: 'Plugin stellt keinen Backend-Handler für den persönlichen Bereich bereit.',
      });
      return;
    }

    const benutzerSpaces = await repo.ladeBenutzerSpaces(user.uuid);
    const ctx = pluginHost.erstelleKontext({
      plugin,
      approvedCapabilities: status.approvedCapabilities,
      user,
      activeScope: { type: 'user', id: user.uuid },
      space: null,
      spaceBreadcrumbs: [],
      effectiveRole: null,
      userTags: [],
      memberSpaces: benutzerSpaces.memberSpaces,
    });

    const ergebnis = await plugin.handleRequest(
      {
        method: req.method,
        path: subPfad,
        scope: 'user',
        params: { pluginId, userUuid: user.uuid },
        query: req.query as Record<string, unknown>,
        body: req.body,
      },
      ctx
    );
    res.status(ergebnis.status).json(ergebnis.body);
  };

  // ---- 3. System-Scope: /api/v3/plugins/:pluginId/system/* (nur Sysadmin) ----
  const handleSystemScope = async (req: Request, res: Response) => {
    if (!req.coreAuth!.user.istSysadmin) {
      res.status(403).json({ fehler: 'Sysadmin-Berechtigung erforderlich.' });
      return;
    }
    const pluginId = String(req.params.pluginId ?? '').trim();
    const subPfad = normalisiereSubPfad(req.params[0]);

    const status = await repo.findePlugin(pluginId);
    if (!status || !status.enabledGlobally) {
      res.status(status ? 403 : 404).json({ fehler: `Plugin "${pluginId}" ist nicht aktiv.` });
      return;
    }
    if (status.manifest.permissions.includes('dev:git-install') && !config.allowDevPlugins) {
      res.status(403).json({
        fehler: 'Dev-Plugins sind auf dieser Instanz gesperrt (ALLOW_DEV_PLUGINS=false).',
      });
      return;
    }

    const plugin = pluginHost.holePlugin(pluginId);
    if (!plugin?.handleRequest) {
      res.status(501).json({ fehler: 'Plugin stellt keinen System-Backend-Handler bereit.' });
      return;
    }

    const ctx = pluginHost.erstelleKontext({
      plugin,
      approvedCapabilities: status.approvedCapabilities,
      user: req.coreAuth!.user,
      activeScope: { type: 'user', id: req.coreAuth!.user.uuid },
      space: null,
      spaceBreadcrumbs: [],
      effectiveRole: null,
      userTags: [],
      memberSpaces: [],
    });

    const ergebnis = await plugin.handleRequest(
      {
        method: req.method,
        path: subPfad,
        scope: 'system',
        params: { pluginId },
        query: req.query as Record<string, unknown>,
        body: req.body,
      },
      ctx
    );
    res.status(ergebnis.status).json(ergebnis.body);
  };

  protectedRouter.all('/:pluginId/me', auth, (req, res, next) => {
    handleUserScope(req, res).catch(next);
  });
  protectedRouter.all('/:pluginId/me/*', auth, (req, res, next) => {
    handleUserScope(req, res).catch(next);
  });
  protectedRouter.all('/:pluginId/users/:userId', auth, (req, res, next) => {
    handleUserScope(req, res).catch(next);
  });
  protectedRouter.all('/:pluginId/users/:userId/*', auth, (req, res, next) => {
    handleUserScope(req, res).catch(next);
  });
  protectedRouter.all('/:pluginId/spaces/:spaceId', auth, (req, res, next) => {
    handleSpaceScope(req, res).catch(next);
  });
  protectedRouter.all('/:pluginId/spaces/:spaceId/*', auth, (req, res, next) => {
    handleSpaceScope(req, res).catch(next);
  });
  protectedRouter.all('/:pluginId/system', auth, (req, res, next) => {
    handleSystemScope(req, res).catch(next);
  });
  protectedRouter.all('/:pluginId/system/*', auth, (req, res, next) => {
    handleSystemScope(req, res).catch(next);
  });

  // ---- Hilfsfunktion für Public & Guest Kontext ----
  function bauePublicKontext(ctxParams: {
    pluginId: string;
    plugin: NonNullable<ReturnType<PluginBackendHost['holePlugin']>>;
    hatFreigegebenePublicRoutes: boolean;
    viewer: Awaited<ReturnType<typeof ermittleOptionalenBenutzer>>;
    isGuestRoute?: boolean;
    guestToken?: string;
  }): PluginPublicKontext {
    const { pluginId, plugin, hatFreigegebenePublicRoutes, viewer, isGuestRoute, guestToken } =
      ctxParams;
    const hatSpaceStorage = plugin.manifest.permissions.includes('storage:space-rw');
    const hatUserStorage = plugin.manifest.permissions.includes('storage:user-rw');

    return {
      pluginId,
      manifest: plugin.manifest,
      isPublicRoute: hatFreigegebenePublicRoutes,
      ...(isGuestRoute ? { isGuestRoute: true, guestToken } : {}),
      viewer,
      ...(hatFreigegebenePublicRoutes
        ? {
            findUserByUsername: async (username: string) => {
              const gefunden = await repo.findeBenutzerNachBenutzername(username);
              if (!gefunden || gefunden.konto.accountStatus !== 'ACTIVE') return null;
              const vis = gefunden.konto.profileVisibility ?? 'private';
              const istEigenesProfil = viewer?.uuid === gefunden.konto.uuid;
              if (vis === 'private' && !istEigenesProfil) return null;
              if (vis === 'authenticated' && !viewer) return null;
              return {
                uuid: gefunden.konto.uuid,
                benutzername: gefunden.konto.benutzername,
                vollerName: gefunden.konto.vollerName,
                profileVisibility: vis,
                metadata: gefunden.konto.metadata,
              };
            },
            listProfileTabs: async () => {
              const alle = await repo.listeInstalliertePlugins();
              const tabs: Array<{
                pluginId: string;
                tab: NonNullable<typeof plugin.manifest.profileTabs>[number];
              }> = [];
              for (const p of alle) {
                if (!p.enabledGlobally) continue;
                if (!p.manifest.permissions.includes('ui:profile-tab')) continue;
                for (const tab of p.manifest.profileTabs ?? []) {
                  tabs.push({ pluginId: p.pluginId, tab });
                }
              }
              return tabs.sort((a, b) => (a.tab.order ?? 100) - (b.tab.order ?? 100));
            },
          }
        : {}),
      ...(hatSpaceStorage
        ? {
            getSignedDownloadUrlForSpace: async ({ spaceId, objectPath, expiresInSeconds }) => {
              const space = await repo.findeSpaceNachId(spaceId);
              if (!space) throw new Error('Ziel-Space nicht gefunden.');
              const scope = storageBroker.erstelleSpacePluginScope({
                space,
                manifest: plugin.manifest,
              });
              return scope.getSignedDownloadUrl({ objectPath, expiresInSeconds });
            },
          }
        : {}),
      ...(hatUserStorage
        ? {
            getSignedDownloadUrlForUser: async ({ userUuid, objectPath, expiresInSeconds }) => {
              const gefunden = await repo.findeBenutzerNachUuid(userUuid);
              if (!gefunden || gefunden.konto.accountStatus !== 'ACTIVE') {
                throw new Error('Ziel-Benutzer nicht gefunden.');
              }
              const scope = storageBroker.erstelleUserPluginScope({
                user: gefunden.konto,
                manifest: plugin.manifest,
              });
              return scope.getSignedDownloadUrl({ objectPath, expiresInSeconds });
            },
          }
        : {}),
    };
  }

  // ---- 4. Öffentliche Share-Links & Sysadmin-freigegebene öffentliche Plugin-Routen ----
  const publicRateLimit = erstelleRateLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    fehlerText: 'Zu viele öffentliche Anfragen. Bitte kurz warten.',
  });

  const handlePublic = async (req: Request, res: Response) => {
    const pluginId = String(req.params.pluginId ?? '').trim();
    const subPfad = normalisiereSubPfad(req.params[0]);

    const status = await repo.findePlugin(pluginId);
    const plugin = pluginHost.holePlugin(pluginId);
    if (!status || !plugin) {
      res.status(404).json({ fehler: `Plugin "${pluginId}" nicht gefunden.` });
      return;
    }

    const hatShareLinks = plugin.manifest.permissions.includes('share:public-links');
    const hatFreigegebenePublicRoutes =
      plugin.manifest.permissions.includes('public:routes') &&
      status.approvedCapabilities.includes('public:routes');

    if (!status.enabledGlobally || (!hatShareLinks && !hatFreigegebenePublicRoutes)) {
      res.status(403).json({
        fehler: 'Öffentliche Endpunkte sind für dieses Plugin nicht freigegeben.',
      });
      return;
    }
    if (!plugin.handlePublicRequest) {
      res.status(501).json({ fehler: 'Plugin stellt keinen öffentlichen Handler bereit.' });
      return;
    }

    const viewer = await ermittleOptionalenBenutzer(req, repo, config);
    if (!hatShareLinks && istSchreibMethode(req.method) && !viewer) {
      res.status(405).json({
        fehler: 'Öffentliche Gast-Routen erlauben ohne Anmeldung ausschließlich Lesezugriffe.',
      });
      return;
    }

    const dbScope = pluginHost.erstelleDbScope(pluginId);
    const publicCtx = bauePublicKontext({
      pluginId,
      plugin,
      hatFreigegebenePublicRoutes,
      viewer,
    });

    const ergebnis = await plugin.handlePublicRequest(
      {
        method: req.method,
        path: subPfad,
        query: req.query as Record<string, unknown>,
        body: req.body,
      },
      dbScope,
      publicCtx
    );
    res.status(ergebnis.status).json(ergebnis.body);
  };

  publicRouter.all('/:pluginId', publicRateLimit, (req, res, next) => {
    handlePublic(req, res).catch(next);
  });
  publicRouter.all('/:pluginId/*', publicRateLimit, (req, res, next) => {
    handlePublic(req, res).catch(next);
  });

  // ---- 5. Ablenkungsfreie Token-Gast-Routen (/api/v3/guest/plugins/:pluginId/:token/*) ----
  const handleGuest = async (req: Request, res: Response) => {
    const pluginId = String(req.params.pluginId ?? '').trim();
    const token = String(req.params.token ?? '').trim();
    const subPfad = normalisiereSubPfad(req.params[0]);

    if (!GUELTIGER_GUEST_TOKEN_REGEX.test(token)) {
      res.status(400).json({ fehler: 'Ungültiges Gast-Token-Format.' });
      return;
    }

    const status = await repo.findePlugin(pluginId);
    const plugin = pluginHost.holePlugin(pluginId);
    if (!status || !plugin) {
      res.status(404).json({ fehler: `Plugin "${pluginId}" nicht gefunden.` });
      return;
    }

    const hatShareLinks = plugin.manifest.permissions.includes('share:public-links');
    const hatFreigegebenePublicRoutes =
      plugin.manifest.permissions.includes('public:routes') &&
      status.approvedCapabilities.includes('public:routes');
    const guestRouteAktiv = Boolean(plugin.manifest.guestRoute?.enabled);

    if (!status.enabledGlobally || !guestRouteAktiv || (!hatShareLinks && !hatFreigegebenePublicRoutes)) {
      res.status(403).json({
        fehler: 'Token-Gast-Routen sind für dieses Plugin nicht freigegeben.',
      });
      return;
    }

    const viewer = await ermittleOptionalenBenutzer(req, repo, config);
    const dbScope = pluginHost.erstelleDbScope(pluginId);
    const publicCtx = bauePublicKontext({
      pluginId,
      plugin,
      hatFreigegebenePublicRoutes,
      viewer,
      isGuestRoute: true,
      guestToken: token,
    });

    if (plugin.handleGuestRequest) {
      const ergebnis = await plugin.handleGuestRequest(
        {
          method: req.method,
          path: subPfad,
          token,
          query: req.query as Record<string, unknown>,
          body: req.body,
        },
        dbScope,
        publicCtx
      );
      res.status(ergebnis.status).json(ergebnis.body);
      return;
    }

    if (plugin.handlePublicRequest) {
      const ergebnis = await plugin.handlePublicRequest(
        {
          method: req.method,
          path: subPfad,
          query: { ...(req.query as Record<string, unknown>), token },
          body: req.body,
        },
        dbScope,
        publicCtx
      );
      res.status(ergebnis.status).json(ergebnis.body);
      return;
    }

    res.status(501).json({ fehler: 'Plugin stellt keinen Gast-Handler bereit.' });
  };

  guestRouter.all('/:pluginId/:token', publicRateLimit, (req, res, next) => {
    handleGuest(req, res).catch(next);
  });
  guestRouter.all('/:pluginId/:token/*', publicRateLimit, (req, res, next) => {
    handleGuest(req, res).catch(next);
  });

  return { protectedRouter, publicRouter, guestRouter };
}
