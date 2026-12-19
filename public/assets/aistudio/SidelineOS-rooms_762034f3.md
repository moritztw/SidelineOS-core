# Architektur-Pitch: `SidelineOS-rooms` – Echtzeit-Kollaboration & Präsentations-Hub für SidelineOS

## 1. Die Vision: Alles an einem Ort präsentieren, ohne doppelte Oberflächen zu bauen

Sportliche Analyse und Team-Organisation finden im Dialog statt: beim **Video-Review** nach dem Spiel, bei der **Playbook-Besprechung** der Coordinators oder beim **kurzen 1:1-Feedback** zwischen Coach und Spieler. Teams brauchen einen gemeinsamen digitalen Raum, in dem sie miteinander sprechen und gleichzeitig Inhalte aus verschiedenen Bereichen von SidelineOS ansehen, wechseln und steuern können.

Mit **`SidelineOS-rooms`** erhält SidelineOS eine vollwertige, modular aufgebaute Echtzeit-Schicht, die nahtlos in das **Space- und Nutzer-Modell** integriert ist:

* **Zentraler Präsentations-Hub (1+3-Bühne):** Der Coach steuert Video-Wechsel, Playbook-Wechsel, Gameplan-Notizen und Kamera-Quellen direkt an einem Ort – ohne während des Meetings ständig zwischen Unterseiten springen zu müssen.
* **Keine doppelten Editoren durch Bridge-Plugins:** Über schlanke Übersetzer-Plugins (`SidelineOS-rooms-video`, `SidelineOS-rooms-playbook`, `SidelineOS-rooms-sheet`) werden die echten Komponenten und Inhalte der Fach-Plugins direkt in die Bühne eingehängt.
* **Nahtlos in Spaces & „Mein Bereich“:** Jeder Space (bis Subspace-Ebene 3) besitzt ab Werk eigene sowie parallele Live-Räume (inklusive Vererbung vom Wurzel-Space); in *„Mein Bereich“* kann jeder Nutzer sofort private Ad-hoc-Räume mit Gast-Links öffnen.

---

## 2. Die Gesamt-Architektur: Input-Bridges → `SidelineOS-rooms` → Transport-Treiber

`SidelineOS-rooms` selbst bleibt frei von Fachlogik (Video, Taktik, Notizen) und frei von konkreter Streaming-Technik (WebRTC, SFU, RTMP). Es fungiert als **Medien-Router, Übersetzer und Bühnen-Komponist** zwischen zwei austauschbaren Treiber-Gruppen:

```text
┌─────────────────────────────┐      ┌──────────────────────────────────┐      ┌─────────────────────────────┐
│   INPUT-BRIDGES (Quellen)   │      │      SidelineOS-rooms (Hub)      │      │  TRANSPORT-TREIBER (Netz)   │
│                             │      │                                  │      │                             │
│ • SidelineOS-rooms-video    │      │ • Komponiert 1+3-Bühne & Slots   │      │ • SidelineOS-rooms-p2p      │
│ • SidelineOS-rooms-playbook │─────►│ • Stellt Quick-Picker bereit    │─────►│ • SidelineOS-rooms-srs      │
│ • SidelineOS-rooms-sheet    │      │ • Prüft Storage-Egress & Limits  │      │ • SidelineOS-rooms-livekit  │
│ • Webcam & Screen-Share     │      │ • Verwaltet Räume, Rechte & Chat │      │ • SidelineOS-rooms-galene   │
│   (Builtin)                 │      │                                  │      │ • SidelineOS-rooms-youtube  │
└─────────────────────────────┘      └──────────────────────────────────┘      └─────────────────────────────┘
                                                      │
                                                      ▼
                                     ┌──────────────────────────────────┐
                                     │             CLIENT               │
                                     │ • Offener Sprachchat (Bottom-Dock)│
                                     │ • 1 Hauptblock + 3 Nebenblöcke   │
                                     │ • Vollbild & Pop-out je Block    │
                                     └──────────────────────────────────┘
```

---

## 3. Das UI- & Bühnenmodell: Präsentations-Hub & Bottom Live-Dock

### A. Die 1+3-Bühne (1 Hauptblock + bis zu 3 Nebenblöcke)
Sowohl der Präsentations-Hub für den Coach als auch die Live-Ansicht für die Zuschauer bauen auf einer klaren, strukturierten **1+3-Bühne** auf:

