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
      addPhoto: "Ajouter une photo",
      addText: "Ajouter un texte",
      samplePhoto: "Photo de test",
      undo: "Annuler",
      redo: "Rétablir",
      bringToFront: "Premier plan",
      rotate: "Pivoter de 90°",
      crop: "Recadrer",
      delete: "Supprimer",
      grid: "Grille",
      landscape: "Orientation paysage",
      portrait: "Orientation portrait",
      more: "Plus d'actions",
      prototype: "Prototype"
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
    }
  }
};

export default messages;
