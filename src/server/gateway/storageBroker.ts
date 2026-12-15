import {
  parseQualifiedNodeId,
  type CopyScopeObjectsItem,
  type CopyScopeObjectsParams,
  type CopyScopeObjectsResult,
  type MigrateScopeObjectsParams,
  type MigrateScopeObjectsResult,
  type ObjectLocation,
  type PluginManifest,
  type PluginStorageScope,
  type RegisteredStorageDriverInfo,
  type ScopePoolSummary,
  type StorageDriverAdapter,
  type StorageDriverNodeDescriptor,
  type StorageDriverNodeStatus,
  type StorageMultipartPartRef,
  type StorageNodeOwnerScope,
  type StoragePoolType,
  type StorageProviderAdapter,
} from '../../sdk/plugin.ts';
import type { BenutzerKonto, SpaceKontext, SpaceRolle } from '../../shared/types.ts';
import type { CoreServerConfig } from '../config.ts';
import type { CoreRepository } from '../db/coreRepository.ts';

export { parseQualifiedNodeId };

const GUELTIGE_DRIVER_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const MAX_COPY_ITEMS_PRO_AUFRUF = 200;
const MAX_CLEANUP_DELAY_MINUTES = 43_200; // 30 Tage

export class StoragePolicyError extends Error {
  constructor(
    public readonly status: number,
    public readonly code:
      | 'NO_STORAGE_PROVIDER'
      | 'SPACE_ARCHIVED'
      | 'SPACE_LOCKED'
      | 'STORAGE_QUOTA_EXCEEDED'
      | 'STORAGE_NODE_SCOPE_MISMATCH'
      | 'STORAGE_NODE_UNAVAILABLE'
      | 'STORAGE_PERMISSION_DENIED'
      | 'STORAGE_OPERATION_NOT_SUPPORTED'
      | 'INVALID_STORAGE_INPUT',
    message: string
  ) {
    super(message);
    this.name = 'StoragePolicyError';
  }
}

const GUELTIGER_MIME_TYP =
  /^[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*\/[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*(\s*;[^\u0000-\u001f]*)?$/;

export function validiereUploadMetadaten(params: {
  contentType?: string;
  fileSizeBytes?: number;
  maxUploadBytes: number;
}): { contentType?: string; fileSizeBytes: number } {
  let bereinigterTyp: string | undefined;
  if (typeof params.contentType === 'string' && params.contentType.trim().length > 0) {
    const typ = params.contentType.trim();
    if (!GUELTIGER_MIME_TYP.test(typ)) {
      throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültiger Content-Type.');
    }
    bereinigterTyp = typ;
  }

  let groesse = 0;
  if (params.fileSizeBytes !== undefined) {
    if (
      typeof params.fileSizeBytes !== 'number' ||
      !Number.isFinite(params.fileSizeBytes) ||
      params.fileSizeBytes <= 0
    ) {
      throw new StoragePolicyError(
        400,
        'INVALID_STORAGE_INPUT',
        'Dateigröße (fileSizeBytes) muss größer als 0 sein.'
      );
    }
    if (params.fileSizeBytes > params.maxUploadBytes) {
      throw new StoragePolicyError(
        413,
        'INVALID_STORAGE_INPUT',
        `Datei überschreitet das maximale Upload-Limit (${params.maxUploadBytes} Bytes).`
      );
    }
    groesse = Math.floor(params.fileSizeBytes);
  }

  return { contentType: bereinigterTyp, fileSizeBytes: groesse };
}

function validiereOptionaleEntityUri(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 512 || /[\u0000-\u001f]/.test(trimmed)) {
    throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültige entityUri.');
  }
  return trimmed;
}

function normalisierePrefixInnerhalb(scopePrefix: string, rawPrefix?: string): string {
  if (rawPrefix === undefined || rawPrefix.trim() === '') {
    return scopePrefix;
  }
  const roh = rawPrefix.trim().replace(/^\/+/, '');
  if (roh.includes('\\') || /[\u0000-\u001f]/.test(roh)) {
    throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültiges Objekt-Präfix.');
  }
  if (roh === scopePrefix || `${roh}/` === scopePrefix) {
    return scopePrefix;
  }
  const ohnePrefix = roh.startsWith(scopePrefix) ? roh.slice(scopePrefix.length) : roh;
  const segmente = ohnePrefix.split('/').filter((s) => s.length > 0);
  if (segmente.some((s) => s === '.' || s === '..')) {
    throw new StoragePolicyError(
      400,
      'INVALID_STORAGE_INPUT',
      'Objekt-Präfix enthält ungültige Pfadsegmente.'
    );
  }
  if (segmente.length === 0) return scopePrefix;
  const endetMitSlash = roh.endsWith('/');
  const ergebnis = `${scopePrefix}${segmente.join('/')}${endetMitSlash ? '/' : ''}`;
  if (!ergebnis.startsWith(scopePrefix)) {
    throw new StoragePolicyError(
      403,
      'INVALID_STORAGE_INPUT',
      'Zugriff außerhalb des Plugin-Präfixes verweigert.'
    );
  }
  return ergebnis;
}

function clampCleanupDelay(raw: number | undefined): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    throw new StoragePolicyError(
      400,
      'INVALID_STORAGE_INPUT',
      'cleanupDelayMinutes muss eine nicht-negative Zahl sein.'
    );
  }
  return Math.min(MAX_CLEANUP_DELAY_MINUTES, Math.floor(raw));
}

/**
 * Ermittelt das deterministische Storage-Präfix für einen Space:
 * - Verlustfrei migrierte v0.2-Clubs/-Teams behalten ihr Legacy-S3-Präfix (`clubs/<c>/...` bzw. `clubs/<c>/teams/<t>/...`),
 *   sodass keine bestehenden Objekte im Bucket umkopiert werden müssen.
 * - Neu angelegte v0.3-Spaces nutzen kanonisch `spaces/<spaceId>/<pluginPrefix>/`.
 */
export function ermittleSpaceStoragePrefix(params: {
  space: Pick<SpaceKontext, 'id' | 'legacyClubId' | 'legacyTeamId'>;
  pluginId: string;
  storagePrefix?: string;
}): string {
  const spaceId = params.space.id.trim();
  const plugin = params.pluginId.trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(spaceId)) {
    throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültige Space-ID.');
  }
  if (!/^[a-z0-9-]+$/.test(plugin)) {
    throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültige Plugin-ID.');
  }
  const rawPluginPrefix = (params.storagePrefix ?? `plugins/${plugin}`).replace(/^\/+|\/+$/g, '');
  if (!rawPluginPrefix || rawPluginPrefix.includes('..') || rawPluginPrefix.includes('\\')) {
    throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültiges Plugin-Storage-Präfix.');
  }

  if (params.space.legacyClubId && params.space.legacyTeamId) {
    const club = params.space.legacyClubId.trim();
    const team = params.space.legacyTeamId.trim();
    if (/^[a-zA-Z0-9_-]+$/.test(club) && /^[a-zA-Z0-9_-]+$/.test(team)) {
      return `clubs/${club}/teams/${team}/${rawPluginPrefix}/`;
    }
  }
  if (params.space.legacyClubId && !params.space.legacyTeamId) {
    const club = params.space.legacyClubId.trim();
    if (/^[a-zA-Z0-9_-]+$/.test(club)) {
      return `clubs/${club}/${rawPluginPrefix}/`;
    }
  }

  return `spaces/${spaceId}/${rawPluginPrefix}/`;
}

export function normalisiereUndPruefeSpaceStorageKey(params: {
  space: Pick<SpaceKontext, 'id' | 'legacyClubId' | 'legacyTeamId'>;
  pluginId: string;
  storagePrefix?: string;
  objectPath: string;
}): { prefix: string; key: string } {
  const prefix = ermittleSpaceStoragePrefix(params);
  const roh = params.objectPath.trim().replace(/^\/+/, '');
  if (!roh || roh.includes('\\') || /[\u0000-\u001f]/.test(roh)) {
    throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültiger Objektpfad.');
  }

  const ohnePrefix = roh.startsWith(prefix) ? roh.slice(prefix.length) : roh;
  const segmente = ohnePrefix.split('/').filter((s) => s.length > 0);
  if (segmente.length === 0 || segmente.some((s) => s === '.' || s === '..')) {
    throw new StoragePolicyError(
      400,
      'INVALID_STORAGE_INPUT',
      'Objektpfad enthält ungültige Pfadsegmente.'
    );
  }

  const key = `${prefix}${segmente.join('/')}`;
  if (!key.startsWith(prefix)) {
    throw new StoragePolicyError(
      403,
      'INVALID_STORAGE_INPUT',
      'Zugriff außerhalb des Plugin-Präfixes verweigert.'
    );
  }
  return { prefix, key };
}

