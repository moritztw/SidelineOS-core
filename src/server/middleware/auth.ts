import type { NextFunction, Request, Response } from 'express';
import type {
  BenutzerKonto,
  EffektiveSpaceBerechtigung,
  SpaceRolle,
} from '../../shared/types.ts';
import type { CoreServerConfig } from '../config.ts';
import type { CoreRepository } from '../db/coreRepository.ts';
import { hashSessionToken } from '../security.ts';

export const SESSION_COOKIE_NAME = 'sidelineos_session';

export interface CoreAuthKontext {
  user: BenutzerKonto;
  tokenHash: string;
  viaCookie: boolean;
}

declare global {
  namespace Express {
    interface Request {
      coreAuth?: CoreAuthKontext;
      coreSpaceAccess?: EffektiveSpaceBerechtigung;
    }
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const ergebnis: Record<string, string> = {};
  for (const teil of cookieHeader.split(';')) {
    const idx = teil.indexOf('=');
    if (idx <= 0) continue;
    const key = teil.slice(0, idx).trim();
    const val = teil.slice(idx + 1).trim();
    if (!key) continue;
    try {
      ergebnis[key] = decodeURIComponent(val);
    } catch {
      ergebnis[key] = val;
    }
  }
  return ergebnis;
}

export function extrahiereSessionToken(req: Request): { token: string; viaCookie: boolean } | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }

  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME]?.trim();
  if (cookieToken) return { token: cookieToken, viaCookie: true };
  return null;
}

function istHttpsAnfrage(config: CoreServerConfig, req: Request): boolean {
  const protoHeader = String(req.headers['x-forwarded-proto'] ?? '').toLowerCase();
  return req.secure || protoHeader.includes('https') || config.appUrl.startsWith('https://');
}

export function setzeSessionCookie(
  res: Response,
  req: Request,
  config: CoreServerConfig,
  token: string
): void {
  const maxAge = Math.max(60, Math.round(config.sessionTtlStunden * 3600));
  const teile = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (istHttpsAnfrage(config, req)) {
    teile.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    teile.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', teile.join('; '));
}

export function loescheSessionCookie(
  res: Response,
  req: Request,
  config: CoreServerConfig
): void {
  const teile = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (istHttpsAnfrage(config, req)) {
    teile.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    teile.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', teile.join('; '));
}

function pruefeCookieCsrf(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;

  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').toLowerCase();
  if (typeof origin === 'string' && origin.trim() !== '') {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (host && originHost !== host) return false;
    } catch {
      return false;
    }
  }

  const fetchSite = String(req.headers['sec-fetch-site'] ?? '').toLowerCase();
  if (fetchSite === 'cross-site' && !req.headers['x-requested-with']) {
    return false;
  }
  return true;
}

export function requireAuth(repo: CoreRepository, config: CoreServerConfig) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const gefunden = extrahiereSessionToken(req);
      if (!gefunden) {
        res.status(401).json({ fehler: 'Anmeldung erforderlich.' });
        return;
      }
      if (gefunden.viaCookie && !pruefeCookieCsrf(req)) {
        res.status(403).json({ fehler: 'Origin-Prüfung fehlgeschlagen.' });
        return;
      }

      const tokenHash = hashSessionToken(gefunden.token, config.sessionSecret);
      const session = await repo.findeAktiveSession(tokenHash);
      if (!session) {
        res.status(401).json({ fehler: 'Sitzung ungültig oder abgelaufen.' });
        return;
      }

      const benutzer = await repo.findeBenutzerNachUuid(session.userUuid);
      if (!benutzer) {
        res.status(401).json({ fehler: 'Benutzerkonto existiert nicht mehr.' });
        return;
      }
      if (benutzer.konto.accountStatus && benutzer.konto.accountStatus !== 'ACTIVE') {
        res.status(403).json({ fehler: 'Benutzerkonto ist gesperrt oder deaktiviert.' });
        return;
      }

      req.coreAuth = {
        user: benutzer.konto,
        tokenHash,
        viaCookie: gefunden.viaCookie,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Löst eine optionale Session für öffentliche & Gast-Routen auf, ohne Gäste abzuweisen.
 */
export async function ermittleOptionalenBenutzer(
  req: Request,
  repo: CoreRepository,
  config: CoreServerConfig
): Promise<BenutzerKonto | null> {
  const gefunden = extrahiereSessionToken(req);
  if (!gefunden) return null;
  const tokenHash = hashSessionToken(gefunden.token, config.sessionSecret);
  const session = await repo.findeAktiveSession(tokenHash);
  if (!session) return null;
  const benutzer = await repo.findeBenutzerNachUuid(session.userUuid);
  if (!benutzer || (benutzer.konto.accountStatus && benutzer.konto.accountStatus !== 'ACTIVE')) {
    return null;
  }
  return benutzer.konto;
}

export function requireSysadmin() {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.coreAuth?.user.istSysadmin) {
      res.status(403).json({ fehler: 'Sysadmin-Berechtigung erforderlich.' });
      return;
    }
    next();
  };
}

/**
 * Erzwingt Space-Berechtigung inklusive konfigurierbarer Parent-Admin-Vererbung (`inheritParentAdmins`).
 */
export function requireSpaceRolle(repo: CoreRepository, erlaubteRollen: readonly SpaceRolle[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.coreAuth?.user;
      if (!user) {
        res.status(401).json({ fehler: 'Anmeldung erforderlich.' });
        return;
      }
      const spaceId = String(req.params.spaceId ?? '').trim();
      if (!spaceId) {
        res.status(400).json({ fehler: 'Space-ID fehlt.' });
        return;
      }
      const zugriff = await repo.ermittleEffektiveSpaceBerechtigung(user.uuid, spaceId);
      if (
        !zugriff ||
        !zugriff.effektiveRolle ||
        !erlaubteRollen.includes(zugriff.effektiveRolle)
      ) {
        res.status(403).json({ fehler: 'Keine ausreichende Berechtigung für diesen Space.' });
        return;
      }
      req.coreSpaceAccess = zugriff;
      next();
    } catch (err) {
      next(err);
    }
  };
}
