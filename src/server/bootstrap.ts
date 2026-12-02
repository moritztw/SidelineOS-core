import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CoreServerConfig } from './config.ts';
import type { CoreDatabaseClient } from './db/client.ts';
import { CoreRepository } from './db/coreRepository.ts';
import {
  istLegacyV1Schema,
  migriereLegacyV1ZuV2,
  type LegacyV1MigrationErgebnis,
} from './db/legacyV1Migration.ts';
import { hashPasswort } from './security.ts';

export interface CoreMigrationDatei {
  name: string;
  sql: string;
}

export interface MigrationLaufErgebnis {
  legacyV1Migriert: LegacyV1MigrationErgebnis | null;
  ausgefuehrteMigrationen: string[];
  uebersprungeneMigrationen: string[];
}

export interface BootstrapErgebnis {
  initialAdminErstellt: boolean;
  anzahlBenutzer: number;
  migrationen: MigrationLaufErgebnis;
}

const MIGRATIONS_DIR = fileURLToPath(new URL('./db/migrations/', import.meta.url));

/**
 * Lädt alle versionierten Core-SQL-Migrationen (`001_*.sql`, `002_*.sql`, …) in deterministischer Reihenfolge.
 */
export function ladeCoreMigrationen(verzeichnis = MIGRATIONS_DIR): CoreMigrationDatei[] {
  const dateien = fs
    .readdirSync(verzeichnis)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b, 'en'));

  return dateien.map((name) => ({
    name,
    sql: fs.readFileSync(path.join(verzeichnis, name), 'utf8'),
  }));
}

/**
 * Führt alle noch ausstehenden Core-Migrationen atomar in Transaktionen aus:
 * 1. Erkennt ein bestehendes v0.1-Schema automatisch und migriert Bestandsdaten verlustfrei nach v0.2.
 * 2. Überspringt bereits in `core.schema_migrations` verbuchte Migrationen (kein Blind-Re-Run).
 * 3. Führt neue inkrementelle Migrationen (`002_*.sql`, …) transaktional für Release- & DEV-Updates aus.
 */
export async function fuehreCoreMigrationenAus(
  db: CoreDatabaseClient,
  config: Pick<CoreServerConfig, 'brandName' | 'defaultLocale' | 'defaultClubStorageQuotaBytes'>,
  migrationen: readonly CoreMigrationDatei[] = ladeCoreMigrationen()
): Promise<MigrationLaufErgebnis> {
  let legacyV1Migriert: LegacyV1MigrationErgebnis | null = null;
  const ausgefuehrteMigrationen: string[] = [];
  const uebersprungeneMigrationen: string[] = [];

  if (await istLegacyV1Schema(db)) {
    const baseline = migrationen.find((m) => m.name === '001_core_v2.sql') ?? migrationen[0];
    if (!baseline) {
      throw new Error('Core-Baseline-Migration 001_core_v2.sql nicht gefunden.');
    }
    legacyV1Migriert = await migriereLegacyV1ZuV2({
      db,
      config,
      v2BaselineSql: baseline.sql,
      v2BaselineName: baseline.name,
    });
    ausgefuehrteMigrationen.push('000_migrate_v1_to_v2', baseline.name);
    console.log(
      `[SidelineOS-Core] v0.1 -> v0.2 Migration erfolgreich abgeschlossen ` +
        `(Benutzer: ${legacyV1Migriert.benutzerMigriert}, Teams: ${legacyV1Migriert.teamsMigriert}, ` +
        `Mitgliedschaften: ${legacyV1Migriert.mitgliedschaftenMigriert}, Plugins: ${legacyV1Migriert.pluginsMigriert}).`
    );
  }

  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS core;
    CREATE TABLE IF NOT EXISTS core.schema_migrations (
      migration_name TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const bestehendeRes = await db.query<{ migration_name: string; checksum: string }>(
    `SELECT migration_name, checksum FROM core.schema_migrations`
  );
  const bereitsAngewendet = new Map(
    bestehendeRes.rows.map((r) => [r.migration_name, r.checksum])
  );

  for (const migration of migrationen) {
    const checksum = crypto.createHash('sha256').update(migration.sql).digest('hex');
    const bekannteChecksum = bereitsAngewendet.get(migration.name);
    if (bekannteChecksum !== undefined) {
      if (bekannteChecksum !== checksum) {
        console.warn(
          `[SidelineOS-Core] Hinweis: Migration "${migration.name}" wurde bereits angewendet (abweichende Prüfsumme ignoriert, kein destruktiver Neu-Lauf).`
        );
      }
      uebersprungeneMigrationen.push(migration.name);
      continue;
    }

    await db.transaction(async (tx) => {
      await tx.exec(migration.sql);
      await tx.query(
        `INSERT INTO core.schema_migrations (migration_name, checksum)
         VALUES ($1, $2)
         ON CONFLICT (migration_name) DO NOTHING`,
        [migration.name, checksum]
      );
    });
    bereitsAngewendet.set(migration.name, checksum);
    ausgefuehrteMigrationen.push(migration.name);
  }

  return {
    legacyV1Migriert,
    ausgefuehrteMigrationen,
    uebersprungeneMigrationen,
  };
}

/**
 * Führt Core-Schema-Migrationen v0.2.0 aus und legt bei gesetzten ENV-Variablen
 * den ersten Sysadmin an. Demo-Daten sind nicht mehr Teil des Cores (`npm run seed:dev`).
 */
export async function bootstrapCoreInstance(
  db: CoreDatabaseClient,
  config: CoreServerConfig
): Promise<BootstrapErgebnis> {
  const migrationen = await fuehreCoreMigrationenAus(db, config);

  const repo = new CoreRepository(db, config.defaultClubStorageQuotaBytes);
  const vorhandeneBenutzer = await repo.zaehleBenutzer();

  if (vorhandeneBenutzer === 0 && config.initialSysadmin) {
    await repo.erstelleBenutzer(
      {
        uuid: 'usr-sysadmin-init',
        benutzername: config.initialSysadmin.username,
        vollerName: 'System-Administrator',
        email: config.initialSysadmin.email,
        istSysadmin: true,
        preferredLocale: config.defaultLocale,
      },
      hashPasswort(config.initialSysadmin.password)
    );

    return {
      initialAdminErstellt: true,
      anzahlBenutzer: 1,
      migrationen,
    };
  }

  return {
    initialAdminErstellt: false,
    anzahlBenutzer: vorhandeneBenutzer,
    migrationen,
  };
}
