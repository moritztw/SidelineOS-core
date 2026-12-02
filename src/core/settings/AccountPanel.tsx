import { useState, type FormEvent } from 'react';
import { STANDARD_THEME_REF, type VerfuegbaresThemeEintrag } from '../../shared/theme.ts';
import type { BenutzerKonto } from '../../shared/types.ts';
import { CoreApiError, coreApi } from '../apiClient.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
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
 * Schlanke Core-Basis mit visueller Theme-Galerie und Live-Vorschau (#23).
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
      });
      setLocale(res.user.preferredLocale);
      onProfilAktualisiert(res.user);
      setProfilMeldung('Profil und Darstellung wurden gespeichert.');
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
      <section className="max-w-xl space-y-6">
        <header className="border-b border-sl-border pb-4">
          <h1 className="font-display text-lg text-sl-heading">Passwort & Sicherheit</h1>
          <p className="mt-1 text-xs text-sl-muted">
            Ändere dein persönliches Anmeldepasswort für @{user.benutzername}.
          </p>
        </header>

        <form onSubmit={aenderePasswort} className="sl-panel space-y-4">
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

          {passwortFehler && <p className="text-xs text-sl-danger-text">{passwortFehler}</p>}
          {passwortMeldung && <p className="text-xs text-sl-success-text">{passwortMeldung}</p>}

          <button
            type="submit"
            disabled={speichertPasswort}
            className="sl-btn-primary text-xs disabled:opacity-60"
          >
            {speichertPasswort ? 'Aktualisiere…' : 'Passwort ändern'}
          </button>
        </form>
      </section>
    );
  }

  return (
    <section className="max-w-3xl space-y-6">
      <header className="border-b border-sl-border pb-4">
        <h1 className="font-display text-lg text-sl-heading">Profil & Darstellung</h1>
        <p className="mt-1 text-xs text-sl-muted">
          Persönliche Kontodaten, Sprache und visuelles Theme mit Live-Vorschau.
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

          <label className="block max-w-xs space-y-1 text-xs text-sl-muted">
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
        </div>

        <div className="sl-panel space-y-4">
          <div>
            <h2 className="font-display text-sm text-sl-heading">Theme & Erscheinungsbild</h2>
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
