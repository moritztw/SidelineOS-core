import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowUpCircle,
  HardDrive,
  KeyRound,
  PackagePlus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserX,
  Users,
  Wrench,
} from 'lucide-react';
import {
  PRIVILEGIERTE_CAPABILITY_BESCHREIBUNGEN,
  istPrivilegierteCapability,
  type CoreStorageDefaultQuota,
  type PrivilegiertePluginPermission,
} from '../../sdk/plugin.ts';
import { STANDARD_THEME_REF, type VerfuegbaresThemeEintrag } from '../../shared/theme.ts';
import type {
  BenutzerKonto,
  ClubSpeicherStatus,
  RegistrierungsModus,
  WartungsModusStatus,
} from '../../shared/types.ts';
import {
  CoreApiError,
  coreApi,
  type CoreUpdatePreFlightDTO,
  type CoreUpdateStatusDTO,
  type GitHubReleaseCheckDTO,
  type InstalliertesPluginDTO,
  type SystemStatusDTO,
} from '../apiClient.ts';
import { formatiereBytes } from '../layout/SystemBanner.tsx';
import { ThemeGallery } from '../theme/ThemeGallery.tsx';

interface SystemRecoveryPanelProps {
  aktuellerUserUuid?: string;
  verfuegbareThemes: VerfuegbaresThemeEintrag[];
  teamAkzentFarbe?: string | null;
  previewThemeRef?: string | null;
  onPreviewThemeWechseln?: (themeRef: string | null) => void;
  onSystemGeaendert: () => Promise<void>;
}

const MB_BYTES = 1024 * 1024;

function bytesZuMbEingabe(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '';
  return String(Math.round(bytes / MB_BYTES));
}

function mbEingabeZuBytes(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  const mb = Number(clean);
  if (!Number.isFinite(mb) || mb < 0) return 0;
  return Math.round(mb * MB_BYTES);
}

/**
 * Minimaler Core-Notfall- & System-Admin (`/admin/system/recovery`):
 * - Systemstatus, Wartungsmodus & Privilege-Separated Core-Updates (#34)
 * - `.tar.gz`-Archiv-Installer, Blue/Green-Upgrade & Rollback, Capabilities (#32)
 * - Registrierungs-Policy, minimale Benutzerverwaltung & persönlicher User-Storage-Pool (#31)
 * - Instanz-Theme & reine Speicher-Metadaten (strikt ohne Vereinsinhalte #23)
 */
