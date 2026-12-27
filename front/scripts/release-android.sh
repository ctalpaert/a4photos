#!/usr/bin/env bash
#
# Builds the signed Android release of A4 Photos (an AAB for Google Play and an
# APK to try on a device), then checks the artefacts before anything is
# uploaded. Run it as "yarn release:android"; see "Release build" in README.md.
#
# The upload key and its passwords live outside the repository. This script
# never prints a password and never creates a git tag.

set -euo pipefail

readonly APP_ID="io.github.ctalpaert.a4photos"
# Text that src/config/dev-tools.ts leaves in the web bundle only when the
# development aids (the "Sample photo" button) are on. Keep the two in step.
readonly DEV_TOOLS_MARKER="a4photos:dev-tools-enabled"
readonly DEFAULT_KEYSTORE_PROPERTIES="$HOME/.a4photos/upload-keystore.properties"
readonly README_HINT='See "Release build" in front/README.md.'

FRONT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly FRONT_DIR
readonly ANDROID_DIR="$FRONT_DIR/src-capacitor/android"
readonly RELEASE_DIR="$FRONT_DIR/dist/release"
readonly KEYSTORE_PROPERTIES="${A4PHOTOS_KEYSTORE_PROPERTIES:-$DEFAULT_KEYSTORE_PROPERTIES}"

usage() {
  cat <<EOF
Usage: yarn release:android [options]

Builds the signed release of A4 Photos and checks it:
  1. checks the tools (JDK 21, Android SDK build-tools), the upload keystore,
     the git tree and the git tag of this version;
  2. runs the gates (lint, typecheck, tests);
  3. builds the production web bundle and syncs it into the Android project;
  4. builds the AAB and the APK with Gradle, signed with the upload key;
  5. checks the artefacts (package, version, not debuggable, no development
     leftovers, backup off, signed with the upload key);
  6. copies them to dist/release/ and prints the certificate fingerprints and
     the git tag command to run.

The version comes from package.json: "version" is the versionName and
"a4photos.versionCode" the versionCode. Google Play accepts each versionCode
only once: raise it before every upload (--bump).

Options:
  --bump            Add 1 to "a4photos.versionCode" in package.json, then stop.
  --allow-dirty     Build even when git has uncommitted changes: a trial build,
                    named ...-dirty.aab/.apk, that must not be uploaded.
  --allow-existing  Build even when the git tag of this version exists already.
  --check FILE...   Build nothing: run the artefact checks on the given .apk
                    and .aab files.
  -h, --help        Show this help.

Environment:
  A4PHOTOS_KEYSTORE_PROPERTIES  Path of the upload keystore properties file
                                (default: $DEFAULT_KEYSTORE_PROPERTIES).
  JAVA_HOME                     A JDK 21 (default: the one macOS finds).
  ANDROID_HOME                  The Android SDK (default: ~/Library/Android/sdk).
EOF
}

step() { printf '\n==> %s\n' "$*"; }
info() { printf '    %s\n' "$*"; }
die() {
  printf '\nERROR: %s\n' "$*" >&2
  exit 1
}

# ---------------------------------------------------------------------------
# Options
# ---------------------------------------------------------------------------

ALLOW_DIRTY=false
ALLOW_EXISTING=false
BUMP=false
CHECK_ONLY=false
CHECK_FILES=()

