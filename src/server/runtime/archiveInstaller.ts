import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  SIDELINE_SDK_VERSION,
  istPrivilegierteCapability,
  type PluginManifest,
  type PluginNavigationManifest,
  type PluginRollbackErgebnis,
  type PluginUpgradeErgebnis,
  type PrivilegiertePluginPermission,
} from '../../sdk/plugin.ts';
import type { CoreServerConfig } from '../config.ts';
import type { CoreRepository, InstalliertesPluginDatensatz } from '../db/coreRepository.ts';
import type { PluginRuntimeLoader } from '../plugins/runtimeLoader.ts';

export interface TarDateiEintrag {
  pfad: string;
  daten: Buffer;
}

const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024; // 50 MiB
const MAX_BEHALTENE_ALTE_VERSIONEN = 2;
const RESERVIERTE_PUBLIC_PREFIXE = ['/api', '/admin', '/settings', '/login', '/register', '/invite', '/share', '/modul'];

/**
 * Minimalistischer USTAR-`.tar.gz`-Entpacker ohne externe Abhängigkeiten (KISS).
 */
export function entpackeTarGzBuffer(gzBuffer: Buffer): TarDateiEintrag[] {
  if (gzBuffer.length > MAX_ARCHIVE_BYTES) {
    throw new Error('Plugin-Archiv überschreitet das 50-MiB-Limit.');
  }

  const tar = zlib.gunzipSync(gzBuffer);
  const eintraege: TarDateiEintrag[] = [];
  let offset = 0;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;

    const nameRaw = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefixRaw = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const vollPfad = (prefixRaw ? `${prefixRaw}/${nameRaw}` : nameRaw).replace(/^\.\//, '');
    const sizeOktal = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const typeFlag = String.fromCharCode(header[156] || 48);
    const size = sizeOktal ? parseInt(sizeOktal, 8) : 0;

    if (!Number.isFinite(size) || size < 0) {
      throw new Error('Ungültige Dateigröße im TAR-Archiv.');
    }

    const datenStart = offset + 512;
    const datenEnde = datenStart + size;
    if (datenEnde > tar.length) {
      throw new Error('Abgeschnittenes TAR-Archiv.');
    }

    if ((typeFlag === '0' || typeFlag === '\0') && vollPfad) {
      eintraege.push({
        pfad: vollPfad,
        daten: Buffer.from(tar.subarray(datenStart, datenEnde)),
      });
    }

    const blocks = Math.ceil(size / 512);
    offset = datenStart + blocks * 512;
  }

  return eintraege;
}

/**
 * Validiert eine externe Download-URL strikt gegen SSRF (nur https:, keine privaten/lokalen Netze).
 */
export function pruefeSichereArchivUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Ungültige Archiv-URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Externe Plugin-Archive dürfen ausschließlich über https:// geladen werden.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Lokale oder interne Hosts sind für Archiv-Downloads gesperrt.');
  }

  const ipTyp = net.isIP(host);
  if (ipTyp === 4) {
    const [a, b] = host.split('.').map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      throw new Error('Private oder Link-Local-IPs sind für Archiv-Downloads gesperrt.');
    }
  } else if (ipTyp === 6) {
    if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
      throw new Error('Private IPv6-Adressen sind für Archiv-Downloads gesperrt.');
    }
  }

  return parsed;
}

const ERLAUBTE_CATALOG_KATEGORIEN = new Set([
  'core',
  'dev',
  'tactics',
  'creation',
  'organisation',
  'community',
  'data',
]);

const ERLAUBTE_NAV_SEKTIONEN = new Set([
  'overview',
  'organisation',
  'tactics',
  'creation',
  'members',
  'community',
  'tools',
]);

/**
 * Prüft ein SDK-v3.0-Manifest strikt gegen die Unified-Space-Navigations-, Taxonomie-,
 * Entity-Slot- und Sicherheitsregeln.
 */
