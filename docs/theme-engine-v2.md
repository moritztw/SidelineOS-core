# SidelineOS Theme Engine 2.0 – Entwickler-Referenz

Die **Theme Engine 2.0** ermöglicht Theme-Plugins einen tiefgreifenden visuellen Gestaltungsspielraum bei **100 % Update-Stabilität**: Themes liefern ausschließlich typisierte, streng validierte JSON-Presets im Plugin-Manifest (`plugin.json` → `themes[]`) sowie optional lokale `.woff2`-Schriftarten. Freies Roh-CSS oder DOM-Manipulationen sind bewusst ausgeschlossen.

---

## 1. Die 6 Gestaltungsebenen

| Ebene | Manifest-Feld | Möglichkeiten |
| :--- | :--- | :--- |
| **Farben & Zustände** | `tokens` (`--sl-bg-*`, `--sl-text-*`, `--sl-accent*`, `--sl-ring-focus`, `--sl-warning`, `--sl-info*`) | 27 strikte Hex-Farbtokens (`#RGB`, `#RRGGBB`, `#RRGGBBAA`); fehlende abgeleitete Tokens ergänzt der Core per Smart Derivation automatisch. |
| **Form & Geometrie** | `tokens` (`--sl-radius-sm/md/lg`, `--sl-border-width`, `--sl-accent-bar-height`) | Radien von `0px` (kantig/technisch) bis `28px` (weich/modern), Rahmenstärken `0px`, `1px`, `1.5px`, `2px`. |
| **Tiefe, Glas & Stil** | `style` (`cardStyle`, `shadow`) + `tokens` (`--sl-backdrop-blur`, `--sl-surface-opacity`, `--sl-topbar-opacity`) | `cardStyle`: `bordered` \| `elevated` \| `glass` \| `brutalist`; `shadow`: `none` \| `subtle` \| `soft` \| `crisp` \| `hard`. |
| **Hintergrund-Atmosphäre** | `backdrop` | `type`: `none` \| `radial-glow` \| `linear-gradient` \| `subtle-grid` \| `subtle-dots` mit geklemmter Deckkraft (`0.02–0.25`). |
| **Typografie & lokale Fonts** | `typography` (`display`, `sans`, `mono`) + `fonts[]` + `tokens` (`--sl-font-weight-heading`, `--sl-letter-spacing-*`) | Kuratierte Core-Font-Presets **oder** lokale `.woff2`-Dateien in `dist/` (max. 6 Schnitte, max. 512 KiB je Datei, 100 % offline/LAN-fähig). |
| **Shell-Stil, Dichte & Motion** | `style` (`navStyle`, `sidebarStyle`, `buttonStyle`, `density`, `motion`) | `navStyle`: `underline` \| `segmented` \| `minimal`; `sidebarStyle`: `floating` \| `docked`; `buttonStyle`: `solid` \| `soft` \| `outline`; `density`: `compact` \| `comfortable` \| `spacious`; `motion`: `smooth` \| `snappy` \| `reduced`. |

---

## 2. Beispiel-Preset (`plugin.json`)

```json
{
  "id": "matchday-pro",
  "name": "Matchday Pro (Glass)",
  "beschreibung": "Transluzente Analyse-Oberfläche mit subtilen Rasterlinien und kompakter Dichte.",
  "schemaVersion": 2,
  "colorScheme": "dark",
  "tokens": {
    "--sl-bg-canvas": "#090C10",
    "--sl-bg-topbar": "#0D1117",
    "--sl-bg-surface": "#121821",
    "--sl-border": "#243041",
    "--sl-border-strong": "#3B4D66",
    "--sl-text-heading": "#F8FAFC",
    "--sl-text-primary": "#E2E8F0",
    "--sl-text-muted": "#94A3B8",
    "--sl-accent": "#38BDF8",
    "--sl-radius-sm": "4px",
    "--sl-radius-md": "6px",
    "--sl-radius-lg": "12px",
    "--sl-backdrop-blur": "14px",
    "--sl-surface-opacity": "0.8"
  },
  "style": {
    "cardStyle": "glass",
    "navStyle": "segmented",
    "sidebarStyle": "docked",
    "buttonStyle": "soft",
    "density": "compact",
    "shadow": "soft",
    "motion": "snappy"
  },
  "backdrop": {
    "type": "subtle-grid",
    "colorA": "#38BDF8",
    "opacity": 0.08,
    "scale": 32
  },
  "fonts": [
    {
      "family": "ClubDisplay",
      "file": "fonts/club-display-700.woff2",
      "weight": "700",
      "style": "normal"
    }
  ],
  "typography": {
    "display": "ClubDisplay",
    "sans": "manrope",
    "mono": "jetbrains-mono"
  }
}
```

---

## 3. Vertrag für externe Fach-Plugins

Fach-Plugins profitieren automatisch von allen Theme-Varianten, wenn sie die stabilen Core-Klassen und Tailwind-Utilities nutzen:

- **Container & Flächen:** `.sl-card`, `.sl-card-interactive`, `.sl-panel`, `.sl-popover`, `.sl-divider`
- **Eingaben & Aktionen:** `.sl-input`, `.sl-btn-primary`, `.sl-btn-secondary`, `.sl-btn-ghost`
- **Navigation & Daten:** `.sl-nav-item` (`data-active="true"`), `.sl-table`
- **Tailwind-Utilities:** `bg-sl-surface`, `bg-sl-hover`, `bg-sl-active`, `text-sl-heading`, `text-sl-primary`, `text-sl-muted`, `border-sl-border`, `rounded-sl-sm`, `rounded-sl-md`, `rounded-sl-lg`, `shadow-sl-surface`

## 4. Abwärtskompatibilität & Sicherheit

- **v1-Themes** (nur Basis-Farben) funktionieren unverändert; der Core ergänzt Hover-, Active-, Soft-Accent-, Focus-Ring- und Kontrast-Tokens deterministisch.
- **Injection-Schutz:** Alle Token-Werte werden gegen strenge Regex- und Wertebereichs-Allowlists geprüft (`url()`, `expression()`, Pfad-Traversal `..` oder nicht-`.woff2`-Fonts werden verworfen).
- **WCAG-Kontrast-Check:** Die Theme-Galerie in Profil und System-Administration prüft Fließtext- und Button-Kontraste und zeigt bei Unterschreitung von WCAG AA (`< 4.5:1`) einen sachlichen Hinweis an.
