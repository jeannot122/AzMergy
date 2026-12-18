Mit AzMergy kannst du Azure-Abonnements verbinden, in Arbeitsbereichen organisieren und Infrastrukturvorlagen für ausgewählte Ressourcen herunterladen.

## Anzeigesprache ändern

Wähle unter **Einstellungen → Sprache** zwischen **English**, **Nederlands**, **Deutsch** und **Français**. Die App und dieses Handbuch verwenden diese Sprache. Dein Browser speichert die Auswahl für alle Arbeitsbereiche. Die Übersetzungen wurden mit KI erstellt und können Fehler enthalten. Azure-Ressourcennamen sowie externe Meldungen und Diagnosedetails können in ihrer ursprünglichen Sprache erscheinen.

## Arbeitsbereiche und Verbindungen verwalten

Wird **Entra-App muss eingerichtet werden** angezeigt? Lies unten **Azure-Anmeldung einrichten**.

1. Wähle einen Arbeitsbereich über die Auswahl in der Seitenleiste oder klicke auf **Arbeitsbereich erstellen**. Jeder Arbeitsbereich hat eigene gespeicherte Verbindungen und ein eigenes aktives Abonnement.
2. Klicke unter **Einstellungen → Azure-Verbindungen** auf **Verbindung hinzufügen**. Gib die Mandanten-ID ein, wenn du einen bestimmten Mandanten verbinden oder dich als Gast anmelden möchtest. Klicke auf **Mit Microsoft anmelden**, wähle ein aktiviertes Abonnement, vergib bei Bedarf einen Verbindungsnamen und klicke auf **Verbindung speichern**. Die Anmeldung gewährt keine neuen Azure-Berechtigungen.
3. Unter **Arbeitsbereichsdetails** kannst du den aktuellen Arbeitsbereich umbenennen oder löschen. Beim Löschen entfallen die gespeicherten Verbindungen, nicht deine Azure-Ressourcen. Mindestens ein Arbeitsbereich muss bestehen bleiben.
4. Wähle unter **Vorlagenstandards** das Ausgabeformat für diese Sitzung aus. Nach dem Neuladen ist wieder **ARM JSON** ausgewählt.

Arbeitsbereiche, Verbindungen und das aktive Abonnement werden in diesem Browserprofil für diese Websiteadresse gespeichert. Ein anderer Hostname oder Port hat einen eigenen Speicher. Microsoft verwaltet den Anmeldecache separat, sodass eine gültige Sitzung nach dem Neuladen ohne Pop-up weiterverwendet werden kann. Wenn eine Sitzung abläuft, klicke auf **Erneut verbinden** und nutze das ursprüngliche Microsoft-Konto.

**Entfernen** löscht eine gespeicherte Verbindung, ohne die Entra-Zustimmung zu widerrufen. Beim Entfernen einer Verbindung oder Löschen eines Arbeitsbereichs wird der lokale Microsoft-Kontocache nur gelöscht, wenn keine verbleibende Verbindung das Konto nutzt. **Abmelden** in der Seitenleiste beendet die Sitzung des Kontos, lässt aber seine gespeicherten Verbindungen bestehen.

## Azure-Ressourcen suchen und exportieren

1. Wähle auf **Exportieren** die Azure-Verbindung aus. Die Liste zeigt aktuelle Namen, Typen, Ressourcengruppen und Regionen aus Azure. Klicke auf **Aktualisieren**, um die neuesten Daten abzurufen.
2. Suche nach Name, Typ, Ressourcengruppe oder Region. Wähle einzelne Ressourcen oder nutze **Alle auswählen** für einen Typ wie **Logic Apps**, der Standard- und Consumption-Apps umfasst. Bei einer Suche betrifft **Sichtbare auswählen** nur die Treffer. Ausgeblendete Auswahlen bleiben erhalten.
3. Gib einen Vorlagennamen ein, wähle das Format und klicke auf **Export erstellen**. Mit **Export abbrechen** beendest du das Warten auf den Download. Unter **Letzte Exporte** stehen Downloads und Warnungen aus dieser Sitzung.

Die Verbindungsanzeige ist grün, wenn Azure-Ressourcen geladen sind, orange während der Prüfung oder bei einem Fehler, der keine Anmeldung erfordert, und rot ohne ausgewählte Verbindung oder wenn eine Anmeldung nötig ist. Beim Abonnementwechsel oder Abmelden werden die vorherige Liste und Auswahl geleert.

### Exportformate und Berechtigungen

