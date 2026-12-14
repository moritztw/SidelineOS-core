import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Lock, ShieldCheck, UserPlus, Wrench } from 'lucide-react';
import type { RegistrierungsModus, WartungsModusStatus } from '../../shared/types.ts';
import { BrandWortmarke, SprachUmschalter, useI18n } from '../i18n/I18nContext.tsx';

interface LoginViewProps {
  ersteinrichtungOffen: boolean;
  initialModus?: 'login' | 'register';
  registrationMode?: RegistrierungsModus;
  maintenance?: WartungsModusStatus | null;
  onModusGeaendert?: (modus: 'login' | 'register') => void;
  onAnmelden: (kennung: string, passwort: string) => Promise<{ ok: boolean; fehler?: string }>;
  onRegistrieren?: (daten: {
    benutzername: string;
    vollerName: string;
    email: string;
    passwort: string;
  }) => Promise<{ ok: boolean; fehler?: string }>;
  onPasswortReset?: (token: string, neuesPasswort: string) => Promise<{ ok: boolean; fehler?: string }>;
  onErstAdminErstellen: (daten: {
    benutzername: string;
    vollerName: string;
    email: string;
    passwort: string;
  }) => Promise<{ ok: boolean; fehler?: string }>;
}

export function LoginView({
  ersteinrichtungOffen,
  initialModus = 'login',
  registrationMode = 'invite_only',
  maintenance = null,
  onModusGeaendert,
  onAnmelden,
  onRegistrieren,
  onPasswortReset,
  onErstAdminErstellen,
}: LoginViewProps) {
  const { t } = useI18n();
  const [ansicht, setAnsicht] = useState<'login' | 'register' | 'reset'>(
    initialModus === 'register' && registrationMode === 'open' ? 'register' : 'login'
  );
  const [kennung, setKennung] = useState('');
  const [passwort, setPasswort] = useState('');
  const [benutzername, setBenutzername] = useState(ersteinrichtungOffen ? 'admin' : '');
  const [vollerName, setVollerName] = useState('');
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [neuesPasswort, setNeuesPasswort] = useState('');
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [erfolg, setErfolg] = useState<string | null>(null);

  useEffect(() => {
    if (initialModus === 'register' && registrationMode === 'open') {
      setAnsicht('register');
    } else if (initialModus === 'login' && ansicht === 'register') {
      setAnsicht('login');
    }
  }, [initialModus, registrationMode, ansicht]);

  const wechsleAnsicht = (ziel: 'login' | 'register' | 'reset') => {
    setFehler(null);
    setErfolg(null);
    setAnsicht(ziel);
    if (ziel === 'login' || ziel === 'register') {
      onModusGeaendert?.(ziel);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setFehler(null);
    setErfolg(null);
    setLaedt(true);
    try {
      const res = await onAnmelden(kennung, passwort);
      if (!res.ok) setFehler(res.fehler ?? t('login.failed'));
    } finally {
      setLaedt(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    if (!onRegistrieren) return;
    setFehler(null);
    setErfolg(null);
    setLaedt(true);
    try {
      const res = await onRegistrieren({ benutzername, vollerName, email, passwort });
      if (!res.ok) setFehler(res.fehler ?? 'Registrierung fehlgeschlagen.');
    } finally {
      setLaedt(false);
    }
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    if (!onPasswortReset) return;
    setFehler(null);
    setErfolg(null);
    setLaedt(true);
    try {
      const res = await onPasswortReset(resetToken, neuesPasswort);
      if (!res.ok) {
        setFehler(res.fehler ?? 'Passwort konnte nicht zurückgesetzt werden.');
      } else {
        setResetToken('');
        setNeuesPasswort('');
        setAnsicht('login');
        setErfolg('Passwort wurde zurückgesetzt. Du kannst dich jetzt neu anmelden.');
      }
    } finally {
      setLaedt(false);
    }
  };

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setFehler(null);
    setLaedt(true);
    try {
      const res = await onErstAdminErstellen({
        benutzername: benutzername || 'admin',
        vollerName,
        email,
        passwort,
      });
      if (!res.ok) setFehler(res.fehler ?? 'Ersteinrichtung fehlgeschlagen.');
    } finally {
      setLaedt(false);
    }
  };

  return (
    <div className="sl-canvas-stage flex min-h-screen flex-col justify-center px-4 py-10">
      <div className="mx-auto w-full max-w-md space-y-6">
        <div className="flex justify-end">
          <SprachUmschalter />
        </div>

        <div className="space-y-1.5 text-center">
          <div className="font-display text-2xl font-bold tracking-tight text-sl-heading">
            <BrandWortmarke />
          </div>
          <p className="text-xs text-sl-muted">{t('login.tagline')}</p>
        </div>

        {maintenance?.aktiv && (
          <div
            role="status"
            className="rounded-sl-md border border-sl-warning/50 bg-sl-warning/10 p-4 text-xs text-sl-primary space-y-1"
          >
            <div className="flex items-center gap-2 font-semibold text-sl-warning-text">
              <Wrench className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Wartungsmodus aktiv</span>
            </div>
            <p className="leading-relaxed text-sl-muted">
              {maintenance.nachricht ||
                'Das System wird aktuell gewartet. System-Administratoren können sich weiterhin anmelden.'}
            </p>
          </div>
        )}

        {ersteinrichtungOffen ? (
          <form onSubmit={handleBootstrap} className="sl-panel space-y-4">
            <div className="flex items-center gap-2 border-b border-sl-border pb-3">
              <ShieldCheck className="h-4 w-4 text-sl-accent" aria-hidden="true" />
              <h1 className="text-sm font-semibold text-sl-heading">
                Ersteinrichtung: System-Administrator anlegen
              </h1>
            </div>

            <p className="text-xs leading-relaxed text-sl-muted">
              Diese Instanz enthält noch keine Benutzer. Lege jetzt einmalig das erste
              Sysadmin-Konto an.
            </p>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Benutzername</span>
              <input
                type="text"
                required
                minLength={3}
                value={benutzername}
                onChange={(e) => setBenutzername(e.target.value)}
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Vollständiger Name</span>
              <input
                type="text"
                required
                value={vollerName}
                onChange={(e) => setVollerName(e.target.value)}
                placeholder="z. B. Alex Muster"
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
                placeholder="admin@verein.de"
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Passwort (mind. 10 Zeichen)</span>
              <input
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={passwort}
                onChange={(e) => setPasswort(e.target.value)}
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>

            {fehler && (
              <div
                role="alert"
                className="rounded-sl-sm border border-sl-danger/50 bg-sl-danger/10 px-3 py-2 text-xs text-sl-danger-text"
              >
                {fehler}
              </div>
            )}

            <button
              type="submit"
              disabled={laedt}
              className="sl-btn-primary w-full text-xs disabled:opacity-60"
            >
              {laedt ? 'Richte Instanz ein…' : 'Sysadmin-Konto anlegen'}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </form>
        ) : ansicht === 'register' && registrationMode === 'open' ? (
          <form onSubmit={handleRegister} className="sl-panel space-y-4">
            <div className="flex items-center gap-2 border-b border-sl-border pb-3">
              <UserPlus className="h-4 w-4 text-sl-accent" aria-hidden="true" />
              <h1 className="text-sm font-semibold text-sl-heading">Neues Konto registrieren</h1>
            </div>

            <p className="text-xs leading-relaxed text-sl-muted">
              Du startest direkt in deinem persönlichen Bereich („Mein Bereich“) und kannst später
              jederzeit Vereinen über Einladungen beitreten.
            </p>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Benutzername</span>
              <input
                type="text"
                required
                minLength={3}
                autoComplete="username"
                value={benutzername}
                onChange={(e) => setBenutzername(e.target.value)}
                placeholder="z. B. coach.max"
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Vollständiger Name</span>
              <input
                type="text"
                required
                value={vollerName}
                onChange={(e) => setVollerName(e.target.value)}
                placeholder="z. B. Max Mustermann"
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>E-Mail-Adresse</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@beispiel.de"
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Passwort (mind. 8 Zeichen)</span>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={passwort}
                onChange={(e) => setPasswort(e.target.value)}
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>

            {fehler && (
              <div
                role="alert"
                className="rounded-sl-sm border border-sl-danger/50 bg-sl-danger/10 px-3 py-2 text-xs text-sl-danger-text"
              >
                {fehler}
              </div>
            )}

            <button
              type="submit"
              disabled={laedt}
              className="sl-btn-primary w-full text-xs disabled:opacity-60"
            >
              {laedt ? 'Registriere…' : 'Konto erstellen'}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <div className="border-t border-sl-border pt-3 text-center text-xs text-sl-muted">
              Bereits registriert?{' '}
              <button
                type="button"
                onClick={() => wechsleAnsicht('login')}
                className="font-medium text-sl-accent hover:text-sl-accent-hover"
              >
                Zur Anmeldung
              </button>
            </div>
          </form>
        ) : ansicht === 'reset' ? (
          <form onSubmit={handleReset} className="sl-panel space-y-4">
            <div className="flex items-center gap-2 border-b border-sl-border pb-3">
              <KeyRound className="h-4 w-4 text-sl-accent" aria-hidden="true" />
              <h1 className="text-sm font-semibold text-sl-heading">Passwort zurücksetzen</h1>
            </div>

            <p className="text-xs leading-relaxed text-sl-muted">
              Gib den Einmal-Token deines Administrators sowie ein neues Passwort ein.
            </p>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Reset-Token</span>
              <input
                type="text"
                required
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                className="sl-input w-full px-3 py-2 font-mono text-xs"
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

            {fehler && (
              <div
                role="alert"
                className="rounded-sl-sm border border-sl-danger/50 bg-sl-danger/10 px-3 py-2 text-xs text-sl-danger-text"
              >
                {fehler}
              </div>
            )}

            <button
              type="submit"
              disabled={laedt}
              className="sl-btn-primary w-full text-xs disabled:opacity-60"
            >
              {laedt ? 'Speichere…' : 'Passwort neu setzen'}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <div className="border-t border-sl-border pt-3 text-center text-xs text-sl-muted">
              <button
                type="button"
                onClick={() => wechsleAnsicht('login')}
                className="font-medium text-sl-accent hover:text-sl-accent-hover"
              >
                Zurück zur Anmeldung
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="sl-panel space-y-4">
            <div className="flex items-center gap-2 border-b border-sl-border pb-3">
              <Lock className="h-4 w-4 text-sl-accent" aria-hidden="true" />
              <h1 className="text-sm font-semibold text-sl-heading">{t('login.title')}</h1>
            </div>

            {erfolg && (
              <div
                role="status"
                className="rounded-sl-sm border border-sl-success/50 bg-sl-success/10 px-3 py-2 text-xs text-sl-success-text"
              >
                {erfolg}
              </div>
            )}

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>{t('login.identifierLabel')}</span>
              <input
                type="text"
                required
                autoComplete="username"
                value={kennung}
                onChange={(e) => setKennung(e.target.value)}
                placeholder={t('login.identifierPlaceholder')}
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>{t('login.passwordLabel')}</span>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={passwort}
                onChange={(e) => setPasswort(e.target.value)}
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>

            {fehler && (
              <div
                role="alert"
                className="rounded-sl-sm border border-sl-danger/50 bg-sl-danger/10 px-3 py-2 text-xs text-sl-danger-text"
              >
                {fehler}
              </div>
            )}

            <button
              type="submit"
              disabled={laedt}
              className="sl-btn-primary w-full text-xs disabled:opacity-60"
            >
              {laedt ? t('login.submitting') : t('login.submit')}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sl-border pt-3 text-xs text-sl-muted">
              {registrationMode === 'open' && onRegistrieren ? (
                <button
                  type="button"
                  onClick={() => wechsleAnsicht('register')}
                  className="font-medium text-sl-accent hover:text-sl-accent-hover"
                >
                  Neues Konto registrieren
                </button>
              ) : (
                <span className="text-[11px] text-sl-subtle">
                  {registrationMode === 'closed'
                    ? 'Registrierung geschlossen'
                    : 'Zugang nur per Einladung'}
                </span>
              )}

              {onPasswortReset && (
                <button
                  type="button"
                  onClick={() => wechsleAnsicht('reset')}
                  className="text-[11px] text-sl-muted hover:text-sl-heading"
                >
                  Reset-Token einlösen
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
