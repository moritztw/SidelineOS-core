# SidelineOS: Tendency – Kollaboratives Live-Scouting & Play-Tracking

**Spielzüge in Echtzeit erfassen, im Team zusammenführen und Tendenzen sichtbar machen – selbst ohne Netzverbindung**

## 1. Die Ausgangsidee: Maximale Geschwindigkeit an der Sideline

Im American Football entscheiden oft wenige Sekunden zwischen den Snaps über die nächste taktische Anpassung. Klassische Scouting-Tools scheitern im Live-Betrieb jedoch meist an zwei Hürden: Entweder sind die Eingabemasken auf dem Smartphone zu klein und überladen, oder ein einzelner Coach schafft es schlicht nicht, gleichzeitig Formation, Personnel, Down, Distance und Play-Ergebnis zu notieren.

**SidelineOS Tendency** löst genau dieses Problem. Es ist ein auf Geschwindigkeit, Daumen-Ergonomie und Teamarbeit ausgelegtes Erfassungs-Plugin für den Spieltag und das Scouting – bewusst frei von überladener Auswertungslogik, damit jeder Tap sitzt.

## 2. Drei klare Ansichten für jeden Einsatzort

Wie in den UI-Entwürfen dargestellt, trennt das Plugin konsequent zwischen der schnellen mobilen Erfassung am Spielfeldrand und der strukturierten Übersicht auf Tablet oder Laptop:

### A. Mobile Live-Eingabemaske (Sortiert nach Relevanz)

![UI](SidelineOS-tendency_tracking_ui.jpeg)

Die Smartphone-Oberfläche nutzt großflächige, daumenfreundliche Bedienelemente im ruhigen SidelineOS-Design und fragt Informationen strikt von **oben nach unten nach ihrer statistischen Aussagekraft** ab:

1. **Situation & Play-Typ (Der Kern):** Ganz oben stehen *Seite (Offense/Defense)*, *Down*, *Distanz-Bucket (Short, Med, Long)* sowie große Buttons für *Run/Pass* und *Richtung*. Intelligente Vorbelegungen (z. B. automatisches Weiterschalten auf `2nd & 5` nach einem 5-Yard-Lauf) reduzieren die Eingabe oft auf einen einzigen Tip.

2. **Formation & Aufstellung (Pre-Snap):** Im mittleren Bereich folgen *Hash*, *Personnel* (z. B. `11`, `12`, `21`) und *Formation* (z. B. `Spread 2x2`, `Trips 3x1`).

3. **Eigener Call & Ergebnis (Optional):** Ganz unten liegen *Eigener Playcall/Coverage*, schnelle Yard-Chips (`-5` bis `+10`) und Ereignis-Flags (*First Down*, *Explosive Play*, *Turnover*) für das spätere Self-Scouting.

Muss ein Tracker unter Zeitdruck abbrechen, reicht bereits der oberste Block für einen vollwertigen Datensatz.

### B. Spielzüge & Downs (Play-by-Play & Konfliktlösung)

![UI](SidelineOS-tendency_history_ui.jpeg)

Auf dem Desktop oder Tablet in der Halbzeit bietet die Spielzug-Übersicht eine chronologische Liste aller erfassten Snaps – inklusive Status-Badges, Filter nach eigener Offense, gegnerischer Offense oder Defense sowie direktem Absprung in das **Stats-Modul**.

### C. Einladen & Fokus-Filter (Arbeitsteilung leicht gemacht)

Über einen **Session-Link oder QR-Code** können weitere Coaches, verletzte Spieler oder Helfer auf der Tribüne spontan zum Tracking eingeladen werden – **auch ohne eigenen Vereins-Account**.

* **Wählbarer Fokus:** Sowohl der Ersteller des QR-Codes als auch der Helfer selbst können den Eingabefokus festlegen (z. B. *„Komplett“*, *„Nur Formation & Personal (Tribüne)“* oder *„Nur Run/Pass & Yards (Sideline)“*). Nicht benötigte Bereiche werden in der Eingabemaske automatisch ausgeblendet.

## 3. Offline-fähiges Multi-User-Merging & Intelligente Vorannahmen

Sportplätze und Stadien haben oft schlechten Empfang. Deshalb verlässt sich **Tendency** nicht auf eine permanente Internetverbindung oder synchronisierte Live-Zähler:

* **Lokal & Offline-sicher:** Jedes Gerät speichert erfasste Spielzüge sofort lokal mit präzisem Zeitstempel und Spielkontext (*Quarter, Down, Distance, Feldzone*). Kehrt die Verbindung zurück, führt das System die Daten aller Tracker automatisch zusammen.

* **Komplementäre Ergänzung:** Notiert Tracker A auf der Tribüne die Formation und Tracker B an der Sideline das Play-Ergebnis, verschmilzt das System beide Eingaben verlustfrei zu einem vollständigen Spielzug.

* **Automatische Vorannahmen bei Widersprüchen:** Sollten zwei Tracker bei einem Feld uneinig sein (z. B. *Run* vs. *Pass*), trifft das System eine transparente Vorannahme anhand einer dreistufigen Logik:
  1. **Mehrheitsentscheid** (bei drei oder mehr Trackern).
  2. **Spezifität schlägt Allgemeinheit** (genauere Angaben ergänzen grobe Kategorien).
  3. **Statistische Plausibilität:** Über die Anbindung an **SidelineOS Stats** prüft das System, welche Option in dieser Spielsituation bisher wahrscheinlicher war (z. B. *82 % Pass-Tendenz bei 3rd & Long*), markiert den Spielzug mit einem dezenten Hinweis und nutzt diesen Wert vorläufig, bis ein Coach in der Übersicht per Klick die endgültige Entscheidung trifft.

## 4. Fazit

**SidelineOS Tendency** verwandelt hektisches Zettel-Scouting in einen ruhigen, kollaborativen Prozess. Durch die klare Trennung von Datenerfassung und Auswertung bleibt das Tool am Spielfeldrand blitzschnell – und liefert gleichzeitig die saubere Datenbasis für fundierte Entscheidungen in der Halbzeit und in der Trainingswoche.
