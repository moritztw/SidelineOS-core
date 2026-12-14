# SidelineOS: Stats – Clientseitige Analyse- & Tendenz-Engine

**Daten aus Live-Tracking, Videoanalyse und Scouting direkt im Browser auswerten – ohne Serverlast und tolerant gegenüber Lücken**

## 1. Die Ausgangsidee: Eine Auswertungs-Zentrale für alle Datenquellen

Im modernen Coaching entstehen Spieldaten an ganz unterschiedlichen Orten: hektisch getappt an der Sideline während des Spiels, detailliert getaggt am Montagabend bei der Videoanalyse oder gesammelt über mehrere Gegner-Spiele hinweg. Wenn jedes Tool seine eigene Statistik-Oberfläche baut, entstehen Datensilos und widersprüchliche Auswertungen.

**SidelineOS Stats** löst dieses Problem durch eine radikale Entkopplung von **Datenerfassung** und **Datenauswertung**. Das Modul fungiert als universelle Analyse-Schnittstelle und Auswertungs-Dashboard für das gesamte SidelineOS-Ökosystem – unabhängig davon, ob die Daten aus **Tendency**, dem **Video-Plugin** oder einem anderen Modul stammen.

## 2. Clientseitige Berechnung: Sofortige Ergebnisse ohne Serverlast

Statt bei jedem Filterklick rechenintensive Datenbankabfragen an den Server zu schicken, verlagert **SidelineOS Stats** die komplette Analyse-Engine direkt in den Browser bzw. die App des Nutzers:

* **Verzögerungsfreie Interaktion:** Coaches können in der Halbzeit oder im Meeting beliebig zwischen Downs, Formationen, Spielhälften oder mehreren Spielen wechseln – die neuen Wahrscheinlichkeiten stehen in Echtzeit bereit.

* **Null Server-Überlastung:** Selbst wenn am Spieltag Dutzende Teams gleichzeitig ihre Halbzeit-Tendenzen abrufen, bleibt die Server-Infrastruktur komplett entlastet.

* **Offline-tauglich:** Einmal geladene Spieldatensätze lassen sich auch in der Kabine ohne WLAN weiter analysieren.

## 3. Built for Reality: Arbeiten mit unvollständigen Datensätzen

In der Praxis ist kaum ein Live-Datensatz zu 100 % vollständig: Im ersten Quarter wird noch jede Formation notiert, im spannenden vierten Quarter nur noch *Down, Distance* und *Run/Pass*.

**SidelineOS Stats** ist von Grund auf darauf ausgelegt, mit solchen Lücken sauber umzugehen, statt Ergebnisse zu verfälschen:

* **Dynamische Stichprobenbasis:** Fehlt bei einzelnen Spielzügen die Formation, werden diese Plays bei der Formations-Auswertung automatisch ausgeklammert, fließen aber in die allgemeine *Run/Pass*-Verteilung weiterhin voll mit ein.

* **Transparente Konfidenz (`n=...`):** Jede Kennzahl zeigt direkt an, auf wie vielen gültigen Spielzügen sie basiert und wie hoch ihre statistische Aussagekraft ist (*Hohe, Mittlere oder Geringe Relevanz*). So erkennt ein Coach sofort, ob eine *82 % Pass-Tendenz* auf elf belastbaren Snaps beruht oder nur auf einem einzigen Zufallstreffer.

## 4. Das Auswertungs-Dashboard im Überblick

![UI](SidelineOS-stats_ui.jpeg)

Wie im UI-Entwurf zu sehen, bereitet das Dashboard komplexe Spiel- und Saisondaten im ruhigen, redaktionellen Stil von SidelineOS auf:

### A. Perspektivwechsel & Datenquellen-Mix (Linke Sidebar)

* **Gegner-Scouting vs. Self-Scouting:** Mit einem Klick wechselt der Nutzer zwischen der Analyse des Gegners, dem Check der eigenen Offense (um eigene berechenbare Muster aufzudecken) und der eigenen Defense.

* **Flexible Datenbasis:** Einzelne Spiele oder ganze Spielserien lassen sich per Checkbox kombinieren – inklusive der Möglichkeit, Live-Daten aus **Tendency** und nachbearbeitete Szenen aus dem **Video-Plugin** nahtlos zusammenzuführen.

### B. Top-KPIs & Auto-Insights (Oberer Kartenbereich)

Vier kompakte Übersichtskarten liefern auf einen Blick die wichtigsten Leitplanken: den gesamten *Playcalling-Mix (Pass/Run)*, kritische *3rd-Down-Tendenzen*, auffällige *Formations-Raten* sowie *Erfolg & Effizienz (Yards/Play und First Downs)*. Ein integrierter **Tendenz-Scanner** hebt zudem automatisch die stärksten Muster hervor, ohne dass der Coach lange suchen muss.

### C. Situative Matrix & Formations-Korrelationen (Hauptbereich)

* **Tendenzen nach Situation:** Eine übersichtliche Balken-Matrix zeigt für jede *Down & Distance*-Kombination (`1st & 10`, `2nd & Short`, `3rd & Long` etc.) das exakte Verhältnis von Lauf- zu Passspiel.

* **Formations- & Personnel-Tendenzen:** Sortierte Karten zeigen auf einen Blick, welche Aufstellungen oder Feldpositionen (z. B. *12 Personnel*, *Strong Side Right* oder *Left Hash*) beim Gegner oder im eigenen Playcalling bestimmte Spielzüge verraten.

## 5. Fazit

**SidelineOS Stats** macht aus rohen Einzelbeobachtungen verwertbares Coaching-Wissen. Als leichtgewichtige, clientseitige Rechen-Engine mit klarer Oberfläche schlägt das Modul die Brücke zwischen schnellem Live-Tracking am Spieltag und tiefer Videoanalyse in der Trainingswoche.
