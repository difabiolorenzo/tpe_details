<p align="center">
  <img src="banniere.svg" alt="Répartition des ventes" width="100%">
</p>

# Répartition des ventes

Application web (PWA) pour encaisser des montants pendant un événement (stand, vente, association…) et noter à qui revient chaque montant. Elle fonctionne dans le navigateur, sans serveur, et hors ligne une fois chargée.

## Lancer l'application

L'application est composée de fichiers statiques :

- `index.html` : structure de la page
- `style.css` : mise en forme
- `app.js` : toute la logique (saisie, calculs, sauvegarde, export)
- `sw.js` : service worker (cache hors ligne)
- `manifest.webmanifest`, `icone.svg` et `icones/` (PNG 192/512, maskable, Apple) : installation sur l'écran d'accueil

Il faut la servir par HTTP ou HTTPS (le service worker ne fonctionne pas en ouvrant directement le fichier `index.html`). Par exemple, depuis le dossier du projet :

```
python -m http.server 8000
```

puis ouvrir `http://localhost:8000`.

### Installer l'application

Un bouton vert **⬇ Installer** apparaît en haut (et dans *Réglages > Aide*) quand l'installation est possible :

- **Chrome, Edge, Android** : le bouton ouvre directement la fenêtre d'installation du navigateur.
- **iPhone / iPad** : Apple ne permet pas l'installation par un bouton ; il affiche la marche à suivre (Safari > Partager > Sur l'écran d'accueil).
- **Firefox ordinateur** : pas d'installation possible, le bouton n'apparaît pas.

Le bouton disparaît une fois l'application installée ou lorsqu'elle est ouverte depuis son icône.

## Utilisation

1. **Pour qui ?** : choisir un bénéficiaire (les bénéficiaires se gèrent dans *Réglages*).
2. **Moyen de paiement** : CB, Espèces ou Autre.
3. **Montant** : taper les chiffres sur le pavé (ou au clavier). Les chiffres sont lus comme des centimes, `1250` affiche `12,50 €`.
4. **Valider** : enregistre la vente. Une notification propose alors *Annuler* pendant quelques secondes.

La colonne de droite affiche le total encaissé, le détail par moyen de paiement, la répartition par bénéficiaire (cliquable pour voir le détail) et les dernières ventes.

### Un client, plusieurs stands, un seul paiement

Saisir une vente par stand (bénéficiaire), puis cocher ces ventes dans « Dernières ventes ». Un bandeau orange affiche le nombre de ventes cochées, leurs moyens de paiement et le total : c'est le montant à encaisser en une fois sur le terminal. Le bouton *Décocher* vide la sélection. Les cases cochées ne sont pas enregistrées (elles disparaissent au rechargement) et ne changent rien aux totaux.

### Modifier ou supprimer une vente

- **✎** ouvre la vente pour la modifier (montant, bénéficiaire, moyen de paiement).
- **✕** supprime la vente, avec confirmation. Rien n'est effacé définitivement : la vente reste visible dans le *Journal* (cocher « Afficher les ventes supprimées ») et peut être restaurée avec **↺**.
- Chaque modification garde l'historique des valeurs précédentes (« avant → après »).

### Journal

Liste de toutes les ventes, regroupées par jour, avec un filtre par bénéficiaire.

## Sauvegarde et données

### Où sont les données

Chaque vente validée est enregistrée automatiquement dans le stockage local du navigateur (`localStorage`). Il n'y a pas de bouton « enregistrer » à utiliser pendant la vente.

Le stockage du navigateur reste sur **cet appareil et ce navigateur uniquement**. Il peut être effacé si l'on vide les données du navigateur, en navigation privée, ou si le navigateur manque de place. D'où l'importance des sauvegardes ci-dessous.

Ce qui n'est **pas** encore validé (les chiffres tapés à l'écran sans appuyer sur *Valider*) n'est pas sauvegardé : un rechargement de page les fait disparaître.

### Sauvegarde automatique dans un fichier

Sur **Chrome ou Edge sur ordinateur**, *Réglages > Sauvegarde > Sauvegarde automatique > Choisir le fichier* : on choisit une fois un fichier `.json`, puis l'application le réécrit toute seule après chaque vente (regroupement des saisies rapprochées, moins d'une seconde après).

- L'écriture est atomique : en cas de coupure pendant l'écriture, l'ancienne version du fichier reste intacte.
- Ranger ce fichier dans un dossier synchronisé (OneDrive, Google Drive…) donne une copie hors de l'ordinateur.
- Après un redémarrage du navigateur, celui-ci peut redemander l'accès au fichier : la pastille affiche « Sauvegarde auto en pause · toucher », un clic suffit. Si le navigateur propose « Autoriser à chaque visite », le choisir évite cette étape.
- Tant que la sauvegarde automatique est active, la pastille indique l'heure de la dernière écriture et le rappel « ventes non sauvegardées » disparaît.
- Ce fichier est une sauvegarde `.json` normale : il se restaure ou s'importe comme les autres.
- Non disponible sur Safari, Firefox, iPhone/iPad et Android : ces navigateurs ne permettent pas à une page web d'écrire seule dans un fichier. Il faut alors télécharger la sauvegarde à la main.

### Faire une sauvegarde

Plusieurs moyens :

