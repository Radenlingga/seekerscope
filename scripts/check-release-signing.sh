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
#     only, which closes the rotation path).
#
# Uses apksigner from $APKSIGNER, PATH, or the Android SDK build
# tools ($ANDROID_HOME / $ANDROID_SDK_ROOT). No APK is published
# unless this gate passes.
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

echo "PASS: $APK is release-signed (not the debug key) with v2 + v3 schemes."