export function validierePluginManifestV3(raw: unknown): PluginManifest {
  if (!raw || typeof raw !== 'object') {
    throw new Error('plugin.json fehlt oder ist kein gültiges JSON-Objekt.');
  }

  const m = raw as Partial<PluginManifest>;
  if (!m.id || !/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(m.id)) {
    throw new Error('Ungültige Plugin-ID im Manifest (erlaubt: a-z, 0-9, Bindestrich).');
  }
  if (!m.name?.trim() || !m.version?.trim()) {
    throw new Error('Manifest benötigt "name" und "version".');
  }
  if (!/^[a-zA-Z0-9._+-]{1,48}$/.test(m.version.trim()) || m.version.includes('..')) {
    throw new Error('Ungültige Versionsangabe im Manifest.');
  }
  if (m.sdkVersion !== SIDELINE_SDK_VERSION) {
    throw new Error(
      `Inkompatible SDK-Version "${String(m.sdkVersion)}". SidelineOS-core erfordert sdkVersion "${SIDELINE_SDK_VERSION}".`
    );
  }
  if (!m.catalogCategory || !ERLAUBTE_CATALOG_KATEGORIEN.has(String(m.catalogCategory))) {
    throw new Error(
      'Manifest benötigt eine gültige "catalogCategory" (core|dev|tactics|creation|organisation|community|data).'
    );
  }
  if (!Array.isArray(m.permissions)) {
    throw new Error('Manifest benötigt das Feld "permissions" als Array.');
  }

  const nav = m.navigation as Partial<PluginNavigationManifest> | undefined;
  if (
    !nav ||
    !['app', 'headless', 'system'].includes(String(nav.surface)) ||
    !Array.isArray(nav.scopes) ||
    nav.scopes.length === 0
  ) {
    throw new Error(
      'Manifest benötigt "navigation" mit gültigem "surface" (app|headless|system) und "scopes".'
    );
  }

  for (const s of nav.scopes) {
    if (!['user', 'space', 'global'].includes(String(s))) {
      throw new Error(`Ungültiger Scope "${String(s)}" in "navigation.scopes" (erlaubt: user|space|global).`);
    }
  }

  if (nav.surface === 'app') {
    if (!nav.section || !ERLAUBTE_NAV_SEKTIONEN.has(String(nav.section))) {
      throw new Error(
        'Fachmodule (surface: "app") benötigen eine gültige "navigation.section" (overview|organisation|tactics|creation|members|community|tools).'
      );
    }
  } else if (nav.section !== undefined && !ERLAUBTE_NAV_SEKTIONEN.has(String(nav.section))) {
    throw new Error(`Ungültige "navigation.section": "${String(nav.section)}".`);
  }

  if (nav.sidebarGroups && nav.sidebarGroups.length > 3) {
    throw new Error('Navigations-Vertrag verletzt: Maximal 3 Sidebar-Gruppen pro Plugin erlaubt.');
  }

  if (
    nav.defaultSidebarCollapsed !== undefined &&
    typeof nav.defaultSidebarCollapsed !== 'boolean'
  ) {
    throw new Error('Manifest-Feld "navigation.defaultSidebarCollapsed" muss ein Boolean sein.');
  }

  if (nav.layout !== undefined && nav.layout !== 'standard' && nav.layout !== 'wide') {
    throw new Error('Manifest-Feld "navigation.layout" erlaubt nur "standard" oder "wide".');
  }

  if (m.widgets !== undefined) {
    if (!Array.isArray(m.widgets) || m.widgets.length > 6) {
      throw new Error('Manifest-Feld "widgets" darf maximal 6 Start-Hub-Widgets deklarieren.');
    }
    for (const w of m.widgets) {
      if (!w || typeof w.id !== 'string' || !w.id.trim() || typeof w.title !== 'string' || !w.title.trim()) {
        throw new Error('Jedes Widget im Manifest benötigt eine gültige "id" und "title".');
      }
      if (!Array.isArray(w.scopes) || w.scopes.length === 0 || w.scopes.some((s) => s !== 'user' && s !== 'space')) {
        throw new Error(`Widget "${w.id}" benötigt mindestens einen gültigen Scope (user|space).`);
      }
    }
  }

  if (m.profileTabs !== undefined) {
    if (!Array.isArray(m.profileTabs) || m.profileTabs.length > 6) {
      throw new Error('Manifest-Feld "profileTabs" darf maximal 6 Profil-Tabs deklarieren.');
    }
    for (const tab of m.profileTabs) {
      if (!tab || typeof tab.id !== 'string' || !tab.id.trim() || typeof tab.label !== 'string' || !tab.label.trim()) {
        throw new Error('Jeder Profil-Tab benötigt "id", "label" und "routeSegment".');
      }
    }
  }

  const ERLAUBTE_SLOT_REGIONEN = new Set(['badge', 'header-action', 'sidebar', 'panel', 'tab']);
  if (m.entitySlots !== undefined) {
    if (!Array.isArray(m.entitySlots) || m.entitySlots.length > 8) {
      throw new Error('Manifest-Feld "entitySlots" darf maximal 8 Entity-Slots deklarieren.');
    }
    for (const slot of m.entitySlots) {
      if (
        !slot ||
        typeof slot.id !== 'string' ||
        !slot.id.trim() ||
        typeof slot.targetEntityType !== 'string' ||
        !slot.targetEntityType.trim() ||
        typeof slot.label !== 'string' ||
        !slot.label.trim()
      ) {
        throw new Error('Jeder Entity-Slot benötigt "id", "targetEntityType" und "label".');
      }
      if (slot.region !== undefined && !ERLAUBTE_SLOT_REGIONEN.has(String(slot.region))) {
        throw new Error(
          `Entity-Slot "${slot.id}" hat eine ungültige Region "${String(slot.region)}" (erlaubt: badge|header-action|sidebar|panel|tab).`
        );
      }
    }
  }

  const ERLAUBTE_ENTITY_MODES = new Set(['chip', 'card', 'embed', 'stage']);
  const ERLAUBTE_SUBJECT_MODES = new Set(['viewer', 'space', 'pin_creator', 'member']);
  if (m.entities !== undefined) {
    if (!Array.isArray(m.entities) || m.entities.length > 24) {
      throw new Error('Manifest-Feld "entities" darf maximal 24 Entity-/Preset-Deklarationen enthalten.');
    }
    for (const ent of m.entities) {
      if (
        !ent ||
        typeof ent.type !== 'string' ||
        !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(ent.type.trim()) ||
        typeof ent.label !== 'string' ||
        !ent.label.trim()
      ) {
        throw new Error('Jede Entity-Deklaration benötigt einen gültigen "type" und ein "label".');
      }
      const kind = ent.kind ?? 'item';
      if (kind !== 'item' && kind !== 'preset') {
        throw new Error(`Entity "${ent.type}" hat ungültige Art "${String(kind)}" (erlaubt: item|preset).`);
      }
      if (
        kind === 'preset' &&
        (typeof ent.presetId !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(ent.presetId.trim()))
      ) {
        throw new Error(`Preset-Entity "${ent.label}" benötigt eine gültige "presetId".`);
      }
      if (
        ent.modes !== undefined &&
        (!Array.isArray(ent.modes) ||
          ent.modes.length === 0 ||
          ent.modes.some((mode) => !ERLAUBTE_ENTITY_MODES.has(String(mode))))
      ) {
        throw new Error(`Entity "${ent.type}" enthält ungültige Darstellungsmodi (erlaubt: chip|card|embed|stage).`);
      }
      if (
        ent.scopes !== undefined &&
        (!Array.isArray(ent.scopes) ||
          ent.scopes.length === 0 ||
          ent.scopes.some((s) => s !== 'user' && s !== 'space'))
      ) {
        throw new Error(`Entity "${ent.type}" enthält ungültige Scopes (erlaubt: user|space).`);
      }
      if (
        ent.allowedSubjectModes !== undefined &&
        (!Array.isArray(ent.allowedSubjectModes) ||
          ent.allowedSubjectModes.length === 0 ||
          ent.allowedSubjectModes.some((sm) => !ERLAUBTE_SUBJECT_MODES.has(String(sm))))
      ) {
        throw new Error(
          `Preset "${ent.presetId ?? ent.type}" enthält ungültige "allowedSubjectModes" (erlaubt: viewer|space|pin_creator|member).`
        );
      }
      if (
        ent.defaultSubjectMode !== undefined &&
        !ERLAUBTE_SUBJECT_MODES.has(String(ent.defaultSubjectMode))
      ) {
        throw new Error(
          `Preset "${ent.presetId ?? ent.type}" hat einen ungültigen "defaultSubjectMode".`
        );
      }
      if (
        ent.defaultSubjectMode !== undefined &&
        Array.isArray(ent.allowedSubjectModes) &&
        !ent.allowedSubjectModes.includes(ent.defaultSubjectMode)
      ) {
        throw new Error(
          `Preset "${ent.presetId ?? ent.type}": "defaultSubjectMode" muss in "allowedSubjectModes" enthalten sein.`
        );
      }
    }
  }

  if (m.publicRoutes !== undefined) {
    if (!Array.isArray(m.publicRoutes) || m.publicRoutes.length > 6) {
      throw new Error('Manifest-Feld "publicRoutes" darf maximal 6 öffentliche Routen-Präfixe deklarieren.');
    }
    for (const pr of m.publicRoutes) {
      const prefix = typeof pr?.pathPrefix === 'string' ? pr.pathPrefix.trim() : '';
      if (!/^\/[a-z0-9][a-z0-9/_-]{0,60}$/i.test(prefix) || prefix.includes('..')) {
        throw new Error(`Ungültiger öffentlicher Routen-Präfix "${prefix}".`);
      }
      if (RESERVIERTE_PUBLIC_PREFIXE.some((r) => prefix === r || prefix.startsWith(`${r}/`))) {
        throw new Error(`Öffentlicher Routen-Präfix "${prefix}" kollidiert mit einer reservierten Core-Route.`);
      }
    }
  }

  return m as PluginManifest;
}

