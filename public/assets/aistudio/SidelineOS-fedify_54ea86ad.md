# SidelineOS: Federation – Instanzübergreifende Vernetzung & Offline-Mirroring

**Eine flache, zweistufige Föderations-Architektur auf Basis von Fedify, die Vereine vernetzt, Homeserver einbindet und Trainingslager komplett offline arbeitsfähig macht**

## 1. Die Ausgangsidee: Mehr als nur „Server verbinden“

SidelineOS ist konsequent **nutzerzentriert** aufgebaut: Auf einer einzelnen Instanz arbeiten Einzelnutzer, mehrere Teams und ganze Vereine parallel – und einzelne Coaches oder Spieler gehören oft gleichzeitig mehreren dieser Gruppen über verschiedene Instanzen hinweg an.

Gleichzeitig bringt der Sportalltag zwei sehr unterschiedliche Anforderungen mit sich:
1. **Offener Austausch nach außen:** Spieler und Coaches über Vereins- und Instanzgrenzen hinweg einladen, Termine teilen und Scouting-Daten austauschen.
2. **Autarke Arbeitskopien nach innen:** Auf dem eigenen Homeserver mit großem lokalem Speicher arbeiten oder mit einem Raspberry Pi / Mini-PC ins Trainingslager (Camp) fahren – und dort ohne Internetverbindung Videos analysieren und Spielzüge tracken, bis der Server wieder online ist.

Statt dafür zwei völlig getrennte Systeme zu bauen, löst **SidelineOS Federation** beide Welten über **einen gemeinsamen technischen Unterbau (Fedify / ActivityPub-Queues)**, getrennt in **zwei klare funktionale Ebenen**.

---

## 2. Die zwei Ebenen der Föderation (Flach & ohne Verschachtelung)

Um komplexe Server-Hierarchien zu vermeiden, bleibt die Topologie flach (Peer-to-Peer), unterscheidet aber strikt zwischen externem Netzwerk und autorisierter Bereichs-Spiegelung:

### Ebene 1: Allgemeine Föderation (Netzwerk & Zusammenarbeit)
* **Zweck:** Vernetzung eigenständiger SidelineOS-Instanzen ohne zentrale Plattform-Abhängigkeit.
* **Identität (`@user@instanz.tld`):** Jeder Nutzer, jedes Team und jeder Verein ist ein souveräner Actor. Tritt ein Nutzer von `instanz-a.de` einem Team auf `instanz-b.de` bei, entsteht dort lediglich ein verknüpfter Proxy-Eintrag – der Login erfolgt kryptografisch über die Heimat-Instanz (OIDC / WebFinger), und alle Termine sowie Freigaben fließen automatisch in seinen persönlichen Aggregator.
* **Verwaltung:** Admins können bestehende Accounts per Handle einladen oder für neue Mitglieder lokale Managed-Accounts anlegen, die diese später per Einladungslink übernehmen oder mit einer Heimat-Instanz verknüpfen.
* **Datenfluss:** Es werden ausschließlich explizit geteilte Objekte, Einladungen und Freigaben übertragen.

### Ebene 2: Scope-Replikation (Homeserver- & Camp-Mirroring)
* **Zweck:** Gezielte Arbeitskopie eines abgegrenzten Bereichs (**Scope: Einzelner Nutzer, Team oder Verein**) auf einen zweiten, autorisierten Knoten – dauerhaft (Homeserver ↔ Cloud) oder temporär (Camp-Node).
* **Kein Klonen fremder Daten:** Da auf einer Haupt-Instanz oft viele Vereine liegen, spiegelt Ebene 2 niemals die gesamte Datenbank, sondern nur den freigegebenen Scope (über einen kryptografisch signierten `MirrorGrant`).
* **Praxis-Szenarien:**
  * *User-Mirror:* Ein Coach spiegelt seinen eigenen Account-Scope auf seinen Homeserver (`home.coach.de`), um dort mit schnellem lokalem Video-Storage zu arbeiten, während die öffentliche Vereins-Instanz für die Spieler erreichbar bleibt.
  * *Team-Mirror (Trainingslager):* Vor der Abfahrt ins Camp zieht sich ein lokaler Server (`camp.local`) den Scope `Team: U19` inklusive Kader, Runbooks und ausgewählten Videos.
  * *Club-Mirror:* Ein Verein koppelt eine schlanke Cloud-Instanz mit einem leistungsstarken Server im Vereinsheim.

