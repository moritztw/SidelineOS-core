import { useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  ArrowRight,
  Check,
  FolderTree,
  HardDrive,
  Plus,
  RotateCcw,
} from 'lucide-react';
import type { SidelinePlugin } from '../../sdk/plugin.ts';
import {
  MAX_SPACE_DEPTH,
  holeSpaceKindLabel,
  holeSpaceRollenLabel,
  type PluginId,
  type SpaceJoinPolicy,
  type SpaceMemberListVisibility,
  type SpaceStorageMode,
  type SpaceVisibility,
} from '../../shared/types.ts';
import { CoreApiError, coreApi, type SessionSpaceDTO } from '../apiClient.ts';
import { formatiereBytes } from '../layout/SystemBanner.tsx';

interface ClubAdminHostProps {
  space: SessionSpaceDTO | null;
  childSpaces: SessionSpaceDTO[];
  verfuegbareSpacePlugins: SidelinePlugin[];
  direktAktivePluginIds: PluginId[];
  geerbtePluginIds: PluginId[];
  hatSpaceAdminPlugins: boolean;
  onSpaceAktualisiert: () => Promise<void>;
  onSpaceWechseln: (spaceId: string) => void;
  onNeuerSubspace: (parentSpaceId: string) => void;
}

const AKZENT_PRESETS = [
  '#2563eb',
  '#0d9488',
  '#16a34a',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#475569',
];

/**
 * Core-Host für Space-Einstellungen (`/spaces/:spaceId/settings`):
 * - Stammdaten, Sichtbarkeit, Beitrittsregeln & Akzentfarbe bearbeiten
 * - Arbeitsbereiche (Space-Module) dynamisch aktivieren/deaktivieren
 * - Unter-Spaces & Speicherpool einsehen
 * - Space archivieren oder reaktivieren (ohne window.confirm)
 */
