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
| PDF et impression | Chaque page est rendue par Konva à 300 dpi (2480 × 3508 px) puis placée dans un PDF écrit page après page par un **écrivain de PDF maison** (jsPDF, prévu au départ, aurait gardé tout le document en mémoire). Ce même PDF sert à l'export et à l'impression. |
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

**Phase 3 validée par le propriétaire du produit le 4 décembre 2026.**

État au 30 novembre 2026 : implémentée, en attente des essais sur appareils.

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

**Décision du 27 décembre 2026 : le Picker API est nécessaire.**
Test sur le Chromebook (x86_64, Android 13, écran 1920 × 1200) : le sélecteur de photos système
permet la sélection multiple et alimente bien le bac, mais ne montre que les fichiers locaux.
Cause constatée par adb : le composant qui fournit ce sélecteur y est resté à sa version
d'origine d'Android 13 (juin 2022), antérieure à l'arrivée des photos du cloud (2024),
et aucune source cloud n'y est configurable. Ce n'est pas réglable par l'utilisateur.
Conséquence : sur téléphone, le sélecteur système suffit ; sur Chromebook, cible principale,
Google Photos passe obligatoirement par le Picker API.

Décisions du propriétaire (27 décembre 2026) :
1. Les deux sources sont affichées partout ; Google Photos est le bouton principal sur Chromebook,
   « Ajouter des photos » (sélecteur système) sur téléphone et tablette.
2. Nombre de photos par sélection : limite de Google, plafonnée aux places libres du bac.
3. Implémentation directe, sans document de conception séparé.

Préalables avant d'implémenter (tous levés) :
- Configuration Google Cloud : activer « Google Photos Picker API », écran de consentement
  en mode test, client OAuth Web et client OAuth Android (paquet `io.github.a4photos`,
  SHA-1 du keystore de debug). L'erreur `UNREGISTERED_ON_API_CONSOLE` vue sur le Chromebook
  vient de son absence ; le plugin natif, lui, fonctionne (choix du compte affiché).
  **Fait le 27 décembre 2026** (projet Google Cloud « A4 Photos ») : API activée, client Android
  et client Web créés, ID du client Web placé dans `front/src/config/google.ts`.
- La console classe le champ `photospicker.mediaitems.readonly` parmi les **champs sensibles**
  (ni non sensible, ni restreint). Avant publication : vérification OAuth par Google avec
  justification du champ, vidéo de démonstration, page d'accueil et politique de confidentialité
  sur un domaine vérifié ; pas d'audit de sécurité.
- **Aller-retour complet réussi sur le Chromebook le 27 décembre 2026** (ouverture externe) :
  connexion et champ accordé ; session créée (interrogation toutes les 5 s, délai de 30 min,
  session valable 7 jours) ; sélection détectée 16 s après l'ouverture ; photo de 4000 × 3000
  téléchargée par le HTTP natif en 0,9 s (885 Ko), reçue en 3508 × 2631 comme demandé, décodée
  et affichée ; session supprimée. Le jeton n'expose pas sa date d'expiration.
  Aucun changement d'état de l'app n'est signalé pendant la sélection : sur ChromeOS,
  la fin de sélection n'est détectée que par l'interrogation périodique.
  Observations du propriétaire sur le Chromebook :
  - ouverture externe : la page s'ouvre dans une fenêtre Chrome, retour manuel dans l'app ;
  - **onglet intégré (`@capacitor/browser`) : après la sélection, la fenêtre d'A4 Photos revient
    seule au premier plan. C'est le mode retenu.**
  - la page de Google propose les onglets « Photos » et « Collections » (albums) et une recherche,
    et affiche la limite demandée (« Select up to 1 item »).
  Même mode vérifié sur le Pixel 10 (Android 17) le 27 décembre 2026 : autorisation réutilisée
  sans nouvelle demande au lancement, l'app signale bien son passage à l'arrière-plan,
  sélection détectée en 5 s, photo de 1,6 Mo téléchargée en 0,7 s, session supprimée.
- **Limite constatée** : la page de sélection de Google ne montre pas les photos d'albums partagés
  dont l'utilisateur n'est pas propriétaire, et l'API n'offre aucun réglage pour l'élargir.
  Contournement vérifié par le propriétaire : enregistrer la photo dans sa propre bibliothèque
  Google Photos, après quoi elle devient sélectionnable.
  **Décision** : afficher une courte aide sous le bouton Google Photos pour l'expliquer.
  La même limite s'observe sur le téléphone avec le sélecteur de photos du système :
  elle tient à Google Photos, pas à un appareil ni à un mode d'accès.