while [ $# -gt 0 ]; do
  case "$1" in
    --allow-dirty) ALLOW_DIRTY=true ;;
    --allow-existing) ALLOW_EXISTING=true ;;
    --bump) BUMP=true ;;
    --check)
      CHECK_ONLY=true
      shift
      while [ $# -gt 0 ]; do
        # The script works from front/: keep a relative path pointing at the
        # caller's file.
        case "$1" in
          /*) CHECK_FILES+=("$1") ;;
          *) CHECK_FILES+=("$PWD/$1") ;;
        esac
        shift
      done
      [ ${#CHECK_FILES[@]} -gt 0 ] || die "--check needs at least one .apk or .aab file."
      break
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      die "unknown option: $1"
      ;;
  esac
  shift
done

cd "$FRONT_DIR"

# ---------------------------------------------------------------------------
# Version (package.json is the single source)
# ---------------------------------------------------------------------------

command -v node >/dev/null 2>&1 || die "node not found in PATH."

read_version() {
  local field="$1"
  node -e '
    const pkg = JSON.parse(require("fs").readFileSync("package.json", "utf8"));
    const name = pkg.version;
    const code = pkg.a4photos && pkg.a4photos.versionCode;
    if (typeof name !== "string" || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(name)) {
      console.error(`"version" in package.json must be MAJOR.MINOR.PATCH, found: ${name}`);
      process.exit(1);
    }
    if (!Number.isInteger(code) || code < 1 || code > 2100000000) {
      console.error(`"a4photos.versionCode" in package.json must be a positive integer, found: ${code}`);
      process.exit(1);
    }
    console.log(process.argv[1] === "name" ? name : code);
  ' "$field"
}

VERSION_NAME="$(read_version name)" || die "package.json has no usable version."
VERSION_CODE="$(read_version code)" || die "package.json has no usable version."

if $BUMP; then
  node -e '
    const fs = require("fs");
    const text = fs.readFileSync("package.json", "utf8");
    const pattern = /("versionCode"\s*:\s*)(\d+)/;
    if ((text.match(new RegExp(pattern, "g")) || []).length !== 1) {
      console.error("expected exactly one \"versionCode\" in package.json");
      process.exit(1);
    }
    fs.writeFileSync("package.json", text.replace(pattern, (_, key, code) => key + (Number(code) + 1)));
  ' || die "could not bump the versionCode."
  NEW_CODE="$(read_version code)"
  echo "versionCode: $VERSION_CODE -> $NEW_CODE (versionName stays $VERSION_NAME)."
  echo "To change the versionName, edit \"version\" in $FRONT_DIR/package.json (MAJOR.MINOR.PATCH)."
  echo "Commit package.json, then run: yarn release:android"
  exit 0
fi

readonly TAG="v$VERSION_NAME-$VERSION_CODE"

# ---------------------------------------------------------------------------
# Tools
# ---------------------------------------------------------------------------

step "Checking the tools"

for tool in git yarn unzip zip shasum; do
  command -v "$tool" >/dev/null 2>&1 || die "$tool not found in PATH."
done

if [ -z "${JAVA_HOME:-}" ]; then
  JAVA_HOME="$(/usr/libexec/java_home -v 21 2>/dev/null)" ||
    die "no JDK 21 found. Install one (for example Temurin 21) or set JAVA_HOME."
fi
export JAVA_HOME
[ -x "$JAVA_HOME/bin/java" ] || die "JAVA_HOME ($JAVA_HOME) has no bin/java."
# Not only the first line: JAVA_TOOL_OPTIONS adds a "Picked up ..." line above.
JAVA_VERSION="$("$JAVA_HOME/bin/java" -version 2>&1 | sed -n -E 's/.*version "([0-9]+).*/\1/p' | head -n 1)"
[ "$JAVA_VERSION" = "21" ] ||
  die "JAVA_HOME ($JAVA_HOME) is JDK ${JAVA_VERSION:-unknown}; this project builds with JDK 21."
readonly KEYTOOL="$JAVA_HOME/bin/keytool"
readonly JARSIGNER="$JAVA_HOME/bin/jarsigner"
[ -x "$KEYTOOL" ] && [ -x "$JARSIGNER" ] || die "keytool or jarsigner missing in $JAVA_HOME/bin."
# Their output is read below: keep it in English whatever the system language.
readonly JAVA_ENGLISH="-J-Duser.language=en"
info "JDK 21: $JAVA_HOME"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
[ -d "$ANDROID_HOME/build-tools" ] ||
  die "no Android SDK build-tools in $ANDROID_HOME. Install them with Android Studio (SDK Manager) or set ANDROID_HOME."

BUILD_TOOLS=""
for dir in $(ls -1 "$ANDROID_HOME/build-tools" | sort -t. -k1,1nr -k2,2nr -k3,3nr); do
  candidate="$ANDROID_HOME/build-tools/$dir"
  if [ -x "$candidate/apksigner" ] && [ -x "$candidate/aapt2" ] && [ -x "$candidate/zipalign" ]; then
    BUILD_TOOLS="$candidate"
    break
  fi
done
[ -n "$BUILD_TOOLS" ] ||
  die "no build-tools version in $ANDROID_HOME/build-tools has apksigner, aapt2 and zipalign."
readonly BUILD_TOOLS
info "Android build-tools: $BUILD_TOOLS"

# ---------------------------------------------------------------------------
# Upload keystore (no secret is ever printed)
# ---------------------------------------------------------------------------

# The value of one key of the properties file, as plain "key=value" text.
keystore_property() {
  sed -n -E "s/^[[:space:]]*$1[[:space:]]*[=:][[:space:]]*//p" "$KEYSTORE_PROPERTIES" | head -n 1 | tr -d '\r'
}

# "ab12..." or "AB:12:..." -> "AB:12:..."
fingerprint() {
  printf '%s' "$1" | tr -d ': \t\r\n' | tr '[:lower:]' '[:upper:]' | sed -E 's/../&:/g; s/:$//'
}

UPLOAD_SHA1=""
UPLOAD_SHA256=""

read_upload_certificate() {
  step "Checking the upload keystore"

  # The passwords pass through shell variables in this function: keep them out
  # of the trace when the script is run with "bash -x".
  local xtrace_was_on=false
  case $- in
    *x*)
      xtrace_was_on=true
      set +x
      ;;
  esac

  [ -f "$KEYSTORE_PROPERTIES" ] ||
    die "the upload keystore properties file $KEYSTORE_PROPERTIES is missing. $README_HINT"

  # Gradle reads this file as Java properties, this script as plain text. One
  # "key=value" line per key is the form both read the same way.
  local key count
  for key in storeFile storePassword keyAlias keyPassword; do
    count="$(grep -c -E "^[[:space:]]*$key[[:space:]]*[=:]" "$KEYSTORE_PROPERTIES" || true)"
    case "$key:$count" in
      *:1 | keyPassword:0) ;;
      *:0) die "$KEYSTORE_PROPERTIES has no line \"$key=...\". $README_HINT" ;;
      *) die "$KEYSTORE_PROPERTIES has $count lines for $key; it must have one. $README_HINT" ;;
    esac
  done
  for key in storeFile storePassword keyAlias; do
    [ -n "$(keystore_property "$key")" ] ||
      die "$KEYSTORE_PROPERTIES has no value for $key. $README_HINT"
  done

  local store_file key_alias
  store_file="$(keystore_property storeFile | sed -E 's/[[:space:]]+$//')"
  key_alias="$(keystore_property keyAlias | sed -E 's/[[:space:]]+$//')"
  case "$store_file" in
    /*) ;;
    *) die "storeFile in $KEYSTORE_PROPERTIES must be an absolute path." ;;
  esac
  [ -f "$store_file" ] ||
    die "the upload keystore $store_file named by $KEYSTORE_PROPERTIES does not exist. $README_HINT"

  local file mode
  for file in "$KEYSTORE_PROPERTIES" "$store_file"; do
    mode="$(/usr/bin/stat -f '%Lp' "$file")"
    case "$mode" in
      *00) ;;
      *) info "WARNING: $file is readable by other users (mode $mode); run: chmod 600 \"$file\"" ;;
    esac
  done

  # keyPassword is optional: without it the key has the password of the
  # keystore, as in app/build.gradle.
  local store_password key_password
  store_password="$(keystore_property storePassword)"
  key_password="$(keystore_property keyPassword)"
  [ -n "$key_password" ] || key_password="$store_password"

  # A password goes to keytool and jarsigner through the environment of that
  # one process: never on a command line, never on the screen.
  local listing
  listing="$(A4PHOTOS_STORE_PASSWORD="$store_password" \
    "$KEYTOOL" "$JAVA_ENGLISH" -list -v -keystore "$store_file" -alias "$key_alias" \
    -storepass:env A4PHOTOS_STORE_PASSWORD 2>/dev/null)" ||
    die "keytool could not read the alias \"$key_alias\" of $store_file: check storePassword and keyAlias in $KEYSTORE_PROPERTIES."

  UPLOAD_SHA1="$(fingerprint "$(sed -n -E 's/^[[:space:]]*SHA1:[[:space:]]*//p' <<<"$listing" | head -n 1)")"
  UPLOAD_SHA256="$(fingerprint "$(sed -n -E 's/^[[:space:]]*SHA256:[[:space:]]*//p' <<<"$listing" | head -n 1)")"
  [ -n "$UPLOAD_SHA1" ] && [ -n "$UPLOAD_SHA256" ] ||
    die "could not read the certificate fingerprints of the alias \"$key_alias\" in $store_file."

  if grep -q 'CN=Android Debug' <<<"$listing"; then
    die "the keystore $store_file holds the Android debug certificate, not an upload key."
  fi

  # A PKCS12 keystore (what keytool creates) has one password for the keystore
  # and the key. Gradle would fail at the very end with an obscure message.
  local store_type
  store_type="$(A4PHOTOS_STORE_PASSWORD="$store_password" \
    "$KEYTOOL" "$JAVA_ENGLISH" -list -keystore "$store_file" \
    -storepass:env A4PHOTOS_STORE_PASSWORD 2>/dev/null |
    sed -n -E 's/^Keystore type:[[:space:]]*//p' | head -n 1)" || store_type=""
  case "$store_type" in
    PKCS12 | pkcs12)
      [ "$key_password" = "$store_password" ] ||
        die "keyPassword in $KEYSTORE_PROPERTIES differs from storePassword, but this keystore has one password for both: remove the keyPassword line. $README_HINT"
      ;;
  esac

  # Proof that the key can sign, now and not at the end of the Gradle build:
  # sign a scrap archive that is thrown away at once.
  local probe
  probe="$(mktemp -d)"
  (cd "$probe" && echo probe >probe.txt && zip -q probe.zip probe.txt)
  if ! A4PHOTOS_STORE_PASSWORD="$store_password" A4PHOTOS_KEY_PASSWORD="$key_password" \
    "$JARSIGNER" "$JAVA_ENGLISH" -keystore "$store_file" \
    -storepass:env A4PHOTOS_STORE_PASSWORD -keypass:env A4PHOTOS_KEY_PASSWORD \
    -signedjar "$probe/signed.jar" "$probe/probe.zip" "$key_alias" >/dev/null 2>&1; then
    rm -rf "$probe"
    die "the key \"$key_alias\" of $store_file cannot sign: check keyPassword in $KEYSTORE_PROPERTIES (leave the line out when the key has the password of the keystore), and that the alias is a key, not a certificate alone. $README_HINT"
  fi
  rm -rf "$probe"

  info "Properties: $KEYSTORE_PROPERTIES"
  info "Keystore:   $store_file (alias $key_alias)"

  if $xtrace_was_on; then set -x; fi
}

