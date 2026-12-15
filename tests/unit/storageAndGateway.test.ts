import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import {
  SIDELINE_SDK_VERSION,
  definiereBackendPlugin,
  parseQualifiedNodeId,
  type PluginCoreStorageDriversScope,
  type PluginManifest,
  type StorageDriverAdapter,
  type StorageDriverNodeDescriptor,
  type StorageProviderAdapter,
} from '../../src/sdk/plugin.ts';
import { erstelleCoreApp } from '../../src/server/app.ts';
import { bootstrapCoreInstance } from '../../src/server/bootstrap.ts';
import { loadCoreConfig } from '../../src/server/config.ts';
import { erstelleDatenbankClient, type CoreDatabaseClient } from '../../src/server/db/client.ts';
import { DEFAULT_STORAGE_QUOTA_CONFIG } from '../../src/server/db/coreRepository.ts';
import {
  StoragePolicyError,
  normalisiereUndPruefeSpaceStorageKey,
} from '../../src/server/gateway/storageBroker.ts';
import { hashPasswort } from '../../src/server/security.ts';

function erstelleMockStorageAdapter(
  aufrufe: Array<{ op: string; nodeId: string; key: string }>
): StorageProviderAdapter {
  return {
    providerId: 'mock-s3',
    label: 'Mock S3 Multi-Node',
    async presignUpload({ nodeId, key, expiresInSeconds }) {
      aufrufe.push({ op: 'upload', nodeId, key });
      return { url: `https://${nodeId}.example.test/${key}`, key, expiresIn: expiresInSeconds };
    },
    async presignDownload({ nodeId, key, expiresInSeconds }) {
      aufrufe.push({ op: 'download', nodeId, key });
      return { url: `https://${nodeId}.example.test/${key}?dl=1`, key, expiresIn: expiresInSeconds };
    },
    async initiateMultipartUpload({ nodeId, key }) {
      aufrufe.push({ op: 'multipart-init', nodeId, key });
      return { uploadId: 'mp-1', key };
    },
    async presignMultipartPart({ nodeId, key, partNumber, expiresInSeconds }) {
      aufrufe.push({ op: 'multipart-part', nodeId, key });
      return {
        url: `https://${nodeId}.example.test/${key}?p=${partNumber}`,
        key,
        partNumber,
        expiresIn: expiresInSeconds,
      };
    },
    async completeMultipartUpload({ nodeId, key }) {
      aufrufe.push({ op: 'multipart-complete', nodeId, key });
      return { key, etag: '"etag-1"' };
    },
    async abortMultipartUpload({ nodeId, key }) {
      aufrufe.push({ op: 'multipart-abort', nodeId, key });
    },
    async deleteObject({ nodeId, key }) {
      aufrufe.push({ op: 'delete', nodeId, key });
    },
  };
}