- **ARM JSON**: Lädt eine `.json`-Datei für die ausgewählten Ressourcen herunter. Bei einer Ressourcengruppe erhältst du die ursprüngliche Gruppenvorlage. Bei mehreren Gruppen enthält die Vorlage auf Abonnementebene für jede bestehende Ressourcengruppe eine eingebettete Bereitstellung. Gib vor der Bereitstellung die erforderlichen gruppenspezifischen Parameter an. Azure benötigt Lesezugriff auf Ressourcen und `Microsoft.Resources/subscriptions/resourceGroups/exportTemplate/action`. Die Rolle Reader allein gewährt diese Aktion nicht. Bitte deine Azure-Administration um eine Rolle mit möglichst eng begrenzten Berechtigungen.
- **Bicep**: Der App-Server konvertiert die ARM-Vorlage mit der Bicep CLI von Microsoft in bearbeitbare `.bicep`-Dateien. Mehrere Module oder Ressourcengruppen werden als ZIP heruntergeladen. Bei Compilerfehlern kennzeichnet AzMergy das Ergebnis als Entwurf. Schlägt die Konvertierung vollständig fehl, etwa bei einer verknüpften Bereitstellung, verwende ARM JSON. ARM JSON und Bicep erfordern Ressourcen innerhalb einer Ressourcengruppe.
- **Terraform**: Azure erzeugt AzAPI-Konfiguration als `.tf`-Dateien. Öffne im Azure-Portal die **Ressourcenanbieter** des Abonnements und registriere [Microsoft.AzureTerraform (Vorschau)](https://learn.microsoft.com/azure/developer/terraform/azure-export-for-terraform/resource-provider-overview). Das angemeldete Konto benötigt außerdem Zugriff auf die Export-API. AzMergy fordert das Maskieren sensibler Werte an, lädt keinen Terraform-Zustand herunter und wendet keine Änderungen an.

Der Export lädt nur Dateien herunter. Er stellt keine Azure-Ressourcen bereit und ändert sie nicht. Prüfe Exporte auf fehlende Ressourcen, umgebungsspezifische Werte und sensible Konfigurationen, bevor du sie teilst oder bereitstellst.

## Azure-Anmeldung einrichten

1. Registriere eine Anwendung unter **Microsoft Entra ID → App-Registrierungen**. Wähle **Konten in einem beliebigen Organisationsverzeichnis** für die organisationsübergreifende Anmeldung. Eine Einzelmandantenregistrierung ist ebenfalls möglich; gib beim Hinzufügen der Verbindung ihre Mandanten-ID an.
2. Registriere unter **Authentifizierung → Plattform hinzufügen → Single-Page-Anwendung** `http://localhost:5173/redirect.html` für lokale Nutzung und den exakten HTTPS-URI für die Produktion. Schema, Hostname, Port und Pfad einschließlich eines eventuellen Unterpfads müssen übereinstimmen. Aktiviere weder implizite Genehmigung noch öffentliche Client- oder Gerätecodeflüsse.
3. Füge unter **API-Berechtigungen** die Berechtigung **Azure Service Management → Delegierte Berechtigungen → user_impersonation** hinzu. Hole bei Bedarf die Administratorzustimmung ein. Microsoft Graph-Berechtigungen sind nicht erforderlich.
4. Kopiere `.env.example` im Projektstamm nach `.env.local` und setze `VITE_AZURE_CLIENT_ID` auf die Anwendungs-ID (Client-ID) deiner Registrierung. Vite liest `.env.example` nicht als Konfiguration. Werte mit `VITE_` sind öffentlich; speichere dort keine Passwörter oder Geheimnisse.
5. Führe `npm install` und `npm run dev` aus. Starte den Entwicklungsserver nach Änderungen an der Umgebungsdatei neu und erlaube Microsoft-Anmelde-Pop-ups für diese Website.

AzMergy verwendet für die Microsoft-Anmeldung den Autorisierungscodefluss mit PKCE. Ein Clientgeheimnis oder Austausch von Anmeldeinformationen über ein Backend ist nicht nötig. Stelle beim Hosting die eigentliche Datei `redirect.html` ohne `Cross-Origin-Opener-Policy`-Header bereit, statt die Anfrage auf die Hauptanwendung umzuleiten.

## Nativen Bicep-Export einrichten

Installiere die [eigenständige Bicep CLI](https://learn.microsoft.com/azure/azure-resource-manager/bicep/install) auf dem Rechner, auf dem AzMergy läuft. Lege `bicep` in `PATH` oder unter `.tools/bicep` (`.tools/bicep.exe` unter Windows) ab oder setze die Servervariable `BICEP_EXECUTABLE` auf den Pfad zur ausführbaren Datei. Starte den Server nach einer Umgebungsänderung neu. Dies ist keine `VITE_`-Variable.

`npm run dev` enthält die Konvertierungs-API. Für einen lokalen Produktionsbuild nutze `npm run build` und `npm start`. Der Server verwendet standardmäßig `localhost:5173`. Wenn du `PORT` änderst, registriere auch den entsprechenden Microsoft-Umleitungs-URI.

Anfragen für ARM und Terraform gehen vom Browser direkt an Azure. Die Bicep-API erhält die generierte ARM-Vorlage, nicht dein Azure-Token. Temporäre Dateien werden nach der Konvertierung gelöscht. Der Endpunkt ist für lokale Anfragen desselben Ursprungs vorgesehen. Statisches Hosting unterstützt ARM JSON und Terraform, aber keine Bicep-Konvertierung.

## Importieren und vergleichen

Diese Seiten zeigen **In Arbeit**. Import- und Vergleichsfunktionen sind noch nicht verfügbar.