---

## 3. Konfliktfreiheit & Offline-Betrieb im Detail

Damit zwei unabhängige Software-Instanzen auch nach tagelanger Trennung sauber wieder zusammenfinden, kombiniert das System drei bewährte Mechanismen:

1. **Asynchrone Outbox-Queues & Lazy Media Sync (Fedify):**
   Jede Änderung landet zuerst in einer lokalen Outbox-Queue. Ist der Partner-Knoten offline, bleibt das Paket gespeichert und wird nach Wiederherstellung der Verbindung automatisch zugestellt. JSON-Metadaten (Tags, Tendency-Streams, Rechte) werden sofort synchronisiert; große Videodateien folgen resumierbar in Chunks, sobald genügend Bandbreite anliegt.
2. **Checkout-Locking („Für Bearbeitung von außen sperren“):**
   Geht ein Video-Projekt oder Playbook ins Trainingslager, setzt der Coach den Status **`Checked out to: camp.local`**. Auf der Haupt-Instanz bleibt das Objekt sichtbar, ist aber für Bearbeitungen von außen gesperrt. Im Camp haben ausschließlich die lokal verbundenen Teilnehmer Schreibrechte – nach dem Camp wird per Check-in zurücksynchronisiert und der Lock wieder gelöst.
3. **Offline-Authentifizierung vor Ort (0 % Internet im Camp):**
   Da im Trainingslager kein Live-Login gegen die Heimat-Instanz möglich ist, erhalten eingeladene Teilnehmer vorab beim Packen des Camps kryptografisch signierte **Offline-Camp-Tokens** (in der Mobile Core-App) bzw. persönliche **Camp-Login-QR-Codes / temporäre PINs**. Der lokale Camp-Server verifiziert diese anhand des hinterlegten Public Keys der Haupt-Instanz komplett offline.
4. **Local Network Binding in der Mobile Core-App:**
   Verbindet sich ein Smartphone im Camp oder Vereinsheim mit dem lokalen Server (`sidelineos.local`), bindet die Mobile Core-App gezielt nur den eigenen App-Traffic an das lokale WLAN – reguläre mobile Daten (5G/LTE) für andere Apps auf dem Gerät bleiben unberührt.

---

## 4. Resilienz bei Ausfall einer Instanz

* **Temporärer Ausfall:** Beide Instanzen arbeiten völlig autark weiter. Bestehende Sessions bleiben aktiv, und alle Änderungen werden über die Outbox-Queue nachgeholt.
* **Dauerhafter Verlust der Heimat-Instanz:** Fällt die ursprüngliche Heimat-Instanz eines Nutzers dauerhaft aus, kann er seinen verknüpften Proxy-Account auf der Vereins-Instanz per verifizierter E-Mail-Adresse oder hinterlegtem Passkey in einen eigenständigen lokalen Account übernehmen – ohne Verlust seiner Team-Daten.

---

## 5. Fazit

Durch die Trennung in **Ebene 1 (Offene Netzwerk-Föderation)** und **Ebene 2 (Autorisierte Scope-Replikation)** bleibt die Systemarchitektur von SidelineOS flach und beherrschbar – und löst gleichzeitig reale Herausforderungen aus dem Vereinsalltag: vom vereinsübergreifenden Spieleraustausch über das private Homeserver-Setup bis hin zum komplett autarken Offline-Trainingslager.