* **1 Hauptblock (Fokus-Fläche):** Der zentrale Arbeitsbereich der Sitzung (z. B. das laufende Spielvideo aus `SidelineOS-video` inklusive synchronisiertem Timecode und Live-Telestrator).
* **Bis zu 3 Nebenblöcke (Kontext-Spalte):** Ergänzende Inhalte direkt daneben – zum Beispiel:
  1. *Nebenblock 1:* Das zugehörige Play aus `SidelineOS-playbook`
  2. *Nebenblock 2:* Der aktuelle Gameplan oder eine Notiz aus `SidelineOS-sheet`
  3. *Nebenblock 3:* Die Coach-Webcam (oder ein zweiter Kamera-Winkel / Screen-Share)
* **Unabhängiges Vollbild & Pop-out-Fenster:** Jeder der vier Blöcke (Hauptblock sowie Nebenblock 1–3) lässt sich unabhängig im **Vollbildmodus** oder als **eigenes Pop-out-Fenster** öffnen – ideal für Multi-Monitor-Setups im Coaching-Büro oder Meetingraum.

### B. Direkter Inhaltswechsel im Hub + In-Place-Fernsteuerung
* **Quick-Picker direkt am Slot:** Klickt der Coach im Haupt- oder Nebenblock auf *„Quelle / Inhalt wechseln“*, öffnet sich ein kompaktes Auswahl-Popover des jeweiligen Bridge-Plugins (z. B. *Clip aus Playlist wählen*, *Play aus Playbook wählen*, *Notiz auswählen*). Der Wechsel passiert in Sekunden, ohne die Bühne zu verlassen.
* **Untere Live-Steuerungsleiste (Bottom Dock):** Am unteren Bildschirmrand liegt eine dauerhafte Kontrollleiste mit Live-Status, Teilnehmerzahl, Mikrofon, Kamera, Bildschirm teilen, Raum-Einstellungen und *„Sitzung beenden“*. Wechselt der Coach doch einmal direkt in eine reguläre Fach-Ansicht (z. B. den großen Playbook-Editor), bleibt das Bottom-Dock sichtbar und erlaubt das direkte Senden auf einen der 1+3-Slots.

---

## 4. Das Bridge-Plugin-Konzept (`RoomInputAdapter`)

Damit Fach-Plugins (`SidelineOS-video`, `SidelineOS-playbook`, `SidelineOS-sheet`) weder eigenen Konferenz-Code schreiben noch in `SidelineOS-rooms` hart verdrahtet werden müssen, definiert `SidelineOS-rooms` eine schlanke **`RoomInputAdapter`-Schnittstelle**:

```typescript
export interface RoomInputAdapter<TState = unknown> {
  readonly id: string;                 // z. B. "video", "playbook", "sheet"
  readonly label: string;              // z. B. "Video & Analyse"
  readonly icon: string;

  // 1. Kompaktes Auswahl-Menü im Präsentations-Hub (Clip/Play/Notiz wechseln)
  renderQuickPicker(props: {
    spaceId: string;
    currentSelectionId?: string;
    onSelect: (resourceId: string) => void;
  }): ReactNode;

  // 2. Interaktive Ansicht für den Coach im Slot (emittiert Live-Änderungen)
  renderPresenterSlot(props: {
    resourceId: string;
    state: TState;
    onStateChange: (patch: Partial<TState>) => void;
  }): ReactNode;

  // 3. Reduzierte Live-Ansicht für die Zuschauer (Read-Only Sync)
  renderSpectatorSlot(props: {
    resourceId: string;
    state: TState;
  }): ReactNode;

  // 4. Prüft, ob direkt aus dem Storage synchronisiert werden kann (ohne Video-Stream)
  supportsDirectClientSync?(spaceId: string): Promise<boolean>;
}
```

Jedes Bridge-Plugin (`SidelineOS-rooms-video`, `SidelineOS-rooms-playbook` etc.) kapselt ausschließlich diese Übersetzung und bindet die echten Komponenten und Daten seines jeweiligen Fach-Plugins ein.

---

## 5. Audio-, Transport- & Skalierungs-Strategie

### A. Offener Sprachchat (treiberunabhängig)
Unabhängig vom gewählten Transport-Treiber bietet die untere Steuerungsleiste immer denselben offenen Sprachkanal (Mute/Unmute, Push-to-Talk, Gerätewahl, individuelle Lautstärke, Sprecher-Indikator sowie Moderationsrechte für Präsentatoren).

