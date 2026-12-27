/**
 * OAuth client ID of type "Web application" from the Google Cloud project.
 * Used only by the browser flow (`quasar dev` in a desktop browser).
 * It is a public identifier, not a secret. On Android no client ID is needed
 * in code: Google matches the app by package name and signing certificate.
 */
export const GOOGLE_WEB_CLIENT_ID =
  "223523236924-90h0ovr61koq7g0sh1ccgp2ahf0kai34.apps.googleusercontent.com";

export const PHOTOS_PICKER_SCOPE =
  "https://www.googleapis.com/auth/photospicker.mediaitems.readonly";
