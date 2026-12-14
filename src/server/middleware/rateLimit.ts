import type { NextFunction, Request, Response } from 'express';

/**
 * Schlanker In-Memory-Sliding-Window-Rate-Limiter ohne externe Abhängigkeiten (KISS).
 */
export function erstelleRateLimiter(optionen: {
  windowMs: number;
  maxRequests: number;
  fehlerText?: string;
}) {
  const verlauf = new Map<string, number[]>();
  const windowMs = Math.max(1000, optionen.windowMs);
  const maxRequests = Math.max(1, optionen.maxRequests);
  const fehlerText =
    optionen.fehlerText ?? 'Zu viele Anfragen. Bitte warte einen Moment und versuche es erneut.';

  return (req: Request, res: Response, next: NextFunction): void => {
    const jetzt = Date.now();
    const clientKey = String(req.ip || req.socket.remoteAddress || 'unknown');
    const grenze = jetzt - windowMs;

    const bisher = (verlauf.get(clientKey) ?? []).filter((ts) => ts > grenze);
    if (bisher.length >= maxRequests) {
      const aeltester = bisher[0] ?? jetzt;
      const retryAfterSec = Math.max(1, Math.ceil((aeltester + windowMs - jetzt) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        fehler: fehlerText,
        code: 'RATE_LIMITED',
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    bisher.push(jetzt);
    verlauf.set(clientKey, bisher);

    // Speicherbegrenzung bei sehr vielen unterschiedlichen Client-IPs
    if (verlauf.size > 5000) {
      for (const [k, zeiten] of verlauf.entries()) {
        const aktiv = zeiten.filter((ts) => ts > grenze);
        if (aktiv.length === 0) verlauf.delete(k);
        else verlauf.set(k, aktiv);
      }
    }

    next();
  };
}
