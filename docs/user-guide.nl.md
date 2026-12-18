Met AzMergy verbind je Azure-abonnementen, organiseer je ze in werkruimten en download je infrastructuursjablonen voor geselecteerde resources.

## Weergavetaal wijzigen

Kies in **Instellingen → Taal** voor **English**, **Nederlands**, **Deutsch** of **Français**. De app en deze handleiding worden in die taal weergegeven. Je keuze wordt in deze browser voor alle werkruimten onthouden. De vertalingen zijn door AI gegenereerd en kunnen onjuistheden bevatten. Namen van Azure-resources en externe of diagnostische berichten kunnen in de oorspronkelijke taal blijven staan.

## Werkruimten en verbindingen beheren

Zie je de melding **Entra-app moet worden geconfigureerd**? Lees hieronder **Azure-aanmelding instellen**.

1. Kies een werkruimte via de werkruimtekiezer in de zijbalk of klik op **Werkruimte maken**. Elke werkruimte heeft eigen opgeslagen verbindingen en een eigen actief abonnement.
2. Klik bij **Instellingen → Azure-verbindingen** op **Verbinding toevoegen**. Vul de tenant-id in als je verbinding maakt met een specifieke tenant of als gast inlogt. Klik daarna op **Aanmelden met Microsoft**, selecteer een ingeschakeld abonnement, geef de verbinding desgewenst een naam en klik op **Verbinding opslaan**. Aanmelden geeft je geen nieuwe Azure-machtigingen.
3. Gebruik **Werkruimtegegevens** in de instellingen om de huidige werkruimte te hernoemen of te verwijderen. Verwijderen wist de opgeslagen verbindingen, niet je Azure-resources. Houd ten minste één werkruimte over.
4. Kies bij **Standaardwaarden voor sjablonen** het uitvoerformaat voor deze sessie. Na herladen is **ARM JSON** weer geselecteerd.

Werkruimten, verbindingen en het actieve abonnement worden opgeslagen in dit browserprofiel voor dit siteadres. Een andere hostnaam of poort heeft aparte opslag. Microsoft beheert de aanmeldingscache afzonderlijk. Daardoor kan een geldige sessie na herladen worden hergebruikt zonder pop-up. Als de sessie is verlopen, klik je op **Opnieuw verbinden** en gebruik je het oorspronkelijke Microsoft-account.

**Verwijderen** wist een opgeslagen verbinding zonder Entra-toestemming in te trekken. Bij het verwijderen van een verbinding of werkruimte wordt de lokale Microsoft-accountcache alleen gewist als geen andere verbinding het account gebruikt. **Afmelden** in de zijbalk beëindigt de sessie van dat account en laat opgeslagen verbindingen staan.

## Azure-resources zoeken en exporteren

1. Kies de Azure-verbinding op **Exporteren**. De lijst toont actuele namen, typen, resourcegroepen en regio's uit Azure. Klik op **Vernieuwen** voor de laatste gegevens.
2. Zoek op naam, type, resourcegroep of regio. Selecteer afzonderlijke resources of klik op **Alles selecteren** voor een type zoals **Logic Apps**, met zowel Standard- als Consumption-apps. Tijdens het zoeken heeft **Zichtbare selecteren** alleen invloed op treffers. Verborgen selecties blijven behouden.
3. Voer een sjabloonnaam in, kies de indeling en klik op **Export genereren**. Klik op **Export annuleren** om niet langer op de download te wachten. **Recente exports** toont de downloads en waarschuwingen van deze sessie.

De verbindingsindicator is groen als de resources zijn geladen, oranje tijdens de controle of bij een verzoekfout waarvoor aanmelden niet nodig is, en rood zonder geselecteerde verbinding of als aanmelden vereist is. Als je van abonnement wisselt of je afmeldt, worden de vorige lijst en selectie gewist.

### Exportindelingen en machtigingen