- Essai du prototype (`/prototype`) sur le Chromebook : comment la page du sélecteur Google
  s'ouvre et comment on revient dans l'app.

- Connexion native avec le scope `photospicker.mediaitems.readonly`.
- Création de session, ouverture du sélecteur, attente de la sélection,
  téléchargement plafonné à environ 2480 × 3508 px, stockage local.
- Import depuis l'appareil par le sélecteur de photos système (aucune permission
  ni compte requis), même plafond de taille, même bac.

**État au 27 décembre 2026 : implémentée, en attente des essais sur appareils.**
Contrôles automatiques : lint, typage, 1097 tests, build web, APK de debug compilé.
Rien du parcours Google n'a encore tourné contre Google ni sur un appareil avec ce code
(seul le prototype l'a fait). Revue croisée : 13 constats, 9 corrigés et vérifiés.

En place :
- Source Google Photos complète (connexion, session, onglet intégré, attente, téléchargement,
  suppression de la session), même bac et même règle de doublons que les photos de l'appareil.
- Deux boutons dans le panneau, ordre selon l'appareil (`DeviceKindPlugin`), aide sur les albums
  partagés, ligne « Connecté à Google Photos » avec « Se déconnecter », arrêt d'un import en cours.
- Photos de plus de 20 mégapixels réduites à l'import (plugin natif `ImageConvert`).
- Page `/prototype` et dépendance `@capacitor/app-launcher` retirées.

Comportements à connaître :
- Les échecs d'interrogation ne comptent que lorsque l'app est au premier plan (Android 15+
  peut couper le réseau d'une app en arrière-plan) ; l'onglet de Google n'est plus fermé à tort.
- La fermeture de l'onglet sans sélection n'annule la visite que sur Android 14 et plus.
  Sur Chromebook et Android 9 à 13 : bouton « Annuler » ou délai de 30 min de Google.
- Une image avec transparence de plus de 20 mégapixels devient un JPEG sur fond blanc.

**Chromebook : validé par le propriétaire le 27 décembre 2026** (bouton Google Photos en premier,
aller-retour avec une et plusieurs photos, « Annuler », clavier, dix sélections à la suite,
doublons, arrêt d'un import, déconnexion, nouvelle icône).

**Pixel 10 (Android 17) : validé par le propriétaire le 27 décembre 2026**, y compris l'attente
de 90 s dans le sélecteur sans choisir (l'onglet reste ouvert).
Constat : si l'on change d'application pendant un import, celui-ci s'arrête ; il ne continue pas
en arrière-plan. **Accepté par le propriétaire** : pas de mise en pause des téléchargements à ajouter.

Essais sur appareils (réinstaller l'APK avant, le code natif a changé) :
1. Chromebook : bouton Google Photos en premier, aller-retour avec une puis plusieurs photos,
   « Annuler » pendant l'attente, clavier (Tab atteint « Annuler »).
2. Pixel : « Ajouter des photos » en premier ; aller-retour Google ; rester 90 s dans le sélecteur
   sans choisir (l'onglet doit rester ouvert), une fois normalement, une fois en économiseur
   de batterie ; fermer l'onglet sans choisir (la ligne d'attente disparaît après environ 5 s).
3. Pixel : import d'une trentaine de photos, touche Accueil pendant 20 s, retour. Si des photos
   manquent, ajouter la mise en pause des téléchargements quand l'app n'est pas au premier plan.
4. Les deux : dix sélections à la suite sans second onglet ; doublons ; arrêt d'un import ;
   déconnexion, y compris sans réseau (la ligne doit rester, puis réussir une fois le réseau revenu) ;
   photo HEIC et photo de plus de 20 mégapixels ; nouvelle icône.

Décisions du propriétaire en attente :
- Android 9 à 13 : garder l'attente jusqu'à « Annuler », ou annuler automatiquement avec un message.
- « Ouvrir dans Chrome » depuis le menu de l'onglet : la visite est annulée sans message et les photos
  choisies ensuite dans Chrome sont perdues. Non traité.
- Grandes images transparentes : fond blanc accepté, ou conserver la transparence (PNG de 10 à 30 Mo).
- Avant la vérification OAuth (phase 8) : afficher le compte connecté (demande le champ `email`
  en plus) ou justifier son absence ; ajouter sous le bouton une phrase disant ce que l'app reçoit.
  Texte proposé : « A4 Photos ne reçoit que les photos que vous choisissez dans Google Photos
  et les conserve sur cet appareil pour vos pages. »
- Les builds de debug écrivent le jeton d'accès (valable environ une heure) dans logcat :
  ne pas partager de logcat ; couper la journalisation Capacitor avant de donner un build à des testeurs.

### 5. Multi-pages et persistance
- Navigation entre pages, format `.a4p`, enregistrer et ouvrir via le sélecteur
  de fichiers Android, sauvegarde auto.

**État au 27 décembre 2026 : implémentée et validée sur les deux appareils.**
Contrôles automatiques : lint, typage, 1616 tests, build web, APK de debug compilé.
Vérifié dans un navigateur : reprise au rechargement (pages, photo, texte, page affichée, bac),
aller-retour de l'archive avec l'état réel de l'app, question « Enregistrer vos modifications ? »
à 1211 et 375 px, « Nouveau document ». Rien n'a tourné sur un appareil : les boîtes de dialogue
de fichiers Android et le plugin natif ne sont que compilés.
Revue croisée : 15 constats, tous corrigés et revérifiés, dont un critique (annuler un recadrage
laissait une valeur infime négative qui empêchait d'enregistrer le document).

En place :
- Fichier `.a4p` : archive ZIP avec `project.json` et les images d'origine non recompressées.
  Fichier lu comme une entrée non fiable (validation stricte, limites de taille).
- Enregistrer et ouvrir par les boîtes de dialogue du système (plugin natif `ProjectFile`,
  aucune permission de stockage). Après le premier enregistrement, « Enregistrer » réécrit
  le même fichier sans redemander, y compris après un redémarrage.
- Sauvegarde automatique dans IndexedDB : le travail revient au lancement, sans question.
- **« Nouveau document »** (ajout au plan : sans lui, impossible de repartir d'une page vide).
- Question Enregistrer / Ne pas enregistrer / Annuler avant « Nouveau » et « Ouvrir ».
- Point bleu sur « Enregistrer » quand il y a des modifications ; nom du fichier dans le titre.
- Ctrl+S et Ctrl+O.
- **Bouton Retour d'Android** (décision du 27 décembre) : il ferme d'abord la boîte de dialogue
  ou le menu ouvert, puis termine un recadrage ou une saisie de texte, sinon il écrit le travail
  dans la sauvegarde automatique et ferme l'app. Il n'écrit pas dans le fichier `.a4p`.
  Sans effet pendant une ouverture ou un enregistrement.
- **Association des fichiers `.a4p`** (demande du 27 décembre) : A4 Photos se propose dans
  « Ouvrir avec » depuis Fichiers, Drive ou une pièce jointe, et ouvre le document comme avec
  « Ouvrir » (question sur les modifications comprise). Android ne connaît pas de type pour `.a4p` :
  l'app se propose donc aussi pour d'autres fichiers binaires de type inconnu, et répond alors
  « ce n'est pas un document A4 Photos ». Les archives ZIP sont volontairement exclues.
  Un document ouvert ainsi arrive souvent en lecture seule : le premier « Enregistrer » redemande
  alors l'emplacement. Vérifié par adb sur le Pixel : Android résout bien un `.a4p` vers l'app.
  **Validé à la main sur le Pixel et sur le Chromebook par le propriétaire le 27 décembre 2026.**
- Mode recadrage (demande du 27 décembre) : équerres aux coins et barres sur les côtés à la place
  des ronds, pointeur en double flèche ou en croix selon la zone, lignes des tiers dans le cadre
  (lignes des tiers conservées, décision du 27 décembre).

Limites posées : 200 pages, 500 éléments par page, 20 000 caractères par texte, 64 Mo par image,
1 Go par fichier. L'éditeur refuse de les dépasser, sans message explicatif pour l'instant.

Comportements à connaître :
- Un enregistrement qui échoue laisse le document marqué « modifié » : sur Android le fichier est
  vidé avant d'être réécrit, donc la copie finale n'est pas atomique.
- Si la sauvegarde automatique ne peut plus écrire (stockage plein), un seul avertissement,
  puis elle s'arrête jusqu'au prochain « Nouveau » ou « Ouvrir ».
- Un document restauré avec une photo manquante garde son nom mais plus son fichier :
  le premier « Enregistrer » redemande l'emplacement.
- Au lancement, chaque photo est redécodée : compter quelques secondes pour 30 photos.

**Pixel 10 (Android 17) : validé par le propriétaire le 27 décembre 2026** (enregistrer, enregistrer
de nouveau, ouvrir, reprise au lancement, bouton Retour, « Nouveau » et « Ouvrir » avec modifications,
nouveau mode recadrage, document d'une trentaine de photos).

Le Chromebook du propriétaire dispose de 8 Go de mémoire (une app Android n'en reçoit qu'une partie).

**Chromebook : validé par le propriétaire le 27 décembre 2026** (enregistrer dans l'app Fichiers,
enregistrer de nouveau, ouvrir, double-clic sur un `.a4p`, reprise, « Nouveau » et « Ouvrir »,
Ctrl+S et Ctrl+O, recadrage à la souris, touche Retour). **La phase 5 est validée.**

Essais sur appareils (Pixel et Chromebook) :
1. Premier enregistrement dans Téléchargements : le fichier s'appelle bien `<nom>.a4p`.
   Même essai vers Google Drive et, sur Chromebook, dans l'app Fichiers.
2. Enregistrer de nouveau : pas de boîte de dialogue. Fermer l'app, relancer, enregistrer : idem.
3. Supprimer ou déplacer le fichier hors de l'app, puis enregistrer : la boîte de dialogue revient.
4. Enregistrer un document plus court par-dessus un plus long, puis le rouvrir.
5. Ouvrir depuis Téléchargements et depuis Drive ; ouvrir un fichier qui n'est pas un document
   (message clair, document en cours intact).
6. Document d'environ 30 photos : durée de l'enregistrement et de l'ouverture, progression,
   « Annuler », puis durée de la reprise au lancement.
7. Modifier, quitter l'app aussitôt (ou la tuer), relancer : la dernière modification est là.
8. « Nouveau » et « Ouvrir » avec des modifications : les trois réponses, et le bouton Retour.
9. Recadrer puis annuler le recadrage d'une photo, enregistrer : l'enregistrement doit réussir.
10. Bouton Retour : il ferme un dialogue, termine un recadrage, puis ferme l'app ; au relancement
    le travail est là, avec la dernière modification.
11. Ouvrir un `.a4p` depuis l'app Fichiers et depuis Drive, app fermée puis app déjà ouverte
    avec des modifications ; puis « Enregistrer ».
12. Chromebook : Ctrl+S et Ctrl+O, y compris pendant la saisie d'un texte ; nouveau mode
    recadrage à la souris et au doigt.

Décisions du propriétaire en attente :
- Pas de « Enregistrer sous » : un document ne peut pas être copié vers un second emplacement.
- Messages à ajouter ou non quand une limite (pages, texte) est atteinte.
- Reprise au lancement : si elle est trop lente, mettre les vignettes en cache.

### 6. PDF et impression
- Rendu 300 dpi par page, orientation par page, export, envoi au service
  d'impression Android, contrôle sur papier.

**État au 27 décembre 2026 : implémentée et validée par le propriétaire sur les deux appareils (Pixel et Chromebook, 27 décembre 2026).**
Contrôles automatiques : lint, typage, 1952 tests, build web, APK de debug compilé.
Vérifié dans un navigateur de bureau, avec les vrais modules : une page (photo pivotée, texte Caveat
gras pivoté sur trois lignes, texte Noto Serif italique) sort en 260 ms en JPEG de 2480 × 3508 px
identique à l'éditeur ; un document portrait + paysage donne un PDF bien formé.
PDF de 3 et de 200 pages vérifiés par trois lecteurs indépendants (poppler, pdftk, PDFKit d'Apple) :
pages A4 dans la bonne orientation, images à 300 dpi.
Non vérifié : les boutons de bout en bout (boîtes de dialogue de fichiers), tout appareil, toute imprimante.
Revue croisée : 5 constats, tous corrigés et revérifiés ; rien à signaler sur la fidélité du rendu
ni sur le format PDF.

En place :
- « Exporter en PDF » et « Imprimer » dans la barre d'outils, Ctrl+P ; tout le document, chaque page
  dans son orientation, à partir des photos d'origine (pas des versions d'écran de 2048 px).
- Le rendu partage son code avec l'éditeur (`src/editor/canvas/item-nodes.ts`) : même géométrie,
  mêmes retours à la ligne. Jamais de grille, de repère de marges, de poignées ni de cadre de recadrage.
- Mémoire bornée : une photo décodée à la fois, une page à la fois, PDF écrit par morceaux.
- Fenêtre « Préparation de la page 3 sur 12… » avec Annuler ; l'éditeur est bloqué pendant ce temps.
- Android : boîte de dialogue d'impression du système (`PrintManager`), alimentée par ce PDF.
- Chaque page du PDF est une image : le texte n'y est pas sélectionnable (prévu).

Comportements à connaître :
- Impression Android d'un document mêlant portrait et paysage : toutes les feuilles sont en A4
  portrait et les pages paysage sont tournées d'un quart de tour. Elles s'impriment en pleine taille,
  mais apparaissent couchées dans l'aperçu. L'export PDF, lui, garde chaque page dans son sens.
- Document entièrement en paysage : la boîte d'impression s'ouvre en A4 paysage, aperçu droit.
- Si l'on quitte l'app pendant une longue préparation, elle peut s'interrompre (comme les imports).

Essais sur appareils (Pixel puis Chromebook) :
1. Exporter un document d'une page, puis un document portrait + paysage, vers Téléchargements
   et vers Drive : nom proposé `<nom>.pdf`, le fichier s'ouvre, pages A4 dans le bon sens.
2. Comparer une page à l'écran et dans le PDF : recadrage et rotation des photos, retours à la ligne,
   gras et italique, police manuscrite, accents ; pas de grille ni de repère de marges.
3. Annuler pendant « Préparation de la page… » : aucun fichier laissé.
4. Imprimer : la boîte de dialogue s'ouvre avec le nom, le nombre de pages et l'aperçu ;
   « Enregistrer au format PDF » fonctionne ; annuler dans la boîte.
5. Imprimer un document mixte, puis un document tout en paysage : chaque page remplit sa feuille.
6. Document long (30 photos, puis 50 pages) : durée par page, aucune page blanche, pas de plantage.
7. Chromebook : Ctrl+P ; l'aperçu d'impression de ChromeOS montre bien le document.

Contrôles sur papier :
- Photo à bord perdu : coupée ou réduite par les marges de l'imprimante ?
- Page paysage et document mixte : sens et taille sur la feuille.
- Petit texte en couleur : netteté des bords (qualité JPEG 0,92, réglable par une constante).

Décisions du propriétaire en attente :
- Pages paysage couchées dans l'aperçu d'un document mixte : compromis à confirmer après l'essai papier.
- Garder l'écran allumé pendant une longue préparation : non fait.

### 7. Traductions et finitions
- Textes `en-US` et `fr`, langue des composants Quasar, états vides, erreurs
  (hors ligne, session expirée).

**État au 27 décembre 2026 : implémentée et validée par le propriétaire sur les deux appareils (Pixel et Chromebook, 27 décembre 2026).**
Contrôles automatiques : lint, typage, 2031 tests, build web, APK de debug compilé.
Vérifié dans un navigateur de bureau : passage à chaud en français, page vide en grand écran et en
largeur de téléphone, avertissement en français avec son bouton « Fermer ».
Non vérifié : tout appareil ; les chemins hors ligne et accès perdu de Google Photos ; le bouton
« Se reconnecter » ; l'avertissement d'enregistrement automatique avec son bouton « Enregistrer » ;
la couleur des boutons des messages après correction (blancs sur rouge, sombres sur jaune).
Revue croisée : 12 constats (1 majeur : boutons des messages illisibles sur fond coloré), tous corrigés.

En place :
- Langue : première langue française ou anglaise de la liste de l'appareil ; les textes de Quasar et
  `<html lang>` suivent ; un changement de langue de l'appareil est repris sans redémarrer l'app
  (`layoutDirection` ajouté à `configChanges`, à confirmer sur appareil).
- Les deux langues relues avec un glossaire commun ; un test refuse les fautes de typographie française.
- Page vide : « Votre page est vide », ligne d'aide, bouton « Ajouter des photos » sur petit écran.
- Limites (200 pages, 500 éléments par page, 20 000 caractères, liste de 100 photos) : un message.
  « Ajouter un texte » et « Ajouter une page » restent actifs à la limite et répondent par ce message.
- Google Photos : message réseau, arrêt d'un téléchargement après trois échecs réseau de suite,
  accès perdu avec bouton « Se reconnecter », choix expiré, délais de 30 s par requête et 60 s par photo ;
  phrase de confidentialité sous le bouton.
- Messages : avertissements et erreurs de 8 à 20 s avec « Fermer » ; l'échec de l'enregistrement
  automatique reste affiché, avec « Enregistrer », et revient si l'enregistrement n'aboutit pas.
- Finitions : anneau de focus au clavier, couleurs des messages plus contrastées, animations réduites
  respectées, écran de démarrage blanc en mode sombre, fenêtre minimale de 320 × 360 dp,
  plus aucun journal Capacitor dans logcat (donc plus de jeton Google).

Essais sur appareils (Pixel et Chromebook, en anglais puis en français) :
1. Appareil en français : la liste des polices d'un texte a un bouton « Fermer ».
2. Document ouvert, changer la langue du système, revenir : les libellés suivent, le document est intact.
3. Page vide au premier lancement ou après « Nouveau document » avec une liste vide.
4. Mode avion : « Ajouter depuis Google Photos » nomme la connexion Internet ; couper le réseau pendant
   un téléchargement : arrêt après trois échecs.
5. Retirer l'accès d'A4 Photos dans le compte Google : message avec « Se reconnecter ».
6. Un avertissement reste au moins 8 s ; ses boutons sont lisibles (sombres sur jaune, blancs sur rouge).
7. Pixel en mode sombre : écran de démarrage blanc. Chromebook : fenêtre minimale, anneau de focus avec Tab.
8. Non-régression rapide des phases 1 à 6.

Décisions du propriétaire en attente :
- **Avant publication** : sauvegarde Android (`allowBackup`) activée, les photos de l'enregistrement
  automatique partent dans la sauvegarde Google ; recommandation : la désactiver.
- Choix de la langue dans l'app ; déclaration des langues à Android (réglage « Langues des applications »).
- Refuser d'exporter un document vide ; raccourcis clavier dans les infobulles ; boutons de 48 px.
- Les testeurs ne doivent recevoir que des versions « release » (une version de debug montre « Photo de test »).

### 8. Publication
**État au 27 décembre 2026 : préparation rédigée dans `docs/PUBLICATION.md` (chemin critique, décisions,
étapes dans les consoles, travail dans le dépôt, brouillons de textes). Rien n'est encore modifié ni créé ;
en attente des décisions du propriétaire.**

Décisions du propriétaire (27 décembre 2026) :
- **Sauvegarde Android coupée** : `allowBackup="false"`, plus `data_extraction_rules.xml` et
  `backup_rules.xml` qui excluent tout de la sauvegarde cloud et du transfert entre appareils.
  Raisons : les textes disent que les photos restent sur l'appareil ; la sauvegarde automatique est
  limitée à 25 Mo ; le formulaire « sécurité des données » reste simple. Les documents se conservent
  par les fichiers `.a4p`.
- **Identifiant de l'app : `io.github.ctalpaert.a4photos`** (remplace `io.github.a4photos`, qui ne
  correspondait à aucun compte GitHub du propriétaire). Identifiant Capacitor, `applicationId`,
  espace de noms et paquet Java renommés. Conséquences : Android y voit une autre app (l'ancienne
  reste installée à côté, avec son enregistrement automatique, jusqu'à ce qu'on la désinstalle) ;
  le client OAuth Android de Google Cloud doit être recréé avec le nouveau nom de paquet, sinon
  Google Photos échoue sur Android. Les mentions plus anciennes de `io.github.a4photos` dans ce
  document sont historiques.
- **Site public : on tente GitHub Pages sous `ctalpaert.github.io` d'abord**, sans acheter de domaine.
  Si la console Google Cloud refuse cette adresse pour la vérification OAuth, achat d'un domaine
  branché sur GitHub Pages.
- Nouvel identifiant et coupure de la sauvegarde : **validés sur le Pixel par le propriétaire le
  27 décembre 2026** (ancienne app désinstallée) ; Chromebook à faire.
- **Contact public : `ctalpaert@gmail.com`** ; éditeur affiché : Cédric Talpaert, particulier établi en Suisse.
- **Site écrit le 27 décembre 2026** dans `site/` (accueil et politique de confidentialité, anglais et
  français, sans JavaScript ni ressource externe), publié par `.github/workflows/pages.yml` à
  `https://ctalpaert.github.io/a4photos/` (politique : `…/a4photos/privacy/`). Chaque affirmation sur
  l'app a été contrôlée dans le code. Pas encore en ligne : il faut choisir « GitHub Actions » dans
  Settings > Pages du dépôt, puis commit et push. À revoir quand le lien Google Play existera (ligne
  « Obtenir l'application ») et si les tablettes sont validées (non mentionnées aujourd'hui).
  À vérifier sur le Pixel en français : le chemin « Applications > A4 Photos > Espace de stockage >
  Effacer les données » cité dans la politique.
- **Site en ligne et vérifié (27 décembre 2026)** : `https://ctalpaert.github.io/a4photos/` répond ;
  la console Google Cloud a accepté `ctalpaert.github.io` comme domaine autorisé (écran « Branding »
  enregistré sans erreur) ; la propriété « URL prefix » `https://ctalpaert.github.io/a4photos/` est
  vérifiée dans la Search Console par le fichier `site/google0c66eacca1660feb.html`, **à ne jamais
  supprimer** (Google le recontrôle). Reste à passer : la vérification de l'image de marque OAuth.
- **Version release prête à fabriquer (27 décembre 2026)** : signature par une clé d'envoi lue dans
  `~/.a4photos/upload-keystore.properties` (hors dépôt, à créer par le propriétaire) ; version 1.0.0,
  numéro d'envoi 1, définis dans `front/package.json` ; script `yarn release:android`
  (`front/scripts/release-android.sh`) qui lance les contrôles, fabrique l'AAB et l'APK et vérifie
  le résultat (identifiant, version, non débogable, sauvegarde coupée, aides de développement absentes,
  signé par la clé d'envoi) ; mode d'emploi dans `front/README.md`, section « Release build ».
  Chaîne essayée de bout en bout avec une clé jetable : AAB de 7,9 Mo. 2050 tests.
  Non fait : aucune version release n'a encore tourné sur un appareil. Relevé pour plus tard :
  90 langues déclarées, 72 polices `.woff` en double (1,6 Mo), R8 désactivé.
- **Version release 1.0.0 (numéro d'envoi 1) fabriquée le 27 décembre 2026** depuis le commit `215b4f3`
  avec la clé d'envoi du propriétaire (SHA-1 `36:31:7D:75:9D:0D:D1:50:A8:9C:EF:DE:4B:40:18:47:D9:BB:13:FE`),
  et **validée sur le Pixel par le propriétaire** : première exécution d'une version release, tour
  complet, Google Photos compris (client OAuth Android créé avec cette empreinte). Un document et son
  PDF produits sur le Pixel ont été contrôlés : PDF de 2 pages A4 (portrait puis paysage), images à
  300 dpi, `.a4p` intègre avec 7 photos (6 de Google Photos à 3 508 px, 1 de l'appareil).
  Pas encore envoyée à Play ni étiquetée ; Chromebook à faire.
- **Compte développeur Play contrôlé le 28 décembre 2026** (captures du propriétaire) : compte personnel,
  identité vérifiée le 28 novembre 2026, e-mail et téléphone de contact vérifiés, e-mail de développeur
  (public) vérifié, statut « Non-trader » déclaré. Rien ne bloque la création de l'app dans la console.
- **App créée dans la Play Console et version 1 (1.0.0) publiée sur la piste de test interne le
  28 décembre 2026** : gratuite, type App, langue par défaut `en-GB` (et non `en-US` : à trancher au
  moment de la fiche). Le numéro d'envoi 1 est consommé : le prochain envoi portera le 2
  (`yarn release:android --bump`). L'identifiant `io.github.ctalpaert.a4photos` est désormais définitif.
  Seul avertissement de la console : pas de fichier de désobfuscation, attendu puisque R8 est désactivé.
  À faire : étiquette git `v1.0.0-1`, client OAuth Android avec le SHA-1 de la clé de signature de
  Google (App integrity), installation depuis Play sur le Pixel et le Chromebook.
- **Dialogue « À propos » écrit le 28 décembre 2026 et validé sur le Pixel par le propriétaire** (liens,
  bouton Retour, licences, paysage, langues ; Chromebook à faire) : dernière entrée du
  menu « Plus d'actions » ; icône, version lue dans `package.json`, éditeur, liens (politique de
  confidentialité, site, code source ; pages françaises quand l'interface est en français), phrases de
  confidentialité, marques de Google, licences open source (liste générée par `yarn licences` et
  `yarn licences:android`, contrôlée par les tests et à la fabrication). Pas d'adresse e-mail dans l'app.
  2082 tests. Vu dans le navigateur en français à 375 px. Non vérifié sans appareil : ouverture des
  liens dans le navigateur, bouton Retour, fluidité des longues licences. Partira dans l'envoi numéro 2.
- **Envoi numéro 2 (1.0.0, avec « À propos ») publié sur la piste interne et installé depuis Play sur le
  Pixel le 28 décembre 2026.** Signature par Google constatée sur l'app installée (Android 17) : trois
  certificats, tous de la clé de Google, liés par une lignée de signature. SHA-1 : classique
  `2D:12:A3:89:05:09:FC:C0:91:44:02:77:50:FF:54:58:C2:94:7A:CF` (signataire v2/v3 de l'APK, celui de la
  console) ; hybride classique `BB:37:E9:8B:8B:12:19:60:AD:8B:E7:D5:BD:9C:40:76:B5:1F:A3:DC` ; hybride
  post-quantique `29:1D:CF:75:C8:92:F3:79:CC:6D:D5:2F:80:54:51:9F:69:89:02:BE` (signataire courant vu
  par Android 17). Un client OAuth Android par empreinte tant qu'on ne sait pas laquelle Google
  contrôle selon la version d'Android.
- **Google Photos validé sur le Pixel dans la version installée depuis Play (28 décembre 2026)**, une
  fois créés les trois clients OAuth Android des empreintes de Play (avec deux sur trois, Google
  répondait `UNREGISTERED_ON_API_CONSOLE`). Les trois clients sont à conserver, en plus de ceux de la
  clé de debug et de la clé d'envoi. Chromebook : installation depuis Play à faire.
- **Configuration de l'app et fiche Play remplies par le propriétaire (29 décembre 2026)** : contenu de
  l'application déclaré, fiche `en-GB` avec les textes et visuels du dossier `store/` (icône 512,
  bandeau 1024 × 500, quatre captures téléphone faites avec des images dessinées). Prochaine étape :
  test fermé (pays, liste de testeurs, version, envoi à l'examen), puis 12 testeurs inscrits pendant
  14 jours. Chaque testeur doit aussi figurer dans « Test users » de Google Cloud tant que l'écran de
  consentement est en mode « Testing » (constaté avec le premier testeur : erreur 403 sinon).
- **Test fermé envoyé à l'examen de Google le 29 décembre 2026** (14 changements) : piste « Closed
  testing – Alpha », version 2 (1.0.0), pays France et Suisse, testeurs gérés par un groupe Google,
  fiche `en-GB` seule (traduction française à ajouter), public cible 18 ans et plus, catégorie
  Photography. **Accepté et publié le soir même** (envoi 1). Envoi 2 publié aussi : testeurs gérés
  par listes d'e-mails à la place du groupe Google. Le test fermé est actif : reste à inscrire
  12 testeurs, puis à tenir 14 jours. À vérifier : accès du testeur de Nouvelle-Calédonie (pays du
  compte Play), et inscription de chaque testeur dans « Test users » de Google Cloud.
- **Le logo est conservé tel quel** (quatre couleurs), malgré la recommandation de changer la palette.
  Risque accepté : refus pour ressemblance avec Google côté Play ou côté vérification OAuth, qui
  imposerait alors un nouveau logo, de nouveaux visuels et un nouvel examen.

- Vérification de l'écran de consentement OAuth (politique de confidentialité
  et page d'accueil publiques).
- Play Console : fiche en anglais et français, sécurité des données,
  captures d'écran téléphone, tablette et Chromebook, fenêtre redimensionnable,
  tactile non obligatoire.
- **Test fermé obligatoire** (compte personnel créé en novembre 2026) : 12 testeurs
  inscrits pendant 14 jours consécutifs avant de pouvoir demander la production.
  À lancer dès la fin de la phase 5 avec une version utilisable, pour que les
  14 jours s'écoulent pendant les phases 6 et 7.

## Identité visuelle

Logo fourni par le propriétaire le 27 décembre 2026 (`logo.png` à la racine, 1024 × 1024, fond
presque blanc `#FFFFFD`). À sa demande, les icônes sont produites à partir de `logo-white.png`,
copie dont seul le fond est ramené au blanc pur ; la teinte de la page du logo est conservée.
Intégré à l'app : icônes de lancement Android (classiques et adaptatives, logo à 60 % du calque
pour rester dans la zone visible des masques ronds), écrans de démarrage, icônes web.
À faire en phase 8 : icône 512 × 512 et visuels de la fiche Play Store.
Point de vigilance : le logo reprend les quatre couleurs de Google ; vérifier les règles de marque
de Google et de Google Play avant la publication (risque de refus pour ressemblance).

## Risques ouverts

- Retour vers l'app après le sélecteur Google sur ChromeOS : à tester en phase 1.
- Délai de vérification OAuth : à lancer dès que la phase 4 fonctionne.
- Classification du scope Picker (sensible ou non) : à lire dans la console Cloud.
- Trouver 12 testeurs disposant d'un compte Google et d'un appareil Android ou Chromebook.
- Ergonomie du recadrage et du texte au doigt sur un écran de téléphone.