# ---------------------------------------------------------------------------
# Guards on the artefacts. Each one that fails is listed; any failure is fatal.
# ---------------------------------------------------------------------------

GUARD_FAILURES=0
WORK_DIR=""
cleanup() { [ -z "$WORK_DIR" ] || rm -rf "$WORK_DIR"; }
trap cleanup EXIT

guard_ok() { printf '    ok    %s\n' "$*"; }
guard_fail() {
  printf '    FAIL  %s\n' "$*"
  GUARD_FAILURES=$((GUARD_FAILURES + 1))
}

# What the manifest and the web assets must be, for an APK or an AAB.
#   $1: label ("APK" or "AAB")
#   $2: an APK that aapt2 can read (for an AAB: its manifest and resources)
#   $3: directory with the extracted "assets" folder of the artefact
check_content() {
  local label="$1" readable_apk="$2" assets="$3"
  local badging manifest value

  if ! badging="$("$BUILD_TOOLS/aapt2" dump badging "$readable_apk" 2>/dev/null)" ||
    ! manifest="$("$BUILD_TOOLS/aapt2" dump xmltree --file AndroidManifest.xml "$readable_apk" 2>/dev/null)"; then
    guard_fail "$label: aapt2 could not read the manifest"
    return
  fi

  value="$(sed -n -E "s/^package: name='([^']*)'.*/\1/p" <<<"$badging")"
  if [ "$value" = "$APP_ID" ]; then
    guard_ok "$label: package is $APP_ID"
  else
    guard_fail "$label: package is \"$value\", expected $APP_ID"
  fi

  value="$(sed -n -E "s/^package: .* versionCode='([^']*)'.*/\1/p" <<<"$badging")"
  if [ "$value" = "$VERSION_CODE" ]; then
    guard_ok "$label: versionCode is $VERSION_CODE"
  else
    guard_fail "$label: versionCode is \"$value\", package.json says $VERSION_CODE"
  fi

  value="$(sed -n -E "s/^package: .* versionName='([^']*)'.*/\1/p" <<<"$badging")"
  if [ "$value" = "$VERSION_NAME" ]; then
    guard_ok "$label: versionName is $VERSION_NAME"
  else
    guard_fail "$label: versionName is \"$value\", package.json says $VERSION_NAME"
  fi

  # Here-strings, not "printf | grep -q": with pipefail, grep leaving at the
  # first match of a long text would turn a match into a failure.
  if grep -q -E 'android:debuggable\([^)]*\)=true' <<<"$manifest" ||
    grep -q '^application-debuggable' <<<"$badging"; then
    guard_fail "$label: the app is debuggable"
  else
    guard_ok "$label: not debuggable"
  fi

  if grep -q -E 'android:allowBackup\([^)]*\)=false' <<<"$manifest"; then
    guard_ok "$label: allowBackup is false"
  else
    guard_fail "$label: allowBackup is not false"
  fi

  local web="$assets/public"
  if [ -f "$web/index.html" ] && [ -n "$(find "$web/assets" -name '*.js' 2>/dev/null | head -n 1)" ]; then
    guard_ok "$label: the web bundle is there"
  else
    guard_fail "$label: no web bundle (assets/public/index.html and its scripts)"
    return
  fi

  value="$(find "$web" -name '*.map' | wc -l | tr -d ' ')"
  if [ "$value" = "0" ]; then
    guard_ok "$label: no source map in the web assets"
  else
    guard_fail "$label: $value source map(s) in the web assets (debug web build?)"
  fi

  if grep -r -q -F "$DEV_TOOLS_MARKER" "$web"; then
    guard_fail "$label: the web bundle has the development aids (\"Sample photo\" button) switched on"
  else
    guard_ok "$label: development aids (\"Sample photo\" button) are off"
  fi

  if grep -r -q -E '/@vite/client|https?://(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.[0-9]+\.[0-9]+|10\.[0-9]+\.[0-9]+\.[0-9]+)(:[0-9]+)?' "$web"; then
    guard_fail "$label: the web bundle refers to a development server"
  else
    guard_ok "$label: no development server address in the web bundle"
  fi

  local config="$assets/capacitor.config.json"
  if [ ! -f "$config" ]; then
    guard_fail "$label: assets/capacitor.config.json is missing"
    return
  fi
  if value="$(node -e '
      const config = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      const problems = [];
      if (config.server && config.server.url) problems.push("it has a server.url (live reload)");
      if (config.server && config.server.cleartext) problems.push("it allows cleartext traffic");
      if (config.loggingBehavior !== "none") problems.push(`loggingBehavior is ${JSON.stringify(config.loggingBehavior)}, not "none"`);
      if (problems.length > 0) { console.log(problems.join("; ")); process.exit(1); }
    ' "$config" 2>&1)"; then
    guard_ok "$label: capacitor.config.json has no server.url and loggingBehavior \"none\""
  else
    guard_fail "$label: capacitor.config.json: $value"
  fi
}

