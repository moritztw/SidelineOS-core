import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  SIDELINE_SDK_VERSION,
  definiereBackendPlugin,
  type StorageProviderAdapter,
} from '../../src/sdk/plugin.ts';
import { erstelleCoreApp } from '../../src/server/app.ts';
import { bootstrapCoreInstance } from '../../src/server/bootstrap.ts';
import { loadCoreConfig } from '../../src/server/config.ts';
import { erstelleDatenbankClient, type CoreDatabaseClient } from '../../src/server/db/client.ts';
import { CoreRepository } from '../../src/server/db/coreRepository.ts';
import { ermittleSpaceStoragePrefix, StorageBroker } from '../../src/server/gateway/storageBroker.ts';
import { hashPasswort } from '../../src/server/security.ts';

function erstelleMockProvider(): StorageProviderAdapter {
  return {
    providerId: 'mock-v3',
    label: 'Mock v3 S3',
    async presignUpload({ nodeId, key, expiresInSeconds }) {
      return { url: `https://${nodeId}.v3.test/${key}`, key, expiresIn: expiresInSeconds };
    },
    async presignDownload({ nodeId, key, expiresInSeconds }) {
      return { url: `https://${nodeId}.v3.test/${key}?dl=1`, key, expiresIn: expiresInSeconds };
    },
    async initiateMultipartUpload({ key }) {
      return { uploadId: 'mp-v3', key };
    },
    async presignMultipartPart({ nodeId, key, partNumber, expiresInSeconds }) {
      return {
        url: `https://${nodeId}.v3.test/${key}?p=${partNumber}`,
        key,
        partNumber,
        expiresIn: expiresInSeconds,
      };
    },
    async completeMultipartUpload({ key }) {
      return { key, etag: '"etag-v3"' };
    },
    async abortMultipartUpload() {},
    async deleteObject() {},
  };
}

