# SidelineOS: Mobile Core-App – Offline-First, Modularität & Zero-Friction am Spielfeldrand

**Eine native Android- & iOS-App-Architektur, die sich modular aus Fach-Plugins zusammensetzt, Funklöcher souverän wegsteckt und spontane Helfer ohne Konto-Zwang abholt**

## 1. Die Ausgangsidee: Warum eine native Core-App neben der Web-Oberfläche?

Moderne Web-Apps und Progressive Web Apps (PWAs) decken im Browser bereits sehr viel ab – stoßen im rauen Sportplatz- und Stadion-Alltag aber an klare Systemgrenzen, insbesondere unter iOS: Web-Push erfordert dort eine umständliche manuelle Home-Screen-Installation, Browser-Caches können nach wenigen Tagen Inaktivität geleert werden, und echte Hintergrund-Synchronisation bei schlechtem Empfang findet nicht zuverlässig statt.

Die **SidelineOS Mobile Core-App** (für Android und iOS auf Basis von React Native / Expo) schließt genau diese Lücke. Sie ist bewusst **kein schwerer Monolith**, sondern ein hochgradig schlanker App-Kern, der sich auf die Dinge konzentriert, die nur eine native App zuverlässig leisten kann – während sämtliche Fachfunktionen sauber getrennt aus den jeweiligen Plugin-Repositories kommen.

## 2. Drei Kernaufgaben des App-Cores (Schlank & Fokussiert)

Der App-Core bleibt bewusst frei von spezifischer Sport- oder Medienlogik (wie Video-Schnitt oder Scouting-Formeln) und stellt stattdessen drei zentrale Infrastruktur-Dienste für alle eingebundenen Module bereit:

1. **Verbindung zur Heimat-Instanz (1 Server, keine Überladung):**
   Jede App-Installation verbindet sich fest mit genau einer Vereins- oder Team-Instanz. Auf einen unübersichtlichen Multi-Server-Wechsler wird bewusst verzichtet – den vereinsübergreifenden Austausch übernimmt die geplante Federation zwischen den SidelineOS-Instanzen.
2. **Zentrale Offline-First- & Sync-Engine:**
   Ein lokaler, persistenter Speicher (SQLite) samt automatischer Sync-Queue im Core sorgt dafür, dass erfasste Daten an der Sideline oder auf dem Trainingsplatz auch im tiefsten Funkloch sicher gespeichert bleiben. Sobald wieder Netzverbindung besteht, gleicht die Engine die Daten im Hintergrund mit dem Server ab – inklusive Unterstützung für idempotente Full-State-Pushes.
3. **Zuverlässige Push-Benachrichtigungen:**
   Kurzfristige Platzwechsel, abgesagte Trainings oder neue Video-Analysen landen ohne Umwege direkt auf dem Sperrbildschirm von Coaches und Spielern.

## 3. Modulare Architektur: Build-Zeit-Pakete + Laufzeit-Steuerung

Da die App-Stores das dynamische Nachladen von fremdem nativem Programmcode zur Laufzeit untersagen, überträgt **SidelineOS Mobile** die bewährte Multi-Repository-Struktur sauber auf die Mobile-Welt:

* **Plugin-Pakete aus den Fach-Repositories:** Jedes Plugin (z. B. `SidelineOS-tendency`, `SidelineOS-stats`, `SidelineOS-runbook` oder `SidelineOS-video`) entwickelt seinen nativen mobilen UI- und Logik-Anteil als eigenständiges Paket in seinem eigenen Repository.
* **Integration zur Build-Zeit:** Beim Kompilieren der Core-App werden die verfügbaren Plugin-Pakete als Dependencies eingebunden.
* **Laufzeit-Capabilities & HTML5-Fallback:** Nach dem Verbinden mit dem Server prüft die App, welche Plugins auf dieser Instanz tatsächlich aktiv sind, und schaltet nur die entsprechenden nativen Module frei. Hat ein Verein ein neues oder seltenes Community-Plugin installiert, für das noch kein natives App-Paket existiert, öffnet die App es nahtlos in einer authentifizierten In-App-WebView im gewohnten SidelineOS-Design.

## 4. User Experience: Zwei maßgeschneiderte Einstiegswege

### A. Der Vereins-Alltag (Coaches & Stammspieler)
Nach dem einmaligen Verbinden mit dem Vereins-Server und dem Login steht die komplette SidelineOS-Umgebung nativ bereit. Ein Tippen auf eine Push-Benachrichtigung führt direkt ins passende Modul; am Spieltag laufen Live-Tracking (`Tendency`) und Auswertung (`Stats`) verzögerungsfrei und komplett offline-fähig über den lokalen App-Speicher.

### B. Der Zero-Friction-Gastmodus (Spontane Helfer ohne Account)
Auf dem Sportplatz muss es oft schnell gehen: Ein verletzter Spieler oder ein Elternteil auf der Tribüne soll spontan beim Tracking helfen – ohne vorher einen Vereins-Account anzulegen oder Passwörter zu vergeben. Ein Scan eines Session-QR-Codes löst eine nahtlose Kaskade aus:

* **Direct-to-Module bei installierter App:** Ist die App bereits auf dem Gerät, öffnet der Link sie ohne Login-Screen und **ohne Hauptnavigation** direkt in der reduzierten Eingabemaske des freigegebenen Moduls (z. B. `Tendency` im Tribünen-Fokus).
* **Nativ ohne Installation (Apple App Clips) & PWA-Fallback:** Ist die App noch nicht installiert, startet auf dem iPhone per *Apple App Clip* in wenigen Sekunden eine schlanke native Mini-App direkt im gewünschten Modul. Auf Android oder Geräten ohne App-Clip-Support öffnet derselbe Link sofort die mobile Web-App (PWA) im ablenkungsfreien Gast-Modus inklusive lokalem Browser-Cache.

## 5. Fazit

Die **SidelineOS Mobile Core-App** verbindet das Beste aus zwei Welten: Maximal verlässliche Offline-Fähigkeit, Hintergrund-Sync und echte Push-Benachrichtigungen für das Kernteam – kombiniert mit einem hürdenfreien QR-Code-Einstieg ohne Konto-Zwang für spontane Helfer und einer modularen Architektur, die mit jedem neuen Plugin mitwächst, ohne den App-Kern aufzublähen.