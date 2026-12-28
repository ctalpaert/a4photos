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

Always pass `--debug` here: the release build goes through `yarn release:android`
(see [Release build](#release-build)), which signs it and checks it. Without
`--debug` this command gives a signed APK that went through none of those checks,
and no bundle for Google Play.

### Google sign-in on Android

The Google Cloud project needs an OAuth client of type "Android" with package
name `io.github.ctalpaert.a4photos` and the SHA-1 of the keystore that signs the installed
build. For debug builds:

```bash
keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android
```

## Release build

The version has one source, `package.json`: `"version"` is the Android
`versionName` (MAJOR.MINOR.PATCH) and `"a4photos.versionCode"` the `versionCode`.
Google Play accepts each `versionCode` only once.

### Once: create the upload key

The app uses Play App Signing: Google holds the key that signs what users
install, and every upload is signed with an **upload key** that only you hold.
Neither the key nor its passwords ever go into this repository: they live in
`~/.a4photos`.

Create the key yourself, in a terminal. The command asks for the password and
for your name: nothing secret is typed on a command line, so nothing ends up in
the shell history.

```bash
mkdir -p "$HOME/.a4photos"
```

```bash
keytool -genkeypair -v -keystore "$HOME/.a4photos/upload-keystore.jks" -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

Then create `~/.a4photos/upload-keystore.properties` in a text editor, with the
password you just chose (`keytool` asks for one password only; it protects both
the keystore and the key). Three plain `key=value` lines, each key once; avoid
`\` in the password, and leave no space at the end of a line:

```properties
storeFile=/Users/YOUR_USER_NAME/.a4photos/upload-keystore.jks
storePassword=YOUR_KEYSTORE_PASSWORD
keyAlias=upload
```

Make both files readable by you alone:

```bash
chmod 600 "$HOME/.a4photos/upload-keystore.jks" "$HOME/.a4photos/upload-keystore.properties"
```

Keep **two backups** of the keystore and of its passwords outside this
repository (a password manager and an offline drive, for example). If the upload
key is lost, the app is not: Google still holds the app signing key, and Play
Console support can register a new upload key. But that takes days, during which
no update can be published.

To use a properties file somewhere else, set `A4PHOTOS_KEYSTORE_PROPERTIES` to
its path. Without the file, debug builds work as usual; a release build, and
the Gradle tasks `assemble` and `build` that include one, stop at once, saying
which file is missing.

### Every release

```bash
yarn release:android
```

The script checks the tools and the keystore, refuses a git tree with
uncommitted changes (`--allow-dirty` for a trial build, whose files are named
`...-dirty.aab` and `...-dirty.apk` and must not be uploaded) and a version whose
git tag exists already, runs lint, typecheck and the tests, builds the production
web bundle, builds the signed bundle and APK with Gradle, then checks the result:
package name, version, not debuggable, no source map, no development aid, no
development server, backup off, signed with the upload key. At the end it prints:

- the path and size of `dist/release/a4photos-<versionName>-<versionCode>.aab`
  (the file to upload to Play Console) and of the `.apk` next to it (to try the
  release on a device with `adb install -r`);
- the SHA-1 and SHA-256 fingerprints of the upload certificate. They are public.
  An "Android" OAuth client with that SHA-1 lets the hand-installed APK use
  Google Photos; builds installed from Google Play are signed by Google, and
  need a client with the SHA-1 of the "App signing key certificate" shown in
  Play Console;
- the `git tag` command to run once the build is uploaded; it names the commit
  the build was made from. The script never tags.

Before the next upload, raise the `versionCode` and commit:

```bash
yarn release:android --bump
```

`yarn release:android --check FILE...` runs the checks alone on existing `.apk`
or `.aab` files, and `yarn release:android --help` lists the options.

Never build what you upload from Android Studio's "Generate Signed Bundle": it
packages whatever web build was synced last, possibly a debug one.

## Checks

```bash
yarn lint:check
```

```bash
yarn typecheck
```

## Open-source licences

The About dialog lists the third-party software and fonts that ship in the app,
with their licences. The list is `src/config/third-party-licences.json`, written
by `scripts/licences.ts` from the installed packages. After adding, removing or
updating a dependency:

```bash
yarn licences
```

and commit the file. The tests fail while it is stale, and a release build
fails when a package has code in the bundle without being in the list.

After a change of a Gradle dependency, of Capacitor, of one of its plugins or
of `src-capacitor/android/variables.gradle`, the Android side has to be read
from Gradle again (the tests say so):

```bash
JAVA_HOME="$(/usr/libexec/java_home -v 21)" ANDROID_HOME="$HOME/Library/Android/sdk" yarn licences:android
```

It asks Gradle for the release runtime classpath, reads the notices of the
open-source software inside the artefacts (Google Play services) from the
Gradle cache, and writes `scripts/android-runtime-classpath.txt`,
`scripts/android-embedded-notices.json` and the list. Commit the three files.
