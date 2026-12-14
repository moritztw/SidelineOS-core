import crypto from 'node:crypto';
import type {
  NotificationDispatchErgebnis,
  NotificationPayload,
  PluginBackendKontext,
  PluginCoreAdminScope,
  PluginCoreStorageDriversScope,
  PluginDbScope,
  PluginNotificationChannelInfo,
  PluginPermission,
  PluginSelfServiceStorageScope,
  PluginThemePreset,
  PrivilegiertePluginPermission,
  SidelineBackendPlugin,
} from '../../sdk/plugin.ts';
import type {
  ActiveScope,
  BenutzerKonto,
  ClubKontext,
  ClubRolle,
  PluginId,
  TeamKontext,
  TeamRolle,
} from '../../shared/types.ts';
import {
  erstellePluginDbScope,
  fuehrePluginMigrationAus,
  type CoreDatabaseClient,
} from '../db/client.ts';
import { hashEinladungsToken, type CoreRepository } from '../db/coreRepository.ts';
import type { StorageBroker } from '../gateway/storageBroker.ts';
import type { MinimalArchiveInstaller } from '../runtime/archiveInstaller.ts';
import { hashPasswort } from '../security.ts';

export interface NotificationDispatcherBridge {
  dispatch(params: {
    sourcePluginId: string;
    clubId?: string;
    teamId?: string;
    payload: NotificationPayload;
  }): Promise<NotificationDispatchErgebnis>;
  listeKanaele(kontext?: { clubId?: string; teamId?: string }): Promise<PluginNotificationChannelInfo[]>;
}

export const THEME_PRESETS_HOOK_TIMEOUT_MS = 1500;

function erstelleStatusFehler(status: number, message: string): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

/**
 * Verwaltet registrierte Plugin-Backends (SDK v2.0) und erzwingt isolierte DB-, Storage-,
 * Notification- und privilegierte Core-Admin-Scopes (ohne direkten SQL-Zugriff auf `core.*`).
 */
export class PluginBackendHost {
  private readonly plugins = new Map<PluginId, SidelineBackendPlugin>();
  private notificationBridge?: NotificationDispatcherBridge;
  private archiveInstaller?: MinimalArchiveInstaller;

  constructor(
    private readonly db: CoreDatabaseClient,
    private readonly repo: CoreRepository,
    private readonly storageBroker: StorageBroker
  ) {}

  setzeNotificationBridge(bridge: NotificationDispatcherBridge): void {
    this.notificationBridge = bridge;
  }

  setzeArchiveInstaller(installer: MinimalArchiveInstaller): void {
    this.archiveInstaller = installer;
  }

  private erstelleStorageDriversScope(): PluginCoreStorageDriversScope {
    return {
      listDrivers: () => this.storageBroker.listeDriver(),
      getDriver: (driverId) => this.storageBroker.holeDriver(driverId),
      listAllNodes: () => this.storageBroker.listeAlleDriverNodes(),
    };
  }

  async registriereBackendPlugin(
    plugin: SidelineBackendPlugin,
    approvedCapabilities: PrivilegiertePluginPermission[] = []
  ): Promise<void> {
    const id = plugin.manifest.id;
    // Vorherige Provider-/Driver-Registrierungen dieses Plugins bereinigen (wichtig bei Capability-Entzug)
    this.storageBroker.entferneProviderFuerPlugin(id);
    this.storageBroker.entferneDriverFuerPlugin(id);

    if (plugin.migrations && plugin.migrations.length > 0) {
      for (const migration of plugin.migrations) {
        await fuehrePluginMigrationAus(this.db, id, migration.name, migration.sql);
      }
    }
    this.plugins.set(id, plugin);

    if (
      plugin.storageProvider &&
      plugin.manifest.permissions.includes('storage:provider') &&
      approvedCapabilities.includes('storage:provider')
    ) {
      if (typeof plugin.storageProvider.attachStorageDrivers === 'function') {
        plugin.storageProvider.attachStorageDrivers(
          this.erstelleStorageDriversScope(),
          this.erstelleDbScope(id)
        );
      }
      this.storageBroker.registriereProvider(id, plugin.storageProvider);
    }

    if (
      plugin.storageDriver &&
      plugin.manifest.permissions.includes('storage:driver') &&
      approvedCapabilities.includes('storage:driver')
    ) {
      this.storageBroker.registriereDriver(id, plugin.storageDriver);
    }
  }

  entferneBackendPlugin(pluginId: PluginId): boolean {
    this.storageBroker.entferneProviderFuerPlugin(pluginId);
    this.storageBroker.entferneDriverFuerPlugin(pluginId);
    return this.plugins.delete(pluginId);
  }