- **ARM JSON**: Downloadt één `.json`-bestand voor de geselecteerde resources. Bij één resourcegroep krijg je het oorspronkelijke groepssjabloon. Bij meerdere groepen krijg je een sjabloon op abonnementsniveau met een ingesloten implementatie voor elke bestaande resourcegroep. Geef vóór implementatie de vereiste parameters per groep op. Azure vereist leesrechten op de resources en `Microsoft.Resources/subscriptions/resourceGroups/exportTemplate/action`. De rol Reader bevat die actie niet. Vraag je Azure-beheerder om een rol met beperkte reikwijdte die deze actie wel bevat.
- **Bicep**: De appserver zet het ARM-sjabloon met de Bicep CLI van Microsoft om in bewerkbare `.bicep`-bestanden. Meerdere modules of resourcegroepen worden als ZIP gedownload. Bij compilatiefouten toont AzMergy een waarschuwing dat het om een concept gaat. Lukt conversie helemaal niet, bijvoorbeeld bij een gekoppelde implementatie, gebruik dan ARM JSON. ARM JSON en Bicep vereisen resources binnen een resourcegroep.
- **Terraform**: Azure genereert AzAPI-configuratie in `.tf`-bestanden. Open in Azure Portal **Resourceproviders** van het abonnement en registreer [Microsoft.AzureTerraform (preview)](https://learn.microsoft.com/azure/developer/terraform/azure-export-for-terraform/resource-provider-overview). Het aangemelde account heeft ook toegang tot de export-API nodig. AzMergy vraagt om gevoelige waarden te maskeren, downloadt geen Terraform-state en voert geen wijzigingen uit.

Een export downloadt alleen bestanden en implementeert of wijzigt geen Azure-resources. Controleer exports op ontbrekende resources, omgevingsspecifieke waarden en gevoelige configuratie voordat je ze deelt of implementeert.

## Azure-aanmelding instellen

1. Registreer een toepassing bij **Microsoft Entra ID → App-registraties**. Kies **Accounts in elke organisatiemap** voor aanmelden vanuit meerdere organisaties. Een registratie voor één tenant werkt ook; voer de bijbehorende tenant-id in bij het toevoegen van een verbinding.
2. Registreer onder **Verificatie → Een platform toevoegen → Toepassing met één pagina** `http://localhost:5173/redirect.html` voor lokaal gebruik en de exacte HTTPS-variant voor productie. Schema, hostnaam, poort en pad, inclusief een eventueel subpad, moeten overeenkomen. Schakel impliciete toekenning of openbare-client-/apparaatcodestromen niet in.
3. Voeg bij **API-machtigingen** de machtiging **Azure Service Management → Gedelegeerde machtigingen → user_impersonation** toe. Vraag indien nodig toestemming van een beheerder. Microsoft Graph-machtigingen zijn niet nodig.
4. Kopieer `.env.example` in de hoofdmap van het project naar `.env.local` en stel `VITE_AZURE_CLIENT_ID` in op de toepassings-id (client-id) van je registratie. Vite leest `.env.example` niet als configuratie. Waarden met `VITE_` zijn openbaar; plaats er geen wachtwoorden of geheimen in.
5. Voer `npm install` en `npm run dev` uit. Herstart de ontwikkelserver na wijzigingen in het omgevingsbestand en sta Microsoft-aanmeldingspop-ups toe voor deze site.

AzMergy gebruikt Microsoft-aanmelding met de autorisatiecodestroom en PKCE. Een clientgeheim of uitwisseling van referenties via een backend is niet nodig. Host je de app, serveer dan het eigenlijke bestand `redirect.html` zonder `Cross-Origin-Opener-Policy`-headers. Leid het verzoek niet om naar de hoofdapp.

## Native Bicep-export instellen

Installeer de [zelfstandige Bicep CLI](https://learn.microsoft.com/azure/azure-resource-manager/bicep/install) op de machine waarop AzMergy draait. Plaats `bicep` in `PATH` of op `.tools/bicep` (`.tools/bicep.exe` op Windows), of stel de servervariabele `BICEP_EXECUTABLE` in op het uitvoerbare bestand. Herstart de server na veranderingen in de omgeving. Dit is geen `VITE_`-variabele.

`npm run dev` bevat de conversie-API. Gebruik voor een lokale productiebuild `npm run build` en `npm start`. De server gebruikt standaard `localhost:5173`. Als je `PORT` aanpast, registreer dan ook de bijbehorende Microsoft-omleidings-URI.

ARM- en Terraform-verzoeken gaan vanuit de browser rechtstreeks naar Azure. De Bicep-API krijgt het gegenereerde ARM-sjabloon, niet je Azure-token. Tijdelijke bestanden worden na conversie verwijderd. Het conversie-eindpunt is bedoeld voor lokale verzoeken vanaf dezelfde oorsprong. Statische hosting ondersteunt ARM JSON en Terraform, maar geen Bicep-conversie.

## Importeren en vergelijken

Deze pagina's tonen **In ontwikkeling**. Importeren en vergelijken zijn nog niet beschikbaar.
