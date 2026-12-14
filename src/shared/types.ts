import type { UnterstuetzteSprache } from './i18n.ts';

export type PluginId = string;

export const MAX_SPACE_DEPTH = 3 as const;

export type SpaceDepth = 0 | 1 | 2 | 3;

export type SpaceKind =
  | 'club'
  | 'department'
  | 'team'
  | 'unit'
  | 'event'
  | 'group'
  | 'project';

/** Einheitliche Space-Rollen (sportartneutral). */
export type SpaceRolle = 'SPACE_ADMIN' | 'STAFF' | 'MEMBER' | 'GUEST';

export type MitgliedschaftStatus = 'ACTIVE' | 'PENDING' | 'SUSPENDED';

/** Space-Lebenszyklus: ARCHIVED (409) & LOCKED (423 Camp-Checkout) sind schreibgeschützt. */
export type SpaceStatus = 'ACTIVE' | 'ARCHIVED' | 'LOCKED';

export type SpaceVisibility = 'private' | 'org' | 'public';

export type SpaceJoinPolicy = 'invite_only' | 'approval' | 'open';

export type SpaceMemberListVisibility = 'members' | 'admins_only';

export type SpaceStorageMode = 'own' | 'inherit_parent';

export type ScopeTyp = 'user' | 'space';

export interface ActiveScope {
  type: ScopeTyp;
  id: string;
  spaceId?: string;
}

export type PrincipalRef =
  | `user:${string}`
  | `space:${string}`
  | `space-role:${string}:${SpaceRolle}`;

export type GrantPermission = 'read' | 'comment' | 'write';

