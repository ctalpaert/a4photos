import type enUS from "../en-US";

const messages: typeof enUS = {
  app: {
    name: "A4 Photos"
  },
  notFound: {
    title: "Page introuvable",
    home: "Retour à l'éditeur"
  },
  editor: {
    toolbar: {
      label: "Outils d'édition",
      photos: "Photos",
      open: "Ouvrir",
      save: "Enregistrer",
      exportPdf: "Exporter en PDF",
      print: "Imprimer",
      addText: "Ajouter un texte",
      undo: "Annuler",
      redo: "Rétablir",
      bringToFront: "Premier plan",
      rotate: "Pivoter de 90°",
      crop: "Recadrer",
      delete: "Supprimer",
      grid: "Grille",
      landscape: "Orientation paysage",
      portrait: "Orientation portrait",
      more: "Plus d'actions"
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
    errors: {
      addPhoto: "Impossible d'ajouter cette photo."
    },
    dev: {
      prototype: "Prototype"
    }
  },
  photos: {
    title: "Photos",
    close: "Fermer",
    sources: {
      device: "Ajouter des photos",
      sample: "Photo de test"
    },
    hint: {
      docked: "Touchez une photo ou faites-la glisser sur la page.",
      dialog: "Touchez une photo pour la poser sur la page."
    },
    empty: "Aucune photo pour l'instant",
    emptyHint: "Ajoutez des photos pour composer votre page.",
    tile: {
      place: "Poser {name} sur la page",
      remove: "Retirer {name}",
      used: "Utilisée 1 fois | Utilisée {count} fois"
    },
    import: {
      progress: "Ajout des photos… {done} / {total}",
      added: "1 photo ajoutée | {count} photos ajoutées",
      duplicates: "1 déjà présente | {count} déjà présentes",
      failed: "1 photo illisible | {count} photos illisibles",
      skipped:
        "Le bac est plein ({max} photos)\u00a0: 1 photo laissée de côté | Le bac est plein ({max} photos)\u00a0: {count} photos laissées de côté"
    },
    removed: "Photo retirée",
    errors: {
      picker: "Impossible d'ouvrir le sélecteur de photos."
    }
  }
};

export default messages;
