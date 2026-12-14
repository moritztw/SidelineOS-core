import crypto from 'node:crypto';
import type { AnalyticsRollupPunkt } from '../../shared/types.ts';
import type { CoreDatabaseClient } from '../db/client.ts';
import type { CoreRepository } from '../db/coreRepository.ts';

export const ANALYTICS_K_ANONYMITY_THRESHOLD = 5;

const METRIC_KEY_REGEX = /^[a-z0-9][a-z0-9._:-]{0,79}$/i;
const SCOPE_KEY_REGEX = /^(global|space:[a-zA-Z0-9_-]{2,80})$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function heuteUtcIso(jetzt: Date = new Date()): string {
  return jetzt.toISOString().slice(0, 10);
}

function normalisiereDatum(raw: string): string {
  const clean = raw.trim().slice(0, 10);
  if (!ISO_DATE_REGEX.test(clean)) {
    throw new Error(`Ungültiges Datumsformat "${raw}" (erwartet: YYYY-MM-DD).`);
  }
  return clean;
}

/**
 * DSGVO-konformer Analytics-Service (Art. 25 Privacy by Design):
 * - Speichert ausschließlich aggregierte Tages-Rollups (`event_count`, `unique_actors`).
 * - Nutzt tägliches Crypto-Shredding (`analytics_salts` + `analytics_ephemeral_seen` werden
 *   für vergangene Tage unwiderruflich per DELETE vernichtet).
 * - Erzwingt k-Anonymität (`k >= 5`) bei allen Leseabfragen.
 */
export class AnalyticsService {
  private lastPurgeDate: string | null = null;

  constructor(
    private readonly db: CoreDatabaseClient,
    private readonly repo: CoreRepository
  ) {}

  async isEnabled(): Promise<boolean> {
    return this.repo.istAnalyticsAktiv();
  }

  async setEnabled(enabled: boolean): Promise<boolean> {
    return this.repo.setzeAnalyticsAktiv(enabled);
  }

  /**
   * Unwiderrufliches Crypto-Shredding: löscht alle abgelaufenen Tages-Salts und
   * ephemeren Actor-Hashes (`bucket_date < referenceDate`).
   */
  async purgeExpiredEphemeralData(referenceDate: string = heuteUtcIso()): Promise<{
    deletedSalts: number;
    deletedSeen: number;
  }> {
    const datum = normalisiereDatum(referenceDate);
    return this.db.transaction(async (tx) => {
      const seenRes = await tx.query(
        `DELETE FROM core.analytics_ephemeral_seen WHERE bucket_date < $1::date`,
        [datum]
      );
      const saltRes = await tx.query(
        `DELETE FROM core.analytics_salts WHERE bucket_date < $1::date`,
        [datum]
      );
      this.lastPurgeDate = datum;
      return {
        deletedSalts: saltRes.rowCount,
        deletedSeen: seenRes.rowCount,
      };
    });
  }

