import crypto from 'node:crypto';
import type {
  EntityDisplayMode,
  EntityHookKontext,
  EntityLinkConfig,
  EntityPresetSubjectMode,
  NotificationDispatchErgebnis,
  NotificationPayload,
  PickableEntityItem,
  PluginBackendKontext,
  PluginCoreAdminScope,
  PluginCoreStorageDriversScope,
  PluginDbScope,
  PluginGrantsScope,
  PluginMetricsScope,
  PluginNotificationChannelInfo,
  PluginPermission,
  PluginSearchResultItem,
  PluginSelfServiceStorageScope,
  PluginThemePreset,
  PrivilegiertePluginPermission,
  ResolvedEntitySummary,
  ResolveEntityRequestItem,
  SidelineBackendPlugin,
} from '../../sdk/plugin.ts';
import { formatSidelineUri, parseSidelineUri } from '../../shared/sidelineUri.ts';
import type {
  ActiveScope,
  BenutzerKonto,
  MemberSpaceSummary,
  PluginId,
  PrincipalRef,
  SpaceBreadcrumbEintrag,
  SpaceKontext,
  SpaceRolle,
} from '../../shared/types.ts';
import {
  erstellePluginDbScope,
  fuehrePluginMigrationAus,
  type CoreDatabaseClient,
} from '../db/client.ts';
import { hashEinladungsToken, type CoreRepository } from '../db/coreRepository.ts';
import type { StorageBroker } from '../gateway/storageBroker.ts';
import type { MinimalArchiveInstaller } from '../runtime/archiveInstaller.ts';
import { hashPasswort } from '../security.ts';
import type { AnalyticsService } from '../services/analyticsService.ts';
import type { PluginRuntimeLoader } from './runtimeLoader.ts';

export interface NotificationDispatcherBridge {
  dispatch(params: {
    sourcePluginId: string;
    spaceId?: string;
    payload: NotificationPayload;
  }): Promise<NotificationDispatchErgebnis>;
  listeKanaele(kontext?: { spaceId?: string }): Promise<PluginNotificationChannelInfo[]>;
}

export const THEME_PRESETS_HOOK_TIMEOUT_MS = 1500;
export const SEARCH_ENTITIES_HOOK_TIMEOUT_MS = 800;
export const SEARCH_ENTITIES_MAX_ITEMS_PER_PLUGIN = 10;
export const ENTITY_HOOK_TIMEOUT_MS = 1500;
export const ENTITY_PICK_MAX_ITEMS_PER_PLUGIN = 25;

const ERLAUBTE_ENTITY_MODES: readonly EntityDisplayMode[] = ['chip', 'card', 'embed', 'stage'];

function sanitisiereThumbnailUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  if (trimmed.startsWith('/api/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function erstelleStatusFehler(
  status: number,
  message: string,
  code?: string
): Error & { status: number; code?: string } {
  const err = new Error(message) as Error & { status: number; code?: string };
  err.status = status;
  if (code) err.code = code;
  return err;
}

/**
 * Verwaltet registrierte Plugin-Backends (SDK v3.0) und erzwingt isolierte DB-, Storage-,
 * Grants-, DSGVO-Metrics-, Notification- und privilegierte Core-Admin-Scopes
 * (ohne direkten SQL-Zugriff auf `core.*`).
 */
export class PluginBackendHost {
  private readonly plugins = new Map<PluginId, SidelineBackendPlugin>();
  private notificationBridge?: NotificationDispatcherBridge;
  private archiveInstaller?: MinimalArchiveInstaller;
  private runtimeLoader?: PluginRuntimeLoader;
  private analyticsService?: AnalyticsService;

  constructor(
    private readonly db: CoreDatabaseClient,
    private readonly repo: CoreRepository,
    private readonly storageBroker: StorageBroker,
    analyticsService?: AnalyticsService
  ) {
    this.analyticsService = analyticsService;
  }

  setzeNotificationBridge(bridge: NotificationDispatcherBridge): void {
    this.notificationBridge = bridge;
  }

  setzeArchiveInstaller(installer: MinimalArchiveInstaller): void {
    this.archiveInstaller = installer;
  }

  setzeRuntimeLoader(loader: PluginRuntimeLoader): void {
    this.runtimeLoader = loader;
  }

  setzeAnalyticsService(service: AnalyticsService): void {
    this.analyticsService = service;
  }

  private erstelleStorageDriversScope(): PluginCoreStorageDriversScope {
    return {
      listDrivers: () => this.storageBroker.listeDriver(),
      getDriver: (driverId) => this.storageBroker.holeDriver(driverId),
      listAllNodes: () => this.storageBroker.listeAlleDriverNodes(),
    };
  }

  async registriereBackendPlugin(
    plugin: SidelineBackendPlugin,
    approvedCapabilities: PrivilegiertePluginPermission[] = []
  ): Promise<void> {
    const id = plugin.manifest.id;
    this.storageBroker.entferneProviderFuerPlugin(id);
    this.storageBroker.entferneDriverFuerPlugin(id);

    if (plugin.migrations && plugin.migrations.length > 0) {
      for (const migration of plugin.migrations) {
        await fuehrePluginMigrationAus(this.db, id, migration.name, migration.sql);
      }
    }
    this.plugins.set(id, plugin);

    if (
      plugin.storageProvider &&
      plugin.manifest.permissions.includes('storage:provider') &&
      approvedCapabilities.includes('storage:provider')
    ) {
      if (typeof plugin.storageProvider.attachStorageDrivers === 'function') {
        plugin.storageProvider.attachStorageDrivers(
          this.erstelleStorageDriversScope(),
          this.erstelleDbScope(id)
        );
      }
      this.storageBroker.registriereProvider(id, plugin.storageProvider);
    }

    if (
      plugin.storageDriver &&
      plugin.manifest.permissions.includes('storage:driver') &&
      approvedCapabilities.includes('storage:driver')
    ) {
      this.storageBroker.registriereDriver(id, plugin.storageDriver);
    }
  }

  entferneBackendPlugin(pluginId: PluginId): boolean {
    this.storageBroker.entferneProviderFuerPlugin(pluginId);
    this.storageBroker.entferneDriverFuerPlugin(pluginId);
    return this.plugins.delete(pluginId);
  }

  holePlugin(pluginId: PluginId): SidelineBackendPlugin | undefined {
    return this.plugins.get(pluginId);
  }

  listeRegistrierteIds(): PluginId[] {
    return Array.from(this.plugins.keys());
  }

  listeNotificationChannelPlugins(): SidelineBackendPlugin[] {
    return Array.from(this.plugins.values()).filter(
      (plugin) =>
        plugin.manifest.permissions.includes('notifications:channel') &&
        Array.isArray(plugin.notificationChannels) &&
        plugin.notificationChannels.length > 0 &&
        typeof plugin.deliverNotification === 'function'
    );
  }

  erstelleDbScope(pluginId: PluginId): PluginDbScope {
    const scope = erstellePluginDbScope(this.db, pluginId);
    return {
      schemaName: scope.schemaName,
      query: scope.query,
    };
  }

  private erstelleGrantsScope(params: {
    pluginId: PluginId;
    user: BenutzerKonto;
    activeScope: ActiveScope;
  }): PluginGrantsScope {
    const ownerPrincipal: PrincipalRef =
      params.activeScope.type === 'space'
        ? `space:${params.activeScope.id}`
        : `user:${params.user.uuid}`;

    return {
      grant: (input) =>
        this.repo.speichereResourceGrant({
          pluginId: params.pluginId,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          ownerPrincipal,
          granteePrincipal: input.grantee,
          permission: input.permission ?? 'read',
          grantedBy: params.user.uuid,
          expiresAt: input.expiresAt ?? null,
        }),
      revoke: (input) =>
        this.repo.entferneResourceGrant({
          pluginId: params.pluginId,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          granteePrincipal: input.grantee,
        }),
      listForResource: (resourceType, resourceId) =>
        this.repo.listeGrantsFuerResource(params.pluginId, resourceType, resourceId),
      listAccessibleForCurrentUser: async (resourceType) => {
        const principals = await this.repo.ermittleAktivePrincipalsFuerUser(params.user.uuid);
        return this.repo.listeZugaenglicheGrantsFuerPrincipals({
          pluginId: params.pluginId,
          principals,
          resourceType,
        });
      },
      canCurrentUserAccess: async (resourceType, resourceId, minPermission = 'read') => {
        const principals = await this.repo.ermittleAktivePrincipalsFuerUser(params.user.uuid);
        return this.repo.pruefeGrantZugriffFuerPrincipals({
          pluginId: params.pluginId,
          resourceType,
          resourceId,
          principals,
          minPermission,
        });
      },
    };
  }

  /**
   * Ruft optional `listThemePresets` eines registrierten Plugins mit Permission `theme:presets` ab.
   */
  async listeDynamischePluginThemes(
    pluginId: PluginId,
    timeoutMs: number = THEME_PRESETS_HOOK_TIMEOUT_MS
  ): Promise<PluginThemePreset[] | null> {
    const plugin = this.plugins.get(pluginId);
    if (
      !plugin ||
      !plugin.manifest.permissions.includes('theme:presets') ||
      typeof plugin.listThemePresets !== 'function'
    ) {
      return null;
    }

    const effektiverTimeoutMs = Math.max(50, Math.floor(timeoutMs));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const db = this.erstelleDbScope(pluginId);
      const aufruf = Promise.resolve(
        plugin.listThemePresets({
          pluginId,
          manifest: plugin.manifest,
          db,
        })
      );
      aufruf.catch(() => {});

      const ergebnis = await Promise.race([
        aufruf,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(
              new Error(`Zeitüberschreitung nach ${effektiverTimeoutMs} ms in listThemePresets.`)
            );
          }, effektiverTimeoutMs);
          if (typeof timer === 'object' && 'unref' in timer && typeof timer.unref === 'function') {
            timer.unref();
          }
        }),
      ]);

      if (!Array.isArray(ergebnis)) return null;
      return [...ergebnis];
    } catch (err) {
      console.warn(
        `[SidelineOS-Core] listThemePresets() für Plugin "${pluginId}" fehlgeschlagen – Fallback auf manifest.themes:`,
        err instanceof Error ? err.message : String(err)
      );
      return null;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /**
   * Paralleler Fan-Out für die globale Suche (`⌘K` / `/api/v3/search`):
   * Ruft `searchEntities()` aller aktiven Plugins mit hartem Timeout-Guard (Standard 800 ms)
   * und max. 10 Treffern pro Plugin ab.
   */
  async sucheInPlugins(params: {
    query: string;
    user: BenutzerKonto;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    memberSpaces: readonly MemberSpaceSummary[];
    pluginIds?: readonly PluginId[];
    timeoutMs?: number;
  }): Promise<{
    results: Array<PluginSearchResultItem & { pluginId: PluginId; pluginName: string }>;
    timedOutPlugins: PluginId[];
  }> {
    const query = params.query.trim();
    if (query.length < 2) {
      return { results: [], timedOutPlugins: [] };
    }

    const effektiverTimeoutMs = Math.max(50, Math.floor(params.timeoutMs ?? SEARCH_ENTITIES_HOOK_TIMEOUT_MS));
    const installierte = await this.repo.listeInstalliertePlugins();
    const erlaubteIds = params.pluginIds ? new Set(params.pluginIds) : null;

    const kandidaten = installierte
      .filter((p) => p.enabledGlobally && (!erlaubteIds || erlaubteIds.has(p.pluginId)))
      .map((p) => this.plugins.get(p.pluginId))
      .filter(
        (p): p is SidelineBackendPlugin =>
          Boolean(p) && typeof p?.searchEntities === 'function'
      );

    const results: Array<PluginSearchResultItem & { pluginId: PluginId; pluginName: string }> = [];
    const timedOutPlugins: PluginId[] = [];

    await Promise.all(
      kandidaten.map(async (plugin) => {
        const pluginId = plugin.manifest.id;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let timedOut = false;
        try {
          const grants = plugin.manifest.permissions.includes('grants:manage')
            ? this.erstelleGrantsScope({
                pluginId,
                user: params.user,
                activeScope: params.activeScope,
              })
            : undefined;

          const aufruf = Promise.resolve(
            plugin.searchEntities!(query, {
              pluginId,
              manifest: plugin.manifest,
              db: this.erstelleDbScope(pluginId),
              user: params.user,
              activeScope: params.activeScope,
              space: params.space,
              memberSpaces: params.memberSpaces,
              ...(grants ? { grants } : {}),
            })
          );
          aufruf.catch(() => {});

          const treffer = await Promise.race([
            aufruf,
            new Promise<never>((_resolve, reject) => {
              timer = setTimeout(() => {
                timedOut = true;
                reject(new Error(`searchEntities timeout (${effektiverTimeoutMs} ms)`));
              }, effektiverTimeoutMs);
              if (
                typeof timer === 'object' &&
                'unref' in timer &&
                typeof timer.unref === 'function'
              ) {
                timer.unref();
              }
            }),
          ]);

          if (Array.isArray(treffer)) {
            for (const item of treffer.slice(0, SEARCH_ENTITIES_MAX_ITEMS_PER_PLUGIN)) {
              if (!item || typeof item.id !== 'string' || typeof item.title !== 'string') continue;
              results.push({
                ...item,
                pluginId,
                pluginName: plugin.manifest.name,
              });
            }
          }
        } catch (err) {
          if (timedOut) {
            timedOutPlugins.push(pluginId);
          } else {
            console.warn(
              `[SidelineOS-Core] searchEntities() für Plugin "${pluginId}" fehlgeschlagen:`,
              err instanceof Error ? err.message : String(err)
            );
          }
        } finally {
          if (timer !== undefined) clearTimeout(timer);
        }
      })
    );

    return { results, timedOutPlugins };
  }

  private erstelleEntityHookKontext(params: {
    plugin: SidelineBackendPlugin;
    user: BenutzerKonto;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    effectiveRole: SpaceRolle | null;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
  }): EntityHookKontext {
    const pluginId = params.plugin.manifest.id;
    const grants = params.plugin.manifest.permissions.includes('grants:manage')
      ? this.erstelleGrantsScope({
          pluginId,
          user: params.user,
          activeScope: params.activeScope,
        })
      : undefined;

    return {
      pluginId,
      manifest: params.plugin.manifest,
      db: this.erstelleDbScope(pluginId),
      user: params.user,
      activeScope: params.activeScope,
      space: params.space,
      effectiveRole: params.effectiveRole,
      userTags: [...params.userTags],
      memberSpaces: params.memberSpaces,
      ...(grants ? { grants } : {}),
    };
  }

  /**
   * Paralleler Fan-Out für den globalen Entity-Picker (`/api/v3/entities/pick`):
   * Fragt `listPickableEntities()` (oder als Fallback `searchEntities()`) aller aktiven Plugins
   * mit hartem Timeout-Guard ab.
   */
  async listeWaehlbareEntities(params: {
    query: string;
    entityType?: string;
    requiredDataSchema?: string;
    limit?: number;
    user: BenutzerKonto;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    effectiveRole: SpaceRolle | null;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
    pluginIds?: readonly PluginId[];
    timeoutMs?: number;
  }): Promise<{
    items: Array<PickableEntityItem & { pluginName: string }>;
    timedOutPlugins: PluginId[];
  }> {
    const query = params.query.trim().slice(0, 120);
    const limit = Math.max(1, Math.min(ENTITY_PICK_MAX_ITEMS_PER_PLUGIN, params.limit ?? 20));
    const effektiverTimeoutMs = Math.max(50, Math.floor(params.timeoutMs ?? ENTITY_HOOK_TIMEOUT_MS));
    const installierte = await this.repo.listeInstalliertePlugins();
    const erlaubteIds = params.pluginIds ? new Set(params.pluginIds) : null;
    const entityTypeFilter = params.entityType?.trim() || undefined;
    const schemaFilter = params.requiredDataSchema?.trim() || undefined;

    const kandidaten = installierte
      .filter((p) => p.enabledGlobally && (!erlaubteIds || erlaubteIds.has(p.pluginId)))
      .filter((p) => {
        const defs = p.manifest.entities ?? [];
        if (schemaFilter) {
          return defs.some((d) => d.dataSchemas?.includes(schemaFilter));
        }
        if (entityTypeFilter) {
          if (defs.length === 0) return true;
          return defs.some((d) => d.type === entityTypeFilter && d.kind !== 'preset');
        }
        return true;
      })
      .map((p) => this.plugins.get(p.pluginId))
      .filter(
        (p): p is SidelineBackendPlugin =>
          Boolean(p) &&
          (typeof p?.listPickableEntities === 'function' ||
            typeof p?.searchEntities === 'function')
      );

    const items: Array<PickableEntityItem & { pluginName: string }> = [];
    const timedOutPlugins: PluginId[] = [];

    await Promise.all(
      kandidaten.map(async (plugin) => {
        const pluginId = plugin.manifest.id;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let timedOut = false;

        try {
          const hookCtx = this.erstelleEntityHookKontext({
            plugin,
            user: params.user,
            activeScope: params.activeScope,
            space: params.space,
            effectiveRole: params.effectiveRole,
            userTags: params.userTags,
            memberSpaces: params.memberSpaces,
          });

          const aufruf =
            typeof plugin.listPickableEntities === 'function'
              ? Promise.resolve(
                  plugin.listPickableEntities(
                    {
                      query,
                      ...(entityTypeFilter ? { entityType: entityTypeFilter } : {}),
                      limit,
                    },
                    hookCtx
                  )
                )
              : query.length >= 2 && typeof plugin.searchEntities === 'function'
                ? Promise.resolve(
                    plugin.searchEntities(query, {
                      pluginId,
                      manifest: plugin.manifest,
                      db: hookCtx.db,
                      user: params.user,
                      activeScope: params.activeScope,
                      space: params.space,
                      memberSpaces: params.memberSpaces,
                      ...(hookCtx.grants ? { grants: hookCtx.grants } : {}),
                    })
                  ).then((searchItems) =>
                    (Array.isArray(searchItems) ? searchItems : [])
                      .filter((s) => !entityTypeFilter || s.entityType === entityTypeFilter)
                      .slice(0, limit)
                      .map((s): PickableEntityItem => ({
                        uri:
                          s.entityUri ??
                          formatSidelineUri({
                            pluginSlug: pluginId,
                            entityType: s.entityType,
                            id: s.id,
                          }),
                        pluginId,
                        entityType: s.entityType,
                        id: s.id,
                        kind: 'item',
                        title: s.title,
                        ...(s.subtitle ? { subtitle: s.subtitle } : {}),
                        ...(s.spaceId !== undefined ? { spaceId: s.spaceId } : {}),
                      }))
                  )
                : Promise.resolve<readonly PickableEntityItem[]>([]);

          aufruf.catch(() => {});

          const treffer = await Promise.race([
            aufruf,
            new Promise<never>((_resolve, reject) => {
              timer = setTimeout(() => {
                timedOut = true;
                reject(new Error(`listPickableEntities timeout (${effektiverTimeoutMs} ms)`));
              }, effektiverTimeoutMs);
              if (
                typeof timer === 'object' &&
                'unref' in timer &&
                typeof timer.unref === 'function'
              ) {
                timer.unref();
              }
            }),
          ]);

          if (Array.isArray(treffer)) {
            for (const raw of treffer.slice(0, limit)) {
              if (!raw || typeof raw.uri !== 'string' || typeof raw.title !== 'string') continue;
              const parsed = parseSidelineUri(raw.uri);
              if (!parsed || parsed.pluginSlug !== pluginId) continue;
              if (entityTypeFilter && parsed.entityType !== entityTypeFilter) continue;
              const safeThumb = sanitisiereThumbnailUrl(raw.thumbnailUrl);
              items.push({
                uri: raw.uri.trim(),
                pluginId,
                pluginName: plugin.manifest.name,
                entityType: raw.entityType || parsed.entityType,
                id: raw.id || parsed.id,
                kind: raw.kind === 'preset' ? 'preset' : 'item',
                title: raw.title.trim().slice(0, 200),
                ...(typeof raw.subtitle === 'string' && raw.subtitle.trim()
                  ? { subtitle: raw.subtitle.trim().slice(0, 280) }
                  : {}),
                ...(typeof raw.badge === 'string' && raw.badge.trim()
                  ? { badge: raw.badge.trim().slice(0, 64) }
                  : {}),
                ...(raw.icon ? { icon: raw.icon } : { icon: plugin.manifest.icon }),
                ...(safeThumb ? { thumbnailUrl: safeThumb } : {}),
                ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
                ...(raw.spaceId !== undefined ? { spaceId: raw.spaceId } : {}),
              });
            }
          }
        } catch (err) {
          if (timedOut) {
            timedOutPlugins.push(pluginId);
          } else {
            console.warn(
              `[SidelineOS-Core] listPickableEntities() für Plugin "${pluginId}" fehlgeschlagen:`,
              err instanceof Error ? err.message : String(err)
            );
          }
        } finally {
          if (timer !== undefined) clearTimeout(timer);
        }
      })
    );

    return { items, timedOutPlugins };
  }

  /**
   * Batch-Auflösung beliebiger `sideline://`-URIs (konkrete Entities, dynamische Presets
   * und synthetische Legacy-HomeWidgets) für Web-UI, Mobile-Clients und Offline-Caches.
   */
  async loeseEntitiesAuf(params: {
    requests: ReadonlyArray<{
      uri: string;
      config?: EntityLinkConfig;
      subjectMode?: EntityPresetSubjectMode;
      subjectUserUuid?: string | null;
    }>;
    user: BenutzerKonto;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    effectiveRole: SpaceRolle | null;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
    activePluginIds?: readonly PluginId[];
    timeoutMs?: number;
  }): Promise<{
    entities: Record<string, ResolvedEntitySummary>;
    timedOutPlugins: PluginId[];
  }> {
    const entities: Record<string, ResolvedEntitySummary> = {};
    const timedOutPlugins: PluginId[] = [];
    if (params.requests.length === 0) {
      return { entities, timedOutPlugins };
    }

    const effektiverTimeoutMs = Math.max(50, Math.floor(params.timeoutMs ?? ENTITY_HOOK_TIMEOUT_MS));
    const installierte = await this.repo.listeInstalliertePlugins();
    const installiertMap = new Map(installierte.map((p) => [p.pluginId, p]));
    const erlaubteSet = params.activePluginIds ? new Set(params.activePluginIds) : null;

    const gruppen = new Map<PluginId, ResolveEntityRequestItem[]>();

    for (const req of params.requests) {
      const uri = req.uri.trim();
      const parsed = parseSidelineUri(uri);
      if (!parsed) {
        entities[uri] = {
          uri,
          pluginId: 'core',
          entityType: 'unknown',
          id: uri,
          kind: 'item',
          accessible: false,
          title: 'Ungültige Referenz',
          unavailableReason: 'NOT_FOUND',
        };
        continue;
      }

      const inst = installiertMap.get(parsed.pluginSlug);
      if (
        !inst ||
        !inst.enabledGlobally ||
        (erlaubteSet && !erlaubteSet.has(parsed.pluginSlug))
      ) {
        entities[uri] = {
          uri,
          pluginId: parsed.pluginSlug,
          entityType: parsed.entityType,
          id: parsed.id,
          kind: parsed.entityType === 'preset' || parsed.entityType === 'widget' ? 'preset' : 'item',
          accessible: false,
          title: inst?.manifest.name ?? parsed.pluginSlug,
          subtitle: 'Modul in diesem Bereich nicht aktiv',
          unavailableReason: 'PLUGIN_DISABLED',
        };
        continue;
      }

      // Synthetische Legacy-HomeWidgets direkt aus dem Manifest auflösen
      if (parsed.entityType === 'widget') {
        const widgetDef = (inst.manifest.widgets ?? []).find((w) => w.id === parsed.id);
        if (!widgetDef) {
          entities[uri] = {
            uri,
            pluginId: parsed.pluginSlug,
            entityType: 'widget',
            id: parsed.id,
            kind: 'preset',
            accessible: false,
            title: inst.manifest.name,
            unavailableReason: 'NOT_FOUND',
          };
        } else {
          entities[uri] = {
            uri,
            pluginId: parsed.pluginSlug,
            entityType: 'widget',
            id: parsed.id,
            kind: 'preset',
            accessible: true,
            title: widgetDef.title,
            ...(widgetDef.description ? { subtitle: widgetDef.description } : {}),
            badge: inst.manifest.name,
            icon: inst.manifest.icon,
            ...(widgetDef.routeSegment ? { routeSegment: widgetDef.routeSegment } : {}),
            supportedModes: ['card'],
          };
        }
        continue;
      }

      const list = gruppen.get(parsed.pluginSlug) ?? [];
      list.push({
        uri,
        entityType: parsed.entityType,
        id: parsed.id,
        ...(req.config ? { config: req.config } : {}),
        ...(req.subjectMode ? { subjectMode: req.subjectMode } : {}),
        ...(req.subjectUserUuid !== undefined ? { subjectUserUuid: req.subjectUserUuid } : {}),
      });
      gruppen.set(parsed.pluginSlug, list);
    }

    const bauePresetManifestFallback = (
      inst: { manifest: SidelineBackendPlugin['manifest'] },
      req: ResolveEntityRequestItem
    ): ResolvedEntitySummary | null => {
      if (req.entityType !== 'preset') return null;
      const def = (inst.manifest.entities ?? []).find(
        (e) => e.kind === 'preset' && (e.presetId === req.id || e.type === req.id)
      );
      if (!def) return null;
      return {
        uri: req.uri,
        pluginId: inst.manifest.id,
        entityType: 'preset',
        id: req.id,
        kind: 'preset',
        accessible: true,
        title: def.label,
        ...(def.description ? { subtitle: def.description } : {}),
        badge: inst.manifest.name,
        icon: def.icon ?? inst.manifest.icon,
        supportedModes: def.modes ?? ['card'],
      };
    };

    await Promise.all(
      Array.from(gruppen.entries()).map(async ([pluginId, reqList]) => {
        const inst = installiertMap.get(pluginId)!;
        const plugin = this.plugins.get(pluginId);

        if (!plugin || typeof plugin.resolveEntities !== 'function') {
          for (const req of reqList) {
            const presetFallback = bauePresetManifestFallback(inst, req);
            entities[req.uri] = presetFallback ?? {
              uri: req.uri,
              pluginId,
              entityType: req.entityType,
              id: req.id,
              kind: req.entityType === 'preset' ? 'preset' : 'item',
              accessible: true,
              title: `${inst.manifest.name} · ${req.entityType}`,
              badge: inst.manifest.name,
              icon: inst.manifest.icon,
              supportedModes: ['chip', 'card'],
            };
          }
          return;
        }

        let timer: ReturnType<typeof setTimeout> | undefined;
        let timedOut = false;

        try {
          const hookCtx = this.erstelleEntityHookKontext({
            plugin,
            user: params.user,
            activeScope: params.activeScope,
            space: params.space,
            effectiveRole: params.effectiveRole,
            userTags: params.userTags,
            memberSpaces: params.memberSpaces,
          });

          const aufruf = Promise.resolve(
            plugin.resolveEntities({ requests: reqList }, hookCtx)
          );
          aufruf.catch(() => {});

          const resolvedList = await Promise.race([
            aufruf,
            new Promise<never>((_resolve, reject) => {
              timer = setTimeout(() => {
                timedOut = true;
                reject(new Error(`resolveEntities timeout (${effektiverTimeoutMs} ms)`));
              }, effektiverTimeoutMs);
              if (
                typeof timer === 'object' &&
                'unref' in timer &&
                typeof timer.unref === 'function'
              ) {
                timer.unref();
              }
            }),
          ]);

          const ergebnisMap = new Map<string, ResolvedEntitySummary>();
          if (Array.isArray(resolvedList)) {
            for (const item of resolvedList) {
              if (!item || typeof item.uri !== 'string') continue;
              const safeThumb = sanitisiereThumbnailUrl(item.thumbnailUrl);
              const safeModes = Array.isArray(item.supportedModes)
                ? (item.supportedModes as unknown[]).filter((m): m is EntityDisplayMode =>
                    ERLAUBTE_ENTITY_MODES.includes(m as EntityDisplayMode)
                  )
                : undefined;
              const safeSummaryFields = Array.isArray(item.summaryFields)
                ? (item.summaryFields as unknown[])
                    .filter(
                      (f): f is { label: string; value: string } =>
                        Boolean(f) &&
                        typeof f === 'object' &&
                        typeof (f as { label?: unknown }).label === 'string' &&
                        typeof (f as { value?: unknown }).value === 'string'
                    )
                    .slice(0, 6)
                    .map((f: { label: string; value: string }) => ({
                      label: f.label.trim().slice(0, 64),
                      value: f.value.trim().slice(0, 120),
                    }))
                : undefined;

              ergebnisMap.set(item.uri.trim(), {
                uri: item.uri.trim(),
                pluginId,
                entityType: item.entityType || 'item',
                id: item.id || '',
                kind: item.kind === 'preset' ? 'preset' : 'item',
                accessible: Boolean(item.accessible),
                title:
                  typeof item.title === 'string' && item.title.trim()
                    ? item.title.trim().slice(0, 200)
                    : inst.manifest.name,
                ...(typeof item.subtitle === 'string' && item.subtitle.trim()
                  ? { subtitle: item.subtitle.trim().slice(0, 280) }
                  : {}),
                ...(typeof item.badge === 'string' && item.badge.trim()
                  ? { badge: item.badge.trim().slice(0, 64) }
                  : {}),
                ...(item.icon ? { icon: item.icon } : { icon: inst.manifest.icon }),
                ...(typeof item.accentColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(item.accentColor.trim())
                  ? { accentColor: item.accentColor.trim() }
                  : {}),
                ...(safeThumb ? { thumbnailUrl: safeThumb } : {}),
                ...(safeSummaryFields && safeSummaryFields.length > 0
                  ? { summaryFields: safeSummaryFields }
                  : {}),
                ...(typeof item.routeSegment === 'string' && item.routeSegment.trim()
                  ? { routeSegment: item.routeSegment.trim().slice(0, 300) }
                  : {}),
                ...(safeModes && safeModes.length > 0 ? { supportedModes: safeModes } : {}),
                ...(typeof item.updatedAt === 'string' ? { updatedAt: item.updatedAt } : {}),
                ...(item.unavailableReason ? { unavailableReason: item.unavailableReason } : {}),
              });
            }
          }

          for (const req of reqList) {
            const gefunden = ergebnisMap.get(req.uri);
            if (gefunden) {
              entities[req.uri] = gefunden;
            } else {
              const presetFallback = bauePresetManifestFallback(inst, req);
              entities[req.uri] = presetFallback ?? {
                uri: req.uri,
                pluginId,
                entityType: req.entityType,
                id: req.id,
                kind: req.entityType === 'preset' ? 'preset' : 'item',
                accessible: false,
                title: 'Inhalt nicht gefunden',
                unavailableReason: 'NOT_FOUND',
              };
            }
          }
        } catch (err) {
          if (timedOut) {
            timedOutPlugins.push(pluginId);
          } else {
            console.warn(
              `[SidelineOS-Core] resolveEntities() für Plugin "${pluginId}" fehlgeschlagen:`,
              err instanceof Error ? err.message : String(err)
            );
          }
          for (const req of reqList) {
            entities[req.uri] = {
              uri: req.uri,
              pluginId,
              entityType: req.entityType,
              id: req.id,
              kind: req.entityType === 'preset' ? 'preset' : 'item',
              accessible: false,
              title: inst.manifest.name,
              subtitle: timedOut ? 'Zeitüberschreitung beim Laden' : 'Derzeit nicht erreichbar',
              unavailableReason: timedOut ? 'TIMEOUT' : 'NOT_FOUND',
            };
          }
        } finally {
          if (timer !== undefined) clearTimeout(timer);
        }
      })
    );

    return { entities, timedOutPlugins };
  }

  /**
   * Generischer Daten-Export (`exportEntityData`) für Analyse-/Stats-Plugins über typisierte `dataSchemas`.
   */
  async exportiereEntityDaten(params: {
    uri: string;
    schema: string;
    user: BenutzerKonto;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    effectiveRole: SpaceRolle | null;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
    activePluginIds?: readonly PluginId[];
    timeoutMs?: number;
  }): Promise<{ uri: string; schema: string; pluginId: PluginId; data: unknown }> {
    const uri = params.uri.trim();
    const schema = params.schema.trim();
    const parsed = parseSidelineUri(uri);
    if (!parsed) {
      throw erstelleStatusFehler(400, 'Ungültige Entity-URI.');
    }
    if (!schema || schema.length > 120) {
      throw erstelleStatusFehler(400, 'Ungültige dataSchema-Angabe.');
    }

    const inst = await this.repo.findePlugin(parsed.pluginSlug);
    if (
      !inst ||
      !inst.enabledGlobally ||
      (params.activePluginIds && !params.activePluginIds.includes(parsed.pluginSlug))
    ) {
      throw erstelleStatusFehler(404, 'Ziel-Modul ist in diesem Bereich nicht aktiv.');
    }

    if (!inst.manifest.permissions.includes('entities:data-export')) {
      throw erstelleStatusFehler(
        403,
        'Ziel-Modul deklariert keine Berechtigung "entities:data-export".'
      );
    }

    const passendeDef = (inst.manifest.entities ?? []).find((e) => {
      const matchType =
        parsed.entityType === 'preset'
          ? e.kind === 'preset' && (e.presetId === parsed.id || e.type === parsed.id)
          : e.type === parsed.entityType;
      return matchType && Boolean(e.dataSchemas?.includes(schema));
    });
    if (!passendeDef) {
      throw erstelleStatusFehler(
        400,
        `Schema "${schema}" wird für diesen Entitätstyp nicht unterstützt.`
      );
    }

    const plugin = this.plugins.get(parsed.pluginSlug);
    if (!plugin || typeof plugin.exportEntityData !== 'function') {
      throw erstelleStatusFehler(501, 'Ziel-Modul stellt keinen Daten-Export bereit.');
    }

    const effektiverTimeoutMs = Math.max(50, Math.floor(params.timeoutMs ?? ENTITY_HOOK_TIMEOUT_MS));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const hookCtx = this.erstelleEntityHookKontext({
        plugin,
        user: params.user,
        activeScope: params.activeScope,
        space: params.space,
        effectiveRole: params.effectiveRole,
        userTags: params.userTags,
        memberSpaces: params.memberSpaces,
      });

      const aufruf = Promise.resolve(
        plugin.exportEntityData(
          {
            uri,
            entityType: parsed.entityType,
            id: parsed.id,
            schema,
          },
          hookCtx
        )
      );
      aufruf.catch(() => {});

      const data = await Promise.race([
        aufruf,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(erstelleStatusFehler(504, `Daten-Export überschritt ${effektiverTimeoutMs} ms.`));
          }, effektiverTimeoutMs);
          if (
            typeof timer === 'object' &&
            'unref' in timer &&
            typeof timer.unref === 'function'
          ) {
            timer.unref();
          }
        }),
      ]);

      return { uri, schema, pluginId: parsed.pluginSlug, data };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  erstelleKontext(params: {
    plugin: SidelineBackendPlugin;
    approvedCapabilities: PrivilegiertePluginPermission[];
    user: BenutzerKonto;
    activeScope?: ActiveScope;
    space: SpaceKontext | null;
    spaceBreadcrumbs?: SpaceBreadcrumbEintrag[];
    effectiveRole: SpaceRolle | null;
    userTags?: string[];
    memberSpaces?: MemberSpaceSummary[];
  }): PluginBackendKontext {
    const permissions = new Set<PluginPermission>(params.plugin.manifest.permissions);
    const approved = new Set<PrivilegiertePluginPermission>(params.approvedCapabilities);

    const hasApproved = (cap: PrivilegiertePluginPermission): boolean =>
      permissions.has(cap) && approved.has(cap);

    const activeScope: ActiveScope =
      params.activeScope ??
      (params.space
        ? { type: 'space', id: params.space.id }
        : { type: 'user', id: params.user.uuid });

    const storage =
      activeScope.type === 'user' && permissions.has('storage:user-rw')
        ? this.storageBroker.erstelleUserPluginScope({
            user: params.user,
            manifest: params.plugin.manifest,
          })
        : params.space && permissions.has('storage:space-rw')
          ? this.storageBroker.erstelleSpacePluginScope({
              space: params.space,
              manifest: params.plugin.manifest,
              user: params.user,
              effectiveRole: params.effectiveRole,
            })
          : undefined;

    const notifications =
      this.notificationBridge && permissions.has('notifications:send')
        ? {
            send: (payload: NotificationPayload) =>
              this.notificationBridge!.dispatch({
                sourcePluginId: params.plugin.manifest.id,
                spaceId: params.space?.id,
                payload,
              }),
            listChannels: () =>
              this.notificationBridge!.listeKanaele({
                spaceId: params.space?.id,
              }),
          }
        : undefined;

    const grants = permissions.has('grants:manage')
      ? this.erstelleGrantsScope({
          pluginId: params.plugin.manifest.id,
          user: params.user,
          activeScope,
        })
      : undefined;

    const metrics: PluginMetricsScope | undefined =
      this.analyticsService && permissions.has('metrics:emit')
        ? {
            increment: async (metricKey: string, amount?: number) => {
              const scopeKey =
                activeScope.type === 'space' ? `space:${activeScope.id}` : 'global';
              await this.analyticsService!.incrementMetric({
                pluginId: params.plugin.manifest.id,
                scopeKey,
                metricKey,
                actorUserUuid: params.user.uuid,
                amount,
              });
            },
          }
        : undefined;

    const selfServiceStorage = this.erstelleSelfServiceStorageScope({
      user: params.user,
      activeScope,
      space: params.space,
      effectiveRole: params.effectiveRole,
      hasApproved,
    });

    const coreAdmin = this.erstelleCoreAdminScope({
      user: params.user,
      space: params.space,
      effectiveRole: params.effectiveRole,
      hasApproved,
    });

    const isReadOnly =
      params.space?.status === 'ARCHIVED' || params.space?.status === 'LOCKED';
    const lockInfo =
      params.space?.status === 'LOCKED' && params.space.lockOwnerNode
        ? {
            ownerNode: params.space.lockOwnerNode,
            expiresAt: params.space.lockExpiresAt ?? null,
          }
        : null;

    return {
      pluginId: params.plugin.manifest.id,
      manifest: params.plugin.manifest,
      db: this.erstelleDbScope(params.plugin.manifest.id),
      ...(storage ? { storage } : {}),
      ...(selfServiceStorage ? { selfServiceStorage } : {}),
      ...(notifications ? { notifications } : {}),
      ...(grants ? { grants } : {}),
      ...(metrics ? { metrics } : {}),
      ...(Object.keys(coreAdmin).length > 0 ? { coreAdmin } : {}),
      user: params.user,
      locale: params.user.preferredLocale ?? 'de',
      activeScope,
      space: params.space,
      spaceBreadcrumbs: [...(params.spaceBreadcrumbs ?? [])],
      effectiveRole: params.effectiveRole,
      isReadOnly,
      lockInfo,
      userTags: [...(params.userTags ?? [])],
      memberSpaces: [...(params.memberSpaces ?? [])],
      hasPermission(permission: PluginPermission): boolean {
        return permissions.has(permission);
      },
      hasApprovedCapability: hasApproved,
    };
  }

  private erstelleSelfServiceStorageScope(params: {
    user: BenutzerKonto;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    effectiveRole: SpaceRolle | null;
    hasApproved: (cap: PrivilegiertePluginPermission) => boolean;
  }): PluginSelfServiceStorageScope | undefined {
    if (!params.hasApproved('storage:provider')) return undefined;

    if (params.activeScope.type === 'user' && params.activeScope.id === params.user.uuid) {
      const ownerScope = `user:${params.user.uuid}` as const;
      return {
        ownerScope,
        getOwnStorageStatus: async () => {
          const aktuell = await this.repo.findeBenutzerNachUuid(params.user.uuid);
          const speicher = aktuell?.konto.speicher;
          if (!speicher) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            speicher.nodeId,
            ownerScope
          );
          return { ...speicher, istByoNode };
        },
        assignOwnNode: async (nodeId: string) => {
          await this.storageBroker.pruefeSelfServiceNodeZuweisung({
            nodeId,
            erlaubterOwnerScope: ownerScope,
          });
          const aktualisiert = await this.repo.setzeUserStorageNode(params.user.uuid, nodeId);
          if (!aktualisiert) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            aktualisiert.nodeId,
            ownerScope
          );
          return { ...aktualisiert, istByoNode };
        },
      };
    }

    if (
      params.activeScope.type === 'space' &&
      params.space &&
      (params.effectiveRole === 'SPACE_ADMIN' || params.user.istSysadmin)
    ) {
      const spaceId = params.space.id;
      const ownerScope = `space:${spaceId}` as const;
      return {
        ownerScope,
        getOwnStorageStatus: async () => {
          const aktuell = await this.repo.findeSpaceNachId(spaceId);
          if (!aktuell) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            aktuell.speicher.nodeId,
            ownerScope
          );
          return { ...aktuell.speicher, istByoNode };
        },
        assignOwnNode: async (nodeId: string) => {
          await this.storageBroker.pruefeSelfServiceNodeZuweisung({
            nodeId,
            erlaubterOwnerScope: ownerScope,
          });
          const aktualisiert = await this.repo.setzeSpaceStorageNode(spaceId, nodeId);
          if (!aktualisiert) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            aktualisiert.nodeId,
            ownerScope
          );
          return { ...aktualisiert, istByoNode };
        },
      };
    }

    return undefined;
  }

  private erstelleCoreAdminScope(params: {
    user: BenutzerKonto;
    space: SpaceKontext | null;
    effectiveRole: SpaceRolle | null;
    hasApproved: (cap: PrivilegiertePluginPermission) => boolean;
  }): PluginCoreAdminScope {
    const scope: PluginCoreAdminScope = {};
    const istSysadmin = params.user.istSysadmin;
    const istAktuellerSpaceAdmin = params.effectiveRole === 'SPACE_ADMIN';

    const pruefeSpaceAdminRecht = async (spaceId: string): Promise<boolean> => {
      if (istSysadmin) return true;
      const ber = await this.repo.ermittleEffektiveSpaceBerechtigung(params.user.uuid, spaceId);
      return ber?.effektiveRolle === 'SPACE_ADMIN';
    };

    if (params.hasApproved('core:org-manage') && (istSysadmin || istAktuellerSpaceAdmin)) {
      scope.org = {
        listSpaces: async (opt) => {
          if (istSysadmin) {
            return this.repo.listeSpaces(opt);
          }
          const alle = await this.repo.listeSpaces(opt);
          const benutzerSpaces = await this.repo.ladeBenutzerSpaces(params.user.uuid);
          const erreichbar = new Set(benutzerSpaces.spaces.map((s) => s.id));
          return alle.filter((s) => erreichbar.has(s.id));
        },
        getSpace: async (spaceId) => {
          const ziel = await this.repo.findeSpaceNachId(spaceId);
          if (!ziel) return null;
          if (!istSysadmin) {
            const ber = await this.repo.ermittleEffektiveSpaceBerechtigung(
              params.user.uuid,
              spaceId
            );
            if (!ber?.effektiveRolle) {
              throw erstelleStatusFehler(403, 'Kein Zugriff auf diesen Space.');
            }
          }
          return ziel;
        },
        getSpaceBreadcrumbs: async (spaceId) => {
          if (!istSysadmin) {
            const ber = await this.repo.ermittleEffektiveSpaceBerechtigung(
              params.user.uuid,
              spaceId
            );
            if (!ber?.effektiveRolle) {
              throw erstelleStatusFehler(403, 'Kein Zugriff auf diesen Space.');
            }
          }
          return this.repo.holeSpaceBreadcrumbs(spaceId);
        },
        createSpace: async (input) => {
          if (input.parentSpaceId) {
            const darf = await pruefeSpaceAdminRecht(input.parentSpaceId);
            if (!darf) {
              throw erstelleStatusFehler(
                403,
                'Nur Space-Admins des übergeordneten Spaces dürfen Unter-Spaces anlegen.'
              );
            }
          }
          const erstellt = await this.repo.erstelleSpace(input);
          if (!istSysadmin || input.parentSpaceId) {
            await this.repo.speichereSpaceMitgliedschaft({
              userUuid: params.user.uuid,
              spaceId: erstellt.id,
              rolle: 'SPACE_ADMIN',
              status: 'ACTIVE',
            });
          }
          return erstellt;
        },
        updateSpace: async (spaceId, patch) => {
          if (!(await pruefeSpaceAdminRecht(spaceId))) {
            throw erstelleStatusFehler(403, 'Keine Berechtigung zur Bearbeitung dieses Spaces.');
          }
          const aktuell = await this.repo.findeSpaceNachId(spaceId);
          if (!aktuell) return null;
          if (aktuell.status === 'LOCKED') {
            throw erstelleStatusFehler(
              423,
              'Dieser Space ist derzeit gesperrt (Checkout-Lock).',
              'SPACE_LOCKED'
            );
          }
          return this.repo.aktualisiereSpace(spaceId, patch);
        },
        setSpaceStatus: async (spaceId, status) => {
          if (!(await pruefeSpaceAdminRecht(spaceId))) {
            throw erstelleStatusFehler(
              403,
              'Nur Space-Admins dürfen diesen Space archivieren oder reaktivieren.'
            );
          }
          const aktuell = await this.repo.findeSpaceNachId(spaceId);
          if (!aktuell) return null;
          if (aktuell.status === 'LOCKED') {
            throw erstelleStatusFehler(
              423,
              'Ein gesperrter Space muss zuerst entsperrt werden.',
              'SPACE_LOCKED'
            );
          }
          return this.repo.setzeSpaceStatus(spaceId, status);
        },
        listSpaceMembers: async (spaceId) => {
          if (!(await pruefeSpaceAdminRecht(spaceId))) {
            throw erstelleStatusFehler(403, 'Keine Berechtigung für die Space-Mitgliederliste.');
          }
          return this.repo.listeSpaceMitglieder(spaceId);
        },
        upsertSpaceMembership: async (input) => {
          if (!(await pruefeSpaceAdminRecht(input.spaceId))) {
            throw erstelleStatusFehler(
              403,
              'Nur Space-Admins dürfen Mitgliedschaften dieses Spaces ändern.'
            );
          }
          const space = await this.repo.findeSpaceNachId(input.spaceId);
          if (!space) throw erstelleStatusFehler(404, 'Space nicht gefunden.');
          if (space.status === 'ARCHIVED') {
            throw erstelleStatusFehler(
              409,
              'Archivierte Spaces sind schreibgeschützt.',
              'SPACE_ARCHIVED'
            );
          }
          if (space.status === 'LOCKED') {
            throw erstelleStatusFehler(
              423,
              'Dieser Space ist derzeit gesperrt (Checkout-Lock).',
              'SPACE_LOCKED'
            );
          }

          const zielStatus = input.status ?? 'ACTIVE';
          if (!istSysadmin && (input.rolle !== 'SPACE_ADMIN' || zielStatus !== 'ACTIVE')) {
            const aktuell = await this.repo.findeSpaceMitgliedschaft(input.userUuid, input.spaceId);
            if (aktuell?.rolle === 'SPACE_ADMIN' && aktuell.status === 'ACTIVE') {
              const mitglieder = await this.repo.listeSpaceMitglieder(input.spaceId);
              const andereAktiveAdmins = mitglieder.filter(
                (m) =>
                  m.userUuid !== input.userUuid &&
                  m.rolle === 'SPACE_ADMIN' &&
                  m.status === 'ACTIVE'
              );
              if (andereAktiveAdmins.length === 0) {
                throw erstelleStatusFehler(
                  409,
                  'Der letzte aktive Space-Admin darf nicht herabgestuft oder gesperrt werden.'
                );
              }
            }
          }
          return this.repo.speichereSpaceMitgliedschaft(input);
        },
        removeSpaceMembership: async (spaceId, userUuid) => {
          if (!(await pruefeSpaceAdminRecht(spaceId))) {
            throw erstelleStatusFehler(
              403,
              'Nur Space-Admins dürfen Mitglieder aus diesem Space entfernen.'
            );
          }
          const space = await this.repo.findeSpaceNachId(spaceId);
          if (!space) return false;
          if (space.status === 'ARCHIVED') {
            throw erstelleStatusFehler(
              409,
              'Dieser Space ist archiviert. Mitgliedschaften können im Lesemodus nicht entfernt werden.',
              'SPACE_ARCHIVED'
            );
          }
          if (space.status === 'LOCKED') {
            throw erstelleStatusFehler(
              423,
              'Dieser Space ist derzeit gesperrt (Checkout-Lock).',
              'SPACE_LOCKED'
            );
          }
          if (!istSysadmin) {
            const aktuell = await this.repo.findeSpaceMitgliedschaft(userUuid, spaceId);
            if (aktuell?.rolle === 'SPACE_ADMIN' && aktuell.status === 'ACTIVE') {
              const mitglieder = await this.repo.listeSpaceMitglieder(spaceId);
              const andereAktiveAdmins = mitglieder.filter(
                (m) =>
                  m.userUuid !== userUuid &&
                  m.rolle === 'SPACE_ADMIN' &&
                  m.status === 'ACTIVE'
              );
              if (andereAktiveAdmins.length === 0) {
                throw erstelleStatusFehler(
                  409,
                  'Der letzte aktive Space-Admin kann nicht aus diesem Space entfernt werden.'
                );
              }
            }
          }
          return this.repo.entferneSpaceMitgliedschaft(spaceId, userUuid, {
            cascadeDescendants: true,
          });
        },
        createInvitation: async (input) => {
          if (!(await pruefeSpaceAdminRecht(input.spaceId))) {
            throw erstelleStatusFehler(
              403,
              'Einladungen dürfen nur für Spaces mit Space-Admin-Berechtigung erstellt werden.'
            );
          }
          return this.repo.erstelleEinladung(input);
        },
        listInvitations: async (spaceId) => {
          if (!(await pruefeSpaceAdminRecht(spaceId))) {
            throw erstelleStatusFehler(403, 'Kein Zugriff auf Einladungen dieses Spaces.');
          }
          return this.repo.listeEinladungenNachSpace(spaceId);
        },
        revokeInvitation: (invitationId) => this.repo.deaktiviereEinladung(invitationId),
        listAvailableModules: async () =>
          (await this.repo.listeInstalliertePlugins())
            .filter((p) => p.enabledGlobally && p.manifest.navigation.surface === 'app')
            .map((p) => ({
              pluginId: p.pluginId,
              version: p.version,
              manifest: p.manifest,
            })),
        listScopeModules: async (scopeTyp, scopeId) => {
          if (scopeTyp !== 'space') {
            throw erstelleStatusFehler(400, 'Ungültiger Scope-Typ (erlaubt: "space").');
          }
          if (!istSysadmin) {
            const ber = await this.repo.ermittleEffektiveSpaceBerechtigung(
              params.user.uuid,
              scopeId
            );
            if (!ber?.effektiveRolle) {
              throw erstelleStatusFehler(403, 'Kein Zugriff auf Module dieses Spaces.');
            }
          }
          return this.repo.listeAktiveScopeModule('space', scopeId);
        },
        setScopeModuleEnabled: async (scopeTyp, scopeId, pluginId, enabled) => {
          if (scopeTyp !== 'space') {
            throw erstelleStatusFehler(400, 'Ungültiger Scope-Typ (erlaubt: "space").');
          }
          if (!(await pruefeSpaceAdminRecht(scopeId))) {
            throw erstelleStatusFehler(
              403,
              'Nur Space-Admins dürfen Module für diesen Space freischalten.'
            );
          }
          const plugin = await this.repo.findePlugin(pluginId);
          if (!plugin || !plugin.enabledGlobally) {
            throw erstelleStatusFehler(
              400,
              `Modul "${pluginId}" ist nicht installiert oder global deaktiviert.`
            );
          }
          if (plugin.manifest.navigation.surface !== 'app') {
            throw erstelleStatusFehler(
              403,
              'Nur Fachmodule (surface: "app") können pro Space geschaltet werden.'
            );
          }
          if (!plugin.manifest.navigation.scopes.includes('space')) {
            throw erstelleStatusFehler(
              400,
              `Modul "${pluginId}" unterstützt den Scope "space" nicht.`
            );
          }
          await this.repo.setzeScopeModulAktiv('space', scopeId, pluginId, Boolean(enabled));
        },
      };
    }

    if (params.hasApproved('core:users-manage') && istSysadmin) {
      scope.users = {
        listUsers: () => this.repo.listeBenutzer(),
        findUser: async (uuid) => (await this.repo.findeBenutzerNachUuid(uuid))?.konto ?? null,
        createUser: (input) =>
          this.repo.erstelleBenutzer(
            {
              benutzername: input.benutzername,
              vollerName: input.vollerName,
              email: input.email,
              istSysadmin: input.istSysadmin,
              metadata: input.metadata,
            },
            hashPasswort(input.passwort)
          ),
        updateUser: async (uuid, patch) => {
          const ziel = await this.repo.findeBenutzerNachUuid(uuid);
          if (!ziel) return null;
          if (
            ziel.konto.istSysadmin &&
            ((patch.accountStatus && patch.accountStatus !== 'ACTIVE') ||
              patch.istSysadmin === false)
          ) {
            const alle = await this.repo.listeBenutzer();
            const andereAktiveAdmins = alle.filter(
              (u) => u.uuid !== uuid && u.istSysadmin && (u.accountStatus ?? 'ACTIVE') === 'ACTIVE'
            );
            if (andereAktiveAdmins.length === 0) {
              throw erstelleStatusFehler(
                409,
                'Der letzte aktive Sysadmin darf nicht gesperrt oder herabgestuft werden.'
              );
            }
          }
          return this.repo.aktualisiereBenutzer(uuid, patch);
        },
        createPasswordResetToken: async (uuid, expiresInHours = 24) => {
          const ziel = await this.repo.findeBenutzerNachUuid(uuid);
          if (!ziel) throw erstelleStatusFehler(404, 'Benutzer nicht gefunden.');
          const stunden = Math.max(1, Math.min(168, Math.floor(expiresInHours)));
          const token = crypto.randomBytes(24).toString('base64url');
          const gueltigBis = new Date(Date.now() + stunden * 3600 * 1000).toISOString();
          await this.repo.setzePasswortResetToken(uuid, hashEinladungsToken(token), gueltigBis);
          return { token, gueltigBis };
        },
        deleteUser: async (uuid) => {
          if (uuid === params.user.uuid) {
            throw erstelleStatusFehler(
              409,
              'Das eigene aktive Sysadmin-Konto kann nicht gelöscht werden.'
            );
          }
          const ziel = await this.repo.findeBenutzerNachUuid(uuid);
          if (!ziel) return false;
          if (ziel.konto.istSysadmin) {
            const alle = await this.repo.listeBenutzer();
            const andereAktiveAdmins = alle.filter(
              (u) => u.uuid !== uuid && u.istSysadmin && (u.accountStatus ?? 'ACTIVE') === 'ACTIVE'
            );
            if (andereAktiveAdmins.length === 0) {
              throw erstelleStatusFehler(
                409,
                'Der letzte aktive Sysadmin darf nicht gelöscht werden.'
              );
            }
          }
          await this.repo.loescheBenutzerDsgvo(uuid);
          return true;
        },
        getRegistrationMode: () => this.repo.holeRegistrierungsModus(),
        setRegistrationMode: (mode) => this.repo.speichereRegistrierungsModus(mode),
      };
    }

    if (params.hasApproved('core:plugins-manage') && istSysadmin) {
      scope.plugins = {
        listInstalled: async () =>
          (await this.repo.listeInstalliertePlugins()).map((p) => ({
            pluginId: p.pluginId,
            version: p.version,
            previousVersion: p.previousVersion,
            enabledGlobally: p.enabledGlobally,
            approvedCapabilities: p.approvedCapabilities,
            pendingCapabilities: p.pendingCapabilities,
            manifest: p.manifest,
            lastError: p.lastError,
          })),
        setEnabledGlobally: async (pluginId, enabled) => {
          const upd = await this.repo.aktualisierePluginStatus(pluginId, {
            enabledGlobally: enabled,
            ...(enabled ? { lastError: null } : {}),
          });
          if (!upd) return false;

          if (enabled) {
            if (this.runtimeLoader) {
              try {
                await this.runtimeLoader.ladeBackendPlugin(pluginId, upd.activeInstallDir);
              } catch (loadErr) {
                const msg = loadErr instanceof Error ? loadErr.message : String(loadErr);
                await this.repo.aktualisierePluginStatus(pluginId, { lastError: msg });
                throw erstelleStatusFehler(
                  500,
                  `Plugin-Backend konnte nicht geladen werden: ${msg}`
                );
              }
            }
          } else if (this.runtimeLoader) {
            this.runtimeLoader.entladeBackendPlugin(pluginId);
          } else {
            this.entferneBackendPlugin(pluginId);
          }

          return true;
        },
        setScopeModuleEnabled: (scopeTyp, scopeId, pluginId, enabled) =>
          this.repo.setzeScopeModulAktiv(scopeTyp, scopeId, pluginId, enabled),
        listScopeModules: (scopeTyp, scopeId) =>
          this.repo.listeAktiveScopeModule(scopeTyp, scopeId),
        installArchiveBuffer: async (archiveBuffer, sourceLabel) => {
          if (!this.archiveInstaller) throw new Error('Archiv-Installer nicht initialisiert.');
          const res = await this.archiveInstaller.installiereAusBuffer({
            archiveBuffer: Buffer.from(archiveBuffer),
            sourceUrl: sourceLabel ?? null,
          });
          return { pluginId: res.pluginId, version: res.version };
        },
        installArchiveUrl: async (archiveUrl) => {
          if (!this.archiveInstaller) throw new Error('Archiv-Installer nicht initialisiert.');
          const res = await this.archiveInstaller.installiereAusUrl(archiveUrl);
          return { pluginId: res.pluginId, version: res.version };
        },
        upgradePlugin: async (pluginId, source) => {
          if (!this.archiveInstaller) throw new Error('Archiv-Installer nicht initialisiert.');
          return this.archiveInstaller.upgradePlugin(pluginId, source);
        },
        rollbackPlugin: async (pluginId) => {
          if (!this.archiveInstaller) throw new Error('Archiv-Installer nicht initialisiert.');
          return this.archiveInstaller.rollbackPlugin(pluginId);
        },
        uninstall: async (pluginId) => {
          if (!this.archiveInstaller) throw new Error('Archiv-Installer nicht initialisiert.');
          return this.archiveInstaller.deinstallierePlugin(pluginId);
        },
      };
    }

    if (params.hasApproved('core:storage-quota-manage')) {
      scope.storageQuota = {
        getSpaceStorage: async (spaceId) => {
          if (!(await pruefeSpaceAdminRecht(spaceId))) {
            throw erstelleStatusFehler(403, 'Kein Zugriff auf Speicherdaten dieses Spaces.');
          }
          const speicher = (await this.repo.findeSpaceNachId(spaceId))?.speicher;
          if (!speicher) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            speicher.nodeId,
            `space:${spaceId}`
          );
          return { ...speicher, istByoNode };
        },
        setSpaceQuota: async (spaceId, q) => {
          const ziel = await this.repo.findeSpaceNachId(spaceId);
          if (!ziel) return null;
          if (ziel.parentSpaceId) {
            if (!(await pruefeSpaceAdminRecht(ziel.parentSpaceId))) {
              throw erstelleStatusFehler(
                403,
                'Nur Sysadmins oder Admins des übergeordneten Spaces dürfen Unterkontingente ändern.'
              );
            }
          } else if (!istSysadmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins dürfen Root-Space-Speicherquoten ändern.'
            );
          }
          return this.repo.setzeSpaceSpeicherQuota(spaceId, q);
        },
        reconcileSpaceUsage: async (spaceId, exactUsedBytes) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins/Storage-Provider dürfen den Speicherverbrauch abgleichen.'
            );
          }
          return this.repo.setzeExaktenSpaceSpeicherVerbrauch(spaceId, exactUsedBytes);
        },
        listChildSpaceStorages: async (parentSpaceId) => {
          if (!(await pruefeSpaceAdminRecht(parentSpaceId))) {
            throw erstelleStatusFehler(
              403,
              'Keine Berechtigung für die Unter-Space-Speicherübersicht.'
            );
          }
          const kinder = await this.repo.listeKindSpaces(parentSpaceId, { includeArchived: true });
          return kinder.map((s) => ({
            spaceId: s.id,
            parentSpaceId: s.parentSpaceId,
            rootSpaceId: s.rootSpaceId,
            depth: s.depth,
            slug: s.slug,
            name: s.name,
            kind: s.kind,
            status: s.status,
            storageMode: s.storageMode,
            speicher: s.speicher,
          }));
        },
        getDefaultQuota: () => this.repo.holeStandardSpeicherQuota(),
        setDefaultQuota: async (defaultCfg) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins dürfen die globale Standard-Speicherquota ändern.'
            );
          }
          return this.repo.speichereStandardSpeicherQuota(defaultCfg);
        },
        listUserStorages: async () => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins/Storage-Plugins dürfen die Benutzer-Speicherübersicht lesen.'
            );
          }
          const benutzer = await this.repo.listeBenutzer();
          return benutzer.map((u) => ({
            uuid: u.uuid,
            benutzername: u.benutzername,
            vollerName: u.vollerName,
            speicher: u.speicher ?? {
              nodeId: 'default',
              quotaBytes: 0,
              usedBytes: 0,
              softLimitPercent: 90,
              auslastungProzent: 100,
              softLimitErreicht: true,
              hardLimitErreicht: true,
            },
          }));
        },
        getUserStorage: async (userUuid) => {
          if (!istSysadmin && params.user.uuid !== userUuid) {
            throw erstelleStatusFehler(403, 'Kein Zugriff auf fremde Benutzer-Speicherdaten.');
          }
          const speicher = (await this.repo.findeBenutzerNachUuid(userUuid))?.konto.speicher;
          if (!speicher) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            speicher.nodeId,
            `user:${userUuid}`
          );
          return { ...speicher, istByoNode };
        },
        setUserQuota: (userUuid, q) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(403, 'Nur Sysadmins dürfen Benutzer-Quotas ändern.');
          }
          return this.repo.setzeUserSpeicherQuota(userUuid, q);
        },
        reconcileUserUsage: async (userUuid, exactUsedBytes) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins/Storage-Provider dürfen den Benutzer-Speicherverbrauch abgleichen.'
            );
          }
          return this.repo.setzeExaktenUserSpeicherVerbrauch(userUuid, exactUsedBytes);
        },
        getDefaultUserQuota: () => this.repo.holeStandardUserSpeicherQuota(),
        setDefaultUserQuota: async (defaultCfg) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins dürfen die Benutzer-Standard-Quota ändern.'
            );
          }
          return this.repo.speichereStandardUserSpeicherQuota(defaultCfg);
        },
      };
    }

    if (params.hasApproved('core:storage-nodes-manage') && istSysadmin) {
      scope.storageNodes = {
        getSpaceNode: async (spaceId) =>
          (await this.repo.findeSpaceNachId(spaceId))?.speicher.nodeId ?? null,
        assignSpaceNode: (spaceId, nodeId) => this.repo.setzeSpaceStorageNode(spaceId, nodeId),
        getUserNode: async (userUuid) =>
          (await this.repo.findeBenutzerNachUuid(userUuid))?.konto.speicher?.nodeId ?? null,
        assignUserNode: (userUuid, nodeId) => this.repo.setzeUserStorageNode(userUuid, nodeId),
      };
    }

    if (params.hasApproved('storage:provider')) {
      scope.storageDrivers = this.erstelleStorageDriversScope();
    }

    if (
      this.analyticsService &&
      params.hasApproved('core:analytics-read') &&
      (istSysadmin || istAktuellerSpaceAdmin)
    ) {
      scope.analytics = {
        isEnabled: () => this.analyticsService!.isEnabled(),
        queryRollups: async (queryParams) => {
          if (istSysadmin) {
            return this.analyticsService!.queryRollups(queryParams);
          }
          const angefragterScope = queryParams.scopeKey?.trim();
          const erlaubterSpaceId = angefragterScope?.startsWith('space:')
            ? angefragterScope.slice('space:'.length)
            : params.space?.id;
          if (!erlaubterSpaceId || !(await pruefeSpaceAdminRecht(erlaubterSpaceId))) {
            throw erstelleStatusFehler(
              403,
              'Space-Admins dürfen nur k-anonymisierte Rollups ihrer eigenen Spaces lesen.'
            );
          }
          return this.analyticsService!.queryRollups({
            ...queryParams,
            scopeKey: `space:${erlaubterSpaceId}`,
          });
        },
      };
    }

    if (params.hasApproved('core:space-lock') && (istSysadmin || istAktuellerSpaceAdmin)) {
      scope.spaceLock = {
        lockSpace: async (spaceId, lockParams) => {
          if (!(await pruefeSpaceAdminRecht(spaceId))) {
            throw erstelleStatusFehler(403, 'Keine Berechtigung zum Sperren dieses Spaces.');
          }
          return this.repo.sperreSpaceFuerCheckout(spaceId, lockParams);
        },
        unlockSpace: async (spaceId, ownerNode) => {
          if (!(await pruefeSpaceAdminRecht(spaceId))) {
            throw erstelleStatusFehler(403, 'Keine Berechtigung zum Entsperren dieses Spaces.');
          }
          return this.repo.entsperreSpaceCheckout(spaceId, {
            ownerNode,
            force: istSysadmin && !ownerNode,
          });
        },
      };
    }

    return scope;
  }
}
