import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import zlib from 'node:zlib';
import {
  baueAppAnsichtPfad,
  ermittleEffektivenSidebarZustand,
  ermittlePluginSidebarHint,
  parseBrowserPfad,
  speichereSidebarZustand,
  type SidebarStorageLike,
} from '../../src/core/navigation.ts';
import { SIDELINE_SDK_VERSION, definiereBackendPlugin } from '../../src/sdk/plugin.ts';
import { erstelleCoreApp } from '../../src/server/app.ts';
import { bootstrapCoreInstance } from '../../src/server/bootstrap.ts';
import { loadCoreConfig } from '../../src/server/config.ts';
import { erstelleDatenbankClient, type CoreDatabaseClient } from '../../src/server/db/client.ts';
import {
  pruefeSichereArchivUrl,
  validierePluginManifestV3,
} from '../../src/server/runtime/archiveInstaller.ts';
import { hashPasswort } from '../../src/server/security.ts';

/** Erzeugt einen gültigen USTAR-`.tar.gz`-Buffer im Speicher für reproduzierbare Installer-Tests. */
function erstelleTarGz(dateien: Array<{ pfad: string; inhalt: string }>): Buffer {
  const bloecke: Buffer[] = [];
  for (const datei of dateien) {
    const daten = Buffer.from(datei.inhalt, 'utf8');
    const header = Buffer.alloc(512, 0);
    header.write(datei.pfad, 0, Math.min(100, Buffer.byteLength(datei.pfad)), 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(`${daten.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
    header.write('00000000000\0', 136, 12, 'ascii');
    header.write('        ', 148, 8, 'ascii');
    header[156] = 48; // '0' normale Datei
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');

    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += header[i];
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');

    bloecke.push(header, daten);
    const rest = daten.length % 512;
    if (rest > 0) bloecke.push(Buffer.alloc(512 - rest, 0));
  }
  bloecke.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(bloecke));
}

describe('MinimalArchiveInstaller (SDK 3.0), Notification-Channels & Space-Navigation', () => {
  let db: CoreDatabaseClient;
  let tempDir: string;
  let appBundle: ReturnType<typeof erstelleCoreApp>;

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sideline-v3-test-'));
    const config = loadCoreConfig({
      NODE_ENV: 'test',
      DATABASE_URL: '',
      PGLITE_DATA_DIR: 'memory://',
      PLUGIN_DATA_DIR: path.join(tempDir, 'plugins'),
      SESSION_SECRET: 'installer-test-secret-mindestens-32-zeichen',
    });
    db = await erstelleDatenbankClient(config);
    await bootstrapCoreInstance(db, config);
    appBundle = erstelleCoreApp({ db, config });
  });

  after(async () => {
    await db.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('lehnt SDK-v2.0-Manifeste, fehlende catalogCategory, >3 Sidebar-Gruppen und unsichere URLs (SSRF) strikt ab', () => {
    assert.throws(() =>
      validierePluginManifestV3({
        id: 'alt-plugin',
        name: 'Alt',
        version: '2.0.0',
        sdkVersion: '2.0',
        catalogCategory: 'tactics',
        permissions: [],
        navigation: { surface: 'app', scopes: ['space'] },
      })
    );

    assert.throws(() =>
      validierePluginManifestV3({
        id: 'ohne-kategorie',
        name: 'Ohne Kat',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        permissions: [],
        navigation: { surface: 'app', scopes: ['space'] },
      })
    );

    assert.throws(() =>
      validierePluginManifestV3({
        id: 'zu-viele-gruppen',
        name: 'Ueberladen',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        catalogCategory: 'tactics',
        permissions: [],
        navigation: {
          surface: 'app',
          scopes: ['space'],
          sidebarGroups: [
            { id: 'g1', label: '1', items: [] },
            { id: 'g2', label: '2', items: [] },
            { id: 'g3', label: '3', items: [] },
            { id: 'g4', label: '4', items: [] },
          ],
        },
      })
    );

    assert.throws(() => pruefeSichereArchivUrl('http://example.com/plugin.tar.gz'));
    assert.throws(() => pruefeSichereArchivUrl('https://127.0.0.1/plugin.tar.gz'));
    assert.throws(() => pruefeSichereArchivUrl('https://169.254.169.254/latest/meta-data'));
    assert.equal(
      pruefeSichereArchivUrl(
        'https://github.com/moritztw/SidelineOS-org-admin/releases/latest/download/org-admin.tar.gz'
      ).hostname,
      'github.com'
    );
  });

  it('installiert ein gültiges SDK-v3.0-.tar.gz-Archiv und blockiert Path-Traversal-Einträge', async () => {
    const manifest = {
      id: 'demo-theme',
      name: 'Demo Theme',
      kurzbeschreibung: 'Headless Theme-Pack',
      version: '3.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'core',
      icon: 'layers',
      permissions: ['theme:presets'],
      navigation: { surface: 'headless', scopes: ['global'] },
    };

    const tarGz = erstelleTarGz([
      { pfad: 'demo-theme/plugin.json', inhalt: JSON.stringify(manifest) },
      {
        pfad: 'demo-theme/dist/client.js',
        inhalt: 'export default { manifest: { id: "demo-theme" } };',
      },
      { pfad: '../../ausbruch.txt', inhalt: 'darf nicht geschrieben werden' },
    ]);

    const installiert = await appBundle.archiveInstaller.installiereAusBuffer({
      archiveBuffer: tarGz,
      autoEnable: true,
    });
    assert.equal(installiert.pluginId, 'demo-theme');
    assert.equal(installiert.version, '3.0.0');

    await assert.rejects(() => fs.access(path.join(tempDir, 'ausbruch.txt')));
  });

  it('verteilt Benachrichtigungen an In-App + externe notifications:channel-Plugins für Space-Mitglieder', async () => {
    const zugestellt: Array<{ channelId: string; empfaenger: number }> = [];
    const smtpMockPlugin = definiereBackendPlugin({
      manifest: {
        id: 'channel-smtp',
        name: 'SMTP Mock',
        kurzbeschreibung: 'E-Mail-Kanal',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'core',
        icon: 'mail',
        permissions: ['notifications:channel'],
        navigation: { surface: 'system', scopes: ['global'] },
      },
      notificationChannels: [{ id: 'email', label: 'E-Mail (SMTP)' }],
      async deliverNotification(event, ctx) {
        zugestellt.push({ channelId: ctx.channelId, empfaenger: event.recipients.length });
        return { delivered: event.recipients.length };
      },
    });

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: smtpMockPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: [],
    });
    await appBundle.pluginHost.registriereBackendPlugin(smtpMockPlugin, []);

    const space = await appBundle.repo.erstelleSpace({
      slug: 'sc-notify',
      name: 'SC Notify',
      kind: 'club',
    });
    const empfaenger = await appBundle.repo.erstelleBenutzer(
      { benutzername: 'empf1', vollerName: 'Empfänger Eins', email: 'e1@test.de' },
      hashPasswort('Geheim1234!')
    );
    await appBundle.repo.speichereSpaceMitgliedschaft({
      userUuid: empfaenger.uuid,
      spaceId: space.id,
      rolle: 'MEMBER',
    });

    const ergebnis = await appBundle.notificationService.dispatch({
      sourcePluginId: 'video',
      spaceId: space.id,
      payload: {
        eventType: 'video.uploaded',
        title: 'Neues Spielvideo',
        message: 'SC Notify vs. SV Test steht bereit.',
        linkPath: `/spaces/${space.id}/modules/video/library`,
      },
    });

    assert.equal(ergebnis.recipientCount, 1);
    assert.equal(ergebnis.notificationIds.length, 1);
    assert.equal(zugestellt.length, 1);
    assert.equal(zugestellt[0]?.channelId, 'email');
    assert.equal(zugestellt[0]?.empfaenger, 1);
  });

  it('parst und serialisiert alle Unified-Space- und Gast-Routen verlustfrei (Roundtrip)', () => {
    const pfade = [
      '/',
      '/spaces/new',
      '/spaces/sp-herren-1',
      '/spaces/sp-herren-1/members',
      '/spaces/sp-herren-1/settings',
      '/spaces/sp-herren-1/settings/modules',
      '/spaces/sp-herren-1/modules/video-analyse/playlists',
      '/spaces/sp-herren-1/modules/video-analyse/upload?eventUri=sideline%3A%2F%2Fcalendar%2Fevent%2Fevt-1',
      '/modules/video-analyse/playlists',
      '/modules/video-analyse/upload?eventId=evt-1',
      '/settings/account',
      '/settings/account/security',
      '/admin/system',
      '/admin/system/storage',
    ];

    for (const pfad of pfade) {
      const geparst = parseBrowserPfad(pfad);
      assert.equal(geparst.istBekannterAppPfad, true);
      assert.equal(baueAppAnsichtPfad(geparst.ansicht), pfad);
    }

    const invite = parseBrowserPfad('/invite/tok-123');
    assert.deepEqual(invite.routeModus, { art: 'invite', token: 'tok-123' });

    const share = parseBrowserPfad('/share/vid-999');
    assert.deepEqual(share.routeModus, { art: 'share', token: 'vid-999' });

    const guest = parseBrowserPfad('/guest/attendance/tok-abc12345/rsvp');
    assert.deepEqual(guest.routeModus, {
      art: 'guest',
      pluginId: 'attendance',
      token: 'tok-abc12345',
      subPath: 'rsvp',
    });
  });

  it('validiert optionale Sidebar-Layout-Hints (defaultSidebarCollapsed / layout) und persistiert den Zustand', () => {
    const okWide = validierePluginManifestV3({
      id: 'playbook-editor',
      name: 'Playbook Editor',
      kurzbeschreibung: 'Taktik-Editor',
      version: '3.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'creation',
      icon: 'book-open',
      permissions: [],
      navigation: {
        surface: 'app',
        scopes: ['space'],
        section: 'creation',
        layout: 'wide',
        defaultSidebarCollapsed: true,
      },
    });
    assert.equal(okWide.navigation.layout, 'wide');
    assert.equal(okWide.navigation.defaultSidebarCollapsed, true);
    assert.equal(okWide.navigation.section, 'creation');

    assert.throws(() =>
      validierePluginManifestV3({
        id: 'bad-layout',
        name: 'Bad Layout',
        version: '3.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        catalogCategory: 'creation',
        permissions: [],
        navigation: {
          surface: 'app',
          scopes: ['space'],
          layout: 'ultra-wide' as 'wide',
        },
      })
    );

    assert.equal(ermittlePluginSidebarHint({ layout: 'wide' }), true);
    assert.equal(
      ermittlePluginSidebarHint({ layout: 'wide', defaultSidebarCollapsed: false }),
      false
    );
    assert.equal(ermittlePluginSidebarHint({ defaultSidebarCollapsed: true }), true);
    assert.equal(ermittlePluginSidebarHint({}), false);

    const daten = new Map<string, string>();
    const storage: SidebarStorageLike = {
      getItem: (k) => daten.get(k) ?? null,
      setItem: (k, v) => {
        daten.set(k, v);
      },
    };

    assert.equal(
      ermittleEffektivenSidebarZustand({ pluginId: null, pluginDefaultCollapsed: false, storage }),
      false
    );
    speichereSidebarZustand({
      eingeklappt: true,
      pluginId: null,
      pluginDefaultCollapsed: false,
      storage,
    });
    assert.equal(
      ermittleEffektivenSidebarZustand({ pluginId: null, pluginDefaultCollapsed: false, storage }),
      true
    );

    assert.equal(
      ermittleEffektivenSidebarZustand({
        pluginId: 'playbook-editor',
        pluginDefaultCollapsed: true,
        storage,
      }),
      true
    );
    speichereSidebarZustand({
      eingeklappt: false,
      pluginId: 'playbook-editor',
      pluginDefaultCollapsed: true,
      storage,
    });
    assert.equal(
      ermittleEffektivenSidebarZustand({
        pluginId: 'playbook-editor',
        pluginDefaultCollapsed: true,
        storage,
      }),
      false
    );
    assert.equal(
      ermittleEffektivenSidebarZustand({ pluginId: null, pluginDefaultCollapsed: false, storage }),
      true
    );
  });

  it('lädt und entlädt Backend-Plugins live bei coreAdmin.plugins.setEnabledGlobally nach Erstinstallation', async () => {
    const sysadmin = await appBundle.repo.erstelleBenutzer(
      {
        benutzername: 'dev_tools_admin',
        vollerName: 'Dev Tools Admin',
        email: 'dev-tools-admin@test.de',
        istSysadmin: true,
      },
      hashPasswort('Geheim1234!')
    );

    const targetManifest = {
      id: 'fresh-attendance',
      name: 'Fresh Attendance',
      kurzbeschreibung: 'Erstinstallation Test',
      version: '1.0.0',
      sdkVersion: SIDELINE_SDK_VERSION,
      minCoreVersion: '0.3.0',
      catalogCategory: 'organisation',
      icon: 'clipboard-check',
      permissions: ['db:plugin-schema'],
      navigation: {
        surface: 'app',
        scopes: ['user', 'space'],
        section: 'organisation',
      },
    };

    const serverJs = `
      export const backendPlugin = {
        manifest: ${JSON.stringify(targetManifest)},
        async handleRequest(req) {
          return { status: 200, body: { ok: true, path: req.path } };
        }
      };
    `;

    const archive = erstelleTarGz([
      { pfad: 'plugin.json', inhalt: JSON.stringify(targetManifest) },
      { pfad: 'dist/server.js', inhalt: serverJs },
    ]);

    let installResult: { pluginId: string; version: string } | null = null;
    const installerPlugin = definiereBackendPlugin({
      manifest: {
        id: 'dev-git-tools-test',
        name: 'Dev Git Tools Test',
        kurzbeschreibung: 'Testet coreAdmin.plugins.setEnabledGlobally',
        version: '1.0.0',
        sdkVersion: SIDELINE_SDK_VERSION,
        minCoreVersion: '0.3.0',
        catalogCategory: 'dev',
        icon: 'git-branch',
        permissions: ['core:plugins-manage'],
        navigation: { surface: 'system', scopes: ['global'] },
      },
      async handleRequest(req, ctx) {
        if (req.path === '/install-and-enable') {
          installResult = await ctx.coreAdmin!.plugins!.installArchiveBuffer(archive, 'git:test');
          const ok = await ctx.coreAdmin!.plugins!.setEnabledGlobally('fresh-attendance', true);
          return { status: 200, body: { ok, installResult } };
        }
        if (req.path === '/disable') {
          const ok = await ctx.coreAdmin!.plugins!.setEnabledGlobally('fresh-attendance', false);
          return { status: 200, body: { ok } };
        }
        return { status: 404, body: { fehler: 'unknown' } };
      },
    });

    await appBundle.repo.speichereInstalliertesPlugin({
      manifest: installerPlugin.manifest,
      enabledGlobally: true,
      approvedCapabilities: ['core:plugins-manage'],
    });
    await appBundle.pluginHost.registriereBackendPlugin(installerPlugin, ['core:plugins-manage']);

    const installerCtx = appBundle.pluginHost.erstelleKontext({
      plugin: installerPlugin,
      approvedCapabilities: ['core:plugins-manage'],
      user: sysadmin,
      activeScope: { type: 'user', id: sysadmin.uuid },
      space: null,
      effectiveRole: null,
    });

    // Erstinstallation + sofortiges Aktivieren über coreAdmin.plugins
    const enableRes = await installerPlugin.handleRequest!(
      {
        scope: 'user',
        method: 'POST',
        path: '/install-and-enable',
        params: {},
        query: {},
        body: {},
      },
      installerCtx
    );
    assert.equal(enableRes.status, 200);
    assert.equal(
      (enableRes.body as { installResult?: { pluginId: string } })?.installResult?.pluginId,
      'fresh-attendance'
    );

    // Backend-Handler muss sofort geladen sein (kein HTTP 501!)
    const geladen = appBundle.pluginHost.holePlugin('fresh-attendance');
    assert.ok(geladen?.handleRequest);
    const targetCtx = appBundle.pluginHost.erstelleKontext({
      plugin: geladen,
      approvedCapabilities: [],
      user: sysadmin,
      activeScope: { type: 'user', id: sysadmin.uuid },
      space: null,
      effectiveRole: null,
    });
    const pingRes = await geladen.handleRequest(
      { scope: 'user', method: 'GET', path: '/ping', params: {}, query: {}, body: {} },
      targetCtx
    );
    assert.equal(pingRes.status, 200);
    assert.deepEqual(pingRes.body, { ok: true, path: '/ping' });

    // Deaktivieren über coreAdmin.plugins entlädt das Backend wieder sofort
    const disableRes = await installerPlugin.handleRequest!(
      {
        scope: 'user',
        method: 'POST',
        path: '/disable',
        params: {},
        query: {},
        body: {},
      },
      installerCtx
    );
    assert.equal(disableRes.status, 200);
    assert.equal(appBundle.pluginHost.holePlugin('fresh-attendance'), undefined);
  });
});
