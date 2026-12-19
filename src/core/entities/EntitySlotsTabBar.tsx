import { useEffect, useState, type ReactNode } from 'react';

export interface EntitySlotTabItem {
  key: string;
  label: string;
  content: ReactNode;
}

/**
 * Echte Core-Tab-Leiste für Funktions-Slots (`ui:entity-slot`) mit `region: 'tab'`
 * (oder Legacy `placement: 'tab'`), sobald mehrere Tab-Slots an derselben Entität hängen.
 */
export function EntitySlotsTabBar({ tabs }: { tabs: readonly EntitySlotTabItem[] }) {
  const [aktiverKey, setAktiverKey] = useState<string>(tabs[0]?.key ?? '');

  useEffect(() => {
    if (tabs.length === 0) return;
    if (!tabs.some((t) => t.key === aktiverKey)) {
      setAktiverKey(tabs[0].key);
    }
  }, [tabs, aktiverKey]);

  if (tabs.length === 0) return null;
  if (tabs.length === 1) {
    return <div className="space-y-3">{tabs[0].content}</div>;
  }

  const aktueller = tabs.find((t) => t.key === aktiverKey) ?? tabs[0];

  return (
    <div className="space-y-3">
      <div
        role="tablist"
        aria-label="Zusatzbereiche"
        className="flex flex-wrap items-center gap-1 border-b border-sl-border"
      >
        {tabs.map((tab) => {
          const aktiv = tab.key === aktueller.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={aktiv}
              onClick={() => setAktiverKey(tab.key)}
              className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                aktiv
                  ? 'border-sl-accent text-sl-heading'
                  : 'border-transparent text-sl-muted hover:text-sl-heading'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel">{aktueller.content}</div>
    </div>
  );
}