### B. Hybrid-Transport & „Zero-Cost“-Egress-Logik
`SidelineOS-rooms` entscheidet pro aktivem Slot automatisch über den effizientesten Transportweg:
1. **Direct-Client-Sync (Null Server- & Stream-Last):**
   * Meldet ein Input-Adapter `supportsDirectClientSync = true` (z. B. `SidelineOS-rooms-video` auf einem egress-freien Cloudflare-R2- oder LAN-Storage mit `hasEgressCosts = false`, sowie `SidelineOS-rooms-playbook` und `SidelineOS-rooms-sheet`), beziehen die Clients die Daten direkt und `SidelineOS-rooms` synchronisiert lediglich Timecode, Telestrator-Striche und Auswahl-States.
2. **Transport-Treiber (`SidelineOS-rooms-*`):**
   * Hat der Storage **Egress-Kosten** (`hasEgressCosts = true`) oder handelt es sich um **Webcam / Bildschirm**, wird der Inhalt als Stream über den aktiven Transport-Treiber (`p2p`, `srs`, `livekit`, `galene`, `youtube`) verteilt.

### C. Zero-Config-Einstieg mit P2P & Vererbung für große Vereine
* **Ab Werk startklar (`SidelineOS-rooms-p2p`):** Kleine Spaces, Coaching-Staffs und private Räume in *„Mein Bereich“* laufen komplett ohne externen Medienserver per Peer-to-Peer – begrenzt auf ein stabiles Teilnehmer-Limit ($X$, z. B. 6–8 Personen).
* **Nahtloses Upgrade (`Bring Your Own Server / API`):** Wird das Limit $X$ in einem größeren Team-Space erreicht, verweist ein Hinweis direkt auf die **Space-Einstellungen**, wo ein Admin einen eigenen oder kostenlosen externen Treiber (`livekit`, `galene`, `srs`, `daily`, `youtube`) hinterlegen kann. Einmal im Wurzel-Space konfiguriert, erben alle Subspaces die Verbindung automatisch.

---

## 6. Einheitliche Repository-Struktur

Alle Bausteine folgen einem einheitlichen, selbsterklärenden Namespace unter `SidelineOS-rooms-*`:

```text
SidelineOS-rooms                    # Kern: Raum-Verwaltung, Präsentations-Hub (1+3), Bottom-Dock, Schnittstellen
│
├── Input-Bridges (Übersetzer zu Fach-Plugins)
│   ├── SidelineOS-rooms-video      # Bindet SidelineOS-video an (Quick-Picker, Sync-Player, Telestrator)
│   ├── SidelineOS-rooms-playbook   # Bindet SidelineOS-playbook an (Play-Picker, Live-Taktiktafel)
│   └── SidelineOS-rooms-sheet      # Bindet SidelineOS-sheet / Notizen an (Gameplan- & Call-Sheet-Sync)
│
└── Transport-Treiber (Audio- & Stream-Infrastruktur)
    ├── SidelineOS-rooms-p2p        # Voice- & Kleingruppen-Treiber (WebRTC-Mesh bis Limit X)
    ├── SidelineOS-rooms-mumble     # Voice-Treiber (Mumble / Murmur Audio-Only)
    ├── SidelineOS-rooms-srs        # Stream-Treiber (SRS / MediaMTX Echtzeit-WebRTC WHIP/WHEP)
    ├── SidelineOS-rooms-youtube    # Stream-Treiber (Nicht-gelisteter YouTube-Livestream)
    ├── SidelineOS-rooms-livekit    # Kombinierter Treiber: Voice & Stream (LiveKit Cloud / Self-Hosted)
    ├── SidelineOS-rooms-galene     # Kombinierter Treiber: Voice & Stream (Galène SFU)
    └── SidelineOS-rooms-daily      # Kombinierter Treiber: Voice & Stream (Daily.co / 100ms)
```

---

## 7. Fazit

Durch die Kombination aus **Präsentations-Hub (1+3-Bühne)**, **Bridge-Plugins (`SidelineOS-rooms-video`, `-playbook`, `-sheet`)** und **austauschbaren Transport-Treibern** bleibt jedes einzelne Repository klein, fokussiert und wartungsarm – während Coaches und Teams eine durchgängige Live-Umgebung erhalten, in der sie ohne Unterbrechung analysieren, erklären und zusammenarbeiten können.