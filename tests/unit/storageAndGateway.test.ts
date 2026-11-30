import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import {
  SIDELINE_SDK_VERSION,
  definiereBackendPlugin,
  type PluginManifest,
  type StorageProviderAdapter,
} from '../../src/sdk/plugin.ts';
import { erstelleCoreApp } from '../../src/server/app.ts';
import { bootstrapCoreInstance } from '../../src/server/bootstrap.ts';
import { loadCoreConfig } from '../../src/server/config.ts';
import { erstelleDatenbankClient, type CoreDatabaseClient } from '../../src/server/db/client.ts';
import {
  StoragePolicyError,
  normalisiereUndPruefeStorageKey,
} from '../../src/server/gateway/storageBroker.ts';
import { hashPasswort } from '../../src/server/security.ts';

function erstelleMockStorageAdapter(aufrufe: Array<{ op: string; nodeId: string; key: string }>): StorageProviderAdapter {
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
      return { url: `https://${nodeId}.example.test/${key}?p=${partNumber}`, key, partNumber, expiresIn: expiresInSeconds };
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

describe('Abstrakter StorageBroker (#21, #22, #24), Archiv-ReadOnly (#25) & Capability-Gating', () => {
  let db: CoreDatabaseClient;
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let appBundle: ReturnType<typeof erstelleCoreApp>;
  const providerAufrufe: Array<{ op: string; nodeId: string; key: string }> = [];

  before(async () => {
    const config = loadCoreConfig({
      DATABASE_URL: '',
      PGLITE_DATA_DIR: '',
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

  it('blockiert Path-Traversal und isoliert Plugin-Präfixe strikt', () => {
    const ok = normalisiereUndPruefeStorageKey({
      clubId: 'club-1',
      teamId: 'team-1',
      pluginId: 'video',
      storagePrefix: 'video',
      objectPath: 'clips/spiel-1.mp4',
    });
    assert.equal(ok.key, 'clubs/club-1/teams/team-1/video/clips/spiel-1.mp4');

    assert.throws(
      () =>
        normalisiereUndPruefeStorageKey({
          clubId: 'club-1',
          teamId: 'team-1',
          pluginId: 'video',
          objectPath: '../anderes-team/geheim.mp4',
        }),
      (err: unknown) => err instanceof StoragePolicyError && err.code === 'INVALID_STORAGE_INPUT'
    );
  });

  it('registriert storage:provider nur bei expliziter Freigabe und routet über nodeId (#22)', async () => {
    const storageManifest: PluginManifest = {
      id: 'storage-s3',
      name: 'S3 Provider',
      kurzbeschreibung: 'Test Storage Provider',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.2.0',
      icon: 'hard-drive',
      permissions: ['storage:provider', 'core:storage-quota-manage', 'core:storage-nodes-manage'],
      navigation: { surface: 'system', scopes: ['global'] },
    };

    const storagePlugin = definiereBackendPlugin({
      manifest: storageManifest,
      storageProvider: erstelleMockStorageAdapter(providerAufrufe),
    });

    // Ohne Freigabe darf der Provider NICHT aktiv werden
    await appBundle.pluginHost.registriereBackendPlugin(storagePlugin, []);
    assert.equal(appBundle.storageBroker.holeProviderInfo().konfiguriert, false);

    // Mit expliziter Freigabe wird der Provider registriert
    await appBundle.pluginHost.registriereBackendPlugin(storagePlugin, [
      'storage:provider',
      'core:storage-quota-manage',
      'core:storage-nodes-manage',
    ]);
    assert.equal(appBundle.storageBroker.holeProviderInfo().konfiguriert, true);

    const club = await appBundle.repo.erstelleClub({ slug: 'sc-garage', name: 'SC Garage' });
    await appBundle.repo.setzeClubStorageNode(club.id, 'garage-eu-west');
    const team = await appBundle.repo.erstelleTeam({ clubId: club.id, slug: 't1', name: 'Team 1' });
    const aktualisiert = (await appBundle.repo.findeClubNachId(club.id))!;

    const videoManifest: PluginManifest = {
      id: 'video',
      name: 'Video',
      kurzbeschreibung: 'Video',
      version: '2.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.2.0',
      icon: 'film',
      permissions: ['storage:team-rw'],
      storagePrefix: 'video',
      navigation: { surface: 'app', scopes: ['team'] },
    };

    const scope = appBundle.storageBroker.erstellePluginScope({
      club: aktualisiert,
      team,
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

  it('erzwingt 90 %-Soft-Limit & 100 %-Hard-Limit (413), lässt Downloads aber immer offen (#24)', async () => {
    const club = await appBundle.repo.erstelleClub({ slug: 'sc-quota', name: 'SC Quota' });
    const team = await appBundle.repo.erstelleTeam({ clubId: club.id, slug: 't-q', name: 'Team Q' });

    // 1000 Bytes Quota, 90 % Soft-Limit
    await appBundle.repo.setzeClubSpeicherQuota(club.id, { quotaBytes: 1000, softLimitPercent: 90 });

    const videoManifest: PluginManifest = {
      id: 'video',
      name: 'Video',
      kurzbeschreibung: 'Video',
      version: '2.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.2.0',
      icon: 'film',
      permissions: ['storage:team-rw'],
      storagePrefix: 'video',
      navigation: { surface: 'app', scopes: ['team'] },
    };

    const scope = appBundle.storageBroker.erstellePluginScope({
      club: (await appBundle.repo.findeClubNachId(club.id))!,
      team,
      manifest: videoManifest,
    });

    // 920 Bytes -> Soft-Limit erreicht (>= 90 %), Upload erfolgreich
    await scope.getSignedUploadUrl({ objectPath: 'a.mp4', fileSizeBytes: 920 });
    const nachUpload = (await appBundle.repo.findeClubNachId(club.id))!;
    assert.equal(nachUpload.speicher.softLimitErreicht, true);
    assert.equal(nachUpload.speicher.hardLimitErreicht, false);

    // Weitere 200 Bytes -> über 1000 Bytes -> HTTP 413 STORAGE_QUOTA_EXCEEDED
    await assert.rejects(
      () => scope.getSignedUploadUrl({ objectPath: 'b.mp4', fileSizeBytes: 200 }),
      (err: unknown) =>
        err instanceof StoragePolicyError &&
        err.status === 413 &&
        err.code === 'STORAGE_QUOTA_EXCEEDED'
    );

    // Download bleibt trotz Quota-Limit vollständig erreichbar!
    const dl = await scope.getSignedDownloadUrl({ objectPath: 'a.mp4' });
    assert.ok(dl.url.includes('a.mp4'));
  });

  it('blockiert schreibende Gateway-Requests auf archivierte Teams mit 409, erlaubt aber GET (#25)', async () => {
    const club = await appBundle.repo.erstelleClub({ slug: 'sc-gw', name: 'SC Gateway' });
    const team = await appBundle.repo.erstelleTeam({ clubId: club.id, slug: 'alt', name: 'Alt-Team' });
    const user = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'gwuser', vollerName: 'GW User', email: 'gw@test.de' },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.speichereClubMitgliedschaft({
      userUuid: user.uuid,
      clubId: club.id,
      rolle: 'CLUB_ADMIN',
    });
    await appBundle.repo.setzeTeamStatus(team.id, 'ARCHIVED');

    const testPlugin = definiereBackendPlugin({
      manifest: {
        id: 'notizen',
        name: 'Notizen',
        kurzbeschreibung: 'Test',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
        icon: 'layers',
        permissions: ['db:plugin-schema'],
        navigation: { surface: 'app', scopes: ['team'] },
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
    await appBundle.repo.setzeScopeModulAktiv('team', team.id, 'notizen', true);
    await appBundle.pluginHost.registriereBackendPlugin(testPlugin, []);

    const loginRes = await fetch(`${baseUrl}/api/v2/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'gwuser', passwort: 'Geheim1234!' }),
    }).then((r) => r.json());

    const getRes = await fetch(`${baseUrl}/api/v2/plugins/notizen/teams/${team.id}/items`, {
      headers: { Authorization: `Bearer ${loginRes.token}` },
    });
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.isReadOnly, true);

    const postRes = await fetch(`${baseUrl}/api/v2/plugins/notizen/teams/${team.id}/items`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${loginRes.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ titel: 'Verboten im Archiv' }),
    });
    assert.equal(postRes.status, 409);
    const postBody = await postRes.json();
    assert.equal(postBody.code, 'TEAM_ARCHIVED_READ_ONLY');
  });

  it('erlaubt CLUB_ADMIN mandantenisolierte Modul-Freischaltung über core:org-manage (#28)', async () => {
    const clubA = await appBundle.repo.erstelleClub({ slug: 'sc-alpha', name: 'SC Alpha' });
    const teamA = await appBundle.repo.erstelleTeam({
      clubId: clubA.id,
      slug: 'u19',
      name: 'U19 Alpha',
    });
    const clubB = await appBundle.repo.erstelleClub({ slug: 'sc-beta', name: 'SC Beta' });
    const teamB = await appBundle.repo.erstelleTeam({
      clubId: clubB.id,
      slug: 'u17',
      name: 'U17 Beta',
    });

    const clubAdminA = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'admin_a', vollerName: 'Club Admin A', email: 'admin-a@test.de' },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.speichereClubMitgliedschaft({
      userUuid: clubAdminA.uuid,
      clubId: clubA.id,
      rolle: 'CLUB_ADMIN',
    });

    const teamAdminA = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'coach_a', vollerName: 'Team Admin A', email: 'coach-a@test.de' },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.speichereClubMitgliedschaft({
      userUuid: teamAdminA.uuid,
      clubId: clubA.id,
      rolle: 'CLUB_MEMBER',
    });
    await appBundle.repo.speichereTeamMitgliedschaft({
      userUuid: teamAdminA.uuid,
      teamId: teamA.id,
      rolle: 'TEAM_ADMIN',
    });

    // 1) org-admin System-Plugin nur mit core:org-manage (OHNE core:plugins-manage)
    const orgAdminPlugin = definiereBackendPlugin({
      manifest: {
        id: 'org-admin',
        name: 'Vereinsverwaltung',
        kurzbeschreibung: 'System-Plugin für Verein & Module',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
        icon: 'users',
        permissions: ['core:org-manage'],
        navigation: { surface: 'system', scopes: ['club'] },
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
          const scopeTyp = String(req.query.scopeTyp ?? '') as 'club' | 'team';
          const scopeId = String(req.query.scopeId ?? '');
          const active = await org.listScopeModules(scopeTyp, scopeId);
          return { status: 200, body: { active } };
        }
        if (req.method === 'POST' && req.path === '/toggle') {
          const body = req.body as {
            scopeTyp: 'club' | 'team';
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

    // 2) Fachmodul attendance (nur Team-Scope, global aktiviert)
    const attendancePlugin = definiereBackendPlugin({
      manifest: {
        id: 'attendance',
        name: 'Anwesenheit',
        kurzbeschreibung: 'Team-Anwesenheit',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
        icon: 'clipboard-check',
        permissions: ['db:plugin-schema'],
        navigation: { surface: 'app', scopes: ['team'] },
      },
      async handleRequest() {
        return { status: 200, body: { ok: true, modul: 'attendance' } };
      },
    });

    // 3) Global deaktiviertes Fachmodul (darf nicht gelistet oder aktiviert werden)
    const disabledAppManifest: PluginManifest = {
      id: 'disabled-app',
      name: 'Deaktiviertes Modul',
      kurzbeschreibung: 'Global aus',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.2.0',
      icon: 'layers',
      permissions: ['db:plugin-schema'],
      navigation: { surface: 'app', scopes: ['club', 'team'] },
    };

    // 4) Headless-Plugin (darf nicht in listAvailableModules auftauchen)
    const headlessManifest: PluginManifest = {
      id: 'mail-bridge',
      name: 'Mail Bridge',
      kurzbeschreibung: 'Headless',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.2.0',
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
      manifest: disabledAppManifest,
      enabledGlobally: false,
      approvedCapabilities: [],
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: headlessManifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });

    const loginAdminA = await fetch(`${baseUrl}/api/v2/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'admin_a', passwort: 'Geheim1234!' }),
    }).then((r) => r.json());

    const loginCoachA = await fetch(`${baseUrl}/api/v2/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'coach_a', passwort: 'Geheim1234!' }),
    }).then((r) => r.json());

    // Vor Aktivierung blockiert das Gateway den Zugriff auf attendance mit 403
    const vorAktivierung = await fetch(
      `${baseUrl}/api/v2/plugins/attendance/teams/${teamA.id}/ping`,
      { headers: { Authorization: `Bearer ${loginAdminA.token}` } }
    );
    assert.equal(vorAktivierung.status, 403);

    // listAvailableModules liefert nur global aktive surface === 'app'-Module
    const availRes = await fetch(
      `${baseUrl}/api/v2/plugins/org-admin/clubs/${clubA.id}/available`,
      { headers: { Authorization: `Bearer ${loginAdminA.token}` } }
    );
    assert.equal(availRes.status, 200);
    const availBody = (await availRes.json()) as { modules: string[] };
    assert.ok(availBody.modules.includes('attendance'));
    assert.ok(!availBody.modules.includes('org-admin'));
    assert.ok(!availBody.modules.includes('disabled-app'));
    assert.ok(!availBody.modules.includes('mail-bridge'));

    // CLUB_ADMIN darf attendance für eigenes Team aktivieren -> anschließend 200 am Gateway
    const enableRes = await fetch(
      `${baseUrl}/api/v2/plugins/org-admin/clubs/${clubA.id}/toggle`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginAdminA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scopeTyp: 'team',
          scopeId: teamA.id,
          pluginId: 'attendance',
          enabled: true,
        }),
      }
    );
    assert.equal(enableRes.status, 200);

    const listScopeRes = await fetch(
      `${baseUrl}/api/v2/plugins/org-admin/clubs/${clubA.id}/scope?scopeTyp=team&scopeId=${teamA.id}`,
      { headers: { Authorization: `Bearer ${loginAdminA.token}` } }
    );
    assert.equal(listScopeRes.status, 200);
    const listScopeBody = (await listScopeRes.json()) as { active: string[] };
    assert.deepEqual(listScopeBody.active, ['attendance']);

    const nachAktivierung = await fetch(
      `${baseUrl}/api/v2/plugins/attendance/teams/${teamA.id}/ping`,
      { headers: { Authorization: `Bearer ${loginAdminA.token}` } }
    );
    assert.equal(nachAktivierung.status, 200);

    // Nicht unterstützter Scope (attendance erlaubt nur 'team', nicht 'club') -> 400
    const wrongScopeRes = await fetch(
      `${baseUrl}/api/v2/plugins/org-admin/clubs/${clubA.id}/toggle`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginAdminA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scopeTyp: 'club',
          scopeId: clubA.id,
          pluginId: 'attendance',
          enabled: true,
        }),
      }
    );
    assert.equal(wrongScopeRes.status, 400);

    // System-Plugin darf nicht per org-Scope geschaltet werden -> 403
    const systemToggleRes = await fetch(
      `${baseUrl}/api/v2/plugins/org-admin/clubs/${clubA.id}/toggle`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginAdminA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scopeTyp: 'club',
          scopeId: clubA.id,
          pluginId: 'org-admin',
          enabled: false,
        }),
      }
    );
    assert.equal(systemToggleRes.status, 403);

    // Strikte Mandanten-Isolation: CLUB_ADMIN A darf fremden Club B / Team B weder lesen noch schalten -> 403
    const fremdClubToggle = await fetch(
      `${baseUrl}/api/v2/plugins/org-admin/clubs/${clubA.id}/toggle`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginAdminA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scopeTyp: 'team',
          scopeId: teamB.id,
          pluginId: 'attendance',
          enabled: true,
        }),
      }
    );
    assert.equal(fremdClubToggle.status, 403);

    const fremdClubRead = await fetch(
      `${baseUrl}/api/v2/plugins/org-admin/clubs/${clubA.id}/scope?scopeTyp=club&scopeId=${clubB.id}`,
      { headers: { Authorization: `Bearer ${loginAdminA.token}` } }
    );
    assert.equal(fremdClubRead.status, 403);

    // TEAM_ADMIN ohne CLUB_ADMIN-Rolle darf keine Module für Verein/Team freischalten -> 403
    const coachToggle = await fetch(
      `${baseUrl}/api/v2/plugins/org-admin/clubs/${clubA.id}/toggle`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginCoachA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scopeTyp: 'team',
          scopeId: teamA.id,
          pluginId: 'attendance',
          enabled: false,
        }),
      }
    );
    assert.equal(coachToggle.status, 403);
  });
});

