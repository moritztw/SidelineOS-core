import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { WartungsModusStatus } from '../../shared/types.ts';
import type { CoreServerConfig } from '../config.ts';
import type { CoreRepository } from '../db/coreRepository.ts';
import { extrahiereSessionToken } from '../middleware/auth.ts';
import { hashSessionToken } from '../security.ts';

export interface GitHubReleaseCheckErgebnis {
  repo: string;
  currentVersion: string;
  latestVersion: string | null;
  latestTag: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  checkedAt: string;
  cached: boolean;
  fehler?: string;
}

export interface CoreUpdatePreFlightStatus {
  unterstuetzt: boolean;
  umgebung: 'lxc-systemd' | 'docker' | 'dev';
  grund: string;
}

export interface CoreUpdateStatusEintrag {
  state: 'idle' | 'queued' | 'running' | 'success' | 'failed';
  targetRef?: string;
  requestedAt?: string;
  startedAt?: string;
  finishedAt?: string;
  message?: string;
  logTail?: string;
}

const GUELTIGE_UPDATE_REF_REGEX = /^(v?\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?|main|dev)$/;
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Validiert eine Ziel-Git-Ref (Tag oder Branch) strikt gegen Command-Injection und Flag-Injection.
 */
export function validiereUpdateZielRef(rawRef: string): string {
  const clean = rawRef.trim();
  if (!GUELTIGE_UPDATE_REF_REGEX.test(clean) || clean.startsWith('-')) {
    throw new Error(
      'Ungültige Ziel-Version/Ref (erlaubt sind SemVer-Tags wie v0.3.0 sowie main oder dev).'
    );
  }
  return clean;
}

/**
 * Vergleicht zwei SemVer-Strings (`0.2.0` vs `v0.3.0`). Gibt > 0 zurück, wenn `remote` neuer als `lokal` ist.
 */
