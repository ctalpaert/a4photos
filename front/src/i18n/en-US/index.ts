export default {
  app: {
    name: "A4 Photos"
  },
  notFound: {
    title: "Page not found",
    home: "Back to the editor"
  },
  editor: {
    toolbar: {
      label: "Editing tools",
      photos: "Photos",
      open: "Open",
      save: "Save",
      exportPdf: "Export as PDF",
      print: "Print",
      addText: "Add text",
      undo: "Undo",
      redo: "Redo",
      bringToFront: "Bring to front",
      rotate: "Rotate 90°",
      crop: "Crop",
      delete: "Delete",
      grid: "Grid",
      landscape: "Landscape orientation",
      portrait: "Portrait orientation",
      more: "More actions"
    },
    pages: {
      label: "Pages",
      previous: "Previous page",
      next: "Next page",
      add: "Add a page",
      delete: "Delete this page",
      status: "Page {current} of {total}"
    },
    zoom: {
      in: "Zoom in",
      out: "Zoom out",
      fit: "Show whole page",
      level: "{percent}%"
    },
    text: {
      defaultText: "Your text",
      fontFamily: "Font",
      fontSize: "Font size",
      decreaseFontSize: "Decrease font size",
      increaseFontSize: "Increase font size",
      color: "Text color",
      alignLeft: "Align left",
      alignCenter: "Align center",
      alignRight: "Align right",
      bold: "Bold",
      italic: "Italic"
    },
    errors: {
      addPhoto: "This photo could not be added."
    },
    dev: {
      prototype: "Prototype"
    }
  },
  photos: {
    title: "Photos",
    close: "Close",
    sources: {
      device: "Add photos",
      sample: "Sample photo"
    },
    hint: {
      docked: "Tap a photo, or drag it onto the page.",
      dialog: "Tap a photo to put it on the page."
    },
    empty: "No photos yet",
    emptyHint: "Add photos to compose your page.",
    tile: {
      place: "Put {name} on the page",
      remove: "Remove {name}",
      used: "Used once | Used {count} times"
    },
    import: {
      progress: "Adding photos… {done} / {total}",
      added: "1 photo added | {count} photos added",
      duplicates: "1 was already there | {count} were already there",
      failed: "1 photo could not be read | {count} photos could not be read",
      skipped:
        "The tray is full ({max} photos): 1 photo was left out | The tray is full ({max} photos): {count} photos were left out"
    },
    removed: "Photo removed",
    errors: {
      picker: "The photo picker could not be opened."
    }
  }
};
