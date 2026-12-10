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

  it('vergibt für neue Vereine automatisch Standard-Quota (25 GiB) und übernimmt storage.defaults (Handshake 01 / #1)', async () => {
    const clubDefault = await appBundle.repo.erstelleClub({
      slug: 'sv-default-quota',
      name: 'SV Default Quota',
    });
    assert.equal(clubDefault.speicher.quotaBytes, DEFAULT_STORAGE_QUOTA_CONFIG.defaultQuotaBytes);
    assert.equal(clubDefault.speicher.quotaBytes, 25 * 1024 * 1024 * 1024);
    assert.equal(clubDefault.speicher.softLimitPercent, 90);
    assert.equal(clubDefault.speicher.nodeId, 'default');

    // Ungültige Werte werden sauber abgelehnt (400)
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

    // Neue globale Standard-Quota setzen (10 GiB, 85 %, qualifizierte Node-ID)
    const zehnGiB = 10 * 1024 * 1024 * 1024;
    const gespeichert = await appBundle.repo.speichereStandardSpeicherQuota({
      defaultQuotaBytes: zehnGiB,
      defaultSoftLimitPercent: 85,
      defaultNodeId: 's3:garage-eu-1',
    });
    assert.equal(gespeichert.defaultQuotaBytes, zehnGiB);
    assert.equal(gespeichert.defaultSoftLimitPercent, 85);
    assert.equal(gespeichert.defaultNodeId, 's3:garage-eu-1');

    const clubNeu = await appBundle.repo.erstelleClub({
      slug: 'sv-custom-default',
      name: 'SV Custom Default',
    });
    assert.equal(clubNeu.speicher.quotaBytes, zehnGiB);
    assert.equal(clubNeu.speicher.softLimitPercent, 85);
    assert.equal(clubNeu.speicher.nodeId, 's3:garage-eu-1');

    // Bestehender Verein bleibt unberührt; explizites null bleibt ebenfalls erlaubt
    const clubUnbegrenzt = await appBundle.repo.erstelleClub({
      slug: 'sv-explizit-unbegrenzt',
      name: 'SV Unbegrenzt',
      storageQuotaBytes: null,
    });
    assert.equal(clubUnbegrenzt.speicher.quotaBytes, null);

    // Qualifizierte Node-IDs in setzeClubStorageNode & parseQualifiedNodeId
    const aktualisiert = await appBundle.repo.setzeClubStorageNode(
      clubDefault.id,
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

    // Standard-Setting für nachfolgende Tests zurück auf Default setzen
    await appBundle.repo.speichereStandardSpeicherQuota(DEFAULT_STORAGE_QUOTA_CONFIG);
  });

  it('erzwingt Multi-Driver-Registry, Capability-Schutz (storage:driver) und Cold-Start-Hook (Handshake 01 / #2)', async () => {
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
        version: '2.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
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
        minCoreVersion: '0.2.0',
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
        minCoreVersion: '0.2.0',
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
        minCoreVersion: '0.2.0',
        icon: 'hard-drive',
        permissions: ['storage:driver'],
        navigation: { surface: 'headless', scopes: ['global'] },
      },
      storageDriver: erstelleMockDriver('broken-drv', [], true),
    });

    // 1) Ohne Freigabe von storage:driver darf der Driver NICHT registriert werden
    await appBundle.pluginHost.registriereBackendPlugin(s3DriverPlugin, []);
    assert.equal(appBundle.storageBroker.listeDriver().length, 0);
    assert.equal(appBundle.storageBroker.holeDriver('s3'), null);

    // 2) Mit Freigabe werden s3 und mock-b parallel registriert; Kollision wird abgelehnt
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

    // listAllNodes aggregiert beide intakten Driver und fängt Fehler des defekten Drivers ab
    const alleNodes = await appBundle.storageBroker.listeAlleDriverNodes();
    assert.deepEqual(
      alleNodes.map((n) => n.qualifiedNodeId).sort(),
      ['mock-b:local-1', 's3:garage-eu-1']
    );

    // 3) Zentrales storage:provider-Plugin erhält Cold-Start-Hook UND ctx.coreAdmin.storageDrivers
    let attachedDriversScope: PluginCoreStorageDriversScope | null = null;
    const baseProvider = erstelleMockStorageAdapter(providerAufrufe);
    const orchestratorPlugin = definiereBackendPlugin({
      manifest: {
        id: 'storage',
        name: 'Storage Core',
        kurzbeschreibung: 'Zentraler Storage-Orchestrator',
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

    // Cold-Start-Hook wurde sofort bei Registrierung aufgerufen
    assert.ok(attachedDriversScope);
    assert.ok((attachedDriversScope as PluginCoreStorageDriversScope).getDriver('s3'));

    // 4) Fachplugin ohne storage:provider erhält niemals ctx.coreAdmin.storageDrivers
    const videoAppPlugin = definiereBackendPlugin({
      manifest: {
        id: 'video-check',
        name: 'Video Check',
        kurzbeschreibung: 'Test-Fachplugin',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
        icon: 'film',
        permissions: ['storage:team-rw'],
        navigation: { surface: 'app', scopes: ['team'] },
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
      club: null,
      team: null,
      clubRolle: null,
      effektiveTeamRolle: null,
      userGroups: [],
    });
    assert.equal(sysCtx.coreAdmin?.storageDrivers, undefined);

    // HTTP-Verifikation über System-Gateway & GET /api/v2/admin/system/clubs-storage
    const sysLogin = await fetch(`${baseUrl}/api/v2/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'sys_storage', passwort: 'Geheim1234!' }),
    }).then((r) => r.json());

    const drvRes = await fetch(`${baseUrl}/api/v2/plugins/storage/system/drivers`, {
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

    const clubsStorageRes = await fetch(`${baseUrl}/api/v2/admin/system/clubs-storage`, {
      headers: { Authorization: `Bearer ${sysLogin.token}` },
    });
    assert.equal(clubsStorageRes.status, 200);
    const clubsStorageBody = (await clubsStorageRes.json()) as {
      defaultQuota: { defaultQuotaBytes: number | null; defaultSoftLimitPercent: number };
      clubs: unknown[];
    };
    assert.equal(
      clubsStorageBody.defaultQuota.defaultQuotaBytes,
      DEFAULT_STORAGE_QUOTA_CONFIG.defaultQuotaBytes
    );
    assert.ok(Array.isArray(clubsStorageBody.clubs));

    // Entzug von storage:driver entfernt den Driver sofort aus dem StorageBroker
    await appBundle.pluginHost.registriereBackendPlugin(mockBDriverPlugin, []);
    assert.equal(appBundle.storageBroker.holeDriver('mock-b'), null);

    // Cleanup der Test-Driver
    appBundle.pluginHost.entferneBackendPlugin('storage-driver-s3');
    appBundle.pluginHost.entferneBackendPlugin('storage-driver-b');
    appBundle.pluginHost.entferneBackendPlugin('storage-driver-broken');
  });

  it('BYO-Storage (Handshake 2.1–2.4): ownerScope-Isolation (403), BYO-Quota-Bypass, ctx.selfServiceStorage & Account-System-Panel', async () => {
    const userA = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'byo_user_a', vollerName: 'BYO User A', email: 'byo-a@test.de' },
      hashPasswort('Geheim1234!')
    );
    const userB = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'byo_user_b', vollerName: 'BYO User B', email: 'byo-b@test.de' },
      hashPasswort('Geheim1234!')
    );
    const clubA = await appBundle.repo.erstelleClub({
      slug: 'byo-club-a',
      name: 'BYO Club A',
      storageQuotaBytes: 1000, // winzige System-Quota
    });
    const clubB = await appBundle.repo.erstelleClub({
      slug: 'byo-club-b',
      name: 'BYO Club B',
      storageQuotaBytes: 1000,
    });
    await appBundle.repo.speichereClubMitgliedschaft({
      userUuid: userA.uuid,
      clubId: clubA.id,
      rolle: 'CLUB_ADMIN',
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
        nodeId: 'c-a-bucket',
        qualifiedNodeId: 'byo-s3:c-a-bucket',
        label: 'Club A Bucket',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: `club:${clubA.id}`,
      },
      {
        driverId: 'byo-s3',
        nodeId: 'c-b-bucket',
        qualifiedNodeId: 'byo-s3:c-b-bucket',
        label: 'Club B Bucket',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: `club:${clubB.id}`,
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
        minCoreVersion: '0.2.0',
        icon: 'hard-drive',
        permissions: ['storage:driver'],
        navigation: { surface: 'headless', scopes: ['global'] },
      },
      storageDriver: byoDriver,
    });
    await appBundle.pluginHost.registriereBackendPlugin(byoDriverPlugin, ['storage:driver']);

    // Storage-System-Plugin mit ui:account-panel + ui:club-panel + storage:provider
    const storageSelfServicePlugin = definiereBackendPlugin({
      manifest: {
        id: 'storage-selfservice-test',
        name: 'Storage Self-Service',
        kurzbeschreibung: 'BYO Self-Service Panel',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
        icon: 'hard-drive',
        permissions: [
          'storage:provider',
          'ui:account-panel',
          'ui:club-panel',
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
              id: 'club-storage',
              target: 'club',
              group: 'Speicher',
              label: 'Vereins-Speicher',
              labelEn: 'Club Storage',
              routeSegment: 'club-storage',
              requiredClubRoles: ['CLUB_ADMIN'],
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

    const loginA = (await fetch(`${baseUrl}/api/v2/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'byo_user_a', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    // 1) System-Plugin mit ui:account-panel ist unter /me/* direkt erreichbar (ohne Modul-Aktivierung)
    const overviewRes = await fetch(
      `${baseUrl}/api/v2/plugins/storage-selfservice-test/me/self-service/overview`,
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

    // 2) User A darf NICHT User B's BYO-Node zuweisen -> 403 STORAGE_NODE_SCOPE_MISMATCH
    const foreignUserAssign = await fetch(
      `${baseUrl}/api/v2/plugins/storage-selfservice-test/me/self-service/activate`,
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

    // 3) User A darf eigenen BYO-Node aktivieren -> istByoNode=true auch in /api/v2/auth/me
    const ownUserAssign = await fetch(
      `${baseUrl}/api/v2/plugins/storage-selfservice-test/me/self-service/activate`,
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
    const ownUserBody = (await ownUserAssign.json()) as { status: { istByoNode?: boolean; nodeId: string } };
    assert.equal(ownUserBody.status.istByoNode, true);
    assert.equal(ownUserBody.status.nodeId, 'byo-s3:u-a-bucket');

    const meBody = (await fetch(`${baseUrl}/api/v2/auth/me`, {
      headers: { Authorization: `Bearer ${loginA.token}` },
    }).then((r) => r.json())) as { user: { speicher?: { istByoNode?: boolean } } };
    assert.equal(meBody.user.speicher?.istByoNode, true);

    // 4) BYO-Quota-Bypass: Trotz 0 B System-Quota gelingt Upload auf eigenem BYO-Node & usedBytes wird mitgezählt
    const userManifest: PluginManifest = {
      id: 'user-notes',
      name: 'Notizen',
      kurzbeschreibung: 'User Notes',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.2.0',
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

    // 5) Direkter Scope-Mismatch-Schutz im Broker (Upload, Download & Delete auf fremdem BYO-Node -> 403)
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

    // Rückwechsel auf 'default' per Self-Service klappt und sperrt bei 0 B wieder mit 413
    const resetDefault = await fetch(
      `${baseUrl}/api/v2/plugins/storage-selfservice-test/me/self-service/activate`,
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

    // 6) Club-Self-Service: CLUB_ADMIN darf eigenen Club-BYO-Node aktivieren, aber nicht Club B's Node
    const foreignClubAssign = await fetch(
      `${baseUrl}/api/v2/plugins/storage-selfservice-test/clubs/${clubA.id}/self-service/activate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ nodeId: 'byo-s3:c-b-bucket' }),
      }
    );
    assert.equal(foreignClubAssign.status, 403);

    const ownClubAssign = await fetch(
      `${baseUrl}/api/v2/plugins/storage-selfservice-test/clubs/${clubA.id}/self-service/activate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${loginA.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ nodeId: 'byo-s3:c-a-bucket' }),
      }
    );
    assert.equal(ownClubAssign.status, 200);

    // Club A hat nur 1000 B System-Quota, kann auf eigenem BYO-Node aber 5000 B hochladen!
    const clubScopeA = appBundle.storageBroker.erstellePluginScope({
      club: clubA,
      manifest: {
        ...userManifest,
        id: 'club-media',
        permissions: ['storage:club-rw'],
        navigation: { surface: 'app', scopes: ['club'] },
      },
    });
    const clubByoUpload = await clubScopeA.getSignedUploadUrl({
      objectPath: 'banner.png',
      fileSizeBytes: 5000,
    });
    assert.ok(clubByoUpload.url.includes('byo-s3:c-a-bucket'));

    // Cleanup
    appBundle.pluginHost.entferneBackendPlugin('storage-driver-byo');
    appBundle.pluginHost.entferneBackendPlugin('storage-selfservice-test');
  });

  it('Harte Team-Unterkontingente (Handshake 2.5): Team-413 trotz freiem Club-Pool, Doppelbuchung & SDK-Methoden', async () => {
    const providerPlugin = definiereBackendPlugin({
      manifest: {
        id: 'storage-team-quota-provider',
        name: 'Team Quota Storage',
        kurzbeschreibung: 'Test Storage Provider',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.2.0',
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

    const club = await appBundle.repo.erstelleClub({
      slug: 'sv-team-subquota',
      name: 'SV Team Subquota',
      storageQuotaBytes: 100_000, // 100 KB Club-Pool
    });
    const teamLimited = await appBundle.repo.erstelleTeam({
      clubId: club.id,
      slug: 'u19',
      name: 'U19',
    });
    const teamUnlimited = await appBundle.repo.erstelleTeam({
      clubId: club.id,
      slug: 'herren',
      name: 'Herren',
    });

    const clubAdmin = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'ca_tq', vollerName: 'Club Admin TQ', email: 'ca-tq@test.de' },
      hashPasswort('Geheim1234!')
    );
    const sysadmin = await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'sys_tq',
        vollerName: 'Sys TQ',
        email: 'sys-tq@test.de',
        istSysadmin: true,
      },
      hashPasswort('Geheim1234!')
    );

    const clubAdminCtx = appBundle.pluginHost.erstelleKontext({
      plugin: providerPlugin,
      approvedCapabilities: ['storage:provider', 'core:storage-quota-manage'],
      user: clubAdmin,
      club,
      team: null,
      clubRolle: 'CLUB_ADMIN',
      effektiveTeamRolle: 'TEAM_ADMIN',
      userGroups: [],
    });
    const sysCtx = appBundle.pluginHost.erstelleKontext({
      plugin: providerPlugin,
      approvedCapabilities: ['storage:provider', 'core:storage-quota-manage'],
      user: sysadmin,
      club: null,
      team: null,
      clubRolle: null,
      effektiveTeamRolle: null,
      userGroups: [],
    });

    // Standard: team.speicher.quotaBytes === null (nutzt Club-Pool)
    const initialList = await clubAdminCtx.coreAdmin!.storageQuota!.listTeamStorages(club.id);
    assert.equal(initialList.length, 2);
    assert.equal(initialList.find((t) => t.teamId === teamLimited.id)?.speicher.quotaBytes, null);

    // Club-Admin vergibt 2.000 Bytes Unterkontingent für U19
    const gesetzt = await clubAdminCtx.coreAdmin!.storageQuota!.setTeamQuota(teamLimited.id, {
      quotaBytes: 2000,
      softLimitPercent: 80,
    });
    assert.equal(gesetzt?.quotaBytes, 2000);
    assert.equal(gesetzt?.softLimitPercent, 80);

    const videoManifest: PluginManifest = {
      id: 'video-tq',
      name: 'Video TQ',
      kurzbeschreibung: 'Video',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.2.0',
      icon: 'film',
      permissions: ['storage:team-rw'],
      navigation: { surface: 'app', scopes: ['team'] },
    };

    const u19Scope = appBundle.storageBroker.erstellePluginScope({
      club,
      team: teamLimited,
      manifest: videoManifest,
    });
    const herrenScope = appBundle.storageBroker.erstellePluginScope({
      club,
      team: teamUnlimited,
      manifest: videoManifest,
    });

    // 1.500 Bytes Upload in U19 klappt und bucht sowohl Team (1.500) als auch Club (1.500)
    await u19Scope.getSignedUploadUrl({ objectPath: 'v1.mp4', fileSizeBytes: 1500 });
    const u19NachUpload = await clubAdminCtx.coreAdmin!.storageQuota!.getTeamStorage(teamLimited.id);
    assert.equal(u19NachUpload?.usedBytes, 1500);
    const clubNachUpload = await appBundle.repo.findeClubNachId(club.id);
    assert.equal(clubNachUpload?.speicher.usedBytes, 1500);

    // Weiterer 1.000 Bytes Upload in U19 überschreitet Team-Limit (2.000) trotz 100.000 Club-Pool -> 413!
    await assert.rejects(
      () => u19Scope.getSignedUploadUrl({ objectPath: 'v2.mp4', fileSizeBytes: 1000 }),
      (err: unknown) =>
        err instanceof StoragePolicyError &&
        err.status === 413 &&
        err.code === 'STORAGE_QUOTA_EXCEEDED'
    );

    // Herren-Team ohne eigenes Unterkontingent darf problemlos 5.000 Bytes hochladen
    await herrenScope.getSignedUploadUrl({ objectPath: 'h1.mp4', fileSizeBytes: 5000 });
    const clubNachHerren = await appBundle.repo.findeClubNachId(club.id);
    assert.equal(clubNachHerren?.speicher.usedBytes, 6500);

    // Delete zieht von Team & Club ab; Reconcile korrigiert Team-Verbrauch exakt (nur Sysadmin)
    await u19Scope.deleteObject('v1.mp4', 1000);
    assert.equal(
      (await clubAdminCtx.coreAdmin!.storageQuota!.getTeamStorage(teamLimited.id))?.usedBytes,
      500
    );
    await assert.rejects(
      () => clubAdminCtx.coreAdmin!.storageQuota!.reconcileTeamUsage(teamLimited.id, 1234),
      (err: unknown) => (err as { status?: number }).status === 403
    );
    const reconciled = await sysCtx.coreAdmin!.storageQuota!.reconcileTeamUsage(teamLimited.id, 1234);
    assert.equal(reconciled?.usedBytes, 1234);

    appBundle.pluginHost.entferneBackendPlugin('storage-team-quota-provider');
  });
});


