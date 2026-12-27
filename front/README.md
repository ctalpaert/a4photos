# A4 Photos

Compose A4 pages with photos from Google Photos, then print them or export a PDF.
Quasar (Vue 3, TypeScript) app packaged for Android with Capacitor.
The implementation plan is in [`../docs/PLAN.md`](../docs/PLAN.md).

## Install

```bash
yarn install
```

This also installs the Capacitor dependencies in `src-capacitor/`.

## Run in a browser

```bash
yarn dev
```

Opens on http://localhost:9000. To connect to Google from the browser, put the
"Web application" OAuth client ID in `src/config/google.ts`.

## Run on Android

Prerequisites: JDK 21, Android SDK platform 36, `ANDROID_HOME` and `JAVA_HOME` set.

Installable debug build:

```bash
yarn quasar build -m capacitor -T android --debug
```

```bash
adb install -r dist/capacitor/android/apk/debug/app-debug.apk
```

Live reload (opens Android Studio; device and computer on the same network):

```bash
yarn quasar dev -m capacitor -T android
```

Always build through Quasar: opening `src-capacitor/android` directly in Android
Studio uses whatever web build was synced last.

Always pass `--debug` for now: a release build is unsigned and cannot be installed.

### Google sign-in on Android

The Google Cloud project needs an OAuth client of type "Android" with package
name `io.github.ctalpaert.a4photos` and the SHA-1 of the keystore that signs the installed
build. For debug builds:

```bash
keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android
```

## Checks

```bash
yarn lint:check
```

```bash
yarn typecheck
```
