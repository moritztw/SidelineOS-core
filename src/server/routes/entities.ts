import { Router } from 'express';
import type {
  EntityDisplayMode,
  EntityKind,
  EntityLinkConfig,
  EntityLinkRelation,
  EntityPresetSubjectMode,
  PluginEntityDef,
  PluginIconName,
} from '../../sdk/plugin.ts';
import { formatSidelineUri, parseSidelineUri } from '../../shared/sidelineUri.ts';
import type {
  ActiveScope,
  MemberSpaceSummary,
  PluginId,
  ScopeTyp,
  SpaceKontext,
  SpaceRolle,
} from '../../shared/types.ts';
import type { CoreServerConfig } from '../config.ts';
import type { CoreRepository } from '../db/coreRepository.ts';
import { requireAuth } from '../middleware/auth.ts';
import {
  ENTITY_HOOK_TIMEOUT_MS,
  type PluginBackendHost,
} from '../plugins/backendHost.ts';

const ERLAUBTE_RELATIONS: readonly EntityLinkRelation[] = [
  'attachment',
  'pin',
  'embed',
  'reference',
];
const ERLAUBTE_DISPLAY_MODES: readonly EntityDisplayMode[] = ['chip', 'card', 'embed', 'stage'];
const ERLAUBTE_SUBJECT_MODES: readonly EntityPresetSubjectMode[] = [
  'viewer',
  'space',
  'pin_creator',
  'member',
];
const MAX_RESOLVE_BATCH = 50;

export interface EntityTypeCatalogItem {
  pluginId: PluginId;
  pluginName: string;
  pluginIcon: PluginIconName;
  definition: PluginEntityDef;
  presetUri?: string;
  isLegacyWidget?: boolean;
}

interface AufgeloesterScopeKontext {
  scopeType: ScopeTyp;
  scopeId: string;
  activeScope: ActiveScope;
  space: SpaceKontext | null;
  effectiveRole: SpaceRolle | null;
  userTags: string[];
  memberSpaces: MemberSpaceSummary[];
  activePluginIds: PluginId[];
}

function erstelleHttpFehler(
  status: number,
  message: string,
  code?: string
): Error & { status: number; code?: string } {
  const err = new Error(message) as Error & { status: number; code?: string };
  err.status = status;
  if (code) err.code = code;
  return err;
}

/**
 * Zentrale Entity- & Embed-API (`/api/v3/entities/*`):
 * - Typ-/Preset-Katalog inkl. Legacy-HomeWidgets (`/types`)
 * - Globaler Entity-Picker (`/pick`)
 * - Batch-Auflösung inkl. Bezugskontext (`/resolve`)
 * - Zentraler Entity-Link-Graph für Anhänge, Pins & Embeds (`/links`)
 * - Generischer Dataset-Export für Analyse-Plugins (`/data`)
 */
