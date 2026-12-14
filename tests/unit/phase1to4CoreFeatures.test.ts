import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import zlib from 'node:zlib';
import {
  SIDELINE_SDK_VERSION,
  definiereBackendPlugin,
  type PluginManifest,
  type StorageProviderAdapter,
} from '../../src/sdk/plugin.ts';
import {
  baueAppAnsichtPfad,
  parseBrowserPfad,
  passtOeffentlicheRoutePraefix,
} from '../../src/core/navigation.ts';
import {
  formatSidelineUri,
  loeseSidelineUriAuf,
  parseSidelineUri,
} from '../../src/shared/sidelineUri.ts';
import { erstelleCoreApp } from '../../src/server/app.ts';
import { bootstrapCoreInstance } from '../../src/server/bootstrap.ts';
import { loadCoreConfig } from '../../src/server/config.ts';
import { erstelleDatenbankClient, type CoreDatabaseClient } from '../../src/server/db/client.ts';
import { hashPasswort } from '../../src/server/security.ts';
import {
  MaintenanceAndUpdateService,
  validiereUpdateZielRef,
  vergleicheSemver,
} from '../../src/server/services/maintenanceAndUpdateService.ts';

/** Erzeugt ein USTAR-.tar.gz-Archiv im Speicher für reproduzierbare Blue/Green-Tests. */
function erstelleTarGz(dateien: Array<{ pfad: string; inhalt: string }>): Buffer {
  const bloecke: Buffer[] = [];
  for (const datei of dateien) {
    const daten = Buffer.from(datei.inhalt, 'utf8');
    const header = Buffer.alloc(512, 0);
    header.write(datei.pfad, 0, Math.min(100, Buffer.byteLength(datei.pfad)), 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(`${daten.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
    header.write('00000000000\0', 136, 12, 'ascii');
    header.write('        ', 148, 8, 'ascii');
    header[156] = 48;
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');

    let checksum = 0;
    for (let i = 0; i < 512; i += 1) checksum += header[i];
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');

    bloecke.push(header, daten);
    const rest = daten.length % 512;
    if (rest > 0) bloecke.push(Buffer.alloc(512 - rest, 0));
  }
  bloecke.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(bloecke));
}

function erstelleMockStorageProvider(): StorageProviderAdapter {
  return {
    providerId: 'mock-user-pool',
    label: 'Mock User Pool S3',
    async presignUpload({ nodeId, key, expiresInSeconds }) {
      return { url: `https://${nodeId}.storage.test/${key}`, key, expiresIn: expiresInSeconds };
    },
    async presignDownload({ nodeId, key, expiresInSeconds }) {
      return { url: `https://${nodeId}.storage.test/${key}?dl=1`, key, expiresIn: expiresInSeconds };
    },
    async initiateMultipartUpload({ key }) {
      return { uploadId: 'mp-user-1', key };
    },
    async presignMultipartPart({ nodeId, key, partNumber, expiresInSeconds }) {
      return {
        url: `https://${nodeId}.storage.test/${key}?p=${partNumber}`,
        key,
        partNumber,
        expiresIn: expiresInSeconds,
      };
    },
    async completeMultipartUpload({ key }) {
      return { key, etag: '"etag-u1"' };
    },
    async abortMultipartUpload() {},
    async deleteObject() {},
  };
}

describe('Phasen 1–4: Blue/Green-Upgrade (#32), Wartung & Self-Update (#34), Multi-Scope (#31) & Extension-Points (#33)', () => {
  let db: CoreDatabaseClient;
  let tempDir: string;
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let appBundle: ReturnType<typeof erstelleCoreApp>;
  let testConfig: ReturnType<typeof loadCoreConfig>;
  let sysadminToken = '';
  let sysadminUuid = '';

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sideline-p14-test-'));
    testConfig = loadCoreConfig({
      NODE_ENV: 'test',
      DATABASE_URL: '',
      PGLITE_DATA_DIR: 'memory://',
      PLUGIN_DATA_DIR: path.join(tempDir, 'plugins'),
      MAINTENANCE_DATA_DIR: path.join(tempDir, 'maintenance'),
      SESSION_SECRET: 'phase-1-bis-4-test-secret-mindestens-32-zeichen',
    });
    const config = testConfig;
    db = await erstelleDatenbankClient(config);
    await bootstrapCoreInstance(db, config);
    appBundle = erstelleCoreApp({ db, config });

    const sysadmin = await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'sys_ops',
        vollerName: 'Sys Ops',
        email: 'sys-ops@test.de',
        istSysadmin: true,
      },
      hashPasswort('Geheim1234!')
    );
    sysadminUuid = sysadmin.uuid;

    const server = http.createServer(appBundle.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Test-Server-Port fehlt.');
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));

    const login = (await fetch(`${baseUrl}/api/v2/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'sys_ops', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };
    sysadminToken = login.token;
  });

  after(async () => {
    await closeServer();
    await db.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('Phase 1 (#32): führt Blue/Green-Plugin-Upgrade atomar aus, behält Freigaben, merkt neue Capabilities und unterstützt Rollback', async () => {
    const manifestV1: PluginManifest = {
      id: 'notes-bg',
      name: 'Notizen',
      kurzbeschreibung: 'Blue/Green-Testplugin v1',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.2.0',
      icon: 'layers',
      permissions: ['db:plugin-schema', 'core:org-manage'],
      navigation: { surface: 'app', scopes: ['user'] },
    };

    const serverV1 = `
export default {
  manifest: ${JSON.stringify(manifestV1)},
  async handleRequest() {
    return { status: 200, body: { version: '1.0.0' } };
  },
};
`;

    const archivV1 = erstelleTarGz([
      { pfad: 'notes-bg/plugin.json', inhalt: JSON.stringify(manifestV1) },
      { pfad: 'notes-bg/dist/server.mjs', inhalt: serverV1 },
    ]);

    const installiert = await appBundle.archiveInstaller.installiereAusBuffer({
      archiveBuffer: archivV1,
      autoEnable: true,
      autoApproveCapabilities: true,
    });
    assert.equal(installiert.version, '1.0.0');
    assert.deepEqual(installiert.approvedCapabilities, ['core:org-manage']);
    assert.ok(installiert.activeInstallDir);

    // 1) Defektes Archiv beim Upgrade darf die laufende v1 nicht zerstören
    const defektArchiv = erstelleTarGz([
      {
        pfad: 'notes-bg/plugin.json',
        inhalt: JSON.stringify({ ...manifestV1, version: '1.1.0' }),
      },
      {
        pfad: 'notes-bg/dist/server.mjs',
        inhalt: 'export default {{{ KAPUTTER SYNTAX;',
      },
    ]);
    await assert.rejects(() =>
      appBundle.archiveInstaller.upgradePlugin('notes-bg', { archiveBuffer: defektArchiv })
    );
    const nachFehler = await appBundle.repo.findePlugin('notes-bg');
    assert.equal(nachFehler?.version, '1.0.0');

    // 2) Sauberes Upgrade v1 -> v2 mit neuer privilegierter Capability `public:routes`
    const manifestV2: PluginManifest = {
      ...manifestV1,
      version: '2.0.0',
      permissions: ['db:plugin-schema', 'core:org-manage', 'public:routes'],
    };
    const serverV2 = `
export default {
  manifest: ${JSON.stringify(manifestV2)},
  async handleRequest() {
    return { status: 200, body: { version: '2.0.0' } };
  },
};
`;
    const archivV2 = erstelleTarGz([
      { pfad: 'notes-bg/plugin.json', inhalt: JSON.stringify(manifestV2) },
      { pfad: 'notes-bg/dist/server.mjs', inhalt: serverV2 },
    ]);

    const upgradeRes = await fetch(`${baseUrl}/api/v2/admin/system/plugins/notes-bg/upgrade`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        archiveBase64: archivV2.toString('base64'),
        fileName: 'notes-bg-2.0.0.tar.gz',
      }),
    });
    assert.equal(upgradeRes.status, 200);
    const upgradeBody = (await upgradeRes.json()) as {
      plugin: {
        version: string;
        previousVersion: string | null;
        approvedCapabilities: string[];
        pendingCapabilities: string[];
        activeInstallDir: string | null;
        previousInstallDir: string | null;
      };
    };
    assert.equal(upgradeBody.plugin.version, '2.0.0');
    assert.equal(upgradeBody.plugin.previousVersion, '1.0.0');
    assert.deepEqual(upgradeBody.plugin.approvedCapabilities, ['core:org-manage']);
    assert.deepEqual(upgradeBody.plugin.pendingCapabilities, ['public:routes']);
    assert.notEqual(upgradeBody.plugin.activeInstallDir, upgradeBody.plugin.previousInstallDir);

    // 3) Rollback stellt v1 inkl. Backend-Handler wieder her
    const rollbackRes = await fetch(`${baseUrl}/api/v2/admin/system/plugins/notes-bg/rollback`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${sysadminToken}` },
    });
    assert.equal(rollbackRes.status, 200);
    const rollbackBody = (await rollbackRes.json()) as {
      plugin: { version: string; previousVersion: string | null };
    };
    assert.equal(rollbackBody.plugin.version, '1.0.0');
    assert.equal(rollbackBody.plugin.previousVersion, '2.0.0');

    // Aktiviertes Plugin im user-Scope liefert über Gateway wieder v1
    await appBundle.repo.setzeScopeModulAktiv('user', sysadminUuid, 'notes-bg', true);
    const gwRes = await fetch(`${baseUrl}/api/v2/plugins/notes-bg/me/ping`, {
      headers: { Authorization: `Bearer ${sysadminToken}` },
    });
    assert.equal(gwRes.status, 200);
    const gwBody = (await gwRes.json()) as { version: string };
    assert.equal(gwBody.version, '1.0.0');
  });

  it('Phase 1 & 4 (#34): Wartungsmodus sperrt normale Nutzer mit 503, lässt Sysadmin durch; Self-Update prüft Ref & Pre-Flight', async () => {
    // 1) Strenge Ref-Validierung & SemVer-Vergleich
    assert.equal(validiereUpdateZielRef('v0.3.0'), 'v0.3.0');
    assert.equal(validiereUpdateZielRef('dev'), 'dev');
    assert.throws(() => validiereUpdateZielRef('--exec=sh'));
    assert.throws(() => validiereUpdateZielRef('v0.3.0; rm -rf /'));
    assert.throws(() => validiereUpdateZielRef('../main'));
    assert.ok(vergleicheSemver('0.2.0', 'v0.3.0') > 0);
    assert.equal(vergleicheSemver('0.2.0', 'v0.2.0'), 0);

    // 2) ETag-Caching bei pruefeGitHubRelease
    let fetchAufrufe = 0;
    const mockFetch: typeof fetch = async (_url, init) => {
      fetchAufrufe += 1;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (headers['If-None-Match'] === '"etag-release-1"') {
        return new Response(null, { status: 304 });
      }
      return new Response(
        JSON.stringify({
          tag_name: 'v0.4.0',
          html_url: 'https://github.com/moritztw/SidelineOS-core/releases/tag/v0.4.0',
          body: 'Release Notes',
          published_at: '2026-12-01T10:00:00Z',
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json', etag: '"etag-release-1"' },
        }
      );
    };
    const testMaintService = new MaintenanceAndUpdateService(
      appBundle.repo,
      testConfig,
      mockFetch
    );
    const rel1 = await testMaintService.pruefeGitHubRelease({ force: true });
    assert.equal(rel1.updateAvailable, true);
    assert.equal(rel1.latestTag, 'v0.4.0');
    assert.equal(rel1.cached, false);

    // Zweiter Aufruf ohne force kommt aus TTL-Cache
    const rel2 = await testMaintService.pruefeGitHubRelease();
    assert.equal(rel2.cached, true);
    assert.equal(fetchAufrufe, 1);

    // Force mit ETag -> 304 Not Modified -> cached: true
    const rel3 = await testMaintService.pruefeGitHubRelease({ force: true });
    assert.equal(rel3.cached, true);
    assert.equal(fetchAufrufe, 2);

    // 3) Wartungsmodus sperrt normale Benutzer mit 503 + Retry-After, lässt Sysadmin & Health durch
    const normalUser = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'maint_user', vollerName: 'Maint User', email: 'maint@test.de' },
      hashPasswort('Geheim1234!')
    );
    const userLogin = (await fetch(`${baseUrl}/api/v2/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'maint_user', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    await fetch(`${baseUrl}/api/v2/admin/system/maintenance`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ aktiv: true, nachricht: 'Wartungsfenster aktiv.' }),
    });

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);

    const blockedRes = await fetch(`${baseUrl}/api/v2/notifications`, {
      headers: { Authorization: `Bearer ${userLogin.token}` },
    });
    assert.equal(blockedRes.status, 503);
    assert.equal(blockedRes.headers.get('retry-after'), '120');

    const sysAllowedRes = await fetch(`${baseUrl}/api/v2/notifications`, {
      headers: { Authorization: `Bearer ${sysadminToken}` },
    });
    assert.equal(sysAllowedRes.status, 200);

    // 4) clear-maintenance.flag (vom systemd-Helper nach erfolgreichem Healthcheck) hebt Wartung auf
    const maintDir = path.join(tempDir, 'maintenance');
    await fs.mkdir(maintDir, { recursive: true });
    await fs.writeFile(path.join(maintDir, 'clear-maintenance.flag'), 'ok\n', 'utf8');

    const afterClear = await fetch(`${baseUrl}/api/v2/notifications`, {
      headers: { Authorization: `Bearer ${userLogin.token}` },
    });
    assert.equal(afterClear.status, 200);

    // 5) Core-Update Pre-Flight: ohne .updater-ready -> 409; mit .updater-ready -> 202 + request.json + Wartung an
    const noHelperRes = await fetch(`${baseUrl}/api/v2/admin/system/updates/trigger`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ targetRef: 'v0.3.0' }),
    });
    assert.equal(noHelperRes.status, 409);

    await fs.writeFile(path.join(maintDir, '.updater-ready'), 'ready\n', 'utf8');
    const triggerRes = await fetch(`${baseUrl}/api/v2/admin/system/updates/trigger`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ targetRef: 'v0.3.0' }),
    });
    assert.equal(triggerRes.status, 202);
    const reqJson = JSON.parse(await fs.readFile(path.join(maintDir, 'request.json'), 'utf8')) as {
      targetRef: string;
    };
    assert.equal(reqJson.targetRef, 'v0.3.0');

    // Wartung wieder deaktivieren für nachfolgende Tests
    await appBundle.maintenanceService.setzeWartungsModus({ aktiv: false, nachricht: '' });
    assert.ok(normalUser.uuid);
  });

  it('Phase 2 (#31): Multi-Scope (user), User-Storage via SidelineOS-storage & Benutzer/Registrierung via SidelineOS-org-admin', async () => {
    // 0) Entfernte Core-Notfall-Routen liefern 404 (Verwaltung gehört in org-admin / storage)
    for (const entfernterPfad of [
      '/api/v2/admin/system/users',
      '/api/v2/admin/system/registration-mode',
      '/api/v2/admin/system/users-storage/default-quota',
    ]) {
      const res404 = await fetch(`${baseUrl}${entfernterPfad}`, {
        headers: { Authorization: `Bearer ${sysadminToken}` },
      });
      assert.equal(res404.status, 404);
    }

    // 1) Mock-System-Plugins (SidelineOS-org-admin & SidelineOS-storage) mit SDK-Scopes registrieren
    const mockOrgAdminPlugin = definiereBackendPlugin({
      manifest: {
        id: 'mock-org-admin-p2',
        name: 'Mock Org Admin',
        kurzbeschreibung: 'Test Org-Admin Plugin',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
        icon: 'users',
        permissions: ['core:users-manage'],
        navigation: { surface: 'system', scopes: ['global'] },
      },
      async handleRequest(req, ctx) {
        const users = ctx.coreAdmin?.users;
        if (!users) return { status: 403, body: { fehler: 'core:users-manage fehlt' } };

        if (req.method === 'GET' && req.path === '/registration-mode') {
          return { status: 200, body: { registrationMode: await users.getRegistrationMode() } };
        }
        if (req.method === 'PUT' && req.path === '/registration-mode') {
          const body = (req.body ?? {}) as { registrationMode: 'open' | 'invite_only' | 'closed' };
          return {
            status: 200,
            body: { registrationMode: await users.setRegistrationMode(body.registrationMode) },
          };
        }
        if (req.method === 'GET' && req.path === '/users') {
          return { status: 200, body: { users: await users.listUsers() } };
        }
        const resetMatch = req.path.match(/^\/users\/([^/]+)\/reset-password-token$/);
        if (req.method === 'POST' && resetMatch) {
          return { status: 201, body: await users.createPasswordResetToken(resetMatch[1]!) };
        }
        const userMatch = req.path.match(/^\/users\/([^/]+)$/);
        if (req.method === 'PATCH' && userMatch) {
          const body = (req.body ?? {}) as {
            accountStatus?: 'ACTIVE' | 'SUSPENDED';
            istSysadmin?: boolean;
          };
          const updated = await users.updateUser(userMatch[1]!, body);
          return updated
            ? { status: 200, body: { user: updated } }
            : { status: 404, body: { fehler: 'Benutzer nicht gefunden.' } };
        }
        if (req.method === 'DELETE' && userMatch) {
          const deleted = await users.deleteUser(userMatch[1]!);
          return deleted
            ? { status: 200, body: { ok: true } }
            : { status: 404, body: { fehler: 'Benutzer nicht gefunden.' } };
        }
        return { status: 404, body: { fehler: 'Unbekannte Org-Admin-Route' } };
      },
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: mockOrgAdminPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: ['core:users-manage'],
    });
    await appBundle.pluginHost.registriereBackendPlugin(mockOrgAdminPlugin, ['core:users-manage']);

    const mockStoragePlugin = definiereBackendPlugin({
      manifest: {
        id: 'mock-s3-p2',
        name: 'Mock S3 Storage',
        kurzbeschreibung: 'Test Storage Plugin',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
        icon: 'hard-drive',
        permissions: [
          'storage:provider',
          'core:storage-quota-manage',
          'core:storage-nodes-manage',
        ],
        navigation: { surface: 'system', scopes: ['global'] },
      },
      storageProvider: erstelleMockStorageProvider(),
      async handleRequest(req, ctx) {
        const quota = ctx.coreAdmin?.storageQuota;
        const nodes = ctx.coreAdmin?.storageNodes;
        if (!quota || !nodes) {
          return { status: 403, body: { fehler: 'Storage-Admin-Scopes fehlen' } };
        }
        if (req.method === 'GET' && req.path === '/user-storages') {
          return { status: 200, body: { users: await quota.listUserStorages() } };
        }
        if (req.method === 'GET' && req.path === '/user-default-quota') {
          return { status: 200, body: await quota.getDefaultUserQuota() };
        }
        if (req.method === 'PUT' && req.path === '/user-default-quota') {
          const body = (req.body ?? {}) as {
            defaultQuotaBytes: number | null;
            defaultSoftLimitPercent?: number;
          };
          return {
            status: 200,
            body: await quota.setDefaultUserQuota({
              defaultQuotaBytes: body.defaultQuotaBytes,
              defaultSoftLimitPercent: body.defaultSoftLimitPercent ?? 90,
            }),
          };
        }
        const quotaMatch = req.path.match(/^\/users\/([^/]+)\/quota$/);
        if (req.method === 'PUT' && quotaMatch) {
          const body = (req.body ?? {}) as {
            quotaBytes: number | null;
            softLimitPercent?: number;
          };
          return { status: 200, body: { speicher: await quota.setUserQuota(quotaMatch[1]!, body) } };
        }
        const reconcileMatch = req.path.match(/^\/users\/([^/]+)\/reconcile$/);
        if (req.method === 'POST' && reconcileMatch) {
          const body = (req.body ?? {}) as { exactUsedBytes: number };
          return {
            status: 200,
            body: { speicher: await quota.reconcileUserUsage(reconcileMatch[1]!, body.exactUsedBytes) },
          };
        }
        const nodeMatch = req.path.match(/^\/users\/([^/]+)\/node$/);
        if (req.method === 'GET' && nodeMatch) {
          return { status: 200, body: { nodeId: await nodes.getUserNode(nodeMatch[1]!) } };
        }
        if (req.method === 'PUT' && nodeMatch) {
          const body = (req.body ?? {}) as { nodeId: string };
          return { status: 200, body: { speicher: await nodes.assignUserNode(nodeMatch[1]!, body.nodeId) } };
        }
        return { status: 404, body: { fehler: 'Unbekannte Storage-Route' } };
      },
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: mockStoragePlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: [
        'storage:provider',
        'core:storage-quota-manage',
        'core:storage-nodes-manage',
      ],
    });
    await appBundle.pluginHost.registriereBackendPlugin(mockStoragePlugin, [
      'storage:provider',
      'core:storage-quota-manage',
      'core:storage-nodes-manage',
    ]);

    // 2) Standard-Registrierungsmodus ist invite_only -> /register liefert 403
    const bootRes = (await fetch(`${baseUrl}/api/v2/auth/bootstrap-status`).then((r) =>
      r.json()
    )) as { registrationMode: string };
    assert.equal(bootRes.registrationMode, 'invite_only');

    const regBlocked = await fetch(`${baseUrl}/api/v2/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        benutzername: 'solo_coach',
        vollerName: 'Solo Coach',
        email: 'solo@test.de',
        passwort: 'Password123!',
      }),
    });
    assert.equal(regBlocked.status, 403);

    // 3) Org-Admin-Plugin schaltet auf 'open' -> Selbstregistrierung klappt (0 Vereine, private, 0 B Quota)
    const setModeRes = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-admin-p2/system/registration-mode`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${sysadminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ registrationMode: 'open' }),
      }
    );
    assert.equal(setModeRes.status, 200);

    const regOk = await fetch(`${baseUrl}/api/v2/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        benutzername: 'solo_coach',
        vollerName: 'Solo Coach',
        email: 'solo@test.de',
        passwort: 'Password123!',
      }),
    });
    assert.equal(regOk.status, 201);
    const regBody = (await regOk.json()) as {
      token: string;
      user: {
        uuid: string;
        profileVisibility: string;
        speicher: { quotaBytes: number | null; usedBytes: number };
      };
    };
    assert.equal(regBody.user.profileVisibility, 'private');
    assert.equal(regBody.user.speicher.quotaBytes, 0);

    // 4) Persönliches user-Scope-Plugin mit storage:user-rw
    const userVaultPlugin = definiereBackendPlugin({
      manifest: {
        id: 'personal-vault',
        name: 'Persönlicher Tresor',
        kurzbeschreibung: 'User-Scope Testmodul',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
        icon: 'layers',
        permissions: ['storage:user-rw'],
        storagePrefix: 'vault',
        navigation: { surface: 'app', scopes: ['user'] },
      },
      async handleRequest(req, ctx) {
        if (req.method === 'POST' && req.path === '/upload') {
          const signed = await ctx.storage!.getSignedUploadUrl({
            objectPath: 'notiz.pdf',
            fileSizeBytes: 512,
          });
          return { status: 200, body: { scope: ctx.activeScope, url: signed.url } };
        }
        return { status: 200, body: { scope: ctx.activeScope } };
      },
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: userVaultPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });
    await appBundle.pluginHost.registriereBackendPlugin(userVaultPlugin, []);

    // Benutzer aktiviert das Modul für seinen eigenen "Mein Bereich"
    const enableRes = await fetch(`${baseUrl}/api/v2/auth/me/modules/personal-vault`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${regBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(enableRes.status, 200);

    // Zugriff auf fremde User-UUID wird strikt mit 403 blockiert
    const fremdZugriff = await fetch(
      `${baseUrl}/api/v2/plugins/personal-vault/users/${sysadminUuid}/info`,
      { headers: { Authorization: `Bearer ${regBody.token}` } }
    );
    assert.equal(fremdZugriff.status, 403);

    // Upload scheitert bei Default-Quota 0 MB mit HTTP 413
    const uploadBlocked = await fetch(`${baseUrl}/api/v2/plugins/personal-vault/me/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${regBody.token}` },
    });
    assert.equal(uploadBlocked.status, 413);

    // 5) Storage-Plugin listet User-Storages (datensparsam ohne E-Mail), setzt Quota & prüft Reconcile/Node
    const storageListBody = (await fetch(
      `${baseUrl}/api/v2/plugins/mock-s3-p2/system/user-storages`,
      { headers: { Authorization: `Bearer ${sysadminToken}` } }
    ).then((r) => r.json())) as {
      users: Array<Record<string, unknown>>;
    };
    const soloEntry = storageListBody.users.find((u) => u.uuid === regBody.user.uuid);
    assert.ok(soloEntry);
    assert.equal('email' in soloEntry, false);

    const setQuotaRes = await fetch(
      `${baseUrl}/api/v2/plugins/mock-s3-p2/system/users/${regBody.user.uuid}/quota`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${sysadminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ quotaBytes: 1024 * 1024 }),
      }
    );
    assert.equal(setQuotaRes.status, 200);

    const uploadOk = await fetch(`${baseUrl}/api/v2/plugins/personal-vault/me/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${regBody.token}` },
    });
    assert.equal(uploadOk.status, 200);
    const uploadBody = (await uploadOk.json()) as {
      scope: { type: string; id: string };
      url: string;
    };
    assert.equal(uploadBody.scope.type, 'user');
    assert.equal(uploadBody.scope.id, regBody.user.uuid);
    assert.ok(uploadBody.url.includes(`users/${regBody.user.uuid}/vault/notiz.pdf`));

    const reconcileBody = (await fetch(
      `${baseUrl}/api/v2/plugins/mock-s3-p2/system/users/${regBody.user.uuid}/reconcile`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sysadminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ exactUsedBytes: 2048 }),
      }
    ).then((r) => r.json())) as { speicher: { usedBytes: number } };
    assert.equal(reconcileBody.speicher.usedBytes, 2048);

    const nodeBody = (await fetch(
      `${baseUrl}/api/v2/plugins/mock-s3-p2/system/users/${regBody.user.uuid}/node`,
      { headers: { Authorization: `Bearer ${sysadminToken}` } }
    ).then((r) => r.json())) as { nodeId: string };
    assert.equal(nodeBody.nodeId, 'default');

    // 6) Sperrung über Org-Admin entzieht aktive Session sofort; Einmal-Reset-Token funktioniert genau einmal
    const suspendRes = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-admin-p2/system/users/${regBody.user.uuid}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${sysadminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ accountStatus: 'SUSPENDED' }),
      }
    );
    assert.equal(suspendRes.status, 200);

    const nachSperre = await fetch(`${baseUrl}/api/v2/auth/me`, {
      headers: { Authorization: `Bearer ${regBody.token}` },
    });
    assert.equal(nachSperre.status, 401);

    // Reaktivieren + Einmal-Passwort-Reset-Token erzeugen
    await fetch(`${baseUrl}/api/v2/plugins/mock-org-admin-p2/system/users/${regBody.user.uuid}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ accountStatus: 'ACTIVE' }),
    });

    const resetTokenRes = (await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-admin-p2/system/users/${regBody.user.uuid}/reset-password-token`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${sysadminToken}` },
      }
    ).then((r) => r.json())) as { token: string };
    assert.ok(resetTokenRes.token.length >= 20);

    const resetFirst = await fetch(`${baseUrl}/api/v2/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resetTokenRes.token, neuesPasswort: 'NeuGeheim99!' }),
    });
    assert.equal(resetFirst.status, 200);

    // Einmal-Token ist danach verbraucht -> 404
    const resetSecond = await fetch(`${baseUrl}/api/v2/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resetTokenRes.token, neuesPasswort: 'NochEinmal99!' }),
    });
    assert.equal(resetSecond.status, 404);

    // Letzter Sysadmin darf weder gelöscht noch gesperrt werden -> 409
    const suspendSelf = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-admin-p2/system/users/${sysadminUuid}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${sysadminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ accountStatus: 'SUSPENDED' }),
      }
    );
    assert.equal(suspendSelf.status, 409);

    const delSelf = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-admin-p2/system/users/${sysadminUuid}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sysadminToken}` },
      }
    );
    assert.equal(delSelf.status, 409);

    // DSGVO-Löschung normaler Benutzer -> 200
    const delUser = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-admin-p2/system/users/${regBody.user.uuid}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sysadminToken}` },
      }
    );
    assert.equal(delUser.status, 200);
  });

  it('Phase 3 (#33): sideline://-Resolver, Extension-Points (home:widget, profile:tab) & Social-Plugin-Voraussetzungen (public:routes + profileVisibility)', async () => {
    // 1) sideline:// Parser, Formatter & Resolver
    const uri = formatSidelineUri({ pluginSlug: 'playbook', entityType: 'play', id: 'p-42' });
    assert.equal(uri, 'sideline://playbook/play/p-42');
    assert.equal(parseSidelineUri('https://evil.test/x'), null);
    assert.equal(parseSidelineUri('sideline://playbook/play/..'), null);

    const socialPlugin = definiereBackendPlugin({
      manifest: {
        id: 'social-profiles',
        name: 'Social Profiles',
        kurzbeschreibung: 'Öffentliche Profile & Feed',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
        icon: 'users',
        permissions: ['public:routes', 'ui:home-widget', 'ui:profile-tab'],
        navigation: { surface: 'app', scopes: ['user'] },
        widgets: [
          { id: 'feed', title: 'Mein Feed', scopes: ['user', 'club'], order: 10 },
        ],
        profileTabs: [
          {
            id: 'highlights',
            label: 'Highlights',
            routeSegment: 'highlights',
            requiresPublicProfile: true,
            order: 20,
          },
        ],
        publicRoutes: [{ pathPrefix: '/u', label: 'Öffentliche Nutzerprofile' }],
        entityRoutes: [{ entityType: 'post', routeTemplate: 'feed/:id' }],
      },
      async handlePublicRequest(req, _db, publicCtx) {
        if (req.path.startsWith('/profile/')) {
          const username = req.path.slice('/profile/'.length);
          const profil = await publicCtx.findUserByUsername?.(username);
          if (!profil) {
            return { status: 404, body: { fehler: 'Profil nicht gefunden oder privat.' } };
          }
          return { status: 200, body: { profil, viewerUuid: publicCtx.viewer?.uuid ?? null } };
        }
        return { status: 404, body: { fehler: 'Nicht gefunden.' } };
      },
    });

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: socialPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });
    await appBundle.pluginHost.registriereBackendPlugin(socialPlugin, []);

    // sideline://-Auflösung gegen Manifest inkl. entityRoutes
    const resolved = loeseSidelineUriAuf('sideline://social-profiles/post/99', [
      {
        pluginId: 'social-profiles',
        enabledGlobally: true,
        manifest: socialPlugin.manifest,
      },
    ]);
    assert.equal(resolved.ok, true);
    if (resolved.ok) {
      assert.equal(resolved.href, '/modules/social-profiles/feed/99');
    }

    // Navigation erkennt dynamische /u/... Pfade als public-plugin & passt Präfixe sicher an
    const navParsed = parseBrowserPfad('/u/max_muster');
    assert.deepEqual(navParsed.routeModus, { art: 'public-plugin', path: '/u/max_muster' });
    assert.equal(passtOeffentlicheRoutePraefix('/u/max_muster', '/u'), true);
    assert.equal(passtOeffentlicheRoutePraefix('/admin/system', '/u'), false);
    assert.equal(
      baueAppAnsichtPfad({ bereich: 'modul', pluginId: 'social-profiles', subRoute: 'feed/99' }),
      '/modules/social-profiles/feed/99'
    );

    // 2) Ohne Sysadmin-Freigabe für public:routes ist die öffentliche Route gesperrt (403)
    const blockedPublic = await fetch(
      `${baseUrl}/api/v2/public/plugins/social-profiles/profile/privat_user`
    );
    assert.equal(blockedPublic.status, 403);

    // 3) Sysadmin gibt public:routes frei
    await appBundle.repo.aktualisierePluginStatus('social-profiles', {
      approvedCapabilities: ['public:routes'],
    });
    await appBundle.pluginHost.registriereBackendPlugin(socialPlugin, ['public:routes']);

    // Authentifizierter Extensions-Endpunkt listet homeWidgets & profileTabs
    const extRes = await fetch(`${baseUrl}/api/v2/plugins/runtime/extensions`, {
      headers: { Authorization: `Bearer ${sysadminToken}` },
    });
    assert.equal(extRes.status, 200);
    const extBody = (await extRes.json()) as {
      homeWidgets: Array<{ pluginId: string; widget: { id: string } }>;
      profileTabs: Array<{ pluginId: string; tab: { id: string } }>;
    };
    assert.ok(
      extBody.homeWidgets.some((w) => w.pluginId === 'social-profiles' && w.widget.id === 'feed')
    );
    assert.ok(
      extBody.profileTabs.some(
        (t) => t.pluginId === 'social-profiles' && t.tab.id === 'highlights'
      )
    );

    // Unauthentifizierter Public-Routes-Endpunkt liefert freigegebene Gast-Routen & Profile-Tabs
    const pubRoutesRes = await fetch(`${baseUrl}/api/v2/plugins/runtime/public-routes`);
    assert.equal(pubRoutesRes.status, 200);
    const pubRoutesBody = (await pubRoutesRes.json()) as {
      routes: Array<{ pluginId: string; pathPrefix: string }>;
      profileTabs: Array<{ pluginId: string; tab: { id: string } }>;
    };
    assert.ok(
      pubRoutesBody.routes.some((r) => r.pluginId === 'social-profiles' && r.pathPrefix === '/u')
    );

    // 4) profileVisibility: private vs authenticated vs public + kein E-Mail-Leak
    await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'priv_user',
        vollerName: 'Privat User',
        email: 'privat@geheim.de',
        profileVisibility: 'private',
      },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'auth_user',
        vollerName: 'Auth User',
        email: 'auth@geheim.de',
        profileVisibility: 'authenticated',
      },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'pub_user',
        vollerName: 'Public User',
        email: 'public@geheim.de',
        profileVisibility: 'public',
      },
      hashPasswort('Geheim1234!')
    );

    // Gast sieht private & authenticated NICHT (404), public aber SCHON (200 ohne email!)
    const guestPrivate = await fetch(
      `${baseUrl}/api/v2/public/plugins/social-profiles/profile/priv_user`
    );
    assert.equal(guestPrivate.status, 404);

    const guestAuth = await fetch(
      `${baseUrl}/api/v2/public/plugins/social-profiles/profile/auth_user`
    );
    assert.equal(guestAuth.status, 404);

    const guestPublic = await fetch(
      `${baseUrl}/api/v2/public/plugins/social-profiles/profile/pub_user`
    );
    assert.equal(guestPublic.status, 200);
    const pubBody = (await guestPublic.json()) as {
      profil: Record<string, unknown>;
      viewerUuid: string | null;
    };
    assert.equal(pubBody.profil.benutzername, 'pub_user');
    assert.equal(pubBody.profil.email, undefined);
    assert.equal(pubBody.viewerUuid, null);

    // Eingeloggter Benutzer darf 'authenticated'-Profil sehen, aber weiterhin nicht 'private' fremder Nutzer
    const loggedInAuth = await fetch(
      `${baseUrl}/api/v2/public/plugins/social-profiles/profile/auth_user`,
      { headers: { Authorization: `Bearer ${sysadminToken}` } }
    );
    assert.equal(loggedInAuth.status, 200);

    const loggedInOtherPrivate = await fetch(
      `${baseUrl}/api/v2/public/plugins/social-profiles/profile/priv_user`,
      { headers: { Authorization: `Bearer ${sysadminToken}` } }
    );
    assert.equal(loggedInOtherPrivate.status, 404);

    // Unauthentifizierte Schreibzugriffe (POST) auf public:routes sind blockiert (405)
    const guestPost = await fetch(
      `${baseUrl}/api/v2/public/plugins/social-profiles/profile/pub_user`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
    );
    assert.equal(guestPost.status, 405);
  });

  it('SDK-Erweiterung: removeClubMembership, removeTeamMembership & Last-CLUB_ADMIN-Schutz (mit Sysadmin-Bypass)', async () => {
    const orgPlugin = definiereBackendPlugin({
      manifest: {
        id: 'mock-org-members-mgmt',
        name: 'Mock Org Members',
        kurzbeschreibung: 'Test-Plugin für Mitgliedschafts-Entfernung',
        version: '1.1.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
        icon: 'users',
        permissions: ['core:org-manage'],
        navigation: { surface: 'system', scopes: ['global', 'club', 'team'] },
      },
      async handleRequest(req, ctx) {
        const org = ctx.coreAdmin?.org;
        if (!org) return { status: 403, body: { fehler: 'core:org-manage fehlt.' } };

        const clubMemberMatch = req.path.match(/^\/clubs\/([^/]+)\/members\/([^/]+)$/);
        if (req.method === 'DELETE' && clubMemberMatch) {
          const removed = await org.removeClubMembership(clubMemberMatch[1]!, clubMemberMatch[2]!);
          return { status: 200, body: { removed } };
        }
        if (req.method === 'PUT' && clubMemberMatch) {
          const body = (req.body ?? {}) as {
            rolle: 'CLUB_ADMIN' | 'CLUB_MEMBER';
            status?: 'ACTIVE' | 'PENDING' | 'SUSPENDED';
          };
          const membership = await org.upsertClubMembership({
            clubId: clubMemberMatch[1]!,
            userUuid: clubMemberMatch[2]!,
            rolle: body.rolle,
            status: body.status,
          });
          return { status: 200, body: { membership } };
        }
        const teamMemberMatch = req.path.match(/^\/teams\/([^/]+)\/members\/([^/]+)$/);
        if (req.method === 'DELETE' && teamMemberMatch) {
          const removed = await org.removeTeamMembership(teamMemberMatch[1]!, teamMemberMatch[2]!);
          return { status: 200, body: { removed } };
        }
        return { status: 404, body: { fehler: 'Unbekannte Route' } };
      },
    });

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: orgPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: ['core:org-manage'],
    });
    await appBundle.pluginHost.registriereBackendPlugin(orgPlugin, ['core:org-manage']);

    // Zwei Vereine, drei Teams (davon eins archiviert) und Test-Benutzer anlegen
    const clubA = await appBundle.repo.erstelleClub({ slug: 'club-a-mem', name: 'Verein A' });
    const clubB = await appBundle.repo.erstelleClub({ slug: 'club-b-mem', name: 'Verein B' });
    const teamA1 = await appBundle.repo.erstelleTeam({ clubId: clubA.id, slug: 'a1', name: 'Team A1' });
    const teamA2 = await appBundle.repo.erstelleTeam({ clubId: clubA.id, slug: 'a2', name: 'Team A2' });
    const teamAArch = await appBundle.repo.erstelleTeam({
      clubId: clubA.id,
      slug: 'a-arch',
      name: 'Team A Archiv',
    });
    await appBundle.repo.setzeTeamStatus(teamAArch.id, 'ARCHIVED');
    const teamB1 = await appBundle.repo.erstelleTeam({ clubId: clubB.id, slug: 'b1', name: 'Team B1' });

    const clubAdmin = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'ca_mem', vollerName: 'Club Admin', email: 'ca_mem@test.de' },
      hashPasswort('Geheim1234!')
    );
    const teamAdmin = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'ta_mem', vollerName: 'Team Admin', email: 'ta_mem@test.de' },
      hashPasswort('Geheim1234!')
    );
    const spieler = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'sp_mem', vollerName: 'Spieler Eins', email: 'sp_mem@test.de' },
      hashPasswort('Geheim1234!')
    );

    await appBundle.repo.speichereClubMitgliedschaft({
      userUuid: clubAdmin.uuid,
      clubId: clubA.id,
      rolle: 'CLUB_ADMIN',
    });
    await appBundle.repo.speichereClubMitgliedschaft({
      userUuid: teamAdmin.uuid,
      clubId: clubA.id,
      rolle: 'CLUB_MEMBER',
    });
    await appBundle.repo.speichereClubMitgliedschaft({
      userUuid: spieler.uuid,
      clubId: clubA.id,
      rolle: 'CLUB_MEMBER',
    });
    await appBundle.repo.speichereClubMitgliedschaft({
      userUuid: spieler.uuid,
      clubId: clubB.id,
      rolle: 'CLUB_MEMBER',
    });

    await appBundle.repo.speichereTeamMitgliedschaft({
      userUuid: teamAdmin.uuid,
      teamId: teamA1.id,
      rolle: 'TEAM_ADMIN',
    });
    await appBundle.repo.speichereTeamMitgliedschaft({
      userUuid: spieler.uuid,
      teamId: teamA1.id,
      rolle: 'MEMBER',
    });
    await appBundle.repo.speichereTeamMitgliedschaft({
      userUuid: spieler.uuid,
      teamId: teamA2.id,
      rolle: 'MEMBER',
    });
    await appBundle.repo.speichereTeamMitgliedschaft({
      userUuid: spieler.uuid,
      teamId: teamAArch.id,
      rolle: 'MEMBER',
    });
    await appBundle.repo.speichereTeamMitgliedschaft({
      userUuid: spieler.uuid,
      teamId: teamB1.id,
      rolle: 'MEMBER',
    });

    // Modul für Team A1 freischalten, damit Team-Scope-Aufruf des TEAM_ADMIN zugelassen wird
    await appBundle.repo.setzeScopeModulAktiv('team', teamA1.id, 'mock-org-members-mgmt', true);

    const loginToken = async (kennung: string): Promise<string> => {
      const r = (await fetch(`${baseUrl}/api/v2/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kennung, passwort: 'Geheim1234!' }),
      }).then((res) => res.json())) as { token: string };
      return r.token;
    };
    const clubAdminToken = await loginToken('ca_mem');
    const teamAdminToken = await loginToken('ta_mem');

    // 1) TEAM_ADMIN darf Spieler aus eigenem Team A1 entfernen (Club-Mitgliedschaft & Konto bleiben)
    const taRemOwn = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-members-mgmt/teams/${teamA1.id}/teams/${teamA1.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${teamAdminToken}` } }
    );
    assert.equal(taRemOwn.status, 200);
    assert.equal(((await taRemOwn.json()) as { removed: boolean }).removed, true);
    assert.equal(await appBundle.repo.findeTeamMitgliedschaft(spieler.uuid, teamA1.id), null);
    assert.ok(await appBundle.repo.findeClubMitgliedschaft(spieler.uuid, clubA.id));
    assert.ok(await appBundle.repo.findeBenutzerNachUuid(spieler.uuid));

    // 2) TEAM_ADMIN darf NICHT aus fremdem Team A2 entfernen (403)
    const taRemOther = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-members-mgmt/teams/${teamA1.id}/teams/${teamA2.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${teamAdminToken}` } }
    );
    assert.equal(taRemOther.status, 403);

    // 3) CLUB_ADMIN wird am archivierten Team mit 409 blockiert
    const caRemArch = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-members-mgmt/clubs/${clubA.id}/teams/${teamAArch.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${clubAdminToken}` } }
    );
    assert.equal(caRemArch.status, 409);

    // 4) CLUB_ADMIN darf fremden Verein B nicht anfassen (403)
    const caRemForeignTeam = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-members-mgmt/clubs/${clubA.id}/teams/${teamB1.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${clubAdminToken}` } }
    );
    assert.equal(caRemForeignTeam.status, 403);

    const caRemForeignClub = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-members-mgmt/clubs/${clubA.id}/clubs/${clubB.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${clubAdminToken}` } }
    );
    assert.equal(caRemForeignClub.status, 403);

    // 5) Letzter aktiver CLUB_ADMIN darf sich weder herabstufen/sperren noch entfernen (409)
    const caDemoteSelf = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-members-mgmt/clubs/${clubA.id}/clubs/${clubA.id}/members/${clubAdmin.uuid}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${clubAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rolle: 'CLUB_MEMBER', status: 'ACTIVE' }),
      }
    );
    assert.equal(caDemoteSelf.status, 409);

    const caSuspendSelf = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-members-mgmt/clubs/${clubA.id}/clubs/${clubA.id}/members/${clubAdmin.uuid}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${clubAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rolle: 'CLUB_ADMIN', status: 'SUSPENDED' }),
      }
    );
    assert.equal(caSuspendSelf.status, 409);

    const caRemoveSelf = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-members-mgmt/clubs/${clubA.id}/clubs/${clubA.id}/members/${clubAdmin.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${clubAdminToken}` } }
    );
    assert.equal(caRemoveSelf.status, 409);

    // 6) CLUB_ADMIN entfernt Spieler aus Verein A -> atomar auch aus Team A2 & Team A Archiv, Verein B & Konto bleiben!
    const caRemPlayer = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-members-mgmt/clubs/${clubA.id}/clubs/${clubA.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${clubAdminToken}` } }
    );
    assert.equal(caRemPlayer.status, 200);
    assert.equal(((await caRemPlayer.json()) as { removed: boolean }).removed, true);
    assert.equal(await appBundle.repo.findeClubMitgliedschaft(spieler.uuid, clubA.id), null);
    assert.equal(await appBundle.repo.findeTeamMitgliedschaft(spieler.uuid, teamA2.id), null);
    assert.equal(await appBundle.repo.findeTeamMitgliedschaft(spieler.uuid, teamAArch.id), null);
    assert.ok(await appBundle.repo.findeClubMitgliedschaft(spieler.uuid, clubB.id));
    assert.ok(await appBundle.repo.findeTeamMitgliedschaft(spieler.uuid, teamB1.id));
    assert.ok(await appBundle.repo.findeBenutzerNachUuid(spieler.uuid));

    // 7) Sysadmin darf den Last-CLUB_ADMIN-Guard umgehen (200), Konto bleibt bestehen
    const sysRemLastCa = await fetch(
      `${baseUrl}/api/v2/plugins/mock-org-members-mgmt/system/clubs/${clubA.id}/members/${clubAdmin.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${sysadminToken}` } }
    );
    assert.equal(sysRemLastCa.status, 200);
    assert.equal(((await sysRemLastCa.json()) as { removed: boolean }).removed, true);
    assert.equal(await appBundle.repo.findeClubMitgliedschaft(clubAdmin.uuid, clubA.id), null);
    assert.ok(await appBundle.repo.findeBenutzerNachUuid(clubAdmin.uuid));
  });
});
