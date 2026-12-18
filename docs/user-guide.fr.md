AzMergy permet de connecter des abonnements Azure, de les organiser dans des espaces de travail et de télécharger des modèles d’infrastructure pour les ressources sélectionnées.

## Changer la langue d’affichage

Dans **Paramètres → Langue**, choisissez **English**, **Nederlands**, **Deutsch** ou **Français**. L’application et ce guide utilisent cette langue. Le navigateur mémorise le choix pour tous les espaces de travail. Les traductions ont été générées par une IA et peuvent contenir des erreurs. Les noms des ressources Azure et les messages externes ou de diagnostic peuvent rester dans leur langue d’origine.

## Gérer les espaces de travail et les connexions

Le message **Configuration de l’application Entra requise** s’affiche ? Consultez **Configurer la connexion à Azure** ci-dessous.

1. Utilisez le sélecteur de la barre latérale pour choisir un espace de travail ou cliquez sur **Créer un espace de travail**. Chaque espace possède ses propres connexions enregistrées et son propre abonnement actif.
2. Dans **Paramètres → Connexions Azure**, cliquez sur **Ajouter une connexion**. Saisissez l’ID du locataire pour accéder à un locataire spécifique ou vous connecter en tant qu’invité. Cliquez sur **Se connecter avec Microsoft**, sélectionnez un abonnement activé, nommez la connexion si vous le souhaitez puis cliquez sur **Enregistrer la connexion**. La connexion ne donne pas de nouvelles autorisations Azure.
3. Dans les paramètres, utilisez **Détails de l’espace de travail** pour renommer ou supprimer l’espace actif. Sa suppression efface ses connexions enregistrées, pas vos ressources Azure. Conservez au moins un espace.
4. Dans **Modèles par défaut**, choisissez le format de sortie pour cette session. Après rechargement, **ARM JSON** est de nouveau sélectionné.

Les espaces de travail, les connexions et l’abonnement actif sont enregistrés dans ce profil de navigateur pour cette adresse. Un autre nom d’hôte ou port utilise un stockage distinct. Microsoft gère séparément le cache d’authentification, ce qui permet de réutiliser une session valide après rechargement sans fenêtre contextuelle. Si une session expire, cliquez sur **Se reconnecter** et utilisez le compte Microsoft d’origine.

**Supprimer** efface une connexion enregistrée sans révoquer le consentement Entra. La suppression d’une connexion ou d’un espace ne vide le cache local du compte Microsoft que si aucune autre connexion n’utilise ce compte. **Se déconnecter** dans la barre latérale met fin à la session du compte mais conserve ses connexions enregistrées.

## Rechercher et exporter des ressources Azure

1. Dans **Exporter**, choisissez la connexion Azure. La liste présente les noms, types, groupes de ressources et régions issus d’Azure. Cliquez sur **Actualiser** pour récupérer les dernières données.
2. Recherchez par nom, type, groupe de ressources ou région. Sélectionnez des ressources individuellement ou cliquez sur **Tout sélectionner** pour un type tel que **Logic Apps**, qui regroupe les applications Standard et Consumption. Pendant une recherche, **Sélectionner les éléments visibles** ne concerne que les résultats correspondants. Les sélections masquées restent inchangées.
3. Saisissez un nom de modèle, choisissez le format et cliquez sur **Générer l’exportation**. **Annuler l’exportation** permet d’arrêter d’attendre le téléchargement. Consultez **Exportations récentes** pour les téléchargements et avertissements de cette session.

L’indicateur de connexion est vert lorsque les ressources sont chargées, orange pendant la vérification ou lorsqu’une erreur ne nécessite pas de reconnexion, et rouge si aucune connexion n’est sélectionnée ou si une authentification est requise. Changer d’abonnement ou se déconnecter efface la liste et la sélection précédentes.

### Formats d’exportation et autorisations