  async incrementMetric(params: {
    pluginId: string;
    scopeKey: string;
    metricKey: string;
    actorUserUuid?: string | null;
    amount?: number;
    bucketDate?: string;
  }): Promise<boolean> {
    const aktiv = await this.repo.istAnalyticsAktiv();
    if (!aktiv) return false;

    const metricKey = params.metricKey.trim();
    const scopeKey = params.scopeKey.trim();
    if (!METRIC_KEY_REGEX.test(metricKey)) {
      throw new Error(`Ungültiger metricKey "${params.metricKey}".`);
    }
    if (!SCOPE_KEY_REGEX.test(scopeKey)) {
      throw new Error(`Ungültiger scopeKey "${params.scopeKey}".`);
    }

    const amount =
      typeof params.amount === 'number' && Number.isFinite(params.amount)
        ? Math.max(1, Math.min(1000, Math.floor(params.amount)))
        : 1;
    const bucketDate = params.bucketDate ? normalisiereDatum(params.bucketDate) : heuteUtcIso();

    if (this.lastPurgeDate !== bucketDate) {
      await this.purgeExpiredEphemeralData(bucketDate).catch(() => undefined);
    }

    await this.db.transaction(async (tx) => {
      let isNewActor = 0;

      if (params.actorUserUuid?.trim()) {
        const neuerSalt = crypto.randomBytes(32).toString('hex');
        await tx.query(
          `INSERT INTO core.analytics_salts (bucket_date, salt_hex)
           VALUES ($1::date, $2)
           ON CONFLICT (bucket_date) DO NOTHING`,
          [bucketDate, neuerSalt]
        );
        const saltRes = await tx.query<{ salt_hex: string }>(
          `SELECT salt_hex FROM core.analytics_salts WHERE bucket_date = $1::date LIMIT 1`,
          [bucketDate]
        );
        const saltHex = saltRes.rows[0]?.salt_hex ?? neuerSalt;

        const actorHash = crypto
          .createHmac('sha256', Buffer.from(saltHex, 'hex'))
          .update(`${params.actorUserUuid.trim()}|${scopeKey}|${metricKey}`)
          .digest('hex');

        const seenIns = await tx.query(
          `INSERT INTO core.analytics_ephemeral_seen (bucket_date, scope_key, metric_key, actor_hash)
           VALUES ($1::date, $2, $3, $4)
           ON CONFLICT (bucket_date, scope_key, metric_key, actor_hash) DO NOTHING`,
          [bucketDate, scopeKey, metricKey, actorHash]
        );
        isNewActor = seenIns.rowCount > 0 ? 1 : 0;
      }

      await tx.query(
        `INSERT INTO core.analytics_daily_rollups (
           bucket_date, scope_key, plugin_id, metric_key, event_count, unique_actors
         ) VALUES ($1::date, $2, $3, $4, $5, $6)
         ON CONFLICT (bucket_date, scope_key, plugin_id, metric_key)
         DO UPDATE SET
           event_count = core.analytics_daily_rollups.event_count + EXCLUDED.event_count,
           unique_actors = core.analytics_daily_rollups.unique_actors + EXCLUDED.unique_actors`,
        [bucketDate, scopeKey, params.pluginId, metricKey, amount, isNewActor]
      );
    });

    return true;
  }

  /**
   * Liefert k-anonymisierte Tages-Rollups (`uniqueActors === null`, `suppressed: true` bei `unique_actors < 5`).
   */
  async queryRollups(params: {
    scopeKey?: string;
    pluginId?: string;
    fromDate: string;
    toDate: string;
  }): Promise<AnalyticsRollupPunkt[]> {
    const fromDate = normalisiereDatum(params.fromDate);
    const toDate = normalisiereDatum(params.toDate);
    const bedingungen: string[] = [
      `bucket_date >= $1::date`,
      `bucket_date <= $2::date`,
    ];
    const values: unknown[] = [fromDate, toDate];

    if (params.scopeKey?.trim()) {
      values.push(params.scopeKey.trim());
      bedingungen.push(`scope_key = $${values.length}`);
    }
    if (params.pluginId?.trim()) {
      values.push(params.pluginId.trim());
      bedingungen.push(`plugin_id = $${values.length}`);
    }

    const res = await this.db.query<{
      bucket_date: Date | string;
      scope_key: string;
      plugin_id: string;
      metric_key: string;
      event_count: number;
      unique_actors: number;
    }>(
      `SELECT bucket_date, scope_key, plugin_id, metric_key, event_count, unique_actors
       FROM core.analytics_daily_rollups
       WHERE ${bedingungen.join(' AND ')}
       ORDER BY bucket_date DESC, scope_key ASC, plugin_id ASC, metric_key ASC`,
      values
    );

    return res.rows.map((row) => {
      const bucketDate =
        row.bucket_date instanceof Date
          ? row.bucket_date.toISOString().slice(0, 10)
          : String(row.bucket_date).slice(0, 10);
      const rawUnique = Number(row.unique_actors ?? 0);
      const suppressed = rawUnique > 0 && rawUnique < ANALYTICS_K_ANONYMITY_THRESHOLD;
      return {
        bucketDate,
        scopeKey: String(row.scope_key),
        pluginId: String(row.plugin_id),
        metricKey: String(row.metric_key),
        eventCount: Number(row.event_count ?? 0),
        uniqueActors: suppressed ? null : rawUnique,
        suppressed,
      };
    });
  }
}
