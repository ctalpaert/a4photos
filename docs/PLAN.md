# A4 Photos — plan d'implémentation

Application Quasar (Vue 3, TypeScript) publiée gratuitement sur le Google Play Store,
utilisable sur Chromebook x86 15", en anglais (défaut) et français.
L'utilisateur compose des pages A4 avec ses photos Google Photos, puis les imprime
ou les exporte en PDF en respectant la mise en page affichée.

## Décisions validées

| Sujet | Décision |
|---|---|
| Accès Google Photos | **Picker API** (sélecteur hébergé par Google). La navigation dans la bibliothèque depuis l'app est impossible depuis le 31 mars 2025. |
| Empaquetage | Quasar en mode **Capacitor** (Android). Requêtes HTTP natives, donc pas de blocage CORS ni de serveur relais. |
| Format de page | A4 **portrait et paysage**, orientation choisie page par page. |
| Édition des photos | Déplacer, redimensionner, **pivoter**, **recadrer**, superposer, premier plan. |
| Texte | Blocs de texte ajoutés par un bouton dédié, manipulés comme les photos. |
| Polices | Trois polices libres embarquées : sans-serif (Roboto), serif (Noto Serif), manuscrite (Caveat). |
| Fond de page | Toujours blanc. |
| Photos de l'appareil | Option secondaire via le sélecteur de photos système ; Google Photos reste la source par défaut. |
| Marges d'impression | Repère discret à 5 mm du bord, visible à l'écran, jamais imprimé ni exporté. |
| Grille | Grille d'aide au placement avec magnétisme, activable par un bouton de la barre d'outils, jamais imprimée. |
| Appareils | Chromebooks, tablettes **et téléphones**. |
| Éditeur | **Konva + vue-konva**. |
| État | **Pinia**, coordonnées en millimètres. |
| PDF et impression | Chaque page est rendue par Konva à 300 dpi (2480 × 3508 px) puis placée dans un PDF **jsPDF**. Ce même PDF sert à l'export et à l'impression. |
| Fichier local | Archive `.a4p` (JSZip) : `project.json` + images d'origine. |
| Sauvegarde auto | IndexedDB. |
| Langues | vue-i18n : `en-US` par défaut, `fr`. |

## Modèle de données

```ts
interface Project { version: 1; pages: Page[] }
interface Page { id: string; orientation: "portrait" | "landscape"; items: Item[] } // ordre du tableau = ordre d'empilement
type Item = PhotoItem | TextItem;
interface BaseItem {
  id: string;
  x: number; y: number;       // mm, centre de l'élément
  width: number; height: number; // mm
  rotation: number;           // degrés
}
interface PhotoItem extends BaseItem {
  type: "photo";
  assetId: string;            // image stockée localement
  crop: { x: number; y: number; width: number; height: number }; // pixels de l'image source
}
interface TextItem extends BaseItem {
  type: "text";
  text: string;
  fontFamily: string;         // polices embarquées dans l'app
  fontSize: number;           // points
  color: string;
  align: "left" | "center" | "right";
  bold: boolean; italic: boolean;
}
interface Asset { id: string; blob: Blob; width: number; height: number; googleId?: string }
```

Le recadrage et la rotation sont non destructifs : l'image d'origine est conservée.

## Interface

- **Barre d'outils** : ouvrir, enregistrer, exporter en PDF, imprimer, annuler/rétablir,
  ajouter un texte, premier plan, pivoter de 90°, recadrer, supprimer, grille (bascule),
  orientation de la page, ajouter une page, page précédente/suivante,
  bouton « Photos » (petit écran seulement).
- **Téléphone** : les actions principales restent visibles, les autres passent dans
  un menu « plus » ; pincement pour zoomer sur la page, glissement pour la déplacer.
- **Texte** : le bouton pose un bloc au centre de la page ; double-clic pour modifier
  le contenu ; police, taille, couleur, alignement, gras et italique dans une barre
  contextuelle affichée quand un texte est sélectionné.
- **Marges** : cadre pointillé gris clair à 5 mm du bord.
- **Grille** : pas de 5 mm ; quand elle est active, les bords des éléments s'y aimantent.
- **Panneau gauche** (`q-drawer`) : connexion au compte Google, bouton
  « Choisir dans Google Photos » (action principale), lien secondaire
  « Depuis cet appareil », bac des photos importées en vignettes
  (glisser ou toucher pour poser sur la page).
