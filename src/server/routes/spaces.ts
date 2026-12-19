import { Router } from 'express';
import { ERLAUBTE_NAVIGATION_SECTIONS, type PluginNavigationSection } from '../../sdk/plugin.ts';
import type {
  SpaceJoinPolicy,
  SpaceKind,
  SpaceMemberListVisibility,
  SpaceStorageMode,
  SpaceVisibility,
} from '../../shared/types.ts';
import type { CoreServerConfig } from '../config.ts';
import type { CoreRepository } from '../db/coreRepository.ts';
import type { StorageBroker } from '../gateway/storageBroker.ts';
import { requireAuth } from '../middleware/auth.ts';

const GUELTIGE_KINDS = new Set<SpaceKind>([
  'club',
  'department',
  'team',
  'unit',
  'event',
  'group',
  'project',
]);
const GUELTIGE_VISIBILITIES = new Set<SpaceVisibility>(['private', 'org', 'public']);
const GUELTIGE_JOIN_POLICIES = new Set<SpaceJoinPolicy>(['invite_only', 'approval', 'open']);
const GUELTIGE_MEMBER_LIST_VIS = new Set<SpaceMemberListVisibility>(['members', 'admins_only']);
const GUELTIGE_STORAGE_MODES = new Set<SpaceStorageMode>(['inherit_parent', 'own']);

const SEKTION_TITEL: Record<PluginNavigationSection, { de: string; en: string }> = {
  overview: { de: 'Überblick', en: 'Overview' },
  organisation: { de: 'Organisation & Termine', en: 'Organisation & Schedule' },
  tactics: { de: 'Taktik & Analyse', en: 'Tactics & Analysis' },
  creation: { de: 'Erstellung & Playbooks', en: 'Creation & Playbooks' },
  members: { de: 'Mitglieder', en: 'Members' },
  community: { de: 'Community & Teilen', en: 'Community & Sharing' },
  tools: { de: 'Werkzeuge', en: 'Tools' },
};

/**
 * Unified Spaces API (`/api/v3/spaces/*`):
 * - Listet, erstellt und konfiguriert Spaces (Ebene 0–3).
 * - Stellt dynamische Starter-Vorlagen anhand von `manifest.navigation.section` bereit
 *   (strikt ohne hartkodierte Plugin-IDs im Core).
 * - Erzwingt `memberListVisibility`, `409 SPACE_ARCHIVED` und `423 SPACE_LOCKED`.
 */
