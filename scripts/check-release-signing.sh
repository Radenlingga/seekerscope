#!/usr/bin/env bash
# SeekerScope release gate: verify a built APK before it is published.
#
#   scripts/check-release-signing.sh <path-to-apk>
#
# Fails (exit 1) when:
#   - the signing certificate is the Android DEBUG certificate
#     (this is exactly what shipped as v1.3.6: CN=Android Debug,
#     caught by Accio's APK-level review and confirmed with
#     apksigner --print-certs), or
#   - the APK is not verified under BOTH the v2 and the v3 signature
#     schemes (v3 is required for key rotation; v1.3.6 carried v2
#     only, which closes the rotation path), or
#   - the APK carries no build provenance marker
#     (META-INF/seekerscope-build.txt, finding N54: v1.3.7 and
#     v1.3.8 shipped with AGP's NO_SUPPORTED_VCS_FOUND, so the
#     artifact itself could not say which commit it was built
#     from), or the marker's commit is not a full 40-hex hash, or
#     the marker says the build tree was dirty — a release must be
#     built from a committed tree and be able to prove it.
#
# Uses apksigner from $APKSIGNER, PATH, or the Android SDK build
# tools ($ANDROID_HOME / $ANDROID_SDK_ROOT), and unzip for the
# provenance marker. No APK is published unless this gate passes.
set -euo pipefail

APK="${1:?usage: scripts/check-release-signing.sh <path-to-apk>}"
[ -f "$APK" ] || { echo "FAIL: APK not found: $APK" >&2; exit 1; }

find_apksigner() {
  if [ -n "${APKSIGNER:-}" ] && [ -x "$APKSIGNER" ]; then
    echo "$APKSIGNER"
    return 0
  fi
  if command -v apksigner >/dev/null 2>&1; then
    command -v apksigner
    return 0
  fi
  local sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  if [ -n "$sdk" ]; then
    local candidate
    candidate="$(ls -d "$sdk"/build-tools/*/apksigner 2>/dev/null | sort -V | tail -n 1 || true)"
    if [ -n "$candidate" ] && [ -x "$candidate" ]; then
      echo "$candidate"
      return 0
    fi
  fi
  return 1
}

APKSIGNER_BIN="$(find_apksigner)" || {
  echo "FAIL: apksigner not found (set APKSIGNER or ANDROID_HOME)." >&2
  exit 1
}

CERTS="$("$APKSIGNER_BIN" verify --print-certs "$APK")"
echo "$CERTS"

if echo "$CERTS" | grep -qi 'Android Debug'; then
  echo "FAIL: APK is signed with the Android DEBUG certificate. Refusing this release." >&2
  exit 1
fi

VERBOSE="$("$APKSIGNER_BIN" verify --verbose "$APK")"
echo "$VERBOSE"

if ! echo "$VERBOSE" | grep -q 'v2 scheme.*: true'; then
  echo "FAIL: APK is not verified using APK Signature Scheme v2." >&2
  exit 1
fi
if ! echo "$VERBOSE" | grep -q 'v3 scheme.*: true'; then
  echo "FAIL: APK is not verified using APK Signature Scheme v3 (required for key rotation)." >&2
  exit 1
fi

command -v unzip >/dev/null 2>&1 || {
  echo "FAIL: unzip not found; the build provenance marker cannot be checked." >&2
  exit 1
}

MARKER="$(unzip -p "$APK" META-INF/seekerscope-build.txt 2>/dev/null || true)"
if [ -z "$MARKER" ]; then
  echo "FAIL: APK carries no build provenance marker (META-INF/seekerscope-build.txt). Refusing this release." >&2
  exit 1
fi
echo "$MARKER"

MARKER_COMMIT="$(echo "$MARKER" | grep '^commit=' | head -n 1 | cut -d= -f2 || true)"
if ! echo "$MARKER_COMMIT" | grep -qE '^[0-9a-f]{40}$'; then
  echo "FAIL: provenance marker does not carry a full commit hash (commit=$MARKER_COMMIT). Refusing this release." >&2
  exit 1
fi

if ! echo "$MARKER" | grep -q '^dirty=false$'; then
  echo "FAIL: provenance marker does not prove a clean build tree (a release is built from a committed tree). Refusing this release." >&2
  exit 1
fi

echo "PASS: $APK is release-signed (not the debug key) with v2 + v3 schemes, built from commit $MARKER_COMMIT with a clean tree."