# The signer of an artefact must be the upload certificate, and never the
# Android debug one.
#   $1: label, $2: SHA-256 fingerprint of the signer, $3: its subject
check_signer() {
  local label="$1" sha256="$2" subject="$3"

  if grep -q 'CN=Android Debug' <<<"$subject"; then
    guard_fail "$label: signed with the Android debug certificate"
  else
    guard_ok "$label: not signed with the Android debug certificate"
  fi

  if [ -n "$sha256" ] && [ "$sha256" = "$UPLOAD_SHA256" ]; then
    guard_ok "$label: signed with the upload certificate"
  else
    guard_fail "$label: signed with ${sha256:-an unknown certificate}, not with the upload certificate ($UPLOAD_SHA256)"
  fi
}

check_apk() {
  local apk="$1"
  step "Checking the APK: $apk"
  if [ ! -s "$apk" ]; then
    guard_fail "APK: $apk does not exist"
    return
  fi
  guard_ok "APK: exists"

  local dir="$WORK_DIR/apk-$GUARD_FAILURES-$RANDOM"
  mkdir -p "$dir"
  unzip -q -o "$apk" 'assets/*' -d "$dir" 2>/dev/null || true
  check_content "APK" "$apk" "$dir/assets"

  if "$BUILD_TOOLS/zipalign" -c 4 "$apk" >/dev/null 2>&1; then
    guard_ok "APK: zip-aligned"
  else
    guard_fail "APK: not zip-aligned"
  fi

  local certs
  if ! certs="$("$BUILD_TOOLS/apksigner" verify --print-certs "$apk" 2>/dev/null)"; then
    guard_fail "APK: apksigner does not verify the signature (unsigned or modified?)"
    return
  fi
  if [ "$(grep -c 'certificate SHA-256 digest:' <<<"$certs")" != "1" ]; then
    guard_fail "APK: expected exactly one signer"
    return
  fi
  check_signer "APK" \
    "$(fingerprint "$(sed -n -E 's/^Signer #1 certificate SHA-256 digest: //p' <<<"$certs")")" \
    "$(sed -n -E 's/^Signer #1 certificate DN: //p' <<<"$certs")"
}