/** Abwärtskompatibler Alias auf die v3-Prüfung. */
export const validierePluginManifestV2 = validierePluginManifestV3;

/**
 * Berechnet beim Plugin-Upgrade sicher den Capability-Diff (#32):
 * - Bereits freigegebene privilegierte Rechte bleiben erhalten, solange sie noch angefordert werden.
 * - Neu hinzugekommene privilegierte Rechte werden NICHT still freigegeben, sondern als ausstehend markiert.
 */
export function berechneUpgradeCapabilities(params: {
  angefordert: readonly PrivilegiertePluginPermission[];
  bisherFreigegeben: readonly PrivilegiertePluginPermission[];
  autoApproveCapabilities?: boolean;
}): {
  approvedCapabilities: PrivilegiertePluginPermission[];
  pendingCapabilities: PrivilegiertePluginPermission[];
} {
  const angefordertSet = new Set(params.angefordert);
  if (params.autoApproveCapabilities) {
    return {
      approvedCapabilities: Array.from(angefordertSet),
      pendingCapabilities: [],
    };
  }

  const bisherSet = new Set(params.bisherFreigegeben);
  const approvedCapabilities: PrivilegiertePluginPermission[] = [];
  const pendingCapabilities: PrivilegiertePluginPermission[] = [];

  for (const cap of angefordertSet) {
    if (bisherSet.has(cap)) {
      approvedCapabilities.push(cap);
    } else {
      pendingCapabilities.push(cap);
    }
  }

  return { approvedCapabilities, pendingCapabilities };
}