export function erstelleEntitiesRouter(params: {
  repo: CoreRepository;
  config: CoreServerConfig;
  pluginHost: PluginBackendHost;
}): Router {
  const { repo, config, pluginHost } = params;
  const router = Router();
  const auth = requireAuth(repo, config);

  async function pruefeScopeKontext(input: {
    userUuid: string;
    scopeType: ScopeTyp;
    scopeId: string;
    writeMode?: 'none' | 'member' | 'admin';
  }): Promise<AufgeloesterScopeKontext> {
    const { spaces, memberSpaces } = await repo.ladeBenutzerSpaces(input.userUuid);

    if (input.scopeType === 'user') {
      if (input.scopeId !== input.userUuid) {
        throw erstelleHttpFehler(403, 'Kein Zugriff auf fremden persönlichen Bereich.');
      }
      const activePluginIds = await repo.listeAktiveScopeModule('user', input.userUuid);
      return {
        scopeType: 'user',
        scopeId: input.userUuid,
        activeScope: { type: 'user', id: input.userUuid },
        space: null,
        effectiveRole: null,
        userTags: [],
        memberSpaces,
        activePluginIds,
      };
    }

    const space = spaces.find((s) => s.id === input.scopeId) ?? null;
    if (!space) {
      throw erstelleHttpFehler(403, 'Kein Zugriff auf den angegebenen Space.');
    }

    if (input.writeMode && input.writeMode !== 'none') {
      if (space.status === 'ARCHIVED') {
        throw erstelleHttpFehler(
          409,
          'Dieser Space ist archiviert und schreibgeschützt.',
          'SPACE_ARCHIVED'
        );
      }
      if (space.status === 'LOCKED') {
        throw erstelleHttpFehler(
          423,
          'Dieser Space ist derzeit für eine Offline-Synchronisation gesperrt.',
          'SPACE_LOCKED'
        );
      }
      if (input.writeMode === 'admin') {
        if (space.effectiveRole !== 'SPACE_ADMIN' && space.effectiveRole !== 'STAFF') {
          throw erstelleHttpFehler(
            403,
            'Nur Space-Administratoren oder Betreuer dürfen diese Verknüpfung bearbeiten.'
          );
        }
      } else if (input.writeMode === 'member') {
        if (space.effectiveRole === 'GUEST') {
          throw erstelleHttpFehler(403, 'Gäste haben in diesem Space nur Lesezugriff.');
        }
      }
    }

    const activePluginIds = await repo.listeAktiveScopeModule('space', space.id);
    return {
      scopeType: 'space',
      scopeId: space.id,
      activeScope: { type: 'space', id: space.id },
      space,
      effectiveRole: space.effectiveRole,
      userTags: space.tags,
      memberSpaces,
      activePluginIds,
    };
  }

  function leseScopeAusParametern(
    userUuid: string,
    rawScopeType: unknown,
    rawScopeId: unknown,
    rawSpaceId?: unknown
  ): { scopeType: ScopeTyp; scopeId: string } {
    const spaceIdStr =
      typeof rawSpaceId === 'string' && rawSpaceId.trim() ? rawSpaceId.trim() : undefined;
    const scopeIdStr =
      typeof rawScopeId === 'string' && rawScopeId.trim() ? rawScopeId.trim() : undefined;

    if (rawScopeType === 'space' || (!rawScopeType && spaceIdStr)) {
      const id = scopeIdStr ?? spaceIdStr;
      if (!id) {
        throw erstelleHttpFehler(400, 'Für scopeType="space" ist eine scopeId/spaceId erforderlich.');
      }
      return { scopeType: 'space', scopeId: id };
    }
    if (rawScopeType === 'user' || !rawScopeType) {
      return { scopeType: 'user', scopeId: scopeIdStr ?? userUuid };
    }
    throw erstelleHttpFehler(400, 'Ungültiger scopeType (erwartet: user oder space).');
  }

  // ---- GET /api/v3/entities/types ----
  router.get('/types', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const scopeParams = leseScopeAusParametern(
        user.uuid,
        req.query.scopeType,
        req.query.scopeId,
        req.query.spaceId
      );
      const scopeCtx = await pruefeScopeKontext({
        userUuid: user.uuid,
        ...scopeParams,
      });

      const kindFilter: EntityKind | undefined =
        req.query.kind === 'item' || req.query.kind === 'preset' ? req.query.kind : undefined;
      const schemaFilter =
        typeof req.query.schema === 'string' && req.query.schema.trim()
          ? req.query.schema.trim()
          : undefined;
      const pinnableOnly = req.query.pinnableOnly === '1' || req.query.pinnableOnly === 'true';

      const installierte = await repo.listeInstalliertePlugins();
      const aktivSet = new Set(scopeCtx.activePluginIds);
      const catalog: EntityTypeCatalogItem[] = [];

      for (const p of installierte) {
        if (!p.enabledGlobally || !aktivSet.has(p.pluginId)) continue;

        for (const def of p.manifest.entities ?? []) {
          const defKind: EntityKind = def.kind === 'preset' ? 'preset' : 'item';
          if (kindFilter && defKind !== kindFilter) continue;
          if (def.scopes && !def.scopes.includes(scopeCtx.scopeType)) continue;
          if (pinnableOnly && def.pinnableToHome === false) continue;
          if (def.pickerEnabled === false && !pinnableOnly) continue;
          if (schemaFilter && !(def.dataSchemas ?? []).includes(schemaFilter)) continue;

          const presetUri =
            defKind === 'preset' && def.presetId
              ? formatSidelineUri({
                  pluginSlug: p.pluginId,
                  entityType: 'preset',
                  id: def.presetId,
                })
              : undefined;

          catalog.push({
            pluginId: p.pluginId,
            pluginName: p.manifest.name,
            pluginIcon: p.manifest.icon,
            definition: {
              ...def,
              kind: defKind,
              modes: def.modes ?? ['chip', 'card'],
              scopes: def.scopes ?? ['user', 'space'],
              allowedSubjectModes:
                defKind === 'preset'
                  ? def.allowedSubjectModes ??
                    (scopeCtx.scopeType === 'space' ? ['space', 'viewer'] : ['viewer'])
                  : undefined,
              defaultSubjectMode:
                defKind === 'preset'
                  ? def.defaultSubjectMode ??
                    (scopeCtx.scopeType === 'space' ? 'space' : 'viewer')
                  : undefined,
            },
            ...(presetUri ? { presetUri } : {}),
          });
        }

        // Legacy-HomeWidgets automatisch als synthetische Presets verfügbar machen
        if (kindFilter !== 'item' && !schemaFilter) {
          for (const w of p.manifest.widgets ?? []) {
            if (!w.scopes.includes(scopeCtx.scopeType)) continue;
            const presetUri = formatSidelineUri({
              pluginSlug: p.pluginId,
              entityType: 'widget',
              id: w.id,
            });
            catalog.push({
              pluginId: p.pluginId,
              pluginName: p.manifest.name,
              pluginIcon: p.manifest.icon,
              presetUri,
              isLegacyWidget: true,
              definition: {
                type: 'widget',
                presetId: w.id,
                kind: 'preset',
                label: w.title,
                ...(w.description ? { description: w.description } : {}),
                icon: p.manifest.icon,
                modes: ['card'],
                scopes: [...w.scopes],
                pickerEnabled: true,
                pinnableToHome: true,
                defaultPinned: true,
                defaultSpan: w.size === 'lg' ? 'full' : 'half',
                allowedSubjectModes:
                  scopeCtx.scopeType === 'space' ? ['space', 'viewer'] : ['viewer'],
                defaultSubjectMode: scopeCtx.scopeType === 'space' ? 'space' : 'viewer',
              },
            });
          }
        }
      }

      // Bei Space-Admins/Betreuern zusätzlich Mitglieder für `subjectMode: 'member'` mitliefern
      let spaceMembers: Array<{
        uuid: string;
        displayName: string;
        username: string;
        rolle: SpaceRolle;
      }> = [];
      if (
        scopeCtx.scopeType === 'space' &&
        (scopeCtx.effectiveRole === 'SPACE_ADMIN' || scopeCtx.effectiveRole === 'STAFF')
      ) {
        const mitglieder = await repo.listeSpaceMitglieder(scopeCtx.scopeId);
        spaceMembers = mitglieder
          .filter((m) => m.status === 'ACTIVE')
          .map((m) => ({
            uuid: m.userUuid,
            displayName: m.user.vollerName || m.user.benutzername,
            username: m.user.benutzername,
            rolle: m.rolle,
          }));
      }

      res.json({
        scopeType: scopeCtx.scopeType,
        scopeId: scopeCtx.scopeId,
        types: catalog,
        spaceMembers,
      });
    } catch (err) {
      next(err);
    }
  });

  // ---- GET /api/v3/entities/pick ----
  router.get('/pick', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const scopeParams = leseScopeAusParametern(
        user.uuid,
        req.query.scopeType,
        req.query.scopeId,
        req.query.spaceId
      );
      const scopeCtx = await pruefeScopeKontext({
        userUuid: user.uuid,
        ...scopeParams,
      });

      const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
      const entityType =
        typeof req.query.entityType === 'string' && req.query.entityType.trim()
          ? req.query.entityType.trim()
          : undefined;
      const requiredDataSchema =
        typeof req.query.schema === 'string' && req.query.schema.trim()
          ? req.query.schema.trim()
          : undefined;
      const limitRaw = Number(req.query.limit ?? 20);
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(25, Math.trunc(limitRaw))) : 20;

      const { items, timedOutPlugins } = await pluginHost.listeWaehlbareEntities({
        query,
        entityType,
        requiredDataSchema,
        limit,
        user,
        activeScope: scopeCtx.activeScope,
        space: scopeCtx.space,
        effectiveRole: scopeCtx.effectiveRole,
        userTags: scopeCtx.userTags,
        memberSpaces: scopeCtx.memberSpaces,
        pluginIds: scopeCtx.activePluginIds,
        timeoutMs: ENTITY_HOOK_TIMEOUT_MS,
      });

      res.json({
        query,
        items,
        timedOutPlugins,
      });
    } catch (err) {
      next(err);
    }
  });

  // ---- POST /api/v3/entities/resolve ----
  router.post('/resolve', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const scopeParams = leseScopeAusParametern(
        user.uuid,
        body.scopeType,
        body.scopeId,
        body.spaceId
      );
      const scopeCtx = await pruefeScopeKontext({
        userUuid: user.uuid,
        ...scopeParams,
      });

      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (rawItems.length === 0) {
        res.json({ entities: {}, timedOutPlugins: [] });
        return;
      }
      if (rawItems.length > MAX_RESOLVE_BATCH) {
        res
          .status(400)
          .json({ fehler: `Maximal ${MAX_RESOLVE_BATCH} Entities pro Auflösungs-Anfrage erlaubt.` });
        return;
      }

      const memberUuids =
        scopeCtx.scopeType === 'space'
          ? new Set(
              (await repo.listeSpaceMitglieder(scopeCtx.scopeId))
                .filter((m) => m.status === 'ACTIVE')
                .map((m) => m.userUuid)
            )
          : new Set([user.uuid]);

      const requests = rawItems
        .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
        .map((entry) => {
          const uri = typeof entry.uri === 'string' ? entry.uri.trim() : '';
          const config =
            entry.config && typeof entry.config === 'object' && !Array.isArray(entry.config)
              ? (entry.config as EntityLinkConfig)
              : undefined;
          const rawMode =
            (typeof entry.subjectMode === 'string' ? entry.subjectMode : config?.subjectMode) ??
            undefined;
          const subjectMode: EntityPresetSubjectMode | undefined =
            rawMode && ERLAUBTE_SUBJECT_MODES.includes(rawMode as EntityPresetSubjectMode)
              ? (rawMode as EntityPresetSubjectMode)
              : undefined;

          let subjectUserUuid: string | null | undefined;
          if (subjectMode === 'viewer') {
            subjectUserUuid = user.uuid;
          } else if (subjectMode === 'pin_creator') {
            const creator = typeof entry.createdBy === 'string' ? entry.createdBy.trim() : '';
            subjectUserUuid = creator && memberUuids.has(creator) ? creator : user.uuid;
          } else if (subjectMode === 'member') {
            const candidate =
              typeof entry.subjectUserUuid === 'string'
                ? entry.subjectUserUuid.trim()
                : typeof config?.subjectUserUuid === 'string'
                  ? config.subjectUserUuid.trim()
                  : '';
            subjectUserUuid = candidate && memberUuids.has(candidate) ? candidate : user.uuid;
          } else if (subjectMode === 'space') {
            subjectUserUuid = null;
          }

          return { uri, config, subjectMode, subjectUserUuid };
        })
        .filter((r) => Boolean(r.uri));

      const ergebnis = await pluginHost.loeseEntitiesAuf({
        requests,
        user,
        activeScope: scopeCtx.activeScope,
        space: scopeCtx.space,
        effectiveRole: scopeCtx.effectiveRole,
        userTags: scopeCtx.userTags,
        memberSpaces: scopeCtx.memberSpaces,
        activePluginIds: scopeCtx.activePluginIds,
        timeoutMs: ENTITY_HOOK_TIMEOUT_MS,
      });

      res.json(ergebnis);
    } catch (err) {
      next(err);
    }
  });

  // ---- GET /api/v3/entities/links ----
  router.get('/links', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const scopeParams = leseScopeAusParametern(
        user.uuid,
        req.query.scopeType,
        req.query.scopeId,
        req.query.spaceId
      );
      const scopeCtx = await pruefeScopeKontext({
        userUuid: user.uuid,
        ...scopeParams,
      });

      const sourceUri =
        typeof req.query.sourceUri === 'string' && req.query.sourceUri.trim()
          ? req.query.sourceUri.trim()
          : undefined;
      if (sourceUri && !parseSidelineUri(sourceUri)) {
        res.status(400).json({ fehler: 'Ungültige sourceUri.' });
        return;
      }

      const relationRaw =
        typeof req.query.relation === 'string' && req.query.relation.trim()
          ? req.query.relation.trim()
          : undefined;
      const relation =
        relationRaw && ERLAUBTE_RELATIONS.includes(relationRaw as EntityLinkRelation)
          ? (relationRaw as EntityLinkRelation)
          : undefined;

      const links = await repo.listeEntityLinks({
        scopeType: scopeCtx.scopeType,
        scopeId: scopeCtx.scopeId,
        sourceUri,
        relation,
      });

      const customized =
        sourceUri && relation
          ? await repo.hatEntityLinkHistorie({
              scopeType: scopeCtx.scopeType,
              scopeId: scopeCtx.scopeId,
              sourceUri,
              relation,
            })
          : links.length > 0;

      const includeResolved =
        req.query.includeResolved === '1' || req.query.includeResolved === 'true';

      if (!includeResolved || links.length === 0) {
        res.json({ links, customized, resolved: {}, timedOutPlugins: [] });
        return;
      }

      const resolveRequests = links.slice(0, MAX_RESOLVE_BATCH).map((lnk) => {
        const subjectMode = lnk.config.subjectMode;
        const subjectUserUuid =
          subjectMode === 'viewer'
            ? user.uuid
            : subjectMode === 'pin_creator'
              ? lnk.createdBy
              : subjectMode === 'member'
                ? lnk.config.subjectUserUuid ?? user.uuid
                : null;
        return {
          uri: lnk.targetUri,
          config: lnk.config,
          subjectMode,
          subjectUserUuid,
        };
      });

      const { entities: resolved, timedOutPlugins } = await pluginHost.loeseEntitiesAuf({
        requests: resolveRequests,
        user,
        activeScope: scopeCtx.activeScope,
        space: scopeCtx.space,
        effectiveRole: scopeCtx.effectiveRole,
        userTags: scopeCtx.userTags,
        memberSpaces: scopeCtx.memberSpaces,
        activePluginIds: scopeCtx.activePluginIds,
        timeoutMs: ENTITY_HOOK_TIMEOUT_MS,
      });

      res.json({ links, customized, resolved, timedOutPlugins });
    } catch (err) {
      next(err);
    }
  });

  // ---- POST /api/v3/entities/links ----
  router.post('/links', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const scopeParams = leseScopeAusParametern(
        user.uuid,
        body.scopeType,
        body.scopeId,
        body.spaceId
      );

      const relation = String(body.relation ?? '') as EntityLinkRelation;
      if (!ERLAUBTE_RELATIONS.includes(relation)) {
        res
          .status(400)
          .json({ fehler: 'Ungültige relation (erlaubt: attachment, pin, embed, reference).' });
        return;
      }

      const writeMode =
        scopeParams.scopeType === 'space' && relation === 'pin' ? 'admin' : 'member';
      const scopeCtx = await pruefeScopeKontext({
        userUuid: user.uuid,
        ...scopeParams,
        writeMode,
      });

      const sourceUri = typeof body.sourceUri === 'string' ? body.sourceUri.trim() : '';
      const targetUri = typeof body.targetUri === 'string' ? body.targetUri.trim() : '';
      if (!parseSidelineUri(sourceUri)) {
        res.status(400).json({ fehler: 'Ungültige sourceUri.' });
        return;
      }
      const parsedTarget = parseSidelineUri(targetUri);
      if (!parsedTarget) {
        res.status(400).json({ fehler: 'Ungültige targetUri.' });
        return;
      }

      const displayModeRaw = String(body.displayMode ?? 'card') as EntityDisplayMode;
      const displayMode: EntityDisplayMode = ERLAUBTE_DISPLAY_MODES.includes(displayModeRaw)
        ? displayModeRaw
        : 'card';

      const config: EntityLinkConfig =
        body.config && typeof body.config === 'object' && !Array.isArray(body.config)
          ? { ...(body.config as EntityLinkConfig) }
          : {};

      // Bezugskontext-Validierung für Presets (DSGVO-Schutz gegen Umgehung von allowedSubjectModes)
      if (parsedTarget.entityType === 'preset' || parsedTarget.entityType === 'widget') {
        const zielPlugin = await repo.findePlugin(parsedTarget.pluginSlug);
        const presetDef =
          parsedTarget.entityType === 'preset'
            ? (zielPlugin?.manifest.entities ?? []).find(
                (e) => e.kind === 'preset' && e.presetId === parsedTarget.id
              )
            : undefined;
        const erlaubteModi: readonly EntityPresetSubjectMode[] =
          presetDef?.allowedSubjectModes ??
          (scopeCtx.scopeType === 'space' ? ['space', 'viewer'] : ['viewer']);

        const gewaehlterModus: EntityPresetSubjectMode =
          config.subjectMode && ERLAUBTE_SUBJECT_MODES.includes(config.subjectMode)
            ? config.subjectMode
            : presetDef?.defaultSubjectMode ?? erlaubteModi[0] ?? 'viewer';

        if (!erlaubteModi.includes(gewaehlterModus)) {
          res.status(400).json({
            fehler: `Bezugskontext "${gewaehlterModus}" ist für dieses Preset nicht zulässig (erlaubt: ${erlaubteModi.join(', ')}).`,
          });
          return;
        }
        config.subjectMode = gewaehlterModus;

        if (gewaehlterModus === 'member') {
          if (scopeCtx.scopeType !== 'space') {
            res.status(400).json({
              fehler: 'Bezugskontext "member" ist nur innerhalb eines Spaces zulässig.',
            });
            return;
          }
          const targetUuid =
            typeof config.subjectUserUuid === 'string' ? config.subjectUserUuid.trim() : '';
          const mitglieder = await repo.listeSpaceMitglieder(scopeCtx.scopeId);
          const gefunden = mitglieder.find(
            (m) => m.status === 'ACTIVE' && m.userUuid === targetUuid
          );
          if (!gefunden) {
            res.status(400).json({
              fehler: 'Die ausgewählte Bezugsperson ist kein aktives Mitglied dieses Spaces.',
            });
            return;
          }
          config.subjectUserUuid = gefunden.userUuid;
          config.subjectUserLabel = gefunden.user.vollerName || gefunden.user.benutzername;
        } else if (gewaehlterModus === 'pin_creator') {
          config.subjectUserUuid = user.uuid;
          config.subjectUserLabel = user.vollerName || user.benutzername;
        } else {
          delete config.subjectUserUuid;
          delete config.subjectUserLabel;
        }
      }

      if (config.span !== undefined && config.span !== 'half' && config.span !== 'full') {
        config.span = 'half';
      }

      const link = await repo.erstelleEntityLink({
        scopeType: scopeCtx.scopeType,
        scopeId: scopeCtx.scopeId,
        sourceUri,
        targetUri,
        relation,
        displayMode,
        sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : undefined,
        config,
        originInstance:
          typeof body.originInstance === 'string' ? body.originInstance.trim() || null : null,
        createdBy: user.uuid,
      });

      res.status(201).json({ link });
    } catch (err) {
      next(err);
    }
  });

  // ---- PUT /api/v3/entities/links/reorder ----
  router.put('/links/reorder', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const scopeParams = leseScopeAusParametern(
        user.uuid,
        body.scopeType,
        body.scopeId,
        body.spaceId
      );
      const relation = String(body.relation ?? '') as EntityLinkRelation;
      if (!ERLAUBTE_RELATIONS.includes(relation)) {
        res.status(400).json({ fehler: 'Ungültige relation.' });
        return;
      }

      const writeMode =
        scopeParams.scopeType === 'space' && relation === 'pin' ? 'admin' : 'member';
      const scopeCtx = await pruefeScopeKontext({
        userUuid: user.uuid,
        ...scopeParams,
        writeMode,
      });

      const sourceUri = typeof body.sourceUri === 'string' ? body.sourceUri.trim() : '';
      if (!parseSidelineUri(sourceUri)) {
        res.status(400).json({ fehler: 'Ungültige sourceUri.' });
        return;
      }
      const orderedIds = Array.isArray(body.orderedIds)
        ? body.orderedIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
        : [];
      if (orderedIds.length === 0 || orderedIds.length > 200) {
        res.status(400).json({ fehler: 'orderedIds muss 1 bis 200 Einträge enthalten.' });
        return;
      }

      const links = await repo.sortiereEntityLinks({
        scopeType: scopeCtx.scopeType,
        scopeId: scopeCtx.scopeId,
        sourceUri,
        relation,
        orderedIds,
      });

      res.json({ links });
    } catch (err) {
      next(err);
    }
  });

  // ---- PATCH /api/v3/entities/links/:id ----
  router.patch('/links/:id', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const link = await repo.findeEntityLinkNachId(req.params.id);
      if (!link) {
        res.status(404).json({ fehler: 'Verknüpfung nicht gefunden.' });
        return;
      }

      const writeMode =
        link.scopeType === 'space' && link.relation === 'pin' ? 'admin' : 'member';
      await pruefeScopeKontext({
        userUuid: user.uuid,
        scopeType: link.scopeType,
        scopeId: link.scopeId,
        writeMode,
      });

      const body = (req.body ?? {}) as Record<string, unknown>;
      const patch: {
        displayMode?: EntityDisplayMode;
        sortOrder?: number;
        config?: EntityLinkConfig;
      } = {};

      if (
        typeof body.displayMode === 'string' &&
        ERLAUBTE_DISPLAY_MODES.includes(body.displayMode as EntityDisplayMode)
      ) {
        patch.displayMode = body.displayMode as EntityDisplayMode;
      }
      if (typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)) {
        patch.sortOrder = Math.trunc(body.sortOrder);
      }
      if (body.config && typeof body.config === 'object' && !Array.isArray(body.config)) {
        patch.config = body.config as EntityLinkConfig;
      }

      const aktualisiert = await repo.aktualisiereEntityLink(link.id, patch);
      res.json({ link: aktualisiert });
    } catch (err) {
      next(err);
    }
  });

  // ---- DELETE /api/v3/entities/links/:id ----
  router.delete('/links/:id', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const link = await repo.findeEntityLinkNachId(req.params.id);
      if (!link) {
        res.status(404).json({ fehler: 'Verknüpfung nicht gefunden.' });
        return;
      }

      const writeMode =
        link.scopeType === 'space' && link.relation === 'pin' ? 'admin' : 'member';
      await pruefeScopeKontext({
        userUuid: user.uuid,
        scopeType: link.scopeType,
        scopeId: link.scopeId,
        writeMode,
      });

      await repo.loescheEntityLink(link.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---- POST /api/v3/entities/data ----
  router.post('/data', auth, async (req, res, next) => {
    try {
      const user = req.coreAuth!.user;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const scopeParams = leseScopeAusParametern(
        user.uuid,
        body.scopeType,
        body.scopeId,
        body.spaceId
      );
      const scopeCtx = await pruefeScopeKontext({
        userUuid: user.uuid,
        ...scopeParams,
      });

      const uri = typeof body.uri === 'string' ? body.uri.trim() : '';
      const schema = typeof body.schema === 'string' ? body.schema.trim() : '';
      if (!uri || !schema) {
        res.status(400).json({ fehler: 'uri und schema sind erforderlich.' });
        return;
      }

      const exportiert = await pluginHost.exportiereEntityDaten({
        uri,
        schema,
        user,
        activeScope: scopeCtx.activeScope,
        space: scopeCtx.space,
        effectiveRole: scopeCtx.effectiveRole,
        userTags: scopeCtx.userTags,
        memberSpaces: scopeCtx.memberSpaces,
        activePluginIds: scopeCtx.activePluginIds,
        timeoutMs: ENTITY_HOOK_TIMEOUT_MS,
      });

      res.json(exportiert);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
