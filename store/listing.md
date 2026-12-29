# Google Play store listing

Texts and graphics for the Play Console page "Default store listing".
Graphics are made from `logo-white.png`.

## English (default language, en-GB)

**App name** (30 max)

    A4 Photos

**Short description** (80 max)

    Arrange your photos on A4 pages, add text, then print or export a PDF.

**Full description** (4,000 max)

    A4 Photos lets you lay out your photos on A4 pages, as they will come out of the printer.

    Add photos from your device or choose them in your Google Photos library. Move, resize, rotate and crop them, overlap them, add text. Then print the page or export a PDF.

    Features
    • A4 pages in portrait or landscape, chosen page by page
    • Photos: move, resize, rotate, crop, bring to front
    • Text: three fonts, size, colour, bold, italic, alignment
    • Optional snapping grid and 5 mm margin guide, never printed
    • Several pages per document; save it as a file and reopen it later
    • PDF export at 300 dpi, or direct printing
    • For phones and Chromebooks: touch, mouse or keyboard

    Privacy
    • No account, no ads, no tracking.
    • Photos and documents stay on your device. The app sends nothing to the developer.
    • Works with Google Photos: the app only receives the photos you choose in Google's selection screen, and you can disconnect at any time. This option needs a Google account and an internet connection.

    Google Photos is a trademark of Google LLC. This app is not affiliated with or endorsed by Google.

## French (fr-FR translation)

**Nom de l'application**

    A4 Photos

**Description courte**

    Vos photos et vos textes sur des pages A4, à imprimer ou à exporter en PDF.

**Description complète**

    A4 Photos met vos photos en page sur des feuilles A4, telles qu'elles sortiront de l'imprimante.

    Ajoutez des photos depuis votre appareil ou depuis votre bibliothèque Google Photos. Déplacez-les, redimensionnez-les, faites-les pivoter, recadrez-les, superposez-les, ajoutez du texte. Puis imprimez la page ou exportez un PDF.

    Fonctions
    • Pages A4 en portrait ou en paysage, au choix pour chaque page
    • Photos : déplacer, redimensionner, pivoter, recadrer, premier plan
    • Textes : trois polices, taille, couleur, gras, italique, alignement
    • Grille magnétique facultative et repère de marge à 5 mm, jamais imprimés
    • Plusieurs pages par document ; fichier à enregistrer et à rouvrir plus tard
    • Export PDF à 300 ppp ou impression directe
    • Téléphones et Chromebooks : doigt, souris ou clavier

    Confidentialité
    • Pas de compte, pas de publicité, pas de suivi.
    • Photos et documents restent sur votre appareil. L'application n'envoie rien au développeur.
    • Compatible avec Google Photos : l'application ne reçoit que les photos que vous choisissez dans l'écran de sélection de Google, et vous pouvez vous déconnecter à tout moment. Cette option demande un compte Google et Internet.

    Google Photos est une marque de Google LLC. Cette application n'est ni affiliée à Google ni approuvée par Google.

## Graphics

- App icon, 512 × 512 PNG: `store/icon-512.png`
- Feature graphic, 1024 × 500 PNG: `store/feature-graphic-1024x500.png`
- Phone screenshots, 1080 × 1920 PNG, in `store/screenshots/`: the portrait page, a selected photo
  with its handles, the landscape page, the menu. They show the app's real interface at a phone's
  size, rendered in a browser from the development build, with pictures drawn for the purpose
  (no real photo). Made by `store/make-screenshots.mjs` (needs the dev server on port 9000):
  `node store/make-screenshots.mjs "$PWD/front/node_modules/jszip" "$PWD/store/screenshots" 360 640 3 phone`
- Chromebook and tablet screenshots: to do (optional for the first listing)