export function ClubAdminHost({
  space,
  childSpaces,
  verfuegbareSpacePlugins,
  direktAktivePluginIds,
  geerbtePluginIds,
  hatSpaceAdminPlugins,
  onSpaceAktualisiert,
  onSpaceWechseln,
  onNeuerSubspace,
}: ClubAdminHostProps) {
  const [name, setName] = useState(space?.name ?? '');
  const [description, setDescription] = useState(space?.description ?? '');
  const [accentColor, setAccentColor] = useState(space?.accentColor ?? '#2563eb');
  const [visibility, setVisibility] = useState<SpaceVisibility>(space?.visibility ?? 'private');
  const [joinPolicy, setJoinPolicy] = useState<SpaceJoinPolicy>(space?.joinPolicy ?? 'invite_only');
  const [memberListVisibility, setMemberListVisibility] = useState<SpaceMemberListVisibility>(
    space?.memberListVisibility ?? 'members'
  );
  const [inheritParentAdmins, setInheritParentAdmins] = useState<boolean>(
    space?.inheritParentAdmins ?? true
  );
  const [storageMode, setStorageMode] = useState<SpaceStorageMode>(
    space?.storageMode ?? 'own'
  );

  const [speichert, setSpeichert] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [toggleBusyId, setToggleBusyId] = useState<PluginId | null>(null);
  const [archivBestaetigen, setArchivBestaetigen] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  useEffect(() => {
    if (!space) return;
    setName(space.name);
    setDescription(space.description ?? '');
    setAccentColor(space.accentColor || '#2563eb');
    setVisibility(space.visibility);
    setJoinPolicy(space.joinPolicy);
    setMemberListVisibility(space.memberListVisibility);
    setInheritParentAdmins(space.inheritParentAdmins);
    setStorageMode(space.storageMode);
    setMeldung(null);
    setFehler(null);
    setArchivBestaetigen(false);
  }, [space]);

  if (!space) {
    return (
      <div className="sl-panel text-xs text-sl-muted">
        Kein aktiver Space für die Einstellungen ausgewählt.
      </div>
    );
  }

  const istSchreibgeschuetzt = space.status === 'ARCHIVED' || space.status === 'LOCKED';
  const aktiveSubSpaces = childSpaces.filter((s) => s.status === 'ACTIVE');
  const archivierteSubSpaces = childSpaces.filter((s) => s.status === 'ARCHIVED');
  const { speicher } = space;
  const balkenBreite = Math.min(100, speicher.auslastungProzent ?? 0);
  const direktSet = new Set(direktAktivePluginIds);
  const geerbtSet = new Set(geerbtePluginIds);

  const handleSpeichern = async (e: FormEvent) => {
    e.preventDefault();
    setMeldung(null);
    setFehler(null);
    setSpeichert(true);
    try {
      await coreApi.aktualisiereSpace(space.id, {
        name: name.trim(),
        description: description.trim(),
        accentColor,
        visibility,
        joinPolicy,
        memberListVisibility,
        ...(space.parentSpaceId ? { inheritParentAdmins, storageMode } : {}),
      });
      await onSpaceAktualisiert();
      setMeldung('Space-Einstellungen wurden gespeichert.');
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSpeichert(false);
    }
  };

  const handleModulToggle = async (pluginId: PluginId, nextAktiv: boolean) => {
    setToggleBusyId(pluginId);
    setFehler(null);
    try {
      await coreApi.setzeSpaceModulAktiv(space.id, pluginId, nextAktiv);
      await onSpaceAktualisiert();
    } catch (err) {
      setFehler(
        err instanceof CoreApiError ? err.message : 'Bereich konnte nicht umgeschaltet werden.'
      );
    } finally {
      setToggleBusyId(null);
    }
  };

  const handleStatusWechsel = async (zielStatus: 'ACTIVE' | 'ARCHIVED') => {
    setStatusBusy(true);
    setFehler(null);
    try {
      await coreApi.setzeSpaceStatus(space.id, zielStatus);
      setArchivBestaetigen(false);
      await onSpaceAktualisiert();
    } catch (err) {
      setFehler(
        err instanceof CoreApiError ? err.message : 'Status konnte nicht geändert werden.'
      );
    } finally {
      setStatusBusy(false);
    }
  };

  return (
    <section className="max-w-4xl space-y-6">
      <header className="border-b border-sl-border pb-4">
        <h1 className="font-display text-lg font-semibold text-sl-heading">{space.name}</h1>
        <p className="mt-1 text-xs text-sl-muted">
          {holeSpaceKindLabel(space.kind)} · Ebene {space.depth} ·{' '}
          {holeSpaceRollenLabel(space.effectiveRole)}
          {space.status === 'ARCHIVED' ? ' · Archiviert' : ''}
          {space.status === 'LOCKED' ? ' · Gesperrt' : ''}
        </p>
      </header>

      {/* Allgemeine Space-Einstellungen */}
      <form onSubmit={handleSpeichern} className="sl-panel space-y-4">
        <h2 className="text-sm font-semibold text-sl-heading">Allgemein & Zugang</h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block space-y-1 text-xs text-sl-muted">
            <span>Name</span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              disabled={istSchreibgeschuetzt}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="sl-input w-full px-3 py-2 text-xs disabled:opacity-60"
            />
          </label>

          <label className="block space-y-1 text-xs text-sl-muted">
            <span>Sichtbarkeit</span>
            <select
              disabled={istSchreibgeschuetzt}
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as SpaceVisibility)}
              className="sl-input w-full px-3 py-2 text-xs disabled:opacity-60"
            >
              <option value="private">Privat (nur Mitglieder)</option>
              <option value="org">Organisationsintern</option>
              <option value="public">Öffentlich auffindbar</option>
            </select>
          </label>
        </div>

        <label className="block space-y-1 text-xs text-sl-muted">
          <span>Beschreibung</span>
          <textarea
            rows={2}
            maxLength={280}
            disabled={istSchreibgeschuetzt}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="sl-input w-full px-3 py-2 text-xs disabled:opacity-60"
          />
        </label>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block space-y-1 text-xs text-sl-muted">
            <span>Beitrittsregel</span>
            <select
              disabled={istSchreibgeschuetzt}
              value={joinPolicy}
              onChange={(e) => setJoinPolicy(e.target.value as SpaceJoinPolicy)}
              className="sl-input w-full px-3 py-2 text-xs disabled:opacity-60"
            >
              <option value="invite_only">Nur per Einladung</option>
              <option value="approval">Beitrittsanfrage (Freigabe)</option>
              <option value="open">Offener Beitritt</option>
            </select>
          </label>

          <label className="block space-y-1 text-xs text-sl-muted">
            <span>Mitgliederliste</span>
            <select
              disabled={istSchreibgeschuetzt}
              value={memberListVisibility}
              onChange={(e) => setMemberListVisibility(e.target.value as SpaceMemberListVisibility)}
              className="sl-input w-full px-3 py-2 text-xs disabled:opacity-60"
            >
              <option value="members">Für alle Mitglieder sichtbar</option>
              <option value="admins_only">Nur für Admins sichtbar</option>
            </select>
          </label>
        </div>

        {space.parentSpaceId && (
          <div className="space-y-3 border-t border-sl-border pt-3">
            <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-sl-primary">
              <span>Admins des übergeordneten Spaces automatisch übernehmen</span>
              <input
                type="checkbox"
                disabled={istSchreibgeschuetzt}
                checked={inheritParentAdmins}
                onChange={(e) => setInheritParentAdmins(e.target.checked)}
                className="accent-sl-accent"
              />
            </label>

            <label className="block space-y-1 text-xs text-sl-muted sm:max-w-xs">
              <span>Speichermodus</span>
              <select
                disabled={istSchreibgeschuetzt}
                value={storageMode}
                onChange={(e) => setStorageMode(e.target.value as SpaceStorageMode)}
                className="sl-input w-full px-3 py-2 text-xs disabled:opacity-60"
              >
                <option value="inherit_parent">Übergeordneten Speicherpool mitnutzen</option>
                <option value="own">Eigener Speicherpool</option>
              </select>
            </label>
          </div>
        )}

        <div className="space-y-2 border-t border-sl-border pt-3">
          <div className="text-xs text-sl-muted">Akzentfarbe</div>
          <div className="flex flex-wrap items-center gap-2">
            {AKZENT_PRESETS.map((farbe) => {
              const aktiv = accentColor.toLowerCase() === farbe.toLowerCase();
              return (
                <button
                  key={farbe}
                  type="button"
                  disabled={istSchreibgeschuetzt}
                  onClick={() => setAccentColor(farbe)}
                  aria-label={`Akzentfarbe ${farbe}`}
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-sl-sm border transition-transform disabled:opacity-50 ${
                    aktiv ? 'scale-105 border-sl-heading ring-2 ring-sl-ring' : 'border-sl-border'
                  }`}
                  style={{ backgroundColor: farbe }}
                >
                  {aktiv && <Check className="h-3.5 w-3.5 text-white" aria-hidden="true" />}
                </button>
              );
            })}
            <input
              type="color"
              disabled={istSchreibgeschuetzt}
              aria-label="Eigene Akzentfarbe wählen"
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value)}
              className="h-7 w-9 cursor-pointer rounded-sl-sm border border-sl-border bg-sl-canvas p-0.5 disabled:opacity-50"
            />
          </div>
        </div>

        {fehler && <p className="text-xs text-sl-danger-text">{fehler}</p>}
        {meldung && <p className="text-xs text-sl-success-text">{meldung}</p>}

        {!istSchreibgeschuetzt && (
          <div className="pt-1">
            <button
              type="submit"
              disabled={speichert}
              className="sl-btn-primary text-xs disabled:opacity-60"
            >
              {speichert ? 'Speichere…' : 'Änderungen speichern'}
            </button>
          </div>
        )}
      </form>

      {/* Aktive Arbeitsbereiche im Space */}
      {verfuegbareSpacePlugins.length > 0 && (
        <div className="sl-panel space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-sl-heading">Aktive Arbeitsbereiche</h2>
            <p className="mt-0.5 text-xs text-sl-muted">
              Lege fest, welche Funktionen für Mitglieder dieses Spaces verfügbar sind.
            </p>
          </div>
          <div className="divide-y divide-sl-border">
            {verfuegbareSpacePlugins.map((plugin) => {
              const direktAktiv = direktSet.has(plugin.manifest.id);
              const geerbtAktiv = !direktAktiv && geerbtSet.has(plugin.manifest.id);
              const busy = toggleBusyId === plugin.manifest.id;
              return (
                <div
                  key={plugin.manifest.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-sl-heading">
                      {plugin.manifest.name}
                    </div>
                    <p className="text-[11px] text-sl-muted">
                      {geerbtAktiv
                        ? 'Über übergeordneten Space aktiviert'
                        : plugin.manifest.kurzbeschreibung}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={istSchreibgeschuetzt || busy || geerbtAktiv}
                    onClick={() => void handleModulToggle(plugin.manifest.id, !direktAktiv)}
                    className={`rounded-sl-sm border px-3 py-1 text-xs font-medium whitespace-nowrap disabled:opacity-55 ${
                      direktAktiv || geerbtAktiv
                        ? 'border-sl-success/50 bg-sl-success/10 text-sl-success-text'
                        : 'border-sl-border bg-sl-canvas text-sl-muted hover:text-sl-heading'
                    }`}
                  >
                    {busy
                      ? 'Aktualisiere…'
                      : geerbtAktiv
                        ? 'Geerbt aktiv'
                        : direktAktiv
                          ? 'Aktiv'
                          : 'Aktivieren'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Kennzahlen & Speicherpool */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="sl-card">
          <div className="flex items-center gap-2 text-xs text-sl-muted">
            <FolderTree className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
            <span>Aktive Unter-Spaces</span>
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-sl-heading tabular-nums">
            {aktiveSubSpaces.length}
          </div>
        </div>

        <div className="sl-card">
          <div className="flex items-center gap-2 text-xs text-sl-muted">
            <Archive className="h-3.5 w-3.5 text-sl-subtle" aria-hidden="true" />
            <span>Archivierte Unter-Spaces</span>
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-sl-heading tabular-nums">
            {archivierteSubSpaces.length}
          </div>
        </div>

        <div className="sl-card">
          <div className="flex items-center gap-2 text-xs text-sl-muted">
            <HardDrive className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
            <span>Storage-Node</span>
          </div>
          <div className="mt-2 truncate font-mono text-sm font-semibold text-sl-heading">
            {speicher.nodeId}
          </div>
        </div>
      </div>

      {/* Direkte Unter-Spaces */}
      {(childSpaces.length > 0 || (space.status === 'ACTIVE' && space.depth < MAX_SPACE_DEPTH)) && (
        <div className="sl-panel space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-sl-heading">Unter-Spaces</h2>
            {space.status === 'ACTIVE' && space.depth < MAX_SPACE_DEPTH && (
              <button
                type="button"
                onClick={() => onNeuerSubspace(space.id)}
                className="sl-btn-secondary text-xs whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Unter-Space anlegen</span>
              </button>
            )}
          </div>
          {childSpaces.length === 0 ? (
            <p className="text-xs text-sl-muted">Noch keine Unter-Spaces angelegt.</p>
          ) : (
            <div className="divide-y divide-sl-border">
              {childSpaces.map((child) => (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => onSpaceWechseln(child.id)}
                  className="flex w-full items-center justify-between gap-3 py-2.5 text-left first:pt-0 last:pb-0 hover:text-sl-accent"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-sl-heading">{child.name}</div>
                    <div className="text-[11px] text-sl-muted">
                      {holeSpaceKindLabel(child.kind)}
                      {child.status === 'ARCHIVED' ? ' · Archiviert' : ''}
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-sl-subtle" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Space-Speicherpool */}
      <div className="sl-panel space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-sl-heading">Space-Speicherpool</h2>
          <span className="font-mono text-xs text-sl-primary tabular-nums">
            {speicher.istByoNode
              ? `${formatiereBytes(speicher.usedBytes)} · Eigener Speicher (BYO)`
              : `${formatiereBytes(speicher.usedBytes)} / ${
                  speicher.quotaBytes !== null ? formatiereBytes(speicher.quotaBytes) : 'Unbegrenzt'
                }${speicher.auslastungProzent !== null ? ` (${speicher.auslastungProzent} %)` : ''}`}
          </span>
        </div>

        {!speicher.istByoNode && speicher.quotaBytes !== null && (
          <div className="h-2 w-full overflow-hidden rounded-sl-sm bg-sl-canvas">
            <div
              className={`h-full transition-all ${
                speicher.hardLimitErreicht
                  ? 'bg-sl-danger'
                  : speicher.softLimitErreicht
                    ? 'bg-sl-accent'
                    : 'bg-sl-success'
              }`}
              style={{ width: `${balkenBreite}%` }}
            />
          </div>
        )}

        <p className="text-xs text-sl-muted">
          {speicher.istByoNode
            ? 'Dieser Space nutzt einen eigenen BYO-Storage-Node. Das System-Pool-Limit greift nicht.'
            : space.storageMode === 'inherit_parent'
              ? 'Dieser Space teilt sich den Speicherpool seines übergeordneten Spaces.'
              : `Ab ${speicher.softLimitPercent} % wird ein Warnbanner angezeigt; bei 100 % werden neue Uploads automatisch gestoppt, während Downloads und Lesefunktionen offen bleiben.`}
        </p>
      </div>

      {/* Lebenszyklus: Archivieren / Reaktivieren */}
      {space.status !== 'LOCKED' && (
        <div className="sl-panel flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-sl-heading">
              {space.status === 'ARCHIVED' ? 'Space reaktivieren' : 'Space archivieren'}
            </h2>
            <p className="text-xs text-sl-muted">
              {space.status === 'ARCHIVED'
                ? 'Reaktiviert diesen Space wieder für reguläre Änderungen.'
                : 'Archivierte Spaces bleiben im Lesemodus erhalten und können jederzeit reaktiviert werden.'}
            </p>
          </div>

          {space.status === 'ARCHIVED' ? (
            <button
              type="button"
              disabled={statusBusy}
              onClick={() => void handleStatusWechsel('ACTIVE')}
              className="sl-btn-primary text-xs whitespace-nowrap disabled:opacity-60"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{statusBusy ? 'Reaktiviere…' : 'Reaktivieren'}</span>
            </button>
          ) : archivBestaetigen ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleStatusWechsel('ARCHIVED')}
                className="rounded-sl-sm border border-sl-danger/60 bg-sl-danger/15 px-3 py-1.5 text-xs font-medium text-sl-danger-text hover:bg-sl-danger/25 whitespace-nowrap"
              >
                {statusBusy ? 'Archiviere…' : 'Jetzt archivieren'}
              </button>
              <button
                type="button"
                onClick={() => setArchivBestaetigen(false)}
                className="sl-btn-secondary text-xs whitespace-nowrap"
              >
                Abbrechen
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setArchivBestaetigen(true)}
              className="sl-btn-secondary text-xs whitespace-nowrap"
            >
              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Archivieren</span>
            </button>
          )}
        </div>
      )}

      {!hatSpaceAdminPlugins && (
        <div className="sl-panel text-xs leading-relaxed text-sl-muted">
          Für erweiterte Mitgliederverwaltung, Rollen-Zuweisungen, Tags und Einladungslinks kann
          ein Organisations-Modul in der System-Administration installiert werden.
        </div>
      )}
    </section>
  );
}
