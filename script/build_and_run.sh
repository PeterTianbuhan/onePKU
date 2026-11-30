#!/usr/bin/env bash
set -euo pipefail

# One local installation; build products are never the daily launch target.
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
MODE="${1:---verify}"
case "$MODE" in run|--verify|--build-only|--install-only) ;; *) echo "usage: $0 [run|--verify|--build-only|--install-only]" >&2; exit 2;; esac
[[ "$(uname -s)" == Darwin ]] || { echo "This installer is for macOS." >&2; exit 1; }
APP_SOURCE="$ROOT_DIR/target/release/bundle/macos/OnePKU.app"
APP_DEST="$HOME/Applications/OnePKU.app"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
SIGNING_NAME="OnePKU Local Signing"

# Ad-hoc signatures are pinned to each build's hash, so Keychain treated every
# new build as a stranger and asked for the password again. A fixed self-signed
# identity in the login keychain keeps the app's identity stable across builds.
signing_identity() {
  local hash
  hash="$(security find-certificate -c "$SIGNING_NAME" -Z 2>/dev/null | awk '/SHA-1/{print $NF; exit}')"
  if [[ -z "$hash" ]]; then
    local dir pass
    dir="$(mktemp -d)"
    pass="$(openssl rand -hex 16)"
    printf '[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=%s\n[ext]\nbasicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n' "$SIGNING_NAME" >"$dir/cfg"
    openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -keyout "$dir/key.pem" -out "$dir/cert.pem" -config "$dir/cfg" 2>/dev/null
    openssl pkcs12 -export -legacy -inkey "$dir/key.pem" -in "$dir/cert.pem" -out "$dir/id.p12" -passout "pass:$pass" 2>/dev/null
    security import "$dir/id.p12" -k "$HOME/Library/Keychains/login.keychain-db" -P "$pass" -T /usr/bin/codesign >/dev/null
    rm -rf "$dir"
    hash="$(security find-certificate -c "$SIGNING_NAME" -Z | awk '/SHA-1/{print $NF; exit}')"
  fi
  echo "$hash"
}

if [[ "$MODE" != --install-only ]]; then
  [[ -d node_modules ]] || npm ci
  npm run tauri -- build --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}'
  # Record the exact local source without publishing a GitHub release.
  python3 - "$APP_SOURCE" <<'PY'
import datetime, json, pathlib, subprocess, sys
out = pathlib.Path(sys.argv[1]) / 'Contents/Resources/onepku-build.json'
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps({
    'commit': subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip(),
    'dirty': bool(subprocess.check_output(['git', 'status', '--porcelain'])),
    'builtAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'distribution': 'local',
}, indent=2) + '\n')
PY
  codesign --force --deep --sign "$(signing_identity)" "$APP_SOURCE"
fi
codesign --verify --deep --strict "$APP_SOURCE"
[[ "$MODE" == --build-only ]] && exit 0

if pgrep -x onepku >/dev/null; then
  osascript -e 'tell application id "me.petertian.onepku" to quit'
  for _ in {1..20}; do pgrep -x onepku >/dev/null || break; sleep 0.25; done
  if pgrep -x onepku >/dev/null; then
    echo "OnePKU is still running; finish saving and close it before installing." >&2
    exit 1
  fi
fi
mkdir -p "$HOME/Applications"
STAGE="$(mktemp -d "$HOME/Applications/.onepku-install.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
ditto "$APP_SOURCE" "$STAGE/OnePKU.app"
codesign --verify --deep --strict "$STAGE/OnePKU.app"
if [[ -d "$APP_DEST" ]]; then
  mv "$APP_DEST" "$STAGE/previous.app"
fi
if ! mv "$STAGE/OnePKU.app" "$APP_DEST"; then
  [[ ! -d "$STAGE/previous.app" ]] || mv "$STAGE/previous.app" "$APP_DEST"
  exit 1
fi
"$LSREGISTER" -u "$APP_SOURCE" || true
"$LSREGISTER" -f "$APP_DEST"
# Keep only the installed app; build products are reproducible.
cmp "$APP_SOURCE/Contents/MacOS/onepku" "$APP_DEST/Contents/MacOS/onepku"
rm -rf "$APP_SOURCE"
open "$APP_DEST"
if [[ "$MODE" == --verify || "$MODE" == --install-only ]]; then
  sleep 2
  pgrep -x onepku >/dev/null
fi
echo "Installed and opened: $APP_DEST"