export function ermittleUserStoragePrefix(params: {
  userUuid: string;
  pluginId: string;
  storagePrefix?: string;
}): string {
  const user = params.userUuid.trim();
  const plugin = params.pluginId.trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(user)) {
    throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültige Benutzer-ID.');
  }
  if (!/^[a-z0-9-]+$/.test(plugin)) {
    throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültige Plugin-ID.');
  }
  const rawPluginPrefix = (params.storagePrefix ?? `plugins/${plugin}`).replace(/^\/+|\/+$/g, '');
  if (!rawPluginPrefix || rawPluginPrefix.includes('..') || rawPluginPrefix.includes('\\')) {
    throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültiges Plugin-Storage-Präfix.');
  }
  return `users/${user}/${rawPluginPrefix}/`;
}

export function normalisiereUndPruefeUserStorageKey(params: {
  userUuid: string;
  pluginId: string;
  storagePrefix?: string;
  objectPath: string;
}): { prefix: string; key: string } {
  const prefix = ermittleUserStoragePrefix(params);
  const roh = params.objectPath.trim().replace(/^\/+/, '');
  if (!roh || roh.includes('\\') || /[\u0000-\u001f]/.test(roh)) {
    throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültiger Objektpfad.');
  }
  const ohnePrefix = roh.startsWith(prefix) ? roh.slice(prefix.length) : roh;
  const segmente = ohnePrefix.split('/').filter((s) => s.length > 0);
  if (segmente.length === 0 || segmente.some((s) => s === '.' || s === '..')) {
    throw new StoragePolicyError(
      400,
      'INVALID_STORAGE_INPUT',
      'Objektpfad enthält ungültige Pfadsegmente.'
    );
  }
  const key = `${prefix}${segmente.join('/')}`;
  if (!key.startsWith(prefix)) {
    throw new StoragePolicyError(
      403,
      'INVALID_STORAGE_INPUT',
      'Zugriff außerhalb des Benutzer-Plugin-Präfixes verweigert.'
    );
  }
  return { prefix, key };
}

function clampAblaufzeit(raw: number | undefined, fallback = 900): number {
  if (!raw || !Number.isFinite(raw)) return fallback;
  return Math.max(60, Math.min(3600, Math.floor(raw)));
}

interface AufgeloesterNode {
  gefunden: boolean;
  ownerScope: StorageNodeOwnerScope;
  status: StorageDriverNodeStatus;
  qualifiedNodeId: string;
  driverId: string | null;
  label: string;
}

/**
 * Abstrakter, speicherort-agnostischer Core-Storage-Broker (v0.3.0 / Unified Spaces & Multi-Pool):
 * - Erzwingt Mandanten-/Plugin-Präfixe (inkl. Legacy-v0.2-Kompatibilität),
 *   ARCHIVED (409) & LOCKED (423) Schreibsperren, Pool-Vererbung (`inherit_parent` -> `own`),
 *   optionale Kind-Space-Unterkontingente, BYO-Node-Isolation (`space:<id>` / `user:<uuid>`),
 *   Multi-Pool-Upload-Routing, Objekt-Standort-Auflösung und 2-Ebenen-Migration.
 */
export class StorageBroker {
  private activeProvider: { pluginId: string; adapter: StorageProviderAdapter } | null = null;
  private readonly drivers = new Map<string, { pluginId: string; adapter: StorageDriverAdapter }>();

  constructor(
    private readonly repo: CoreRepository,
    private readonly config: CoreServerConfig
  ) {}

  registriereProvider(pluginId: string, adapter: StorageProviderAdapter): void {
    this.activeProvider = { pluginId, adapter };
  }

  entferneProviderFallsVon(pluginId: string): void {
    if (this.activeProvider?.pluginId === pluginId) {
      this.activeProvider = null;
    }
  }

  entferneProviderFuerPlugin(pluginId: string): void {
    this.entferneProviderFallsVon(pluginId);
  }

  registriereDriver(pluginId: string, adapter: StorageDriverAdapter): void {
    const driverId = typeof adapter?.driverId === 'string' ? adapter.driverId.trim() : '';
    if (!GUELTIGE_DRIVER_ID.test(driverId)) {
      const msg = `Ungültige Storage-Driver-ID "${driverId}" von Plugin "${pluginId}" (erlaubt: a-z, 0-9, Bindestrich, max. 32 Zeichen).`;
      console.error(`[StorageBroker] ${msg}`);
      throw new Error(msg);
    }

    const vorhanden = this.drivers.get(driverId);
    if (vorhanden && vorhanden.pluginId !== pluginId) {
      const msg = `Storage-Driver-Namenskollision: driverId "${driverId}" ist bereits durch Plugin "${vorhanden.pluginId}" registriert (Konflikt mit "${pluginId}").`;
      console.error(`[StorageBroker] ${msg}`);
      throw new Error(msg);
    }

    this.drivers.set(driverId, { pluginId, adapter });
  }

  entferneDriverFuerPlugin(pluginId: string): void {
    for (const [driverId, eintrag] of this.drivers.entries()) {
      if (eintrag.pluginId === pluginId) {
        this.drivers.delete(driverId);
      }
    }
  }

  listeDriver(): RegisteredStorageDriverInfo[] {
    return Array.from(this.drivers.values()).map(({ pluginId, adapter }) => ({
      pluginId,
      driverId: adapter.driverId,
      label: adapter.label,
      capabilities: { ...adapter.capabilities },
      ...(adapter.supportsSelfService !== undefined
        ? { supportsSelfService: Boolean(adapter.supportsSelfService) }
        : {}),
      ...(adapter.configSchema ? { configSchema: adapter.configSchema } : {}),
    }));
  }

  holeDriver(driverId: string): StorageDriverAdapter | null {
    const clean = driverId.trim();
    if (!clean) return null;
    return this.drivers.get(clean)?.adapter ?? null;
  }

  async listeAlleDriverNodes(): Promise<StorageDriverNodeDescriptor[]> {
    const ergebnis: StorageDriverNodeDescriptor[] = [];
    for (const { pluginId, adapter } of this.drivers.values()) {
      try {
        const nodes = await adapter.listNodes();
        if (Array.isArray(nodes)) {
          ergebnis.push(...nodes);
        }
      } catch (err) {
        console.warn(
          `[StorageBroker] listNodes() für Storage-Driver "${adapter.driverId}" (${pluginId}) fehlgeschlagen:`,
          err instanceof Error ? err.message : String(err)
        );
      }
    }
    return ergebnis;
  }

  holeProviderInfo(): { konfiguriert: boolean; pluginId?: string; providerId?: string; label?: string } {
    if (!this.activeProvider) {
      return { konfiguriert: false };
    }
    return {
      konfiguriert: true,
      pluginId: this.activeProvider.pluginId,
      providerId: this.activeProvider.adapter.providerId,
      label: this.activeProvider.adapter.label,
    };
  }

  private holeAktivenAdapter(): StorageProviderAdapter {
    if (!this.activeProvider) {
      throw new StoragePolicyError(
        503,
        'NO_STORAGE_PROVIDER',
        'Kein Storage-Provider-Plugin (z. B. SidelineOS-storage) installiert und freigegeben.'
      );
    }
    return this.activeProvider.adapter;
  }