check_aab() {
  local aab="$1"
  step "Checking the AAB: $aab"
  if [ ! -s "$aab" ]; then
    guard_fail "AAB: $aab does not exist"
    return
  fi
  guard_ok "AAB: exists"

  local dir="$WORK_DIR/aab-$GUARD_FAILURES-$RANDOM"
  mkdir -p "$dir"
  unzip -q -o "$aab" 'base/assets/*' base/manifest/AndroidManifest.xml base/resources.pb -d "$dir" 2>/dev/null || true
  if [ ! -f "$dir/base/manifest/AndroidManifest.xml" ] || [ ! -f "$dir/base/resources.pb" ]; then
    guard_fail "AAB: no base module (not an Android App Bundle?)"
    return
  fi
  # aapt2 reads the manifest of a bundle once it is laid out like an APK.
  (cd "$dir/base" && cp manifest/AndroidManifest.xml . && zip -q ../manifest.apk AndroidManifest.xml resources.pb)
  check_content "AAB" "$dir/manifest.apk" "$dir/base/assets"

  # jarsigner says "jar verified" even when entries were added after signing:
  # it only adds a warning, which is refused here.
  local verdict
  verdict="$("$JARSIGNER" "$JAVA_ENGLISH" -verify "$aab" 2>&1)" || true
  case "$verdict" in
    *"jar verified"*) ;;
    *)
      guard_fail "AAB: jarsigner does not verify the signature (unsigned or modified?)"
      return
      ;;
  esac
  case "$verdict" in
    *"unsigned entries"*)
      guard_fail "AAB: it has entries that are not signed (added after signing?)"
      return
      ;;
  esac
  guard_ok "AAB: signature verified by jarsigner, every entry signed"

  local certs
  certs="$("$KEYTOOL" "$JAVA_ENGLISH" -printcert -jarfile "$aab" 2>/dev/null)" || certs=""
  if [ "$(grep -c '^Signer #' <<<"$certs")" != "1" ]; then
    guard_fail "AAB: expected exactly one signer"
    return
  fi
  check_signer "AAB" \
    "$(fingerprint "$(sed -n -E 's/^[[:space:]]*SHA256:[[:space:]]*//p' <<<"$certs" | head -n 1)")" \
    "$(sed -n -E 's/^Owner: //p' <<<"$certs" | head -n 1)"
}