- **Pastille en haut à droite** : affiche « N ventes non sauvegardées » ou « Sauvegardé à HH:MM ». Un clic télécharge une sauvegarde `.json`.
- **Réglages > Sauvegarde > Télécharger la sauvegarde** : même chose, depuis les réglages.
- **Réglages > Sauvegarde > Envoyer la sauvegarde** : partage directement le fichier (affiché si l'appareil le permet, par exemple sur téléphone).
- **Réglages > Sauvegarde > Exporter pour Excel** : « Détail de toutes les ventes (.csv) », ligne par ligne, avec modifications et suppressions, séparateur `;`. Ou « Total par bénéficiaire (.csv) ».

Le fichier `.json` est la seule sauvegarde complète et restaurable. Les `.csv` servent à la comptabilité ; seul le détail peut être réimporté.

### Protections intégrées

- Après **20 ventes non sauvegardées**, la pastille passe en alerte.
- Si l'on tente de fermer la page avec des ventes non sauvegardées (à partir de 20), le navigateur demande confirmation.
- Avant une réinitialisation, une sauvegarde `.json` est téléchargée automatiquement et une copie locale est gardée. Le bouton *Récupérer la vente effacée* apparaît alors dans *Réglages*.
- Une copie de la version précédente des données est conservée à chaque écriture ; si les données sont illisibles au chargement, la copie précédente est restaurée.
- Le navigateur est invité à protéger le stockage (`navigator.storage.persist`). L'installation de l'application sur l'écran d'accueil aide à obtenir ce statut.

### Restaurer ou importer

- **Restaurer (remplace tout)** : choisir une sauvegarde `.json`. Les ventes actuelles sont **remplacées** après confirmation.
- **Importer des ventes (ajoute)** : choisir un fichier `.json` (sauvegarde) ou `.csv` (le « détail » exporté pour Excel). Les ventes sont **ajoutées** aux ventes actuelles :
  - les bénéficiaires sont retrouvés par leur nom, et créés s'ils n'existent pas ;
  - les doublons (même heure à la seconde, même bénéficiaire, même montant, même moyen) sont ignorés, donc importer deux fois le même fichier ne double pas les ventes ;
  - les lignes supprimées de l'export sont ignorées ; les modifications passées ne sont pas reprises, seul le montant final l'est ;
  - le récap `.csv` ne peut pas être importé (il n'a pas le détail des ventes).

### Conseils pour un événement

- Installer l'application sur l'écran d'accueil (ou l'ouvrir une fois en ligne) pour qu'elle fonctionne hors ligne et que le stockage soit protégé.
- Faire une sauvegarde `.json` à intervalles réguliers, et à la fin de chaque créneau.
- Garder au moins un fichier `.json` sur un autre appareil ou dans un espace de stockage cloud.
- Ne pas utiliser la réinitialisation pendant l'événement sans avoir sauvegardé.

## Guide de démarrage

Au premier lancement, un guide explique l'application, la saisie et la sauvegarde. Il ne s'affiche plus ensuite ; on peut le revoir avec **Réglages > Aide > Revoir le guide de démarrage**.

## Réinitialisation

*Réglages > Zone dangereuse > Réinitialiser les ventes* efface toutes les ventes (les bénéficiaires sont conservés). Il faut taper la phrase de contrôle affichée, puis une sauvegarde `.json` est téléchargée avant l'effacement.

## Format du fichier de sauvegarde

Le `.json` téléchargé est lisible (version `2`) :

```json
{
  "application": "Répartition des ventes",
  "version": 2,
  "nomDeLaVente": "Marché de Noël",
  "exporteeLe": "2026-12-11T12:20:00.000Z",
  "beneficiaires": [{ "id": "2f07…", "nom": "Stand 1", "couleur": "#1f5c9c", "retire": false }],
  "ventes": [
    {
      "id": "d9d8…",
      "date": "2026-12-11T12:12:58.625Z",
      "dateLisible": "11/12/2026 13:12:58",
      "beneficiaire": "Stand 1",
      "beneficiaireId": "2f07…",
      "montant": 4.51,
      "montantCentimes": 451,
      "moyenDePaiement": "CB"
    }
  ]
}
```

- `montantCentimes` fait foi (entier, sans erreur d'arrondi) ; `montant` (en euros) et `dateLisible` sont là pour la lecture.
- `beneficiaireId` relie la vente au bénéficiaire ; `beneficiaire` rappelle son nom.
- `supprimeeLe` : présent si la vente a été supprimée. `historique` : présent si la vente a été modifiée, supprimée ou restaurée (valeurs d'avant chaque changement).
- `derniereSauvegarde`, `ventesDepuisSauvegarde` : suivi des sauvegardes.

Les anciens fichiers (version `1`, champs courts `t`, `b`, `m`, `p`) se restaurent et s'importent toujours. Dans le navigateur, les données restent stockées au format compact version `1`.

Le `.csv` « détail » a déjà des colonnes nommées : Date, Heure, Bénéficiaire, Moyen, Montant, Modifications, Montant initial, Supprimée le.

## Développement

- Les montants sont stockés en centimes pour éviter les erreurs d'arrondi.
- Le service worker met les fichiers en cache. **À chaque modification des fichiers**, changer la constante `VERSION` dans `sw.js` (actuellement `repartition-9`) pour forcer la mise à jour chez les utilisateurs.
- Les clés de stockage utilisées sont `repartition.v1`, `repartition.v1.precedent`, `repartition.v1.corbeille`, `repartition.v1.corrompu` et `repartition.v1.guide` (guide déjà vu). Le lien vers le fichier de sauvegarde automatique est gardé dans IndexedDB (base `repartition`, clé `fichierAuto`). Changer le format des données nécessite une nouvelle version (`version` et clés).
