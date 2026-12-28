import type enUS from "../en-US";

const messages: typeof enUS = {
  app: {
    name: "A4 Photos"
  },
  common: {
    close: "Fermer"
  },
  about: {
    title: "À propos d’A4 Photos",
    version: "Version {version}",
    description:
      "Mettez vos photos en page sur des feuilles A4, puis imprimez-les ou exportez un PDF.",
    publisher: "Éditeur\u00a0: Cédric Talpaert, particulier établi en Suisse.",
    privacy:
      "Vos photos et vos documents restent sur votre appareil, sauf quand vous les enregistrez, les partagez ou les imprimez vous-même. L’application elle-même n’envoie rien sur vous au développeur.",
    links: {
      label: "Liens",
      privacyPolicy: "Politique de confidentialité",
      website: "Site web",
      sourceCode: "Code source",
      external: "{name} (s’ouvre en dehors de l’application)"
    },
    trademarks:
      "Google Photos, Google Play, Android et Chromebook sont des marques de Google LLC. A4 Photos n’est ni affilié à Google ni approuvé par Google.",
    licences: {
      title: "Licences open source",
      intro:
        "A4 Photos utilise les logiciels et les polices ci-dessous. Choisissez-en un pour lire sa licence.",
      loading: "Chargement des licences…",
      failed: "Les licences n’ont pas pu être chargées.",
      retry: "Réessayer",
      includes: "Comprend",
      embedded: "Logiciels open source inclus"
    }
  },
  notFound: {
    title: "Page introuvable",
    home: "Retour à l’éditeur"
  },
  editor: {
    toolbar: {
      label: "Outils d’édition",
      photos: "Photos",
      new: "Nouveau document",
      open: "Ouvrir",
      save: "Enregistrer",
      exportPdf: "Exporter en PDF",
      print: "Imprimer",
      addText: "Ajouter un texte",
      undo: "Annuler",
      redo: "Rétablir",
      bringToFront: "Mettre au premier plan",
      rotate: "Faire pivoter de 90°",
      crop: "Recadrer",
      delete: "Supprimer",
      grid: "Grille",
      landscape: "Passer en paysage",
      portrait: "Passer en portrait",
      about: "À propos d’A4 Photos",
      more: "Plus d’actions"
    },
    pages: {
      label: "Pages",
      previous: "Page précédente",
      next: "Page suivante",
      add: "Ajouter une page",
      delete: "Supprimer cette page",
      status: "Page {current} sur {total}"
    },
    zoom: {
      in: "Zoom avant",
      out: "Zoom arrière",
      fit: "Afficher la page entière",
      level: "{percent}\u00a0%"
    },
    text: {
      defaultText: "Votre texte",
      content: "Texte",
      label: "Mise en forme du texte",
      fontFamily: "Police",
      fontSize: "Taille de police",
      decreaseFontSize: "Réduire la taille de police",
      increaseFontSize: "Augmenter la taille de police",
      color: "Couleur du texte",
      alignLeft: "Aligner à gauche",
      alignCenter: "Centrer",
      alignRight: "Aligner à droite",
      bold: "Gras",
      italic: "Italique"
    },
    project: {
      untitled: "Document sans titre",
      unsavedChanges: "Modifications non enregistrées",
      unsaved: {
        title: "Enregistrer vos modifications\u00a0?",
        message:
          "«\u00a0{name}\u00a0» contient des modifications qui ne sont pas enregistrées dans un fichier.",
        save: "Enregistrer",
        discard: "Ne pas enregistrer",
        cancel: "Annuler"
      },
      progress: {
        restoring: "Restauration de votre travail…",
        restoringPhotos: "Restauration de votre travail… {done} / {total}",
        opening: "Ouverture…",
        openingPhotos: "Ouverture… {done} / {total}",
        saving: "Enregistrement… {percent}\u00a0%",
        exportStarting: "Exportation en PDF…",
        printStarting: "Préparation de l’impression…",
        preparingPage: "Préparation de la page {page} sur {total}…",
        cancel: "Annuler"
      },
      opened: "«\u00a0{name}\u00a0» est ouvert.",
      saved: "Enregistré sous «\u00a0{name}\u00a0»",
      downloaded: "«\u00a0{name}\u00a0» a été téléchargé.",
      exported: "PDF enregistré sous «\u00a0{name}\u00a0»",
      printManual: "Le PDF est prêt à être imprimé.",
      printOpen: "Ouvrir le PDF",
      restoreDropped:
        "1 photo n’a pas pu être restaurée et a été retirée de vos pages. | {count} photos n’ont pas pu être restaurées et ont été retirées de vos pages.",
      restorePartial:
        "Une partie de votre travail précédent n’a pas pu être restaurée.",
      errors: {
        notAnArchive: "Ce fichier n’est pas un document A4 Photos.",
        unsupportedVersion:
          "Ce document a été créé avec une version plus récente d’A4 Photos. Mettez l’application à jour pour l’ouvrir.",
        invalid: "Ce document est endommagé et ne peut pas être ouvert.",
        tooLarge: "Ce document est trop volumineux pour être ouvert.",
        missingImage:
          "Une photo de ce document est absente ou illisible. Le document n’a pas été ouvert.",
        readFailed: "Le fichier n’a pas pu être lu.",
        writeFailed: "Le document n’a pas pu être enregistré.",
        noSpace:
          "Il n’y a pas assez d’espace libre pour enregistrer le document.",
        noSpaceToOpen:
          "Il n’y a pas assez d’espace libre sur l’appareil pour ouvrir ce fichier.",
        restoreFailed: "Votre travail précédent n’a pas pu être restauré.",
        autosave:
          "Votre travail ne peut plus être enregistré automatiquement sur cet appareil. Enregistrez-le dans un fichier pour le conserver.",
        autosaveUnread:
          "Le travail conservé sur cet appareil n’a pas pu être lu. Si vous aviez un travail en cours, il n’est pas affiché, et plus rien n’est enregistré automatiquement pour l’instant. Enregistrez votre travail dans un fichier pour le conserver.",
        outputPhoto:
          "Une photo de la page {page} n’a pas pu être lue. Supprimez-la ou ajoutez-la de nouveau, puis réessayez.",
        outputRender:
          "La page {page} n’a pas pu être préparée. Fermez d’autres applications et réessayez.",
        exportNoSpace:
          "Il n’y a pas assez d’espace libre pour exporter le PDF.",
        exportFailed: "Le PDF n’a pas pu être créé.",
        printNoSpace:
          "Il n’y a pas assez d’espace libre sur l’appareil pour préparer l’impression.",
        printNoService: "Cet appareil n’a pas de service d’impression.",
        printFailed: "L’impression n’a pas pu être lancée.",
        popupBlocked:
          "Votre navigateur a bloqué la fenêtre du PDF. Autorisez les fenêtres pop-up et réessayez.",
        unknown: "Une erreur s’est produite. Réessayez."
      }
    },
    empty: {
      title: "Votre page est vide",
      hint: "Ajoutez une photo ou du texte pour commencer.",
      hintDocked:
        "Ajoutez des photos depuis le panneau de gauche, puis choisissez-en une ou faites-la glisser sur la page.",
      action: "Ajouter des photos"
    },
    limits: {
      pages: "Un document peut contenir {max} pages au maximum.",
      items:
        "Cette page est pleine ({max} éléments). Supprimez-en ou utilisez une autre page.",
      text: "Ce texte a atteint sa longueur maximale ({max} caractères)."
    },
    errors: {
      addPhoto: "Cette photo n’a pas pu être ajoutée."
    }
  },
  photos: {
    title: "Photos",
    close: "Fermer",
    sources: {
      device: "Ajouter des photos",
      google: "Ajouter depuis Google Photos",
      sample: "Photo de test"
    },
    google: {
      help: "Les photos des albums que d’autres personnes ont partagés avec vous ne sont pas proposées. Enregistrez-les d’abord dans votre bibliothèque Google Photos.",
      privacy:
        "A4 Photos ne reçoit que les photos que vous choisissez dans Google Photos et les conserve sur cet appareil pour vos pages.",
      waiting: "Choisissez vos photos dans Google Photos, puis revenez ici.",
      cancel: "Annuler",
      connected: "Connecté à Google Photos",
      reconnect: "Se reconnecter",
      disconnect: "Se déconnecter",
      nowConnected:
        "Connecté à Google Photos. Appuyez sur «\u00a0Ajouter depuis Google Photos\u00a0» pour choisir vos photos.",
      disconnected: "Déconnecté de Google Photos",
      expired:
        "A4 Photos n’est plus connecté, mais Google conserve son autorisation d’accès. Pour la retirer, reconnectez-vous puis déconnectez-vous, ou retirez-la dans votre compte Google.",
      ignored:
        "1 élément n’est pas une photo et n’a pas été ajouté | {count} éléments ne sont pas des photos et n’ont pas été ajoutés",
      failed:
        "1 photo n’a pas pu être téléchargée | {count} photos n’ont pas pu être téléchargées",
      failedOffline:
        "1 photo n’a pas pu être téléchargée\u00a0: impossible de joindre Google Photos. Vérifiez votre connexion Internet, puis choisissez-la de nouveau. | {count} photos n’ont pas pu être téléchargées\u00a0: impossible de joindre Google Photos. Vérifiez votre connexion Internet, puis choisissez-les de nouveau.",
      failedSignIn:
        "1 photo n’a pas pu être téléchargée\u00a0: A4 Photos n’a plus accès à Google Photos. Reconnectez-vous, puis choisissez-la de nouveau. | {count} photos n’ont pas pu être téléchargées\u00a0: A4 Photos n’a plus accès à Google Photos. Reconnectez-vous, puis choisissez-les de nouveau.",
      timeout: "Aucune photo n’a été choisie à temps. Réessayez.",
      errors: {
        signInCancelled: "La connexion à Google a été annulée.",
        signInRequired:
          "A4 Photos n’a plus accès à Google Photos. Reconnectez-vous pour choisir vos photos.",
        signInFailed: "La connexion à Google a échoué. Réessayez.",
        popupBlocked:
          "Votre navigateur a bloqué la fenêtre Google. Autorisez les fenêtres pop-up et réessayez.",
        noGooglePhotos:
          "Ce compte Google n’a pas de bibliothèque Google Photos.",
        tooManySessions:
          "Google Photos a été ouvert trop de fois. Réessayez dans quelques minutes.",
        network:
          "Impossible de joindre Google Photos. Vérifiez votre connexion Internet, puis réessayez.",
        sessionExpired:
          "Votre choix dans Google Photos a expiré. Appuyez sur «\u00a0Ajouter depuis Google Photos\u00a0» pour recommencer.",
        unknown: "Un problème est survenu avec Google Photos. Réessayez.",
        disconnectFailed:
          "La déconnexion de Google Photos a échoué. Vérifiez votre connexion Internet, puis réessayez."
      }
    },
    hint: {
      docked:
        "Choisissez une photo pour l’ajouter à la page, ou faites-la glisser dessus.",
      dialog: "Choisissez une photo pour l’ajouter à la page."
    },
    empty: "Aucune photo pour l’instant",
    trayFull:
      "Votre liste de photos est pleine ({max} photos). Pour en ajouter d’autres, retirez des photos qui ne sont sur aucune page.",
    emptyHint: "Ajoutez des photos pour composer votre page.",
    tile: {
      place: "Ajouter {name} à la page",
      placeUnnamed: "Ajouter cette photo à la page",
      remove: "Retirer {name}",
      removeUnnamed: "Retirer cette photo",
      used: "Utilisée 1 fois | Utilisée {count} fois"
    },
    import: {
      progress: "Ajout des photos… {done} / {total}",
      stop: "Arrêter",
      added: "1 photo ajoutée | {count} photos ajoutées",
      duplicates: "1 photo déjà présente | {count} photos déjà présentes",
      failed: "1 photo illisible | {count} photos illisibles",
      skipped:
        "Votre liste de photos est pleine ({max} photos)\u00a0: 1 photo non ajoutée | Votre liste de photos est pleine ({max} photos)\u00a0: {count} photos non ajoutées",
      stopped:
        "Ajout arrêté\u00a0: 1 photo non ajoutée | Ajout arrêté\u00a0: {count} photos non ajoutées"
    },
    removed: "Photo retirée",
    errors: {
      picker: "Impossible d’ouvrir le sélecteur de photos."
    }
  }
};

export default messages;