- **ARM JSON** : Télécharge un fichier `.json` pour les ressources sélectionnées. Avec un seul groupe de ressources, vous obtenez le modèle d’origine du groupe. Avec plusieurs groupes, le modèle est à l’échelle de l’abonnement et intègre un déploiement par groupe de ressources existant. Avant le déploiement, fournissez les paramètres requis pour chaque groupe. Azure exige un accès en lecture et l’action `Microsoft.Resources/subscriptions/resourceGroups/exportTemplate/action`. Le rôle Lecteur seul ne donne pas cette autorisation. Demandez à votre administrateur Azure un rôle à portée limitée qui l’inclut.
- **Bicep** : Le serveur AzMergy convertit le modèle ARM en fichiers `.bicep` modifiables à l’aide de l’interface CLI Bicep de Microsoft. Plusieurs modules ou groupes de ressources sont téléchargés dans un ZIP. En cas d’erreur de compilation, AzMergy signale qu’il s’agit d’un brouillon. Si la conversion échoue complètement, par exemple pour un déploiement lié, utilisez ARM JSON. ARM JSON et Bicep exigent des ressources dont l’étendue est un groupe de ressources.
- **Terraform** : Azure génère des fichiers de configuration AzAPI `.tf`. Dans le portail Azure, ouvrez **Fournisseurs de ressources** de l’abonnement et inscrivez [Microsoft.AzureTerraform (préversion)](https://learn.microsoft.com/azure/developer/terraform/azure-export-for-terraform/resource-provider-overview). Le compte connecté doit aussi pouvoir utiliser l’API d’exportation. AzMergy demande le masquage des valeurs sensibles, ne télécharge pas l’état Terraform et n’applique aucune modification.

L’exportation télécharge uniquement des fichiers, sans déployer ni modifier les ressources Azure. Vérifiez que les ressources attendues sont présentes et repérez les valeurs propres à votre environnement et les paramètres sensibles avant tout partage ou déploiement.

## Configurer la connexion à Azure

1. Dans **Microsoft Entra ID → Inscriptions d’applications**, inscrivez une application. Choisissez **Comptes dans un annuaire organisationnel quelconque** pour autoriser plusieurs organisations. Une inscription monolocataire fonctionne également ; saisissez son ID de locataire à l’ajout de la connexion.
2. Dans **Authentification → Ajouter une plateforme → Application monopage**, inscrivez `http://localhost:5173/redirect.html` pour un usage local et l’URI HTTPS exact pour la production. Le schéma, l’hôte, le port et le chemin, y compris tout sous-chemin de déploiement, doivent correspondre. N’activez pas l’octroi implicite ni les flux de client public ou de code d’appareil.
3. Dans **Autorisations d’API**, ajoutez **Azure Service Management → Autorisations déléguées → user_impersonation**. Obtenez le consentement d’un administrateur si nécessaire. Les autorisations Microsoft Graph ne sont pas requises.
4. Copiez `.env.example` vers `.env.local` à la racine du projet et définissez `VITE_AZURE_CLIENT_ID` avec l’ID d’application (client) de votre inscription. Vite ne charge pas `.env.example` comme configuration. Les valeurs préfixées par `VITE_` sont publiques ; n’y mettez ni mots de passe ni secrets.
5. Lancez `npm install` et `npm run dev`. Redémarrez le serveur de développement après toute modification du fichier d’environnement et autorisez les fenêtres contextuelles de connexion Microsoft pour ce site.

AzMergy se connecte à Microsoft avec le flux de code d’autorisation et PKCE. Aucun secret client ni échange d’informations d’identification côté serveur n’est nécessaire. Si vous hébergez l’application, servez le véritable fichier relais `redirect.html` sans en-tête `Cross-Origin-Opener-Policy`. Ne redirigez pas cette requête vers l’application principale.

## Configurer l’exportation Bicep native

Installez [l’interface CLI Bicep autonome](https://learn.microsoft.com/azure/azure-resource-manager/bicep/install) sur la machine qui exécute AzMergy. Ajoutez `bicep` au `PATH`, placez-le dans `.tools/bicep` (`.tools/bicep.exe` sous Windows) ou définissez la variable serveur `BICEP_EXECUTABLE` avec le chemin de l’exécutable. Redémarrez le serveur après toute modification de son environnement. Ce n’est pas une variable `VITE_`.

`npm run dev` inclut l’API de conversion. Pour une version de production locale, exécutez `npm run build` et `npm start`. Le serveur utilise `localhost:5173` par défaut. Si vous changez `PORT`, inscrivez aussi l’URI de redirection Microsoft correspondant.

Les requêtes ARM et Terraform vont directement du navigateur vers Azure. L’API Bicep reçoit le modèle ARM généré, pas votre jeton Azure. Ses fichiers temporaires sont supprimés après la conversion. Ce service est réservé à un usage local depuis la même origine. Un hébergement statique prend en charge ARM JSON et Terraform, mais pas la conversion Bicep.

## Importer et comparer

Ces pages affichent **En cours de développement**. L’importation et la comparaison ne sont pas encore disponibles.
