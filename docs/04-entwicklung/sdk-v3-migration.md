---
title: "SDK-Migration: v2.0 auf v3.0"
description: "Kompakter Migrationsleitfaden für SidelineOS-Plugins von @sidelineos/plugin-sdk v2.0 (Club/Team) auf v3.0 (Unified Space Model)."
section: entwicklung
order: 30
pluginId: "core"
category: "core"
audience:
  - developer
---

# Migrationsleitfaden: `@sidelineos/plugin-sdk` v2.0 → v3.0

Mit **SidelineOS Core `v0.3.0`** und **`@sidelineos/plugin-sdk` v3.0** wird das frühere `Club → Team`-Modell durch das **Unified Space Model** (bis zu 4 Ebenen) abgelöst. Dieser Leitfaden fasst alle erforderlichen Anpassungen für bestehende Plugins zusammen.

---

## 1. Wichtigste Breaking Changes

| Bereich | SDK v2.0 (Alt) | SDK v3.0 (Neu) |
| :--- | :--- | :--- |
| **Manifest-Version** | `sdkVersion: '2.0'` | `sdkVersion: '3.0'`, `minCoreVersion: '0.3.0'` |
| **Katalog-Kategorie** | *(nicht vorhanden)* | **Pflicht:** `catalogCategory` (`core` \| `dev` \| `tactics` \| `creation` \| `organisation` \| `community` \| `data`) |
| **Sidebar-Sektion** | *(nicht vorhanden)* | **Pflicht für `surface: 'app'`:** `navigation.section` (`overview` \| `organisation` \| `tactics` \| `creation` \| `members` \| `community` \| `tools`) |
| **Scopes** | `'user' \| 'club' \| 'team' \| 'global'` | `'user' \| 'space' \| 'global'` |
| **Settings-Ziel** | `'account' \| 'club' \| 'system'` | `'account' \| 'space' \| 'system'` |
| **Storage- & Panel-Rechte** | `'storage:team-rw'`, `'storage:club-rw'`, `'ui:club-panel'` | `'storage:space-rw'`, `'ui:space-panel'` |
| **Neue Standard-Rechte** | *(neu)* | `'grants:manage'`, `'metrics:emit'`, `'ui:entity-slot'` |
| **Neue System-Capabilities** | *(neu)* | `'core:analytics-read'`, `'core:space-lock'` |
| **Kontext (`ctx`)** | `club`, `team`, `clubRolle`, `effektiveTeamRolle`, `userGroups` | `space`, `spaceBreadcrumbs`, `effectiveRole`, `userTags`, `memberSpaces`, `lockInfo` |
| **Rollen** | `CLUB_ADMIN`, `TEAM_ADMIN`, `STAFF`, `MEMBER` | `SPACE_ADMIN`, `STAFF`, `MEMBER`, `GUEST` (`requiredRoles?: SpaceRolle[]`) |
| **API-Präfix** | `/api/v2/plugins/:id/teams/:teamId/*` & `/clubs/:clubId/*` | `/api/v3/plugins/:id/spaces/:spaceId/*` & `/me/*` & `/system/*` |
| **BYO-Owner-Scope** | `'club:<id>'` | `'space:<id>'` |

---

## 2. Verlustfreie Plugin-DB-Migration

Da Core-Migration `004_unified_spaces_and_analytics.sql` alle bestehenden `club.id` und `team.id` **1:1 ohne ID-Änderung** als `space.id` übernimmt, bleiben vorhandene Daten im Plugin-Schema unmittelbar konsistent:

- Hatte deine Tabelle bisher `team_id TEXT`, ergänze `space_id TEXT` (und optional `owner_scope_type IN ('user', 'space')`) und befülle `space_id = team_id`.
- Nutzte deine Tabelle bereits `(scope_type, scope_id)`, schreibe `'club'` und `'team'` per `UPDATE ... SET scope_type = 'space' WHERE scope_type IN ('club', 'team')` um.

---

## 3. Empfohlene neue v3.0-Funktionen für Fach-Plugins

1. **Lesende Freigaben (`grants:manage`):** Erlaube Trainern, persönliche Inhalte aus „Mein Bereich“ direkt für einen Team-Space (`space:<id>`) oder Trainerstab (`space-role:<id>:STAFF`) freizugeben.
2. **Globale Schnellsuche (`searchEntities`):** Exportiere den optionalen Backend-Hook `searchEntities(query, ctx)` (max. 10 Treffer, performante Index-Abfrage < 800 ms), damit deine Entitäten direkt über `⌘K` auffindbar sind.
3. **Entity-Slots (`ui:entity-slot`):** Klinke dich über `targetEntityType: 'event'` lose gekoppelt in die Event-Detailansicht von `SidelineOS-calendar` ein.
4. **DSGVO-Metriken (`metrics:emit`):** Zähle fachliche Ereignisse datensparsam über `ctx.metrics.increment('...')`.
5. **Docs-as-Code:** Stelle `README.md`, `docs/01-ueberblick.md` bis `04-entwicklung.md` und `.github/workflows/sync-docs.yml` auf den 4-Sektionen-Standard um.

---

## Vollständige Checkliste & KI-Übergabe

Die plugin-spezifische Migrations-Checkliste (inkl. Zuordnungstabelle aller offiziellen Plugins und fertigem Copy-Paste-Prompt) liegt im Core-Repository unter `docs/handshakes/sdk-v3-migration-handshake.md`.
