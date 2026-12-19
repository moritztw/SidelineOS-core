import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import {
  SIDELINE_SDK_VERSION,
  baueHomeSourceUri,
  definiereBackendPlugin,
  formatSidelineUri,
  parseSidelineUri,
  type PluginManifest,
} from '../../src/sdk/plugin.ts';
import { erstelleCoreApp } from '../../src/server/app.ts';
import { bootstrapCoreInstance } from '../../src/server/bootstrap.ts';
import { loadCoreConfig } from '../../src/server/config.ts';
import { erstelleDatenbankClient, type CoreDatabaseClient } from '../../src/server/db/client.ts';
import { validierePluginManifestV3 } from '../../src/server/runtime/archiveInstaller.ts';
import { hashPasswort } from '../../src/server/security.ts';

function erstelleBasisManifest(overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
    id: 'playbook-demo',
    name: 'Playbook Demo',
    kurzbeschreibung: 'Test-Plugin für Entity- & Embed-System.',
    version: '1.0.0',
    sdkVersion: SIDELINE_SDK_VERSION,
    minCoreVersion: '0.3.0',
    catalogCategory: 'tactics',
    icon: 'book-open',
    permissions: ['db:plugin-schema', 'ui:entity-embed', 'ui:entity-slot', 'entities:data-export'],
    navigation: {
      surface: 'app',
      scopes: ['user', 'space'],
      section: 'tactics',
    },
    ...overrides,
  };
}