  private async ermittleNodeInfo(rawNodeId: string): Promise<AufgeloesterNode> {
    const clean = rawNodeId.trim() || 'default';
    if (clean === 'default') {
      const alle = await this.listeAlleDriverNodes();
      const standardNode = alle.find((n) => n.isDefault && (n.ownerScope ?? 'system') === 'system');
      if (standardNode) {
        return {
          gefunden: true,
          ownerScope: 'system',
          status: standardNode.status,
          qualifiedNodeId: 'default',
          driverId: standardNode.driverId,
          label: standardNode.label,
        };
      }
      return {
        gefunden: true,
        ownerScope: 'system',
        status: 'ACTIVE',
        qualifiedNodeId: 'default',
        driverId: null,
        label: 'Standard-System-Pool',
      };
    }

    const { driverId, nodeId } = parseQualifiedNodeId(clean);
    if (driverId) {
      const driver = this.drivers.get(driverId)?.adapter;
      if (!driver) {
        return {
          gefunden: false,
          ownerScope: 'system',
          status: 'ACTIVE',
          qualifiedNodeId: clean,
          driverId,
          label: clean,
        };
      }
      const nodes = await driver.listNodes().catch(() => []);
      const treffer = nodes.find((n) => n.qualifiedNodeId === clean || n.nodeId === nodeId);
      if (!treffer) {
        return {
          gefunden: false,
          ownerScope: 'system',
          status: 'ACTIVE',
          qualifiedNodeId: clean,
          driverId,
          label: clean,
        };
      }
      return {
        gefunden: true,
        ownerScope: treffer.ownerScope ?? 'system',
        status: treffer.status,
        qualifiedNodeId: treffer.qualifiedNodeId,
        driverId: treffer.driverId,
        label: treffer.label,
      };
    }

    if (this.drivers.size === 0) {
      return {
        gefunden: true,
        ownerScope: 'system',
        status: 'ACTIVE',
        qualifiedNodeId: clean,
        driverId: null,
        label: clean,
      };
    }
    for (const { adapter } of this.drivers.values()) {
      const nodes = await adapter.listNodes().catch(() => []);
      const treffer = nodes.find((n) => n.qualifiedNodeId === clean || n.nodeId === clean);
      if (treffer) {
        return {
          gefunden: true,
          ownerScope: treffer.ownerScope ?? 'system',
          status: treffer.status,
          qualifiedNodeId: treffer.qualifiedNodeId,
          driverId: treffer.driverId,
          label: treffer.label,
        };
      }
    }
    return {
      gefunden: false,
      ownerScope: 'system',
      status: 'ACTIVE',
      qualifiedNodeId: clean,
      driverId: null,
      label: clean,
    };
  }

  async pruefeNodeScopeUndErmittleByo(params: {
    nodeId: string;
    erlaubterOwnerScope: `user:${string}` | `space:${string}`;
    zusaetzlicherErlaubterScope?: `space:${string}`;
  }): Promise<{ istByoNode: boolean; ownerScope: StorageNodeOwnerScope; info: AufgeloesterNode }> {
    const info = await this.ermittleNodeInfo(params.nodeId);
    const erlaubt =
      info.ownerScope === 'system' ||
      info.ownerScope === params.erlaubterOwnerScope ||
      (params.zusaetzlicherErlaubterScope !== undefined &&
        info.ownerScope === params.zusaetzlicherErlaubterScope);
    if (!erlaubt) {
      throw new StoragePolicyError(
        403,
        'STORAGE_NODE_SCOPE_MISMATCH',
        'Zugriff auf einen fremden BYO-Storage-Node wurde verweigert.'
      );
    }
    return {
      istByoNode: info.ownerScope !== 'system',
      ownerScope: info.ownerScope,
      info,
    };
  }

  async pruefeSelfServiceNodeZuweisung(params: {
    nodeId: string;
    erlaubterOwnerScope: `user:${string}` | `space:${string}`;
  }): Promise<void> {
    const clean = params.nodeId.trim();
    if (clean === 'default') return;
    const { gefunden, ownerScope } = await this.ermittleNodeInfo(clean);
    if (!gefunden) {
      throw new StoragePolicyError(
        404,
        'INVALID_STORAGE_INPUT',
        `Ziel-Storage-Node "${clean}" wurde bei keinem aktiven Driver gefunden.`
      );
    }
    if (ownerScope !== params.erlaubterOwnerScope) {
      throw new StoragePolicyError(
        403,
        'STORAGE_NODE_SCOPE_MISMATCH',
        'Self-Service-Zuweisung ist nur für eigene BYO-Nodes oder den Standard-System-Node ("default") zulässig.'
      );
    }
  }

  async istNodeByoFuerScope(
    nodeId: string,
    erlaubterOwnerScope: `user:${string}` | `space:${string}`
  ): Promise<boolean> {
    try {
      const { gefunden, ownerScope } = await this.ermittleNodeInfo(nodeId);
      return gefunden && ownerScope === erlaubterOwnerScope;
    } catch {
      return false;
    }
  }

  private async loeseZielNodeFuerSpaceAuf(params: {
    space: SpaceKontext;
    poolSpace: SpaceKontext;
    requestedNodeId?: string;
    fuerSchreiben: boolean;
  }): Promise<{
    nodeId: string;
    istByoNode: boolean;
    ownerScope: StorageNodeOwnerScope;
    poolType: StoragePoolType;
  }> {
    const explizit = params.requestedNodeId !== undefined && params.requestedNodeId.trim().length > 0;
    const rawNodeId = explizit ? params.requestedNodeId!.trim() : params.poolSpace.speicher.nodeId || 'default';
    if (params.requestedNodeId !== undefined && !explizit) {
      throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'targetNodeId darf nicht leer sein.');
    }

    const { istByoNode, ownerScope, info } = await this.pruefeNodeScopeUndErmittleByo({
      nodeId: rawNodeId,
      erlaubterOwnerScope: `space:${params.space.id}`,
      zusaetzlicherErlaubterScope:
        params.poolSpace.id !== params.space.id ? `space:${params.poolSpace.id}` : undefined,
    });

    if (explizit && this.drivers.size > 0 && !info.gefunden) {
      throw new StoragePolicyError(
        404,
        'INVALID_STORAGE_INPUT',
        `Ziel-Storage-Node "${rawNodeId}" wurde bei keinem aktiven Driver gefunden.`
      );
    }
    if (params.fuerSchreiben && info.status !== 'ACTIVE') {
      throw new StoragePolicyError(
        409,
        'STORAGE_NODE_UNAVAILABLE',
        `Ziel-Storage-Node "${rawNodeId}" ist aktuell nicht beschreibbar (Status: ${info.status}).`
      );
    }

    const poolType: StoragePoolType =
      ownerScope === 'system'
        ? 'system'
        : ownerScope === `space:${params.space.id}`
          ? 'byo'
          : 'inherited';