describe('Abstrakter StorageBroker (SDK v3.0 / Unified Spaces), Archiv-ReadOnly, BYO-Isolation & Capability-Gating', () => {
  let db: CoreDatabaseClient;
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let appBundle: ReturnType<typeof erstelleCoreApp>;
  const providerAufrufe: Array<{ op: string; nodeId: string; key: string }> = [];

  before(async () => {
    const config = loadCoreConfig({
      NODE_ENV: 'test',
      DATABASE_URL: '',
      PGLITE_DATA_DIR: 'memory://',
      SESSION_SECRET: 'storage-test-secret-mindestens-32-zeichen-lang',
    });
    db = await erstelleDatenbankClient(config);
    await bootstrapCoreInstance(db, config);
    appBundle = erstelleCoreApp({ db, config });

    const server = http.createServer(appBundle.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Server-Adresse fehlt.');
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  });

  after(async () => {
    await closeServer();
    await db.close();
  });

  it('blockiert Path-Traversal und isoliert sowohl kanonische Space- als auch Legacy-v0.2-Präfixe strikt', () => {
    const okSpace = normalisiereUndPruefeSpaceStorageKey({
      space: { id: 'space-42', legacyClubId: null, legacyTeamId: null },
      pluginId: 'video',
      storagePrefix: 'video',
      objectPath: 'clips/spiel-1.mp4',
    });
    assert.equal(okSpace.key, 'spaces/space-42/video/clips/spiel-1.mp4');

    const okLegacy = normalisiereUndPruefeSpaceStorageKey({
      space: { id: 'team-1', legacyClubId: 'club-1', legacyTeamId: 'team-1' },
      pluginId: 'video',
      storagePrefix: 'video',
      objectPath: 'clips/spiel-1.mp4',
    });
    assert.equal(okLegacy.key, 'clubs/club-1/teams/team-1/video/clips/spiel-1.mp4');

    assert.throws(
      () =>
        normalisiereUndPruefeSpaceStorageKey({
          space: { id: 'space-42', legacyClubId: null, legacyTeamId: null },
          pluginId: 'video',
          objectPath: '../anderer-space/geheim.mp4',
        }),
      (err: unknown) => err instanceof StoragePolicyError && err.code === 'INVALID_STORAGE_INPUT'
    );
  });

  it('registriert storage:provider nur bei expliziter Freigabe und routet über den geerbten Pool-Node', async () => {
    const storageManifest: PluginManifest = {
      id: 'storage-s3',
      name: 'S3 Provider',
      kurzbeschreibung: 'Test Storage Provider',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'core',
      icon: 'hard-drive',
      permissions: ['storage:provider', 'core:storage-quota-manage', 'core:storage-nodes-manage'],
      navigation: { surface: 'system', scopes: ['global'] },
    };

    const storagePlugin = definiereBackendPlugin({
      manifest: storageManifest,
      storageProvider: erstelleMockStorageAdapter(providerAufrufe),
    });

    await appBundle.pluginHost.registriereBackendPlugin(storagePlugin, []);
    assert.equal(appBundle.storageBroker.holeProviderInfo().konfiguriert, false);

    await appBundle.pluginHost.registriereBackendPlugin(storagePlugin, [
      'storage:provider',
      'core:storage-quota-manage',
      'core:storage-nodes-manage',
    ]);
    assert.equal(appBundle.storageBroker.holeProviderInfo().konfiguriert, true);

    const rootSpace = await appBundle.repo.erstelleSpace({
      slug: 'sc-garage',
      name: 'SC Garage',
      kind: 'club',
    });
    await appBundle.repo.setzeSpaceStorageNode(rootSpace.id, 'garage-eu-west');
    const childTeam = await appBundle.repo.erstelleSpace({
      parentSpaceId: rootSpace.id,
      slug: 't1',
      name: 'Team 1',
      kind: 'team',
      storageMode: 'inherit_parent',
    });

    const videoManifest: PluginManifest = {
      id: 'video',
      name: 'Video',
      kurzbeschreibung: 'Video',
      version: '3.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'tactics',
      icon: 'film',
      permissions: ['storage:space-rw'],
      storagePrefix: 'video',
      navigation: { surface: 'app', scopes: ['space'], section: 'tactics' },
    };

    const scope = appBundle.storageBroker.erstelleSpacePluginScope({
      space: childTeam,
      manifest: videoManifest,
    });

    const upload = await scope.getSignedUploadUrl({
      objectPath: 'spiel1.mp4',
      contentType: 'video/mp4',
      fileSizeBytes: 500,
    });
    assert.ok(upload.url.startsWith('https://garage-eu-west.example.test/'));
    assert.equal(providerAufrufe.at(-1)?.nodeId, 'garage-eu-west');
  });

  it('erzwingt 90 %-Soft-Limit & 100 %-Hard-Limit (413), lässt Downloads aber immer offen', async () => {
    const rootSpace = await appBundle.repo.erstelleSpace({
      slug: 'sc-quota',
      name: 'SC Quota',
      kind: 'club',
    });
    const childTeam = await appBundle.repo.erstelleSpace({
      parentSpaceId: rootSpace.id,
      slug: 't-q',
      name: 'Team Q',
      kind: 'team',
    });

    await appBundle.repo.setzeSpaceSpeicherQuota(rootSpace.id, {
      quotaBytes: 1000,
      softLimitPercent: 90,
    });

    const videoManifest: PluginManifest = {
      id: 'video',
      name: 'Video',
      kurzbeschreibung: 'Video',
      version: '3.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'tactics',
      icon: 'film',
      permissions: ['storage:space-rw'],
      storagePrefix: 'video',
      navigation: { surface: 'app', scopes: ['space'] },
    };

    const scope = appBundle.storageBroker.erstelleSpacePluginScope({
      space: childTeam,
      manifest: videoManifest,
    });

    await scope.getSignedUploadUrl({ objectPath: 'a.mp4', fileSizeBytes: 920 });
    const nachUpload = (await appBundle.repo.findeSpaceNachId(rootSpace.id))!;
    assert.equal(nachUpload.speicher.softLimitErreicht, true);
    assert.equal(nachUpload.speicher.hardLimitErreicht, false);

    await assert.rejects(
      () => scope.getSignedUploadUrl({ objectPath: 'b.mp4', fileSizeBytes: 200 }),
      (err: unknown) =>
        err instanceof StoragePolicyError &&
        err.status === 413 &&
        err.code === 'STORAGE_QUOTA_EXCEEDED'
    );

    const dl = await scope.getSignedDownloadUrl({ objectPath: 'a.mp4' });
    assert.ok(dl.url.includes('a.mp4'));
  });

  it('blockiert schreibende Gateway-Requests auf archivierte Spaces mit 409 SPACE_ARCHIVED, erlaubt aber GET', async () => {
    const club = await appBundle.repo.erstelleSpace({
      slug: 'sc-gw',
      name: 'SC Gateway',
      kind: 'club',
    });
    const team = await appBundle.repo.erstelleSpace({
      parentSpaceId: club.id,
      slug: 'alt',
      name: 'Alt-Team',
      kind: 'team',
    });
    const user = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'gwuser', vollerName: 'GW User', email: 'gw@test.de' },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: user.uuid,
      spaceId: club.id,
      rolle: 'SPACE_ADMIN',
    });
    await appBundle.repo.setzeSpaceStatus(team.id, 'ARCHIVED');

    const testPlugin = definiereBackendPlugin({
      manifest: {
        id: 'notizen',
        name: 'Notizen',
        kurzbeschreibung: 'Test',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'creation',
        icon: 'layers',
        permissions: ['db:plugin-schema'],
        navigation: { surface: 'app', scopes: ['space'] },
      },
      async handleRequest(req, ctx) {
        return { status: 200, body: { method: req.method, isReadOnly: ctx.isReadOnly } };
      },
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: testPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });
    await appBundle.repo.setzeScopeModulAktiv('space', team.id, 'notizen', true);
    await appBundle.pluginHost.registriereBackendPlugin(testPlugin, []);

    const loginRes = (await fetch(`${baseUrl}/api/v3/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'gwuser', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    const getRes = await fetch(`${baseUrl}/api/v3/plugins/notizen/spaces/${team.id}/items`, {
      headers: { Authorization: `Bearer ${loginRes.token}` },
    });
    assert.equal(getRes.status, 200);
    const getBody = (await getRes.json()) as { isReadOnly: boolean };
    assert.equal(getBody.isReadOnly, true);

    const postRes = await fetch(`${baseUrl}/api/v3/plugins/notizen/spaces/${team.id}/items`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${loginRes.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ titel: 'Verboten im Archiv' }),
    });
    assert.equal(postRes.status, 409);
    const postBody = (await postRes.json()) as { code: string };
    assert.equal(postBody.code, 'SPACE_ARCHIVED');
  });

  it('erlaubt SPACE_ADMIN mandantenisolierte Modul-Freischaltung über core:org-manage', async () => {
    const clubA = await appBundle.repo.erstelleSpace({
      slug: 'sc-alpha',
      name: 'SC Alpha',
      kind: 'club',
    });
    const teamA = await appBundle.repo.erstelleSpace({
      parentSpaceId: clubA.id,
      slug: 'u19',
      name: 'U19 Alpha',
      kind: 'team',
    });
    const clubB = await appBundle.repo.erstelleSpace({
      slug: 'sc-beta',
      name: 'SC Beta',
      kind: 'club',
    });
    const teamB = await appBundle.repo.erstelleSpace({
      parentSpaceId: clubB.id,
      slug: 'u17',
      name: 'U17 Beta',
      kind: 'team',
    });

    const clubAdminA = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'admin_a', vollerName: 'Club Admin A', email: 'admin-a@test.de' },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: clubAdminA.uuid,
      spaceId: clubA.id,
      rolle: 'SPACE_ADMIN',
    });

    const staffA = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'coach_a', vollerName: 'Staff A', email: 'coach-a@test.de' },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: staffA.uuid,
      spaceId: clubA.id,
      rolle: 'MEMBER',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: staffA.uuid,
      spaceId: teamA.id,
      rolle: 'STAFF',
    });

    const orgAdminPlugin = definiereBackendPlugin({
      manifest: {
        id: 'org-admin',
        name: 'Space-Verwaltung',
        kurzbeschreibung: 'System-Plugin für Spaces & Module',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'users',
        permissions: ['core:org-manage'],
        navigation: { surface: 'system', scopes: ['space'] },
      },
      async handleRequest(req, ctx) {
        const org = ctx.coreAdmin?.org;
        if (!org) {
          return { status: 403, body: { error: 'Kein Org-Admin-Scope verfügbar.' } };
        }
        if (req.method === 'GET' && req.path === '/available') {
          const modules = await org.listAvailableModules();
          return { status: 200, body: { modules: modules.map((m) => m.pluginId) } };
        }
        if (req.method === 'GET' && req.path === '/scope') {
          const scopeTyp = String(req.query.scopeTyp ?? '') as 'space';
          const scopeId = String(req.query.scopeId ?? '');
          const active = await org.listScopeModules(scopeTyp, scopeId);
          return { status: 200, body: { active } };
        }
        if (req.method === 'POST' && req.path === '/toggle') {
          const body = req.body as {
            scopeTyp: 'space';
            scopeId: string;
            pluginId: string;
            enabled: boolean;
          };
          await org.setScopeModuleEnabled(body.scopeTyp, body.scopeId, body.pluginId, body.enabled);
          return { status: 200, body: { ok: true } };
        }
        return { status: 404, body: { error: 'Unbekannter Pfad.' } };
      },
    });

    const attendancePlugin = definiereBackendPlugin({
      manifest: {
        id: 'attendance',
        name: 'Anwesenheit',
        kurzbeschreibung: 'Space-Anwesenheit',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'organisation',
        icon: 'clipboard-check',
        permissions: ['db:plugin-schema'],
        navigation: { surface: 'app', scopes: ['space'], section: 'organisation' },
      },
      async handleRequest() {
        return { status: 200, body: { ok: true, modul: 'attendance' } };
      },
    });

    const userOnlyManifest: PluginManifest = {
      id: 'user-only-app',
      name: 'User Only',
      kurzbeschreibung: 'Nur für User-Scope',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'creation',
      icon: 'layers',
      permissions: ['db:plugin-schema'],
      navigation: { surface: 'app', scopes: ['user'] },
    };

    const disabledAppManifest: PluginManifest = {
      id: 'disabled-app',
      name: 'Deaktiviertes Modul',
      kurzbeschreibung: 'Global aus',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'creation',
      icon: 'layers',
      permissions: ['db:plugin-schema'],
      navigation: { surface: 'app', scopes: ['space'] },
    };

    const headlessManifest: PluginManifest = {
      id: 'mail-bridge',
      name: 'Mail Bridge',
      kurzbeschreibung: 'Headless',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'core',
      icon: 'mail',
      permissions: ['notifications:channel'],
      navigation: { surface: 'headless', scopes: ['global'] },
    };

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: orgAdminPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: ['core:org-manage'],
    });
    await appBundle.pluginHost.registriereBackendPlugin(orgAdminPlugin, ['core:org-manage']);

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: attendancePlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });
    await appBundle.pluginHost.registriereBackendPlugin(attendancePlugin, []);

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: userOnlyManifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: disabledAppManifest,
      enabledGlobally: false,
      approvedCapabilities: [],
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: headlessManifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });

    const loginAdminA = (await fetch(`${baseUrl}/api/v3/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'admin_a', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    const loginCoachA = (await fetch(`${baseUrl}/api/v3/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'coach_a', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    const vorAktivierung = await fetch(
      `${baseUrl}/api/v3/plugins/attendance/spaces/${teamA.id}/ping`,
      { headers: { Authorization: `Bearer ${loginAdminA.token}` } }
    );
    assert.equal(vorAktivierung.status, 403);

    const availRes = await fetch(
      `${baseUrl}/api/v3/plugins/org-admin/spaces/${clubA.id}/available`,
      { headers: { Authorization: `Bearer ${loginAdminA.token}` } }
    );
    assert.equal(availRes.status, 200);
    const availBody = (await availRes.json()) as { modules: string[] };
    assert.ok(availBody.modules.includes('attendance'));
    assert.ok(!availBody.modules.includes('org-admin'));
    assert.ok(!availBody.modules.includes('disabled-app'));
    assert.ok(!availBody.modules.includes('mail-bridge'));

    const enableRes = await fetch(
      `${baseUrl}/api/v3/plugins/org-admin/spaces/${clubA.id}/toggle`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginAdminA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scopeTyp: 'space',
          scopeId: teamA.id,
          pluginId: 'attendance',
          enabled: true,
        }),
      }
    );
    assert.equal(enableRes.status, 200);

    const listScopeRes = await fetch(
      `${baseUrl}/api/v3/plugins/org-admin/spaces/${clubA.id}/scope?scopeTyp=space&scopeId=${teamA.id}`,
      { headers: { Authorization: `Bearer ${loginAdminA.token}` } }
    );
    assert.equal(listScopeRes.status, 200);
    const listScopeBody = (await listScopeRes.json()) as { active: string[] };
    assert.deepEqual(listScopeBody.active, ['attendance']);

    const nachAktivierung = await fetch(
      `${baseUrl}/api/v3/plugins/attendance/spaces/${teamA.id}/ping`,
      { headers: { Authorization: `Bearer ${loginAdminA.token}` } }
    );
    assert.equal(nachAktivierung.status, 200);

    // Nicht unterstützter Scope (user-only-app erlaubt nur 'user', nicht 'space') -> 400
    const wrongScopeRes = await fetch(
      `${baseUrl}/api/v3/plugins/org-admin/spaces/${clubA.id}/toggle`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginAdminA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scopeTyp: 'space',
          scopeId: clubA.id,
          pluginId: 'user-only-app',
          enabled: true,
        }),
      }
    );
    assert.equal(wrongScopeRes.status, 400);

    // System-Plugin darf nicht per org-Scope geschaltet werden -> 403
    const systemToggleRes = await fetch(
      `${baseUrl}/api/v3/plugins/org-admin/spaces/${clubA.id}/toggle`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginAdminA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scopeTyp: 'space',
          scopeId: clubA.id,
          pluginId: 'org-admin',
          enabled: false,
        }),
      }
    );
    assert.equal(systemToggleRes.status, 403);

    // Mandanten-Isolation: SPACE_ADMIN A darf fremden Club B / Team B weder lesen noch schalten -> 403
    const fremdToggle = await fetch(
      `${baseUrl}/api/v3/plugins/org-admin/spaces/${clubA.id}/toggle`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginAdminA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scopeTyp: 'space',
          scopeId: teamB.id,
          pluginId: 'attendance',
          enabled: true,
        }),
      }
    );
    assert.equal(fremdToggle.status, 403);

    const fremdRead = await fetch(
      `${baseUrl}/api/v3/plugins/org-admin/spaces/${clubA.id}/scope?scopeTyp=space&scopeId=${clubB.id}`,
      { headers: { Authorization: `Bearer ${loginAdminA.token}` } }
    );
    assert.equal(fremdRead.status, 403);

    // STAFF/MEMBER ohne SPACE_ADMIN-Rolle darf keine Module schalten -> 403
    const coachToggle = await fetch(
      `${baseUrl}/api/v3/plugins/org-admin/spaces/${clubA.id}/toggle`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginCoachA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scopeTyp: 'space',
          scopeId: teamA.id,
          pluginId: 'attendance',
          enabled: false,
        }),
      }
    );
    assert.equal(coachToggle.status, 403);
  });

  it('vergibt für neue Root-Spaces automatisch Standard-Quota (25 GiB) und übernimmt storage.defaults', async () => {
    const rootDefault = await appBundle.repo.erstelleSpace({
      slug: 'sv-default-quota',
      name: 'SV Default Quota',
      kind: 'club',
    });
    assert.equal(rootDefault.speicher.quotaBytes, DEFAULT_STORAGE_QUOTA_CONFIG.defaultQuotaBytes);
    assert.equal(rootDefault.speicher.quotaBytes, 25 * 1024 * 1024 * 1024);
    assert.equal(rootDefault.speicher.softLimitPercent, 90);
    assert.equal(rootDefault.speicher.nodeId, 'default');

    await assert.rejects(
      () =>
        appBundle.repo.speichereStandardSpeicherQuota({
          defaultQuotaBytes: 512,
          defaultSoftLimitPercent: 90,
        }),
      (err: unknown) =>
        err instanceof Error && (err as { status?: number }).status === 400
    );
    await assert.rejects(
      () =>
        appBundle.repo.speichereStandardSpeicherQuota({
          defaultQuotaBytes: 10 * 1024 * 1024,
          defaultSoftLimitPercent: 40,
        }),
      (err: unknown) =>
        err instanceof Error && (err as { status?: number }).status === 400
    );

    const zehnGiB = 10 * 1024 * 1024 * 1024;
    const gespeichert = await appBundle.repo.speichereStandardSpeicherQuota({
      defaultQuotaBytes: zehnGiB,
      defaultSoftLimitPercent: 85,
      defaultNodeId: 's3:garage-eu-1',
    });
    assert.equal(gespeichert.defaultQuotaBytes, zehnGiB);
    assert.equal(gespeichert.defaultSoftLimitPercent, 85);
    assert.equal(gespeichert.defaultNodeId, 's3:garage-eu-1');

    const rootNeu = await appBundle.repo.erstelleSpace({
      slug: 'sv-custom-default',
      name: 'SV Custom Default',
      kind: 'club',
    });
    assert.equal(rootNeu.speicher.quotaBytes, zehnGiB);
    assert.equal(rootNeu.speicher.softLimitPercent, 85);
    assert.equal(rootNeu.speicher.nodeId, 's3:garage-eu-1');

    const rootUnbegrenzt = await appBundle.repo.erstelleSpace({
      slug: 'sv-explizit-unbegrenzt',
      name: 'SV Unbegrenzt',
      kind: 'club',
      storageQuotaBytes: null,
    });
    assert.equal(rootUnbegrenzt.speicher.quotaBytes, null);

    const aktualisiert = await appBundle.repo.setzeSpaceStorageNode(
      rootDefault.id,
      's3:garage-eu-1'
    );
    assert.equal(aktualisiert?.nodeId, 's3:garage-eu-1');
    assert.deepEqual(parseQualifiedNodeId('s3:garage-eu-1'), {
      driverId: 's3',
      nodeId: 'garage-eu-1',
    });
    assert.deepEqual(parseQualifiedNodeId('default'), {
      driverId: null,
      nodeId: 'default',
    });

    await appBundle.repo.speichereStandardSpeicherQuota(DEFAULT_STORAGE_QUOTA_CONFIG);
  });

  it('erzwingt Multi-Driver-Registry, Capability-Schutz (storage:driver) und Cold-Start-Hook', async () => {
    const erstelleMockDriver = (
      driverId: string,
      nodes: StorageDriverNodeDescriptor[],
      sollWerfen = false
    ): StorageDriverAdapter => ({
      driverId,
      label: `Driver ${driverId}`,
      capabilities: { directPresignedUrls: true, multipartUpload: true },
      async listNodes() {
        if (sollWerfen) throw new Error('Backend temporär nicht erreichbar');
        return nodes;
      },
      async healthCheck() {
        return { ok: !sollWerfen, nachricht: sollWerfen ? 'Fehler' : 'OK', latencyMs: 5 };
      },
      async statObject() {
        return null;
      },
      async listObjects() {
        return { objects: [], isTruncated: false };
      },
      async readObjectStream() {
        return { body: new Uint8Array(), size: 0 };
      },
      async writeObjectStream({ key, body }) {
        return { key, size: body.byteLength };
      },
      async deleteObject() {},
    });

    const s3DriverPlugin = definiereBackendPlugin({
      manifest: {
        id: 'storage-driver-s3',
        name: 'S3 Driver',
        kurzbeschreibung: 'S3/R2/Garage Driver',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'hard-drive',
        permissions: ['storage:driver'],
        navigation: { surface: 'headless', scopes: ['global'] },
      },
      storageDriver: erstelleMockDriver('s3', [
        {
          driverId: 's3',
          nodeId: 'garage-eu-1',
          qualifiedNodeId: 's3:garage-eu-1',
          label: 'Garage EU 1',
          status: 'ACTIVE',
          isDefault: true,
        },
      ]),
    });

    const mockBDriverPlugin = definiereBackendPlugin({
      manifest: {
        id: 'storage-driver-b',
        name: 'Driver B',
        kurzbeschreibung: 'Zweiter Driver',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'hard-drive',
        permissions: ['storage:driver'],
        navigation: { surface: 'headless', scopes: ['global'] },
      },
      storageDriver: erstelleMockDriver('mock-b', [
        {
          driverId: 'mock-b',
          nodeId: 'local-1',
          qualifiedNodeId: 'mock-b:local-1',
          label: 'Local 1',
          status: 'ACTIVE',
          isDefault: false,
        },
      ]),
    });

    const kollisionsDriverPlugin = definiereBackendPlugin({
      manifest: {
        id: 'storage-driver-s3-dupe',
        name: 'Duplikat S3',
        kurzbeschreibung: 'Kollidiert mit s3',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'hard-drive',
        permissions: ['storage:driver'],
        navigation: { surface: 'headless', scopes: ['global'] },
      },
      storageDriver: erstelleMockDriver('s3', []),
    });

    const defekterDriverPlugin = definiereBackendPlugin({
      manifest: {
        id: 'storage-driver-broken',
        name: 'Defekter Driver',
        kurzbeschreibung: 'Wirft bei listNodes()',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'hard-drive',
        permissions: ['storage:driver'],
        navigation: { surface: 'headless', scopes: ['global'] },
      },
      storageDriver: erstelleMockDriver('broken-drv', [], true),
    });

    await appBundle.pluginHost.registriereBackendPlugin(s3DriverPlugin, []);
    assert.equal(appBundle.storageBroker.listeDriver().length, 0);
    assert.equal(appBundle.storageBroker.holeDriver('s3'), null);

    await appBundle.pluginHost.registriereBackendPlugin(s3DriverPlugin, ['storage:driver']);
    await appBundle.pluginHost.registriereBackendPlugin(mockBDriverPlugin, ['storage:driver']);
    await appBundle.pluginHost.registriereBackendPlugin(defekterDriverPlugin, ['storage:driver']);

    await assert.rejects(
      () => appBundle.pluginHost.registriereBackendPlugin(kollisionsDriverPlugin, ['storage:driver']),
      /Namenskollision/
    );

    const drivers = appBundle.storageBroker.listeDriver();
    assert.equal(drivers.length, 3);
    assert.ok(appBundle.storageBroker.holeDriver('s3'));
    assert.ok(appBundle.storageBroker.holeDriver('mock-b'));

    const alleNodes = await appBundle.storageBroker.listeAlleDriverNodes();
    assert.deepEqual(
      alleNodes.map((n) => n.qualifiedNodeId).sort(),
      ['mock-b:local-1', 's3:garage-eu-1']
    );

    let attachedDriversScope: PluginCoreStorageDriversScope | null = null;
    const baseProvider = erstelleMockStorageAdapter(providerAufrufe);
    const orchestratorPlugin = definiereBackendPlugin({
      manifest: {
        id: 'storage',
        name: 'Storage Core',
        kurzbeschreibung: 'Zentraler Storage-Orchestrator',
        version: '3.0.0',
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
      storageProvider: {
        ...baseProvider,
        providerId: 'storage',
        attachStorageDrivers(scope) {
          attachedDriversScope = scope;
        },
      },
      async handleRequest(req, ctx) {
        if (req.path === '/drivers') {
          const list = ctx.coreAdmin?.storageDrivers?.listDrivers() ?? [];
          const nodes = (await ctx.coreAdmin?.storageDrivers?.listAllNodes()) ?? [];
          return { status: 200, body: { drivers: list.map((d) => d.driverId), nodes } };
        }
        if (req.method === 'PUT' && req.path === '/default-quota') {
          const updated = await ctx.coreAdmin!.storageQuota!.setDefaultQuota(
            req.body as {
              defaultQuotaBytes: number | null;
              defaultSoftLimitPercent: number;
              defaultNodeId?: string;
            }
          );
          return { status: 200, body: updated };
        }
        return { status: 404, body: { fehler: 'Unbekannt' } };
      },
    });

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: orchestratorPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: [
        'storage:provider',
        'core:storage-quota-manage',
        'core:storage-nodes-manage',
      ],
    });
    await appBundle.pluginHost.registriereBackendPlugin(orchestratorPlugin, [
      'storage:provider',
      'core:storage-quota-manage',
      'core:storage-nodes-manage',
    ]);

    assert.ok(attachedDriversScope);
    assert.ok((attachedDriversScope as PluginCoreStorageDriversScope).getDriver('s3'));

    const videoAppPlugin = definiereBackendPlugin({
      manifest: {
        id: 'video-check',
        name: 'Video Check',
        kurzbeschreibung: 'Test-Fachplugin',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'tactics',
        icon: 'film',
        permissions: ['storage:space-rw'],
        navigation: { surface: 'app', scopes: ['space'] },
      },
      async handleRequest(_req, ctx) {
        return {
          status: 200,
          body: { hasStorageDrivers: ctx.coreAdmin?.storageDrivers !== undefined },
        };
      },
    });

    const sysadmin = await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'sys_storage',
        vollerName: 'Sys Storage',
        email: 'sys-storage@test.de',
        istSysadmin: true,
      },
      hashPasswort('Geheim1234!')
    );
    const sysCtx = appBundle.pluginHost.erstelleKontext({
      plugin: videoAppPlugin,
      approvedCapabilities: [],
      user: sysadmin,
      space: null,
      spaceBreadcrumbs: [],
      effectiveRole: null,
      userTags: [],
      memberSpaces: [],
    });
    assert.equal(sysCtx.coreAdmin?.storageDrivers, undefined);

    const sysLogin = (await fetch(`${baseUrl}/api/v3/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'sys_storage', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    const drvRes = await fetch(`${baseUrl}/api/v3/plugins/storage/system/drivers`, {
      headers: { Authorization: `Bearer ${sysLogin.token}` },
    });
    assert.equal(drvRes.status, 200);
    const drvBody = (await drvRes.json()) as {
      drivers: string[];
      nodes: StorageDriverNodeDescriptor[];
    };
    assert.ok(drvBody.drivers.includes('s3'));
    assert.ok(drvBody.drivers.includes('mock-b'));
    assert.equal(drvBody.nodes.length, 2);

    const spacesStorageRes = await fetch(`${baseUrl}/api/v3/admin/system/spaces-storage`, {
      headers: { Authorization: `Bearer ${sysLogin.token}` },
    });
    assert.equal(spacesStorageRes.status, 200);
    const spacesStorageBody = (await spacesStorageRes.json()) as {
      defaultQuota: { defaultQuotaBytes: number | null; defaultSoftLimitPercent: number };
      spaces: unknown[];
    };
    assert.equal(
      spacesStorageBody.defaultQuota.defaultQuotaBytes,
      DEFAULT_STORAGE_QUOTA_CONFIG.defaultQuotaBytes
    );
    assert.ok(Array.isArray(spacesStorageBody.spaces));

    await appBundle.pluginHost.registriereBackendPlugin(mockBDriverPlugin, []);
    assert.equal(appBundle.storageBroker.holeDriver('mock-b'), null);

    appBundle.pluginHost.entferneBackendPlugin('storage-driver-s3');
    appBundle.pluginHost.entferneBackendPlugin('storage-driver-b');
    appBundle.pluginHost.entferneBackendPlugin('storage-driver-broken');
  });

  it('BYO-Storage: ownerScope-Isolation (user:/space:, 403), BYO-Quota-Bypass, ctx.selfServiceStorage & Account-/Space-Panel', async () => {
    const userA = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'byo_user_a', vollerName: 'BYO User A', email: 'byo-a@test.de' },
      hashPasswort('Geheim1234!')
    );
    const userB = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'byo_user_b', vollerName: 'BYO User B', email: 'byo-b@test.de' },
      hashPasswort('Geheim1234!')
    );
    const spaceA = await appBundle.repo.erstelleSpace({
      slug: 'byo-space-a',
      name: 'BYO Space A',
      kind: 'club',
      storageQuotaBytes: 1000,
    });
    const spaceB = await appBundle.repo.erstelleSpace({
      slug: 'byo-space-b',
      name: 'BYO Space B',
      kind: 'club',
      storageQuotaBytes: 1000,
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: userA.uuid,
      spaceId: spaceA.id,
      rolle: 'SPACE_ADMIN',
    });

    const byoNodes: StorageDriverNodeDescriptor[] = [
      {
        driverId: 'byo-s3',
        nodeId: 'sys-main',
        qualifiedNodeId: 'byo-s3:sys-main',
        label: 'System S3',
        status: 'ACTIVE',
        isDefault: true,
        ownerScope: 'system',
      },
      {
        driverId: 'byo-s3',
        nodeId: 'u-a-bucket',
        qualifiedNodeId: 'byo-s3:u-a-bucket',
        label: 'User A Bucket',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: `user:${userA.uuid}`,
      },
      {
        driverId: 'byo-s3',
        nodeId: 'u-b-bucket',
        qualifiedNodeId: 'byo-s3:u-b-bucket',
        label: 'User B Bucket',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: `user:${userB.uuid}`,
      },
      {
        driverId: 'byo-s3',
        nodeId: 's-a-bucket',
        qualifiedNodeId: 'byo-s3:s-a-bucket',
        label: 'Space A Bucket',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: `space:${spaceA.id}`,
      },
      {
        driverId: 'byo-s3',
        nodeId: 's-b-bucket',
        qualifiedNodeId: 'byo-s3:s-b-bucket',
        label: 'Space B Bucket',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: `space:${spaceB.id}`,
      },
    ];

    const byoDriver: StorageDriverAdapter = {
      driverId: 'byo-s3',
      label: 'BYO S3 Driver',
      capabilities: { directPresignedUrls: true, multipartUpload: true },
      supportsSelfService: true,
      configSchema: [
        { key: 'endpoint', label: 'Endpoint', type: 'url', required: true },
        { key: 'secretAccessKey', label: 'Secret', type: 'password', required: true, secret: true },
      ],
      listNodes: async () => byoNodes,
      healthCheck: async () => ({ ok: true, nachricht: 'OK', latencyMs: 3 }),
      statObject: async () => null,
      listObjects: async () => ({ objects: [], isTruncated: false }),
      readObjectStream: async () => ({ body: new Uint8Array(), size: 0 }),
      writeObjectStream: async ({ key, body }) => ({ key, size: body.byteLength }),
      deleteObject: async () => {},
      testScopedNodeConfig: async () => ({ ok: true, nachricht: 'Verbunden' }),
    };

    const byoDriverPlugin = definiereBackendPlugin({
      manifest: {
        id: 'storage-driver-byo',
        name: 'BYO Driver',
        kurzbeschreibung: 'BYO Test Driver',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'hard-drive',
        permissions: ['storage:driver'],
        navigation: { surface: 'headless', scopes: ['global'] },
      },
      storageDriver: byoDriver,
    });
    await appBundle.pluginHost.registriereBackendPlugin(byoDriverPlugin, ['storage:driver']);

    const storageSelfServicePlugin = definiereBackendPlugin({
      manifest: {
        id: 'storage-selfservice-test',
        name: 'Storage Self-Service',
        kurzbeschreibung: 'BYO Self-Service Panel',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'hard-drive',
        permissions: [
          'storage:provider',
          'ui:account-panel',
          'ui:space-panel',
          'core:storage-quota-manage',
        ],
        navigation: {
          surface: 'system',
          scopes: ['global'],
          settingsPanels: [
            {
              id: 'account-storage',
              target: 'account',
              group: 'Speicher',
              label: 'Mein Speicher',
              labelEn: 'My Storage',
              routeSegment: 'my-storage',
            },
            {
              id: 'space-storage',
              target: 'space',
              group: 'Speicher',
              label: 'Space-Speicher',
              labelEn: 'Space Storage',
              routeSegment: 'space-storage',
              requiredRoles: ['SPACE_ADMIN'],
            },
          ],
        },
      },
      storageProvider: erstelleMockStorageAdapter(providerAufrufe),
      async handleRequest(req, ctx) {
        if (!ctx.selfServiceStorage) {
          return { status: 403, body: { fehler: 'selfServiceStorage nicht verfügbar.' } };
        }
        if (req.method === 'GET' && req.path === '/self-service/overview') {
          const status = await ctx.selfServiceStorage.getOwnStorageStatus();
          const drivers = ctx.coreAdmin?.storageDrivers?.listDrivers() ?? [];
          return {
            status: 200,
            body: {
              ownerScope: ctx.selfServiceStorage.ownerScope,
              status,
              selfServiceDrivers: drivers.filter((d) => d.supportsSelfService),
            },
          };
        }
        if (req.method === 'POST' && req.path === '/self-service/activate') {
          const body = (req.body ?? {}) as { nodeId: string };
          const updated = await ctx.selfServiceStorage.assignOwnNode(body.nodeId);
          return { status: 200, body: { status: updated } };
        }
        return { status: 404, body: { fehler: 'Unbekannte Route' } };
      },
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: storageSelfServicePlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: ['storage:provider', 'core:storage-quota-manage'],
    });
    await appBundle.pluginHost.registriereBackendPlugin(storageSelfServicePlugin, [
      'storage:provider',
      'core:storage-quota-manage',
    ]);

    const loginA = (await fetch(`${baseUrl}/api/v3/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'byo_user_a', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    const overviewRes = await fetch(
      `${baseUrl}/api/v3/plugins/storage-selfservice-test/me/self-service/overview`,
      { headers: { Authorization: `Bearer ${loginA.token}` } }
    );
    assert.equal(overviewRes.status, 200);
    const overviewBody = (await overviewRes.json()) as {
      ownerScope: string;
      status: { istByoNode?: boolean; quotaBytes: number | null };
      selfServiceDrivers: Array<{ driverId: string; configSchema?: unknown[] }>;
    };
    assert.equal(overviewBody.ownerScope, `user:${userA.uuid}`);
    assert.equal(overviewBody.status.istByoNode, false);
    assert.equal(overviewBody.status.quotaBytes, 0);
    assert.equal(overviewBody.selfServiceDrivers.length, 1);
    assert.equal(overviewBody.selfServiceDrivers[0]?.configSchema?.length, 2);

    const foreignUserAssign = await fetch(
      `${baseUrl}/api/v3/plugins/storage-selfservice-test/me/self-service/activate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ nodeId: 'byo-s3:u-b-bucket' }),
      }
    );
    assert.equal(foreignUserAssign.status, 403);

    const ownUserAssign = await fetch(
      `${baseUrl}/api/v3/plugins/storage-selfservice-test/me/self-service/activate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ nodeId: 'byo-s3:u-a-bucket' }),
      }
    );
    assert.equal(ownUserAssign.status, 200);
    const ownUserBody = (await ownUserAssign.json()) as {
      status: { istByoNode?: boolean; nodeId: string };
    };
    assert.equal(ownUserBody.status.istByoNode, true);
    assert.equal(ownUserBody.status.nodeId, 'byo-s3:u-a-bucket');

    const meBody = (await fetch(`${baseUrl}/api/v3/auth/me`, {
      headers: { Authorization: `Bearer ${loginA.token}` },
    }).then((r) => r.json())) as { user: { speicher?: { istByoNode?: boolean } } };
    assert.equal(meBody.user.speicher?.istByoNode, true);

    const userManifest: PluginManifest = {
      id: 'user-notes',
      name: 'Notizen',
      kurzbeschreibung: 'User Notes',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'creation',
      icon: 'layers',
      permissions: ['storage:user-rw'],
      navigation: { surface: 'app', scopes: ['user'] },
    };
    const userScopeA = appBundle.storageBroker.erstelleUserPluginScope({
      user: userA,
      manifest: userManifest,
    });
    const byoUpload = await userScopeA.getSignedUploadUrl({
      objectPath: 'clip.mp4',
      fileSizeBytes: 2048,
    });
    assert.ok(byoUpload.url.includes('byo-s3:u-a-bucket'));
    const userAAfter = await appBundle.repo.findeBenutzerNachUuid(userA.uuid);
    assert.equal(userAAfter?.konto.speicher?.usedBytes, 2048);

    await appBundle.repo.setzeUserStorageNode(userA.uuid, 'byo-s3:u-b-bucket');
    await assert.rejects(
      () => userScopeA.getSignedUploadUrl({ objectPath: 'evil.mp4', fileSizeBytes: 512 }),
      (err: unknown) =>
        err instanceof StoragePolicyError &&
        err.status === 403 &&
        err.code === 'STORAGE_NODE_SCOPE_MISMATCH'
    );
    await assert.rejects(
      () => userScopeA.getSignedDownloadUrl({ objectPath: 'clip.mp4' }),
      (err: unknown) =>
        err instanceof StoragePolicyError &&
        err.status === 403 &&
        err.code === 'STORAGE_NODE_SCOPE_MISMATCH'
    );
    await assert.rejects(
      () => userScopeA.deleteObject('clip.mp4', 512),
      (err: unknown) =>
        err instanceof StoragePolicyError &&
        err.status === 403 &&
        err.code === 'STORAGE_NODE_SCOPE_MISMATCH'
    );

    const resetDefault = await fetch(
      `${baseUrl}/api/v3/plugins/storage-selfservice-test/me/self-service/activate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ nodeId: 'default' }),
      }
    );
    assert.equal(resetDefault.status, 200);
    await assert.rejects(
      () => userScopeA.getSignedUploadUrl({ objectPath: 'blocked.mp4', fileSizeBytes: 128 }),
      (err: unknown) =>
        err instanceof StoragePolicyError &&
        err.status === 413 &&
        err.code === 'STORAGE_QUOTA_EXCEEDED'
    );

    const foreignSpaceAssign = await fetch(
      `${baseUrl}/api/v3/plugins/storage-selfservice-test/spaces/${spaceA.id}/self-service/activate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ nodeId: 'byo-s3:s-b-bucket' }),
      }
    );
    assert.equal(foreignSpaceAssign.status, 403);

    const ownSpaceAssign = await fetch(
      `${baseUrl}/api/v3/plugins/storage-selfservice-test/spaces/${spaceA.id}/self-service/activate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ nodeId: 'byo-s3:s-a-bucket' }),
      }
    );
    assert.equal(ownSpaceAssign.status, 200);

    const spaceScopeA = appBundle.storageBroker.erstelleSpacePluginScope({
      space: spaceA,
      manifest: {
        ...userManifest,
        id: 'space-media',
        permissions: ['storage:space-rw'],
        navigation: { surface: 'app', scopes: ['space'] },
      },
    });
    const spaceByoUpload = await spaceScopeA.getSignedUploadUrl({
      objectPath: 'banner.png',
      fileSizeBytes: 5000,
    });
    assert.ok(spaceByoUpload.url.includes('byo-s3:s-a-bucket'));

    appBundle.pluginHost.entferneBackendPlugin('storage-driver-byo');
    appBundle.pluginHost.entferneBackendPlugin('storage-selfservice-test');
  });

  it('Harte Kind-Space-Unterkontingente: Child-413 trotz freiem Eltern-Pool, Doppelbuchung & SDK-Methoden', async () => {
    const providerPlugin = definiereBackendPlugin({
      manifest: {
        id: 'storage-space-quota-provider',
        name: 'Space Quota Storage',
        kurzbeschreibung: 'Test Storage Provider',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'hard-drive',
        permissions: ['storage:provider', 'core:storage-quota-manage'],
        navigation: { surface: 'system', scopes: ['global'] },
      },
      storageProvider: erstelleMockStorageAdapter(providerAufrufe),
    });
    await appBundle.pluginHost.registriereBackendPlugin(providerPlugin, [
      'storage:provider',
      'core:storage-quota-manage',
    ]);

    const rootSpace = await appBundle.repo.erstelleSpace({
      slug: 'sv-space-subquota',
      name: 'SV Space Subquota',
      kind: 'club',
      storageQuotaBytes: 100_000,
    });
    const childLimited = await appBundle.repo.erstelleSpace({
      parentSpaceId: rootSpace.id,
      slug: 'u19',
      name: 'U19',
      kind: 'team',
      storageMode: 'inherit_parent',
    });
    const childUnlimited = await appBundle.repo.erstelleSpace({
      parentSpaceId: rootSpace.id,
      slug: 'herren',
      name: 'Herren',
      kind: 'team',
      storageMode: 'inherit_parent',
    });

    const rootAdmin = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'ca_tq', vollerName: 'Root Admin TQ', email: 'ca-tq@test.de' },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: rootAdmin.uuid,
      spaceId: rootSpace.id,
      rolle: 'SPACE_ADMIN',
    });
    const sysadmin = await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'sys_tq',
        vollerName: 'Sys TQ',
        email: 'sys-tq@test.de',
        istSysadmin: true,
      },
      hashPasswort('Geheim1234!')
    );

    const rootAdminCtx = appBundle.pluginHost.erstelleKontext({
      plugin: providerPlugin,
      approvedCapabilities: ['storage:provider', 'core:storage-quota-manage'],
      user: rootAdmin,
      activeScope: { type: 'space', id: rootSpace.id },
      space: rootSpace,
      spaceBreadcrumbs: [{ id: rootSpace.id, slug: rootSpace.slug, name: rootSpace.name, kind: rootSpace.kind, depth: 0 }],
      effectiveRole: 'SPACE_ADMIN',
      userTags: [],
      memberSpaces: [],
    });
    const sysCtx = appBundle.pluginHost.erstelleKontext({
      plugin: providerPlugin,
      approvedCapabilities: ['storage:provider', 'core:storage-quota-manage'],
      user: sysadmin,
      space: null,
      spaceBreadcrumbs: [],
      effectiveRole: null,
      userTags: [],
      memberSpaces: [],
    });

    const initialList = await rootAdminCtx.coreAdmin!.storageQuota!.listChildSpaceStorages(rootSpace.id);
    assert.equal(initialList.length, 2);
    assert.equal(initialList.find((t) => t.spaceId === childLimited.id)?.speicher.quotaBytes, null);

    const gesetzt = await rootAdminCtx.coreAdmin!.storageQuota!.setSpaceQuota(childLimited.id, {
      quotaBytes: 2000,
      softLimitPercent: 80,
    });
    assert.equal(gesetzt?.quotaBytes, 2000);
    assert.equal(gesetzt?.softLimitPercent, 80);

    const videoManifest: PluginManifest = {
      id: 'video-tq',
      name: 'Video TQ',
      kurzbeschreibung: 'Video',
      version: '3.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'tactics',
      icon: 'film',
      permissions: ['storage:space-rw'],
      navigation: { surface: 'app', scopes: ['space'] },
    };

    const u19Scope = appBundle.storageBroker.erstelleSpacePluginScope({
      space: childLimited,
      manifest: videoManifest,
    });
    const herrenScope = appBundle.storageBroker.erstelleSpacePluginScope({
      space: childUnlimited,
      manifest: videoManifest,
    });

    await u19Scope.getSignedUploadUrl({ objectPath: 'v1.mp4', fileSizeBytes: 1500 });
    const u19NachUpload = await rootAdminCtx.coreAdmin!.storageQuota!.getSpaceStorage(childLimited.id);
    assert.equal(u19NachUpload?.usedBytes, 1500);
    const rootNachUpload = await appBundle.repo.findeSpaceNachId(rootSpace.id);
    assert.equal(rootNachUpload?.speicher.usedBytes, 1500);

    await assert.rejects(
      () => u19Scope.getSignedUploadUrl({ objectPath: 'v2.mp4', fileSizeBytes: 1000 }),
      (err: unknown) =>
        err instanceof StoragePolicyError &&
        err.status === 413 &&
        err.code === 'STORAGE_QUOTA_EXCEEDED'
    );

    await herrenScope.getSignedUploadUrl({ objectPath: 'h1.mp4', fileSizeBytes: 5000 });
    const rootNachHerren = await appBundle.repo.findeSpaceNachId(rootSpace.id);
    assert.equal(rootNachHerren?.speicher.usedBytes, 6500);

    await u19Scope.deleteObject('v1.mp4', 1000);
    assert.equal(
      (await rootAdminCtx.coreAdmin!.storageQuota!.getSpaceStorage(childLimited.id))?.usedBytes,
      500
    );
    await assert.rejects(
      () => rootAdminCtx.coreAdmin!.storageQuota!.reconcileSpaceUsage(childLimited.id, 1234),
      (err: unknown) => (err as { status?: number }).status === 403
    );
    const reconciled = await sysCtx.coreAdmin!.storageQuota!.reconcileSpaceUsage(childLimited.id, 1234);
    assert.equal(reconciled?.usedBytes, 1234);

    appBundle.pluginHost.entferneBackendPlugin('storage-space-quota-provider');
  });

  it('Multi-Pool & 2-Ebenen-Migration (Handshake Teil B): targetNodeId, listAvailablePools, getObjectLocations, migrateObjects & copyObjectsToScope inkl. Gateway', async () => {
    const coach = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'mp_coach', vollerName: 'MultiPool Coach', email: 'mp-coach@test.de' },
      hashPasswort('Geheim1234!')
    );
    const otherUser = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'mp_other', vollerName: 'MultiPool Other', email: 'mp-other@test.de' },
      hashPasswort('Geheim1234!')
    );
    const member = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'mp_member', vollerName: 'MultiPool Member', email: 'mp-member@test.de' },
      hashPasswort('Geheim1234!')
    );

    await appBundle.repo.setzeUserSpeicherQuota(coach.uuid, {
      quotaBytes: 10_000,
      softLimitPercent: 85,
    });

    const clubSpace = await appBundle.repo.erstelleSpace({
      slug: 'mp-club',
      name: 'MP Club',
      kind: 'club',
      storageQuotaBytes: 5_000,
    });
    const teamSpace = await appBundle.repo.erstelleSpace({
      slug: 'mp-team',
      name: 'MP Team',
      kind: 'team',
      parentSpaceId: clubSpace.id,
      storageMode: 'inherit_parent',
    });
    const foreignSpace = await appBundle.repo.erstelleSpace({
      slug: 'mp-foreign',
      name: 'MP Foreign',
      kind: 'club',
      storageQuotaBytes: 50_000,
    });

    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: coach.uuid,
      spaceId: clubSpace.id,
      rolle: 'SPACE_ADMIN',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: member.uuid,
      spaceId: teamSpace.id,
      rolle: 'MEMBER',
    });

    // Multi-Driver mit System-, Space-BYO-, geerbtem Club-BYO-, User-BYO-, Foreign-BYO- und READONLY-Node
    const mpNodes: StorageDriverNodeDescriptor[] = [
      {
        driverId: 'mp-s3',
        nodeId: 'sys-hot',
        qualifiedNodeId: 'mp-s3:sys-hot',
        label: 'System Hot',
        status: 'ACTIVE',
        isDefault: true,
        ownerScope: 'system',
      },
      {
        driverId: 'mp-s3',
        nodeId: 'club-archive',
        qualifiedNodeId: 'mp-s3:club-archive',
        label: 'Club Hetzner Archiv',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: `space:${clubSpace.id}`,
      },
      {
        driverId: 'mp-s3',
        nodeId: 'team-byo',
        qualifiedNodeId: 'mp-s3:team-byo',
        label: 'Team R2 Hot',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: `space:${teamSpace.id}`,
      },
      {
        driverId: 'mp-s3',
        nodeId: 'team-draining',
        qualifiedNodeId: 'mp-s3:team-draining',
        label: 'Team Alt-Bucket',
        status: 'DRAINING',
        isDefault: false,
        ownerScope: `space:${teamSpace.id}`,
      },
      {
        driverId: 'mp-s3',
        nodeId: 'coach-byo',
        qualifiedNodeId: 'mp-s3:coach-byo',
        label: 'Coach Privat-Bucket',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: `user:${coach.uuid}`,
      },
      {
        driverId: 'mp-s3',
        nodeId: 'foreign-byo',
        qualifiedNodeId: 'mp-s3:foreign-byo',
        label: 'Fremder Verein',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: `space:${foreignSpace.id}`,
      },
    ];

    const mpDriverPlugin = definiereBackendPlugin({
      manifest: {
        id: 'mp-driver-s3',
        name: 'MP S3 Driver',
        kurzbeschreibung: 'Test Multi-Pool Driver',
        version: '0.3.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'hard-drive',
        permissions: ['storage:driver'],
        navigation: { surface: 'system', scopes: ['global'] },
      },
      storageDriver: {
        driverId: 'mp-s3',
        label: 'Driver mp-s3',
        capabilities: { directPresignedUrls: true, multipartUpload: true },
        async listNodes() {
          return mpNodes;
        },
        async healthCheck() {
          return { ok: true, nachricht: 'OK', latencyMs: 5 };
        },
        async statObject() {
          return null;
        },
        async listObjects() {
          return { objects: [], isTruncated: false };
        },
        async readObjectStream() {
          return { body: new Uint8Array(), size: 0 };
        },
        async writeObjectStream({ key, body }) {
          return { key, size: body.byteLength };
        },
        async deleteObject() {},
      },
    });

    const recordedUploads: Array<{ nodeId: string; key: string; entityUri?: string; ownerScope?: string }> = [];
    const recordedMigrations: Array<{
      ownerScope: string;
      pluginId: string;
      targetNodeId: string;
      objectKeys?: string[];
      entityUri?: string;
    }> = [];
    const recordedCopies: Array<{
      sourceOwnerScope: string;
      targetOwnerScope: string;
      targetNodeId: string;
      items: Array<{ sourceKey: string; targetKey: string; entityUri?: string }>;
    }> = [];

    const mpProviderPlugin = definiereBackendPlugin({
      manifest: {
        id: 'mp-storage-provider',
        name: 'MP Storage Provider',
        kurzbeschreibung: 'Test Storage Provider mit Multi-Pool & 2-Ebenen-Migration',
        version: '0.3.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'hard-drive',
        permissions: ['storage:provider'],
        navigation: { surface: 'system', scopes: ['global'] },
      },
      storageProvider: {
        ...erstelleMockStorageAdapter(providerAufrufe),
        providerId: 'mp-storage',
        presignUpload: async (p) => {
          recordedUploads.push({
            nodeId: p.nodeId,
            key: p.key,
            entityUri: p.entityUri,
            ownerScope: p.ownerScope,
          });
          return { url: `https://mock-s3/${p.nodeId}/${p.key}?upload=1`, key: p.key, expiresIn: p.expiresInSeconds };
        },
        resolveObjectLocations: async (p) =>
          (p.objectKeys ?? [`${p.prefix ?? ''}sample.mp4`]).map((k) => ({
            objectKey: k,
            nodeId: 'mp-s3:team-byo',
            driverId: 'mp-s3',
            poolType: 'byo' as const,
            ownerScope: p.ownerScope,
            pluginId: p.pluginId,
            entityUri: p.entityUri ?? 'sideline://video/clip/42',
            sizeBytes: 2048,
          })),
        migrateObjects: async (p) => {
          recordedMigrations.push({
            ownerScope: p.ownerScope,
            pluginId: p.pluginId,
            targetNodeId: p.targetNodeId,
            objectKeys: p.objectKeys,
            entityUri: p.entityUri,
          });
          return {
            jobId: 'mig-job-1',
            targetNodeId: p.targetNodeId,
            migratedCount: p.objectKeys?.length ?? 1,
            skippedCount: 0,
            failedCount: 0,
            bytesMoved: 4096,
            cleanupScheduledAt: '2026-12-16T10:00:00Z',
          };
        },
        copyObjectsAcrossScopes: async (p) => {
          recordedCopies.push({
            sourceOwnerScope: p.sourceOwnerScope,
            targetOwnerScope: p.targetOwnerScope,
            targetNodeId: p.targetNodeId,
            items: p.items,
          });
          return {
            targetOwnerScope: p.targetOwnerScope,
            targetNodeId: p.targetNodeId,
            copiedCount: p.items.length,
            failedCount: 0,
            bytesCopied: 3_000 * p.items.length,
            items: p.items.map((item) => ({
              sourceKey: item.sourceKey,
              targetKey: item.targetKey,
              sizeBytes: 3_000,
              etag: '"etag-copy-1"',
              nodeId: p.targetNodeId,
            })),
          };
        },
      },
    });

    const videoMpPlugin = definiereBackendPlugin({
      manifest: {
        id: 'video-mp',
        name: 'Video MultiPool',
        kurzbeschreibung: 'Video mit Multi-Pool & Cross-Scope-Kopie',
        version: '0.3.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'tactics',
        icon: 'film',
        permissions: ['storage:space-rw', 'storage:user-rw'],
        navigation: { surface: 'app', scopes: ['space', 'user'], section: 'tactics' },
      },
      async handleRequest() {
        return { status: 200, body: { ok: true } };
      },
    });

    await appBundle.pluginHost.registriereBackendPlugin(mpDriverPlugin, ['storage:driver']);
    await appBundle.pluginHost.registriereBackendPlugin(mpProviderPlugin, ['storage:provider']);
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: videoMpPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });
    await appBundle.pluginHost.registriereBackendPlugin(videoMpPlugin, []);
    await appBundle.repo.setzeScopeModulAktiv('space', clubSpace.id, 'video-mp', true);
    await appBundle.repo.setzeScopeModulAktiv('user', coach.uuid, 'video-mp', true);

    const coachLogin = (await fetch(`${baseUrl}/api/v3/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'mp_coach', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    const memberLogin = (await fetch(`${baseUrl}/api/v3/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'mp_member', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    // 1) listAvailablePools über Gateway: sieht System + eigenen Team-BYO + geerbten Club-BYO, aber NICHT fremde BYO-Nodes
    const poolsRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/pools`,
      { headers: { Authorization: `Bearer ${coachLogin.token}` } }
    );
    assert.equal(poolsRes.status, 200);
    const poolsBody = (await poolsRes.json()) as {
      pools: Array<{ qualifiedNodeId: string; poolType: string; inheritedFromSpaceId?: string | null }>;
    };
    const poolIds = poolsBody.pools.map((p) => p.qualifiedNodeId).sort();
    assert.deepEqual(poolIds, [
      'mp-s3:club-archive',
      'mp-s3:sys-hot',
      'mp-s3:team-byo',
      'mp-s3:team-draining',
    ]);
    assert.equal(
      poolsBody.pools.find((p) => p.qualifiedNodeId === 'mp-s3:club-archive')?.poolType,
      'inherited'
    );
    assert.equal(
      poolsBody.pools.find((p) => p.qualifiedNodeId === 'mp-s3:club-archive')?.inheritedFromSpaceId,
      clubSpace.id
    );
    assert.equal(
      poolsBody.pools.find((p) => p.qualifiedNodeId === 'mp-s3:team-byo')?.poolType,
      'byo'
    );

    // 2) Upload gezielt auf eigenen BYO-Node inkl. entityUri & sizeBytes (BYO überspringt System-Quota!)
    const byoUploadRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/presign-upload`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${coachLogin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          objectPath: 'games/week1.mp4',
          contentType: 'video/mp4',
          sizeBytes: 8_000, // größer als System-Quota (5000), aber auf eigenem BYO erlaubt!
          targetNodeId: 'mp-s3:team-byo',
          entityUri: 'sideline://video/clip/42',
        }),
      }
    );
    assert.equal(byoUploadRes.status, 200);
    const byoUploadBody = (await byoUploadRes.json()) as {
      nodeId: string;
      objectPath: string;
      key: string;
    };
    assert.equal(byoUploadBody.nodeId, 'mp-s3:team-byo');
    assert.equal(byoUploadBody.objectPath, byoUploadBody.key);
    assert.equal(recordedUploads[0]?.entityUri, 'sideline://video/clip/42');
    assert.equal(recordedUploads[0]?.ownerScope, `space:${teamSpace.id}`);

    // Fremder BYO-Node -> 403 STORAGE_NODE_SCOPE_MISMATCH
    const foreignUploadRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/presign-upload`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${coachLogin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          objectPath: 'games/hack.mp4',
          contentType: 'video/mp4',
          targetNodeId: 'mp-s3:foreign-byo',
        }),
      }
    );
    assert.equal(foreignUploadRes.status, 403);

    // DRAINING-Node als Ziel -> 409 STORAGE_NODE_UNAVAILABLE
    const drainingRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/presign-upload`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${coachLogin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          objectPath: 'games/drain.mp4',
          contentType: 'video/mp4',
          targetNodeId: 'mp-s3:team-draining',
        }),
      }
    );
    assert.equal(drainingRes.status, 409);

    // 3) getObjectLocations über Gateway (inkl. Path-Traversal-Schutz)
    const locRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/locations`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${memberLogin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          objectKeys: ['games/week1.mp4'],
          entityUri: 'sideline://video/clip/42',
        }),
      }
    );
    assert.equal(locRes.status, 200);
    const locBody = (await locRes.json()) as {
      locations: Array<{ objectKey: string; nodeId: string; poolType: string }>;
    };
    assert.equal(locBody.locations.length, 1);
    assert.equal(locBody.locations[0]?.nodeId, 'mp-s3:team-byo');
    assert.ok(locBody.locations[0]?.objectKey.endsWith('/plugins/video-mp/games/week1.mp4'));

    const traversalLocRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/locations`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${coachLogin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ objectKeys: ['../andere-plugins/secret.mp4'] }),
      }
    );
    assert.equal(traversalLocRes.status, 400);

    // 4) Ebene 1: In-Scope-Migration auf geerbten Club-Archiv-Node (MEMBER -> 403, SPACE_ADMIN -> 200)
    const memberMigrateRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/migrate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${memberLogin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          entityUri: 'sideline://video/clip/42',
          targetNodeId: 'mp-s3:club-archive',
        }),
      }
    );
    assert.equal(memberMigrateRes.status, 403);

    const adminMigrateRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/migrate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${coachLogin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          objectKeys: ['games/week1.mp4'],
          entityUri: 'sideline://video/clip/42',
          targetNodeId: 'mp-s3:club-archive',
          cleanupDelayMinutes: 60,
        }),
      }
    );
    assert.equal(adminMigrateRes.status, 200);
    const migrateBody = (await adminMigrateRes.json()) as { migratedCount: number; targetNodeId: string };
    assert.equal(migrateBody.migratedCount, 1);
    assert.equal(migrateBody.targetNodeId, 'mp-s3:club-archive');
    assert.equal(recordedMigrations[0]?.ownerScope, `space:${teamSpace.id}`);

    // 5) Ebene 2: Cross-Scope-Kopie aus ARCHIVIERTEM Team-Space in persönlichen User-Storage (erlaubt!)
    await appBundle.repo.setzeSpaceStatus(teamSpace.id, 'ARCHIVED');

    // Kopie in fremdes Benutzerkonto muss blockiert werden (403)
    const otherUserCopyRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/copy-to-scope`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${coachLogin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          targetOwnerScope: `user:${otherUser.uuid}`,
          items: [{ sourceKey: 'games/week1.mp4', targetKey: 'saved/week1.mp4' }],
        }),
      }
    );
    assert.equal(otherUserCopyRes.status, 403);

    // Kopie in fremden Space ohne Schreibrecht muss blockiert werden (403)
    const foreignSpaceCopyRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/copy-to-scope`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${coachLogin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          targetOwnerScope: `space:${foreignSpace.id}`,
          items: [{ sourceKey: 'games/week1.mp4', targetKey: 'copied/week1.mp4' }],
        }),
      }
    );
    assert.equal(foreignSpaceCopyRes.status, 403);

    // Kopie aus archiviertem Team-Space in eigenen System-User-Storage -> 200 & aktualisiert User-Quota-Verbrauch
    const userCopyRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/copy-to-scope`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${coachLogin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          targetOwnerScope: `user:${coach.uuid}`,
          items: [
            {
              sourceKey: 'games/week1.mp4',
              targetKey: 'personal/week1.mp4',
              entityUri: 'sideline://video/clip/personal-1',
            },
          ],
        }),
      }
    );
    assert.equal(userCopyRes.status, 200);
    const userCopyBody = (await userCopyRes.json()) as {
      copiedCount: number;
      bytesCopied: number;
      items: Array<{ sourceKey: string; targetKey: string }>;
    };
    assert.equal(userCopyBody.copiedCount, 1);
    assert.equal(userCopyBody.bytesCopied, 3_000);
    assert.ok(userCopyBody.items[0]?.targetKey.startsWith(`users/${coach.uuid}/plugins/video-mp/`));
    assert.equal(recordedCopies[0]?.sourceOwnerScope, `space:${teamSpace.id}`);
    assert.equal(recordedCopies[0]?.targetOwnerScope, `user:${coach.uuid}`);

    const coachNachKopie = await appBundle.repo.findeBenutzerNachUuid(coach.uuid);
    assert.equal(coachNachKopie?.konto.speicher?.usedBytes, 3_000);

    // Locations-Abfrage auf archiviertem Space bleibt ebenfalls lesend offen
    const archivedLocRes = await fetch(
      `${baseUrl}/api/v3/plugins/video-mp/spaces/${teamSpace.id}/_storage/locations`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${coachLogin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ objectKeys: ['games/week1.mp4'] }),
      }
    );
    assert.equal(archivedLocRes.status, 200);

    appBundle.pluginHost.entferneBackendPlugin('mp-driver-s3');
    appBundle.pluginHost.entferneBackendPlugin('mp-storage-provider');
    appBundle.pluginHost.entferneBackendPlugin('video-mp');
  });
});