export function vergleicheSemver(lokal: string, remote: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const a = parse(lokal);
  const b = parse(remote);
  for (let i = 0; i < 3; i += 1) {
    const diff = (b[i] ?? 0) - (a[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Service für Wartungsmodus (#34 Teil A), GitHub-Release-Check mit ETag-Caching
 * und Privilege-Separated Core-Self-Update-Trigger (#34 Teil B).
 */
export class MaintenanceAndUpdateService {
  private releaseCache: { etag: string | null; checkedAtMs: number; ergebnis: GitHubReleaseCheckErgebnis } | null =
    null;

  constructor(
    private readonly repo: CoreRepository,
    private readonly config: CoreServerConfig,
    private readonly fetchFn: typeof fetch = fetch
  ) {}

  async holeWartungsModus(): Promise<WartungsModusStatus> {
    const clearFlag = path.resolve(this.config.maintenanceDataDir, 'clear-maintenance.flag');
    const hatClearFlag = await fs
      .access(clearFlag)
      .then(() => true)
      .catch(() => false);
    if (hatClearFlag) {
      await fs.unlink(clearFlag).catch(() => undefined);
      return this.repo.speichereWartungsModus({ aktiv: false, nachricht: '' });
    }
    return this.repo.holeWartungsModus();
  }

  async setzeWartungsModus(input: {
    aktiv: boolean;
    nachricht?: string;
    voraussichtlichesEnde?: string | null;
  }): Promise<WartungsModusStatus> {
    return this.repo.speichereWartungsModus(input);
  }

  /**
   * Globale Wartungsmodus-Middleware:
   * - Blockiert reguläre API-Aufrufe mit HTTP 503 + Retry-After.
   * - Lässt Healthcheck, Auth-Endpunkte, Theme-Read und aktive Sysadmins jederzeit durch.
   */
  erstelleWartungsMiddleware() {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const p = req.path;
        if (
          !p.startsWith('/api/') ||
          p === '/api/health' ||
          p.startsWith('/api/v2/auth/bootstrap-status') ||
          p.startsWith('/api/v2/auth/bootstrap-admin') ||
          p.startsWith('/api/v2/auth/login') ||
          p.startsWith('/api/v2/auth/logout') ||
          p.startsWith('/api/v2/auth/me') ||
          p.startsWith('/api/v2/admin/system') ||
          p.startsWith('/api/v2/plugins/runtime/themes') ||
          p.startsWith('/api/v2/plugins/runtime/_shared/')
        ) {
          next();
          return;
        }

        const status = await this.holeWartungsModus();
        if (!status.aktiv) {
          next();
          return;
        }

        // Aktive Sysadmins behalten uneingeschränkten Zugriff während der Wartung
        const tokenInfo = extrahiereSessionToken(req);
        if (tokenInfo) {
          const tokenHash = hashSessionToken(tokenInfo.token, this.config.sessionSecret);
          const session = await this.repo.findeAktiveSession(tokenHash);
          if (session) {
            const benutzer = await this.repo.findeBenutzerNachUuid(session.userUuid);
            if (benutzer?.konto.istSysadmin && benutzer.konto.accountStatus === 'ACTIVE') {
              next();
              return;
            }
          }
        }

        res.setHeader('Retry-After', '120');
        res.status(503).json({
          fehler:
            status.nachricht ||
            'Das System befindet sich derzeit im Wartungsmodus. Bitte versuche es später erneut.',
          code: 'MAINTENANCE_MODE',
          maintenance: status,
        });
      } catch (err) {
        next(err);
      }
    };
  }

  /**
   * Prüft einmalig/gecached (ETag) das neueste GitHub-Release des Core-Repositories.
   */
  async pruefeGitHubRelease(optionen: { force?: boolean } = {}): Promise<GitHubReleaseCheckErgebnis> {
    const jetzt = Date.now();
    if (
      !optionen.force &&
      this.releaseCache &&
      jetzt - this.releaseCache.checkedAtMs < CACHE_TTL_MS
    ) {
      return { ...this.releaseCache.ergebnis, cached: true };
    }

    const url = `https://api.github.com/repos/${this.config.coreRepoSlug}/releases/latest`;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': `SidelineOS-Core/${this.config.coreVersion}`,
    };
    if (this.releaseCache?.etag) {
      headers['If-None-Match'] = this.releaseCache.etag;
    }

    try {
      const res = await this.fetchFn(url, { headers });
      if (res.status === 304 && this.releaseCache) {
        this.releaseCache.checkedAtMs = jetzt;
        return { ...this.releaseCache.ergebnis, checkedAt: new Date(jetzt).toISOString(), cached: true };
      }

      if (res.status === 404) {
        const ergebnis: GitHubReleaseCheckErgebnis = {
          repo: this.config.coreRepoSlug,
          currentVersion: this.config.coreVersion,
          latestVersion: null,
          latestTag: null,
          updateAvailable: false,
          releaseUrl: `https://github.com/${this.config.coreRepoSlug}/releases`,
          releaseNotes: null,
          publishedAt: null,
          checkedAt: new Date(jetzt).toISOString(),
          cached: false,
          fehler: 'Noch kein veröffentlichtes GitHub-Release gefunden.',
        };
        this.releaseCache = { etag: null, checkedAtMs: jetzt, ergebnis };
        return ergebnis;
      }

      if (!res.ok) {
        throw new Error(`GitHub API antwortete mit HTTP ${res.status}.`);
      }

      const data = (await res.json()) as {
        tag_name?: string;
        html_url?: string;
        body?: string;
        published_at?: string;
      };
      const tag = typeof data.tag_name === 'string' ? data.tag_name.trim() : null;
      const latestVersion = tag ? tag.replace(/^v/i, '') : null;
      const updateAvailable = latestVersion
        ? vergleicheSemver(this.config.coreVersion, latestVersion) > 0
        : false;

      const ergebnis: GitHubReleaseCheckErgebnis = {
        repo: this.config.coreRepoSlug,
        currentVersion: this.config.coreVersion,
        latestVersion,
        latestTag: tag,
        updateAvailable,
        releaseUrl: typeof data.html_url === 'string' ? data.html_url : null,
        releaseNotes: typeof data.body === 'string' ? data.body.slice(0, 4000) : null,
        publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
        checkedAt: new Date(jetzt).toISOString(),
        cached: false,
      };
      this.releaseCache = {
        etag: res.headers.get('etag'),
        checkedAtMs: jetzt,
        ergebnis,
      };
      return ergebnis;
    } catch (err) {
      return {
        repo: this.config.coreRepoSlug,
        currentVersion: this.config.coreVersion,
        latestVersion: this.releaseCache?.ergebnis.latestVersion ?? null,
        latestTag: this.releaseCache?.ergebnis.latestTag ?? null,
        updateAvailable: this.releaseCache?.ergebnis.updateAvailable ?? false,
        releaseUrl: `https://github.com/${this.config.coreRepoSlug}/releases`,
        releaseNotes: null,
        publishedAt: null,
        checkedAt: new Date(jetzt).toISOString(),
        cached: false,
        fehler: err instanceof Error ? err.message : 'Release-Prüfung fehlgeschlagen.',
      };
    }
  }

  /**
   * Pre-Flight-Prüfung für Privilege-Separated Self-Updates (#34 Teil B).
   * In Docker oder lokaler Entwicklung wird der Self-Update-Trigger sauber deaktiviert.
   */
  async pruefeUpdatePreFlight(): Promise<CoreUpdatePreFlightStatus> {
    const istDocker = await fs
      .access('/.dockerenv')
      .then(() => true)
      .catch(() => false);
    if (istDocker) {
      return {
        unterstuetzt: false,
        umgebung: 'docker',
        grund:
          'Container-Umgebung erkannt: Updates erfolgen im Docker-Betrieb über das Container-Image (kein In-Container-Self-Update).',
      };
    }

    const maintDir = path.resolve(this.config.maintenanceDataDir);
    const readyMarker = path.join(maintDir, '.updater-ready');
    const hatSystemdHelper = await fs
      .access(readyMarker)
      .then(() => true)
      .catch(() => false);

    if (hatSystemdHelper) {
      return {
        unterstuetzt: true,
        umgebung: 'lxc-systemd',
        grund:
          'systemd-Updater-Helper aktiv (ProtectSystem=strict bleibt erhalten, 2-Stufen-Bootstrap aktiv).',
      };
    }

    return {
      unterstuetzt: false,
      umgebung: 'dev',
      grund:
        'Kein aktiver systemd-Updater-Helper erkannt. Für LXC-Self-Updates bitte `sidelineos-core-updater.path` einrichten oder manuell `bash deploy/lxc/update-core.sh` ausführen.',
    };
  }

  /**
   * Schreibt eine streng validierte Update-Trigger-Datei in `.sidelineos-data/maintenance/request.json`
   * und aktiviert zuvor atomar den Wartungsmodus (#34 Teil B).
   */
  async loeseCoreUpdateAus(params: {
    targetRef: string;
    ausgeloestVon: string;
  }): Promise<{ status: CoreUpdateStatusEintrag; maintenance: WartungsModusStatus }> {
    const preFlight = await this.pruefeUpdatePreFlight();
    if (!preFlight.unterstuetzt) {
      const err = new Error(preFlight.grund) as Error & { status?: number };
      err.status = 409;
      throw err;
    }

    const zielRef = validiereUpdateZielRef(params.targetRef);
    const maintDir = path.resolve(this.config.maintenanceDataDir);
    await fs.mkdir(maintDir, { recursive: true });

    const lockDatei = path.join(maintDir, 'update.lock');
    const lockAktiv = await fs
      .access(lockDatei)
      .then(() => true)
      .catch(() => false);
    if (lockAktiv) {
      const err = new Error('Es läuft bereits ein Core-Update.') as Error & { status?: number };
      err.status = 409;
      throw err;
    }

    const maintenance = await this.setzeWartungsModus({
      aktiv: true,
      nachricht: `Core-Update auf ${zielRef} wird vorbereitet und ausgeführt. Bitte in wenigen Minuten erneut laden.`,
    });

    const requestedAt = new Date().toISOString();
    const requestPayload = {
      targetRef: zielRef,
      requestedBy: params.ausgeloestVon,
      requestedAt,
      previousCoreVersion: this.config.coreVersion,
    };
    const statusPayload: CoreUpdateStatusEintrag = {
      state: 'queued',
      targetRef: zielRef,
      requestedAt,
      message: `Update-Auftrag für ${zielRef} an systemd-Helper übergeben.`,
    };

    // Atomares Schreiben via Temp-Datei + rename, damit systemd.path niemals eine halbe JSON liest
    const statusPfad = path.join(maintDir, 'status.json');
    const tmpStatus = path.join(maintDir, `.status.${Date.now()}.tmp`);
    await fs.writeFile(tmpStatus, JSON.stringify(statusPayload, null, 2), 'utf8');
    await fs.rename(tmpStatus, statusPfad);

    const requestPfad = path.join(maintDir, 'request.json');
    const tmpReq = path.join(maintDir, `.request.${Date.now()}.tmp`);
    await fs.writeFile(tmpReq, JSON.stringify(requestPayload, null, 2), 'utf8');
    await fs.rename(tmpReq, requestPfad);

    return { status: statusPayload, maintenance };
  }

  async leseCoreUpdateStatus(): Promise<CoreUpdateStatusEintrag> {
    const statusPfad = path.resolve(this.config.maintenanceDataDir, 'status.json');
    try {
      const roh = await fs.readFile(statusPfad, 'utf8');
      const parsed = JSON.parse(roh) as Partial<CoreUpdateStatusEintrag>;
      const gueltigeZustaende = new Set(['idle', 'queued', 'running', 'success', 'failed']);
      return {
        state: gueltigeZustaende.has(String(parsed.state))
          ? (parsed.state as CoreUpdateStatusEintrag['state'])
          : 'idle',
        targetRef: typeof parsed.targetRef === 'string' ? parsed.targetRef : undefined,
        requestedAt: typeof parsed.requestedAt === 'string' ? parsed.requestedAt : undefined,
        startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : undefined,
        finishedAt: typeof parsed.finishedAt === 'string' ? parsed.finishedAt : undefined,
        message: typeof parsed.message === 'string' ? parsed.message : undefined,
        logTail: typeof parsed.logTail === 'string' ? parsed.logTail.slice(-4000) : undefined,
      };
    } catch {
      return { state: 'idle' };
    }
  }
}
