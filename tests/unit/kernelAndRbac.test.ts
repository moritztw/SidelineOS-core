import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { erstelleCoreApp } from '../../src/server/app.ts';
import {
  bootstrapCoreInstance,
  fuehreCoreMigrationenAus,
  ladeCoreMigrationen,
} from '../../src/server/bootstrap.ts';
import { DEFAULT_PGLITE_DATA_DIR, loadCoreConfig } from '../../src/server/config.ts';
import { erstelleDatenbankClient, type CoreDatabaseClient } from '../../src/server/db/client.ts';
import { CoreRepository } from '../../src/server/db/coreRepository.ts';
import { MIGRATED_V1_CLUB_ID } from '../../src/server/db/legacyV1Migration.ts';
import { hashPasswort } from '../../src/server/security.ts';

async function starteTestServer(app: ReturnType<typeof erstelleCoreApp>['app']) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Test-Server-Adresse ungültig.');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

describe('Core v0.3.0 Kernel, Unified Space RBAC, Archivierung, Onboarding & Migrationen', () => {
  let db: CoreDatabaseClient;
  let repo: CoreRepository;

  before(async () => {
    const config = loadCoreConfig({
      NODE_ENV: 'test',
      DATABASE_URL: '',
      PGLITE_DATA_DIR: 'memory://',
      SESSION_SECRET: 'test-secret-mindestens-32-zeichen-lang-1234',
    });
    db = await erstelleDatenbankClient(config);
    await bootstrapCoreInstance(db, config);
    repo = new CoreRepository(db);
  });

  after(async () => {
    await db.close();
  });

  it('erzwingt Space-Hierarchie und vererbt SPACE_ADMIN nach unten bei inheritParentAdmins=true', async () => {
    const club = await repo.erstelleSpace({ slug: 'sc-nord', name: 'SC Nord', kind: 'club' });
    const teamA = await repo.erstelleSpace({
      parentSpaceId: club.id,
      slug: 'herren-1',
      name: 'Herren 1',
      kind: 'team',
    });
    const teamB = await repo.erstelleSpace({
      parentSpaceId: club.id,
      slug: 'u19',
      name: 'U19',
      kind: 'team',
    });

    const adminUser = await repo.erstelleBenutzer(
      { benutzername: 'clubchef', vollerName: 'Club Chef', email: 'chef@scnord.de' },
      hashPasswort('Geheim1234!')
    );
    await repo.speichereSpaceMitgliedschaft({
      userUuid: adminUser.uuid,
      spaceId: club.id,
      rolle: 'SPACE_ADMIN',
    });

    // Selbst ohne explizite Mitgliedschaft im Kind-Space ist der Parent-SPACE_ADMIN geerbt SPACE_ADMIN
    const berechtigungA = await repo.ermittleEffektiveSpaceBerechtigung(adminUser.uuid, teamA.id);
    assert.ok(berechtigungA);
    assert.equal(berechtigungA.effektiveRolle, 'SPACE_ADMIN');
    assert.equal(berechtigungA.istGeerbtVonParentAdmin, true);

    // Selbst bei expliziter MEMBER-Rolle im Kind-Space bleibt geerbter SPACE_ADMIN erhalten (mit Tags)
    await repo.speichereSpaceMitgliedschaft({
      userUuid: adminUser.uuid,
      spaceId: teamB.id,
      rolle: 'MEMBER',
      tags: ['offense', 'kapitaen'],
    });
    const berechtigungB = await repo.ermittleEffektiveSpaceBerechtigung(adminUser.uuid, teamB.id);
    assert.ok(berechtigungB);
    assert.equal(berechtigungB.effektiveRolle, 'SPACE_ADMIN');
    assert.equal(berechtigungB.istGeerbtVonParentAdmin, true);
    assert.deepEqual(berechtigungB.tags, ['offense', 'kapitaen']);
  });

  it('unterstützt Space-Archivierung im Read-Only-Modus', async () => {
    const club = await repo.erstelleSpace({ slug: 'sc-archiv', name: 'SC Archiv', kind: 'club' });
    const team = await repo.erstelleSpace({
      parentSpaceId: club.id,
      slug: 'saison-2024',
      name: 'Saison 2024',
      kind: 'team',
    });
    const mitglied = await repo.erstelleBenutzer(
      { benutzername: 'archivar', vollerName: 'Archiv Nutzer', email: 'archivar@test.de' },
      hashPasswort('Geheim1234!')
    );
    await repo.speichereSpaceMitgliedschaft({
      userUuid: mitglied.uuid,
      spaceId: team.id,
      rolle: 'STAFF',
      tags: ['video'],
    });

    const archiviert = await repo.setzeSpaceStatus(team.id, 'ARCHIVED');
    assert.equal(archiviert?.status, 'ARCHIVED');

    const aktiveListe = await repo.listeKindSpaces(club.id, { includeArchived: false });
    assert.equal(aktiveListe.length, 0);

    const alleListe = await repo.listeKindSpaces(club.id, { includeArchived: true });
    assert.equal(alleListe.length, 1);

    const berechtigung = await repo.ermittleEffektiveSpaceBerechtigung(mitglied.uuid, team.id);
    assert.equal(berechtigung?.spaceStatus, 'ARCHIVED');
    assert.equal(berechtigung?.istLesemodus, true);
  });

  it('löst eine Space-Einladung atomar in Space- + optionale Root-Mitgliedschaft inklusive Tags auf', async () => {
    const club = await repo.erstelleSpace({
      slug: 'sv-onboarding',
      name: 'SV Onboarding',
      kind: 'club',
    });
    const team = await repo.erstelleSpace({
      parentSpaceId: club.id,
      slug: 'damen-1',
      name: 'Damen 1',
      kind: 'team',
    });

    const { token } = await repo.erstelleEinladung({
      spaceId: team.id,
      rolle: 'MEMBER',
      tags: ['defense', 'neuzugang'],
      alsoJoinRoot: true,
      gueltigBis: new Date(Date.now() + 86_400_000).toISOString(),
    });

    const neu = await repo.erstelleBenutzer(
      { benutzername: 'neuesmitglied', vollerName: 'Neues Mitglied', email: 'neu@sv.de' },
      hashPasswort('Geheim1234!')
    );

    const aktiv = await repo.findeAktiveEinladungNachToken(token);
    assert.ok(aktiv);
    const ergebnis = await repo.loeseEinladungFuerUserEin({
      userUuid: neu.uuid,
      einladung: aktiv,
    });
    assert.equal(ergebnis.spaceMitgliedschaft.spaceId, team.id);
    assert.equal(ergebnis.spaceMitgliedschaft.rolle, 'MEMBER');
    assert.deepEqual(ergebnis.spaceMitgliedschaft.tags, ['defense', 'neuzugang']);
    assert.equal(ergebnis.rootMitgliedschaft?.spaceId, club.id);
    assert.equal(ergebnis.rootMitgliedschaft?.rolle, 'MEMBER');
  });

  it('erlaubt einmalige Ersteinrichtung per /api/v3/auth/bootstrap-admin und sperrt danach', async () => {
    const config = loadCoreConfig({
      NODE_ENV: 'test',
      DATABASE_URL: '',
      PGLITE_DATA_DIR: 'memory://',
      SESSION_SECRET: 'fresh-bootstrap-secret-32-chars-min',
    });
    const freshDb = await erstelleDatenbankClient(config);
    await bootstrapCoreInstance(freshDb, config);
    const { app } = erstelleCoreApp({ db: freshDb, config });
    const srv = await starteTestServer(app);

    try {
      const statusVorher = (await fetch(`${srv.baseUrl}/api/v3/auth/bootstrap-status`).then((r) =>
        r.json()
      )) as { ersteinrichtungOffen: boolean };
      assert.equal(statusVorher.ersteinrichtungOffen, true);

      const angelegt = await fetch(`${srv.baseUrl}/api/v3/auth/bootstrap-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          benutzername: 'sysadmin',
          vollerName: 'Erst Admin',
          email: 'root@sideline.local',
          passwort: 'SehrSicheresPasswort123!',
        }),
      });
      assert.equal(angelegt.status, 201);

      const zweiterVersuch = await fetch(`${srv.baseUrl}/api/v3/auth/bootstrap-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          benutzername: 'angreifer',
          vollerName: 'Angreifer',
          email: 'evil@sideline.local',
          passwort: 'SehrSicheresPasswort123!',
        }),
      });
      assert.equal(zweiterVersuch.status, 409);
    } finally {
      await srv.close();
      await freshDb.close();
    }
  });

  it('migriert ein bestehendes v0.1-Schema atomar und verlustfrei über v0.2 in v0.3 Unified Spaces', async () => {
    const config = loadCoreConfig({
      NODE_ENV: 'test',
      DATABASE_URL: '',
      PGLITE_DATA_DIR: 'memory://',
      APP_BRAND_NAME: 'TestLiga',
      SESSION_SECRET: 'legacy-migration-test-secret-32-chars',
    });
    const legacyDb = await erstelleDatenbankClient(config);
    try {
      const pwHash = hashPasswort('BestandsPasswort123!');
      await legacyDb.exec(`
        CREATE SCHEMA core;
        CREATE TABLE core.users (
          uuid TEXT PRIMARY KEY,
          username TEXT UNIQUE NOT NULL,
          full_name TEXT NOT NULL,
          email TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          phone TEXT NOT NULL DEFAULT '',
          jersey_number TEXT NOT NULL DEFAULT '',
          position TEXT NOT NULL DEFAULT '',
          is_sysadmin BOOLEAN NOT NULL DEFAULT FALSE,
          preferred_locale TEXT NOT NULL DEFAULT 'de',
          preferred_theme TEXT NOT NULL DEFAULT '',
          custom_profile_values JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at DATE NOT NULL DEFAULT CURRENT_DATE
        );
        CREATE TABLE core.teams (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          short_name TEXT NOT NULL,
          active_season TEXT NOT NULL,
          primary_color TEXT NOT NULL DEFAULT '#F59E0B',
          custom_profile_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE core.team_seasons (
          team_id TEXT NOT NULL REFERENCES core.teams(id) ON DELETE CASCADE,
          season TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (team_id, season)
        );
        CREATE TABLE core.memberships (
          id TEXT PRIMARY KEY,
          user_uuid TEXT NOT NULL REFERENCES core.users(uuid) ON DELETE CASCADE,
          team_id TEXT NOT NULL REFERENCES core.teams(id) ON DELETE CASCADE,
          role TEXT NOT NULL,
          units JSONB NOT NULL DEFAULT '["OFFENSE"]'::jsonb,
          status TEXT NOT NULL,
          joined_at DATE NOT NULL DEFAULT CURRENT_DATE,
          UNIQUE (user_uuid, team_id)
        );
        CREATE TABLE core.invitations (
          id TEXT PRIMARY KEY,
          team_id TEXT NOT NULL REFERENCES core.teams(id) ON DELETE CASCADE,
          type TEXT NOT NULL,
          target_email TEXT,
          role TEXT NOT NULL,
          units JSONB NOT NULL DEFAULT '[]'::jsonb,
          token TEXT UNIQUE NOT NULL,
          path TEXT NOT NULL,
          expires_at DATE NOT NULL,
          requires_approval BOOLEAN NOT NULL DEFAULT FALSE,
          active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at DATE NOT NULL DEFAULT CURRENT_DATE
        );
        CREATE TABLE core.system_settings (
          key TEXT PRIMARY KEY,
          value_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE core.notifications (
          id TEXT PRIMARY KEY,
          user_uuid TEXT NOT NULL REFERENCES core.users(uuid) ON DELETE CASCADE,
          team_id TEXT REFERENCES core.teams(id) ON DELETE CASCADE,
          source_plugin_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          link_path TEXT,
          priority TEXT NOT NULL DEFAULT 'info',
          metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          read_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE core.installed_plugins (
          plugin_id TEXT PRIMARY KEY,
          manifest_json JSONB NOT NULL,
          source TEXT NOT NULL,
          release_tag TEXT NOT NULL,
          installed_version TEXT NOT NULL DEFAULT '1.0.0',
          enabled_globally BOOLEAN NOT NULL DEFAULT TRUE,
          installed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE core.team_modules (
          team_id TEXT NOT NULL REFERENCES core.teams(id) ON DELETE CASCADE,
          plugin_id TEXT NOT NULL REFERENCES core.installed_plugins(plugin_id) ON DELETE CASCADE,
          enabled BOOLEAN NOT NULL DEFAULT TRUE,
          PRIMARY KEY (team_id, plugin_id)
        );
        CREATE TABLE core.plugin_migrations (
          plugin_id TEXT NOT NULL,
          schema_name TEXT NOT NULL,
          migration_name TEXT NOT NULL,
          checksum TEXT NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (plugin_id, migration_name)
        );
        CREATE SCHEMA plugin_video;
        CREATE TABLE plugin_video.clips (id TEXT PRIMARY KEY, title TEXT NOT NULL);
        INSERT INTO plugin_video.clips (id, title) VALUES ('clip-1', 'Spieltag 1');
      `);

      await legacyDb.query(
        `INSERT INTO core.users (uuid, username, full_name, email, password_hash, phone, jersey_number, is_sysadmin, preferred_locale)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        ['u-coach', 'coach1', 'Max Trainer', 'coach@verein.de', pwHash, '01701234', '7', true, 'en']
      );
      await legacyDb.query(
        `INSERT INTO core.users (uuid, username, full_name, email, password_hash, is_sysadmin)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        ['u-player', 'spieler1', 'Lisa Spielerin', 'lisa@verein.de', pwHash, false]
      );
      await legacyDb.query(
        `INSERT INTO core.teams (id, name, short_name, active_season, primary_color)
         VALUES ('team-herren-1', 'Herren 1', 'H1', '2026', '#10B981')`
      );
      await legacyDb.query(
        `INSERT INTO core.team_seasons (team_id, season) VALUES ('team-herren-1', '2025'), ('team-herren-1', '2026')`
      );
      await legacyDb.query(
        `INSERT INTO core.memberships (id, user_uuid, team_id, role, units, status)
         VALUES
           ('m1', 'u-coach', 'team-herren-1', 'TEAM_ADMIN', '["OFFENSE"]'::jsonb, 'AKTIV'),
           ('m2', 'u-player', 'team-herren-1', 'PLAYER', '["DEFENSE"]'::jsonb, 'AKTIV')`
      );
      await legacyDb.query(
        `INSERT INTO core.invitations (id, team_id, type, role, units, token, path, expires_at, active)
         VALUES ('inv1', 'team-herren-1', 'TEAM_LINK', 'COACH', '["ST"]'::jsonb, 'legacy-invite-token', '/invite/legacy-invite-token', '2030-01-01', TRUE)`
      );
      await legacyDb.query(
        `INSERT INTO core.system_settings (key, value_json) VALUES ('appearance', '{"defaultTheme":"core:dark"}'::jsonb)`
      );
      await legacyDb.query(
        `INSERT INTO core.notifications (id, user_uuid, team_id, source_plugin_id, event_type, title, message)
         VALUES ('n1', 'u-coach', 'team-herren-1', 'video', 'upload', 'Neues Video', 'Spieltag 1 bereit')`
      );
      await legacyDb.query(
        `INSERT INTO core.installed_plugins (plugin_id, manifest_json, source, release_tag, installed_version, enabled_globally)
         VALUES ('video', '{"id":"video","name":"Video","version":"1.2.0","sdkVersion":"1.0"}'::jsonb, 'catalog', 'v1.2.0', '1.2.0', TRUE)`
      );
      await legacyDb.query(
        `INSERT INTO core.team_modules (team_id, plugin_id, enabled) VALUES ('team-herren-1', 'video', TRUE)`
      );

      const ergebnis = await bootstrapCoreInstance(legacyDb, config);
      assert.equal(ergebnis.migrationen.legacyV1Migriert?.ausgefuehrt, true);
      assert.equal(ergebnis.migrationen.legacyV1Migriert?.benutzerMigriert, 2);
      assert.equal(ergebnis.migrationen.legacyV1Migriert?.teamsMigriert, 1);
      assert.equal(ergebnis.migrationen.legacyV1Migriert?.mitgliedschaftenMigriert, 2);

      const migRepo = new CoreRepository(legacyDb);
      const clubSpace = await migRepo.findeSpaceNachId(MIGRATED_V1_CLUB_ID);
      assert.ok(clubSpace);
      assert.equal(clubSpace.kind, 'club');
      assert.equal(clubSpace.depth, 0);
      assert.equal(clubSpace.speicher.quotaBytes, 25 * 1024 * 1024 * 1024);

      const teamSpace = await migRepo.findeSpaceNachId('team-herren-1');
      assert.ok(teamSpace);
      assert.equal(teamSpace.parentSpaceId, MIGRATED_V1_CLUB_ID);
      assert.equal(teamSpace.kind, 'team');
      assert.equal(teamSpace.depth, 1);
      assert.equal(teamSpace.accentColor, '#10B981');
      assert.equal(teamSpace.legacyClubId, MIGRATED_V1_CLUB_ID);
      assert.equal(teamSpace.legacyTeamId, 'team-herren-1');
      assert.deepEqual(teamSpace.metadata.seasons, ['2025', '2026']);

      const coach = await migRepo.findeBenutzerNachUuid('u-coach');
      assert.equal(coach?.konto.vollerName, 'Max Trainer');
      assert.equal(coach?.konto.preferredLocale, 'en');
      assert.equal((coach?.konto.metadata.v1Profile as { phone?: string })?.phone, '01701234');

      const coachClub = await migRepo.findeSpaceMitgliedschaft('u-coach', MIGRATED_V1_CLUB_ID);
      assert.equal(coachClub?.rolle, 'SPACE_ADMIN');
      const playerTeam = await migRepo.findeSpaceMitgliedschaft('u-player', 'team-herren-1');
      assert.equal(playerTeam?.rolle, 'MEMBER');
      assert.deepEqual(playerTeam?.tags, ['DEFENSE']);

      const einladung = await migRepo.findeAktiveEinladungNachToken('legacy-invite-token');
      assert.ok(einladung);
      assert.equal(einladung.spaceId, 'team-herren-1');
      assert.equal(einladung.rolle, 'STAFF');

      const setting = await migRepo.holeSystemSetting<{ defaultTheme: string }>('appearance');
      assert.equal(setting?.defaultTheme, 'core:dark');

      const ntfs = await migRepo.listeNotificationsFuerUser('u-coach');
      assert.equal(ntfs.length, 1);
      assert.equal(ntfs[0].spaceId, 'team-herren-1');

      const plg = await migRepo.findePlugin('video');
      assert.equal(plg?.enabledGlobally, false);
      assert.match(plg?.lastError ?? '', /SDK v1\.0/);
      const clips = await legacyDb.query<{ title: string }>(`SELECT title FROM plugin_video.clips`);
      assert.equal(clips.rows[0]?.title, 'Spieltag 1');

      const basisMigrationen = ladeCoreMigrationen().map((m) => m.name);
      const zweiterLauf = await fuehreCoreMigrationenAus(legacyDb, config, [
        ...ladeCoreMigrationen(),
        {
          name: '999_test_incremental.sql',
          sql: `ALTER TABLE core.spaces ADD COLUMN IF NOT EXISTS test_flag BOOLEAN NOT NULL DEFAULT FALSE;`,
        },
      ]);
      assert.deepEqual(zweiterLauf.uebersprungeneMigrationen, basisMigrationen);
      assert.deepEqual(zweiterLauf.ausgefuehrteMigrationen, ['999_test_incremental.sql']);

      const dritterLauf = await fuehreCoreMigrationenAus(legacyDb, config, [
        ...ladeCoreMigrationen(),
        {
          name: '999_test_incremental.sql',
          sql: `ALTER TABLE core.spaces ADD COLUMN IF NOT EXISTS test_flag BOOLEAN NOT NULL DEFAULT FALSE;`,
        },
      ]);
      assert.deepEqual(dritterLauf.ausgefuehrteMigrationen, []);
      assert.deepEqual(dritterLauf.uebersprungeneMigrationen, [
        ...basisMigrationen,
        '999_test_incremental.sql',
      ]);
    } finally {
      await legacyDb.close();
    }
  });

  it('nutzt standardmäßig ein persistentes PGLITE_DATA_DIR statt RAM und verweigert memory:// außerhalb von Tests', async () => {
    const defaultCfg = loadCoreConfig({ DATABASE_URL: '' });
    assert.equal(defaultCfg.pgliteDataDir, DEFAULT_PGLITE_DATA_DIR);

    await assert.rejects(
      () =>
        erstelleDatenbankClient({
          nodeEnv: 'production',
          databaseUrl: undefined,
          pgliteDataDir: 'memory://',
        }),
      /In-Memory-PGlite.*deaktiviert/
    );

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sideline-pglite-persist-'));
    const dataPfad = path.join(tempDir, 'pglite');
    try {
      const cfg = loadCoreConfig({
        NODE_ENV: 'development',
        DATABASE_URL: '',
        PGLITE_DATA_DIR: dataPfad,
        SESSION_SECRET: 'persist-pglite-test-secret-32-chars-min',
      });
      const db1 = await erstelleDatenbankClient(cfg);
      await bootstrapCoreInstance(db1, cfg);
      const repo1 = new CoreRepository(db1);
      const space = await repo1.erstelleSpace({
        slug: 'sv-persist',
        name: 'SV Persistenz',
        kind: 'club',
      });
      await db1.close();

      const db2 = await erstelleDatenbankClient(cfg);
      await bootstrapCoreInstance(db2, cfg);
      const repo2 = new CoreRepository(db2);
      const geladen = await repo2.findeSpaceNachId(space.id);
      assert.equal(geladen?.name, 'SV Persistenz');
      await db2.close();
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });
});
