import { useState, type FormEvent } from 'react';
import { HardDrive, Shield } from 'lucide-react';
import { STANDARD_THEME_REF, type VerfuegbaresThemeEintrag } from '../../shared/theme.ts';
import type { BenutzerKonto, ProfilSichtbarkeit } from '../../shared/types.ts';
import { CoreApiError, coreApi } from '../apiClient.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { formatiereBytes } from '../layout/SystemBanner.tsx';
import { ThemeGallery } from '../theme/ThemeGallery.tsx';

interface AccountPanelProps {
  subRoute: string;
  user: BenutzerKonto;
  instanzThemeRef?: string;
  teamAkzentFarbe?: string | null;
  verfuegbareThemes: VerfuegbaresThemeEintrag[];
  previewThemeRef?: string | null;
  onPreviewThemeWechseln?: (themeRef: string | null) => void;
  onProfilAktualisiert: (user: BenutzerKonto) => void;
}

/**
 * Persönliches Konto (`/settings/account/profile` & `/settings/account/security`):
 * Schlanke Core-Basis mit visueller Theme-Galerie, Datenschutz-Sichtbarkeit (#33)
 * und Anzeige des persönlichen Speicherpools (#31).
 */
export function AccountPanel({
  subRoute,
  user,
  instanzThemeRef = STANDARD_THEME_REF,
  teamAkzentFarbe,
  verfuegbareThemes,
  previewThemeRef,
  onPreviewThemeWechseln,
  onProfilAktualisiert,
}: AccountPanelProps) {
  const { setLocale } = useI18n();
  const [vollerName, setVollerName] = useState(user.vollerName);
  const [email, setEmail] = useState(user.email);
  const [sprache, setSprache] = useState<'de' | 'en'>(user.preferredLocale);
  const [sichtbarkeit, setSichtbarkeit] = useState<ProfilSichtbarkeit>(
    user.profileVisibility ?? 'private'
  );
  const [themeRef, setThemeRef] = useState<string>(user.preferredTheme ?? '');
  const [speichertProfil, setSpeichertProfil] = useState(false);
  const [profilMeldung, setProfilMeldung] = useState<string | null>(null);
  const [profilFehler, setProfilFehler] = useState<string | null>(null);

  const [altesPasswort, setAltesPasswort] = useState('');
  const [neuesPasswort, setNeuesPasswort] = useState('');
  const [speichertPasswort, setSpeichertPasswort] = useState(false);
  const [passwortMeldung, setPasswortMeldung] = useState<string | null>(null);
  const [passwortFehler, setPasswortFehler] = useState<string | null>(null);

  const waehleThemeVorschau = (nextRef: string) => {
    setThemeRef(nextRef);
    setProfilMeldung(null);
    if (!onPreviewThemeWechseln) return;
    const gespeicherteRef = user.preferredTheme ?? '';
    if (nextRef === gespeicherteRef) {
      onPreviewThemeWechseln(null);
      return;
    }
    onPreviewThemeWechseln(nextRef || instanzThemeRef);
  };

  const verwerfeVorschau = () => {
    setThemeRef(user.preferredTheme ?? '');
    onPreviewThemeWechseln?.(null);
  };

  const speichereProfil = async (e: FormEvent) => {
    e.preventDefault();
    setProfilMeldung(null);
    setProfilFehler(null);
    setSpeichertProfil(true);
    try {
      const res = await coreApi.aktualisiereProfil({
        vollerName,
        email,
        preferredLocale: sprache,
        preferredTheme: themeRef ? themeRef : null,
        profileVisibility: sichtbarkeit,
      });
      setLocale(res.user.preferredLocale);
      onProfilAktualisiert(res.user);
      setProfilMeldung('Profil, Datenschutz und Darstellung wurden gespeichert.');
    } catch (err) {
      setProfilFehler(err instanceof CoreApiError ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSpeichertProfil(false);
    }
  };

  const aenderePasswort = async (e: FormEvent) => {
    e.preventDefault();
    setPasswortMeldung(null);
    setPasswortFehler(null);
    setSpeichertPasswort(true);
    try {
      await coreApi.aenderePasswort(altesPasswort, neuesPasswort);
      setAltesPasswort('');
      setNeuesPasswort('');
      setPasswortMeldung('Passwort wurde aktualisiert.');
    } catch (err) {
      setPasswortFehler(err instanceof CoreApiError ? err.message : 'Passwortänderung fehlgeschlagen.');
    } finally {
      setSpeichertPasswort(false);
    }
  };

  if (subRoute === 'security') {
    return (
      <section className="w-full space-y-6">
        <header className="border-b border-sl-border pb-4">
          <h1 className="font-display text-lg font-semibold text-sl-heading">
            Passwort & Sicherheit
          </h1>
          <p className="mt-1 text-xs text-sl-muted">
            Ändere dein persönliches Anmeldepasswort für <span className="font-mono">@{user.benutzername}</span>.
          </p>
        </header>

        <form onSubmit={aenderePasswort} className="sl-panel space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Aktuelles Passwort</span>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={altesPasswort}
                onChange={(e) => setAltesPasswort(e.target.value)}
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Neues Passwort (mind. 8 Zeichen)</span>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={neuesPasswort}
                onChange={(e) => setNeuesPasswort(e.target.value)}
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>
          </div>

          {passwortFehler && <p className="text-xs text-sl-danger-text">{passwortFehler}</p>}
          {passwortMeldung && <p className="text-xs text-sl-success-text">{passwortMeldung}</p>}

          <div className="border-t border-sl-border pt-4">
            <button
              type="submit"
              disabled={speichertPasswort}
              className="sl-btn-primary text-xs disabled:opacity-60"
            >
              {speichertPasswort ? 'Aktualisiere…' : 'Passwort ändern'}
            </button>
          </div>
        </form>
      </section>
    );
  }

  return (
    <section className="w-full space-y-6">
      <header className="border-b border-sl-border pb-4">
        <h1 className="font-display text-lg font-semibold text-sl-heading">
          Profil & Darstellung
        </h1>
        <p className="mt-1 text-xs text-sl-muted">
          Persönliche Kontodaten, Datenschutz-Sichtbarkeit, Speicherpool und visuelles Theme.
        </p>
      </header>

      <form onSubmit={speichereProfil} className="space-y-6">
        <div className="sl-panel space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Vollständiger Name</span>
              <input
                type="text"
                required
                value={vollerName}
                onChange={(e) => setVollerName(e.target.value)}
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>E-Mail-Adresse</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Sprache</span>
              <select
                value={sprache}
                onChange={(e) => setSprache(e.target.value === 'en' ? 'en' : 'de')}
                className="sl-input w-full px-3 py-2 text-xs"
              >
                <option value="de">Deutsch</option>
                <option value="en">English</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span className="inline-flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
                <span>Profil-Sichtbarkeit (für Social-Plugins)</span>
              </span>
              <select
                value={sichtbarkeit}
                onChange={(e) => setSichtbarkeit(e.target.value as ProfilSichtbarkeit)}
                className="sl-input w-full px-3 py-2 text-xs"
              >
                <option value="private">Privat (Standard — nur du selbst)</option>
                <option value="authenticated">Nur angemeldete Nutzer</option>
                <option value="public">Öffentlich (ohne Login sichtbar)</option>
              </select>
            </label>
          </div>

          <p className="text-[11px] leading-relaxed text-sl-subtle">
            Öffentliche Profil-Plugins respektieren diese Freigabe automatisch. E-Mail-Adressen
            werden auf öffentlichen Routen niemals ausgegeben.
          </p>
        </div>

        {/* Persönlicher Speicherpool (#31 & BYO-Storage) */}
        {user.speicher && (
          <div className="sl-panel space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-sl-accent" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-sl-heading">
                  Persönlicher Speicherpool („Mein Bereich“)
                </h2>
              </div>
              <span className="font-mono text-xs text-sl-primary tabular-nums">
                {user.speicher.istByoNode
                  ? `${formatiereBytes(user.speicher.usedBytes)} · Eigener Speicher (BYO)`
                  : `${formatiereBytes(user.speicher.usedBytes)} / ${
                      user.speicher.quotaBytes === null
                        ? 'Unbegrenzt'
                        : formatiereBytes(user.speicher.quotaBytes)
                    }`}
              </span>
            </div>
            {user.speicher.istByoNode ? (
              <p className="text-xs text-sl-muted">
                Eigener BYO-Node aktiv: <span className="font-mono">{user.speicher.nodeId}</span>.
                System-Speicherlimits werden für diesen Node übersprungen.
              </p>
            ) : user.speicher.quotaBytes === 0 ? (
              <p className="text-xs text-sl-muted">
                Dein persönliches Dateikontingent beträgt aktuell <span className="font-mono">0 B</span>{' '}
                (Uploads im persönlichen Bereich sind deaktiviert). Dein System-Administrator kann
                Speicher freigeben – oder verbinde einen eigenen Speicher unter „Mein Speicher“.
              </p>
            ) : (
              <p className="text-xs text-sl-muted">
                Node: <span className="font-mono">{user.speicher.nodeId}</span>
                {user.speicher.auslastungProzent !== null
                  ? ` · Auslastung: ${user.speicher.auslastungProzent} %`
                  : ''}
              </p>
            )}
          </div>
        )}

        <div className="sl-panel space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-sl-heading">Theme & Erscheinungsbild</h2>
            <p className="mt-0.5 text-xs text-sl-muted">
              Wähle ein Theme zur sofortigen Live-Vorschau. Erst beim Speichern wird es dauerhaft
              für dein Konto übernommen.
            </p>
          </div>

          <ThemeGallery
            ausgewaehltRef={themeRef}
            zeigeInstanzOption
            instanzThemeRef={instanzThemeRef}
            teamAkzentFarbe={teamAkzentFarbe}
            verfuegbareThemes={verfuegbareThemes}
            previewThemeRef={previewThemeRef}
            disabled={speichertProfil}
            onAuswaehlen={waehleThemeVorschau}
            onVorschauVerwerfen={verwerfeVorschau}
          />
        </div>

        {profilFehler && <p className="text-xs text-sl-danger-text">{profilFehler}</p>}
        {profilMeldung && <p className="text-xs text-sl-success-text">{profilMeldung}</p>}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={speichertProfil}
            className="sl-btn-primary text-xs disabled:opacity-60"
          >
            {speichertProfil ? 'Speichere…' : 'Änderungen speichern'}
          </button>
          {previewThemeRef && (
            <button
              type="button"
              onClick={verwerfeVorschau}
              className="sl-btn-secondary text-xs"
            >
              Vorschau zurücksetzen
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