- **Petit écran** : le panneau devient une boîte de dialogue plein écran, fermée
  à la sélection d'une photo ou par la croix.
- **Rotation** : poignée au-dessus de la photo, aimantée à 0/90/180/270°, plus bouton 90°.
- **Recadrage** : double-clic (ou bouton) pour entrer en mode recadrage ; les poignées
  déplacent alors les bords du cadre, l'image reste en place ; Entrée ou clic
  à l'extérieur pour valider, Échap pour annuler.
- **Clavier** : Suppr, Ctrl+Z / Ctrl+Y, Ctrl+S, Ctrl+P, flèches pour déplacer.

## Phases

### 1. Socle et vérifications à risque
- Un seul gestionnaire de paquets (`yarn.lock` et `pnpm-workspace.yaml` coexistent).
- Nettoyer le gabarit, ajouter Pinia, activer le mode Capacitor.
- Prototype jetable sur un Chromebook réel : connexion Google, ouverture du Picker,
  retour dans l'app, téléchargement d'une photo. Valide ou invalide l'architecture.
- Tester le sélecteur de photos système d'Android comme plan B.
- Commencer à recruter les 12 testeurs du test fermé (voir phase 8).

**État au 27 novembre 2026**

Fait :
- Yarn seul, gabarit nettoyé, Pinia, français ajouté, mode Capacitor 8 (`io.github.a4photos`),
  plateforme Android générée avec l'entrée Chromebook dans le manifeste.
- Plugin natif `GoogleAuthorize` (Google Identity Services `AuthorizationClient`) :
  aucun plugin maintenu ne fournit aujourd'hui un jeton d'accès seul pour ce scope.
- Prototype sur la page d'accueil : connexion, session Picker, ouverture (onglet intégré
  ou ouverture externe), attente, téléchargement, affichage, photo de l'appareil, journal copiable.
- Vérifié : lint, typage, build web, build des assets Android, page chargée dans un navigateur.

Résultats sur téléphone (Pixel 10, Android 17) :
- JDK 21 et Android Studio installés ; le build debug compile, plugin Java compris.
- L'APK ne contient aucune bibliothèque native (compatible x86 sans configuration).
- Le sélecteur de photos système affiche aussi les photos Google Photos du cloud,
  sans connexion ni OAuth, et livre les photos HEIC en JPEG.
- **Décision en attente** : si le sélecteur système se comporte de même sur le Chromebook,
  il peut devenir la source principale et le Picker API passer au second plan.
  À trancher après le test Chromebook.
- Résolution reçue : 4032 × 3024 px (pleine définition 12 Mpx, JPEG de 1,1 Mo),
  décodée en moins de 100 ms. Suffisant pour une pleine page A4 à 300 dpi.
- **HEIC non décodé** : un fichier `.heic` d'iPhone est livré tel quel (`image/heic`, 1,8 Mo)
  et la WebView ne sait pas le décoder. Les photos HEIC vues plus tôt arrivaient déjà en JPEG.
  **Corrigé et validé sur le Pixel 10** : le plugin natif `ImageConvert` convertit à l'import
  en JPEG avec le décodeur d'Android (HEIF pris en charge depuis Android 9), orientation appliquée.
  Résultat sur un HEIC d'iPhone : 3024 × 4032 px, 2,3 Mo, converti et décodé en 0,1 s environ.
- Le plugin natif `GoogleAuthorize` se charge et répond au démarrage (aucune erreur au journal).

Reste, côté humain :
- Installer JDK 21 et Android Studio (le code Java n'a jamais été compilé).
- Console Google Cloud : activer « Google Photos Picker API », écran de consentement en mode test,
  client OAuth Web (origines `http://localhost` et `http://localhost:9000`) et client OAuth Android
  (paquet `io.github.a4photos` + SHA-1 du keystore de debug).
- Tester sur téléphone et sur Chromebook, et relever dans le journal : onglet intégré ou
  application Google Photos, retour automatique ou manuel, transport du téléchargement,
  type de fichier reçu pour une photo HEIC, comportement du sélecteur système.

### 2. Éditeur A4
- Page mise à l'échelle de l'écran, portrait et paysage.
- Ajout, déplacement, redimensionnement proportionnel, rotation, recadrage,
  superposition, premier plan, suppression, annuler/rétablir.
- Blocs de texte avec leur barre contextuelle.
- Calques d'aide séparés (marges, grille) exclus de tout rendu d'export.
- Développé avec des images locales de test, sans dépendre de Google.

**État au 28 novembre 2026**

Fait :
- Modèle de données, historique annuler/rétablir (un geste = une étape), stores Pinia.
- Canevas Konva : page A4 portrait/paysage ajustée à l'écran, photos et textes déplaçables,
  redimensionnables, pivotables (poignée aimantée + bouton 90°), recadrage non destructif,
  édition de texte sur place, premier plan, suppression, raccourcis clavier.
- Marges de 5 mm et grille de 5 mm aimantée, sur des calques exclus du rendu d'export
  (`renderPage` ne rend que la page et son contenu).
- Barre d'outils et barre de mise en forme du texte (flottante sur grand écran, ancrée en bas
  sur téléphone), en anglais et français. Bouton « Photo de test » en développement seulement.
