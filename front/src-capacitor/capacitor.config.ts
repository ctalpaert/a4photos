import { defineCapacitorConfig } from '@quasar/app-vite/capacitor';

export default defineCapacitorConfig({
  appId: 'io.github.a4photos',
  appName: 'A4 Photos',
  plugins: {
    // Routes window.fetch through native HTTP, so the Google Photos image
    // download (Authorization header) is not subject to WebView CORS.
    // Side effect: on Android the CSP connect-src list no longer restricts
    // where scripts can send requests. To revisit before phase 4.
    CapacitorHttp: { enabled: true }
  }
});