export function erstelleSpacesRouter(
  repo: CoreRepository,
  config: CoreServerConfig,
  storageBroker?: StorageBroker
): Router {
  const router = Router();
  const auth = requireAuth(repo, config);

  router.get('/', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const { spaces, memberSpaces } = await repo.ladeBenutzerSpaces(user.uuid);
      const spaceModules: Record<string, string[]> = {};
      for (const s of spaces) {
        spaceModules[s.id] = await repo.listeAktiveScopeModule('space', s.id);
      }
      const angereichert = storageBroker
        ? await Promise.all(
            spaces.map(async (s) => ({
              ...s,
              speicher: {
                ...s.speicher,
                istByoNode: await storageBroker.istNodeByoFuerScope(
                  s.speicher.nodeId,
                  `space:${s.id}`
                ),
              },
            }))
          )
        : spaces;

      res.json({ spaces: angereichert, memberSpaces, spaceModules });
    } catch (err) {
      next(err);
    }
  });

  // Dynamische Starter-Vorlagen aus aktuell installierten & global aktiven Fach-Plugins
  router.get('/starter-templates', auth, async (_req, res, next) => {
    try {
      const installierte = await repo.listeInstalliertePlugins();
      const verfuegbare = installierte.filter(
        (p) =>
          p.enabledGlobally &&
          p.manifest.navigation.surface === 'app' &&
          p.manifest.navigation.scopes.includes('space')
      );

      const nachSektion = new Map<
        PluginNavigationSection,
        Array<{
          pluginId: string;
          name: string;
          kurzbeschreibung: string;
          icon: string;
          section: PluginNavigationSection;
          catalogCategory: string;
        }>
      >();

      for (const p of verfuegbare) {
        const sec = p.manifest.navigation.section ?? 'tools';
        const liste = nachSektion.get(sec) ?? [];
        liste.push({
          pluginId: p.pluginId,
          name: p.manifest.name,
          kurzbeschreibung: p.manifest.kurzbeschreibung,
          icon: p.manifest.icon,
          section: sec,
          catalogCategory: p.manifest.catalogCategory,
        });
        nachSektion.set(sec, liste);
      }

      const sections = ERLAUBTE_NAVIGATION_SECTIONS.filter((sec) => (nachSektion.get(sec)?.length ?? 0) > 0).map(
        (sec) => ({
          section: sec,
          label: SEKTION_TITEL[sec].de,
          labelEn: SEKTION_TITEL[sec].en,
          plugins: nachSektion.get(sec) ?? [],
        })
      );

      const allePluginSummaries = verfuegbare.map((p) => ({
        pluginId: p.pluginId,
        name: p.manifest.name,
        kurzbeschreibung: p.manifest.kurzbeschreibung,
        icon: p.manifest.icon,
        section: p.manifest.navigation.section ?? 'tools',
        catalogCategory: p.manifest.catalogCategory,
      }));

      const templates = [
        {
          id: 'blank',
          label: 'Leerer Space',
          labelEn: 'Blank Space',
          description: 'Startet ohne voraktivierte Module.',
          pluginIds: [] as string[],
          recommendedPluginIds: [] as string[],
          plugins: [] as Array<{ pluginId: string; name: string; section: string }>,
        },
        ...sections.map((sec) => {
          const ids = sec.plugins.map((p) => p.pluginId);
          return {
            id: `section:${sec.section}`,
            label: sec.label,
            labelEn: sec.labelEn,
            description: `Aktiviert alle installierten Module der Sektion "${sec.label}".`,
            pluginIds: ids,
            recommendedPluginIds: ids,
            plugins: sec.plugins.map((p) => ({
              pluginId: p.pluginId,
              name: p.name,
              section: p.section,
            })),
          };
        }),
        ...(verfuegbare.length > 0
          ? [
              {
                id: 'all-installed',
                label: 'Alle verfügbaren Space-Module',
                labelEn: 'All Available Space Modules',
                description: 'Aktiviert alle aktuell installierten Space-Fachmodule.',
                pluginIds: verfuegbare.map((p) => p.pluginId),
                recommendedPluginIds: verfuegbare.map((p) => p.pluginId),
                plugins: allePluginSummaries.map((p) => ({
                  pluginId: p.pluginId,
                  name: p.name,
                  section: p.section,
                })),
              },
            ]
          : []),
      ];

      res.json({ sections, templates, availablePlugins: allePluginSummaries });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const name = String(body.name ?? '').trim();
      const rawSlug = String(body.slug ?? '').trim();
      const parentSpaceId =
        typeof body.parentSpaceId === 'string' && body.parentSpaceId.trim()
          ? body.parentSpaceId.trim()
          : null;

      if (!name || name.length < 2 || name.length > 100) {
        res.status(400).json({ fehler: 'Space-Name muss 2–100 Zeichen lang sein.' });
        return;
      }

      const slug = (rawSlug || name)
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);
      if (slug.length < 2) {
        res.status(400).json({ fehler: 'Space-Slug muss mindestens 2 gültige Zeichen enthalten.' });
        return;
      }

      if (parentSpaceId) {
        const parent = await repo.findeSpaceNachId(parentSpaceId);
        if (!parent) {
          res.status(404).json({ fehler: 'Übergeordneter Space nicht gefunden.' });
          return;
        }
        if (parent.status === 'ARCHIVED') {
          res.status(409).json({
            fehler: 'In einem archivierten Space können keine Unter-Spaces angelegt werden.',
            code: 'SPACE_ARCHIVED',
          });
          return;
        }
        if (parent.status === 'LOCKED') {
          res.status(423).json({
            fehler: 'Der übergeordnete Space ist derzeit gesperrt (Checkout-Lock).',
            code: 'SPACE_LOCKED',
            lockOwnerNode: parent.lockOwnerNode ?? null,
            lockExpiresAt: parent.lockExpiresAt ?? null,
          });
          return;
        }
        if (!user.istSysadmin) {
          const ber = await repo.ermittleEffektiveSpaceBerechtigung(user.uuid, parentSpaceId);
          if (ber?.effektiveRolle !== 'SPACE_ADMIN') {
            res.status(403).json({
              fehler: 'Nur Space-Admins des übergeordneten Spaces dürfen Unter-Spaces anlegen.',
            });
            return;
          }
        }
      }

      const kind =
        typeof body.kind === 'string' && GUELTIGE_KINDS.has(body.kind as SpaceKind)
          ? (body.kind as SpaceKind)
          : parentSpaceId
            ? 'group'
            : 'club';
      const visibility =
        typeof body.visibility === 'string' &&
        GUELTIGE_VISIBILITIES.has(body.visibility as SpaceVisibility)
          ? (body.visibility as SpaceVisibility)
          : 'private';
      const joinPolicy =
        typeof body.joinPolicy === 'string' &&
        GUELTIGE_JOIN_POLICIES.has(body.joinPolicy as SpaceJoinPolicy)
          ? (body.joinPolicy as SpaceJoinPolicy)
          : 'invite_only';
      const memberListVisibility =
        typeof body.memberListVisibility === 'string' &&
        GUELTIGE_MEMBER_LIST_VIS.has(body.memberListVisibility as SpaceMemberListVisibility)
          ? (body.memberListVisibility as SpaceMemberListVisibility)
          : 'members';
      const storageMode =
        typeof body.storageMode === 'string' &&
        GUELTIGE_STORAGE_MODES.has(body.storageMode as SpaceStorageMode)
          ? (body.storageMode as SpaceStorageMode)
          : undefined;

      const space = await repo.erstelleSpace({
        parentSpaceId,
        slug,
        name,
        kind,
        description: typeof body.description === 'string' ? body.description.trim() : undefined,
        accentColor: typeof body.accentColor === 'string' ? body.accentColor.trim() : undefined,
        visibility,
        joinPolicy,
        memberListVisibility,
        inheritParentAdmins:
          typeof body.inheritParentAdmins === 'boolean' ? body.inheritParentAdmins : true,
        storageMode,
        metadata:
          body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
            ? (body.metadata as Record<string, unknown>)
            : undefined,
      });

      await repo.speichereSpaceMitgliedschaft({
        userUuid: user.uuid,
        spaceId: space.id,
        rolle: 'SPACE_ADMIN',
        status: 'ACTIVE',
      });

      // Optional: Module aus gewählter Starter-Vorlage aktivieren
      const aktivierteModule: string[] = [];
      if (Array.isArray(body.initialPluginIds)) {
        const eindeutige = Array.from(
          new Set(
            body.initialPluginIds
              .filter((x): x is string => typeof x === 'string')
              .map((x) => x.trim())
              .filter(Boolean)
          )
        );
        for (const pluginId of eindeutige) {
          const plugin = await repo.findePlugin(pluginId);
          if (
            plugin &&
            plugin.enabledGlobally &&
            plugin.manifest.navigation.surface === 'app' &&
            plugin.manifest.navigation.scopes.includes('space')
          ) {
            await repo.setzeScopeModulAktiv('space', space.id, pluginId, true);
            aktivierteModule.push(pluginId);
          }
        }
      }

      const breadcrumbs = await repo.holeSpaceBreadcrumbs(space.id);
      res.status(201).json({ space, breadcrumbs, activeModules: aktivierteModule });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Space konnte nicht erstellt werden.';
      if (msg.includes('Maximale Space-Verschachtelung')) {
        res.status(400).json({ fehler: msg, code: 'MAX_SPACE_DEPTH_EXCEEDED' });
        return;
      }
      if (msg.includes('unique') || msg.includes('duplicate')) {
        res.status(409).json({ fehler: 'Ein Space mit diesem Slug existiert auf dieser Ebene bereits.' });
        return;
      }
      next(err);
    }
  });

  router.get('/:spaceId', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const spaceId = String(req.params.spaceId ?? '').trim();
      const space = await repo.findeSpaceNachId(spaceId);
      if (!space) {
        res.status(404).json({ fehler: 'Space nicht gefunden.' });
        return;
      }

      const berechtigung = await repo.ermittleEffektiveSpaceBerechtigung(user.uuid, spaceId);
      if (!berechtigung?.effektiveRolle) {
        res.status(403).json({ fehler: 'Keine aktive Mitgliedschaft in diesem Space.' });
        return;
      }

      const [breadcrumbs, alleKinder, activeModules, benutzerSpaces] = await Promise.all([
        repo.holeSpaceBreadcrumbs(spaceId),
        repo.listeKindSpaces(spaceId, { includeArchived: true }),
        repo.listeAktiveScopeModule('space', spaceId),
        repo.ladeBenutzerSpaces(user.uuid),
      ]);

      const erreichbareIds = new Set(benutzerSpaces.spaces.map((s) => s.id));
      const childSpaces = alleKinder.filter((k) => erreichbareIds.has(k.id));

      res.json({
        space,
        breadcrumbs,
        childSpaces,
        effectiveRole: berechtigung.effektiveRolle,
        userTags: berechtigung.tags,
        inheritedFromParentAdmin: berechtigung.istGeerbtVonParentAdmin,
        activeModules,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:spaceId', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const spaceId = String(req.params.spaceId ?? '').trim();
      const space = await repo.findeSpaceNachId(spaceId);
      if (!space) {
        res.status(404).json({ fehler: 'Space nicht gefunden.' });
        return;
      }

      if (!user.istSysadmin) {
        const ber = await repo.ermittleEffektiveSpaceBerechtigung(user.uuid, spaceId);
        if (ber?.effektiveRolle !== 'SPACE_ADMIN') {
          res.status(403).json({ fehler: 'Nur Space-Admins dürfen diesen Space bearbeiten.' });
          return;
        }
      }

      if (space.status === 'LOCKED') {
        res.status(423).json({
          fehler: 'Dieser Space ist derzeit gesperrt (Checkout-Lock).',
          code: 'SPACE_LOCKED',
          lockOwnerNode: space.lockOwnerNode ?? null,
          lockExpiresAt: space.lockExpiresAt ?? null,
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const aktualisiert = await repo.aktualisiereSpace(spaceId, {
        name: typeof body.name === 'string' ? body.name : undefined,
        kind:
          typeof body.kind === 'string' && GUELTIGE_KINDS.has(body.kind as SpaceKind)
            ? (body.kind as SpaceKind)
            : undefined,
        description: typeof body.description === 'string' ? body.description : undefined,
        accentColor: typeof body.accentColor === 'string' ? body.accentColor : undefined,
        visibility:
          typeof body.visibility === 'string' &&
          GUELTIGE_VISIBILITIES.has(body.visibility as SpaceVisibility)
            ? (body.visibility as SpaceVisibility)
            : undefined,
        joinPolicy:
          typeof body.joinPolicy === 'string' &&
          GUELTIGE_JOIN_POLICIES.has(body.joinPolicy as SpaceJoinPolicy)
            ? (body.joinPolicy as SpaceJoinPolicy)
            : undefined,
        memberListVisibility:
          typeof body.memberListVisibility === 'string' &&
          GUELTIGE_MEMBER_LIST_VIS.has(body.memberListVisibility as SpaceMemberListVisibility)
            ? (body.memberListVisibility as SpaceMemberListVisibility)
            : undefined,
        inheritParentAdmins:
          typeof body.inheritParentAdmins === 'boolean' ? body.inheritParentAdmins : undefined,
        storageMode:
          typeof body.storageMode === 'string' &&
          GUELTIGE_STORAGE_MODES.has(body.storageMode as SpaceStorageMode)
            ? (body.storageMode as SpaceStorageMode)
            : undefined,
        metadata:
          body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
            ? (body.metadata as Record<string, unknown>)
            : undefined,
      });

      res.json({ space: aktualisiert });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:spaceId/status', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const spaceId = String(req.params.spaceId ?? '').trim();
      const space = await repo.findeSpaceNachId(spaceId);
      if (!space) {
        res.status(404).json({ fehler: 'Space nicht gefunden.' });
        return;
      }
      if (!user.istSysadmin) {
        const ber = await repo.ermittleEffektiveSpaceBerechtigung(user.uuid, spaceId);
        if (ber?.effektiveRolle !== 'SPACE_ADMIN') {
          res.status(403).json({
            fehler: 'Nur Space-Admins dürfen den Space-Status ändern.',
          });
          return;
        }
      }
      if (space.status === 'LOCKED') {
        res.status(423).json({
          fehler: 'Ein gesperrter Space muss zuerst entsperrt werden.',
          code: 'SPACE_LOCKED',
        });
        return;
      }
      const nextStatus = (req.body as Record<string, unknown> | undefined)?.status;
      if (nextStatus !== 'ACTIVE' && nextStatus !== 'ARCHIVED') {
        res.status(400).json({ fehler: 'status muss "ACTIVE" oder "ARCHIVED" sein.' });
        return;
      }
      const aktualisiert = await repo.setzeSpaceStatus(spaceId, nextStatus);
      res.json({ space: aktualisiert });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:spaceId/members', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const spaceId = String(req.params.spaceId ?? '').trim();
      const space = await repo.findeSpaceNachId(spaceId);
      if (!space) {
        res.status(404).json({ fehler: 'Space nicht gefunden.' });
        return;
      }

      const ber = await repo.ermittleEffektiveSpaceBerechtigung(user.uuid, spaceId);
      const istAdmin = user.istSysadmin || ber?.effektiveRolle === 'SPACE_ADMIN';

      if (!istAdmin) {
        if (!ber?.effektiveRolle) {
          res.status(403).json({ fehler: 'Keine aktive Mitgliedschaft in diesem Space.' });
          return;
        }
        if (space.memberListVisibility === 'admins_only') {
          res.status(403).json({
            fehler: 'Die Mitgliederliste dieses Spaces ist nur für Space-Admins sichtbar.',
          });
          return;
        }
      }

      const mitglieder = await repo.listeSpaceMitglieder(spaceId);
      const sichtbar = istAdmin
        ? mitglieder
        : mitglieder
            .filter((m) => m.status === 'ACTIVE')
            .map((m) => ({
              ...m,
              user: {
                uuid: m.user.uuid,
                benutzername: m.user.benutzername,
                vollerName: m.user.vollerName,
                profileVisibility: m.user.profileVisibility,
              },
            }));

      res.json({
        memberListVisibility: space.memberListVisibility,
        members: sichtbar,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:spaceId/modules/:pluginId', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const spaceId = String(req.params.spaceId ?? '').trim();
      const pluginId = String(req.params.pluginId ?? '').trim();
      const enabled = Boolean((req.body as Record<string, unknown> | undefined)?.enabled);

      const space = await repo.findeSpaceNachId(spaceId);
      if (!space) {
        res.status(404).json({ fehler: 'Space nicht gefunden.' });
        return;
      }
      if (!user.istSysadmin) {
        const ber = await repo.ermittleEffektiveSpaceBerechtigung(user.uuid, spaceId);
        if (ber?.effektiveRolle !== 'SPACE_ADMIN') {
          res.status(403).json({
            fehler: 'Nur Space-Admins dürfen Module in diesem Space schalten.',
          });
          return;
        }
      }

      const plugin = await repo.findePlugin(pluginId);
      if (!plugin || !plugin.enabledGlobally) {
        res.status(404).json({ fehler: `Modul "${pluginId}" ist nicht global aktiviert.` });
        return;
      }
      if (
        plugin.manifest.navigation.surface !== 'app' ||
        !plugin.manifest.navigation.scopes.includes('space')
      ) {
        res.status(403).json({
          fehler: `Modul "${pluginId}" unterstützt den Space-Scope nicht.`,
        });
        return;
      }

      await repo.setzeScopeModulAktiv('space', spaceId, pluginId, enabled);
      const activeModules = await repo.listeAktiveScopeModule('space', spaceId);
      res.json({ ok: true, activeModules });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