- Le prototype de la phase 1 est déplacé sur la route `/prototype`.
- Vérifié : 295 tests unitaires, lint, typage, builds web et APK debug ; essais à la souris
  dans un navigateur (bureau et largeur téléphone) ; revue croisée, 23 défauts corrigés et revérifiés.

Reste à vérifier sur un appareil tactile (rien n'a été testé au doigt) :
- sélection, déplacement, poignées de redimensionnement et de rotation, double-appui pour
  recadrer ou modifier un texte ;
- saisie de texte avec le clavier virtuel ouvert : la page et la barre de mise en forme restent visibles ;
- petites photos : elles se déplacent par leur centre sans attraper une poignée ;
- barres système en thème sombre et bas de page au-dessus de la barre de navigation.

Écarts assumés par rapport au plan initial :
- La grille aimante toujours quand elle est active (pas de zone libre entre deux lignes).
- La route `/prototype` reste embarquée jusqu'au test Chromebook.
- Le zoom par pincement est prévu en phase 3.

Phases 1 et 2 validées par le propriétaire du produit le 28 novembre 2026.

### 3. Mise en page de l'application

**Conception prête le 30 novembre 2026, implémentation en attente du feu vert.**
Détail technique (en anglais) : `docs/phase3/implementation-plan.md` et les trois études du même dossier.

Résumé de la conception :
- Trois paliers de largeur : barre compacte sous 600 px ; navigation entre pages dans la barre
  du haut à partir de 760 px (sinon barre en bas) ; panneau photos ancré à gauche (280 px)
  à partir de 1024 px, sinon boîte de dialogue plein écran ouverte par le bouton « Photos ».
- Panneau photos : bouton « Ajouter des photos » (sélecteur système, sélection multiple),
  bac de vignettes, toucher ou glisser pour poser sur la page, emplacement réservé pour
  la source Google Photos de la phase 4. Aucune dépendance à une connexion Google.
- Mémoire : une vignette et une image d'affichage plafonnée à 2048 px par photo ; l'original
  est conservé pour l'export. Bac limité à 100 photos.
- Zoom et déplacement : pincement et glissement au doigt, Ctrl+molette et pavé tactile,
  zoom maximal de 8 px par mm, la page ne peut pas sortir de l'écran.
- Lots de travail : socle commun, puis en parallèle images, zoom, barre d'outils, panneau ;
  enfin câblage du zoom dans le canevas et intégration.

Préalable sans code (à faire sur les appareils) :
- Pixel 10 : essai au doigt de l'éditeur de la phase 2 **fait le 30 novembre 2026**.
  Déplacer, pivoter, redimensionner, recadrer et superposer fonctionnent.
  Non confirmés explicitement : saisie de texte avec le clavier ouvert, petites photos,
  barres système en thème sombre.
- Chromebook : le sélecteur de photos système (photos du cloud visibles sans connexion,
  sélection multiple), qui décide si ce panneau est le chemin principal définitif.

**État au 30 novembre 2026 : implémentée, en attente des essais sur appareils.**

Fait :
- Habillage en trois paliers (600, 760 et 1024 px), panneau photos ancré ou fenêtre plein écran.
- Barre d'outils complète ; Ouvrir, Enregistrer, PDF et Imprimer grisés.
- Navigation entre pages : précédente, suivante, ajouter, supprimer ; PageUp / PageDown.
- Bac de photos : import multiple, vignettes, compteur d'utilisation, retrait des photos
  inutilisées, toucher ou glisser (souris) pour poser sur la page.
- Images : vignette et image d'affichage plafonnée à 2048 px, libérées dès qu'elles ne servent plus.
- Zoom et déplacement : pincement, glissement, Ctrl+molette, Ctrl + / − / 0, double-appui,
  contrôle flottant.
- Le prototype de la phase 1 a sa propre page `/prototype`, visible en build de développement.
- Vérifié : 761 tests unitaires, lint, typage, builds web et APK debug ; essais à la souris
  à 1366, 768 et 375 px ; revue croisée, 11 défauts corrigés et revérifiés.

Reste à vérifier sur appareils (rien de tactile n'a été testé pour cette phase) :
- pincement, déplacement à un doigt, double-appui pour zoomer, second doigt pendant un geste ;
- import de plusieurs photos, dont des photos du cloud et un HEIC ; fluidité avec six photos de 12 Mpx ;
- glisser au doigt depuis le bac (réglage `TRAY_TOUCH_DRAG`) ;
- saisie de texte en vue zoomée avec le clavier ouvert ;
- bouton retour d'Android, barres système, bas de l'écran ;
- sur Chromebook : panneau ancré, pavé tactile, Ctrl+molette, redimensionnement de la fenêtre.

Écarts par rapport au plan initial :
- La source « appareil » est le bouton principal ; Google Photos garde un emplacement pour la phase 4.
- Navigation entre pages et suppression de page avancées depuis la phase 5.
- Contrôle de zoom et double-appui hors maquette.
- Entre 760 et 1023 px, « Supprimer la page » est dans le menu « plus ».

Note pour la phase 6 : `renderPage` dessine aujourd'hui les images d'affichage (2048 px au plus).
L'export PDF et l'impression devront repartir des originaux pour atteindre 300 dpi.

Décisions du propriétaire (30 novembre 2026) :
1. Ouvrir, Enregistrer, PDF et Imprimer sont affichés grisés jusqu'à leurs phases.
2. Import : une photo choisie va sur la page ; plusieurs vont dans le bac.
3. Navigation entre pages active dès la phase 3, avec « Supprimer la page » sans confirmation
   (Annuler la restaure) ; une nouvelle page s'insère après la page courante, même orientation.
4. Zoom : double-appui sur une zone vide (page entière / ×2) et contrôle « − % + » flottant.
5. Le bouton retour d'Android ne fait rien quand aucune fenêtre n'est ouverte, jusqu'à la phase 5.
6. Gabarit tablette vérifié sur émulateur et fenêtre Chromebook redimensionnée ;
   vraie tablette avant le test fermé.

- Barre d'outils, panneau gauche, bascule en plein écran sous le seuil de largeur.
- Trois gabarits vérifiés : téléphone, tablette, Chromebook 15".

### 4. Google Photos
- Connexion native avec le scope `photospicker.mediaitems.readonly`.
- Création de session, ouverture du sélecteur, attente de la sélection,
  téléchargement plafonné à environ 2480 × 3508 px, stockage local.
- Import depuis l'appareil par le sélecteur de photos système (aucune permission
  ni compte requis), même plafond de taille, même bac.

### 5. Multi-pages et persistance
- Navigation entre pages, format `.a4p`, enregistrer et ouvrir via le sélecteur
  de fichiers Android, sauvegarde auto.

### 6. PDF et impression
- Rendu 300 dpi par page, orientation par page, export, envoi au service
  d'impression Android, contrôle sur papier.

### 7. Traductions et finitions
- Textes `en-US` et `fr`, langue des composants Quasar, états vides, erreurs
  (hors ligne, session expirée).

### 8. Publication
- Vérification de l'écran de consentement OAuth (politique de confidentialité
  et page d'accueil publiques).
- Play Console : fiche en anglais et français, sécurité des données,
  captures d'écran téléphone, tablette et Chromebook, fenêtre redimensionnable,
  tactile non obligatoire.
- **Test fermé obligatoire** (compte personnel créé en novembre 2026) : 12 testeurs
  inscrits pendant 14 jours consécutifs avant de pouvoir demander la production.
  À lancer dès la fin de la phase 5 avec une version utilisable, pour que les
  14 jours s'écoulent pendant les phases 6 et 7.

## Risques ouverts

- Retour vers l'app après le sélecteur Google sur ChromeOS : à tester en phase 1.
- Délai de vérification OAuth : à lancer dès que la phase 4 fonctionne.
- Classification du scope Picker (sensible ou non) : à lire dans la console Cloud.
- Trouver 12 testeurs disposant d'un compte Google et d'un appareil Android ou Chromebook.
- Ergonomie du recadrage et du texte au doigt sur un écran de téléphone.