  holePlugin(pluginId: PluginId): SidelineBackendPlugin | undefined {
    return this.plugins.get(pluginId);
  }

  listeRegistrierteIds(): PluginId[] {
    return Array.from(this.plugins.keys());
  }

  listeNotificationChannelPlugins(): SidelineBackendPlugin[] {
    return Array.from(this.plugins.values()).filter(
      (plugin) =>
        plugin.manifest.permissions.includes('notifications:channel') &&
        Array.isArray(plugin.notificationChannels) &&
        plugin.notificationChannels.length > 0 &&
        typeof plugin.deliverNotification === 'function'
    );
  }

  erstelleDbScope(pluginId: PluginId): PluginDbScope {
    const scope = erstellePluginDbScope(this.db, pluginId);
    return {
      schemaName: scope.schemaName,
      query: scope.query,
    };
  }

  /**
   * Ruft optional `listThemePresets` eines registrierten Plugins mit Permission `theme:presets` ab.
   * Schützt öffentliche Endpunkte über einen harten Timeout-Guard (Standard 1.500 ms) und fällt
   * bei Fehlern oder Zeitüberschreitung fehlertolerant auf `null` (→ `manifest.themes`) zurück.
   */
  async listeDynamischePluginThemes(
    pluginId: PluginId,
    timeoutMs: number = THEME_PRESETS_HOOK_TIMEOUT_MS
  ): Promise<PluginThemePreset[] | null> {
    const plugin = this.plugins.get(pluginId);
    if (
      !plugin ||
      !plugin.manifest.permissions.includes('theme:presets') ||
      typeof plugin.listThemePresets !== 'function'
    ) {
      return null;
    }

    const effektiverTimeoutMs = Math.max(50, Math.floor(timeoutMs));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const db = this.erstelleDbScope(pluginId);
      const aufruf = Promise.resolve(
        plugin.listThemePresets({
          pluginId,
          manifest: plugin.manifest,
          db,
        })
      );
      // Verhindert UnhandledRejection, falls der Hook erst nach Timeout ablehnt
      aufruf.catch(() => {});

      const ergebnis = await Promise.race([
        aufruf,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(
              new Error(`Zeitüberschreitung nach ${effektiverTimeoutMs} ms in listThemePresets.`)
            );
          }, effektiverTimeoutMs);
          if (typeof timer === 'object' && 'unref' in timer && typeof timer.unref === 'function') {
            timer.unref();
          }
        }),
      ]);

      if (!Array.isArray(ergebnis)) {
        console.warn(
          `[SidelineOS-Core] listThemePresets() für Plugin "${pluginId}" lieferte kein Array – Fallback auf manifest.themes.`
        );
        return null;
      }

      return [...ergebnis];
    } catch (err) {
      console.warn(
        `[SidelineOS-Core] listThemePresets() für Plugin "${pluginId}" fehlgeschlagen – Fallback auf manifest.themes:`,
        err instanceof Error ? err.message : String(err)
      );
      return null;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  erstelleKontext(params: {
    plugin: SidelineBackendPlugin;
    approvedCapabilities: PrivilegiertePluginPermission[];
    user: BenutzerKonto;
    activeScope?: ActiveScope;
    club: ClubKontext | null;
    team: TeamKontext | null;
    clubRolle: ClubRolle | null;
    effektiveTeamRolle: TeamRolle | null;
    userGroups: string[];
  }): PluginBackendKontext {
    const permissions = new Set<PluginPermission>(params.plugin.manifest.permissions);
    const approved = new Set<PrivilegiertePluginPermission>(params.approvedCapabilities);

    const hasApproved = (cap: PrivilegiertePluginPermission): boolean =>
      permissions.has(cap) && approved.has(cap);

    const activeScope: ActiveScope =
      params.activeScope ??
      (params.team
        ? { type: 'team', id: params.team.id }
        : params.club
          ? { type: 'club', id: params.club.id }
          : { type: 'user', id: params.user.uuid });

    const storage =
      activeScope.type === 'user' && permissions.has('storage:user-rw')
        ? this.storageBroker.erstelleUserPluginScope({
            user: params.user,
            manifest: params.plugin.manifest,
          })
        : params.club &&
            ((params.team && permissions.has('storage:team-rw')) || permissions.has('storage:club-rw'))
          ? this.storageBroker.erstellePluginScope({
              club: params.club,
              team: params.team,
              manifest: params.plugin.manifest,
            })
          : undefined;

    const notifications =
      this.notificationBridge && permissions.has('notifications:send')
        ? {
            send: (payload: NotificationPayload) =>
              this.notificationBridge!.dispatch({
                sourcePluginId: params.plugin.manifest.id,
                clubId: params.club?.id,
                teamId: params.team?.id,
                payload,
              }),
            listChannels: () =>
              this.notificationBridge!.listeKanaele({
                clubId: params.club?.id,
                teamId: params.team?.id,
              }),
          }
        : undefined;

    const selfServiceStorage = this.erstelleSelfServiceStorageScope({
      user: params.user,
      activeScope,
      club: params.club,
      clubRolle: params.clubRolle,
      hasApproved,
    });

    const coreAdmin = this.erstelleCoreAdminScope({
      user: params.user,
      club: params.club,
      team: params.team,
      clubRolle: params.clubRolle,
      effektiveTeamRolle: params.effektiveTeamRolle,
      hasApproved,
    });

    return {
      pluginId: params.plugin.manifest.id,
      manifest: params.plugin.manifest,
      db: this.erstelleDbScope(params.plugin.manifest.id),
      ...(storage ? { storage } : {}),
      ...(selfServiceStorage ? { selfServiceStorage } : {}),
      ...(notifications ? { notifications } : {}),
      ...(Object.keys(coreAdmin).length > 0 ? { coreAdmin } : {}),
      user: params.user,
      locale: params.user.preferredLocale ?? 'de',
      activeScope,
      club: params.club,
      team: params.team,
      isReadOnly: params.team?.status === 'ARCHIVED',
      clubRolle: params.clubRolle,
      effektiveTeamRolle: params.effektiveTeamRolle,
      userGroups: [...params.userGroups],
      hasPermission(permission: PluginPermission): boolean {
        return permissions.has(permission);
      },
      hasApprovedCapability: hasApproved,
    };
  }

  private erstelleSelfServiceStorageScope(params: {
    user: BenutzerKonto;
    activeScope: ActiveScope;
    club: ClubKontext | null;
    clubRolle: ClubRolle | null;
    hasApproved: (cap: PrivilegiertePluginPermission) => boolean;
  }): PluginSelfServiceStorageScope | undefined {
    if (!params.hasApproved('storage:provider')) return undefined;

    if (params.activeScope.type === 'user' && params.activeScope.id === params.user.uuid) {
      const ownerScope = `user:${params.user.uuid}` as const;
      return {
        ownerScope,
        getOwnStorageStatus: async () => {
          const aktuell = await this.repo.findeBenutzerNachUuid(params.user.uuid);
          const speicher = aktuell?.konto.speicher;
          if (!speicher) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            speicher.nodeId,
            ownerScope
          );
          return { ...speicher, istByoNode };
        },
        assignOwnNode: async (nodeId: string) => {
          await this.storageBroker.pruefeSelfServiceNodeZuweisung({
            nodeId,
            erlaubterOwnerScope: ownerScope,
          });
          const aktualisiert = await this.repo.setzeUserStorageNode(params.user.uuid, nodeId);
          if (!aktualisiert) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            aktualisiert.nodeId,
            ownerScope
          );
          return { ...aktualisiert, istByoNode };
        },
      };
    }

    if (
      params.activeScope.type === 'club' &&
      params.club &&
      (params.clubRolle === 'CLUB_ADMIN' || params.user.istSysadmin)
    ) {
      const clubId = params.club.id;
      const ownerScope = `club:${clubId}` as const;
      return {
        ownerScope,
        getOwnStorageStatus: async () => {
          const aktuell = await this.repo.findeClubNachId(clubId);
          if (!aktuell) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            aktuell.speicher.nodeId,
            ownerScope
          );
          return { ...aktuell.speicher, istByoNode };
        },
        assignOwnNode: async (nodeId: string) => {
          await this.storageBroker.pruefeSelfServiceNodeZuweisung({
            nodeId,
            erlaubterOwnerScope: ownerScope,
          });
          const aktualisiert = await this.repo.setzeClubStorageNode(clubId, nodeId);
          if (!aktualisiert) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            aktualisiert.nodeId,
            ownerScope
          );
          return { ...aktualisiert, istByoNode };
        },
      };
    }

    return undefined;
  }

  private erstelleCoreAdminScope(params: {
    user: BenutzerKonto;
    club: ClubKontext | null;
    team: TeamKontext | null;
    clubRolle: ClubRolle | null;
    effektiveTeamRolle: TeamRolle | null;
    hasApproved: (cap: PrivilegiertePluginPermission) => boolean;
  }): PluginCoreAdminScope {
    const scope: PluginCoreAdminScope = {};
    const istSysadmin = params.user.istSysadmin;
    const istClubAdmin = params.clubRolle === 'CLUB_ADMIN';
    const istTeamAdmin = params.effektiveTeamRolle === 'TEAM_ADMIN';

    if (params.hasApproved('core:org-manage') && (istSysadmin || istClubAdmin || istTeamAdmin)) {
      scope.org = {
        listClubs: () =>
          istSysadmin
            ? this.repo.listeClubs()
            : params.club
              ? Promise.resolve([params.club])
              : Promise.resolve([]),
        createClub: (input) => {
          if (!istSysadmin) throw new Error('Nur Sysadmins dürfen neue Vereine anlegen.');
          return this.repo.erstelleClub(input);
        },
        updateClub: (clubId, patch) => {
          if (!istSysadmin && !(istClubAdmin && params.club?.id === clubId)) {
            throw new Error('Keine Berechtigung zur Bearbeitung dieses Vereins.');
          }
          return this.repo.aktualisiereClub(clubId, patch);
        },
        listTeams: (clubId, opt) => {
          if (!istSysadmin && params.club?.id !== clubId) {
            throw new Error('Kein Zugriff auf Teams eines fremden Vereins.');
          }
          return this.repo.listeTeamsNachClub(clubId, opt);
        },
        createTeam: (input) => {
          if (!istSysadmin && !(istClubAdmin && params.club?.id === input.clubId)) {
            throw new Error('Nur Vereinsadmins dürfen Teams anlegen.');
          }
          return this.repo.erstelleTeam(input);
        },
        updateTeam: async (teamId, patch) => {
          const team = await this.repo.findeTeamNachId(teamId);
          if (!team) return null;
          if (!istSysadmin && !(istClubAdmin && params.club?.id === team.clubId) && !istTeamAdmin) {
            throw new Error('Keine Berechtigung für dieses Team.');
          }
          return this.repo.aktualisiereTeam(teamId, patch);
        },
        setTeamStatus: async (teamId, status) => {
          const team = await this.repo.findeTeamNachId(teamId);
          if (!team) return null;
          if (!istSysadmin && !(istClubAdmin && params.club?.id === team.clubId)) {
            throw new Error('Nur Vereinsadmins dürfen Teams archivieren oder reaktivieren.');
          }
          return this.repo.setzeTeamStatus(teamId, status);
        },
        listClubMembers: (clubId) => {
          if (!istSysadmin && !(istClubAdmin && params.club?.id === clubId)) {
            throw new Error('Keine Berechtigung für die Vereins-Mitgliederliste.');
          }
          return this.repo.listeClubMitglieder(clubId);
        },
        upsertClubMembership: async (input) => {
          if (!istSysadmin && !(istClubAdmin && params.club?.id === input.clubId)) {
            throw erstelleStatusFehler(
              403,
              'Nur Vereinsadmins dürfen Vereins-Mitgliedschaften ändern.'
            );
          }
          const zielStatus = input.status ?? 'ACTIVE';
          if (!istSysadmin && (input.rolle !== 'CLUB_ADMIN' || zielStatus !== 'ACTIVE')) {
            const aktuell = await this.repo.findeClubMitgliedschaft(input.userUuid, input.clubId);
            if (aktuell?.rolle === 'CLUB_ADMIN' && aktuell.status === 'ACTIVE') {
              const mitglieder = await this.repo.listeClubMitglieder(input.clubId);
              const andereAktiveAdmins = mitglieder.filter(
                (m) =>
                  m.userUuid !== input.userUuid &&
                  m.rolle === 'CLUB_ADMIN' &&
                  m.status === 'ACTIVE'
              );
              if (andereAktiveAdmins.length === 0) {
                throw erstelleStatusFehler(
                  409,
                  'Der letzte aktive Vereinsadmin darf nicht herabgestuft oder gesperrt werden.'
                );
              }
            }
          }
          return this.repo.speichereClubMitgliedschaft(input);
        },
        removeClubMembership: async (clubId, userUuid) => {
          if (!istSysadmin && !(istClubAdmin && params.club?.id === clubId)) {
            throw erstelleStatusFehler(
              403,
              'Nur Vereinsadmins dürfen Mitglieder aus diesem Verein entfernen.'
            );
          }
          if (!istSysadmin) {
            const aktuell = await this.repo.findeClubMitgliedschaft(userUuid, clubId);
            if (aktuell?.rolle === 'CLUB_ADMIN' && aktuell.status === 'ACTIVE') {
              const mitglieder = await this.repo.listeClubMitglieder(clubId);
              const andereAktiveAdmins = mitglieder.filter(
                (m) => m.userUuid !== userUuid && m.rolle === 'CLUB_ADMIN' && m.status === 'ACTIVE'
              );
              if (andereAktiveAdmins.length === 0) {
                throw erstelleStatusFehler(
                  409,
                  'Der letzte aktive Vereinsadmin kann nicht aus dem Verein entfernt werden.'
                );
              }
            }
          }
          return this.repo.entferneClubMitgliedschaft(clubId, userUuid);
        },
        listTeamMembers: async (teamId) => {
          const team = await this.repo.findeTeamNachId(teamId);
          if (!team) return [];
          if (!istSysadmin && params.club?.id !== team.clubId) {
            throw erstelleStatusFehler(403, 'Kein Zugriff auf dieses Team.');
          }
          return this.repo.listeTeamMitglieder(teamId);
        },
        upsertTeamMembership: async (input) => {
          const team = await this.repo.findeTeamNachId(input.teamId);
          if (!team) throw erstelleStatusFehler(404, 'Team nicht gefunden.');
          if (!istSysadmin && params.club?.id !== team.clubId) {
            throw erstelleStatusFehler(403, 'Kein Zugriff auf dieses Team.');
          }
          return this.repo.speichereTeamMitgliedschaft(input);
        },
        removeTeamMembership: async (teamId, userUuid) => {
          const team = await this.repo.findeTeamNachId(teamId);
          if (!team) return false;
          if (!istSysadmin) {
            const istClubAdminDesTeams = istClubAdmin && params.club?.id === team.clubId;
            const berechtigung = istClubAdminDesTeams
              ? null
              : await this.repo.ermittleEffektiveTeamBerechtigung(params.user.uuid, teamId);
            const istTeamAdminDesTeams = berechtigung?.effektiveTeamRolle === 'TEAM_ADMIN';
            if (!istClubAdminDesTeams && !istTeamAdminDesTeams) {
              throw erstelleStatusFehler(
                403,
                'Nur Vereinsadmins oder Teamadmins dieses Teams dürfen Team-Mitgliedschaften entfernen.'
              );
            }
          }
          if (team.status === 'ARCHIVED') {
            throw erstelleStatusFehler(
              409,
              'Dieses Team ist archiviert. Team-Mitgliedschaften können im Lesemodus nicht entfernt werden.'
            );
          }
          return this.repo.entferneTeamMitgliedschaft(teamId, userUuid);
        },
        createInvitation: async (input) => {
          if (!istSysadmin && params.club?.id !== input.clubId) {
            throw new Error('Einladungen dürfen nur für den eigenen Verein erstellt werden.');
          }
          return this.repo.erstelleEinladung(input);
        },
        listInvitations: (clubId) => {
          if (!istSysadmin && params.club?.id !== clubId) {
            throw new Error('Kein Zugriff auf Einladungen dieses Vereins.');
          }
          return this.repo.listeEinladungenNachClub(clubId);
        },
        revokeInvitation: (invitationId) => this.repo.deaktiviereEinladung(invitationId),
        listAvailableModules: async () =>
          (await this.repo.listeInstalliertePlugins())
            .filter(
              (p) => p.enabledGlobally && p.manifest.navigation.surface === 'app'
            )
            .map((p) => ({
              pluginId: p.pluginId,
              version: p.version,
              manifest: p.manifest,
            })),
        listScopeModules: async (scopeTyp, scopeId) => {
          if (scopeTyp !== 'club' && scopeTyp !== 'team') {
            throw erstelleStatusFehler(400, 'Ungültiger Scope-Typ (erlaubt: "club" oder "team").');
          }
          if (scopeTyp === 'club') {
            if (!istSysadmin && !(istClubAdmin && params.club?.id === scopeId)) {
              throw erstelleStatusFehler(403, 'Kein Zugriff auf Module dieses Vereins.');
            }
          } else {
            const team = await this.repo.findeTeamNachId(scopeId);
            const darfTeamSehen =
              istSysadmin ||
              (istClubAdmin && team !== null && params.club?.id === team.clubId) ||
              (istTeamAdmin && team !== null && params.team?.id === team.id);
            if (!team || !darfTeamSehen) {
              throw erstelleStatusFehler(403, 'Kein Zugriff auf Module eines fremden Teams.');
            }
          }
          return this.repo.listeAktiveScopeModule(scopeTyp, scopeId);
        },
        setScopeModuleEnabled: async (scopeTyp, scopeId, pluginId, enabled) => {
          if (!istSysadmin && !istClubAdmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Vereinsadmins dürfen Module für Verein oder Teams freischalten.'
            );
          }
          if (scopeTyp !== 'club' && scopeTyp !== 'team') {
            throw erstelleStatusFehler(400, 'Ungültiger Scope-Typ (erlaubt: "club" oder "team").');
          }
          if (scopeTyp === 'club') {
            if (!istSysadmin && params.club?.id !== scopeId) {
              throw erstelleStatusFehler(403, 'Kein Zugriff auf Module eines fremden Vereins.');
            }
          } else {
            const team = await this.repo.findeTeamNachId(scopeId);
            if (!team || (!istSysadmin && params.club?.id !== team.clubId)) {
              throw erstelleStatusFehler(403, 'Kein Zugriff auf Module eines fremden Teams.');
            }
          }

          const plugin = await this.repo.findePlugin(pluginId);
          if (!plugin || !plugin.enabledGlobally) {
            throw erstelleStatusFehler(
              400,
              `Modul "${pluginId}" ist nicht installiert oder global deaktiviert.`
            );
          }
          if (plugin.manifest.navigation.surface !== 'app') {
            throw erstelleStatusFehler(
              403,
              `Nur Fachmodule (surface: "app") können pro Verein oder Team geschaltet werden.`
            );
          }
          if (!plugin.manifest.navigation.scopes.includes(scopeTyp)) {
            throw erstelleStatusFehler(
              400,
              `Modul "${pluginId}" unterstützt den Scope "${scopeTyp}" nicht.`
            );
          }

          await this.repo.setzeScopeModulAktiv(scopeTyp, scopeId, pluginId, Boolean(enabled));
        },
      };
    }

    if (params.hasApproved('core:users-manage') && istSysadmin) {
      scope.users = {
        listUsers: () => this.repo.listeBenutzer(),
        findUser: async (uuid) => (await this.repo.findeBenutzerNachUuid(uuid))?.konto ?? null,
        createUser: (input) =>
          this.repo.erstelleBenutzer(
            {
              benutzername: input.benutzername,
              vollerName: input.vollerName,
              email: input.email,
              istSysadmin: input.istSysadmin,
              metadata: input.metadata,
            },
            hashPasswort(input.passwort)
          ),
        updateUser: async (uuid, patch) => {
          const ziel = await this.repo.findeBenutzerNachUuid(uuid);
          if (!ziel) return null;
          if (
            ziel.konto.istSysadmin &&
            ((patch.accountStatus && patch.accountStatus !== 'ACTIVE') ||
              patch.istSysadmin === false)
          ) {
            const alle = await this.repo.listeBenutzer();
            const andereAktiveAdmins = alle.filter(
              (u) => u.uuid !== uuid && u.istSysadmin && (u.accountStatus ?? 'ACTIVE') === 'ACTIVE'
            );
            if (andereAktiveAdmins.length === 0) {
              throw erstelleStatusFehler(
                409,
                'Der letzte aktive Sysadmin darf nicht gesperrt oder herabgestuft werden.'
              );
            }
          }
          return this.repo.aktualisiereBenutzer(uuid, patch);
        },
        createPasswordResetToken: async (uuid, expiresInHours = 24) => {
          const ziel = await this.repo.findeBenutzerNachUuid(uuid);
          if (!ziel) {
            throw erstelleStatusFehler(404, 'Benutzer nicht gefunden.');
          }
          const stunden = Math.max(1, Math.min(168, Math.floor(expiresInHours)));
          const token = crypto.randomBytes(24).toString('base64url');
          const gueltigBis = new Date(Date.now() + stunden * 3600 * 1000).toISOString();
          await this.repo.setzePasswortResetToken(uuid, hashEinladungsToken(token), gueltigBis);
          return { token, gueltigBis };
        },
        deleteUser: async (uuid) => {
          if (uuid === params.user.uuid) {
            throw erstelleStatusFehler(
              409,
              'Das eigene aktive Sysadmin-Konto kann nicht gelöscht werden.'
            );
          }
          const ziel = await this.repo.findeBenutzerNachUuid(uuid);
          if (!ziel) return false;
          if (ziel.konto.istSysadmin) {
            const alle = await this.repo.listeBenutzer();
            const andereAktiveAdmins = alle.filter(
              (u) => u.uuid !== uuid && u.istSysadmin && (u.accountStatus ?? 'ACTIVE') === 'ACTIVE'
            );
            if (andereAktiveAdmins.length === 0) {
              throw erstelleStatusFehler(
                409,
                'Der letzte aktive Sysadmin darf nicht gelöscht werden.'
              );
            }
          }
          await this.repo.loescheBenutzerDsgvo(uuid);
          return true;
        },
        getRegistrationMode: () => this.repo.holeRegistrierungsModus(),
        setRegistrationMode: (mode) => this.repo.speichereRegistrierungsModus(mode),
      };
    }

    if (params.hasApproved('core:plugins-manage') && istSysadmin) {
      scope.plugins = {
        listInstalled: async () =>
          (await this.repo.listeInstalliertePlugins()).map((p) => ({
            pluginId: p.pluginId,
            version: p.version,
            previousVersion: p.previousVersion,
            enabledGlobally: p.enabledGlobally,
            approvedCapabilities: p.approvedCapabilities,
            pendingCapabilities: p.pendingCapabilities,
            manifest: p.manifest,
            lastError: p.lastError,
          })),
        setEnabledGlobally: async (pluginId, enabled) => {
          const upd = await this.repo.aktualisierePluginStatus(pluginId, { enabledGlobally: enabled });
          return Boolean(upd);
        },
        setScopeModuleEnabled: (scopeTyp, scopeId, pluginId, enabled) =>
          this.repo.setzeScopeModulAktiv(scopeTyp, scopeId, pluginId, enabled),
        listScopeModules: (scopeTyp, scopeId) =>
          this.repo.listeAktiveScopeModule(scopeTyp, scopeId),
        installArchiveBuffer: async (archiveBuffer, sourceLabel) => {
          if (!this.archiveInstaller) throw new Error('Archiv-Installer nicht initialisiert.');
          const res = await this.archiveInstaller.installiereAusBuffer({
            archiveBuffer: Buffer.from(archiveBuffer),
            sourceUrl: sourceLabel ?? null,
          });
          return { pluginId: res.pluginId, version: res.version };
        },
        installArchiveUrl: async (archiveUrl) => {
          if (!this.archiveInstaller) throw new Error('Archiv-Installer nicht initialisiert.');
          const res = await this.archiveInstaller.installiereAusUrl(archiveUrl);
          return { pluginId: res.pluginId, version: res.version };
        },
        upgradePlugin: async (pluginId, source) => {
          if (!this.archiveInstaller) throw new Error('Archiv-Installer nicht initialisiert.');
          return this.archiveInstaller.upgradePlugin(pluginId, source);
        },
        rollbackPlugin: async (pluginId) => {
          if (!this.archiveInstaller) throw new Error('Archiv-Installer nicht initialisiert.');
          return this.archiveInstaller.rollbackPlugin(pluginId);
        },
        uninstall: async (pluginId) => {
          if (!this.archiveInstaller) throw new Error('Archiv-Installer nicht initialisiert.');
          return this.archiveInstaller.deinstallierePlugin(pluginId);
        },
      };
    }

    // #21, #24, #31 & Handshake 2.5: Quota-API für Vereine, Teams und persönliche Benutzer-Speicherpools
    if (params.hasApproved('core:storage-quota-manage')) {
      scope.storageQuota = {
        getClubStorage: async (clubId) => {
          if (!istSysadmin && !(istClubAdmin && params.club?.id === clubId)) {
            throw erstelleStatusFehler(403, 'Kein Zugriff auf Speicherdaten eines fremden Vereins.');
          }
          const speicher = (await this.repo.findeClubNachId(clubId))?.speicher;
          if (!speicher) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            speicher.nodeId,
            `club:${clubId}`
          );
          return { ...speicher, istByoNode };
        },
        setClubQuota: (clubId, q) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(403, 'Nur Sysadmins/System-Plugins dürfen Quotas ändern.');
          }
          return this.repo.setzeClubSpeicherQuota(clubId, q);
        },
        reconcileClubUsage: (clubId, exactUsedBytes) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins/Storage-Provider dürfen den Verbrauch abgleichen.'
            );
          }
          return this.repo.setzeExaktenClubSpeicherVerbrauch(clubId, exactUsedBytes);
        },
        getDefaultQuota: () => this.repo.holeStandardSpeicherQuota(),
        setDefaultQuota: (defaultCfg) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins dürfen die globale Standard-Speicherquota ändern.'
            );
          }
          return this.repo.speichereStandardSpeicherQuota(defaultCfg);
        },
        listTeamStorages: async (clubId) => {
          if (!istSysadmin && !(istClubAdmin && params.club?.id === clubId)) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins oder Vereinsadmins dieses Vereins dürfen Team-Speicherübersichten lesen.'
            );
          }
          const teams = await this.repo.listeTeamsNachClub(clubId, { includeArchived: true });
          return teams.map((t) => ({
            teamId: t.id,
            clubId: t.clubId,
            slug: t.slug,
            name: t.name,
            status: t.status,
            speicher: t.speicher ?? {
              quotaBytes: null,
              usedBytes: 0,
              softLimitPercent: 90,
              auslastungProzent: null,
              softLimitErreicht: false,
              hardLimitErreicht: false,
            },
          }));
        },
        getTeamStorage: async (teamId) => {
          const team = await this.repo.findeTeamNachId(teamId);
          if (!team) return null;
          if (!istSysadmin && !(istClubAdmin && params.club?.id === team.clubId)) {
            throw erstelleStatusFehler(403, 'Kein Zugriff auf Speicherdaten dieses Teams.');
          }
          return team.speicher ?? null;
        },
        setTeamQuota: async (teamId, q) => {
          const team = await this.repo.findeTeamNachId(teamId);
          if (!team) return null;
          if (!istSysadmin && !(istClubAdmin && params.club?.id === team.clubId)) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins oder Vereinsadmins dieses Vereins dürfen Team-Unterkontingente ändern.'
            );
          }
          return this.repo.setzeTeamSpeicherQuota(teamId, q);
        },
        reconcileTeamUsage: async (teamId, exactUsedBytes) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins/Storage-Provider dürfen den Team-Speicherverbrauch abgleichen.'
            );
          }
          return this.repo.setzeExaktenTeamSpeicherVerbrauch(teamId, exactUsedBytes);
        },
        listUserStorages: async () => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins/Storage-Plugins dürfen die Benutzer-Speicherübersicht lesen.'
            );
          }
          const benutzer = await this.repo.listeBenutzer();
          return benutzer.map((u) => ({
            uuid: u.uuid,
            benutzername: u.benutzername,
            vollerName: u.vollerName,
            speicher: u.speicher ?? {
              nodeId: 'default',
              quotaBytes: 0,
              usedBytes: 0,
              softLimitPercent: 90,
              auslastungProzent: 100,
              softLimitErreicht: true,
              hardLimitErreicht: true,
            },
          }));
        },
        getUserStorage: async (userUuid) => {
          if (!istSysadmin && params.user.uuid !== userUuid) {
            throw erstelleStatusFehler(403, 'Kein Zugriff auf fremde Benutzer-Speicherdaten.');
          }
          const speicher = (await this.repo.findeBenutzerNachUuid(userUuid))?.konto.speicher;
          if (!speicher) return null;
          const istByoNode = await this.storageBroker.istNodeByoFuerScope(
            speicher.nodeId,
            `user:${userUuid}`
          );
          return { ...speicher, istByoNode };
        },
        setUserQuota: (userUuid, q) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(403, 'Nur Sysadmins dürfen Benutzer-Quotas ändern.');
          }
          return this.repo.setzeUserSpeicherQuota(userUuid, q);
        },
        reconcileUserUsage: (userUuid, exactUsedBytes) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(
              403,
              'Nur Sysadmins/Storage-Provider dürfen den Benutzer-Speicherverbrauch abgleichen.'
            );
          }
          return this.repo.setzeExaktenUserSpeicherVerbrauch(userUuid, exactUsedBytes);
        },
        getDefaultUserQuota: () => this.repo.holeStandardUserSpeicherQuota(),
        setDefaultUserQuota: (defaultCfg) => {
          if (!istSysadmin) {
            throw erstelleStatusFehler(403, 'Nur Sysadmins dürfen die Benutzer-Standard-Quota ändern.');
          }
          return this.repo.speichereStandardUserSpeicherQuota(defaultCfg);
        },
      };
    }

    // #22 & #31: Multi-Node-Storage-Zuweisung für Vereine und Benutzer
    if (params.hasApproved('core:storage-nodes-manage') && istSysadmin) {
      scope.storageNodes = {
        getClubNode: async (clubId) =>
          (await this.repo.findeClubNachId(clubId))?.speicher.nodeId ?? null,
        assignClubNode: (clubId, nodeId) => this.repo.setzeClubStorageNode(clubId, nodeId),
        getUserNode: async (userUuid) =>
          (await this.repo.findeBenutzerNachUuid(userUuid))?.konto.speicher?.nodeId ?? null,
        assignUserNode: (userUuid, nodeId) => this.repo.setzeUserStorageNode(userUuid, nodeId),
      };
    }

    // Multi-Driver-Registry ausschließlich für freigegebene `storage:provider`-Plugins
    if (params.hasApproved('storage:provider')) {
      scope.storageDrivers = this.erstelleStorageDriversScope();
    }

    return scope;
  }
}