describe('SDK v3.0 / Core 0.3.0: Migration 004, Unified Spaces, Grants, DSGVO-Analytics, Suche & Guest-Routes', () => {
  let db: CoreDatabaseClient;
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let appBundle: ReturnType<typeof erstelleCoreApp>;
  let sysadminToken = '';
  let sysadminUuid = '';

  before(async () => {
    const config = loadCoreConfig({
      NODE_ENV: 'test',
      DATABASE_URL: '',
      PGLITE_DATA_DIR: 'memory://',
      SESSION_SECRET: 'sdk-v3-spaces-grants-analytics-secret-32-zeichen',
    });
    db = await erstelleDatenbankClient(config);
    await bootstrapCoreInstance(db, config);
    appBundle = erstelleCoreApp({ db, config });

    const sysadmin = await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'v3_sysadmin',
        vollerName: 'V3 Sysadmin',
        email: 'v3-sysadmin@test.de',
        istSysadmin: true,
      },
      hashPasswort('Geheim1234!')
    );
    sysadminUuid = sysadmin.uuid;

    const server = http.createServer(appBundle.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Server-Port fehlt.');
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));

    const login = (await fetch(`${baseUrl}/api/v3/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'v3_sysadmin', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };
    sysadminToken = login.token;
  });

  after(async () => {
    await closeServer();
    await db.close();
  });

  it('Migration 004: migriert v0.2 clubs/teams/memberships verlustfrei nach core.spaces & bewahrt Legacy-S3-Präfixe', async () => {
    const migConfig = loadCoreConfig({
      NODE_ENV: 'test',
      DATABASE_URL: '',
      PGLITE_DATA_DIR: 'memory://',
      SESSION_SECRET: 'migration-004-test-secret-mindestens-32-zeichen',
    });
    const migDb = await erstelleDatenbankClient(migConfig);
    try {
      const migDir = path.resolve(process.cwd(), 'src/server/db/migrations');
      for (const datei of [
        '001_core_v2.sql',
        '002_core_multiscope_and_ops.sql',
        '003_team_storage_quotas.sql',
      ]) {
        const sql = await fs.readFile(path.join(migDir, datei), 'utf8');
        await migDb.exec(sql);
      }

      // v0.2 Bestandsdaten in clubs, teams, memberships & scope_modules anlegen
      await migDb.query(
        `INSERT INTO core.users (uuid, username, display_name, email, password_hash, is_sysadmin)
         VALUES ($1, 'legacy_coach', 'Legacy Coach', 'legacy@test.de', $2, FALSE)`,
        ['u-legacy-1', hashPasswort('Geheim1234!')]
      );
      await migDb.query(
        `INSERT INTO core.clubs (id, slug, name, storage_quota_bytes, storage_used_bytes, storage_node_id)
         VALUES ('club-legacy-1', 'tsv-legacy', 'TSV Legacy', 5000000, 12345, 'garage-1')`
      );
      await migDb.query(
        `INSERT INTO core.teams (id, club_id, slug, name, status, storage_quota_bytes, storage_used_bytes)
         VALUES ('team-legacy-1', 'club-legacy-1', 'herren-1', 'Herren 1', 'ACTIVE', 2000000, 4000)`
      );
      await migDb.query(
        `INSERT INTO core.club_memberships (id, user_uuid, club_id, role, status)
         VALUES ('cmem-legacy-1', 'u-legacy-1', 'club-legacy-1', 'CLUB_ADMIN', 'ACTIVE')`
      );
      await migDb.query(
        `INSERT INTO core.team_memberships (id, user_uuid, team_id, role, groups, status)
         VALUES ('tmem-legacy-1', 'u-legacy-1', 'team-legacy-1', 'TEAM_ADMIN', '["Offense","QB"]'::jsonb, 'ACTIVE')`
      );
      await migDb.query(
        `INSERT INTO core.installed_plugins (plugin_id, version, enabled_globally, manifest_json)
         VALUES ('video', '2.0.0', TRUE, '{"id":"video","name":"Video"}'::jsonb)`
      );
      await migDb.query(
        `INSERT INTO core.scope_modules (scope_type, scope_id, plugin_id, enabled)
         VALUES ('team', 'team-legacy-1', 'video', TRUE)`
      );

      // Migration 004 ausführen
      const sql004 = await fs.readFile(
        path.join(migDir, '004_unified_spaces_and_analytics.sql'),
        'utf8'
      );
      await migDb.exec(sql004);

      const migRepo = new CoreRepository(migDb);
      const clubSpace = await migRepo.findeSpaceNachId('club-legacy-1');
      const teamSpace = await migRepo.findeSpaceNachId('team-legacy-1');
      assert.ok(clubSpace);
      assert.ok(teamSpace);

      assert.equal(clubSpace.depth, 0);
      assert.equal(clubSpace.kind, 'club');
      assert.equal(clubSpace.legacyClubId, 'club-legacy-1');
      assert.equal(clubSpace.legacyTeamId, null);
      assert.equal(clubSpace.speicher.usedBytes, 12345);
      assert.equal(clubSpace.speicher.nodeId, 'garage-1');

      assert.equal(teamSpace.depth, 1);
      assert.equal(teamSpace.parentSpaceId, 'club-legacy-1');
      assert.equal(teamSpace.rootSpaceId, 'club-legacy-1');
      assert.equal(teamSpace.kind, 'team');
      assert.equal(teamSpace.legacyClubId, 'club-legacy-1');
      assert.equal(teamSpace.legacyTeamId, 'team-legacy-1');
      assert.equal(teamSpace.speicher.usedBytes, 4000);

      // Mitgliedschaften & Tags wurden verlustfrei überführt
      const teamMem = await migRepo.findeSpaceMitgliedschaft('u-legacy-1', 'team-legacy-1');
      assert.equal(teamMem?.rolle, 'SPACE_ADMIN');
      assert.deepEqual(teamMem?.tags, ['Offense', 'QB']);

      // Scope-Module wurden auf ('space', teamId) umgestellt
      assert.equal(await migRepo.istScopeModulAktiv('space', 'team-legacy-1', 'video'), true);

      // Legacy-S3-Präfix bleibt 1:1 erhalten, neue v0.3-Spaces nutzen spaces/<id>/...
      assert.equal(
        ermittleSpaceStoragePrefix({
          space: teamSpace,
          pluginId: 'video',
          storagePrefix: 'video',
        }),
        'clubs/club-legacy-1/teams/team-legacy-1/video/'
      );
      const neuerSpace = await migRepo.erstelleSpace({
        parentSpaceId: 'club-legacy-1',
        slug: 'offense-neu',
        name: 'Offense Neu',
        kind: 'unit',
      });
      assert.equal(
        ermittleSpaceStoragePrefix({
          space: neuerSpace,
          pluginId: 'video',
          storagePrefix: 'video',
        }),
        `spaces/${neuerSpace.id}/video/`
      );
    } finally {
      await migDb.close();
    }
  });

  it('4-Ebenen-Hierarchie (Depth 0..3) & inheritParentAdmins-Opt-out', async () => {
    const root = await appBundle.repo.erstelleSpace({
      slug: 'org-depth',
      name: 'Org Depth',
      kind: 'club',
    });
    assert.equal(root.depth, 0);

    const lvl1 = await appBundle.repo.erstelleSpace({
      parentSpaceId: root.id,
      slug: 'abteilung',
      name: 'Abteilung Football',
      kind: 'department',
    });
    assert.equal(lvl1.depth, 1);

    const lvl2 = await appBundle.repo.erstelleSpace({
      parentSpaceId: lvl1.id,
      slug: 'herren',
      name: 'Herren',
      kind: 'team',
    });
    assert.equal(lvl2.depth, 2);

    const lvl3Inherited = await appBundle.repo.erstelleSpace({
      parentSpaceId: lvl2.id,
      slug: 'offense',
      name: 'Offense',
      kind: 'unit',
      inheritParentAdmins: true,
    });
    assert.equal(lvl3Inherited.depth, 3);

    const lvl3Private = await appBundle.repo.erstelleSpace({
      parentSpaceId: lvl2.id,
      slug: 'vorstand-intern',
      name: 'Vertraulich',
      kind: 'group',
      inheritParentAdmins: false,
    });
    assert.equal(lvl3Private.depth, 3);

    // Ebene 4 muss hart abgelehnt werden (sowohl im Repo als auch über HTTP 400)
    await assert.rejects(
      () =>
        appBundle.repo.erstelleSpace({
          parentSpaceId: lvl3Inherited.id,
          slug: 'zu-tief',
          name: 'Zu tief',
          kind: 'group',
        }),
      /Maximale Space-Verschachtelung/
    );

    const depth4Res = await fetch(`${baseUrl}/api/v3/spaces`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        parentSpaceId: lvl3Inherited.id,
        slug: 'ebene-4',
        name: 'Ebene 4',
        kind: 'group',
      }),
    });
    assert.equal(depth4Res.status, 400);
    const depth4Body = (await depth4Res.json()) as { code: string };
    assert.equal(depth4Body.code, 'MAX_SPACE_DEPTH_EXCEEDED');

    // Breadcrumbs liefern die vollständige 4-stufige Kette
    const crumbs = await appBundle.repo.holeSpaceBreadcrumbs(lvl3Inherited.id);
    assert.deepEqual(
      crumbs.map((c) => c.depth),
      [0, 1, 2, 3]
    );

    // Root-Admin erbt SPACE_ADMIN in lvl3Inherited, aber NICHT in lvl3Private (inheritParentAdmins: false)
    const rootAdmin = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'depth_admin', vollerName: 'Depth Admin', email: 'depth-admin@test.de' },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: rootAdmin.uuid,
      spaceId: root.id,
      rolle: 'SPACE_ADMIN',
    });

    const berInherited = await appBundle.repo.ermittleEffektiveSpaceBerechtigung(
      rootAdmin.uuid,
      lvl3Inherited.id
    );
    assert.equal(berInherited?.effektiveRolle, 'SPACE_ADMIN');
    assert.equal(berInherited?.istGeerbtVonParentAdmin, true);

    const berPrivate = await appBundle.repo.ermittleEffektiveSpaceBerechtigung(
      rootAdmin.uuid,
      lvl3Private.id
    );
    assert.equal(berPrivate?.effektiveRolle, null);
    assert.equal(berPrivate?.istGeerbtVonParentAdmin, false);
  });

  it('Checkout-Lock (423 SPACE_LOCKED): blockiert Writes & Uploads, erlaubt GET & Downloads, Unlock hebt Sperre auf', async () => {
    const providerPlugin = definiereBackendPlugin({
      manifest: {
        id: 'mock-lock-storage',
        name: 'Lock Storage',
        kurzbeschreibung: 'Storage für Lock-Test',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'hard-drive',
        permissions: ['storage:provider'],
        navigation: { surface: 'system', scopes: ['global'] },
      },
      storageProvider: erstelleMockProvider(),
    });
    await appBundle.pluginHost.registriereBackendPlugin(providerPlugin, ['storage:provider']);

    const playbookPlugin = definiereBackendPlugin({
      manifest: {
        id: 'lock-playbook',
        name: 'Lock Playbook',
        kurzbeschreibung: 'Test-Plugin für 423 SPACE_LOCKED',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'creation',
        icon: 'book-open',
        permissions: ['storage:space-rw'],
        navigation: { surface: 'app', scopes: ['space'], section: 'creation' },
      },
      async handleRequest(req, ctx) {
        return {
          status: 200,
          body: {
            method: req.method,
            isReadOnly: ctx.isReadOnly,
            lockInfo: ctx.lockInfo,
          },
        };
      },
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: playbookPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });
    await appBundle.pluginHost.registriereBackendPlugin(playbookPlugin, []);

    const space = await appBundle.repo.erstelleSpace({
      slug: 'lock-team',
      name: 'Lock Team',
      kind: 'team',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: sysadminUuid,
      spaceId: space.id,
      rolle: 'SPACE_ADMIN',
    });
    await appBundle.repo.setzeScopeModulAktiv('space', space.id, 'lock-playbook', true);

    // Space per System-Admin sperren (Checkout auf SidelineOS-Mobile-Node)
    const lockRes = await fetch(`${baseUrl}/api/v3/admin/system/spaces/${space.id}/lock`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ownerNode: 'mobile-node-raspi-01',
        expiresAt: '2027-01-01T12:00:00.000Z',
      }),
    });
    assert.equal(lockRes.status, 200);

    // GET im Gateway klappt und meldet isReadOnly + lockInfo
    const getRes = await fetch(`${baseUrl}/api/v3/plugins/lock-playbook/spaces/${space.id}/plays`, {
      headers: { Authorization: `Bearer ${sysadminToken}` },
    });
    assert.equal(getRes.status, 200);
    const getBody = (await getRes.json()) as {
      isReadOnly: boolean;
      lockInfo: { ownerNode: string; expiresAt?: string | null } | null;
    };
    assert.equal(getBody.isReadOnly, true);
    assert.ok(getBody.lockInfo);
    assert.equal(getBody.lockInfo?.ownerNode, 'mobile-node-raspi-01');

    // POST wird am Gateway mit 423 SPACE_LOCKED geblockt
    const postRes = await fetch(`${baseUrl}/api/v3/plugins/lock-playbook/spaces/${space.id}/plays`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sysadminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Sweep' }),
    });
    assert.equal(postRes.status, 423);
    const postBody = (await postRes.json()) as { code: string; lockOwnerNode: string };
    assert.equal(postBody.code, 'SPACE_LOCKED');
    assert.equal(postBody.lockOwnerNode, 'mobile-node-raspi-01');

    // Storage presign-download bleibt erlaubt, presign-upload liefert 423 SPACE_LOCKED
    const dlRes = await fetch(
      `${baseUrl}/api/v3/plugins/lock-playbook/spaces/${space.id}/_storage/presign-download`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sysadminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ objectPath: 'play1.pdf' }),
      }
    );
    assert.equal(dlRes.status, 200);

    const ulRes = await fetch(
      `${baseUrl}/api/v3/plugins/lock-playbook/spaces/${space.id}/_storage/presign-upload`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sysadminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ objectPath: 'play2.pdf', fileSizeBytes: 512 }),
      }
    );
    assert.equal(ulRes.status, 423);

    // Entsperren stellt Schreibzugriff sofort wieder her
    const unlockRes = await fetch(`${baseUrl}/api/v3/admin/system/spaces/${space.id}/lock`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${sysadminToken}` },
    });
    assert.equal(unlockRes.status, 200);

    const postAfterUnlock = await fetch(
      `${baseUrl}/api/v3/plugins/lock-playbook/spaces/${space.id}/plays`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sysadminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'Sweep' }),
      }
    );
    assert.equal(postAfterUnlock.status, 200);

    appBundle.pluginHost.entferneBackendPlugin('mock-lock-storage');
    assert.ok(StorageBroker);
  });

  it('Principal Grants (grants:manage): user:, space:, space-role:, Sofort-Revoke bei Austritt & Ablaufzeit', async () => {
    const grantPlugin = definiereBackendPlugin({
      manifest: {
        id: 'playbook-grants',
        name: 'Playbook Grants',
        kurzbeschreibung: 'Test für Principal-Freigaben',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'creation',
        icon: 'book-open',
        permissions: ['grants:manage'],
        navigation: { surface: 'app', scopes: ['user', 'space'] },
      },
      async handleRequest(req, ctx) {
        const grants = ctx.grants;
        if (!grants) return { status: 403, body: { fehler: 'grants fehlen' } };

        if (req.method === 'POST' && req.path === '/grant') {
          const body = req.body as {
            resourceType: string;
            resourceId: string;
            grantee: `user:${string}` | `space:${string}` | `space-role:${string}:${'SPACE_ADMIN' | 'STAFF' | 'MEMBER' | 'GUEST'}`;
            permission: 'read' | 'comment' | 'write';
            expiresAt?: string | null;
          };
          const created = await grants.grant(body);
          return { status: 201, body: { grant: created } };
        }
        if (req.method === 'GET' && req.path === '/check') {
          const ok = await grants.canCurrentUserAccess(
            String(req.query.resourceType ?? ''),
            String(req.query.resourceId ?? ''),
            String(req.query.requiredLevel ?? 'read') as 'read' | 'comment' | 'write'
          );
          const accessible = await grants.listAccessibleForCurrentUser(
            String(req.query.resourceType ?? '')
          );
          return { status: 200, body: { ok, count: accessible.length } };
        }
        return { status: 404, body: { fehler: 'Unbekannt' } };
      },
    });

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: grantPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });
    await appBundle.pluginHost.registriereBackendPlugin(grantPlugin, []);

    const coach = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'g_coach', vollerName: 'Grant Coach', email: 'g-coach@test.de' },
      hashPasswort('Geheim1234!')
    );
    const spieler = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'g_player', vollerName: 'Grant Player', email: 'g-player@test.de' },
      hashPasswort('Geheim1234!')
    );
    const offenseSpace = await appBundle.repo.erstelleSpace({
      slug: 'grant-offense',
      name: 'Grant Offense',
      kind: 'unit',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: coach.uuid,
      spaceId: offenseSpace.id,
      rolle: 'SPACE_ADMIN',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: spieler.uuid,
      spaceId: offenseSpace.id,
      rolle: 'MEMBER',
    });
    await appBundle.repo.setzeScopeModulAktiv('user', coach.uuid, 'playbook-grants', true);
    await appBundle.repo.setzeScopeModulAktiv('user', spieler.uuid, 'playbook-grants', true);

    const login = async (kennung: string): Promise<string> => {
      const r = (await fetch(`${baseUrl}/api/v3/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kennung, passwort: 'Geheim1234!' }),
      }).then((res) => res.json())) as { token: string };
      return r.token;
    };
    const coachToken = await login('g_coach');
    const playerToken = await login('g_player');

    // Coach teilt sein Playbook 'pb-1' per `space:`-Grant mit der Offense (read)
    // und 'pb-expired' mit abgelaufenem Timestamp sowie 'pb-staff' nur für `space-role:...:STAFF`
    const g1 = await fetch(`${baseUrl}/api/v3/plugins/playbook-grants/me/grant`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${coachToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resourceType: 'playbook',
        resourceId: 'pb-1',
        grantee: `space:${offenseSpace.id}`,
        permission: 'read',
      }),
    });
    assert.equal(g1.status, 201);

    const gExpired = await fetch(`${baseUrl}/api/v3/plugins/playbook-grants/me/grant`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${coachToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resourceType: 'playbook',
        resourceId: 'pb-expired',
        grantee: `user:${spieler.uuid}`,
        permission: 'read',
        expiresAt: '2020-01-01T00:00:00.000Z',
      }),
    });
    assert.equal(gExpired.status, 201);

    const gStaffOnly = await fetch(`${baseUrl}/api/v3/plugins/playbook-grants/me/grant`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${coachToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resourceType: 'playbook',
        resourceId: 'pb-staff',
        grantee: `space-role:${offenseSpace.id}:STAFF`,
        permission: 'write',
      }),
    });
    assert.equal(gStaffOnly.status, 201);

    // Spieler darf pb-1 lesen (true), aber NICHT schreiben (false), pb-expired (false) und pb-staff (false)
    const checkRead = (await fetch(
      `${baseUrl}/api/v3/plugins/playbook-grants/me/check?resourceType=playbook&resourceId=pb-1&requiredLevel=read`,
      { headers: { Authorization: `Bearer ${playerToken}` } }
    ).then((r) => r.json())) as { ok: boolean; count: number };
    assert.equal(checkRead.ok, true);
    assert.equal(checkRead.count, 1);

    const checkWrite = (await fetch(
      `${baseUrl}/api/v3/plugins/playbook-grants/me/check?resourceType=playbook&resourceId=pb-1&requiredLevel=write`,
      { headers: { Authorization: `Bearer ${playerToken}` } }
    ).then((r) => r.json())) as { ok: boolean };
    assert.equal(checkWrite.ok, false);

    const checkExpired = (await fetch(
      `${baseUrl}/api/v3/plugins/playbook-grants/me/check?resourceType=playbook&resourceId=pb-expired&requiredLevel=read`,
      { headers: { Authorization: `Bearer ${playerToken}` } }
    ).then((r) => r.json())) as { ok: boolean };
    assert.equal(checkExpired.ok, false);

    const checkStaff = (await fetch(
      `${baseUrl}/api/v3/plugins/playbook-grants/me/check?resourceType=playbook&resourceId=pb-staff&requiredLevel=read`,
      { headers: { Authorization: `Bearer ${playerToken}` } }
    ).then((r) => r.json())) as { ok: boolean };
    assert.equal(checkStaff.ok, false);

    // Spieler verlässt die Offense -> space:-Grant greift sofort nicht mehr!
    await appBundle.repo.entferneSpaceMitgliedschaft(offenseSpace.id, spieler.uuid);
    const checkAfterLeave = (await fetch(
      `${baseUrl}/api/v3/plugins/playbook-grants/me/check?resourceType=playbook&resourceId=pb-1&requiredLevel=read`,
      { headers: { Authorization: `Bearer ${playerToken}` } }
    ).then((r) => r.json())) as { ok: boolean; count: number };
    assert.equal(checkAfterLeave.ok, false);
    assert.equal(checkAfterLeave.count, 0);
  });

  it('DSGVO-Analytics: k-Anonymität (k >= 5), Crypto-Shredding abgelaufener Tages-Salts & System-Endpunkt', async () => {
    const tag = '2026-12-10';
    await appBundle.analyticsService.setEnabled(true);

    // 4 unterschiedliche Akteure + ein doppeltes Event von Akteur 1 -> eventCount=5, uniqueActors=4 (< 5 -> suppressed!)
    for (const actor of ['a1', 'a1', 'a2', 'a3', 'a4']) {
      await appBundle.analyticsService.incrementMetric({
        pluginId: 'video',
        scopeKey: 'global',
        metricKey: 'clip.viewed',
        actorUserUuid: actor,
        bucketDate: tag,
      });
    }

    const r4 = await appBundle.analyticsService.queryRollups({
      fromDate: tag,
      toDate: tag,
      pluginId: 'video',
    });
    assert.equal(r4.length, 1);
    assert.equal(r4[0]?.eventCount, 5);
    assert.equal(r4[0]?.suppressed, true);
    assert.equal(r4[0]?.uniqueActors, null);

    // 5. Akteur überschreitet k=5 -> uniqueActors wird exakt sichtbar (5, suppressed: false)
    await appBundle.analyticsService.incrementMetric({
      pluginId: 'video',
      scopeKey: 'global',
      metricKey: 'clip.viewed',
      actorUserUuid: 'a5',
      bucketDate: tag,
    });

    const r5Res = await fetch(
      `${baseUrl}/api/v3/admin/system/analytics?fromDate=${tag}&toDate=${tag}&pluginId=video`,
      { headers: { Authorization: `Bearer ${sysadminToken}` } }
    );
    assert.equal(r5Res.status, 200);
    const r5Body = (await r5Res.json()) as {
      enabled: boolean;
      rollups: Array<{ eventCount: number; uniqueActors: number | null; suppressed: boolean }>;
    };
    assert.equal(r5Body.enabled, true);
    assert.equal(r5Body.rollups[0]?.eventCount, 6);
    assert.equal(r5Body.rollups[0]?.uniqueActors, 5);
    assert.equal(r5Body.rollups[0]?.suppressed, false);

    // Crypto-Shredding für Folgetag löscht Salts & ephemere Actor-Hashes unwiderruflich, behält Rollup
    const purge = await appBundle.analyticsService.purgeExpiredEphemeralData('2026-12-11');
    assert.ok(purge.deletedSalts >= 1);
    assert.ok(purge.deletedSeen >= 5);

    const saltsRest = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM core.analytics_salts WHERE bucket_date = $1::date`,
      [tag]
    );
    assert.equal(Number((saltsRest.rows[0] as { cnt: number }).cnt), 0);

    const rollupsNachPurge = await appBundle.analyticsService.queryRollups({
      fromDate: tag,
      toDate: tag,
      pluginId: 'video',
    });
    assert.equal(rollupsNachPurge[0]?.uniqueActors, 5);
  });

  it('Globale Suche (/api/v3/search): findet Spaces + parallele searchEntities & isoliert langsames Plugin per 800-ms-Timeout', async () => {
    const fastPlugin = definiereBackendPlugin({
      manifest: {
        id: 'fast-search',
        name: 'Fast Search',
        kurzbeschreibung: 'Schnelle Suche',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'creation',
        icon: 'book-open',
        permissions: ['db:plugin-schema'],
        navigation: { surface: 'app', scopes: ['space'], section: 'creation' },
      },
      async searchEntities(query, ctx) {
        return [
          {
            id: 'play-42',
            entityType: 'play',
            title: `Spielzug ${query}`,
            subtitle: 'Offense Playbook',
            uri: 'sideline://fast-search/play/42',
            spaceId: ctx.space?.id ?? null,
          },
        ];
      },
    });

    const slowPlugin = definiereBackendPlugin({
      manifest: {
        id: 'slow-search',
        name: 'Slow Search',
        kurzbeschreibung: 'Überschreitet Timeout',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'tactics',
        icon: 'film',
        permissions: ['db:plugin-schema'],
        navigation: { surface: 'app', scopes: ['space'], section: 'tactics' },
      },
      async searchEntities() {
        await new Promise((resolve) => setTimeout(resolve, 1400));
        return [];
      },
    });

    for (const p of [fastPlugin, slowPlugin]) {
      await appBundle.repo.speichereInstalliertesPlugin({
        manifest: p.manifest,
        enabledGlobally: true,
        approvedCapabilities: [],
      });
      await appBundle.pluginHost.registriereBackendPlugin(p, []);
    }

    const searchSpace = await appBundle.repo.erstelleSpace({
      slug: 'blitz-offense',
      name: 'Blitz Offense Unit',
      kind: 'unit',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: sysadminUuid,
      spaceId: searchSpace.id,
      rolle: 'SPACE_ADMIN',
    });
    await appBundle.repo.setzeScopeModulAktiv('space', searchSpace.id, 'fast-search', true);
    await appBundle.repo.setzeScopeModulAktiv('space', searchSpace.id, 'slow-search', true);

    const searchRes = await fetch(
      `${baseUrl}/api/v3/search?q=Blitz&spaceId=${encodeURIComponent(searchSpace.id)}`,
      { headers: { Authorization: `Bearer ${sysadminToken}` } }
    );
    assert.equal(searchRes.status, 200);
    const searchBody = (await searchRes.json()) as {
      spaces: Array<{ id: string; name: string }>;
      entities: Array<{ pluginId: string; title: string; uri: string }>;
      timedOutPlugins: string[];
    };
    assert.ok(searchBody.spaces.some((s) => s.id === searchSpace.id));
    assert.ok(
      searchBody.entities.some(
        (e) => e.pluginId === 'fast-search' && e.uri === 'sideline://fast-search/play/42'
      )
    );
    assert.ok(searchBody.timedOutPlugins.includes('slow-search'));
  });

  it('Token-Gast-Routen (/api/v3/guest/plugins/:pluginId/:token/*), memberListVisibility & dynamische Starter-Vorlagen', async () => {
    const guestPlugin = definiereBackendPlugin({
      manifest: {
        id: 'guest-calendar',
        name: 'Kalender',
        kurzbeschreibung: 'Öffentliche RSVP- & Spieltags-Links',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'organisation',
        icon: 'calendar',
        permissions: ['public:routes'],
        guestRoute: { enabled: true },
        navigation: { surface: 'app', scopes: ['space'], section: 'organisation' },
      },
      async handleGuestRequest(req, _db, guestCtx) {
        if (req.token === 'valid-rsvp-token-123') {
          return {
            status: 200,
            body: {
              ok: true,
              token: req.token,
              isGuestRoute: guestCtx.isGuestRoute,
              path: req.path,
              method: req.method,
            },
          };
        }
        return { status: 404, body: { fehler: 'Ungültiger Gast-Token.' } };
      },
    });

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: guestPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });
    await appBundle.pluginHost.registriereBackendPlugin(guestPlugin, []);

    // Ohne Freigabe von `public:routes` -> 403
    const blockedGuest = await fetch(
      `${baseUrl}/api/v3/guest/plugins/guest-calendar/valid-rsvp-token-123/event`
    );
    assert.equal(blockedGuest.status, 403);

    // Mit Freigabe -> unauthentifiziert 200 (sowohl GET als auch POST für RSVP!)
    await appBundle.repo.aktualisierePluginStatus('guest-calendar', {
      approvedCapabilities: ['public:routes'],
    });
    await appBundle.pluginHost.registriereBackendPlugin(guestPlugin, ['public:routes']);

    const okGuestPost = await fetch(
      `${baseUrl}/api/v3/guest/plugins/guest-calendar/valid-rsvp-token-123/rsvp`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'attending' }),
      }
    );
    assert.equal(okGuestPost.status, 200);
    const guestBody = (await okGuestPost.json()) as { ok: boolean; token: string; path: string };
    assert.equal(guestBody.ok, true);
    assert.equal(guestBody.token, 'valid-rsvp-token-123');
    assert.equal(guestBody.path, '/rsvp');

    // Dynamische Starter-Vorlagen gruppieren installierte Space-Plugins nach manifest.navigation.section
    const tplRes = await fetch(`${baseUrl}/api/v3/spaces/starter-templates`, {
      headers: { Authorization: `Bearer ${sysadminToken}` },
    });
    assert.equal(tplRes.status, 200);
    const tplBody = (await tplRes.json()) as {
      sections: Array<{ section: string; plugins: Array<{ pluginId: string }> }>;
      templates: Array<{
        id: string;
        pluginIds: string[];
        recommendedPluginIds: string[];
        plugins: Array<{ pluginId: string; name: string; section: string }>;
      }>;
    };
    const orgSection = tplBody.sections.find((s) => s.section === 'organisation');
    assert.ok(orgSection?.plugins.some((p) => p.pluginId === 'guest-calendar'));
    const blankTpl = tplBody.templates.find((t) => t.id === 'blank');
    const orgTpl = tplBody.templates.find((t) => t.id === 'section:organisation');
    assert.ok(blankTpl);
    assert.deepEqual(blankTpl.recommendedPluginIds, []);
    assert.deepEqual(blankTpl.plugins, []);
    assert.ok(orgTpl);
    assert.ok(orgTpl.recommendedPluginIds.includes('guest-calendar'));
    assert.ok(orgTpl.plugins.some((p) => p.pluginId === 'guest-calendar' && p.name === 'Kalender'));

    // memberListVisibility: 'admins_only' versteckt Mitgliederliste vor normalen MEMBERn (403)
    const closedSpace = await appBundle.repo.erstelleSpace({
      slug: 'event-closed-members',
      name: 'Event Privat',
      kind: 'event',
      memberListVisibility: 'admins_only',
    });
    const memberUser = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'ev_member', vollerName: 'Event Member', email: 'ev-m@test.de' },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: memberUser.uuid,
      spaceId: closedSpace.id,
      rolle: 'MEMBER',
    });
    const memberLogin = (await fetch(`${baseUrl}/api/v3/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kennung: 'ev_member', passwort: 'Geheim1234!' }),
    }).then((r) => r.json())) as { token: string };

    const memberForbidden = await fetch(`${baseUrl}/api/v3/spaces/${closedSpace.id}/members`, {
      headers: { Authorization: `Bearer ${memberLogin.token}` },
    });
    assert.equal(memberForbidden.status, 403);

    const adminAllowed = await fetch(`${baseUrl}/api/v3/spaces/${closedSpace.id}/members`, {
      headers: { Authorization: `Bearer ${sysadminToken}` },
    });
    assert.equal(adminAllowed.status, 200);
  });
});