async function existiertPfad(pfad: string): Promise<boolean> {
  try {
    await fs.stat(pfad);
    return true;
  } catch {
    return false;
  }
}

/**
 * Gehärteter Core-Archiv-Installer mit atomarem Blue/Green-Upgrade & Rollback (#32).
 */
export class MinimalArchiveInstaller {
  constructor(
    private readonly repo: CoreRepository,
    private readonly config: CoreServerConfig,
    private readonly runtimeLoader: PluginRuntimeLoader,
    private readonly fetchFn: typeof fetch = fetch
  ) {}

  private async bereinigeAlteVersionen(
    pluginId: string,
    behalten: readonly (string | null | undefined)[]
  ): Promise<void> {
    const basisRoot = path.resolve(this.config.pluginDataDir);
    const pluginDir = path.resolve(basisRoot, pluginId);
    if (!pluginDir.startsWith(basisRoot + path.sep)) return;

    const geschuetzt = new Set(behalten.filter((v): v is string => Boolean(v && v.trim())));
    const eintraege = await fs.readdir(pluginDir, { withFileTypes: true }).catch(() => []);
    const kandidaten: Array<{ name: string; mtimeMs: number }> = [];

    for (const ent of eintraege) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith('.staging-')) {
        await fs.rm(path.join(pluginDir, ent.name), { recursive: true, force: true }).catch(() => undefined);
        continue;
      }
      if (geschuetzt.has(ent.name)) continue;
      const st = await fs.stat(path.join(pluginDir, ent.name)).catch(() => null);
      kandidaten.push({ name: ent.name, mtimeMs: st?.mtimeMs ?? 0 });
    }

    kandidaten.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const verbleibendFrei = Math.max(0, MAX_BEHALTENE_ALTE_VERSIONEN - Math.max(0, geschuetzt.size - 1));
    for (const alt of kandidaten.slice(verbleibendFrei)) {
      const voll = path.resolve(pluginDir, alt.name);
      if (voll.startsWith(pluginDir + path.sep)) {
        await fs.rm(voll, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }

  async installiereAusBuffer(params: {
    archiveBuffer: Buffer;
    sourceUrl?: string | null;
    autoEnable?: boolean;
    autoApproveCapabilities?: boolean;
    erwartetePluginId?: string;
    istUpgrade?: boolean;
  }): Promise<InstalliertesPluginDatensatz> {
    const sha256 = crypto.createHash('sha256').update(params.archiveBuffer).digest('hex');
    const eintraege = entpackeTarGzBuffer(params.archiveBuffer);

    // Gemeinsamen Top-Level-Ordner (wie bei GitHub-Release-Tarballs) automatisch erkennen
    const manifestEintrag = eintraege.find(
      (e) => e.pfad === 'plugin.json' || e.pfad.endsWith('/plugin.json')
    );
    if (!manifestEintrag) {
      throw new Error('Archiv enthält keine plugin.json.');
    }

    const rootPrefix = manifestEintrag.pfad.includes('/')
      ? manifestEintrag.pfad.slice(0, manifestEintrag.pfad.lastIndexOf('/') + 1)
      : '';

    const manifest = validierePluginManifestV2(
      JSON.parse(manifestEintrag.daten.toString('utf8')) as unknown
    );

    if (params.erwartetePluginId && manifest.id !== params.erwartetePluginId) {
      throw new Error(
        `Upgrade-Archiv gehört zu Plugin "${manifest.id}", erwartet wurde "${params.erwartetePluginId}".`
      );
    }

    const vorhanden = await this.repo.findePlugin(manifest.id);
    const basisRoot = path.resolve(this.config.pluginDataDir);
    const pluginBasisDir = path.resolve(basisRoot, manifest.id);
    if (!pluginBasisDir.startsWith(basisRoot + path.sep)) {
      throw new Error('Ungültiges Zielverzeichnis für Plugin-Installation.');
    }

    await fs.mkdir(pluginBasisDir, { recursive: true });

    // [1] Atomares Staging-Entpacken: Live-Verzeichnis bleibt bei Fehlern 100 % unberührt (#32)
    const stagingName = `.staging-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const stagingDir = path.resolve(pluginBasisDir, stagingName);
    await fs.mkdir(stagingDir, { recursive: true });

    let zielVerzeichnis: string | null = null;
    try {
      for (const eintrag of eintraege) {
        const rel =
          rootPrefix && eintrag.pfad.startsWith(rootPrefix)
            ? eintrag.pfad.slice(rootPrefix.length)
            : eintrag.pfad;
        if (!rel || rel.includes('..') || path.isAbsolute(rel)) continue;

        const vollPfad = path.resolve(stagingDir, rel);
        if (!vollPfad.startsWith(stagingDir + path.sep)) {
          throw new Error(`Path-Traversal im Plugin-Archiv blockiert: ${eintrag.pfad}`);
        }
        await fs.mkdir(path.dirname(vollPfad), { recursive: true });
        await fs.writeFile(vollPfad, eintrag.daten);
      }

      // Eindeutigen Zielordner bestimmen (vermeidet In-Place-Löschung & Node-ESM-Cache-Kollisionen)
      let zielDirName = manifest.version;
      if (
        vorhanden?.activeInstallDir === zielDirName ||
        (await existiertPfad(path.resolve(pluginBasisDir, zielDirName)))
      ) {
        zielDirName = `${manifest.version}-${Date.now()}`;
      }
      zielVerzeichnis = path.resolve(pluginBasisDir, zielDirName);
      if (!zielVerzeichnis.startsWith(pluginBasisDir + path.sep)) {
        throw new Error('Ungültiges Zielverzeichnis für Plugin-Version.');
      }

      await fs.rename(stagingDir, zielVerzeichnis);

      // [2] Capability-Diff: Bestehende Freigaben behalten, neue privilegierte Rechte als ausstehend markieren
      const angefordertePrivilegien = manifest.permissions.filter(istPrivilegierteCapability);
      const { approvedCapabilities, pendingCapabilities } = vorhanden
        ? berechneUpgradeCapabilities({
            angefordert: angefordertePrivilegien,
            bisherFreigegeben: vorhanden.approvedCapabilities,
            autoApproveCapabilities: params.autoApproveCapabilities,
          })
        : {
            approvedCapabilities: params.autoApproveCapabilities ? angefordertePrivilegien : [],
            pendingCapabilities: params.autoApproveCapabilities ? [] : angefordertePrivilegien,
          };

      const nextEnabled =
        vorhanden && params.istUpgrade && params.autoEnable === undefined
          ? vorhanden.enabledGlobally
          : params.autoEnable !== undefined
            ? Boolean(params.autoEnable)
            : Boolean(vorhanden?.enabledGlobally);

      // [3] Atomarer DB-Switch + Live-Backend-Load mit automatischem Rollback bei Ladefehler
      const gespeichert = await this.repo.speichereInstalliertesPlugin({
        manifest,
        enabledGlobally: nextEnabled,
        approvedCapabilities,
        pendingCapabilities,
        activeInstallDir: zielDirName,
        previousVersion: vorhanden ? vorhanden.version : null,
        previousInstallDir: vorhanden ? vorhanden.activeInstallDir : null,
        sourceUrl: params.sourceUrl ?? null,
        sha256,
      });

      if (gespeichert.enabledGlobally) {
        try {
          await this.runtimeLoader.ladeBackendPlugin(
            gespeichert.pluginId,
            gespeichert.activeInstallDir
          );
        } catch (loadErr) {
          // Sofortiger Rollback auf vorherige Live-Version, falls das neue Bundle nicht startet
          if (vorhanden) {
            await this.repo.speichereInstalliertesPlugin({
              manifest: vorhanden.manifest,
              enabledGlobally: vorhanden.enabledGlobally,
              approvedCapabilities: vorhanden.approvedCapabilities,
              pendingCapabilities: vorhanden.pendingCapabilities,
              activeInstallDir: vorhanden.activeInstallDir,
              previousVersion: vorhanden.previousVersion,
              previousInstallDir: vorhanden.previousInstallDir,
              sourceUrl: vorhanden.sourceUrl,
              sha256: vorhanden.sha256,
            });
            if (vorhanden.enabledGlobally) {
              await this.runtimeLoader
                .ladeBackendPlugin(vorhanden.pluginId, vorhanden.activeInstallDir)
                .catch(() => undefined);
            }
          }
          await fs.rm(zielVerzeichnis, { recursive: true, force: true }).catch(() => undefined);
          throw new Error(
            `Neues Plugin-Bundle konnte nicht geladen werden (Rollback ausgeführt): ${
              loadErr instanceof Error ? loadErr.message : String(loadErr)
            }`
          );
        }
      }

      // [4] Alte Versionen aufräumen (aktive + vorherige Version behalten)
      await this.bereinigeAlteVersionen(gespeichert.pluginId, [
        gespeichert.activeInstallDir,
        gespeichert.previousInstallDir,
      ]);

      return gespeichert;
    } catch (err) {
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
      throw err;
    }
  }

  async installiereAusUrl(
    rawUrl: string,
    optionen: {
      autoEnable?: boolean;
      autoApproveCapabilities?: boolean;
      erwartetePluginId?: string;
      istUpgrade?: boolean;
    } = {}
  ): Promise<InstalliertesPluginDatensatz> {
    const url = pruefeSichereArchivUrl(rawUrl);
    const antwort = await this.fetchFn(url.toString(), {
      headers: { Accept: 'application/octet-stream' },
    });
    if (!antwort.ok) {
      throw new Error(`Archiv-Download fehlgeschlagen (HTTP ${antwort.status}).`);
    }
    const arrayBuffer = await antwort.arrayBuffer();
    return this.installiereAusBuffer({
      archiveBuffer: Buffer.from(arrayBuffer),
      sourceUrl: url.toString(),
      ...optionen,
    });
  }

  /**
   * Atomares Blue/Green-Upgrade eines bestehenden Plugins (#32).
   * Behält Daten, Scope-Aktivierungen und bereits freigegebene Capabilities.
   */
  async upgradePlugin(
    pluginId: string,
    source: {
      archiveBuffer?: Buffer | Uint8Array;
      archiveUrl?: string;
      sourceLabel?: string;
      autoApproveCapabilities?: boolean;
    }
  ): Promise<PluginUpgradeErgebnis> {
    const vorhanden = await this.repo.findePlugin(pluginId);
    if (!vorhanden) {
      throw new Error(`Plugin "${pluginId}" ist nicht installiert und kann nicht aktualisiert werden.`);
    }

    let gespeichert: InstalliertesPluginDatensatz;
    if (source.archiveBuffer) {
      gespeichert = await this.installiereAusBuffer({
        archiveBuffer: Buffer.from(source.archiveBuffer),
        sourceUrl: source.sourceLabel ?? 'upgrade:upload',
        erwartetePluginId: pluginId,
        istUpgrade: true,
        autoApproveCapabilities: source.autoApproveCapabilities,
      });
    } else if (source.archiveUrl?.trim()) {
      gespeichert = await this.installiereAusUrl(source.archiveUrl.trim(), {
        erwartetePluginId: pluginId,
        istUpgrade: true,
        autoApproveCapabilities: source.autoApproveCapabilities,
      });
    } else {
      throw new Error('Für ein Plugin-Upgrade wird ein Archiv (Buffer) oder eine https://-URL benötigt.');
    }

    return {
      pluginId: gespeichert.pluginId,
      version: gespeichert.version,
      previousVersion: gespeichert.previousVersion,
      approvedCapabilities: gespeichert.approvedCapabilities,
      pendingCapabilities: gespeichert.pendingCapabilities,
      reloadRequired: true,
    };
  }

  /**
   * Sofortiger Blue/Green-Rollback auf die vorherige installierte Plugin-Version (#32).
   */
  async rollbackPlugin(pluginId: string): Promise<PluginRollbackErgebnis> {
    const vorhanden = await this.repo.findePlugin(pluginId);
    if (!vorhanden) {
      throw new Error(`Plugin "${pluginId}" nicht gefunden.`);
    }
    const zielDirName = vorhanden.previousInstallDir ?? vorhanden.previousVersion;
    if (!zielDirName || !vorhanden.previousVersion) {
      throw new Error(`Für Plugin "${pluginId}" ist keine vorherige Version für einen Rollback vorhanden.`);
    }

    const zielPfad = this.runtimeLoader.loesePluginVersionVerzeichnisAuf(pluginId, zielDirName);
    if (!zielPfad || !(await existiertPfad(path.join(zielPfad, 'plugin.json')))) {
      throw new Error(
        `Dateien der Vorgängerversion (${vorhanden.previousVersion}) sind nicht mehr auf dem Datenträger vorhanden.`
      );
    }

    const altesManifest = validierePluginManifestV2(
      JSON.parse(await fs.readFile(path.join(zielPfad, 'plugin.json'), 'utf8')) as unknown
    );
    const erlaubteAltCaps = new Set(altesManifest.permissions.filter(istPrivilegierteCapability));
    const behaltenApproved = vorhanden.approvedCapabilities.filter((c) => erlaubteAltCaps.has(c));

    const aktualisiert = await this.repo.aktualisierePluginStatus(pluginId, {
      version: altesManifest.version,
      previousVersion: vorhanden.version,
      activeInstallDir: zielDirName,
      previousInstallDir: vorhanden.activeInstallDir,
      manifest: altesManifest,
      approvedCapabilities: behaltenApproved,
      pendingCapabilities: [],
      lastError: null,
    });

    if (!aktualisiert) {
      throw new Error(`Rollback für Plugin "${pluginId}" konnte nicht gespeichert werden.`);
    }

    if (aktualisiert.enabledGlobally) {
      await this.runtimeLoader.ladeBackendPlugin(pluginId, aktualisiert.activeInstallDir);
    }

    return {
      pluginId,
      version: aktualisiert.version,
      rolledBackFromVersion: vorhanden.version,
      reloadRequired: true,
      dbHinweis:
        'Code und Manifest wurden zurückgerollt. Vorwärtsgerichtete Datenbankmigrationen des Plugins werden nicht automatisch rückgängig gemacht.',
    };
  }

  async deinstallierePlugin(pluginId: string): Promise<boolean> {
    this.runtimeLoader.entladeBackendPlugin(pluginId);
    const geloescht = await this.repo.loescheInstalliertesPlugin(pluginId);
    if (geloescht) {
      const basisRoot = path.resolve(this.config.pluginDataDir);
      const pluginDir = path.resolve(basisRoot, pluginId);
      if (pluginDir.startsWith(basisRoot + path.sep)) {
        await fs.rm(pluginDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
    return geloescht;
  }

  /**
   * ENV-Bootstrap (`CORE_BOOTSTRAP_PLUGINS`): installiert kommagetrennte lokale `.tar.gz`-Dateien
   * oder sichere `https://`-Archive idempotent beim Serverstart.
   */
  async bootstrapAusEnv(): Promise<{ installiert: string[]; fehler: Array<{ quelle: string; fehler: string }> }> {
    const installiert: string[] = [];
    const fehler: Array<{ quelle: string; fehler: string }> = [];

    for (const quelle of this.config.coreBootstrapPlugins) {
      try {
        if (quelle.startsWith('https://')) {
          const res = await this.installiereAusUrl(quelle, {
            autoEnable: true,
            autoApproveCapabilities: true,
          });
          installiert.push(res.pluginId);
        } else {
          const aufgeloest = path.resolve(quelle);
          const buffer = await fs.readFile(aufgeloest);
          const res = await this.installiereAusBuffer({
            archiveBuffer: buffer,
            sourceUrl: `file:${path.basename(aufgeloest)}`,
            autoEnable: true,
            autoApproveCapabilities: true,
          });
          installiert.push(res.pluginId);
        }
      } catch (err) {
        fehler.push({
          quelle,
          fehler: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return { installiert, fehler };
  }
}