describe('Phase 1: 2-Säulen Entity-, Preset- & Embed-System', () => {
  let db: CoreDatabaseClient;
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let appBundle: ReturnType<typeof erstelleCoreApp>;
  let adminToken = '';
  let adminUuid = '';
  let memberToken = '';
  let memberUuid = '';
  let guestToken = '';
  let spaceId = '';

  before(async () => {
    const config = loadCoreConfig({
      NODE_ENV: 'test',
      DATABASE_URL: '',
      PGLITE_DATA_DIR: 'memory://',
      SESSION_SECRET: 'entity-embed-system-test-secret-32-zeichen',
    });
    db = await erstelleDatenbankClient(config);
    await bootstrapCoreInstance(db, config);
    appBundle = erstelleCoreApp({ db, config });

    const admin = await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'entity_admin',
        vollerName: 'Coach Admin',
        email: 'entity-admin@test.de',
        istSysadmin: true,
      },
      hashPasswort('Geheim1234!')
    );
    adminUuid = admin.uuid;

    const member = await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'entity_member',
        vollerName: 'Spieler Max',
        email: 'entity-member@test.de',
      },
      hashPasswort('Geheim1234!')
    );
    memberUuid = member.uuid;

    const guest = await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'entity_guest',
        vollerName: 'Gast Lisa',
        email: 'entity-guest@test.de',
      },
      hashPasswort('Geheim1234!')
    );

    const space = await appBundle.repo.erstelleSpace({
      slug: 'entity-test-team',
      name: 'Entity Test Team',
      kind: 'team',
      createdBy: adminUuid,
    });
    spaceId = space.id;

    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: adminUuid,
      spaceId,
      rolle: 'SPACE_ADMIN',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: memberUuid,
      spaceId,
      rolle: 'MEMBER',
    });
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: guest.uuid,
      spaceId,
      rolle: 'GUEST',
    });

    // Test-Plugin 1: Playbook mit item + Presets (u.a. privates 'viewer'-only Preset) + Dataset-Export
    const playbookManifest = erstelleBasisManifest({
      id: 'playbook-demo',
      name: 'Playbook Demo',
      entities: [
        {
          type: 'play',
          kind: 'item',
          label: 'Play',
          pluralLabel: 'Plays',
          modes: ['chip', 'card', 'embed', 'stage'],
          scopes: ['user', 'space'],
          supportsLiveSync: true,
          dataSchemas: ['sideline.play-dataset.v1'],
          quickCreate: { label: 'Neues Play', routeSegment: 'plays/new' },
        },
        {
          type: 'preset',
          presetId: 'last-viewed-play',
          kind: 'preset',
          label: 'Zuletzt angesehenes Play',
          modes: ['card'],
          scopes: ['user', 'space'],
          allowedSubjectModes: ['viewer'],
          defaultSubjectMode: 'viewer',
        },
        {
          type: 'preset',
          presetId: 'latest-edited-play',
          kind: 'preset',
          label: 'Zuletzt bearbeitetes Play',
          modes: ['card', 'embed'],
          scopes: ['user', 'space'],
          defaultPinned: true,
          allowedSubjectModes: ['space', 'viewer', 'pin_creator', 'member'],
          defaultSubjectMode: 'space',
        },
      ],
    });

    const playbookBackend = definiereBackendPlugin({
      manifest: playbookManifest,
      async listPickableEntities({ query, entityType }) {
        const items = [
          {
            uri: 'sideline://playbook-demo/play/play-1',
            pluginId: 'playbook-demo',
            entityType: 'play',
            id: 'play-1',
            kind: 'item' as const,
            title: 'Trips Right Flood',
            subtitle: 'Offense · 3x1',
            thumbnailUrl: 'javascript:alert(1)', // muss vom Core verworfen werden!
          },
          {
            uri: 'sideline://playbook-demo/play/play-2',
            pluginId: 'playbook-demo',
            entityType: 'play',
            id: 'play-2',
            kind: 'item' as const,
            title: 'Cover 3 Buzz',
            subtitle: 'Defense · Zone',
            thumbnailUrl: 'https://cdn.sidelineos.test/thumb-2.png',
          },
        ];
        return items.filter(
          (i) =>
            (!entityType || i.entityType === entityType) &&
            (!query || i.title.toLowerCase().includes(query.toLowerCase()))
        );
      },
      async resolveEntities({ requests }, ctx) {
        return requests.map((r) => {
          if (r.entityType === 'play' && r.id === 'secret-play') {
            return {
              uri: r.uri,
              pluginId: 'playbook-demo',
              entityType: 'play',
              id: r.id,
              kind: 'item' as const,
              accessible: false,
              title: 'Geschützter Inhalt',
              unavailableReason: 'FORBIDDEN' as const,
            };
          }
          if (r.entityType === 'preset') {
            return {
              uri: r.uri,
              pluginId: 'playbook-demo',
              entityType: 'preset',
              id: r.id,
              kind: 'preset' as const,
              accessible: true,
              title: `Preset ${r.id}`,
              subtitle: `mode=${r.subjectMode ?? 'none'} subject=${r.subjectUserUuid ?? 'null'} viewer=${ctx.user.uuid}`,
              summaryFields: [{ label: 'Bezug', value: r.subjectMode ?? 'standard' }],
            };
          }
          return {
            uri: r.uri,
            pluginId: 'playbook-demo',
            entityType: r.entityType,
            id: r.id,
            kind: 'item' as const,
            accessible: true,
            title: r.id === 'play-1' ? 'Trips Right Flood' : 'Cover 3 Buzz',
            thumbnailUrl: r.id === 'play-1' ? 'javascript:evil()' : '/api/v3/public/thumb.png',
            summaryFields: [{ label: 'Formation', value: 'Trips Right' }],
          };
        });
      },
      async exportEntityData({ uri, schema }) {
        return {
          schema,
          sourceUri: uri,
          rows: [{ down: 1, yards: 12, result: 'complete' }],
        };
      },
    });

    // Test-Plugin 2: Legacy HomeWidget-Plugin (ohne entities[], beweist 100 % Rückwärtskompatibilität)
    const legacyManifest = erstelleBasisManifest({
      id: 'legacy-calendar',
      name: 'Legacy Kalender',
      permissions: ['db:plugin-schema', 'ui:home-widget'],
      widgets: [
        {
          id: 'upcoming-events',
          title: 'Nächste Termine',
          description: 'Deine anstehenden Termine.',
          scopes: ['user', 'space'],
          size: 'md',
        },
      ],
    });

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: playbookManifest,
      enabledGlobally: true,
    });
    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: legacyManifest,
      enabledGlobally: true,
    });
    await appBundle.pluginHost.registriereBackendPlugin(playbookBackend);

    await appBundle.repo.setzeScopeModulAktiv('space', spaceId, 'playbook-demo', true);
    await appBundle.repo.setzeScopeModulAktiv('space', spaceId, 'legacy-calendar', true);
    await appBundle.repo.setzeScopeModulAktiv('user', adminUuid, 'playbook-demo', true);
    await appBundle.repo.setzeScopeModulAktiv('user', adminUuid, 'legacy-calendar', true);
    await appBundle.repo.setzeScopeModulAktiv('user', memberUuid, 'playbook-demo', true);

    const server = http.createServer(appBundle.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Server-Port fehlt.');
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));

    const loginAls = async (kennung: string) => {
      const r = (await fetch(`${baseUrl}/api/v3/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kennung, passwort: 'Geheim1234!' }),
      }).then((res) => res.json())) as { token: string };
      return r.token;
    };
    adminToken = await loginAls('entity_admin');
    memberToken = await loginAls('entity_member');
    guestToken = await loginAls('entity_guest');
  });

  after(async () => {
    await closeServer();
    await db.close();
  });

  it('validiert manifest.entities[], entitySlots[].region und föderierte sideline://@host-URIs strikt', () => {
    const okManifest = erstelleBasisManifest({
      entitySlots: [
        {
          id: 'rsvp',
          targetEntityType: 'event',
          label: 'Rückmeldung',
          region: 'sidebar',
        },
      ],
      entities: [
        {
          type: 'play',
          kind: 'item',
          label: 'Play',
          modes: ['chip', 'card', 'stage'],
          allowedSubjectModes: undefined,
        },
        {
          type: 'preset',
          presetId: 'last-play',
          kind: 'preset',
          label: 'Letztes Play',
          allowedSubjectModes: ['viewer', 'space'],
          defaultSubjectMode: 'viewer',
        },
      ],
    });
    assert.equal(validierePluginManifestV3(okManifest).entities?.length, 2);

    // Preset ohne presetId wird abgelehnt
    assert.throws(
      () =>
        validierePluginManifestV3(
          erstelleBasisManifest({
            entities: [{ type: 'preset', kind: 'preset', label: 'Fehlerhaft' }],
          })
        ),
      /presetId/
    );

    // Ungültige region im entitySlot wird abgelehnt
    assert.throws(
      () =>
        validierePluginManifestV3(
          erstelleBasisManifest({
            entitySlots: [
              {
                id: 'bad',
                targetEntityType: 'event',
                label: 'Bad',
                region: 'invalid-region' as never,
              },
            ],
          })
        ),
      /region/
    );

    // Ungültiger defaultSubjectMode außerhalb allowedSubjectModes wird abgelehnt
    assert.throws(
      () =>
        validierePluginManifestV3(
          erstelleBasisManifest({
            entities: [
              {
                type: 'preset',
                presetId: 'hist',
                kind: 'preset',
                label: 'Historie',
                allowedSubjectModes: ['viewer'],
                defaultSubjectMode: 'space',
              },
            ],
          })
        ),
      /defaultSubjectMode/
    );

    // Föderierte sideline://@host-URI + Home-Source-URI
    const fedUri = formatSidelineUri({
      originInstance: 'camp.team-a.de',
      pluginSlug: 'playbook',
      entityType: 'play',
      id: 'pl-42',
    });
    assert.equal(fedUri, 'sideline://@camp.team-a.de/playbook/play/pl-42');
    const parsedFed = parseSidelineUri(fedUri);
    assert.deepEqual(parsedFed, {
      raw: fedUri,
      originInstance: 'camp.team-a.de',
      pluginSlug: 'playbook',
      entityType: 'play',
      id: 'pl-42',
    });
    assert.equal(baueHomeSourceUri('user', 'u-1'), 'sideline://core/user-home/u-1');
    assert.equal(baueHomeSourceUri('space', 's-1'), 'sideline://core/space-home/s-1');
  });

  it('GET /api/v3/entities/types liefert Manifest-Entities, synthetische Legacy-Widgets & Space-Mitglieder für Admins', async () => {
    const adminRes = (await fetch(
      `${baseUrl}/api/v3/entities/types?scopeType=space&spaceId=${encodeURIComponent(spaceId)}`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    ).then((r) => r.json())) as {
      types: Array<{ pluginId: string; presetUri?: string; isLegacyWidget?: boolean }>;
      spaceMembers: Array<{ uuid: string }>;
    };

    assert.ok(adminRes.types.some((t) => t.pluginId === 'playbook-demo' && t.presetUri === 'sideline://playbook-demo/preset/last-viewed-play'));
    assert.ok(adminRes.types.some((t) => t.pluginId === 'legacy-calendar' && t.isLegacyWidget && t.presetUri === 'sideline://legacy-calendar/widget/upcoming-events'));
    assert.ok(adminRes.spaceMembers.length >= 2);

    // Reguläres Mitglied erhält keine Admin-Mitgliederliste für fremde Pins
    const memberRes = (await fetch(
      `${baseUrl}/api/v3/entities/types?scopeType=space&spaceId=${encodeURIComponent(spaceId)}`,
      { headers: { Authorization: `Bearer ${memberToken}` } }
    ).then((r) => r.json())) as { spaceMembers: Array<{ uuid: string }> };
    assert.equal(memberRes.spaceMembers.length, 0);
  });

  it('GET /api/v3/entities/pick & POST /api/v3/entities/resolve sanitisieren Thumbnail-URLs und lösen Bezugskontext korrekt auf', async () => {
    const pickRes = (await fetch(
      `${baseUrl}/api/v3/entities/pick?scopeType=space&spaceId=${encodeURIComponent(spaceId)}&q=`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    ).then((r) => r.json())) as {
      items: Array<{ uri: string; thumbnailUrl?: string }>;
    };

    const play1 = pickRes.items.find((i) => i.uri === 'sideline://playbook-demo/play/play-1');
    const play2 = pickRes.items.find((i) => i.uri === 'sideline://playbook-demo/play/play-2');
    assert.ok(play1);
    assert.equal(play1.thumbnailUrl, undefined, 'javascript:-Thumbnail muss verworfen werden');
    assert.equal(play2?.thumbnailUrl, 'https://cdn.sidelineos.test/thumb-2.png');

    const resolveRes = (await fetch(`${baseUrl}/api/v3/entities/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        scopeType: 'space',
        spaceId,
        items: [
          { uri: 'sideline://playbook-demo/play/play-1' },
          { uri: 'sideline://playbook-demo/play/secret-play' },
          {
            uri: 'sideline://playbook-demo/preset/latest-edited-play',
            subjectMode: 'member',
            subjectUserUuid: memberUuid,
          },
          { uri: 'sideline://legacy-calendar/widget/upcoming-events' },
        ],
      }),
    }).then((r) => r.json())) as {
      entities: Record<
        string,
        { accessible: boolean; unavailableReason?: string; subtitle?: string; thumbnailUrl?: string; title: string }
      >;
    };

    assert.equal(resolveRes.entities['sideline://playbook-demo/play/play-1'].accessible, true);
    assert.equal(resolveRes.entities['sideline://playbook-demo/play/play-1'].thumbnailUrl, undefined);
    assert.equal(resolveRes.entities['sideline://playbook-demo/play/secret-play'].accessible, false);
    assert.equal(resolveRes.entities['sideline://playbook-demo/play/secret-play'].unavailableReason, 'FORBIDDEN');
    assert.match(
      resolveRes.entities['sideline://playbook-demo/preset/latest-edited-play'].subtitle ?? '',
      new RegExp(`mode=member subject=${memberUuid}`)
    );
    assert.equal(resolveRes.entities['sideline://legacy-calendar/widget/upcoming-events'].title, 'Nächste Termine');
  });

  it('erzwingt RBAC, Datenschutz bei allowedSubjectModes, Reorder, Soft-Delete, customized-Flag sowie ARCHIVED/LOCKED', async () => {
    const spaceHomeUri = baueHomeSourceUri('space', spaceId);
    const adminUserHomeUri = baueHomeSourceUri('user', adminUuid);

    // 1. Anfangszustand: customized === false
    const initial = (await fetch(
      `${baseUrl}/api/v3/entities/links?scopeType=space&spaceId=${encodeURIComponent(spaceId)}&sourceUri=${encodeURIComponent(spaceHomeUri)}&relation=pin`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    ).then((r) => r.json())) as { links: unknown[]; customized: boolean };
    assert.equal(initial.customized, false);

    // 2. MEMBER darf keine Space-Pins anlegen (403)
    const memberPinAttempt = await fetch(`${baseUrl}/api/v3/entities/links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({
        scopeType: 'space',
        scopeId: spaceId,
        sourceUri: spaceHomeUri,
        targetUri: 'sideline://playbook-demo/preset/latest-edited-play',
        relation: 'pin',
      }),
    });
    assert.equal(memberPinAttempt.status, 403);

    // 3. GUEST darf keine Anhänge erstellen (403)
    const guestAttachAttempt = await fetch(`${baseUrl}/api/v3/entities/links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guestToken}`,
      },
      body: JSON.stringify({
        scopeType: 'space',
        scopeId: spaceId,
        sourceUri: 'sideline://calendar/event/evt-1',
        targetUri: 'sideline://playbook-demo/play/play-1',
        relation: 'attachment',
      }),
    });
    assert.equal(guestAttachAttempt.status, 403);

    // 4. Cross-User-Schutz: Member darf keinen Pin in fremdem Mein Bereich anlegen (403)
    const crossUserAttempt = await fetch(`${baseUrl}/api/v3/entities/links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({
        scopeType: 'user',
        scopeId: adminUuid,
        sourceUri: adminUserHomeUri,
        targetUri: 'sideline://playbook-demo/preset/last-viewed-play',
        relation: 'pin',
      }),
    });
    assert.equal(crossUserAttempt.status, 403);

    // 5. Datenschutz: Admin darf bei 'viewer'-only Preset KEIN subjectMode='member' erzwingen (400)
    const forbiddenSubjectMode = await fetch(`${baseUrl}/api/v3/entities/links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        scopeType: 'space',
        scopeId: spaceId,
        sourceUri: spaceHomeUri,
        targetUri: 'sideline://playbook-demo/preset/last-viewed-play',
        relation: 'pin',
        config: { subjectMode: 'member', subjectUserUuid: memberUuid },
      }),
    });
    assert.equal(forbiddenSubjectMode.status, 400);

    // 6. Admin erstellt 2 gültige Space-Pins (inkl. subjectMode='member')
    const pin1Res = await fetch(`${baseUrl}/api/v3/entities/links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        scopeType: 'space',
        scopeId: spaceId,
        sourceUri: spaceHomeUri,
        targetUri: 'sideline://playbook-demo/preset/latest-edited-play',
        relation: 'pin',
        config: { subjectMode: 'member', subjectUserUuid: memberUuid, span: 'half' },
      }),
    });
    assert.equal(pin1Res.status, 201);
    const { link: pin1 } = (await pin1Res.json()) as { link: { id: string; config: { subjectUserLabel?: string } } };
    assert.equal(pin1.config.subjectUserLabel, 'Spieler Max');

    const pin2Res = await fetch(`${baseUrl}/api/v3/entities/links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        scopeType: 'space',
        scopeId: spaceId,
        sourceUri: spaceHomeUri,
        targetUri: 'sideline://playbook-demo/play/play-1',
        relation: 'pin',
        config: { span: 'full' },
      }),
    });
    assert.equal(pin2Res.status, 201);
    const { link: pin2 } = (await pin2Res.json()) as { link: { id: string } };

    // 7. Reorder tauscht Reihenfolge
    const reorderRes = (await fetch(`${baseUrl}/api/v3/entities/links/reorder`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        scopeType: 'space',
        scopeId: spaceId,
        sourceUri: spaceHomeUri,
        relation: 'pin',
        orderedIds: [pin2.id, pin1.id],
      }),
    }).then((r) => r.json())) as { links: Array<{ id: string }> };
    assert.deepEqual(
      reorderRes.links.map((l) => l.id),
      [pin2.id, pin1.id]
    );

    // 8. Soft-Delete beider Pins -> Liste leer, aber customized bleibt true!
    await fetch(`${baseUrl}/api/v3/entities/links/${encodeURIComponent(pin1.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    await fetch(`${baseUrl}/api/v3/entities/links/${encodeURIComponent(pin2.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const afterDelete = (await fetch(
      `${baseUrl}/api/v3/entities/links?scopeType=space&spaceId=${encodeURIComponent(spaceId)}&sourceUri=${encodeURIComponent(spaceHomeUri)}&relation=pin`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    ).then((r) => r.json())) as { links: unknown[]; customized: boolean };
    assert.equal(afterDelete.links.length, 0);
    assert.equal(afterDelete.customized, true);

    // 9. LOCKED (423) & ARCHIVED (409) blockieren Schreibzugriffe
    await appBundle.repo.sperreSpaceFuerCheckout(spaceId, { ownerNode: 'camp-node-1' });
    const lockedRes = await fetch(`${baseUrl}/api/v3/entities/links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        scopeType: 'space',
        scopeId: spaceId,
        sourceUri: spaceHomeUri,
        targetUri: 'sideline://playbook-demo/play/play-1',
        relation: 'pin',
      }),
    });
    assert.equal(lockedRes.status, 423);

    await appBundle.repo.entsperreSpaceCheckout(spaceId, { force: true });
    await appBundle.repo.setzeSpaceStatus(spaceId, 'ARCHIVED');
    const archivedRes = await fetch(`${baseUrl}/api/v3/entities/links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        scopeType: 'space',
        scopeId: spaceId,
        sourceUri: spaceHomeUri,
        targetUri: 'sideline://playbook-demo/play/play-1',
        relation: 'pin',
      }),
    });
    assert.equal(archivedRes.status, 409);

    // Zurück auf ACTIVE für nachfolgende Tests
    await appBundle.repo.setzeSpaceStatus(spaceId, 'ACTIVE');
  });

  it('POST /api/v3/entities/data exportiert typisierte Datensätze und blockiert nicht deklarierte Schemas', async () => {
    const okRes = await fetch(`${baseUrl}/api/v3/entities/data`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({
        scopeType: 'space',
        spaceId,
        uri: 'sideline://playbook-demo/play/play-1',
        schema: 'sideline.play-dataset.v1',
      }),
    });
    assert.equal(okRes.status, 200);
    const body = (await okRes.json()) as { data: { rows: Array<{ yards: number }> } };
    assert.equal(body.data.rows[0].yards, 12);

    const badSchema = await fetch(`${baseUrl}/api/v3/entities/data`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({
        scopeType: 'space',
        spaceId,
        uri: 'sideline://playbook-demo/play/play-1',
        schema: 'sideline.unregistered.v9',
      }),
    });
    assert.equal(badSchema.status, 400);
  });
});