finish_guards() {
  if [ "$GUARD_FAILURES" -gt 0 ]; then
    die "$GUARD_FAILURES check(s) failed: these artefacts must not be uploaded."
  fi
}

# ---------------------------------------------------------------------------
# --check: the guards alone, on files given by hand
# ---------------------------------------------------------------------------

if $CHECK_ONLY; then
  read_upload_certificate
  WORK_DIR="$(mktemp -d)"
  info "Expected: $APP_ID $VERSION_NAME ($VERSION_CODE), from package.json"
  for file in "${CHECK_FILES[@]}"; do
    case "$file" in
      *.apk) check_apk "$file" ;;
      *.aab) check_aab "$file" ;;
      *) die "--check takes .apk and .aab files, not: $file" ;;
    esac
  done
  finish_guards
  step "All checks passed."
  exit 0
fi

# ---------------------------------------------------------------------------
# The release
# ---------------------------------------------------------------------------

read_upload_certificate

step "Checking git"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "$FRONT_DIR is not in a git repository."
DIRTY=false
if [ -n "$(git status --porcelain)" ]; then
  DIRTY=true
  if $ALLOW_DIRTY; then
    info "WARNING: uncommitted changes (--allow-dirty): a trial build, do not upload it."
  else
    git status --short | sed 's/^/    /' >&2
    die "git has uncommitted changes: an uploaded build must be reproducible from a commit. Commit them, or pass --allow-dirty for a trial build."
  fi
