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

describe('Core-Funktionen (SDK v3.0): Blue/Green-Upgrade, Wartung & Self-Update, User-Scope, Extension-Points & Space-Mitgliedschaften', () => {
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

    const login = (await fetch(`${baseUrl}/api/v3/auth/login`, {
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

  it('Blue/Green-Plugin-Upgrade: führt Upgrade atomar aus, behält Freigaben, merkt neue Capabilities und unterstützt Rollback', async () => {
    const manifestV1: PluginManifest = {
      id: 'notes-bg',
      name: 'Notizen',
      kurzbeschreibung: 'Blue/Green-Testplugin v1',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'creation',
      icon: 'layers',
      permissions: ['db:plugin-schema', 'core:org-manage'],
      navigation: { surface: 'app', scopes: ['user'], section: 'creation' },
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

    const upgradeRes = await fetch(`${baseUrl}/api/v3/admin/system/plugins/notes-bg/upgrade`, {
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
    const rollbackRes = await fetch(`${baseUrl}/api/v3/admin/system/plugins/notes-bg/rollback`, {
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
    const gwRes = await fetch(`${baseUrl}/api/v3/plugins/notes-bg/me/ping`, {
      headers: { Authorization: `Bearer ${sysadminToken}` },
    });
    assert.equal(gwRes.status, 200);
    const gwBody = (await gwRes.json()) as { version: string };
    assert.equal(gwBody.version, '1.0.0');
  });

  it('Wartung & Self-Update: sperrt normale Nutzer mit 503, lässt Sysadmin durch; prüft Ref & Pre-Flight', async () => {
    assert.equal(validiereUpdateZielRef('v0.3.0'), 'v0.3.0');
    assert.equal(validiereUpdateZielRef('dev'), 'dev');
    assert.throws(() => validiereUpdateZielRef('--exec=sh'));
    assert.throws(() => validiereUpdateZielRef('v0.3.0; rm -rf /'));
    assert.throws(() => validiereUpdateZielRef('../main'));
    assert.ok(vergleicheSemver('0.3.0', 'v0.4.0') > 0);
    assert.equal(vergleicheSemver('0.3.0', 'v0.3.0'), 0);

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

    const rel2 = await testMaintService.pruefeGitHubRelease();
    assert.equal(rel2.cached, true);
    assert.equal(fetchAufrufe, 1);

    const rel3 = await testMaintService.pruefeGitHubRelease({ force: true });
    assert.equal(rel3.cached, true);
    assert.equal(fetchAufrufe, 2);

    const normalUser = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'maint_user', vollerName: 'Maint User', email: 'maint@test.de' },
      hashPasswort('Geheim1234!')
    );
    const userLogin = (await fetch(`${baseUrl}/api/v3/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'maint_user', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    await fetch(`${baseUrl}/api/v3/admin/system/maintenance`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ aktiv: true, nachricht: 'Wartungsfenster aktiv.' }),
    });

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);

    const blockedRes = await fetch(`${baseUrl}/api/v3/notifications`, {
      headers: { Authorization: `Bearer ${userLogin.token}` },
    });
    assert.equal(blockedRes.status, 503);
    assert.equal(blockedRes.headers.get('retry-after'), '120');

    const sysAllowedRes = await fetch(`${baseUrl}/api/v3/notifications`, {
      headers: { Authorization: `Bearer ${sysadminToken}` },
    });
    assert.equal(sysAllowedRes.status, 200);

    const maintDir = path.join(tempDir, 'maintenance');
    await fs.mkdir(maintDir, { recursive: true });
    await fs.writeFile(path.join(maintDir, 'clear-maintenance.flag'), 'ok\n', 'utf8');

    const afterClear = await fetch(`${baseUrl}/api/v3/notifications`, {
      headers: { Authorization: `Bearer ${userLogin.token}` },
    });
    assert.equal(afterClear.status, 200);

    const noHelperRes = await fetch(`${baseUrl}/api/v3/admin/system/updates/trigger`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ targetRef: 'v0.4.0' }),
    });
    assert.equal(noHelperRes.status, 409);

    await fs.writeFile(path.join(maintDir, '.updater-ready'), 'ready\n', 'utf8');
    const triggerRes = await fetch(`${baseUrl}/api/v3/admin/system/updates/trigger`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ targetRef: 'v0.4.0' }),
    });
    assert.equal(triggerRes.status, 202);
    const reqJson = JSON.parse(await fs.readFile(path.join(maintDir, 'request.json'), 'utf8')) as {
      targetRef: string;
    };
    assert.equal(reqJson.targetRef, 'v0.4.0');

    await appBundle.maintenanceService.setzeWartungsModus({ aktiv: false, nachricht: '' });
    assert.ok(normalUser.uuid);
  });

  it('Multi-Scope (user), User-Storage via Storage-Plugin & Benutzer/Registrierung via Org-Admin-Plugin', async () => {
    for (const entfernterPfad of [
      '/api/v3/admin/system/users',
      '/api/v3/admin/system/registration-mode',
      '/api/v3/admin/system/users-storage/default-quota',
    ]) {
      const res404 = await fetch(`${baseUrl}${entfernterPfad}`, {
        headers: { Authorization: `Bearer ${sysadminToken}` },
      });
      assert.equal(res404.status, 404);
    }

    const mockOrgAdminPlugin = definiereBackendPlugin({
      manifest: {
        id: 'mock-org-admin-p2',
        name: 'Mock Org Admin',
        kurzbeschreibung: 'Test Org-Admin Plugin',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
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
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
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

    const bootRes = (await fetch(`${baseUrl}/api/v3/auth/bootstrap-status`).then((r) =>
      r.json()
    )) as { registrationMode: string };
    assert.equal(bootRes.registrationMode, 'invite_only');

    const regBlocked = await fetch(`${baseUrl}/api/v3/auth/register`, {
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

    const setModeRes = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-admin-p2/system/registration-mode`,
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

    const regOk = await fetch(`${baseUrl}/api/v3/auth/register`, {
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

    const userVaultPlugin = definiereBackendPlugin({
      manifest: {
        id: 'personal-vault',
        name: 'Persönlicher Tresor',
        kurzbeschreibung: 'User-Scope Testmodul',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'creation',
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

    const enableRes = await fetch(`${baseUrl}/api/v3/auth/me/modules/personal-vault`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${regBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(enableRes.status, 200);

    const fremdZugriff = await fetch(
      `${baseUrl}/api/v3/plugins/personal-vault/users/${sysadminUuid}/info`,
      { headers: { Authorization: `Bearer ${regBody.token}` } }
    );
    assert.equal(fremdZugriff.status, 403);

    const uploadBlocked = await fetch(`${baseUrl}/api/v3/plugins/personal-vault/me/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${regBody.token}` },
    });
    assert.equal(uploadBlocked.status, 413);

    const storageListBody = (await fetch(
      `${baseUrl}/api/v3/plugins/mock-s3-p2/system/user-storages`,
      { headers: { Authorization: `Bearer ${sysadminToken}` } }
    ).then((r) => r.json())) as {
      users: Array<Record<string, unknown>>;
    };
    const soloEntry = storageListBody.users.find((u) => u.uuid === regBody.user.uuid);
    assert.ok(soloEntry);
    assert.equal('email' in soloEntry, false);

    const setQuotaRes = await fetch(
      `${baseUrl}/api/v3/plugins/mock-s3-p2/system/users/${regBody.user.uuid}/quota`,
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

    const uploadOk = await fetch(`${baseUrl}/api/v3/plugins/personal-vault/me/upload`, {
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
      `${baseUrl}/api/v3/plugins/mock-s3-p2/system/users/${regBody.user.uuid}/reconcile`,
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
      `${baseUrl}/api/v3/plugins/mock-s3-p2/system/users/${regBody.user.uuid}/node`,
      { headers: { Authorization: `Bearer ${sysadminToken}` } }
    ).then((r) => r.json())) as { nodeId: string };
    assert.equal(nodeBody.nodeId, 'default');

    const suspendRes = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-admin-p2/system/users/${regBody.user.uuid}`,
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

    const nachSperre = await fetch(`${baseUrl}/api/v3/auth/me`, {
      headers: { Authorization: `Bearer ${regBody.token}` },
    });
    assert.equal(nachSperre.status, 401);

    await fetch(`${baseUrl}/api/v3/plugins/mock-org-admin-p2/system/users/${regBody.user.uuid}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ accountStatus: 'ACTIVE' }),
    });

    const resetTokenRes = (await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-admin-p2/system/users/${regBody.user.uuid}/reset-password-token`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${sysadminToken}` },
      }
    ).then((r) => r.json())) as { token: string };
    assert.ok(resetTokenRes.token.length >= 20);

    const resetFirst = await fetch(`${baseUrl}/api/v3/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resetTokenRes.token, neuesPasswort: 'NeuGeheim99!' }),
    });
    assert.equal(resetFirst.status, 200);

    const resetSecond = await fetch(`${baseUrl}/api/v3/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resetTokenRes.token, neuesPasswort: 'NochEinmal99!' }),
    });
    assert.equal(resetSecond.status, 404);

    const suspendSelf = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-admin-p2/system/users/${sysadminUuid}`,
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
      `${baseUrl}/api/v3/plugins/mock-org-admin-p2/system/users/${sysadminUuid}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sysadminToken}` },
      }
    );
    assert.equal(delSelf.status, 409);

    const delUser = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-admin-p2/system/users/${regBody.user.uuid}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sysadminToken}` },
      }
    );
    assert.equal(delUser.status, 200);
  });

  it('Extension-Points: sideline://-Resolver, home:widget, profile:tab, entity:slot & public:routes + profileVisibility', async () => {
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
        minCoreVersion: '0.3.0',
        catalogCategory: 'community',
        icon: 'users',
        permissions: ['public:routes', 'ui:home-widget', 'ui:profile-tab', 'ui:entity-slot'],
        navigation: { surface: 'app', scopes: ['user', 'space'], section: 'community' },
        widgets: [
          { id: 'feed', title: 'Mein Feed', scopes: ['user', 'space'], order: 10 },
        ],
        entitySlots: [
          {
            id: 'event-comments',
            targetEntityType: 'calendar:event',
            placement: 'tab',
            label: 'Kommentare',
            order: 10,
          },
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

    const navParsed = parseBrowserPfad('/u/max_muster');
    assert.deepEqual(navParsed.routeModus, { art: 'public-plugin', path: '/u/max_muster' });
    assert.equal(passtOeffentlicheRoutePraefix('/u/max_muster', '/u'), true);
    assert.equal(passtOeffentlicheRoutePraefix('/admin/system', '/u'), false);
    assert.equal(
      baueAppAnsichtPfad({ bereich: 'modul', pluginId: 'social-profiles', subRoute: 'feed/99' }),
      '/modules/social-profiles/feed/99'
    );

    const blockedPublic = await fetch(
      `${baseUrl}/api/v3/public/plugins/social-profiles/profile/privat_user`
    );
    assert.equal(blockedPublic.status, 403);

    await appBundle.repo.aktualisierePluginStatus('social-profiles', {
      approvedCapabilities: ['public:routes'],
    });
    await appBundle.pluginHost.registriereBackendPlugin(socialPlugin, ['public:routes']);

    const extRes = await fetch(`${baseUrl}/api/v3/plugins/runtime/extensions`, {
      headers: { Authorization: `Bearer ${sysadminToken}` },
    });
    assert.equal(extRes.status, 200);
    const extBody = (await extRes.json()) as {
      homeWidgets: Array<{ pluginId: string; widget: { id: string } }>;
      entitySlots: Array<{ pluginId: string; slot: { id: string } }>;
      profileTabs: Array<{ pluginId: string; tab: { id: string } }>;
    };
    assert.ok(
      extBody.homeWidgets.some((w) => w.pluginId === 'social-profiles' && w.widget.id === 'feed')
    );
    assert.ok(
      extBody.entitySlots.some(
        (s) => s.pluginId === 'social-profiles' && s.slot.id === 'event-comments'
      )
    );
    assert.ok(
      extBody.profileTabs.some(
        (t) => t.pluginId === 'social-profiles' && t.tab.id === 'highlights'
      )
    );

    const pubRoutesRes = await fetch(`${baseUrl}/api/v3/plugins/runtime/public-routes`);
    assert.equal(pubRoutesRes.status, 200);
    const pubRoutesBody = (await pubRoutesRes.json()) as {
      routes: Array<{ pluginId: string; pathPrefix: string }>;
      profileTabs: Array<{ pluginId: string; tab: { id: string } }>;
    };
    assert.ok(
      pubRoutesBody.routes.some((r) => r.pluginId === 'social-profiles' && r.pathPrefix === '/u')
    );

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

    const guestPrivate = await fetch(
      `${baseUrl}/api/v3/public/plugins/social-profiles/profile/priv_user`
    );
    assert.equal(guestPrivate.status, 404);

    const guestAuth = await fetch(
      `${baseUrl}/api/v3/public/plugins/social-profiles/profile/auth_user`
    );
    assert.equal(guestAuth.status, 404);

    const guestPublic = await fetch(
      `${baseUrl}/api/v3/public/plugins/social-profiles/profile/pub_user`
    );
    assert.equal(guestPublic.status, 200);
    const pubBody = (await guestPublic.json()) as {
      profil: Record<string, unknown>;
      viewerUuid: string | null;
    };
    assert.equal(pubBody.profil.benutzername, 'pub_user');
    assert.equal(pubBody.profil.email, undefined);
    assert.equal(pubBody.viewerUuid, null);

    const loggedInAuth = await fetch(
      `${baseUrl}/api/v3/public/plugins/social-profiles/profile/auth_user`,
      { headers: { Authorization: `Bearer ${sysadminToken}` } }
    );
    assert.equal(loggedInAuth.status, 200);

    const loggedInOtherPrivate = await fetch(
      `${baseUrl}/api/v3/public/plugins/social-profiles/profile/priv_user`,
      { headers: { Authorization: `Bearer ${sysadminToken}` } }
    );
    assert.equal(loggedInOtherPrivate.status, 404);

    const guestPost = await fetch(
      `${baseUrl}/api/v3/public/plugins/social-profiles/profile/pub_user`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
    );
    assert.equal(guestPost.status, 405);
  });

  it('Unified Spaces Membership Management: removeSpaceMembership, Subtree-Kaskade & Last-SPACE_ADMIN-Schutz (mit Sysadmin-Bypass)', async () => {
    const orgPlugin = definiereBackendPlugin({
      manifest: {
        id: 'mock-org-members-mgmt',
        name: 'Mock Org Members',
        kurzbeschreibung: 'Test-Plugin für Space-Mitgliedschafts-Verwaltung',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'users',
        permissions: ['core:org-manage'],
        navigation: { surface: 'system', scopes: ['global', 'space'] },
      },
      async handleRequest(req, ctx) {
        const org = ctx.coreAdmin?.org;
        if (!org) return { status: 403, body: { fehler: 'core:org-manage fehlt.' } };

        const spaceMemberMatch = req.path.match(/^\/spaces\/([^/]+)\/members\/([^/]+)$/);
        if (req.method === 'DELETE' && spaceMemberMatch) {
          const removed = await org.removeSpaceMembership(spaceMemberMatch[1]!, spaceMemberMatch[2]!);
          return { status: 200, body: { removed } };
        }
        if (req.method === 'PUT' && spaceMemberMatch) {
          const body = (req.body ?? {}) as {
            rolle: 'SPACE_ADMIN' | 'STAFF' | 'MEMBER' | 'GUEST';
            status?: 'ACTIVE' | 'PENDING' | 'SUSPENDED';
          };
          const membership = await org.upsertSpaceMembership({
            spaceId: spaceMemberMatch[1]!,
            userUuid: spaceMemberMatch[2]!,
            rolle: body.rolle,
            status: body.status,
          });
          return { status: 200, body: { membership } };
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

    // Zwei Root-Spaces, Kind-Spaces (davon einer archiviert) und Benutzer anlegen
    const clubA = await appBundle.repo.erstelleSpace({ slug: 'club-a-mem', name: 'Verein A', kind: 'club' });
    const clubB = await appBundle.repo.erstelleSpace({ slug: 'club-b-mem', name: 'Verein B', kind: 'club' });
    const teamA1 = await appBundle.repo.erstelleSpace({
      parentSpaceId: clubA.id,
      slug: 'a1',
      name: 'Team A1',
      kind: 'team',
    });
    const teamA2 = await appBundle.repo.erstelleSpace({
      parentSpaceId: clubA.id,
      slug: 'a2',
      name: 'Team A2',
      kind: 'team',
    });
    const teamAArch = await appBundle.repo.erstelleSpace({
      parentSpaceId: clubA.id,
      slug: 'a-arch',
      name: 'Team A Archiv',
      kind: 'team',
    });
    await appBundle.repo.setzeSpaceStatus(teamAArch.id, 'ARCHIVED');
    const teamB1 = await appBundle.repo.erstelleSpace({
      parentSpaceId: clubB.id,
      slug: 'b1',
      name: 'Team B1',
      kind: 'team',
    });

    const rootAdmin = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'ca_mem', vollerName: 'Root Admin', email: 'ca_mem@test.de' },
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

    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: rootAdmin.uuid,
      spaceId: clubA.id,
      rolle: 'SPACE_ADMIN',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: teamAdmin.uuid,
      spaceId: clubA.id,
      rolle: 'MEMBER',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: spieler.uuid,
      spaceId: clubA.id,
      rolle: 'MEMBER',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: spieler.uuid,
      spaceId: clubB.id,
      rolle: 'MEMBER',
    });

    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: teamAdmin.uuid,
      spaceId: teamA1.id,
      rolle: 'SPACE_ADMIN',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: spieler.uuid,
      spaceId: teamA1.id,
      rolle: 'MEMBER',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: spieler.uuid,
      spaceId: teamA2.id,
      rolle: 'MEMBER',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: spieler.uuid,
      spaceId: teamAArch.id,
      rolle: 'MEMBER',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: spieler.uuid,
      spaceId: teamB1.id,
      rolle: 'MEMBER',
    });

    const loginToken = async (kennung: string): Promise<string> => {
      const r = (await fetch(`${baseUrl}/api/v3/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kennung, passwort: 'Geheim1234!' }),
      }).then((res) => res.json())) as { token: string };
      return r.token;
    };
    const rootAdminToken = await loginToken('ca_mem');
    const teamAdminToken = await loginToken('ta_mem');

    // 1) SPACE_ADMIN von Team A1 darf Spieler aus Team A1 entfernen (Root-Space & Konto bleiben)
    const taRemOwn = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-members-mgmt/spaces/${teamA1.id}/spaces/${teamA1.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${teamAdminToken}` } }
    );
    assert.equal(taRemOwn.status, 200);
    assert.equal(((await taRemOwn.json()) as { removed: boolean }).removed, true);
    assert.equal(await appBundle.repo.findeSpaceMitgliedschaft(spieler.uuid, teamA1.id), null);
    assert.ok(await appBundle.repo.findeSpaceMitgliedschaft(spieler.uuid, clubA.id));
    assert.ok(await appBundle.repo.findeBenutzerNachUuid(spieler.uuid));

    // 2) SPACE_ADMIN von Team A1 darf NICHT aus Geschwister-Space Team A2 entfernen (403)
    const taRemOther = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-members-mgmt/spaces/${teamA1.id}/spaces/${teamA2.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${teamAdminToken}` } }
    );
    assert.equal(taRemOther.status, 403);

    // 3) Root-SPACE_ADMIN wird am archivierten Kind-Space mit 409 blockiert
    const caRemArch = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-members-mgmt/spaces/${clubA.id}/spaces/${teamAArch.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${rootAdminToken}` } }
    );
    assert.equal(caRemArch.status, 409);

    // 4) Root-SPACE_ADMIN A darf fremden Verein B / Team B1 nicht anfassen (403)
    const caRemForeignTeam = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-members-mgmt/spaces/${clubA.id}/spaces/${teamB1.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${rootAdminToken}` } }
    );
    assert.equal(caRemForeignTeam.status, 403);

    const caRemForeignClub = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-members-mgmt/spaces/${clubA.id}/spaces/${clubB.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${rootAdminToken}` } }
    );
    assert.equal(caRemForeignClub.status, 403);

    // 5) Letzter aktiver SPACE_ADMIN im Root-Space darf sich weder herabstufen/sperren noch entfernen (409)
    const caDemoteSelf = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-members-mgmt/spaces/${clubA.id}/spaces/${clubA.id}/members/${rootAdmin.uuid}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${rootAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rolle: 'MEMBER', status: 'ACTIVE' }),
      }
    );
    assert.equal(caDemoteSelf.status, 409);

    const caSuspendSelf = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-members-mgmt/spaces/${clubA.id}/spaces/${clubA.id}/members/${rootAdmin.uuid}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${rootAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rolle: 'SPACE_ADMIN', status: 'SUSPENDED' }),
      }
    );
    assert.equal(caSuspendSelf.status, 409);

    const caRemoveSelf = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-members-mgmt/spaces/${clubA.id}/spaces/${clubA.id}/members/${rootAdmin.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${rootAdminToken}` } }
    );
    assert.equal(caRemoveSelf.status, 409);

    // 6) Root-SPACE_ADMIN entfernt Spieler aus Verein A -> atomar auch aus Kind-Spaces Team A2 & Team A Archiv; Verein B & Konto bleiben!
    const caRemPlayer = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-members-mgmt/spaces/${clubA.id}/spaces/${clubA.id}/members/${spieler.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${rootAdminToken}` } }
    );
    assert.equal(caRemPlayer.status, 200);
    assert.equal(((await caRemPlayer.json()) as { removed: boolean }).removed, true);
    assert.equal(await appBundle.repo.findeSpaceMitgliedschaft(spieler.uuid, clubA.id), null);
    assert.equal(await appBundle.repo.findeSpaceMitgliedschaft(spieler.uuid, teamA2.id), null);
    assert.equal(await appBundle.repo.findeSpaceMitgliedschaft(spieler.uuid, teamAArch.id), null);
    assert.ok(await appBundle.repo.findeSpaceMitgliedschaft(spieler.uuid, clubB.id));
    assert.ok(await appBundle.repo.findeSpaceMitgliedschaft(spieler.uuid, teamB1.id));
    assert.ok(await appBundle.repo.findeBenutzerNachUuid(spieler.uuid));

    // 7) Sysadmin darf den Last-SPACE_ADMIN-Guard umgehen (200), Konto bleibt bestehen
    const sysRemLastCa = await fetch(
      `${baseUrl}/api/v3/plugins/mock-org-members-mgmt/system/spaces/${clubA.id}/members/${rootAdmin.uuid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${sysadminToken}` } }
    );
    assert.equal(sysRemLastCa.status, 200);
    assert.equal(((await sysRemLastCa.json()) as { removed: boolean }).removed, true);
    assert.equal(await appBundle.repo.findeSpaceMitgliedschaft(rootAdmin.uuid, clubA.id), null);
    assert.ok(await appBundle.repo.findeBenutzerNachUuid(rootAdmin.uuid));
  });
});