    return {
      nodeId: info.gefunden ? info.qualifiedNodeId : rawNodeId,
      istByoNode,
      ownerScope,
      poolType,
    };
  }

  private async loeseZielNodeFuerUserAuf(params: {
    user: BenutzerKonto;
    requestedNodeId?: string;
    fuerSchreiben: boolean;
  }): Promise<{
    nodeId: string;
    istByoNode: boolean;
    ownerScope: StorageNodeOwnerScope;
    poolType: StoragePoolType;
  }> {
    const explizit = params.requestedNodeId !== undefined && params.requestedNodeId.trim().length > 0;
    const rawNodeId = explizit ? params.requestedNodeId!.trim() : params.user.speicher?.nodeId || 'default';
    if (params.requestedNodeId !== undefined && !explizit) {
      throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'targetNodeId darf nicht leer sein.');
    }

    const { istByoNode, ownerScope, info } = await this.pruefeNodeScopeUndErmittleByo({
      nodeId: rawNodeId,
      erlaubterOwnerScope: `user:${params.user.uuid}`,
    });

    if (explizit && this.drivers.size > 0 && !info.gefunden) {
      throw new StoragePolicyError(
        404,
        'INVALID_STORAGE_INPUT',
        `Ziel-Storage-Node "${rawNodeId}" wurde bei keinem aktiven Driver gefunden.`
      );
    }
    if (params.fuerSchreiben && info.status !== 'ACTIVE') {
      throw new StoragePolicyError(
        409,
        'STORAGE_NODE_UNAVAILABLE',
        `Ziel-Storage-Node "${rawNodeId}" ist aktuell nicht beschreibbar (Status: ${info.status}).`
      );
    }

    return {
      nodeId: info.gefunden ? info.qualifiedNodeId : rawNodeId,
      istByoNode,
      ownerScope,
      poolType: istByoNode ? 'byo' : 'system',
    };
  }

  private async listeVerfuegbarePoolsFuerSpace(
    space: SpaceKontext,
    poolSpace: SpaceKontext
  ): Promise<ScopePoolSummary[]> {
    const alleNodes = await this.listeAlleDriverNodes();
    const eigenerScope: StorageNodeOwnerScope = `space:${space.id}`;
    const geerbterScope: StorageNodeOwnerScope | null =
      poolSpace.id !== space.id ? `space:${poolSpace.id}` : null;
    const defaultNodeId = poolSpace.speicher.nodeId || 'default';

    const ergebnis: ScopePoolSummary[] = [];
    for (const node of alleNodes) {
      const ownerScope: StorageNodeOwnerScope = node.ownerScope ?? 'system';
      let poolType: StoragePoolType | null = null;
      let inheritedFromSpaceId: string | null = null;

      if (ownerScope === 'system') {
        poolType = 'system';
      } else if (ownerScope === eigenerScope) {
        poolType = 'byo';
      } else if (geerbterScope && ownerScope === geerbterScope) {
        poolType = 'inherited';
        inheritedFromSpaceId = poolSpace.id;
      }

      if (!poolType) continue;
      const isDefault =
        node.qualifiedNodeId === defaultNodeId ||
        node.nodeId === defaultNodeId ||
        (defaultNodeId === 'default' && node.isDefault && ownerScope === 'system');

      ergebnis.push({
        nodeId: node.nodeId,
        qualifiedNodeId: node.qualifiedNodeId,
        driverId: node.driverId,
        label: node.label,
        poolType,
        ownerScope,
        status: node.status,
        isDefault,
        isByo: poolType !== 'system',
        inheritedFromSpaceId,
      });
    }

    if (ergebnis.length === 0) {
      const parsed = parseQualifiedNodeId(defaultNodeId);
      ergebnis.push({
        nodeId: parsed.nodeId,
        qualifiedNodeId: defaultNodeId,
        driverId: parsed.driverId,
        label: defaultNodeId === 'default' ? 'Standard-System-Pool' : defaultNodeId,
        poolType: 'system',
        ownerScope: 'system',
        status: 'ACTIVE',
        isDefault: true,
        isByo: false,
        inheritedFromSpaceId: null,
      });
    }

    return ergebnis;
  }

  private async listeVerfuegbarePoolsFuerUser(user: BenutzerKonto): Promise<ScopePoolSummary[]> {
    const alleNodes = await this.listeAlleDriverNodes();
    const eigenerScope: StorageNodeOwnerScope = `user:${user.uuid}`;
    const defaultNodeId = user.speicher?.nodeId || 'default';

    const ergebnis: ScopePoolSummary[] = [];
    for (const node of alleNodes) {
      const ownerScope: StorageNodeOwnerScope = node.ownerScope ?? 'system';
      if (ownerScope !== 'system' && ownerScope !== eigenerScope) continue;
      const isByo = ownerScope === eigenerScope;
      const isDefault =
        node.qualifiedNodeId === defaultNodeId ||
        node.nodeId === defaultNodeId ||
        (defaultNodeId === 'default' && node.isDefault && ownerScope === 'system');

      ergebnis.push({
        nodeId: node.nodeId,
        qualifiedNodeId: node.qualifiedNodeId,
        driverId: node.driverId,
        label: node.label,
        poolType: isByo ? 'byo' : 'system',
        ownerScope,
        status: node.status,
        isDefault,
        isByo,
        inheritedFromSpaceId: null,
      });
    }

    if (ergebnis.length === 0) {
      const parsed = parseQualifiedNodeId(defaultNodeId);
      ergebnis.push({
        nodeId: parsed.nodeId,
        qualifiedNodeId: defaultNodeId,
        driverId: parsed.driverId,
        label: defaultNodeId === 'default' ? 'Standard-System-Pool' : defaultNodeId,
        poolType: 'system',
        ownerScope: 'system',
        status: 'ACTIVE',
        isDefault: true,
        isByo: false,
        inheritedFromSpaceId: null,
      });
    }

    return ergebnis;
  }

  private async istPluginFuerSpaceAktiv(space: SpaceKontext, pluginId: string): Promise<boolean> {
    if (await this.repo.istScopeModulAktiv('space', space.id, pluginId)) {
      return true;
    }
    if (space.parentSpaceId) {
      const vorfahren = await this.repo.holeSpaceVorfahrenKette(space.id);
      for (const v of vorfahren) {
        if (v.id === space.id) continue;
        if (await this.repo.istScopeModulAktiv('space', v.id, pluginId)) {
          return true;
        }
      }
    }
    return false;
  }

  private async pruefeSpaceSchreibBerechtigung(params: {
    spaceId: string;
    additionalBytes?: number;
    targetNodeId?: string;
    effectiveRole?: SpaceRolle | null;
  }): Promise<{
    space: SpaceKontext;
    poolSpace: SpaceKontext;
    zielNodeId: string;
    istByoNode: boolean;
  }> {
    if (
      params.effectiveRole !== undefined &&
      params.effectiveRole !== null &&
      params.effectiveRole !== 'SPACE_ADMIN' &&
      params.effectiveRole !== 'STAFF'
    ) {
      throw new StoragePolicyError(
        403,
        'STORAGE_PERMISSION_DENIED',
        'Keine Schreibberechtigung für Storage-Operationen in diesem Space.'
      );
    }

    const space = await this.repo.findeSpaceNachId(params.spaceId);
    if (!space) {
      throw new StoragePolicyError(404, 'INVALID_STORAGE_INPUT', 'Space nicht gefunden.');
    }
    if (space.status === 'ARCHIVED') {
      throw new StoragePolicyError(
        409,
        'SPACE_ARCHIVED',
        'Dieser Space ist archiviert. Neue Uploads oder Löschungen sind im Lesemodus gesperrt.'
      );
    }
    if (space.status === 'LOCKED') {
      throw new StoragePolicyError(
        423,
        'SPACE_LOCKED',
        'Dieser Space ist aktuell ausgecheckt und schreibgeschützt.'
      );
    }

    const poolSpace = (await this.repo.loeseSpeicherPoolSpaceAuf(space.id)) ?? space;
    const ziel = await this.loeseZielNodeFuerSpaceAuf({
      space,
      poolSpace,
      requestedNodeId: params.targetNodeId,
      fuerSchreiben: true,
    });

    const extra = Math.max(0, Math.floor(params.additionalBytes ?? 0));

    // Pool-Limit prüfen (bei eigenem/geerbtem BYO-Node trägt der Space die Kosten selbst)
    if (!ziel.istByoNode && poolSpace.speicher.quotaBytes !== null) {
      if (
        poolSpace.speicher.hardLimitErreicht ||
        poolSpace.speicher.usedBytes + extra > poolSpace.speicher.quotaBytes
      ) {
        throw new StoragePolicyError(
          413,
          'STORAGE_QUOTA_EXCEEDED',
          'Speicherlimit des Space-Pools erreicht (100 % Upload-Stopp). Lese- und Analysefunktionen bleiben verfügbar.'
        );
      }
    }

    // Optionales hartes Kind-Space-Unterkontingent (sofern poolSpace !== space und quotaBytes !== null)
    if (!ziel.istByoNode && space.id !== poolSpace.id && space.speicher.quotaBytes !== null) {
      if (
        space.speicher.hardLimitErreicht ||
        space.speicher.usedBytes + extra > space.speicher.quotaBytes
      ) {
        throw new StoragePolicyError(
          413,
          'STORAGE_QUOTA_EXCEEDED',
          'Speicher-Unterkontingent dieses Spaces erreicht (100 % Upload-Stopp).'
        );
      }
    }

    return { space, poolSpace, zielNodeId: ziel.nodeId, istByoNode: ziel.istByoNode };
  }

  private async kopiereObjekteUeberScopes(params: {
    manifest: PluginManifest;
    callerUser?: BenutzerKonto;
    sourceOwnerScope: `space:${string}` | `user:${string}`;
    sourceDefaultNodeId: string;
    resolveSourceKey: (objectPath: string) => string;
    copyParams: CopyScopeObjectsParams;
  }): Promise<CopyScopeObjectsResult> {
    const adapter = this.holeAktivenAdapter();
    if (typeof adapter.copyObjectsAcrossScopes !== 'function') {
      throw new StoragePolicyError(
        501,
        'STORAGE_OPERATION_NOT_SUPPORTED',
        'Der aktive Storage-Provider unterstützt keine Cross-Scope-Kopien (copyObjectsAcrossScopes).'
      );
    }

    const { targetOwnerScope, targetNodeId, items } = params.copyParams;
    if (!Array.isArray(items) || items.length === 0) {
      throw new StoragePolicyError(
        400,
        'INVALID_STORAGE_INPUT',
        'Mindestens ein Objekt in "items" ist für Cross-Scope-Kopien erforderlich.'
      );
    }
    if (items.length > MAX_COPY_ITEMS_PRO_AUFRUF) {
      throw new StoragePolicyError(
        400,
        'INVALID_STORAGE_INPUT',
        `Maximal ${MAX_COPY_ITEMS_PRO_AUFRUF} Objekte pro Cross-Scope-Kopie zulässig.`
      );
    }
    if (typeof targetOwnerScope !== 'string') {
      throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültiger targetOwnerScope.');
    }

    const istUserZiel = targetOwnerScope.startsWith('user:');
    const istSpaceZiel = targetOwnerScope.startsWith('space:');
    if (!istUserZiel && !istSpaceZiel) {
      throw new StoragePolicyError(
        400,
        'INVALID_STORAGE_INPUT',
        'targetOwnerScope muss mit "user:" oder "space:" beginnen.'
      );
    }

    let resolvedTargetNodeId: string;
    let targetIsByoNode = false;
    let resolveTargetKey: (objectPath: string) => string;
    let targetUserUuid: string | null = null;
    let targetSpace: SpaceKontext | null = null;
    let targetPoolSpace: SpaceKontext | null = null;

    if (istUserZiel) {
      if (!params.manifest.permissions.includes('storage:user-rw')) {
        throw new StoragePolicyError(
          403,
          'STORAGE_PERMISSION_DENIED',
          `Plugin "${params.manifest.id}" besitzt keine Berechtigung ("storage:user-rw") für Benutzer-Storage-Kopien.`
        );
      }
      targetUserUuid = targetOwnerScope.slice('user:'.length).trim();
      if (!/^[a-zA-Z0-9_-]+$/.test(targetUserUuid)) {
        throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültige Ziel-Benutzer-ID.');
      }
      if (params.callerUser && params.callerUser.uuid !== targetUserUuid) {
        throw new StoragePolicyError(
          403,
          'STORAGE_PERMISSION_DENIED',
          'Cross-Scope-Kopien sind nur in den eigenen persönlichen Speicher zulässig.'
        );
      }

      const { user, zielNodeId, istByoNode } = await this.pruefeUserSchreibBerechtigung({
        userUuid: targetUserUuid,
        targetNodeId,
      });
      resolvedTargetNodeId = zielNodeId;
      targetIsByoNode = istByoNode;
      resolveTargetKey = (objectPath: string) =>
        normalisiereUndPruefeUserStorageKey({
          userUuid: user.uuid,
          pluginId: params.manifest.id,
          storagePrefix: params.manifest.storagePrefix,
          objectPath,
        }).key;
    } else {
      if (!params.manifest.permissions.includes('storage:space-rw')) {
        throw new StoragePolicyError(
          403,
          'STORAGE_PERMISSION_DENIED',
          `Plugin "${params.manifest.id}" besitzt keine Berechtigung ("storage:space-rw") für Space-Storage-Kopien.`
        );
      }
      const targetSpaceId = targetOwnerScope.slice('space:'.length).trim();
      if (!/^[a-zA-Z0-9_-]+$/.test(targetSpaceId)) {
        throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültige Ziel-Space-ID.');
      }

      let zielRolle: SpaceRolle | null | undefined;
      if (params.callerUser) {
        const berechtigung = await this.repo.ermittleEffektiveSpaceBerechtigung(
          params.callerUser.uuid,
          targetSpaceId
        );
        zielRolle = berechtigung?.effektiveRolle ?? null;
        if (zielRolle !== 'SPACE_ADMIN' && zielRolle !== 'STAFF') {
          throw new StoragePolicyError(
            403,
            'STORAGE_PERMISSION_DENIED',
            'Keine Schreibberechtigung (SPACE_ADMIN oder STAFF) im Ziel-Space.'
          );
        }
      }

      const pruefung = await this.pruefeSpaceSchreibBerechtigung({
        spaceId: targetSpaceId,
        targetNodeId,
        effectiveRole: zielRolle,
      });

      if (
        params.callerUser &&
        params.manifest.navigation.surface !== 'system' &&
        !(await this.istPluginFuerSpaceAktiv(pruefung.space, params.manifest.id))
      ) {
        throw new StoragePolicyError(
          403,
          'STORAGE_PERMISSION_DENIED',
          `Modul "${params.manifest.id}" ist im Ziel-Space nicht freigeschaltet.`
        );
      }

      targetSpace = pruefung.space;
      targetPoolSpace = pruefung.poolSpace;
      resolvedTargetNodeId = pruefung.zielNodeId;
      targetIsByoNode = pruefung.istByoNode;
      resolveTargetKey = (objectPath: string) =>
        normalisiereUndPruefeSpaceStorageKey({
          space: pruefung.space,
          pluginId: params.manifest.id,
          storagePrefix: params.manifest.storagePrefix,
          objectPath,
        }).key;
    }

    const normalisierteItems: CopyScopeObjectsItem[] = items.map((item) => {
      if (!item || typeof item.sourceKey !== 'string' || typeof item.targetKey !== 'string') {
        throw new StoragePolicyError(
          400,
          'INVALID_STORAGE_INPUT',
          'Jeder Eintrag in "items" benötigt sourceKey und targetKey.'
        );
      }
      const entityUri = validiereOptionaleEntityUri(item.entityUri);
      return {
        sourceKey: params.resolveSourceKey(item.sourceKey),
        targetKey: resolveTargetKey(item.targetKey),
        ...(entityUri ? { entityUri } : {}),
      };
    });

    const ergebnis = await adapter.copyObjectsAcrossScopes({
      sourceOwnerScope: params.sourceOwnerScope,
      targetOwnerScope,
      pluginId: params.manifest.id,
      sourceDefaultNodeId: params.sourceDefaultNodeId,
      targetNodeId: resolvedTargetNodeId,
      items: normalisierteItems,
    });

    if (
      !targetIsByoNode &&
      !ergebnis.quotaAlreadyUpdated &&
      typeof ergebnis.bytesCopied === 'number' &&
      ergebnis.bytesCopied > 0
    ) {
      const bytes = Math.floor(ergebnis.bytesCopied);
      if (targetUserUuid) {
        await this.repo.passeUserSpeicherVerbrauchAn(targetUserUuid, bytes);
      } else if (targetSpace && targetPoolSpace) {
        await this.repo.passeSpaceSpeicherVerbrauchAn(targetPoolSpace.id, bytes);
        if (targetSpace.id !== targetPoolSpace.id) {
          await this.repo.passeSpaceSpeicherVerbrauchAn(targetSpace.id, bytes);
        }
      }
    }

    return ergebnis;
  }

  erstelleSpacePluginScope(params: {
    space: SpaceKontext;
    manifest: PluginManifest;
    user?: BenutzerKonto;
    effectiveRole?: SpaceRolle | null;
  }): PluginStorageScope {
    const ownerScope: `space:${string}` = `space:${params.space.id}`;
    const prefix = ermittleSpaceStoragePrefix({
      space: params.space,
      pluginId: params.manifest.id,
      storagePrefix: params.manifest.storagePrefix,
    });

    const resolveKey = (objectPath: string) =>
      normalisiereUndPruefeSpaceStorageKey({
        space: params.space,
        pluginId: params.manifest.id,
        storagePrefix: params.manifest.storagePrefix,
        objectPath,
      }).key;

    const holePoolFuerLesen = async (): Promise<SpaceKontext> => {
      const poolSpace = (await this.repo.loeseSpeicherPoolSpaceAuf(params.space.id)) ?? params.space;
      await this.pruefeNodeScopeUndErmittleByo({
        nodeId: poolSpace.speicher.nodeId,
        erlaubterOwnerScope: `space:${poolSpace.id}`,
      });
      return poolSpace;
    };

    return {
      prefix,
      getSignedUploadUrl: async ({
        objectPath,
        contentType,
        fileSizeBytes,
        sizeBytes,
        expiresInSeconds,
        targetNodeId,
        entityUri,
      }) => {
        const adapter = this.holeAktivenAdapter();
        const effektiveGroesse = fileSizeBytes ?? sizeBytes;
        const meta = validiereUploadMetadaten({
          contentType,
          fileSizeBytes: effektiveGroesse,
          maxUploadBytes: this.config.maxUploadBytes,
        });
        const cleanEntityUri = validiereOptionaleEntityUri(entityUri);
        const { space, poolSpace, zielNodeId, istByoNode } = await this.pruefeSpaceSchreibBerechtigung({
          spaceId: params.space.id,
          additionalBytes: meta.fileSizeBytes,
          targetNodeId,
          effectiveRole: params.effectiveRole,
        });
        const key = resolveKey(objectPath);
        const ergebnis = await adapter.presignUpload({
          nodeId: zielNodeId,
          key,
          contentType: meta.contentType,
          expiresInSeconds: clampAblaufzeit(expiresInSeconds),
          ownerScope,
          pluginId: params.manifest.id,
          ...(cleanEntityUri ? { entityUri: cleanEntityUri } : {}),
          ...(meta.fileSizeBytes > 0 ? { sizeBytes: meta.fileSizeBytes } : {}),
        });
        if ((!istByoNode || !targetNodeId) && meta.fileSizeBytes > 0) {
          await this.repo.passeSpaceSpeicherVerbrauchAn(poolSpace.id, meta.fileSizeBytes);
          if (space.id !== poolSpace.id) {
            await this.repo.passeSpaceSpeicherVerbrauchAn(space.id, meta.fileSizeBytes);
          }
        }
        return {
          ...ergebnis,
          objectPath: ergebnis.key,
          nodeId: zielNodeId,
        };
      },

      // Downloads bleiben bei 100 % Quota, ARCHIVED und LOCKED ausdrücklich erlaubt!
      getSignedDownloadUrl: async ({ objectPath, expiresInSeconds }) => {
        const adapter = this.holeAktivenAdapter();
        const poolSpace = await holePoolFuerLesen();
        const key = resolveKey(objectPath);
        return adapter.presignDownload({
          nodeId: poolSpace.speicher.nodeId,
          key,
          expiresInSeconds: clampAblaufzeit(expiresInSeconds),
        });
      },

      initiateMultipartUpload: async ({
        objectPath,
        contentType,
        fileSizeBytes,
        sizeBytes,
        targetNodeId,
        entityUri,
      }) => {
        const adapter = this.holeAktivenAdapter();
        const effektiveGroesse = fileSizeBytes ?? sizeBytes;
        const meta = validiereUploadMetadaten({
          contentType,
          fileSizeBytes: effektiveGroesse,
          maxUploadBytes: this.config.maxUploadBytes,
        });
        const cleanEntityUri = validiereOptionaleEntityUri(entityUri);
        const { space, poolSpace, zielNodeId, istByoNode } = await this.pruefeSpaceSchreibBerechtigung({
          spaceId: params.space.id,
          additionalBytes: meta.fileSizeBytes,
          targetNodeId,
          effectiveRole: params.effectiveRole,
        });
        const key = resolveKey(objectPath);
        const init = await adapter.initiateMultipartUpload({
          nodeId: zielNodeId,
          key,
          contentType: meta.contentType,
          ownerScope,
          pluginId: params.manifest.id,
          ...(cleanEntityUri ? { entityUri: cleanEntityUri } : {}),
          ...(meta.fileSizeBytes > 0 ? { sizeBytes: meta.fileSizeBytes } : {}),
        });
        if ((!istByoNode || !targetNodeId) && meta.fileSizeBytes > 0) {
          await this.repo.passeSpaceSpeicherVerbrauchAn(poolSpace.id, meta.fileSizeBytes);
          if (space.id !== poolSpace.id) {
            await this.repo.passeSpaceSpeicherVerbrauchAn(space.id, meta.fileSizeBytes);
          }
        }
        return {
          uploadId: init.uploadId,
          key: init.key,
          maxFileSizeBytes: this.config.maxUploadBytes,
          nodeId: zielNodeId,
        };
      },

      getSignedMultipartPartUrl: async ({
        objectPath,
        uploadId,
        partNumber,
        expiresInSeconds,
        targetNodeId,
      }) => {
        const adapter = this.holeAktivenAdapter();
        if (!uploadId?.trim() || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
          throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültige Multipart-Parameter.');
        }
        const { zielNodeId } = await this.pruefeSpaceSchreibBerechtigung({
          spaceId: params.space.id,
          targetNodeId,
          effectiveRole: params.effectiveRole,
        });
        const key = resolveKey(objectPath);
        return adapter.presignMultipartPart({
          nodeId: zielNodeId,
          key,
          uploadId: uploadId.trim(),
          partNumber,
          expiresInSeconds: clampAblaufzeit(expiresInSeconds),
        });
      },

      completeMultipartUpload: async ({ objectPath, uploadId, parts, targetNodeId }) => {
        const adapter = this.holeAktivenAdapter();
        if (!uploadId?.trim() || !Array.isArray(parts) || parts.length === 0) {
          throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Multipart-Parts fehlen.');
        }
        const { zielNodeId } = await this.pruefeSpaceSchreibBerechtigung({
          spaceId: params.space.id,
          targetNodeId,
          effectiveRole: params.effectiveRole,
        });
        const key = resolveKey(objectPath);
        return adapter.completeMultipartUpload({
          nodeId: zielNodeId,
          key,
          uploadId: uploadId.trim(),
          parts: parts as StorageMultipartPartRef[],
        });
      },

      abortMultipartUpload: async ({ objectPath, uploadId, targetNodeId }) => {
        const adapter = this.holeAktivenAdapter();
        const poolSpace = await holePoolFuerLesen();
        const ziel = await this.loeseZielNodeFuerSpaceAuf({
          space: params.space,
          poolSpace,
          requestedNodeId: targetNodeId,
          fuerSchreiben: false,
        });
        const key = resolveKey(objectPath);
        await adapter.abortMultipartUpload({
          nodeId: ziel.nodeId,
          key,
          uploadId: uploadId.trim(),
        });
      },

      deleteObject: async (objectPath, estimatedBytes) => {
        const adapter = this.holeAktivenAdapter();
        if (
          params.effectiveRole !== undefined &&
          params.effectiveRole !== null &&
          params.effectiveRole !== 'SPACE_ADMIN' &&
          params.effectiveRole !== 'STAFF'
        ) {
          throw new StoragePolicyError(
            403,
            'STORAGE_PERMISSION_DENIED',
            'Keine Löschberechtigung für Storage-Objekte in diesem Space.'
          );
        }
        const aktuell = await this.repo.findeSpaceNachId(params.space.id);
        if (aktuell?.status === 'ARCHIVED') {
          throw new StoragePolicyError(409, 'SPACE_ARCHIVED', 'Archivierte Spaces sind schreibgeschützt.');
        }
        if (aktuell?.status === 'LOCKED') {
          throw new StoragePolicyError(423, 'SPACE_LOCKED', 'Ausgecheckte Spaces sind schreibgeschützt.');
        }
        const poolSpace = await holePoolFuerLesen();
        const key = resolveKey(objectPath);
        await adapter.deleteObject({
          nodeId: poolSpace.speicher.nodeId,
          key,
        });
        if (typeof estimatedBytes === 'number' && estimatedBytes > 0) {
          const abzug = -Math.floor(estimatedBytes);
          await this.repo.passeSpaceSpeicherVerbrauchAn(poolSpace.id, abzug);
          if (params.space.id !== poolSpace.id) {
            await this.repo.passeSpaceSpeicherVerbrauchAn(params.space.id, abzug);
          }
        }
      },

      listAvailablePools: async () => {
        const poolSpace = (await this.repo.loeseSpeicherPoolSpaceAuf(params.space.id)) ?? params.space;
        return this.listeVerfuegbarePoolsFuerSpace(params.space, poolSpace);
      },

      getObjectLocations: async (query = {}) => {
        const adapter = this.holeAktivenAdapter();
        const poolSpace = await holePoolFuerLesen();
        const cleanEntityUri = validiereOptionaleEntityUri(query.entityUri);
        const normalisierteKeys = Array.isArray(query.objectKeys)
          ? query.objectKeys.map((k) => resolveKey(k))
          : undefined;
        const normalisiertesPrefix =
          query.prefix !== undefined || (!normalisierteKeys?.length && !cleanEntityUri)
            ? normalisierePrefixInnerhalb(prefix, query.prefix)
            : undefined;

        if (typeof adapter.resolveObjectLocations === 'function') {
          return adapter.resolveObjectLocations({
            ownerScope,
            pluginId: params.manifest.id,
            ...(normalisierteKeys ? { objectKeys: normalisierteKeys } : {}),
            ...(cleanEntityUri ? { entityUri: cleanEntityUri } : {}),
            ...(normalisiertesPrefix ? { prefix: normalisiertesPrefix } : {}),
          });
        }

        // Fallback für minimale Provider ohne Location-Registry
        const ziel = await this.loeseZielNodeFuerSpaceAuf({
          space: params.space,
          poolSpace,
          fuerSchreiben: false,
        });
        return (normalisierteKeys ?? []).map((objectKey) => ({
          objectKey,
          nodeId: ziel.nodeId,
          driverId: parseQualifiedNodeId(ziel.nodeId).driverId,
          poolType: ziel.poolType,
          ownerScope: ziel.ownerScope,
          pluginId: params.manifest.id,
          entityUri: cleanEntityUri ?? null,
        }));
      },

      migrateObjects: async (migrateParams: MigrateScopeObjectsParams) => {
        const adapter = this.holeAktivenAdapter();
        if (typeof adapter.migrateObjects !== 'function') {
          throw new StoragePolicyError(
            501,
            'STORAGE_OPERATION_NOT_SUPPORTED',
            'Der aktive Storage-Provider unterstützt keine In-Scope-Migration (migrateObjects).'
          );
        }
        if (!migrateParams?.targetNodeId?.trim()) {
          throw new StoragePolicyError(
            400,
            'INVALID_STORAGE_INPUT',
            'targetNodeId ist für migrateObjects erforderlich.'
          );
        }

        const { zielNodeId } = await this.pruefeSpaceSchreibBerechtigung({
          spaceId: params.space.id,
          targetNodeId: migrateParams.targetNodeId,
          effectiveRole: params.effectiveRole,
        });

        const cleanEntityUri = validiereOptionaleEntityUri(migrateParams.entityUri);
        const normalisierteKeys = Array.isArray(migrateParams.objectKeys)
          ? migrateParams.objectKeys.map((k) => resolveKey(k))
          : undefined;
        const normalisiertesPrefix =
          migrateParams.prefix !== undefined || (!normalisierteKeys?.length && !cleanEntityUri)
            ? normalisierePrefixInnerhalb(prefix, migrateParams.prefix)
            : undefined;
        const cleanupDelayMinutes = clampCleanupDelay(migrateParams.cleanupDelayMinutes);

        return adapter.migrateObjects({
          ownerScope,
          pluginId: params.manifest.id,
          ...(normalisierteKeys ? { objectKeys: normalisierteKeys } : {}),
          ...(cleanEntityUri ? { entityUri: cleanEntityUri } : {}),
          ...(normalisiertesPrefix ? { prefix: normalisiertesPrefix } : {}),
          targetNodeId: zielNodeId,
          ...(cleanupDelayMinutes !== undefined ? { cleanupDelayMinutes } : {}),
        });
      },

      copyObjectsToScope: async (copyParams: CopyScopeObjectsParams) => {
        const poolSpace = await holePoolFuerLesen();
        return this.kopiereObjekteUeberScopes({
          manifest: params.manifest,
          callerUser: params.user,
          sourceOwnerScope: ownerScope,
          sourceDefaultNodeId: poolSpace.speicher.nodeId,
          resolveSourceKey: resolveKey,
          copyParams,
        });
      },
    };
  }

  private async pruefeUserSchreibBerechtigung(params: {
    userUuid: string;
    additionalBytes?: number;
    targetNodeId?: string;
  }): Promise<{ user: BenutzerKonto; zielNodeId: string; istByoNode: boolean }> {
    const gefunden = await this.repo.findeBenutzerNachUuid(params.userUuid);
    if (!gefunden || gefunden.konto.accountStatus !== 'ACTIVE') {
      throw new StoragePolicyError(404, 'INVALID_STORAGE_INPUT', 'Benutzerkonto nicht gefunden oder gesperrt.');
    }
    const speicher = gefunden.konto.speicher;
    const ziel = await this.loeseZielNodeFuerUserAuf({
      user: gefunden.konto,
      requestedNodeId: params.targetNodeId,
      fuerSchreiben: true,
    });

    const extra = Math.max(0, Math.floor(params.additionalBytes ?? 0));
    if (!ziel.istByoNode && speicher && speicher.quotaBytes !== null) {
      if (speicher.quotaBytes === 0) {
        throw new StoragePolicyError(
          413,
          'STORAGE_QUOTA_EXCEEDED',
          'Persönlicher Datei-Speicher ist für dieses Konto nicht freigegeben (0 MB Kontingent).'
        );
      }
      if (speicher.hardLimitErreicht || speicher.usedBytes + extra > speicher.quotaBytes) {
        throw new StoragePolicyError(
          413,
          'STORAGE_QUOTA_EXCEEDED',
          'Persönliches Speicherlimit erreicht (100 % Upload-Stopp). Lese- und Analysefunktionen bleiben verfügbar.'
        );
      }
    }
    return { user: gefunden.konto, zielNodeId: ziel.nodeId, istByoNode: ziel.istByoNode };
  }

  erstelleUserPluginScope(params: {
    user: BenutzerKonto;
    manifest: PluginManifest;
  }): PluginStorageScope {
    const ownerScope: `user:${string}` = `user:${params.user.uuid}`;
    const prefix = ermittleUserStoragePrefix({
      userUuid: params.user.uuid,
      pluginId: params.manifest.id,
      storagePrefix: params.manifest.storagePrefix,
    });

    const resolveKey = (objectPath: string) =>
      normalisiereUndPruefeUserStorageKey({
        userUuid: params.user.uuid,
        pluginId: params.manifest.id,
        storagePrefix: params.manifest.storagePrefix,
        objectPath,
      }).key;

    const holeAktuellenUser = async (): Promise<BenutzerKonto> => {
      const aktuell = await this.repo.findeBenutzerNachUuid(params.user.uuid);
      return aktuell?.konto ?? params.user;
    };

    const holeUndPruefeUserNodeId = async (): Promise<string> => {
      const aktuell = await holeAktuellenUser();
      const nodeId = aktuell.speicher?.nodeId ?? 'default';
      await this.pruefeNodeScopeUndErmittleByo({
        nodeId,
        erlaubterOwnerScope: ownerScope,
      });
      return nodeId;
    };

    return {
      prefix,
      getSignedUploadUrl: async ({
        objectPath,
        contentType,
        fileSizeBytes,
        sizeBytes,
        expiresInSeconds,
        targetNodeId,
        entityUri,
      }) => {
        const adapter = this.holeAktivenAdapter();
        const effektiveGroesse = fileSizeBytes ?? sizeBytes;
        const meta = validiereUploadMetadaten({
          contentType,
          fileSizeBytes: effektiveGroesse,
          maxUploadBytes: this.config.maxUploadBytes,
        });
        const cleanEntityUri = validiereOptionaleEntityUri(entityUri);
        const { user, zielNodeId, istByoNode } = await this.pruefeUserSchreibBerechtigung({
          userUuid: params.user.uuid,
          additionalBytes: meta.fileSizeBytes,
          targetNodeId,
        });
        const key = resolveKey(objectPath);
        const ergebnis = await adapter.presignUpload({
          nodeId: zielNodeId,
          key,
          contentType: meta.contentType,
          expiresInSeconds: clampAblaufzeit(expiresInSeconds),
          ownerScope,
          pluginId: params.manifest.id,
          ...(cleanEntityUri ? { entityUri: cleanEntityUri } : {}),
          ...(meta.fileSizeBytes > 0 ? { sizeBytes: meta.fileSizeBytes } : {}),
        });
        if ((!istByoNode || !targetNodeId) && meta.fileSizeBytes > 0) {
          await this.repo.passeUserSpeicherVerbrauchAn(user.uuid, meta.fileSizeBytes);
        }
        return {
          ...ergebnis,
          objectPath: ergebnis.key,
          nodeId: zielNodeId,
        };
      },

      getSignedDownloadUrl: async ({ objectPath, expiresInSeconds }) => {
        const adapter = this.holeAktivenAdapter();
        const nodeId = await holeUndPruefeUserNodeId();
        const key = resolveKey(objectPath);
        return adapter.presignDownload({
          nodeId,
          key,
          expiresInSeconds: clampAblaufzeit(expiresInSeconds),
        });
      },

      initiateMultipartUpload: async ({
        objectPath,
        contentType,
        fileSizeBytes,
        sizeBytes,
        targetNodeId,
        entityUri,
      }) => {
        const adapter = this.holeAktivenAdapter();
        const effektiveGroesse = fileSizeBytes ?? sizeBytes;
        const meta = validiereUploadMetadaten({
          contentType,
          fileSizeBytes: effektiveGroesse,
          maxUploadBytes: this.config.maxUploadBytes,
        });
        const cleanEntityUri = validiereOptionaleEntityUri(entityUri);
        const { user, zielNodeId, istByoNode } = await this.pruefeUserSchreibBerechtigung({
          userUuid: params.user.uuid,
          additionalBytes: meta.fileSizeBytes,
          targetNodeId,
        });
        const key = resolveKey(objectPath);
        const init = await adapter.initiateMultipartUpload({
          nodeId: zielNodeId,
          key,
          contentType: meta.contentType,
          ownerScope,
          pluginId: params.manifest.id,
          ...(cleanEntityUri ? { entityUri: cleanEntityUri } : {}),
          ...(meta.fileSizeBytes > 0 ? { sizeBytes: meta.fileSizeBytes } : {}),
        });
        if ((!istByoNode || !targetNodeId) && meta.fileSizeBytes > 0) {
          await this.repo.passeUserSpeicherVerbrauchAn(user.uuid, meta.fileSizeBytes);
        }
        return {
          uploadId: init.uploadId,
          key: init.key,
          maxFileSizeBytes: this.config.maxUploadBytes,
          nodeId: zielNodeId,
        };
      },

      getSignedMultipartPartUrl: async ({
        objectPath,
        uploadId,
        partNumber,
        expiresInSeconds,
        targetNodeId,
      }) => {
        const adapter = this.holeAktivenAdapter();
        if (!uploadId?.trim() || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
          throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültige Multipart-Parameter.');
        }
        const { zielNodeId } = await this.pruefeUserSchreibBerechtigung({
          userUuid: params.user.uuid,
          targetNodeId,
        });
        const key = resolveKey(objectPath);
        return adapter.presignMultipartPart({
          nodeId: zielNodeId,
          key,
          uploadId: uploadId.trim(),
          partNumber,
          expiresInSeconds: clampAblaufzeit(expiresInSeconds),
        });
      },

      completeMultipartUpload: async ({ objectPath, uploadId, parts, targetNodeId }) => {
        const adapter = this.holeAktivenAdapter();
        if (!uploadId?.trim() || !Array.isArray(parts) || parts.length === 0) {
          throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Multipart-Parts fehlen.');
        }
        const { zielNodeId } = await this.pruefeUserSchreibBerechtigung({
          userUuid: params.user.uuid,
          targetNodeId,
        });
        const key = resolveKey(objectPath);
        return adapter.completeMultipartUpload({
          nodeId: zielNodeId,
          key,
          uploadId: uploadId.trim(),
          parts: parts as StorageMultipartPartRef[],
        });
      },

      abortMultipartUpload: async ({ objectPath, uploadId, targetNodeId }) => {
        const adapter = this.holeAktivenAdapter();
        const aktuell = await holeAktuellenUser();
        const ziel = await this.loeseZielNodeFuerUserAuf({
          user: aktuell,
          requestedNodeId: targetNodeId,
          fuerSchreiben: false,
        });
        const key = resolveKey(objectPath);
        await adapter.abortMultipartUpload({
          nodeId: ziel.nodeId,
          key,
          uploadId: uploadId.trim(),
        });
      },

      deleteObject: async (objectPath, estimatedBytes) => {
        const adapter = this.holeAktivenAdapter();
        const nodeId = await holeUndPruefeUserNodeId();
        const key = resolveKey(objectPath);
        await adapter.deleteObject({ nodeId, key });
        if (typeof estimatedBytes === 'number' && estimatedBytes > 0) {
          await this.repo.passeUserSpeicherVerbrauchAn(params.user.uuid, -Math.floor(estimatedBytes));
        }
      },

      listAvailablePools: async () => {
        const aktuell = await holeAktuellenUser();
        return this.listeVerfuegbarePoolsFuerUser(aktuell);
      },

      getObjectLocations: async (query = {}) => {
        const adapter = this.holeAktivenAdapter();
        const aktuell = await holeAktuellenUser();
        const cleanEntityUri = validiereOptionaleEntityUri(query.entityUri);
        const normalisierteKeys = Array.isArray(query.objectKeys)
          ? query.objectKeys.map((k) => resolveKey(k))
          : undefined;
        const normalisiertesPrefix =
          query.prefix !== undefined || (!normalisierteKeys?.length && !cleanEntityUri)
            ? normalisierePrefixInnerhalb(prefix, query.prefix)
            : undefined;

        if (typeof adapter.resolveObjectLocations === 'function') {
          return adapter.resolveObjectLocations({
            ownerScope,
            pluginId: params.manifest.id,
            ...(normalisierteKeys ? { objectKeys: normalisierteKeys } : {}),
            ...(cleanEntityUri ? { entityUri: cleanEntityUri } : {}),
            ...(normalisiertesPrefix ? { prefix: normalisiertesPrefix } : {}),
          });
        }

        const ziel = await this.loeseZielNodeFuerUserAuf({
          user: aktuell,
          fuerSchreiben: false,
        });
        return (normalisierteKeys ?? []).map((objectKey) => ({
          objectKey,
          nodeId: ziel.nodeId,
          driverId: parseQualifiedNodeId(ziel.nodeId).driverId,
          poolType: ziel.poolType,
          ownerScope: ziel.ownerScope,
          pluginId: params.manifest.id,
          entityUri: cleanEntityUri ?? null,
        }));
      },

      migrateObjects: async (migrateParams: MigrateScopeObjectsParams) => {
        const adapter = this.holeAktivenAdapter();
        if (typeof adapter.migrateObjects !== 'function') {
          throw new StoragePolicyError(
            501,
            'STORAGE_OPERATION_NOT_SUPPORTED',
            'Der aktive Storage-Provider unterstützt keine In-Scope-Migration (migrateObjects).'
          );
        }
        if (!migrateParams?.targetNodeId?.trim()) {
          throw new StoragePolicyError(
            400,
            'INVALID_STORAGE_INPUT',
            'targetNodeId ist für migrateObjects erforderlich.'
          );
        }

        const { zielNodeId } = await this.pruefeUserSchreibBerechtigung({
          userUuid: params.user.uuid,
          targetNodeId: migrateParams.targetNodeId,
        });

        const cleanEntityUri = validiereOptionaleEntityUri(migrateParams.entityUri);
        const normalisierteKeys = Array.isArray(migrateParams.objectKeys)
          ? migrateParams.objectKeys.map((k) => resolveKey(k))
          : undefined;
        const normalisiertesPrefix =
          migrateParams.prefix !== undefined || (!normalisierteKeys?.length && !cleanEntityUri)
            ? normalisierePrefixInnerhalb(prefix, migrateParams.prefix)
            : undefined;
        const cleanupDelayMinutes = clampCleanupDelay(migrateParams.cleanupDelayMinutes);

        return adapter.migrateObjects({
          ownerScope,
          pluginId: params.manifest.id,
          ...(normalisierteKeys ? { objectKeys: normalisierteKeys } : {}),
          ...(cleanEntityUri ? { entityUri: cleanEntityUri } : {}),
          ...(normalisiertesPrefix ? { prefix: normalisiertesPrefix } : {}),
          targetNodeId: zielNodeId,
          ...(cleanupDelayMinutes !== undefined ? { cleanupDelayMinutes } : {}),
        });
      },

      copyObjectsToScope: async (copyParams: CopyScopeObjectsParams) => {
        const nodeId = await holeUndPruefeUserNodeId();
        return this.kopiereObjekteUeberScopes({
          manifest: params.manifest,
          callerUser: params.user,
          sourceOwnerScope: ownerScope,
          sourceDefaultNodeId: nodeId,
          resolveSourceKey: resolveKey,
          copyParams,
        });
      },
    };
  }
}