else
  info "The git tree is clean."
fi
TAG_EXISTS=false
if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null; then
  TAG_EXISTS=true
  if $ALLOW_EXISTING; then
    info "WARNING: the tag $TAG exists already (--allow-existing)."
  else
    die "the git tag $TAG exists already: versionCode $VERSION_CODE was released, and Google Play accepts a versionCode only once. Run \"yarn release:android --bump\", commit, and start again (or pass --allow-existing to rebuild it)."
  fi
else
  info "No tag $TAG yet."
fi
info "Version: $VERSION_NAME (versionCode $VERSION_CODE)"
BUILD_COMMIT="$(git rev-parse HEAD)"
readonly BUILD_COMMIT

# A trial build never gets the name of the file to upload, and nothing an
# earlier run left for this version stays behind if this run stops early.
readonly ARTEFACT_BASE="$RELEASE_DIR/a4photos-$VERSION_NAME-$VERSION_CODE"
if $DIRTY; then
  readonly FINAL_AAB="$ARTEFACT_BASE-dirty.aab"
  readonly FINAL_APK="$ARTEFACT_BASE-dirty.apk"
else
  readonly FINAL_AAB="$ARTEFACT_BASE.aab"
  readonly FINAL_APK="$ARTEFACT_BASE.apk"
fi
for file in "$ARTEFACT_BASE.aab" "$ARTEFACT_BASE.apk" "$ARTEFACT_BASE-dirty.aab" "$ARTEFACT_BASE-dirty.apk"; do
  if [ -e "$file" ]; then
    rm -f "$file"
    info "Removed the artefact of an earlier run: $file"
  fi
