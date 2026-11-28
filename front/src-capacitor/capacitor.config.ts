import { defineCapacitorConfig } from '@quasar/app-vite/capacitor';

export default defineCapacitorConfig({
  appId: 'io.github.a4photos',
  appName: 'A4 Photos',
  plugins: {
    // Routes window.fetch through native HTTP, so the Google Photos image
    // download (Authorization header) is not subject to WebView CORS.
    // Side effect: on Android the CSP connect-src list no longer restricts
    // where scripts can send requests. To revisit before phase 4.
    CapacitorHttp: { enabled: true },
    SystemBars: {
      // The app has no dark theme: the status and navigation bars lie over
      // its white header and light work area whatever the system theme, so
      // their icons are always the dark ones ("LIGHT" names the background).
      style: 'LIGHT',
      // index.html asks for viewport-fit=cover in the app. Known from the
      // start, the web view is not first laid out between the system bars
      // and then moved under them once the page has loaded.
      initialViewportFitValueHint: 'cover'
    }
  }
});
