import { Router } from 'express';
import { normalisiereSprache } from '../../shared/i18n.ts';
import { STANDARD_THEME_REF } from '../../shared/theme.ts';
import type { ProfilSichtbarkeit } from '../../shared/types.ts';
import type { CoreServerConfig } from '../config.ts';
import { hashEinladungsToken, type CoreRepository } from '../db/coreRepository.ts';
import type { StorageBroker } from '../gateway/storageBroker.ts';
import {
  loescheSessionCookie,
  requireAuth,
  setzeSessionCookie,
} from '../middleware/auth.ts';
import { erstelleRateLimiter } from '../middleware/rateLimit.ts';
import {
  generiereSessionToken,
  hashPasswort,
  hashSessionToken,
  pruefePasswort,
} from '../security.ts';
import type { PluginBackendHost } from '../plugins/backendHost.ts';
import {
  listeOeffentlichePluginThemes,
  validiereThemeAuswahlFuerInstanz,
} from '../services/themeService.ts';

async function ladeInstanzTheme(repo: CoreRepository): Promise<string> {
  const setting = await repo.holeSystemSetting<{ defaultTheme?: string }>('appearance');
  return setting?.defaultTheme?.trim() || STANDARD_THEME_REF;
}

export function erstelleAuthRouter(
  repo: CoreRepository,
  config: CoreServerConfig,
  storageBroker?: StorageBroker,
  pluginHost?: PluginBackendHost
): Router {
  const router = Router();
  const auth = requireAuth(repo, config);
  const registerRateLimit = erstelleRateLimiter({
    windowMs: 15 * 60_000,
    maxRequests: 10,
    fehlerText: 'Zu viele Registrierungsversuche. Bitte in einigen Minuten erneut versuchen.',
  });
  const resetRateLimit = erstelleRateLimiter({
    windowMs: 15 * 60_000,
    maxRequests: 10,
    fehlerText: 'Zu viele Passwort-Reset-Versuche. Bitte kurz warten.',
  });

  // Zeigt dem Login-/Wartungs-Screen an, ob Ersteinrichtung, Selbstregistrierung oder Wartungsmodus aktiv sind
  router.get('/bootstrap-status', async (_req, res, next) => {
    try {
      const [anzahlBenutzer, instanzTheme, pluginThemes, registrationMode, maintenance] =
        await Promise.all([
          repo.zaehleBenutzer(),
          ladeInstanzTheme(repo),
          listeOeffentlichePluginThemes(repo, pluginHost),
          repo.holeRegistrierungsModus(),
          repo.holeWartungsModus(),
        ]);
      res.json({
        ersteinrichtungOffen: anzahlBenutzer === 0 && !config.initialSysadmin,
        coreVersion: config.coreVersion,
        sdkVersion: config.supportedSdkVersion,
        defaultLocale: config.defaultLocale,
        instanzTheme,
        pluginThemes,
        registrationMode,
        maintenance,
      });
    } catch (err) {
      next(err);
    }
  });

  // Einmalige Erst-Sysadmin-Anlage (gesperrt, sobald >= 1 Benutzer existiert oder ENV gesetzt ist)
  router.post('/bootstrap-admin', async (req, res, next) => {
    try {
      if (config.initialSysadmin || (await repo.zaehleBenutzer()) > 0) {
        res.status(409).json({ fehler: 'Die Instanz wurde bereits eingerichtet.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const benutzername = String(body.benutzername ?? '').trim().toLowerCase();
      const vollerName = String(body.vollerName ?? '').trim();
      const email = String(body.email ?? '').trim().toLowerCase();
      const passwort = String(body.passwort ?? '');

      if (!/^[a-z0-9._-]{3,40}$/.test(benutzername)) {
        res.status(400).json({ fehler: 'Benutzername muss 3–40 Zeichen (a-z, 0-9, . _ -) enthalten.' });
        return;
      }
      if (!vollerName || !email.includes('@') || passwort.length < 8) {
        res.status(400).json({ fehler: 'Name, gültige E-Mail und Passwort (mind. 8 Zeichen) erforderlich.' });
        return;
      }

      const admin = await repo.erstelleBenutzer(
        {
          benutzername,
          vollerName,
          email,
          istSysadmin: true,
          preferredLocale: config.defaultLocale,
        },
        hashPasswort(passwort)
      );

      const token = generiereSessionToken();
      const expiresAt = new Date(Date.now() + config.sessionTtlStunden * 3600 * 1000).toISOString();
      await repo.erstelleSession(hashSessionToken(token, config.sessionSecret), admin.uuid, expiresAt);
      setzeSessionCookie(res, req, config, token);

      res.status(201).json({ user: admin, token });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const kennung = String(body.kennung ?? body.username ?? '').trim();
      const passwort = String(body.passwort ?? body.password ?? '');

      if (!kennung || !passwort) {
        res.status(400).json({ fehler: 'Benutzername/E-Mail und Passwort erforderlich.' });
        return;
      }

      const treffer = await repo.findeBenutzerNachLogin(kennung);
      if (!treffer || !pruefePasswort(passwort, treffer.passwordHash)) {
        res.status(401).json({ fehler: 'Anmeldedaten ungültig.' });
        return;
      }
      if (treffer.konto.accountStatus && treffer.konto.accountStatus !== 'ACTIVE') {
        res.status(403).json({ fehler: 'Dieses Benutzerkonto wurde gesperrt oder deaktiviert.' });
        return;
      }

      const token = generiereSessionToken();
      const expiresAt = new Date(Date.now() + config.sessionTtlStunden * 3600 * 1000).toISOString();
      await repo.erstelleSession(
        hashSessionToken(token, config.sessionSecret),
        treffer.konto.uuid,
        expiresAt
      );
      setzeSessionCookie(res, req, config, token);

      res.json({ user: treffer.konto, token });
    } catch (err) {
      next(err);
    }
  });

  // Öffentliche Selbstregistrierung ohne Verein (nur wenn registration_mode === 'open', #31)
  router.post('/register', registerRateLimit, async (req, res, next) => {
    try {
      const modus = await repo.holeRegistrierungsModus();
      if (modus !== 'open') {
        res.status(403).json({
          fehler:
            modus === 'closed'
              ? 'Die Registrierung ist auf dieser Instanz vollständig deaktiviert.'
              : 'Die Selbstregistrierung ist deaktiviert. Für ein Konto wird ein Einladungslink benötigt.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const benutzername = String(body.benutzername ?? '').trim().toLowerCase();
      const vollerName = String(body.vollerName ?? '').trim();
      const email = String(body.email ?? '').trim().toLowerCase();
      const passwort = String(body.passwort ?? '');

      if (!/^[a-z0-9._-]{3,40}$/.test(benutzername)) {
        res.status(400).json({ fehler: 'Benutzername muss 3–40 Zeichen (a-z, 0-9, . _ -) enthalten.' });
        return;
      }
      if (!vollerName || !email.includes('@') || passwort.length < 8) {
        res.status(400).json({ fehler: 'Name, gültige E-Mail und Passwort (mind. 8 Zeichen) erforderlich.' });
        return;
      }

      const existiert =
        (await repo.findeBenutzerNachLogin(benutzername)) ||
        (await repo.findeBenutzerNachLogin(email));
      if (existiert) {
        res.status(409).json({ fehler: 'Benutzername oder E-Mail ist bereits vergeben.' });
        return;
      }

      const benutzer = await repo.erstelleBenutzer(
        {
          benutzername,
          vollerName,
          email,
          profileVisibility: 'private',
          preferredLocale: config.defaultLocale,
        },
        hashPasswort(passwort)
      );

      const token = generiereSessionToken();
      const expiresAt = new Date(Date.now() + config.sessionTtlStunden * 3600 * 1000).toISOString();
      await repo.erstelleSession(
        hashSessionToken(token, config.sessionSecret),
        benutzer.uuid,
        expiresAt
      );
      setzeSessionCookie(res, req, config, token);

      res.status(201).json({ user: benutzer, token });
    } catch (err) {
      next(err);
    }
  });

  // Einlösung eines vom Sysadmin erzeugten Einmal-Passwort-Reset-Tokens (#31)
  router.post('/reset-password', resetRateLimit, async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const token = String(body.token ?? '').trim();
      const neuesPasswort = String(body.neuesPasswort ?? '');

      if (!token || neuesPasswort.length < 8) {
        res.status(400).json({ fehler: 'Gültiger Reset-Token und neues Passwort (mind. 8 Zeichen) erforderlich.' });
        return;
      }

      const treffer = await repo.findeBenutzerNachPasswortResetToken(hashEinladungsToken(token));
      if (!treffer) {
        res.status(404).json({ fehler: 'Passwort-Reset-Token ist ungültig oder abgelaufen.' });
        return;
      }

      await repo.aktualisiereBenutzer(treffer.konto.uuid, {
        passwordHash: hashPasswort(neuesPasswort),
      });
      await repo.loeschePasswortResetToken(treffer.konto.uuid);
      await repo.loescheAlleSessionsFuerUser(treffer.konto.uuid);

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', auth, async (req, res, next) => {
    try {
      await repo.loescheSession(req.coreAuth!.tokenHash);
      loescheSessionCookie(res, req, config);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const [
        kontext,
        instanzTheme,
        pluginThemes,
        ungeleseneNotifications,
        userModules,
        installiertePlugins,
        maintenance,
        registrationMode,
      ] = await Promise.all([
        repo.ladeBenutzerKontext(user.uuid),
        ladeInstanzTheme(repo),
        listeOeffentlichePluginThemes(repo, pluginHost),
        repo.zaehleUngeleseneNotifications(user.uuid),
        repo.listeAktiveScopeModule('user', user.uuid),
        repo.listeInstalliertePlugins(),
        repo.holeWartungsModus(),
        repo.holeRegistrierungsModus(),
      ]);

      const clubModuleMap: Record<string, string[]> = {};
      for (const c of kontext.clubs) {
        clubModuleMap[c.id] = await repo.listeAktiveScopeModule('club', c.id);
      }
      const teamModuleMap: Record<string, string[]> = {};
      for (const t of kontext.teams) {
        teamModuleMap[t.id] = await repo.listeAktiveScopeModule('team', t.id);
      }

      const availableUserModules = installiertePlugins
        .filter(
          (p) =>
            p.enabledGlobally &&
            p.manifest.navigation.surface === 'app' &&
            p.manifest.navigation.scopes.includes('user')
        )
        .map((p) => ({
          pluginId: p.pluginId,
          name: p.manifest.name,
          kurzbeschreibung: p.manifest.kurzbeschreibung,
          version: p.version,
        }));

      const angereicherterUser =
        user.speicher && storageBroker
          ? {
              ...user,
              speicher: {
                ...user.speicher,
                istByoNode: await storageBroker.istNodeByoFuerScope(
                  user.speicher.nodeId,
                  `user:${user.uuid}`
                ),
              },
            }
          : user;

      const angereicherteClubs = storageBroker
        ? await Promise.all(
            kontext.clubs.map(async (c) => ({
              ...c,
              speicher: {
                ...c.speicher,
                istByoNode: await storageBroker.istNodeByoFuerScope(
                  c.speicher.nodeId,
                  `club:${c.id}`
                ),
              },
            }))
          )
        : kontext.clubs;

      res.json({
        user: angereicherterUser,
        clubs: angereicherteClubs,
        teams: kontext.teams,
        scopeModules: {
          user: userModules,
          clubs: clubModuleMap,
          teams: teamModuleMap,
        },
        availableUserModules,
        instanzTheme,
        pluginThemes,
        ungeleseneNotifications,
        maintenance,
        registrationMode,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/me', auth, async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      let themePatch: string | null | undefined = undefined;
      if (body.preferredTheme !== undefined) {
        const check = await validiereThemeAuswahlFuerInstanz(repo, body.preferredTheme, {
          erlaubeLeer: true,
          backendHost: pluginHost,
        });
        if (!check.ok) {
          res.status(check.status).json({ fehler: check.fehler });
          return;
        }
        themePatch = check.themeRef ?? null;
      }

      let visibilityPatch: ProfilSichtbarkeit | undefined = undefined;
      if (body.profileVisibility !== undefined) {
        if (
          body.profileVisibility !== 'private' &&
          body.profileVisibility !== 'authenticated' &&
          body.profileVisibility !== 'public'
        ) {
          res.status(400).json({
            fehler: 'profileVisibility muss "private", "authenticated" oder "public" sein.',
          });
          return;
        }
        visibilityPatch = body.profileVisibility;
      }

      const aktualisiert = await repo.aktualisiereBenutzer(req.coreAuth!.user.uuid, {
        vollerName: typeof body.vollerName === 'string' ? body.vollerName : undefined,
        email: typeof body.email === 'string' ? body.email : undefined,
        profileVisibility: visibilityPatch,
        preferredLocale:
          typeof body.preferredLocale === 'string'
            ? normalisiereSprache(body.preferredLocale, req.coreAuth!.user.preferredLocale)
            : undefined,
        preferredTheme: themePatch,
        metadata:
          body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
            ? (body.metadata as Record<string, unknown>)
            : undefined,
      });

      res.json({ user: aktualisiert });
    } catch (err) {
      next(err);
    }
  });

  // Persönliche Module im eigenen "Mein Bereich" (user-Scope) aktivieren/deaktivieren (#31)
  router.put('/me/modules/:pluginId', auth, async (req, res, next) => {
    try {
      const pluginId = String(req.params.pluginId ?? '').trim();
      const enabled = Boolean((req.body as Record<string, unknown> | undefined)?.enabled);
      const plugin = await repo.findePlugin(pluginId);
      if (!plugin || !plugin.enabledGlobally) {
        res.status(404).json({ fehler: `Modul "${pluginId}" ist nicht global aktiviert.` });
        return;
      }
      if (
        plugin.manifest.navigation.surface !== 'app' ||
        !plugin.manifest.navigation.scopes.includes('user')
      ) {
        res.status(403).json({
          fehler: `Modul "${pluginId}" unterstützt den persönlichen Bereich ("user") nicht.`,
        });
        return;
      }

      await repo.setzeScopeModulAktiv('user', req.coreAuth!.user.uuid, pluginId, enabled);
      const userModules = await repo.listeAktiveScopeModule('user', req.coreAuth!.user.uuid);
      res.json({ ok: true, userModules });
    } catch (err) {
      next(err);
    }
  });

  router.post('/change-password', auth, async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const altesPasswort = String(body.altesPasswort ?? '');
      const neuesPasswort = String(body.neuesPasswort ?? '');

      if (neuesPasswort.length < 8) {
        res.status(400).json({ fehler: 'Das neue Passwort muss mindestens 8 Zeichen lang sein.' });
        return;
      }

      const mitHash = await repo.findeBenutzerNachUuid(req.coreAuth!.user.uuid);
      if (!mitHash || !pruefePasswort(altesPasswort, mitHash.passwordHash)) {
        res.status(400).json({ fehler: 'Aktuelles Passwort ist nicht korrekt.' });
        return;
      }

      await repo.aktualisiereBenutzer(mitHash.konto.uuid, {
        passwordHash: hashPasswort(neuesPasswort),
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Öffentliche Einladungs-Prüfung (#26)
  router.get('/invite/:token', async (req, res, next) => {
    try {
      const token = String(req.params.token ?? '').trim();
      const einladung = await repo.findeAktiveEinladungNachToken(token);
      if (!einladung) {
        res.status(404).json({ fehler: 'Einladungslink ist ungültig oder abgelaufen.' });
        return;
      }

      const club = await repo.findeClubNachId(einladung.clubId);
      if (!club) {
        res.status(404).json({ fehler: 'Zugehöriger Verein existiert nicht mehr.' });
        return;
      }
      const team = einladung.teamId ? await repo.findeTeamNachId(einladung.teamId) : null;

      res.json({
        einladung: {
          id: einladung.id,
          clubId: club.id,
          clubName: club.name,
          teamId: team?.id ?? null,
          teamName: team?.name ?? null,
          clubRolle: einladung.clubRolle,
          teamRolle: einladung.teamRolle,
          groups: einladung.groups,
          zielEmail: einladung.zielEmail,
          bestaetigungErforderlich: einladung.bestaetigungErforderlich,
          gueltigBis: einladung.gueltigBis,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Atomare Einlösung: neuer Benutzer ODER bestehendes Konto -> Club + Team in einer Transaktion (#26)
  router.post('/invite/:token/accept', async (req, res, next) => {
    try {
      const modus = await repo.holeRegistrierungsModus();
      if (modus === 'closed') {
        res.status(403).json({
          fehler: 'Die Registrierung ist auf dieser Instanz derzeit vollständig geschlossen.',
        });
        return;
      }

      const token = String(req.params.token ?? '').trim();
      const einladung = await repo.findeAktiveEinladungNachToken(token);
      if (!einladung) {
        res.status(404).json({ fehler: 'Einladungslink ist ungültig oder abgelaufen.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const benutzername = String(body.benutzername ?? '').trim().toLowerCase();
      const vollerName = String(body.vollerName ?? '').trim();
      const email = String(body.email ?? einladung.zielEmail ?? '').trim().toLowerCase();
      const passwort = String(body.passwort ?? '');

      if (!/^[a-z0-9._-]{3,40}$/.test(benutzername)) {
        res.status(400).json({ fehler: 'Benutzername muss 3–40 Zeichen enthalten.' });
        return;
      }
      if (!vollerName || !email.includes('@') || passwort.length < 8) {
        res.status(400).json({ fehler: 'Name, gültige E-Mail und Passwort (mind. 8 Zeichen) erforderlich.' });
        return;
      }
      if (einladung.zielEmail && einladung.zielEmail !== email) {
        res.status(403).json({ fehler: 'Diese Einladung ist an eine andere E-Mail-Adresse gebunden.' });
        return;
      }

      const existiert = await repo.findeBenutzerNachLogin(benutzername) || await repo.findeBenutzerNachLogin(email);
      if (existiert) {
        res.status(409).json({ fehler: 'Benutzername oder E-Mail ist bereits vergeben.' });
        return;
      }

      const benutzer = await repo.erstelleBenutzer(
        {
          benutzername,
          vollerName,
          email,
          preferredLocale: config.defaultLocale,
        },
        hashPasswort(passwort)
      );

      const zuweisung = await repo.loeseEinladungFuerUserEin({
        userUuid: benutzer.uuid,
        einladung,
      });

      const sessionToken = generiereSessionToken();
      const expiresAt = new Date(Date.now() + config.sessionTtlStunden * 3600 * 1000).toISOString();
      await repo.erstelleSession(
        hashSessionToken(sessionToken, config.sessionSecret),
        benutzer.uuid,
        expiresAt
      );
      setzeSessionCookie(res, req, config, sessionToken);

      res.status(201).json({
        user: benutzer,
        token: sessionToken,
        clubMitgliedschaft: zuweisung.clubMitgliedschaft,
        teamMitgliedschaft: zuweisung.teamMitgliedschaft,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
