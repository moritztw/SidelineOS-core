import { Router } from 'express';
import type { ActiveScope } from '../../shared/types.ts';
import type { CoreServerConfig } from '../config.ts';
import type { CoreRepository } from '../db/coreRepository.ts';
import { requireAuth } from '../middleware/auth.ts';
import {
  SEARCH_ENTITIES_HOOK_TIMEOUT_MS,
  type PluginBackendHost,
} from '../plugins/backendHost.ts';

/**
 * Globale Suche (`/api/v3/search?q=...&spaceId=...`) für Command-Palette (`⌘K`):
 * - Durchsucht erreichbare Spaces des Nutzers.
 * - Ruft parallel `searchEntities()` der aktiven Plugins mit hartem 800-ms-Timeout ab.
 */
export function erstelleSearchRouter(params: {
  repo: CoreRepository;
  config: CoreServerConfig;
  pluginHost: PluginBackendHost;
}): Router {
  const { repo, config, pluginHost } = params;
  const router = Router();
  const auth = requireAuth(repo, config);

  router.get('/', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const spaceIdParam =
        typeof req.query.spaceId === 'string' && req.query.spaceId.trim()
          ? req.query.spaceId.trim()
          : null;

      if (rawQuery.length < 2) {
        res.json({ query: rawQuery, spaces: [], entities: [], timedOutPlugins: [] });
        return;
      }
      const query = rawQuery.slice(0, 100);
      const qLower = query.toLowerCase();

      const { spaces, memberSpaces } = await repo.ladeBenutzerSpaces(user.uuid);
      const spaceTreffer = spaces
        .filter(
          (s) =>
            s.name.toLowerCase().includes(qLower) ||
            s.slug.toLowerCase().includes(qLower) ||
            (s.description?.toLowerCase().includes(qLower) ?? false)
        )
        .slice(0, 10)
        .map((s) => ({
          id: s.id,
          slug: s.slug,
          name: s.name,
          kind: s.kind,
          depth: s.depth,
          status: s.status,
          href: `/spaces/${encodeURIComponent(s.id)}`,
        }));

      let aktiverSpace = null;
      let activeScope: ActiveScope = { type: 'user', id: user.uuid };
      let relevantePluginIds: string[] | undefined;

      if (spaceIdParam) {
        const gefunden = spaces.find((s) => s.id === spaceIdParam) ?? null;
        if (!gefunden) {
          res.status(403).json({ fehler: 'Kein Zugriff auf den angegebenen Space.' });
          return;
        }
        aktiverSpace = gefunden;
        activeScope = { type: 'space', id: gefunden.id };
        relevantePluginIds = await repo.listeAktiveScopeModule('space', gefunden.id);
      } else {
        const aktiveSet = new Set<string>(await repo.listeAktiveScopeModule('user', user.uuid));
        for (const s of spaces) {
          const mods = await repo.listeAktiveScopeModule('space', s.id);
          for (const m of mods) aktiveSet.add(m);
        }
        relevantePluginIds = Array.from(aktiveSet);
      }

      const { results: entities, timedOutPlugins } = await pluginHost.sucheInPlugins({
        query,
        user,
        activeScope,
        space: aktiverSpace,
        memberSpaces,
        pluginIds: relevantePluginIds,
        timeoutMs: SEARCH_ENTITIES_HOOK_TIMEOUT_MS,
      });

      res.json({
        query,
        spaces: spaceTreffer,
        entities,
        timedOutPlugins,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
