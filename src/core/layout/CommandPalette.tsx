import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  FolderTree,
  Home,
  Loader2,
  Plus,
  Search,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { holeSpaceKindLabel, type CoreBereich, type PluginId } from '../../shared/types.ts';
import {
  coreApi,
  type GlobaleSucheAntwortDTO,
  type SessionSpaceDTO,
} from '../apiClient.ts';
import { ordneSpacesHierarchisch } from './pluginUiHelpers.ts';

interface CommandPaletteProps {
  offen: boolean;
  spaces: SessionSpaceDTO[];
  aktiverSpace: SessionSpaceDTO | null;
  istSysadmin: boolean;
  darfSpaceAdmin: boolean;
  onSchliessen: () => void;
  onMeinBereichWaehlen: () => void;
  onSpaceWechseln: (spaceId: string) => void;
  onNeuerSpace: (parentSpaceId?: string | null) => void;
  onBereichWechseln: (bereich: CoreBereich) => void;
  onModulOeffnen: (pluginId: PluginId, subRoute?: string, spaceId?: string | null) => void;
  onUriNavigieren: (uri: string) => boolean;
}

interface PaletteEintrag {
  id: string;
  gruppe: 'Kontext' | 'Inhalte' | 'Aktionen';
  titel: string;
  meta?: string;
  icon: 'home' | 'space' | 'plus' | 'settings' | 'system' | 'members' | 'item';
  accentColor?: string;
  ausfuehren: () => void;
}

