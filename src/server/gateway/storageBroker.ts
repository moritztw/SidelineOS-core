import {
  parseQualifiedNodeId,
  type PluginManifest,
  type PluginStorageScope,
  type RegisteredStorageDriverInfo,
  type StorageDriverAdapter,
  type StorageDriverNodeDescriptor,
  type StorageMultipartPartRef,
  type StorageNodeOwnerScope,
  type StorageProviderAdapter,
} from '../../sdk/plugin.ts';
import type { BenutzerKonto, SpaceKontext } from '../../shared/types.ts';
import type { CoreServerConfig } from '../config.ts';
import type { CoreRepository } from '../db/coreRepository.ts';

export { parseQualifiedNodeId };

const GUELTIGE_DRIVER_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

export class StoragePolicyError extends Error {
  constructor(
    public readonly status: number,
    public readonly code:
      | 'NO_STORAGE_PROVIDER'
      | 'SPACE_ARCHIVED'
      | 'SPACE_LOCKED'
      | 'STORAGE_QUOTA_EXCEEDED'
      | 'STORAGE_NODE_SCOPE_MISMATCH'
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

/**
 * Abstrakter, speicherort-agnostischer Core-Storage-Broker (v0.3.0 / Unified Spaces):
 * - Erzwingt Mandanten-/Plugin-Präfixe (inkl. Legacy-v0.2-Kompatibilität),
 *   ARCHIVED (409) & LOCKED (423) Schreibsperren, Pool-Vererbung (`inherit_parent` -> `own`),
 *   optionale Kind-Space-Unterkontingente und BYO-Node-Isolation (`space:<id>` / `user:<uuid>`).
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

  private async ermittleNodeOwnerScope(
    rawNodeId: string
  ): Promise<{ gefunden: boolean; ownerScope: StorageNodeOwnerScope }> {
    const clean = rawNodeId.trim() || 'default';
    if (clean === 'default') {
      return { gefunden: true, ownerScope: 'system' };
    }
    const { driverId, nodeId } = parseQualifiedNodeId(clean);
    if (driverId) {
      const driver = this.drivers.get(driverId)?.adapter;
      if (!driver) {
        return { gefunden: false, ownerScope: 'system' };
      }
      const nodes = await driver.listNodes().catch(() => []);
      const treffer = nodes.find((n) => n.qualifiedNodeId === clean || n.nodeId === nodeId);
      if (!treffer) {
        return { gefunden: false, ownerScope: 'system' };
      }
      return { gefunden: true, ownerScope: treffer.ownerScope ?? 'system' };
    }

    if (this.drivers.size === 0) {
      return { gefunden: true, ownerScope: 'system' };
    }
    for (const { adapter } of this.drivers.values()) {
      const nodes = await adapter.listNodes().catch(() => []);
      const treffer = nodes.find((n) => n.qualifiedNodeId === clean || n.nodeId === clean);
      if (treffer) {
        return { gefunden: true, ownerScope: treffer.ownerScope ?? 'system' };
      }
    }
    return { gefunden: false, ownerScope: 'system' };
  }

  async pruefeNodeScopeUndErmittleByo(params: {
    nodeId: string;
    erlaubterOwnerScope: `user:${string}` | `space:${string}`;
  }): Promise<{ istByoNode: boolean; ownerScope: StorageNodeOwnerScope }> {
    const { ownerScope } = await this.ermittleNodeOwnerScope(params.nodeId);
    if (ownerScope !== 'system' && ownerScope !== params.erlaubterOwnerScope) {
      throw new StoragePolicyError(
        403,
        'STORAGE_NODE_SCOPE_MISMATCH',
        'Zugriff auf einen fremden BYO-Storage-Node wurde verweigert.'
      );
    }
    return {
      istByoNode: ownerScope === params.erlaubterOwnerScope,
      ownerScope,
    };
  }

  async pruefeSelfServiceNodeZuweisung(params: {
    nodeId: string;
    erlaubterOwnerScope: `user:${string}` | `space:${string}`;
  }): Promise<void> {
    const clean = params.nodeId.trim();
    if (clean === 'default') return;
    const { gefunden, ownerScope } = await this.ermittleNodeOwnerScope(clean);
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
      const { gefunden, ownerScope } = await this.ermittleNodeOwnerScope(nodeId);
      return gefunden && ownerScope === erlaubterOwnerScope;
    } catch {
      return false;
    }
  }

  private async pruefeSpaceSchreibBerechtigung(params: {
    spaceId: string;
    additionalBytes?: number;
  }): Promise<{ space: SpaceKontext; poolSpace: SpaceKontext }> {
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
    const { istByoNode } = await this.pruefeNodeScopeUndErmittleByo({
      nodeId: poolSpace.speicher.nodeId,
      erlaubterOwnerScope: `space:${poolSpace.id}`,
    });

    const extra = Math.max(0, Math.floor(params.additionalBytes ?? 0));

    // Pool-Limit prüfen (bei eigenem BYO-Node trägt der Space die Kosten selbst)
    if (!istByoNode && poolSpace.speicher.quotaBytes !== null) {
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
    if (space.id !== poolSpace.id && space.speicher.quotaBytes !== null) {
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

    return { space, poolSpace };
  }

  erstelleSpacePluginScope(params: {
    space: SpaceKontext;
    manifest: PluginManifest;
  }): PluginStorageScope {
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
      getSignedUploadUrl: async ({ objectPath, contentType, fileSizeBytes, expiresInSeconds }) => {
        const adapter = this.holeAktivenAdapter();
        const meta = validiereUploadMetadaten({
          contentType,
          fileSizeBytes,
          maxUploadBytes: this.config.maxUploadBytes,
        });
        const { space, poolSpace } = await this.pruefeSpaceSchreibBerechtigung({
          spaceId: params.space.id,
          additionalBytes: meta.fileSizeBytes,
        });
        const key = resolveKey(objectPath);
        const ergebnis = await adapter.presignUpload({
          nodeId: poolSpace.speicher.nodeId,
          key,
          contentType: meta.contentType,
          expiresInSeconds: clampAblaufzeit(expiresInSeconds),
        });
        if (meta.fileSizeBytes > 0) {
          await this.repo.passeSpaceSpeicherVerbrauchAn(poolSpace.id, meta.fileSizeBytes);
          if (space.id !== poolSpace.id) {
            await this.repo.passeSpaceSpeicherVerbrauchAn(space.id, meta.fileSizeBytes);
          }
        }
        return ergebnis;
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

      initiateMultipartUpload: async ({ objectPath, contentType, fileSizeBytes }) => {
        const adapter = this.holeAktivenAdapter();
        const meta = validiereUploadMetadaten({
          contentType,
          fileSizeBytes,
          maxUploadBytes: this.config.maxUploadBytes,
        });
        const { space, poolSpace } = await this.pruefeSpaceSchreibBerechtigung({
          spaceId: params.space.id,
          additionalBytes: meta.fileSizeBytes,
        });
        const key = resolveKey(objectPath);
        const init = await adapter.initiateMultipartUpload({
          nodeId: poolSpace.speicher.nodeId,
          key,
          contentType: meta.contentType,
        });
        if (meta.fileSizeBytes > 0) {
          await this.repo.passeSpaceSpeicherVerbrauchAn(poolSpace.id, meta.fileSizeBytes);
          if (space.id !== poolSpace.id) {
            await this.repo.passeSpaceSpeicherVerbrauchAn(space.id, meta.fileSizeBytes);
          }
        }
        return {
          uploadId: init.uploadId,
          key: init.key,
          maxFileSizeBytes: this.config.maxUploadBytes,
        };
      },

      getSignedMultipartPartUrl: async ({ objectPath, uploadId, partNumber, expiresInSeconds }) => {
        const adapter = this.holeAktivenAdapter();
        if (!uploadId?.trim() || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
          throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültige Multipart-Parameter.');
        }
        const { poolSpace } = await this.pruefeSpaceSchreibBerechtigung({
          spaceId: params.space.id,
        });
        const key = resolveKey(objectPath);
        return adapter.presignMultipartPart({
          nodeId: poolSpace.speicher.nodeId,
          key,
          uploadId: uploadId.trim(),
          partNumber,
          expiresInSeconds: clampAblaufzeit(expiresInSeconds),
        });
      },

      completeMultipartUpload: async ({ objectPath, uploadId, parts }) => {
        const adapter = this.holeAktivenAdapter();
        if (!uploadId?.trim() || !Array.isArray(parts) || parts.length === 0) {
          throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Multipart-Parts fehlen.');
        }
        const { poolSpace } = await this.pruefeSpaceSchreibBerechtigung({
          spaceId: params.space.id,
        });
        const key = resolveKey(objectPath);
        return adapter.completeMultipartUpload({
          nodeId: poolSpace.speicher.nodeId,
          key,
          uploadId: uploadId.trim(),
          parts: parts as StorageMultipartPartRef[],
        });
      },

      abortMultipartUpload: async ({ objectPath, uploadId }) => {
        const adapter = this.holeAktivenAdapter();
        const poolSpace = await holePoolFuerLesen();
        const key = resolveKey(objectPath);
        await adapter.abortMultipartUpload({
          nodeId: poolSpace.speicher.nodeId,
          key,
          uploadId: uploadId.trim(),
        });
      },

      deleteObject: async (objectPath, estimatedBytes) => {
        const adapter = this.holeAktivenAdapter();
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
    };
  }

  private async pruefeUserSchreibBerechtigung(params: {
    userUuid: string;
    additionalBytes?: number;
  }): Promise<BenutzerKonto> {
    const gefunden = await this.repo.findeBenutzerNachUuid(params.userUuid);
    if (!gefunden || gefunden.konto.accountStatus !== 'ACTIVE') {
      throw new StoragePolicyError(404, 'INVALID_STORAGE_INPUT', 'Benutzerkonto nicht gefunden oder gesperrt.');
    }
    const speicher = gefunden.konto.speicher;
    const nodeId = speicher?.nodeId ?? 'default';
    const { istByoNode } = await this.pruefeNodeScopeUndErmittleByo({
      nodeId,
      erlaubterOwnerScope: `user:${gefunden.konto.uuid}`,
    });

    const extra = Math.max(0, Math.floor(params.additionalBytes ?? 0));
    if (!istByoNode && speicher && speicher.quotaBytes !== null) {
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
    return gefunden.konto;
  }

  erstelleUserPluginScope(params: {
    user: BenutzerKonto;
    manifest: PluginManifest;
  }): PluginStorageScope {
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

    const holeUndPruefeUserNodeId = async (): Promise<string> => {
      const aktuell = await this.repo.findeBenutzerNachUuid(params.user.uuid);
      const nodeId = aktuell?.konto.speicher?.nodeId ?? params.user.speicher?.nodeId ?? 'default';
      await this.pruefeNodeScopeUndErmittleByo({
        nodeId,
        erlaubterOwnerScope: `user:${params.user.uuid}`,
      });
      return nodeId;
    };

    return {
      prefix,
      getSignedUploadUrl: async ({ objectPath, contentType, fileSizeBytes, expiresInSeconds }) => {
        const adapter = this.holeAktivenAdapter();
        const meta = validiereUploadMetadaten({
          contentType,
          fileSizeBytes,
          maxUploadBytes: this.config.maxUploadBytes,
        });
        const user = await this.pruefeUserSchreibBerechtigung({
          userUuid: params.user.uuid,
          additionalBytes: meta.fileSizeBytes,
        });
        const key = resolveKey(objectPath);
        const ergebnis = await adapter.presignUpload({
          nodeId: user.speicher?.nodeId ?? 'default',
          key,
          contentType: meta.contentType,
          expiresInSeconds: clampAblaufzeit(expiresInSeconds),
        });
        if (meta.fileSizeBytes > 0) {
          await this.repo.passeUserSpeicherVerbrauchAn(user.uuid, meta.fileSizeBytes);
        }
        return ergebnis;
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

      initiateMultipartUpload: async ({ objectPath, contentType, fileSizeBytes }) => {
        const adapter = this.holeAktivenAdapter();
        const meta = validiereUploadMetadaten({
          contentType,
          fileSizeBytes,
          maxUploadBytes: this.config.maxUploadBytes,
        });
        const user = await this.pruefeUserSchreibBerechtigung({
          userUuid: params.user.uuid,
          additionalBytes: meta.fileSizeBytes,
        });
        const key = resolveKey(objectPath);
        const init = await adapter.initiateMultipartUpload({
          nodeId: user.speicher?.nodeId ?? 'default',
          key,
          contentType: meta.contentType,
        });
        if (meta.fileSizeBytes > 0) {
          await this.repo.passeUserSpeicherVerbrauchAn(user.uuid, meta.fileSizeBytes);
        }
        return {
          uploadId: init.uploadId,
          key: init.key,
          maxFileSizeBytes: this.config.maxUploadBytes,
        };
      },

      getSignedMultipartPartUrl: async ({ objectPath, uploadId, partNumber, expiresInSeconds }) => {
        const adapter = this.holeAktivenAdapter();
        if (!uploadId?.trim() || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
          throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Ungültige Multipart-Parameter.');
        }
        const user = await this.pruefeUserSchreibBerechtigung({ userUuid: params.user.uuid });
        const key = resolveKey(objectPath);
        return adapter.presignMultipartPart({
          nodeId: user.speicher?.nodeId ?? 'default',
          key,
          uploadId: uploadId.trim(),
          partNumber,
          expiresInSeconds: clampAblaufzeit(expiresInSeconds),
        });
      },

      completeMultipartUpload: async ({ objectPath, uploadId, parts }) => {
        const adapter = this.holeAktivenAdapter();
        if (!uploadId?.trim() || !Array.isArray(parts) || parts.length === 0) {
          throw new StoragePolicyError(400, 'INVALID_STORAGE_INPUT', 'Multipart-Parts fehlen.');
        }
        const user = await this.pruefeUserSchreibBerechtigung({ userUuid: params.user.uuid });
        const key = resolveKey(objectPath);
        return adapter.completeMultipartUpload({
          nodeId: user.speicher?.nodeId ?? 'default',
          key,
          uploadId: uploadId.trim(),
          parts: parts as StorageMultipartPartRef[],
        });
      },

      abortMultipartUpload: async ({ objectPath, uploadId }) => {
        const adapter = this.holeAktivenAdapter();
        const nodeId = await holeUndPruefeUserNodeId();
        const key = resolveKey(objectPath);
        await adapter.abortMultipartUpload({
          nodeId,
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
    };
  }
}
