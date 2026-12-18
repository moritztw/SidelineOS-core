import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, FolderTree, Sparkles } from 'lucide-react';
import {
  MAX_SPACE_DEPTH,
  holeSpaceKindLabel,
  type PluginId,
  type SpaceJoinPolicy,
  type SpaceKind,
  type SpaceMemberListVisibility,
  type SpaceStorageMode,
  type SpaceVisibility,
} from '../../shared/types.ts';
import {
  CoreApiError,
  coreApi,
  type SessionSpaceDTO,
  type SpaceStarterTemplateDTO,
} from '../apiClient.ts';

interface SpaceCreateWizardProps {
  adminSpaces: SessionSpaceDTO[];
  initialParentSpaceId?: string | null;
  onAbbrechen: () => void;
  onSpaceErstellt: (spaceId: string) => Promise<void>;
}

const SPACE_KINDS: SpaceKind[] = [
  'team',
  'club',
  'department',
  'unit',
  'group',
  'event',
  'project',
];

const AKZENT_PRESETS = [
  '#2563eb',
  '#0d9488',
  '#16a34a',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#475569',
];

function bildeSlugVorschlag(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

/**
 * 2-Schritt Space-Erstellungs-Assistent (`/spaces/new`):
 * - Schritt 1: Rahmen (Name, Typ, Hierarchie-Einordnung, Sichtbarkeit, Datenschutz, Akzentfarbe)
 * - Schritt 2: Arbeitsweise (dynamisch über `/api/v3/spaces/starter-templates`, zero hardcoded Plugin-IDs)
 */
export function SpaceCreateWizard({
  adminSpaces,
  initialParentSpaceId = null,
  onAbbrechen,
  onSpaceErstellt,
}: SpaceCreateWizardProps) {
  const moeglicheParents = useMemo(
    () =>
      adminSpaces
        .filter((s) => s.status === 'ACTIVE' && s.depth < MAX_SPACE_DEPTH)
        .sort((a, b) => a.name.localeCompare(b.name, 'de')),
    [adminSpaces]
  );

  const gueltigerInitialParent =
    initialParentSpaceId && moeglicheParents.some((p) => p.id === initialParentSpaceId)
      ? initialParentSpaceId
      : '';

  const [schritt, setSchritt] = useState<1 | 2>(1);
  const [name, setName] = useState('');
  const [slugManuell, setSlugManuell] = useState(false);
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<SpaceKind>(gueltigerInitialParent ? 'unit' : 'team');
  const [parentSpaceId, setParentSpaceId] = useState<string>(gueltigerInitialParent);
  const [visibility, setVisibility] = useState<SpaceVisibility>('private');
  const [joinPolicy, setJoinPolicy] = useState<SpaceJoinPolicy>('invite_only');
  const [memberListVisibility, setMemberListVisibility] =
    useState<SpaceMemberListVisibility>('members');
  const [inheritParentAdmins, setInheritParentAdmins] = useState(true);
  const [storageMode, setStorageMode] = useState<SpaceStorageMode>(
    gueltigerInitialParent ? 'inherit_parent' : 'own'
  );
  const [accentColor, setAccentColor] = useState(AKZENT_PRESETS[0]);

  const [templates, setTemplates] = useState<SpaceStarterTemplateDTO[]>([]);
  const [availablePlugins, setAvailablePlugins] = useState<
    Array<{ pluginId: PluginId; name: string; section: string }>
  >([]);
  const [laedtTemplates, setLaedtTemplates] = useState(true);
  const [gewaehltesTemplateId, setGewaehltesTemplateId] = useState<string>('');
  const [gewaehlteModule, setGewaehlteModule] = useState<PluginId[]>([]);
  const [erstellt, setErstellt] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  useEffect(() => {
    let aktiv = true;
    setLaedtTemplates(true);
    (async () => {
      try {
        const res = await coreApi.holeSpaceStarterTemplates();
        if (!aktiv) return;
        const liste = Array.isArray(res.templates) ? res.templates : [];
        setTemplates(liste);
        setAvailablePlugins(Array.isArray(res.availablePlugins) ? res.availablePlugins : []);
        const standard = liste[0];
        if (standard) {
          setGewaehltesTemplateId(standard.id);
          setGewaehlteModule(
            Array.isArray(standard.recommendedPluginIds)
              ? standard.recommendedPluginIds
              : Array.isArray(standard.pluginIds)
                ? standard.pluginIds
                : []
          );
        }
      } catch {
        if (aktiv) {
          setTemplates([]);
          setAvailablePlugins([]);
        }
      } finally {
        if (aktiv) setLaedtTemplates(false);
      }
    })();
    return () => {
      aktiv = false;
    };
  }, []);

  // Alle verfügbaren Space-Funktionen dynamisch aus den Templates & availablePlugins deduplizieren
  const alleVerfuegbarenFunktionen = useMemo(() => {
    const map = new Map<PluginId, { pluginId: PluginId; name: string; section: string }>();
    for (const p of availablePlugins) {
      if (!map.has(p.pluginId)) map.set(p.pluginId, p);
    }
    for (const tpl of templates) {
      for (const p of tpl.plugins ?? []) {
        if (!map.has(p.pluginId)) map.set(p.pluginId, p);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }, [templates, availablePlugins]);

  const ausgewaehlterParent = useMemo(
    () => moeglicheParents.find((p) => p.id === parentSpaceId) ?? null,
    [moeglicheParents, parentSpaceId]
  );

  const handleNameAendern = (wert: string) => {
    setName(wert);
    if (!slugManuell) {
      setSlug(bildeSlugVorschlag(wert));
    }
  };

  const handleParentWechseln = (nextId: string) => {
    setParentSpaceId(nextId);
    setStorageMode(nextId ? 'inherit_parent' : 'own');
  };

  const handleTemplateWaehlen = (tpl: SpaceStarterTemplateDTO) => {
    setGewaehltesTemplateId(tpl.id);
    setGewaehlteModule(
      Array.isArray(tpl.recommendedPluginIds)
        ? tpl.recommendedPluginIds
        : Array.isArray(tpl.pluginIds)
          ? tpl.pluginIds
          : []
    );
  };

  const toggleModul = (pluginId: PluginId) => {
    setGewaehlteModule((prev) =>
      prev.includes(pluginId) ? prev.filter((id) => id !== pluginId) : [...prev, pluginId]
    );
  };

  const weiterZuSchritt2 = (e: FormEvent) => {
    e.preventDefault();
    setFehler(null);
    if (name.trim().length < 2) {
      setFehler('Bitte gib einen Namen mit mindestens 2 Zeichen ein.');
      return;
    }
    setSchritt(2);
  };

  const handleErstellen = async (e: FormEvent) => {
    e.preventDefault();
    setFehler(null);
    setErstellt(true);
    try {
      const res = await coreApi.erstelleSpace({
        name: name.trim(),
        slug: slug.trim() || undefined,
        kind,
        parentSpaceId: parentSpaceId || null,
        description: description.trim() || undefined,
        accentColor,
        visibility,
        joinPolicy,
        memberListVisibility,
        inheritParentAdmins: parentSpaceId ? inheritParentAdmins : false,
        storageMode: parentSpaceId ? storageMode : 'own',
        initialPluginIds: gewaehlteModule,
      });
      await onSpaceErstellt(res.space.id);
    } catch (err) {
      setFehler(
        err instanceof CoreApiError ? err.message : 'Space konnte nicht erstellt werden.'
      );
      setErstellt(false);
    }
  };

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-sl-border pb-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-sl-heading">
            {ausgewaehlterParent
              ? `Neuer Unter-Space in ${ausgewaehlterParent.name}`
              : 'Neuen Space erstellen'}
          </h1>
          <p className="mt-1 text-xs text-sl-muted">
            Richte einen eigenen Arbeitsbereich für ein Team, einen Verein, eine Gruppe oder ein
            Projekt ein.
          </p>
        </div>

        <button
          type="button"
          onClick={onAbbrechen}
          className="sl-btn-ghost text-xs whitespace-nowrap"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Abbrechen</span>
        </button>
      </header>

      {/* Schritt-Anzeige */}
      <div className="flex items-center gap-6 border-b border-sl-border pb-3 text-xs">
        <button
          type="button"
          onClick={() => setSchritt(1)}
          className={`flex items-center gap-2 font-medium whitespace-nowrap ${
            schritt === 1 ? 'text-sl-heading' : 'text-sl-muted hover:text-sl-heading'
          }`}
        >
          <span className="font-mono text-sl-accent">01</span>
          <span>Rahmen & Einordnung</span>
        </button>
        <span aria-hidden="true" className="text-sl-border-strong">
          /
        </span>
        <button
          type="button"
          disabled={name.trim().length < 2}
          onClick={() => setSchritt(2)}
          className={`flex items-center gap-2 font-medium whitespace-nowrap disabled:opacity-45 ${
            schritt === 2 ? 'text-sl-heading' : 'text-sl-muted hover:text-sl-heading'
          }`}
        >
          <span className="font-mono text-sl-accent">02</span>
          <span>Arbeitsweise & Vorlage</span>
        </button>
      </div>

      {schritt === 1 ? (
        <form onSubmit={weiterZuSchritt2} className="space-y-6">
          <div className="sl-panel space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block space-y-1 text-xs text-sl-muted">
                <span>Name des Spaces *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => handleNameAendern(e.target.value)}
                  placeholder="z. B. Herren 1, U19 Offense, Sommercamp"
                  className="sl-input w-full px-3 py-2 text-xs"
                />
              </label>

              <label className="block space-y-1 text-xs text-sl-muted">
                <span>Typ</span>
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as SpaceKind)}
                  className="sl-input w-full px-3 py-2 text-xs"
                >
                  {SPACE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {holeSpaceKindLabel(k)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block space-y-1 text-xs text-sl-muted">
                <span>URL-Kürzel (Slug)</span>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => {
                    setSlugManuell(true);
                    setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                  }}
                  placeholder="herren-1"
                  className="sl-input w-full px-3 py-2 font-mono text-xs"
                />
              </label>

              {moeglicheParents.length > 0 && (
                <label className="block space-y-1 text-xs text-sl-muted">
                  <span>Einordnung</span>
                  <select
                    value={parentSpaceId}
                    onChange={(e) => handleParentWechseln(e.target.value)}
                    className="sl-input w-full px-3 py-2 text-xs"
                  >
                    <option value="">Eigenständiger Space (Ebene 0)</option>
                    {moeglicheParents.map((p) => (
                      <option key={p.id} value={p.id}>
                        Unter-Space von „{p.name}“ (Ebene {p.depth + 1})
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <label className="block space-y-1 text-xs text-sl-muted">
              <span>Kurzbeschreibung (optional)</span>
              <textarea
                rows={2}
                maxLength={280}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Wofür wird dieser Space genutzt?"
                className="sl-input w-full px-3 py-2 text-xs"
              />
            </label>
          </div>

          {/* Sichtbarkeit, Beitritt & Datenschutz */}
          <div className="sl-panel space-y-4">
            <h2 className="text-sm font-semibold text-sl-heading">Zugang & Datenschutz</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block space-y-1 text-xs text-sl-muted">
                <span>Sichtbarkeit</span>
                <select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as SpaceVisibility)}
                  className="sl-input w-full px-3 py-2 text-xs"
                >
                  <option value="private">Privat (nur Mitglieder)</option>
                  <option value="org">Organisationsintern</option>
                  <option value="public">Öffentlich auffindbar</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs text-sl-muted">
                <span>Beitritt</span>
                <select
                  value={joinPolicy}
                  onChange={(e) => setJoinPolicy(e.target.value as SpaceJoinPolicy)}
                  className="sl-input w-full px-3 py-2 text-xs"
                >
                  <option value="invite_only">Nur per Einladung</option>
                  <option value="approval">Beitrittsanfrage (Freigabe)</option>
                  <option value="open">Offener Beitritt</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs text-sl-muted">
                <span>Mitgliederliste</span>
                <select
                  value={memberListVisibility}
                  onChange={(e) =>
                    setMemberListVisibility(e.target.value as SpaceMemberListVisibility)
                  }
                  className="sl-input w-full px-3 py-2 text-xs"
                >
                  <option value="members">Für alle Mitglieder sichtbar</option>
                  <option value="admins_only">Nur für Admins sichtbar</option>
                </select>
              </label>
            </div>

            {ausgewaehlterParent && (
              <div className="space-y-3 border-t border-sl-border pt-3">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-sl-primary">
                  <span>
                    Admins von „{ausgewaehlterParent.name}“ automatisch als Admins übernehmen
                  </span>
                  <input
                    type="checkbox"
                    checked={inheritParentAdmins}
                    onChange={(e) => setInheritParentAdmins(e.target.checked)}
                    className="accent-sl-accent"
                  />
                </label>

                <label className="block space-y-1 text-xs text-sl-muted sm:max-w-xs">
                  <span>Dateispeicher</span>
                  <select
                    value={storageMode}
                    onChange={(e) => setStorageMode(e.target.value as SpaceStorageMode)}
                    className="sl-input w-full px-3 py-2 text-xs"
                  >
                    <option value="inherit_parent">
                      Speicherpool von „{ausgewaehlterParent.name}“ mitnutzen
                    </option>
                    <option value="own">Eigener Speicherpool</option>
                  </select>
                </label>
              </div>
            )}

            {/* Akzentfarbe */}
            <div className="space-y-2 border-t border-sl-border pt-3">
              <div className="text-xs text-sl-muted">Akzentfarbe</div>
              <div className="flex flex-wrap items-center gap-2">
                {AKZENT_PRESETS.map((farbe) => {
                  const aktiv = accentColor.toLowerCase() === farbe.toLowerCase();
                  return (
                    <button
                      key={farbe}
                      type="button"
                      onClick={() => setAccentColor(farbe)}
                      aria-label={`Akzentfarbe ${farbe}`}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-sl-sm border transition-transform ${
                        aktiv
                          ? 'scale-105 border-sl-heading ring-2 ring-sl-ring'
                          : 'border-sl-border hover:scale-105'
                      }`}
                      style={{ backgroundColor: farbe }}
                    >
                      {aktiv && <Check className="h-3.5 w-3.5 text-white" aria-hidden="true" />}
                    </button>
                  );
                })}
                <input
                  type="color"
                  aria-label="Eigene Akzentfarbe wählen"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="h-7 w-9 cursor-pointer rounded-sl-sm border border-sl-border bg-sl-canvas p-0.5"
                />
              </div>
            </div>
          </div>

          {fehler && <p className="text-xs text-sl-danger-text">{fehler}</p>}

          <div className="flex items-center justify-end gap-3">
            <button type="button" onClick={onAbbrechen} className="sl-btn-secondary text-xs">
              Abbrechen
            </button>
            <button type="submit" className="sl-btn-primary text-xs">
              <span>Weiter zur Arbeitsweise</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleErstellen} className="space-y-6">
          {/* Starter-Vorlagen */}
          <div className="space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-sl-heading">Starter-Vorlage wählen</h2>
              <p className="mt-0.5 text-xs text-sl-muted">
                Vorlagen aktivieren passende Arbeitsbereiche automatisch. Alles lässt sich später in
                den Space-Einstellungen ändern.
              </p>
            </div>

            {laedtTemplates ? (
              <div className="sl-panel py-8 text-center text-xs text-sl-muted">
                Vorlagen werden geladen…
              </div>
            ) : templates.length === 0 ? (
              <div className="sl-panel text-xs text-sl-muted">
                Dein Space wird zunächst leer angelegt. Du kannst jederzeit weitere Bereiche in den
                Space-Einstellungen aktivieren.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {templates.map((tpl) => {
                  const aktiv = gewaehltesTemplateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleTemplateWaehlen(tpl)}
                      className={`sl-card flex flex-col justify-between gap-3 text-left transition-colors ${
                        aktiv
                          ? 'border-sl-accent bg-sl-elevated'
                          : 'hover:border-sl-border-strong'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sl-heading">
                            <Sparkles className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
                            <span>{tpl.label}</span>
                          </span>
                          {aktiv && (
                            <Check className="h-4 w-4 text-sl-accent" aria-hidden="true" />
                          )}
                        </div>
                        <p className="text-xs leading-relaxed text-sl-muted">{tpl.description}</p>
                      </div>
                      <div className="text-[11px] text-sl-subtle">
                        {(tpl.plugins ?? []).length > 0
                          ? (tpl.plugins ?? []).map((p) => p.name).join(' · ')
                          : 'Ohne voraktivierte Bereiche'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Feinauswahl der einzelnen Funktionen */}
          {alleVerfuegbarenFunktionen.length > 0 && (
            <div className="sl-panel space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-sl-heading">
                  Bereiche individuell anpassen
                </h3>
                <span className="font-mono text-xs text-sl-subtle tabular-nums">
                  {gewaehlteModule.length} gewählt
                </span>
              </div>
              <div className="divide-y divide-sl-border">
                {alleVerfuegbarenFunktionen.map((fn) => {
                  const ausgewaehlt = gewaehlteModule.includes(fn.pluginId);
                  return (
                    <label
                      key={fn.pluginId}
                      className="flex cursor-pointer items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                    >
                      <span className="text-xs font-medium text-sl-heading">{fn.name}</span>
                      <input
                        type="checkbox"
                        checked={ausgewaehlt}
                        onChange={() => toggleModul(fn.pluginId)}
                        className="accent-sl-accent"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Zusammenfassung */}
          <div className="sl-panel flex items-center gap-3 text-xs text-sl-muted">
            <FolderTree
              className="h-4 w-4 shrink-0"
              style={{ color: accentColor }}
              aria-hidden="true"
            />
            <span>
              <strong className="font-semibold text-sl-heading">{name.trim()}</strong> ·{' '}
              {holeSpaceKindLabel(kind)}
              {ausgewaehlterParent ? ` · Unter-Space von ${ausgewaehlterParent.name}` : ' · Ebene 0'}
            </span>
          </div>

          {fehler && <p className="text-xs text-sl-danger-text">{fehler}</p>}

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setSchritt(1)}
              className="sl-btn-secondary text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Zurück</span>
            </button>

            <button
              type="submit"
              disabled={erstellt}
              className="sl-btn-primary text-xs disabled:opacity-60"
            >
              {erstellt ? 'Space wird erstellt…' : 'Space erstellen'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