export function CommandPalette({
  offen,
  spaces,
  aktiverSpace,
  istSysadmin,
  darfSpaceAdmin,
  onSchliessen,
  onMeinBereichWaehlen,
  onSpaceWechseln,
  onNeuerSpace,
  onBereichWechseln,
  onModulOeffnen,
  onUriNavigieren,
}: CommandPaletteProps) {
  const [suchbegriff, setSuchbegriff] = useState('');
  const [aktiverIndex, setAktiverIndex] = useState(0);
  const [laedtSuche, setLaedtSuche] = useState(false);
  const [remoteErgebnis, setRemoteErgebnis] = useState<GlobaleSucheAntwortDTO | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!offen) return;
    setSuchbegriff('');
    setRemoteErgebnis(null);
    setAktiverIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [offen]);

  // Debounced Backend-Suche über GET /api/v3/search
  useEffect(() => {
    if (!offen) return;
    const bereinigt = suchbegriff.trim();
    if (bereinigt.length < 2) {
      setRemoteErgebnis(null);
      setLaedtSuche(false);
      return;
    }

    let abgebrochen = false;
    setLaedtSuche(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await coreApi.sucheGlobal(bereinigt, aktiverSpace?.id ?? null);
        if (!abgebrochen) setRemoteErgebnis(res);
      } catch {
        if (!abgebrochen) setRemoteErgebnis(null);
      } finally {
        if (!abgebrochen) setLaedtSuche(false);
      }
    }, 200);

    return () => {
      abgebrochen = true;
      window.clearTimeout(timer);
    };
  }, [offen, suchbegriff, aktiverSpace?.id]);

  const hierarchie = useMemo(() => ordneSpacesHierarchisch(spaces), [spaces]);

  const eintraege = useMemo<PaletteEintrag[]>(() => {
    const q = suchbegriff.trim().toLowerCase();
    const liste: PaletteEintrag[] = [];

    // 1. Mein Bereich & Spaces (sofort lokal gefiltert)
    if (!q || 'mein bereich'.includes(q) || 'persönlich'.includes(q) || 'start'.includes(q)) {
      liste.push({
        id: 'scope-me',
        gruppe: 'Kontext',
        titel: 'Mein Bereich',
        meta: 'Persönlicher Arbeitsbereich',
        icon: 'home',
        ausfuehren: () => {
          onMeinBereichWaehlen();
          onSchliessen();
        },
      });
    }

    for (const eintrag of hierarchie) {
      const { space, pfadNamen } = eintrag;
      if (space.status === 'ARCHIVED' && !q) continue;
      const suchtext = `${space.name} ${space.slug} ${holeSpaceKindLabel(space.kind)} ${pfadNamen.join(' ')}`.toLowerCase();
      if (q && !suchtext.includes(q)) continue;
      const pfadPrefix = pfadNamen.length > 0 ? `${pfadNamen.join(' / ')} · ` : '';
      const statusSuffix =
        space.status === 'ARCHIVED'
          ? ' · Archiviert'
          : space.status === 'LOCKED'
            ? ' · Gesperrt'
            : '';
      liste.push({
        id: `space-${space.id}`,
        gruppe: 'Kontext',
        titel: space.name,
        meta: `${pfadPrefix}${holeSpaceKindLabel(space.kind)}${statusSuffix}`,
        icon: 'space',
        accentColor: space.accentColor,
        ausfuehren: () => {
          onSpaceWechseln(space.id);
          onSchliessen();
        },
      });
    }

    // 2. Backend-Inhaltstreffer aus Plugins
    if (remoteErgebnis?.items.length) {
      for (const item of remoteErgebnis.items) {
        liste.push({
          id: `item-${item.pluginId}-${item.id}`,
          gruppe: 'Inhalte',
          titel: item.title,
          meta: item.subtitle ? `${item.pluginName} · ${item.subtitle}` : item.pluginName,
          icon: 'item',
          ausfuehren: () => {
            if (item.uri && onUriNavigieren(item.uri)) {
              onSchliessen();
              return;
            }
            onModulOeffnen(item.pluginId, '', item.spaceId ?? null);
            onSchliessen();
          },
        });
      }
    }

    // 3. Schnellaktionen
    const aktionen: PaletteEintrag[] = [
      {
        id: 'act-new-space',
        gruppe: 'Aktionen',
        titel: 'Neuen Space erstellen',
        meta: 'Verein, Team, Gruppe oder Projekt anlegen',
        icon: 'plus',
        ausfuehren: () => {
          onNeuerSpace(null);
          onSchliessen();
        },
      },
      {
        id: 'act-settings',
        gruppe: 'Aktionen',
        titel: 'Kontoeinstellungen öffnen',
        meta: 'Profil, Darstellung, Sicherheit',
        icon: 'settings',
        ausfuehren: () => {
          onBereichWechseln('account');
          onSchliessen();
        },
      },
    ];

    if (aktiverSpace) {
      aktionen.push({
        id: 'act-members',
        gruppe: 'Aktionen',
        titel: `Mitglieder in ${aktiverSpace.name}`,
        meta: 'Mitgliederliste & Rollen einsehen',
        icon: 'members',
        ausfuehren: () => {
          onBereichWechseln('space-members');
          onSchliessen();
        },
      });
      if (darfSpaceAdmin) {
        aktionen.push({
          id: 'act-space-settings',
          gruppe: 'Aktionen',
          titel: `Einstellungen: ${aktiverSpace.name}`,
          meta: 'Space-Rahmen, Bereiche & Speicher',
          icon: 'settings',
          ausfuehren: () => {
            onBereichWechseln('space-settings');
            onSchliessen();
          },
        });
      }
    }

    if (istSysadmin) {
      aktionen.push({
        id: 'act-sysadmin',
        gruppe: 'Aktionen',
        titel: 'System-Administration öffnen',
        meta: 'Instanzstatus, Erweiterungen & Wartung',
        icon: 'system',
        ausfuehren: () => {
          onBereichWechseln('system-admin');
          onSchliessen();
        },
      });
    }

    for (const aktion of aktionen) {
      if (!q || `${aktion.titel} ${aktion.meta ?? ''}`.toLowerCase().includes(q)) {
        liste.push(aktion);
      }
    }

    return liste;
  }, [
    suchbegriff,
    hierarchie,
    remoteErgebnis,
    aktiverSpace,
    darfSpaceAdmin,
    istSysadmin,
    onMeinBereichWaehlen,
    onSpaceWechseln,
    onNeuerSpace,
    onBereichWechseln,
    onModulOeffnen,
    onUriNavigieren,
    onSchliessen,
  ]);

  useEffect(() => {
    setAktiverIndex(0);
  }, [eintraege.length, suchbegriff]);

  useEffect(() => {
    if (!offen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onSchliessen();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAktiverIndex((i) => (eintraege.length > 0 ? (i + 1) % eintraege.length : 0));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAktiverIndex((i) =>
          eintraege.length > 0 ? (i - 1 + eintraege.length) % eintraege.length : 0
        );
        return;
      }
      if (e.key === 'Enter' && eintraege[aktiverIndex]) {
        e.preventDefault();
        eintraege[aktiverIndex].ausfuehren();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [offen, eintraege, aktiverIndex, onSchliessen]);

  if (!offen) return null;

  const gruppenReihenfolge: Array<PaletteEintrag['gruppe']> = ['Kontext', 'Inhalte', 'Aktionen'];

  const renderIcon = (eintrag: PaletteEintrag) => {
    switch (eintrag.icon) {
      case 'home':
        return <Home className="h-4 w-4 shrink-0 text-sl-accent" aria-hidden="true" />;
      case 'space':
        return (
          <FolderTree
            className="h-4 w-4 shrink-0 text-sl-muted"
            style={eintrag.accentColor ? { color: eintrag.accentColor } : undefined}
            aria-hidden="true"
          />
        );
      case 'plus':
        return <Plus className="h-4 w-4 shrink-0 text-sl-accent" aria-hidden="true" />;
      case 'members':
        return <Users className="h-4 w-4 shrink-0 text-sl-muted" aria-hidden="true" />;
      case 'system':
        return <Shield className="h-4 w-4 shrink-0 text-sl-muted" aria-hidden="true" />;
      case 'settings':
        return <Settings className="h-4 w-4 shrink-0 text-sl-muted" aria-hidden="true" />;
      case 'item':
        return <Search className="h-4 w-4 shrink-0 text-sl-accent" aria-hidden="true" />;
    }
  };

  let laufenderIndex = -1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Globale Suche und Schnellnavigation"
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh] sm:pt-[14vh]"
    >
      <div
        className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={onSchliessen}
        aria-hidden="true"
      />

      <div className="sl-popover relative z-10 w-full max-w-xl overflow-hidden">
        {/* Suchfeld */}
        <div className="flex items-center gap-2.5 border-b border-sl-border px-4 py-3">
          {laedtSuche ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sl-accent" aria-hidden="true" />
          ) : (
            <Search className="h-4 w-4 shrink-0 text-sl-muted" aria-hidden="true" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={suchbegriff}
            onChange={(e) => setSuchbegriff(e.target.value)}
            placeholder="Spaces, Playbooks, Termine oder Aktionen suchen…"
            className="w-full bg-transparent text-sm text-sl-heading placeholder:text-sl-subtle focus:outline-none"
          />
          {suchbegriff && (
            <button
              type="button"
              onClick={() => setSuchbegriff('')}
              aria-label="Suchfeld leeren"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sl-sm text-sl-muted hover:bg-sl-hover hover:text-sl-heading"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <kbd className="hidden shrink-0 font-mono text-[11px] text-sl-subtle sm:inline">ESC</kbd>
        </div>

        {/* Trefferliste */}
        <div className="max-h-[min(60vh,420px)] overflow-y-auto p-2">
          {eintraege.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-sl-muted">
              {laedtSuche
                ? 'Durchsuche Spaces und Inhalte…'
                : `Keine Treffer für „${suchbegriff}“.`}
            </div>
          ) : (
            <div className="space-y-3">
              {gruppenReihenfolge.map((gruppe) => {
                const gruppenItems = eintraege.filter((e) => e.gruppe === gruppe);
                if (gruppenItems.length === 0) return null;
                return (
                  <div key={gruppe} className="space-y-0.5">
                    <div className="px-2.5 py-1 text-[11px] font-semibold text-sl-subtle">
                      {gruppe}
                    </div>
                    {gruppenItems.map((eintrag) => {
                      laufenderIndex += 1;
                      const idx = laufenderIndex;
                      const istAktiv = idx === aktiverIndex;
                      return (
                        <button
                          key={eintrag.id}
                          type="button"
                          onMouseEnter={() => setAktiverIndex(idx)}
                          onClick={eintrag.ausfuehren}
                          className={`flex w-full items-center justify-between gap-3 rounded-sl-sm px-2.5 py-2 text-left transition-colors ${
                            istAktiv
                              ? 'bg-sl-elevated text-sl-heading'
                              : 'text-sl-primary hover:bg-sl-hover'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {renderIcon(eintrag)}
                            <div className="min-w-0">
                              <div className="truncate text-xs font-medium text-sl-heading">
                                {eintrag.titel}
                              </div>
                              {eintrag.meta && (
                                <div className="truncate text-[11px] text-sl-muted">
                                  {eintrag.meta}
                                </div>
                              )}
                            </div>
                          </div>
                          <ArrowRight
                            className={`h-3.5 w-3.5 shrink-0 transition-opacity ${
                              istAktiv ? 'text-sl-accent opacity-100' : 'opacity-0'
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Fußzeile */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sl-border bg-sl-canvas/60 px-4 py-2 text-[11px] text-sl-subtle">
          <div className="flex items-center gap-3">
            <span>↑↓ Auswählen</span>
            <span>↵ Öffnen</span>
          </div>
          {remoteErgebnis && remoteErgebnis.timedOutPlugins.length > 0 ? (
            <span>Einige Bereiche haben langsam geantwortet</span>
          ) : (
            <span className="font-mono">
              {aktiverSpace ? `Kontext: ${aktiverSpace.name}` : 'Globaler Kontext'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