export interface ResourceGrantRecord {
  id: string;
  pluginId: PluginId;
  resourceType: string;
  resourceId: string;
  ownerPrincipal: PrincipalRef;
  granteePrincipal: PrincipalRef;
  permission: GrantPermission;
  grantedBy: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface AnalyticsRollupPunkt {
  bucketDate: string;
  scopeKey: string;
  pluginId: string;
  metricKey: string;
  eventCount: number;
  /** `null`, wenn unterhalb der k-Anonymitäts-Schwelle (k < 5). */
  uniqueActors: number | null;
  suppressed: boolean;
}

export type BenutzerAccountStatus = 'ACTIVE' | 'SUSPENDED' | 'DELETED';

export type ProfilSichtbarkeit = 'private' | 'authenticated' | 'public';

export type RegistrierungsModus = 'open' | 'invite_only' | 'closed';

export interface WartungsModusStatus {
  aktiv: boolean;
  nachricht: string;
  voraussichtlichesEnde?: string | null;
  aktualisiertAm?: string;
}

/** Speicherstatus eines Space- oder persönlichen Benutzer-Speicherpools. */
export interface SpeicherStatus {
  nodeId: string;
  /** True, wenn der aktuell zugewiesene Storage-Node ein eigener BYO-Node (`user:<uuid>` / `space:<id>`) ist. */
  istByoNode?: boolean;
  /** Optional: ID des Vorfahren-Spaces, von dem der Pool geerbt wird (`storageMode === 'inherit_parent'`). */
  geerbterPoolSpaceId?: string | null;
  quotaBytes: number | null;
  usedBytes: number;
  softLimitPercent: number;
  auslastungProzent: number | null;
  softLimitErreicht: boolean;
  hardLimitErreicht: boolean;
}

export type BenutzerSpeicherStatus = SpeicherStatus;
export type SpaceSpeicherStatus = SpeicherStatus;

export interface BenutzerKonto {
  uuid: string;
  benutzername: string;
  vollerName: string;
  email: string;
  istSysadmin: boolean;
  accountStatus?: BenutzerAccountStatus;
  profileVisibility?: ProfilSichtbarkeit;
  speicher?: BenutzerSpeicherStatus;
  preferredLocale: UnterstuetzteSprache;
  preferredTheme?: string;
  /** Fedify-Vorbereitung (nullable bei rein lokalen Konten). */
  actorUri?: string | null;
  homeInstance?: string | null;
  metadata: Record<string, unknown>;
  erstelltAm: string;
}

export interface SpaceLockInfo {
  ownerNode: string;
  expiresAt: string | null;
}

export interface SpaceKontext {
  id: string;
  parentSpaceId: string | null;
  rootSpaceId: string;
  depth: SpaceDepth;
  slug: string;
  name: string;
  kind: SpaceKind;
  description: string;
  accentColor: string;
  visibility: SpaceVisibility;
  joinPolicy: SpaceJoinPolicy;
  memberListVisibility: SpaceMemberListVisibility;
  status: SpaceStatus;
  lockOwnerNode?: string | null;
  lockExpiresAt?: string | null;
  inheritParentAdmins: boolean;
  storageMode: SpaceStorageMode;
  speicher: SpaceSpeicherStatus;
  /** Interne Kompatibilitäts-Metadaten für verlustfrei migrierte v0.2-Storage-Präfixe. */
  legacyClubId?: string | null;
  legacyTeamId?: string | null;
  actorUri?: string | null;
  homeInstance?: string | null;
  metadata: Record<string, unknown>;
  createdBy?: string | null;
  createdAt: string;
}

export interface SpaceBreadcrumbEintrag {
  id: string;
  name: string;
  slug: string;
  kind: SpaceKind;
  depth: SpaceDepth;
}

/**
 * Kompakte Übersicht aller aktiven Spaces eines Nutzers (z. B. für Aggregations-Plugins
 * wie `SidelineOS-calendar` oder `SidelineOS-attendance` im `user`-Scope).
 */
export interface MemberSpaceSummary {
  spaceId: string;
  parentSpaceId: string | null;
  rootSpaceId: string;
  depth: SpaceDepth;
  slug: string;
  name: string;
  kind: SpaceKind;
  accentColor: string;
  status: SpaceStatus;
  effectiveRole: SpaceRolle;
  inheritedFromAncestor: boolean;
  tags: string[];
}

export interface SpaceMitgliedschaft {
  id: string;
  userUuid: string;
  spaceId: string;
  rolle: SpaceRolle;
  /** Frei konfigurierbare Position-/Funktions-Tags (z. B. "QB", "Captain"). */
  tags: string[];
  status: MitgliedschaftStatus;
  beigetretenAm: string;
}

export interface EffektiveSpaceBerechtigung {
  spaceId: string;
  rootSpaceId: string;
  effektiveRolle: SpaceRolle | null;
  direkteRolle: SpaceRolle | null;
  istGeerbtVonParentAdmin: boolean;
  tags: string[];
  spaceStatus: SpaceStatus;
  istLesemodus: boolean;
  lockInfo: SpaceLockInfo | null;
}

export interface EinladungEintrag {
  id: string;
  spaceId: string;
  rolle: SpaceRolle;
  tags: string[];
  alsoJoinRoot: boolean;
  zielEmail?: string;
  bestaetigungErforderlich: boolean;
  gueltigBis: string;
  aktiv: boolean;
  erstelltAm: string;
}

export interface OeffentlicheEinladungInfo {
  id: string;
  spaceId: string;
  spaceName: string;
  spaceKind: SpaceKind;
  rootSpaceId: string;
  rootSpaceName: string;
  rolle: SpaceRolle;
  tags: string[];
  alsoJoinRoot: boolean;
  zielEmail?: string;
  bestaetigungErforderlich: boolean;
  gueltigBis: string;
}

export type NotificationPrioritaet = 'info' | 'warning' | 'urgent';

export interface NotificationEintrag {
  id: string;
  userUuid: string;
  spaceId?: string;
  sourcePluginId: string;
  eventType: string;
  title: string;
  message: string;
  linkPath?: string;
  priority: NotificationPrioritaet;
  metadata: Record<string, unknown>;
  readAt?: string;
  createdAt: string;
}

export type CoreBereich =
  | 'me-hub'
  | 'space-hub'
  | 'space-new'
  | 'space-members'
  | 'modul'
  | 'account'
  | 'space-settings'
  | 'system-admin';

export type AppRouteModus =
  | { art: 'app' }
  | { art: 'login' }
  | { art: 'register' }
  | { art: 'invite'; token: string }
  | { art: 'share'; token: string }
  | { art: 'guest'; pluginId: string; token: string; subPath: string }
  | { art: 'public-plugin'; pluginId?: string; path: string };

export const SPACE_ROLLEN_RANG: Record<SpaceRolle, number> = {
  GUEST: 10,
  MEMBER: 20,
  STAFF: 30,
  SPACE_ADMIN: 40,
};

export const GRANT_PERMISSION_RANG: Record<GrantPermission, number> = {
  read: 10,
  comment: 20,
  write: 30,
};

export function hatMindestensSpaceRolle(
  rolle: SpaceRolle | null | undefined,
  mindestRolle: SpaceRolle
): boolean {
  if (!rolle) return false;
  return SPACE_ROLLEN_RANG[rolle] >= SPACE_ROLLEN_RANG[mindestRolle];
}

export function hatMindestensGrantPermission(
  permission: GrantPermission,
  mindestPermission: GrantPermission
): boolean {
  return GRANT_PERMISSION_RANG[permission] >= GRANT_PERMISSION_RANG[mindestPermission];
}

const PRINCIPAL_USER_REGEX = /^user:[a-zA-Z0-9_-]{3,80}$/;
const PRINCIPAL_SPACE_REGEX = /^space:[a-zA-Z0-9_-]{2,80}$/;
const PRINCIPAL_SPACE_ROLE_REGEX =
  /^space-role:[a-zA-Z0-9_-]{2,80}:(SPACE_ADMIN|STAFF|MEMBER|GUEST)$/;

export function istGueltigerPrincipalRef(raw: unknown): raw is PrincipalRef {
  if (typeof raw !== 'string') return false;
  return (
    PRINCIPAL_USER_REGEX.test(raw) ||
    PRINCIPAL_SPACE_REGEX.test(raw) ||
    PRINCIPAL_SPACE_ROLE_REGEX.test(raw)
  );
}

/**
 * Berechnet die Speicherpool-Auslastung eines Spaces oder Benutzerkontos.
 * `quotaBytes === null` = unbegrenzt; `quotaBytes === 0` = Uploads deaktiviert (Hard-Limit aktiv).
 */
export function berechneSpeicherStatus(params: {
  nodeId: string;
  quotaBytes: number | null;
  usedBytes: number;
  softLimitPercent: number;
  geerbterPoolSpaceId?: string | null;
}): SpeicherStatus {
  const usedBytes = Math.max(0, Math.floor(params.usedBytes || 0));
  const quotaBytes =
    typeof params.quotaBytes === 'number' &&
    Number.isFinite(params.quotaBytes) &&
    params.quotaBytes >= 0
      ? Math.floor(params.quotaBytes)
      : null;
  const softLimitPercent =
    Number.isFinite(params.softLimitPercent) &&
    params.softLimitPercent >= 50 &&
    params.softLimitPercent <= 99
      ? Math.floor(params.softLimitPercent)
      : 90;

  const extra =
    params.geerbterPoolSpaceId !== undefined
      ? { geerbterPoolSpaceId: params.geerbterPoolSpaceId }
      : {};

  if (quotaBytes === null) {
    return {
      nodeId: params.nodeId || 'default',
      ...extra,
      quotaBytes: null,
      usedBytes,
      softLimitPercent,
      auslastungProzent: null,
      softLimitErreicht: false,
      hardLimitErreicht: false,
    };
  }

  if (quotaBytes === 0) {
    return {
      nodeId: params.nodeId || 'default',
      ...extra,
      quotaBytes: 0,
      usedBytes,
      softLimitPercent,
      auslastungProzent: 100,
      softLimitErreicht: true,
      hardLimitErreicht: true,
    };
  }

  const prozent = Math.min(100, Math.round((usedBytes / quotaBytes) * 1000) / 10);
  return {
    nodeId: params.nodeId || 'default',
    ...extra,
    quotaBytes,
    usedBytes,
    softLimitPercent,
    auslastungProzent: prozent,
    softLimitErreicht: prozent >= softLimitPercent,
    hardLimitErreicht: usedBytes >= quotaBytes,
  };
}

export function holeSpaceRollenLabel(
  rolle: SpaceRolle,
  locale: UnterstuetzteSprache = 'de'
): string {
  if (locale === 'en') {
    switch (rolle) {
      case 'SPACE_ADMIN':
        return 'Space Admin';
      case 'STAFF':
        return 'Staff / Coach';
      case 'MEMBER':
        return 'Member';
      case 'GUEST':
        return 'Guest';
    }
  }
  switch (rolle) {
    case 'SPACE_ADMIN':
      return 'Space-Admin';
    case 'STAFF':
      return 'Trainer / Staff';
    case 'MEMBER':
      return 'Mitglied';
    case 'GUEST':
      return 'Gast';
  }
}

export function holeSpaceKindLabel(
  kind: SpaceKind,
  locale: UnterstuetzteSprache = 'de'
): string {
  if (locale === 'en') {
    switch (kind) {
      case 'club':
        return 'Club';
      case 'department':
        return 'Department';
      case 'team':
        return 'Team';
      case 'unit':
        return 'Unit';
      case 'event':
        return 'Event / Camp';
      case 'group':
        return 'Group';
      case 'project':
        return 'Project';
    }
  }
  switch (kind) {
    case 'club':
      return 'Verein';
    case 'department':
      return 'Abteilung';
    case 'team':
      return 'Team';
    case 'unit':
      return 'Unit';
    case 'event':
      return 'Event / Camp';
    case 'group':
      return 'Gruppe';
    case 'project':
      return 'Projekt';
  }
}