done

step "Running the gates (lint, typecheck, tests)"
yarn -s lint:check || die "lint failed."
yarn -s typecheck || die "typecheck failed."
yarn -s test || die "tests failed."

# No --debug: this is the production web build (minified, no source map, no
# development aids). --skip-pkg stops Quasar after "capacitor sync", which
# copies the bundle (src-capacitor/www) into the Android project; Gradle is
# run below, for the bundle and the APK at once.
step "Building the production web bundle and syncing Capacitor"
yarn -s quasar build -m capacitor -T android --skip-pkg || die "the web build failed."

step "Building the signed AAB and APK with Gradle"
readonly OUTPUTS="$ANDROID_DIR/app/build/outputs"
rm -rf "$OUTPUTS/bundle/release" "$OUTPUTS/apk/release"
(
  cd "$ANDROID_DIR"
  A4PHOTOS_KEYSTORE_PROPERTIES="$KEYSTORE_PROPERTIES" ./gradlew bundleRelease assembleRelease
) || die "the Gradle build failed."

readonly BUILT_AAB="$OUTPUTS/bundle/release/app-release.aab"
readonly BUILT_APK="$OUTPUTS/apk/release/app-release.apk"

WORK_DIR="$(mktemp -d)"
check_aab "$BUILT_AAB"
check_apk "$BUILT_APK"
finish_guards

step "Copying the artefacts"
mkdir -p "$RELEASE_DIR"
cp "$BUILT_AAB" "$FINAL_AAB"
cp "$BUILT_APK" "$FINAL_APK"

size_of() { printf '%s bytes (%s)' "$(/usr/bin/stat -f '%z' "$1")" "$(du -h "$1" | cut -f1 | tr -d ' ')"; }

if $DIRTY; then
  AAB_TITLE="TRIAL bundle, built with uncommitted changes (--allow-dirty). Do NOT upload it:"
else
  AAB_TITLE="For Google Play (upload this one):"
fi

cat <<EOF

==> Release $VERSION_NAME (versionCode $VERSION_CODE) is ready

    $AAB_TITLE
      $FINAL_AAB
      $(size_of "$FINAL_AAB")
      SHA-256 of the file: $(shasum -a 256 "$FINAL_AAB" | cut -d' ' -f1)

    To try on a device (adb install -r):
      $FINAL_APK
      $(size_of "$FINAL_APK")

    Upload certificate (public information). An "Android" OAuth client in Google
    Cloud with this SHA-1 lets the APK above, installed by hand, use Google
    Photos. Builds installed from Google Play are signed by Google instead: their
    SHA-1 is the "App signing key certificate" in Play Console (App integrity).
      SHA-1:   $UPLOAD_SHA1
      SHA-256: $UPLOAD_SHA256

EOF

if $DIRTY; then
  cat <<EOF
    This was a trial build: commit, then run "yarn release:android" again to
    get the bundle to upload and the git tag command.
EOF
elif $TAG_EXISTS; then
  cat <<EOF
    The tag $TAG exists already (--allow-existing): Google Play refuses this
    bundle if versionCode $VERSION_CODE was uploaded before.
EOF
else
  cat <<EOF
    Once this build is uploaded to Google Play, tag the commit it was built from:
      git tag -a $TAG -m "A4 Photos $VERSION_NAME ($VERSION_CODE)" $BUILD_COMMIT && git push origin $TAG

    Keep the AAB outside the repository, and run "yarn release:android --bump"
    before the next upload.
EOF
fi
