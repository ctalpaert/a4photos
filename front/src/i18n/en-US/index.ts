export default {
  app: {
    name: "A4 Photos"
  },
  common: {
    close: "Close"
  },
  about: {
    title: "About A4 Photos",
    version: "Version {version}",
    description:
      "Lay out your photos on A4 pages, then print them or export a PDF.",
    publisher:
      "Published by Cédric Talpaert, a private individual in Switzerland.",
    privacy:
      "Your photos and documents stay on your device, unless you save, share or print them yourself. The app itself sends nothing about you to the developer.",
    links: {
      label: "Links",
      privacyPolicy: "Privacy Policy",
      website: "Website",
      sourceCode: "Source code",
      external: "{name} (opens outside the app)"
    },
    trademarks:
      "Google Photos, Google Play, Android and Chromebook are trademarks of Google LLC. A4 Photos is not affiliated with or endorsed by Google.",
    licences: {
      title: "Open-source licenses",
      intro:
        "A4 Photos is built with the following software and fonts. Choose one to read its license.",
      loading: "Loading the licenses…",
      failed: "The licenses could not be loaded.",
      retry: "Try again",
      includes: "Includes",
      embedded: "Open-source software inside"
    }
  },
  notFound: {
    title: "Page not found",
    home: "Back to the editor"
  },
  editor: {
    toolbar: {
      label: "Editing tools",
      photos: "Photos",
      new: "New document",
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
      landscape: "Switch to landscape",
      portrait: "Switch to portrait",
      about: "About A4 Photos",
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
      content: "Text",
      label: "Text formatting",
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
    project: {
      untitled: "Untitled document",
      unsavedChanges: "Unsaved changes",
      unsaved: {
        title: "Save your changes?",
        message: "“{name}” has changes that are not saved to a file.",
        save: "Save",
        discard: "Don’t save",
        cancel: "Cancel"
      },
      progress: {
        restoring: "Restoring your work…",
        restoringPhotos: "Restoring your work… {done} / {total}",
        opening: "Opening…",
        openingPhotos: "Opening… {done} / {total}",
        saving: "Saving… {percent}%",
        exportStarting: "Exporting as PDF…",
        printStarting: "Preparing to print…",
        preparingPage: "Preparing page {page} of {total}…",
        cancel: "Cancel"
      },
      opened: "“{name}” is open.",
      saved: "Saved as “{name}”",
      downloaded: "“{name}” was downloaded.",
      exported: "PDF saved as “{name}”",
      printManual: "The PDF is ready to print.",
      printOpen: "Open the PDF",
      restoreDropped:
        "1 photo could not be restored and was removed from your pages. | {count} photos could not be restored and were removed from your pages.",
      restorePartial: "Part of your previous work could not be restored.",
      errors: {
        notAnArchive: "This file is not an A4 Photos document.",
        unsupportedVersion:
          "This document was made with a newer version of A4 Photos. Update the app to open it.",
        invalid: "This document is damaged and cannot be opened.",
        tooLarge: "This document is too large to be opened.",
        missingImage:
          "A photo of this document is missing or cannot be read. The document was not opened.",
        readFailed: "The file could not be read.",
        writeFailed: "The document could not be saved.",
        noSpace: "There is not enough free space to save the document.",
        noSpaceToOpen:
          "There is not enough free space on the device to open this file.",
        restoreFailed: "Your previous work could not be restored.",
        autosave:
          "Your work can no longer be saved automatically on this device. Save it to a file to keep it.",
        autosaveUnread:
          "The work kept on this device could not be read. If you had work in progress, it is not shown, and nothing is saved automatically for now. Save your work to a file to keep it.",
        outputPhoto:
          "A photo on page {page} could not be read. Delete it or add it again, then try again.",
        outputRender:
          "Page {page} could not be prepared. Close other apps and try again.",
        exportNoSpace: "There is not enough free space to export the PDF.",
        exportFailed: "The PDF could not be created.",
        printNoSpace:
          "There is not enough free space on the device to prepare the print.",
        printNoService: "This device has no printing service.",
        printFailed: "Printing could not be started.",
        popupBlocked:
          "Your browser blocked the PDF window. Allow pop-ups and try again.",
        unknown: "Something went wrong. Try again."
      }
    },
    empty: {
      title: "Your page is empty",
      hint: "Add a photo or some text to get started.",
      hintDocked:
        "Add photos from the panel on the left, then choose one or drag it onto the page.",
      action: "Add photos"
    },
    limits: {
      pages: "A document can have up to {max} pages.",
      items:
        "This page is full ({max} items). Delete something or use another page.",
      text: "This text has reached its maximum length ({max} characters)."
    },
    errors: {
      addPhoto: "This photo could not be added."
    }
  },
  photos: {
    title: "Photos",
    close: "Close",
    sources: {
      device: "Add photos",
      google: "Add from Google Photos",
      sample: "Sample photo"
    },
    google: {
      help: "Photos from albums that other people shared with you are not offered. Save them to your Google Photos library first.",
      privacy:
        "A4 Photos only receives the photos you choose in Google Photos and keeps them on this device for your pages.",
      waiting: "Choose your photos in Google Photos, then come back here.",
      cancel: "Cancel",
      connected: "Connected to Google Photos",
      reconnect: "Reconnect",
      disconnect: "Disconnect",
      nowConnected:
        "Connected to Google Photos. Press “Add from Google Photos” to choose your photos.",
      disconnected: "Disconnected from Google Photos",
      expired:
        "A4 Photos is no longer connected, but Google still lists its access. To remove it, connect again and then disconnect, or remove it in your Google account.",
      ignored:
        "1 item is not a photo and was not added | {count} items are not photos and were not added",
      failed:
        "1 photo could not be downloaded | {count} photos could not be downloaded",
      failedOffline:
        "1 photo could not be downloaded: Google Photos could not be reached. Check your internet connection, then choose it again. | {count} photos could not be downloaded: Google Photos could not be reached. Check your internet connection, then choose them again.",
      failedSignIn:
        "1 photo could not be downloaded: A4 Photos no longer has access to Google Photos. Connect again, then choose it again. | {count} photos could not be downloaded: A4 Photos no longer has access to Google Photos. Connect again, then choose them again.",
      timeout: "No photos were chosen in time. Try again.",
      errors: {
        signInCancelled: "The connection to Google was canceled.",
        signInRequired:
          "A4 Photos no longer has access to Google Photos. Connect again to choose your photos.",
        signInFailed: "The connection to Google failed. Try again.",
        popupBlocked:
          "Your browser blocked the Google window. Allow pop-ups and try again.",
        noGooglePhotos: "This Google account has no Google Photos library.",
        tooManySessions:
          "Google Photos was opened too many times. Try again in a few minutes.",
        network:
          "Google Photos could not be reached. Check your internet connection and try again.",
        sessionExpired:
          "Your choice in Google Photos has expired. Press “Add from Google Photos” to start again.",
        unknown: "Something went wrong with Google Photos. Try again.",
        disconnectFailed:
          "Could not disconnect from Google Photos. Check your internet connection and try again."
      }
    },
    hint: {
      docked: "Choose a photo to add it to the page, or drag it there.",
      dialog: "Choose a photo to add it to the page."
    },
    empty: "No photos yet",
    trayFull:
      "Your photo list is full ({max} photos). To add more, remove photos that are on no page.",
    emptyHint: "Add photos to compose your page.",
    tile: {
      place: "Add {name} to the page",
      placeUnnamed: "Add this photo to the page",
      remove: "Remove {name}",
      removeUnnamed: "Remove this photo",
      used: "Used once | Used {count} times"
    },
    import: {
      progress: "Adding photos… {done} / {total}",
      stop: "Stop",
      added: "1 photo added | {count} photos added",
      duplicates:
        "1 photo was already there | {count} photos were already there",
      failed: "1 photo could not be read | {count} photos could not be read",
      skipped:
        "Your photo list is full ({max} photos): 1 photo was not added | Your photo list is full ({max} photos): {count} photos were not added",
      stopped:
        "Stopped: 1 photo was not added | Stopped: {count} photos were not added"
    },
    removed: "Photo removed",
    errors: {
      picker: "The photo picker could not be opened."
    }
  }
};