export function SystemRecoveryPanel({
  aktuellerUserUuid,
  verfuegbareThemes,
  teamAkzentFarbe,
  previewThemeRef,
  onPreviewThemeWechseln,
  onSystemGeaendert,
}: SystemRecoveryPanelProps) {
  const [status, setStatus] = useState<SystemStatusDTO | null>(null);
  const [auswahlInstanzTheme, setAuswahlInstanzTheme] = useState<string>(STANDARD_THEME_REF);
  const [plugins, setPlugins] = useState<InstalliertesPluginDTO[]>([]);
  const [clubsSpeicher, setClubsSpeicher] = useState<
    Array<{ id: string; slug: string; name: string; speicher: ClubSpeicherStatus }>
  >([]);
  const [defaultQuota, setDefaultQuota] = useState<CoreStorageDefaultQuota | null>(null);

  // #34 Wartung & Core-Update
  const [maintenance, setMaintenance] = useState<WartungsModusStatus>({
    aktiv: false,
    nachricht: '',
    voraussichtlichesEnde: null,
  });
  const [wartungsNachricht, setWartungsNachricht] = useState('');
  const [preFlight, setPreFlight] = useState<CoreUpdatePreFlightDTO | null>(null);
  const [updateStatus, setUpdateStatus] = useState<CoreUpdateStatusDTO>({ state: 'idle' });
  const [releaseCheck, setReleaseCheck] = useState<GitHubReleaseCheckDTO | null>(null);
  const [updateZielRef, setUpdateZielRef] = useState('');
  const [prueftUpdate, setPrueftUpdate] = useState(false);

  // #31 Registrierung & Benutzer
  const [registrationMode, setRegistrationMode] = useState<RegistrierungsModus>('invite_only');
  const [benutzerListe, setBenutzerListe] = useState<BenutzerKonto[]>([]);
  const [defaultUserQuotaMb, setDefaultUserQuotaMb] = useState<string>('0');
  const [userQuotaEingaben, setUserQuotaEingaben] = useState<Record<string, string>>({});
  const [erzeugterResetToken, setErzeugterResetToken] = useState<{
    benutzername: string;
    token: string;
    gueltigBis: string;
  } | null>(null);
  const [loeschBestaetigungUuid, setLoeschBestaetigungUuid] = useState<string | null>(null);

  // #32 Plugin-Installer, Upgrade & Rollback
  const [archiveUrl, setArchiveUrl] = useState('');
  const [autoEnable, setAutoEnable] = useState(true);
  const [upgradeOffenFuer, setUpgradeOffenFuer] = useState<string | null>(null);
  const [upgradeUrl, setUpgradeUrl] = useState('');
  const [rollbackBestaetigungFuer, setRollbackBestaetigungFuer] = useState<string | null>(null);

  const [laedt, setLaedt] = useState(true);
  const [aktionLaeuft, setAktionLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  const ladeDaten = useCallback(async () => {
    setLaedt(true);
    setFehler(null);
    try {
      const [statusRes, pluginsRes, clubsRes, maintRes, usersRes] = await Promise.all([
        coreApi.holeSystemStatus(),
        coreApi.listeSystemPlugins(),
        coreApi.listeClubsSpeicher(),
        coreApi.holeWartungUndUpdate(),
        coreApi.listeSystemBenutzer(),
      ]);
      setStatus(statusRes);
      setAuswahlInstanzTheme(statusRes.instanzTheme || STANDARD_THEME_REF);
      setPlugins(pluginsRes.plugins);
      setClubsSpeicher(clubsRes.clubs);
      setDefaultQuota(clubsRes.defaultQuota ?? null);

      setMaintenance(maintRes.maintenance);
      setWartungsNachricht(maintRes.maintenance.nachricht ?? '');
      setPreFlight(maintRes.preFlight);
      setUpdateStatus(maintRes.updateStatus);

      setRegistrationMode(statusRes.registrationMode ?? 'invite_only');
      setBenutzerListe(usersRes.users);
      setDefaultUserQuotaMb(bytesZuMbEingabe(usersRes.defaultUserQuota.defaultQuotaBytes));
      const nextMap: Record<string, string> = {};
      for (const u of usersRes.users) {
        nextMap[u.uuid] = bytesZuMbEingabe(u.speicher?.quotaBytes ?? 0);
      }
      setUserQuotaEingaben(nextMap);
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Systemdaten nicht ladbar.');
    } finally {
      setLaedt(false);
    }
  }, []);

  useEffect(() => {
    void ladeDaten();
  }, [ladeDaten]);

  const dateiZuBase64 = async (file: File): Promise<string> => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  };

  const installiereVonUrl = async (e: FormEvent) => {
    e.preventDefault();
    if (!archiveUrl.trim()) return;
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await coreApi.installierePluginArchiv({
        archiveUrl: archiveUrl.trim(),
        autoEnable,
      });
      setArchiveUrl('');
      setMeldung(`Plugin "${res.plugin.pluginId}" v${res.plugin.version} installiert.`);
      await ladeDaten();
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Archiv-Installation fehlgeschlagen.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const installiereVonDatei = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await coreApi.installierePluginArchiv({
        archiveBase64: await dateiZuBase64(file),
        fileName: file.name,
        autoEnable,
      });
      setMeldung(`Plugin "${res.plugin.pluginId}" v${res.plugin.version} installiert.`);
      await ladeDaten();
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Datei-Installation fehlgeschlagen.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const upgradePluginVonUrl = async (pluginId: string) => {
    if (!upgradeUrl.trim()) return;
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await coreApi.upgradeSystemPlugin(pluginId, {
        archiveUrl: upgradeUrl.trim(),
      });
      setUpgradeOffenFuer(null);
      setUpgradeUrl('');
      const pendingHinweis =
        res.upgrade.pendingCapabilities.length > 0
          ? ` Neue Capabilities warten auf Freigabe: ${res.upgrade.pendingCapabilities.join(', ')}.`
          : '';
      setMeldung(
        `Plugin "${pluginId}" atomar von v${res.upgrade.previousVersion} auf v${res.upgrade.version} aktualisiert.${pendingHinweis}`
      );
      await ladeDaten();
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Plugin-Upgrade fehlgeschlagen.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const upgradePluginVonDatei = async (pluginId: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await coreApi.upgradeSystemPlugin(pluginId, {
        archiveBase64: await dateiZuBase64(file),
        fileName: file.name,
      });
      setUpgradeOffenFuer(null);
      const pendingHinweis =
        res.upgrade.pendingCapabilities.length > 0
          ? ` Neue Capabilities warten auf Freigabe: ${res.upgrade.pendingCapabilities.join(', ')}.`
          : '';
      setMeldung(
        `Plugin "${pluginId}" atomar von v${res.upgrade.previousVersion} auf v${res.upgrade.version} aktualisiert.${pendingHinweis}`
      );
      await ladeDaten();
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Plugin-Upgrade fehlgeschlagen.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const fuehrePluginRollbackAus = async (pluginId: string) => {
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await coreApi.rollbackSystemPlugin(pluginId);
      setRollbackBestaetigungFuer(null);
      setMeldung(
        `Plugin "${pluginId}" auf v${res.rollback.version} zurückgesetzt. ${res.rollback.dbHinweis}`
      );
      await ladeDaten();
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Plugin-Rollback fehlgeschlagen.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const togglePluginAktiv = async (plugin: InstalliertesPluginDTO) => {
    setAktionLaeuft(true);
    setFehler(null);
    try {
      await coreApi.aktualisiereSystemPlugin(plugin.pluginId, {
        enabledGlobally: !plugin.enabledGlobally,
      });
      await ladeDaten();
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Statuswechsel fehlgeschlagen.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const toggleCapability = async (
    plugin: InstalliertesPluginDTO,
    cap: PrivilegiertePluginPermission
  ) => {
    setAktionLaeuft(true);
    setFehler(null);
    const aktuell = new Set(plugin.approvedCapabilities);
    if (aktuell.has(cap)) aktuell.delete(cap);
    else aktuell.add(cap);
    try {
      await coreApi.aktualisiereSystemPlugin(plugin.pluginId, {
        approvedCapabilities: Array.from(aktuell),
      });
      await ladeDaten();
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Freigabe fehlgeschlagen.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const deinstalliere = async (pluginId: string) => {
    setAktionLaeuft(true);
    setFehler(null);
    try {
      await coreApi.deinstalliereSystemPlugin(pluginId);
      setMeldung(`Plugin "${pluginId}" wurde deinstalliert.`);
      await ladeDaten();
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Deinstallation fehlgeschlagen.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  // ---- #34 Wartungsmodus & Core-Updates ----

  const speichereWartungsModus = async (naechsterAktiv: boolean) => {
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await coreApi.setzeWartungsModus({
        aktiv: naechsterAktiv,
        nachricht: wartungsNachricht,
      });
      setMaintenance(res.maintenance);
      setMeldung(
        res.maintenance.aktiv
          ? 'Wartungsmodus aktiviert. Reguläre Nutzer erhalten HTTP 503.'
          : 'Wartungsmodus deaktiviert. Instanz ist wieder regulär erreichbar.'
      );
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Wartungsmodus konnte nicht geändert werden.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const pruefeUpdates = async () => {
    setPrueftUpdate(true);
    setFehler(null);
    try {
      const res = await coreApi.pruefeCoreUpdates(true);
      setReleaseCheck(res.release);
      setPreFlight(res.preFlight);
      setUpdateStatus(res.updateStatus);
      if (res.release.latestTag && !updateZielRef) {
        setUpdateZielRef(res.release.latestTag);
      }
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Update-Prüfung fehlgeschlagen.');
    } finally {
      setPrueftUpdate(false);
    }
  };

  const starteCoreUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!updateZielRef.trim()) return;
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await coreApi.starteCoreUpdate(updateZielRef.trim());
      setUpdateStatus(res.status);
      setMaintenance(res.maintenance);
      setMeldung(
        `Core-Update auf "${updateZielRef.trim()}" gestartet. Wartungsmodus aktiv; systemd-Helper führt den 2-Stufen-Bootstrap aus.`
      );
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Core-Update konnte nicht ausgelöst werden.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  // ---- #31 Registrierungsmodus & Benutzer ----

  const aendereRegistrierungsModus = async (modus: RegistrierungsModus) => {
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await coreApi.setzeRegistrierungsModus(modus);
      setRegistrationMode(res.registrationMode);
      setMeldung(`Registrierungs-Modus auf "${res.registrationMode}" aktualisiert.`);
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Registrierungs-Modus konnte nicht gespeichert werden.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const speichereUserStandardQuota = async (e: FormEvent) => {
    e.preventDefault();
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const bytes = mbEingabeZuBytes(defaultUserQuotaMb);
      await coreApi.setzeUserStandardQuota({ defaultQuotaBytes: bytes });
      setMeldung(
        `Standard-Speicherlimit für neue Benutzer auf ${bytes === null ? 'Unbegrenzt' : formatiereBytes(bytes)} gesetzt.`
      );
      await ladeDaten();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Standard-Quota konnte nicht gespeichert werden.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const toggleBenutzerStatus = async (user: BenutzerKonto) => {
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    const naechster = user.accountStatus === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    try {
      await coreApi.aktualisiereSystemBenutzer(user.uuid, { accountStatus: naechster });
      setMeldung(
        naechster === 'SUSPENDED'
          ? `Benutzer @${user.benutzername} wurde gesperrt (aktive Sessions beendet).`
          : `Benutzer @${user.benutzername} wurde wieder aktiviert.`
      );
      await ladeDaten();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Kontostatus konnte nicht geändert werden.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const erzeugeResetToken = async (user: BenutzerKonto) => {
    setAktionLaeuft(true);
    setFehler(null);
    try {
      const res = await coreApi.erzeugePasswortResetToken(user.uuid);
      setErzeugterResetToken({
        benutzername: user.benutzername,
        token: res.token,
        gueltigBis: res.gueltigBis,
      });
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Reset-Token konnte nicht erzeugt werden.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const speichereUserQuota = async (user: BenutzerKonto) => {
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const bytes = mbEingabeZuBytes(userQuotaEingaben[user.uuid] ?? '');
      await coreApi.setzeUserSpeicherQuota(user.uuid, bytes);
      setMeldung(
        `Persönliches Speicherlimit für @${user.benutzername} auf ${bytes === null ? 'Unbegrenzt' : formatiereBytes(bytes)} gesetzt.`
      );
      await ladeDaten();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Benutzer-Quota konnte nicht gespeichert werden.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  const loescheBenutzer = async (user: BenutzerKonto) => {
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      await coreApi.loescheSystemBenutzer(user.uuid);
      setLoeschBestaetigungUuid(null);
      setMeldung(`Benutzerkonto @${user.benutzername} wurde DSGVO-konform gelöscht.`);
      await ladeDaten();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Benutzer konnte nicht gelöscht werden.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  // ---- Theme ----

  const waehleInstanzThemeVorschau = (theme: string) => {
    setAuswahlInstanzTheme(theme);
    setMeldung(null);
    setFehler(null);
    if (!onPreviewThemeWechseln) return;
    if (status && theme === status.instanzTheme) {
      onPreviewThemeWechseln(null);
      return;
    }
    onPreviewThemeWechseln(theme);
  };

  const verwerfeInstanzThemeVorschau = () => {
    setAuswahlInstanzTheme(status?.instanzTheme || STANDARD_THEME_REF);
    onPreviewThemeWechseln?.(null);
  };

  const speichereInstanzTheme = async () => {
    setAktionLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      await coreApi.setzeInstanzTheme(auswahlInstanzTheme);
      setMeldung('Instanz-Standard-Theme wurde gespeichert.');
      await ladeDaten();
      await onSystemGeaendert();
    } catch (err) {
      setFehler(err instanceof CoreApiError ? err.message : 'Theme-Update fehlgeschlagen.');
    } finally {
      setAktionLaeuft(false);
    }
  };

  if (laedt && !status) {
    return <p className="text-xs text-sl-muted">Lade Systemstatus…</p>;
  }

  return (
    <section className="max-w-5xl space-y-6">
      <header className="border-b border-sl-border pb-4">
        <h1 className="font-display text-lg font-semibold text-sl-heading">
          Notfall-Administration & Systemstatus
        </h1>
        <p className="mt-1 text-xs text-sl-muted">
          Core-Basisverwaltung für Plugins, Updates, Wartungsmodus, Registrierung und
          System-Metadaten (strikt ohne Zugriff auf Vereinsinhalte).
        </p>
      </header>

      {fehler && (
        <div
          role="alert"
          className="rounded-md border border-sl-danger/50 bg-sl-danger/10 px-4 py-2.5 text-xs text-sl-danger-text"
        >
          {fehler}
        </div>
      )}
      {meldung && (
        <div
          role="status"
          className="rounded-md border border-sl-success/50 bg-sl-success/10 px-4 py-2.5 text-xs text-sl-success-text"
        >
          {meldung}
        </div>
      )}

      {/* Status-Kennzahlen */}
      {status && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="sl-card">
            <div className="text-[11px] text-sl-subtle">Core / SDK</div>
            <div className="mt-1.5 font-mono text-sm font-semibold text-sl-heading tabular-nums">
              v{status.coreVersion} / SDK {status.sdkVersion}
            </div>
          </div>
          <div className="sl-card">
            <div className="text-[11px] text-sl-subtle">Datenbank</div>
            <div className="mt-1.5 font-mono text-sm font-semibold text-sl-heading">
              {status.dbDialekt}
            </div>
          </div>
          <div className="sl-card">
            <div className="text-[11px] text-sl-subtle">Storage-Provider</div>
            <div className="mt-1.5 truncate font-mono text-sm font-semibold text-sl-heading">
              {status.storageProvider.konfiguriert
                ? status.storageProvider.pluginId
                : 'Nicht installiert'}
            </div>
          </div>
          <div className="sl-card">
            <div className="text-[11px] text-sl-subtle">Plugins aktiv</div>
            <div className="mt-1.5 font-mono text-sm font-semibold text-sl-heading tabular-nums">
              {status.pluginsAktiv} / {status.pluginsGesamt}
            </div>
          </div>
        </div>
      )}

      {/* Wartungsmodus & Core-Self-Update (#34) */}
      <div className="sl-panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-sl-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-sl-heading">
              Wartungsmodus & Core-Updates
            </h2>
          </div>
          <button
            type="button"
            disabled={aktionLaeuft}
            onClick={() => void speichereWartungsModus(!maintenance.aktiv)}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
              maintenance.aktiv
                ? 'border-sl-warning/60 bg-sl-warning/15 text-sl-warning-text'
                : 'border-sl-border bg-sl-canvas text-sl-muted hover:text-sl-heading'
            }`}
          >
            {maintenance.aktiv ? 'Wartungsmodus deaktivieren' : 'Wartungsmodus aktivieren'}
          </button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={wartungsNachricht}
            onChange={(e) => setWartungsNachricht(e.target.value)}
            placeholder="Optionale Wartungsnachricht für Nutzer (z. B. Geplantes Update, Dauer ca. 5 Min.)"
            className="sl-input flex-1 px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={aktionLaeuft}
            onClick={() => void speichereWartungsModus(maintenance.aktiv)}
            className="sl-btn-secondary text-xs whitespace-nowrap"
          >
            Nachricht speichern
          </button>
        </div>

        <div className="border-t border-sl-border pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-sl-muted">
              {preFlight ? (
                <span>
                  Umgebung: <span className="font-mono text-sl-primary">{preFlight.umgebung}</span> —{' '}
                  {preFlight.grund}
                </span>
              ) : (
                'Prüfe Update-Umgebung…'
              )}
            </div>
            <button
              type="button"
              disabled={prueftUpdate}
              onClick={() => void pruefeUpdates()}
              className="sl-btn-secondary text-xs whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${prueftUpdate ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Auf Updates prüfen</span>
            </button>
          </div>

          {releaseCheck && (
            <div className="rounded-md border border-sl-border bg-sl-canvas p-3 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-sl-heading">
                  {releaseCheck.updateAvailable
                    ? `Neue Version verfügbar: ${releaseCheck.latestTag} (aktuell v${releaseCheck.currentVersion})`
                    : releaseCheck.latestTag
                      ? `Core ist aktuell (v${releaseCheck.currentVersion}, neuestes Release: ${releaseCheck.latestTag})`
                      : `Aktuell v${releaseCheck.currentVersion}`}
                </span>
                {releaseCheck.releaseUrl && (
                  <a
                    href={releaseCheck.releaseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sl-accent hover:text-sl-accent-hover"
                  >
                    Release-Notes öffnen
                  </a>
                )}
              </div>
              {releaseCheck.fehler && (
                <p className="text-sl-muted">{releaseCheck.fehler}</p>
              )}
            </div>
          )}

          <form onSubmit={starteCoreUpdate} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={updateZielRef}
              onChange={(e) => setUpdateZielRef(e.target.value)}
              placeholder="Ziel-Ref (z. B. v0.3.0, main oder dev)"
              disabled={!preFlight?.unterstuetzt || aktionLaeuft}
              className="sl-input flex-1 px-3 py-2 font-mono text-xs disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!preFlight?.unterstuetzt || aktionLaeuft || !updateZielRef.trim()}
              className="sl-btn-primary text-xs whitespace-nowrap disabled:opacity-50"
            >
              Core-Update starten (2-Stufen-Bootstrap)
            </button>
          </form>

          {updateStatus.state !== 'idle' && (
            <div className="rounded-md border border-sl-border bg-sl-canvas p-3 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-semibold text-sl-heading">
                  Update-Status: {updateStatus.state}
                  {updateStatus.targetRef ? ` (${updateStatus.targetRef})` : ''}
                </span>
                {updateStatus.finishedAt && (
                  <span className="font-mono text-[11px] text-sl-subtle">
                    {updateStatus.finishedAt}
                  </span>
                )}
              </div>
              {updateStatus.message && <p className="text-sl-muted">{updateStatus.message}</p>}
              {updateStatus.logTail && (
                <pre className="max-h-40 overflow-auto rounded border border-sl-border bg-sl-surface p-2 font-mono text-[11px] text-sl-muted whitespace-pre-wrap">
                  {updateStatus.logTail}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Minimaler .tar.gz Archiv-Installer */}
      <div className="sl-panel space-y-4">
        <div className="flex items-center gap-2">
          <PackagePlus className="h-4 w-4 text-sl-accent" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-sl-heading">
            Plugin aus `.tar.gz`-Archiv installieren
          </h2>
        </div>

        <form onSubmit={installiereVonUrl} className="flex flex-col gap-3 sm:flex-row">
          <input
            type="url"
            value={archiveUrl}
            onChange={(e) => setArchiveUrl(e.target.value)}
            placeholder="https://github.com/.../releases/download/.../plugin.tar.gz"
            className="sl-input flex-1 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={aktionLaeuft || !archiveUrl.trim()}
            className="sl-btn-primary text-xs disabled:opacity-50 whitespace-nowrap"
          >
            Von URL installieren
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-sl-border pt-3 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sl-primary hover:text-sl-heading">
            <span className="sl-btn-secondary py-1.5 text-xs">
              Lokale `.tar.gz` hochladen
            </span>
            <input
              type="file"
              accept=".tar.gz,.tgz,application/gzip"
              onChange={installiereVonDatei}
              disabled={aktionLaeuft}
              className="hidden"
            />
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sl-muted">
            <input
              type="checkbox"
              checked={autoEnable}
              onChange={(e) => setAutoEnable(e.target.checked)}
              className="accent-sl-accent"
            />
            <span>Nach Installation global aktivieren</span>
          </label>
        </div>
      </div>

      {/* Installierte Plugins inkl. Blue/Green-Upgrade, Rollback & Capabilities (#32) */}
      <div className="sl-panel space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-sl-heading">Installierte Plugins</h2>
          <span className="font-mono text-xs text-sl-subtle tabular-nums">
            {plugins.length} gesamt
          </span>
        </div>

        {plugins.length === 0 ? (
          <p className="text-xs text-sl-muted">
            Noch keine Plugins installiert. Installiere z. B. <span className="font-mono">SidelineOS-org-admin</span>,{' '}
            <span className="font-mono">SidelineOS-storage-s3</span> oder{' '}
            <span className="font-mono">SidelineOS-plugin-store</span> als `.tar.gz`.
          </p>
        ) : (
          <div className="divide-y divide-sl-border">
            {plugins.map((plugin) => {
              const angefordertePrivilegien = plugin.manifest.permissions.filter(
                istPrivilegierteCapability
              );
              const pendingCaps = plugin.pendingCapabilities ?? [];
              const upgradeOffen = upgradeOffenFuer === plugin.pluginId;
              const rollbackOffen = rollbackBestaetigungFuer === plugin.pluginId;

              return (
                <div key={plugin.pluginId} className="py-4 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-sl-heading">
                          {plugin.manifest.name}
                        </span>
                        <span className="font-mono text-xs text-sl-subtle">
                          {plugin.pluginId} · v{plugin.version}
                        </span>
                        {plugin.previousVersion && (
                          <span className="font-mono text-[11px] text-sl-subtle">
                            (Vorversion: v{plugin.previousVersion})
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-sl-muted">
                        {plugin.manifest.kurzbeschreibung}
                      </p>
                      {pendingCaps.length > 0 && (
                        <p className="mt-1 text-xs text-sl-warning-text">
                          Neue Capabilities nach Upgrade warten auf Freigabe:{' '}
                          <span className="font-mono">{pendingCaps.join(', ')}</span>
                        </p>
                      )}
                      {plugin.lastError && (
                        <p className="mt-1 text-xs text-sl-danger-text">
                          Fehler: {plugin.lastError}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={aktionLaeuft}
                        onClick={() => {
                          setUpgradeOffenFuer(upgradeOffen ? null : plugin.pluginId);
                          setRollbackBestaetigungFuer(null);
                          setUpgradeUrl('');
                        }}
                        className="sl-btn-secondary py-1.5 text-xs"
                      >
                        <ArrowUpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Upgrade</span>
                      </button>

                      {plugin.previousVersion && (
                        <button
                          type="button"
                          disabled={aktionLaeuft}
                          onClick={() => {
                            setRollbackBestaetigungFuer(rollbackOffen ? null : plugin.pluginId);
                            setUpgradeOffenFuer(null);
                          }}
                          className="sl-btn-secondary py-1.5 text-xs"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Rollback</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={aktionLaeuft}
                        onClick={() => togglePluginAktiv(plugin)}
                        className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                          plugin.enabledGlobally
                            ? 'border-sl-success/50 bg-sl-success/10 text-sl-success-text'
                            : 'border-sl-border bg-sl-canvas text-sl-muted hover:text-sl-heading'
                        }`}
                      >
                        {plugin.enabledGlobally ? 'Aktiv' : 'Deaktiviert'}
                      </button>
                      <button
                        type="button"
                        disabled={aktionLaeuft}
                        onClick={() => deinstalliere(plugin.pluginId)}
                        aria-label={`${plugin.manifest.name} deinstallieren`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-sl-border text-sl-muted hover:border-sl-danger hover:text-sl-danger-text"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Inline Blue/Green-Upgrade-Drawer (#32) */}
                  {upgradeOffen && (
                    <div className="rounded-md border border-sl-border bg-sl-canvas p-3 space-y-2.5 text-xs">
                      <div className="font-medium text-sl-heading">
                        Atomares Blue/Green-Upgrade für {plugin.pluginId}
                      </div>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          type="url"
                          value={upgradeUrl}
                          onChange={(e) => setUpgradeUrl(e.target.value)}
                          placeholder="https://github.com/.../plugin-neu.tar.gz"
                          className="sl-input flex-1 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={aktionLaeuft || !upgradeUrl.trim()}
                          onClick={() => void upgradePluginVonUrl(plugin.pluginId)}
                          className="sl-btn-primary py-1.5 text-xs whitespace-nowrap disabled:opacity-50"
                        >
                          Upgrade von URL
                        </button>
                        <label className="sl-btn-secondary cursor-pointer py-1.5 text-xs whitespace-nowrap">
                          <span>Lokale `.tar.gz`</span>
                          <input
                            type="file"
                            accept=".tar.gz,.tgz,application/gzip"
                            onChange={(e) => void upgradePluginVonDatei(plugin.pluginId, e)}
                            disabled={aktionLaeuft}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>
                  )}

                  {/* Inline Rollback-Bestätigung (#32) */}
                  {rollbackOffen && plugin.previousVersion && (
                    <div className="rounded-md border border-sl-warning/50 bg-sl-warning/10 p-3 text-xs space-y-2">
                      <p className="text-sl-primary">
                        Wirklich auf <span className="font-mono">v{plugin.previousVersion}</span>{' '}
                        zurückrollen? Hinweis: Bereits ausgeführte Plugin-Datenbankmigrationen
                        bleiben vorwärtskompatibel bestehen (kein automatischer Schema-Downgrade).
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={aktionLaeuft}
                          onClick={() => void fuehrePluginRollbackAus(plugin.pluginId)}
                          className="sl-btn-primary py-1 text-xs"
                        >
                          Jetzt zurückrollen
                        </button>
                        <button
                          type="button"
                          onClick={() => setRollbackBestaetigungFuer(null)}
                          className="sl-btn-secondary py-1 text-xs"
                        >
                          Abbrechen
                        </button>
                      </div>
                    </div>
                  )}

                  {angefordertePrivilegien.length > 0 && (
                    <div className="rounded-md border border-sl-border bg-sl-canvas p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sl-warning-text">
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Privilegierte Capabilities (explizite Freigabe erforderlich)</span>
                      </div>
                      <div className="flex flex-col gap-2">
                        {angefordertePrivilegien.map((cap) => {
                          const freigegeben = plugin.approvedCapabilities.includes(cap);
                          const wartet = pendingCaps.includes(cap);
                          const beschreibung = PRIVILEGIERTE_CAPABILITY_BESCHREIBUNGEN[cap]?.de;
                          return (
                            <label
                              key={cap}
                              className="inline-flex cursor-pointer items-start gap-2 text-[11px] text-sl-primary"
                            >
                              <input
                                type="checkbox"
                                checked={freigegeben}
                                disabled={aktionLaeuft}
                                onChange={() => toggleCapability(plugin, cap)}
                                className="mt-0.5 accent-sl-accent"
                              />
                              <span>
                                <span className="font-mono font-semibold text-sl-heading">
                                  {cap}
                                </span>
                                {wartet && (
                                  <span className="ml-1.5 font-mono text-[10px] text-sl-warning-text">
                                    [NEU]
                                  </span>
                                )}
                                {beschreibung && (
                                  <span className="ml-1.5 text-sl-muted">— {beschreibung}</span>
                                )}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Registrierung & Minimale Sysadmin-Benutzerverwaltung (#31) */}
      <div className="sl-panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-sl-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-sl-heading">
              Registrierung & Benutzerverwaltung
            </h2>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label className="text-sl-muted" htmlFor="reg-mode-select">
              Registrierungs-Modus:
            </label>
            <select
              id="reg-mode-select"
              value={registrationMode}
              disabled={aktionLaeuft}
              onChange={(e) => void aendereRegistrierungsModus(e.target.value as RegistrierungsModus)}
              className="sl-input px-2.5 py-1.5 text-xs"
            >
              <option value="invite_only">Nur per Einladung (Standard)</option>
              <option value="open">Offen (Selbstregistrierung /register)</option>
              <option value="closed">Geschlossen</option>
            </select>
          </div>
        </div>

        {/* Globales Standard-User-Storage-Quota (Startwert 0 MB) */}
        <form
          onSubmit={speichereUserStandardQuota}
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-sl-border bg-sl-canvas px-3 py-2.5 text-xs"
        >
          <span className="text-sl-muted">
            Standard-Speicherlimit für neue Benutzer („Mein Bereich“, <span className="font-mono">0</span> = Uploads gesperrt, leer = unbegrenzt):
          </span>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              value={defaultUserQuotaMb}
              onChange={(e) => setDefaultUserQuotaMb(e.target.value)}
              placeholder="Unbegrenzt"
              className="sl-input w-28 px-2.5 py-1 font-mono text-xs"
            />
            <span className="font-mono text-sl-subtle">MB</span>
            <button
              type="submit"
              disabled={aktionLaeuft}
              className="sl-btn-secondary py-1 text-xs"
            >
              Speichern
            </button>
          </div>
        </form>

        {erzeugterResetToken && (
          <div
            role="status"
            className="rounded-md border border-sl-accent/50 bg-sl-canvas p-3 text-xs space-y-1"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-sl-heading">
                Einmal-Passwort-Reset-Token für @{erzeugterResetToken.benutzername}
              </span>
              <button
                type="button"
                onClick={() => setErzeugterResetToken(null)}
                className="text-[11px] text-sl-muted hover:text-sl-heading"
              >
                Schließen
              </button>
            </div>
            <p className="font-mono text-sl-accent select-all break-all">
              {erzeugterResetToken.token}
            </p>
            <p className="text-[11px] text-sl-subtle">
              Gültig bis {erzeugterResetToken.gueltigBis}. Einlösbar auf der Login-Seite unter „Reset-Token einlösen“.
            </p>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="sl-table text-xs">
            <thead>
              <tr>
                <th className="py-2 pr-3 font-medium">Benutzer</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Persönl. Speicher (MB)</th>
                <th className="py-2 font-medium text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody>
              {benutzerListe.map((u) => {
                const istGesperrt = u.accountStatus === 'SUSPENDED';
                const istSelbst = u.uuid === aktuellerUserUuid;
                return (
                  <tr key={u.uuid}>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-sl-heading">
                        {u.vollerName}{' '}
                        {u.istSysadmin && (
                          <span className="font-mono text-[10px] text-sl-accent">SYSADMIN</span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-sl-subtle">
                        @{u.benutzername} · {u.email}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`font-mono text-[11px] ${
                          istGesperrt ? 'text-sl-danger-text' : 'text-sl-success-text'
                        }`}
                      >
                        {istGesperrt ? 'GESPERRT' : 'AKTIV'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] text-sl-subtle tabular-nums">
                          {formatiereBytes(u.speicher?.usedBytes ?? 0)} /
                        </span>
                        <input
                          type="number"
                          min={0}
                          value={userQuotaEingaben[u.uuid] ?? ''}
                          onChange={(e) =>
                            setUserQuotaEingaben((prev) => ({ ...prev, [u.uuid]: e.target.value }))
                          }
                          placeholder="∞"
                          aria-label={`Speicherlimit in MB für ${u.benutzername}`}
                          className="sl-input w-20 px-2 py-1 font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          disabled={aktionLaeuft}
                          onClick={() => void speichereUserQuota(u)}
                          className="text-[11px] font-medium text-sl-accent hover:text-sl-accent-hover"
                        >
                          OK
                        </button>
                      </div>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={aktionLaeuft}
                          onClick={() => void erzeugeResetToken(u)}
                          title="Einmal-Passwort-Reset-Token erzeugen"
                          className="inline-flex h-7 items-center gap-1 rounded border border-sl-border px-2 text-[11px] text-sl-muted hover:text-sl-heading"
                        >
                          <KeyRound className="h-3 w-3" aria-hidden="true" />
                          <span>Reset</span>
                        </button>

                        {!istSelbst && (
                          <button
                            type="button"
                            disabled={aktionLaeuft}
                            onClick={() => void toggleBenutzerStatus(u)}
                            title={istGesperrt ? 'Konto aktivieren' : 'Konto sperren'}
                            className="inline-flex h-7 items-center gap-1 rounded border border-sl-border px-2 text-[11px] text-sl-muted hover:text-sl-heading"
                          >
                            {istGesperrt ? (
                              <>
                                <UserCheck className="h-3 w-3 text-sl-success-text" aria-hidden="true" />
                                <span>Aktivieren</span>
                              </>
                            ) : (
                              <>
                                <UserX className="h-3 w-3 text-sl-warning-text" aria-hidden="true" />
                                <span>Sperren</span>
                              </>
                            )}
                          </button>
                        )}

                        {!istSelbst &&
                          (loeschBestaetigungUuid === u.uuid ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={aktionLaeuft}
                                onClick={() => void loescheBenutzer(u)}
                                className="rounded border border-sl-danger/60 bg-sl-danger/15 px-2 py-1 text-[11px] font-medium text-sl-danger-text"
                              >
                                Endgültig löschen
                              </button>
                              <button
                                type="button"
                                onClick={() => setLoeschBestaetigungUuid(null)}
                                className="px-1.5 py-1 text-[11px] text-sl-muted"
                              >
                                Abbruch
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={aktionLaeuft}
                              onClick={() => setLoeschBestaetigungUuid(u.uuid)}
                              aria-label={`Benutzer ${u.benutzername} DSGVO-konform löschen`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-sl-border text-sl-muted hover:border-sl-danger hover:text-sl-danger-text"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Instanz-Standard-Theme */}
      {status && (
        <div className="sl-panel space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-sl-heading">Instanz-Standard-Theme</h2>
              <p className="mt-0.5 text-xs text-sl-muted">
                Wird verwendet, solange ein Benutzer kein eigenes Theme gewählt hat. Klicke auf eine
                Kachel für die Live-Vorschau.
              </p>
            </div>
            {auswahlInstanzTheme !== status.instanzTheme && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={aktionLaeuft}
                  onClick={speichereInstanzTheme}
                  className="sl-btn-primary text-xs disabled:opacity-50 whitespace-nowrap"
                >
                  Als Instanz-Standard speichern
                </button>
                <button
                  type="button"
                  disabled={aktionLaeuft}
                  onClick={verwerfeInstanzThemeVorschau}
                  className="sl-btn-secondary text-xs whitespace-nowrap"
                >
                  Verwerfen
                </button>
              </div>
            )}
          </div>

          <ThemeGallery
            ausgewaehltRef={auswahlInstanzTheme}
            instanzThemeRef={status.instanzTheme}
            teamAkzentFarbe={teamAkzentFarbe}
            verfuegbareThemes={verfuegbareThemes}
            previewThemeRef={previewThemeRef}
            disabled={aktionLaeuft}
            onAuswaehlen={waehleInstanzThemeVorschau}
            onVorschauVerwerfen={verwerfeInstanzThemeVorschau}
          />
        </div>
      )}

      {/* Reine Speicher-Metadaten pro Verein (#21, #22, #24 — ohne Vereinsinhalte #23) */}
      {clubsSpeicher.length > 0 && (
        <div className="sl-panel space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-sl-accent" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-sl-heading">
                Vereins-Speicherkontingente (Metadaten)
              </h2>
            </div>
            {defaultQuota && (
              <span className="font-mono text-[11px] text-sl-subtle">
                Standard für neue Vereine:{' '}
                {defaultQuota.defaultQuotaBytes !== null
                  ? formatiereBytes(defaultQuota.defaultQuotaBytes)
                  : 'Unbegrenzt'}{' '}
                ({defaultQuota.defaultSoftLimitPercent} % Warnung)
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="sl-table text-xs">
              <thead>
                <tr>
                  <th className="py-2 pr-4 font-medium">Verein</th>
                  <th className="py-2 pr-4 font-medium">Node</th>
                  <th className="py-2 pr-4 font-medium">Belegt</th>
                  <th className="py-2 font-medium">Limit</th>
                </tr>
              </thead>
              <tbody>
                {clubsSpeicher.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 pr-4 font-medium text-sl-heading">{c.name}</td>
                    <td className="py-2.5 pr-4 font-mono text-sl-muted">
                      {c.speicher.nodeId}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-sl-primary tabular-nums">
                      {formatiereBytes(c.speicher.usedBytes)}
                    </td>
                    <td className="py-2.5 font-mono text-sl-muted tabular-nums">
                      {c.speicher.quotaBytes !== null
                        ? formatiereBytes(c.speicher.quotaBytes)
                        : 'Unbegrenzt'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
