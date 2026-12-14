/**
 * Optionales Entwicklungs-Seed-Skript (nicht Teil des Produktions-Cores!).
 * Aufruf: npm run seed:dev
 * Legt eine Beispiel-Space-Hierarchie (Verein -> aktives & archiviertes Team -> Unit,
 * Rollenvererbung & Space-Einladung) an.
 */
import 'dotenv/config';
import { bootstrapCoreInstance } from '../src/server/bootstrap.ts';
import { loadCoreConfig } from '../src/server/config.ts';
import { erstelleDatenbankClient } from '../src/server/db/client.ts';
import { CoreRepository } from '../src/server/db/coreRepository.ts';
import { hashPasswort } from '../src/server/security.ts';

async function seedDev() {
  const config = loadCoreConfig();
  if (config.nodeEnv === 'production') {
    throw new Error('seed:dev darf nicht in Produktion ausgeführt werden.');
  }

  const db = await erstelleDatenbankClient(config);
  try {
    await bootstrapCoreInstance(db, config);
    const repo = new CoreRepository(db);

    if ((await repo.zaehleBenutzer()) > 0) {
      console.log('[seed:dev] Datenbank enthält bereits Benutzer – übersprungen.');
      return;
    }

    const devPassword = process.env.DEV_SEED_PASSWORD?.trim() || 'sideline-dev-2026';
    const hash = hashPasswort(devPassword);

    const sysadmin = await repo.erstelleBenutzer(
      {
        benutzername: 'sysadmin',
        vollerName: 'Jonas Keller (IT)',
        email: 'sysadmin@example.local',
        istSysadmin: true,
        preferredLocale: 'de',
      },
      hash
    );

    const spaceAdmin = await repo.erstelleBenutzer(
      {
        benutzername: 'vorstand',
        vollerName: 'Markus Brenner',
        email: 'vorstand@example.local',
        istSysadmin: false,
        preferredLocale: 'de',
      },
      hash
    );

    const coach = await repo.erstelleBenutzer(
      {
        benutzername: 'coach',
        vollerName: 'Tobias Richter',
        email: 'coach@example.local',
        istSysadmin: false,
        preferredLocale: 'de',
      },
      hash
    );

    const verein = await repo.erstelleSpace({
      slug: 'demo-athletics',
      name: 'Demo Athletics Club',
      kind: 'club',
      storageMode: 'own',
      storageNodeId: 'default',
      storageQuotaBytes: 10 * 1024 * 1024 * 1024, // 10 GiB Pool
      storageSoftLimitPercent: 90,
    });

    const teamAktiv = await repo.erstelleSpace({
      parentSpaceId: verein.id,
      slug: 'seniors',
      name: '1. Mannschaft',
      kind: 'team',
      status: 'ACTIVE',
      accentColor: '#F59E0B',
    });

    const teamArchiv = await repo.erstelleSpace({
      parentSpaceId: verein.id,
      slug: 'u19-2025',
      name: 'U19 (Archiv 2025)',
      kind: 'team',
      status: 'ARCHIVED',
      accentColor: '#3B82F6',
    });

    const offenseUnit = await repo.erstelleSpace({
      parentSpaceId: teamAktiv.id,
      slug: 'offense',
      name: 'Offense Unit',
      kind: 'unit',
      status: 'ACTIVE',
    });

    // SPACE_ADMIN auf Root-Space erbt automatisch Admin-Rechte auf untergeordnete Spaces
    await repo.speichereSpaceMitgliedschaft({
      userUuid: spaceAdmin.uuid,
      spaceId: verein.id,
      rolle: 'SPACE_ADMIN',
    });

    await repo.speichereSpaceMitgliedschaft({
      userUuid: coach.uuid,
      spaceId: verein.id,
      rolle: 'MEMBER',
    });
    await repo.speichereSpaceMitgliedschaft({
      userUuid: coach.uuid,
      spaceId: teamAktiv.id,
      rolle: 'STAFF',
      tags: ['OC', 'kader-a'],
    });
    await repo.speichereSpaceMitgliedschaft({
      userUuid: coach.uuid,
      spaceId: teamArchiv.id,
      rolle: 'STAFF',
      tags: ['archiv'],
    });
    await repo.speichereSpaceMitgliedschaft({
      userUuid: coach.uuid,
      spaceId: offenseUnit.id,
      rolle: 'SPACE_ADMIN',
      tags: ['OC'],
    });

    const invite = await repo.erstelleEinladung({
      spaceId: teamAktiv.id,
      rolle: 'MEMBER',
      tags: ['neuzugang'],
      alsoJoinRoot: true,
      gueltigBis: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
    });

    console.log('[seed:dev] Erfolgreich angelegt:');
    console.log(`  Sysadmin:    ${sysadmin.benutzername}`);
    console.log(`  Space-Admin: ${spaceAdmin.benutzername}`);
    console.log(`  Coach/Staff: ${coach.benutzername}`);
    console.log(`  Invite-URL:  ${invite.pfad}`);
  } finally {
    await db.close();
  }
}

seedDev().catch((err) => {
  console.error('[seed:dev] Fehler:', err);
  process.exit(1);
});
