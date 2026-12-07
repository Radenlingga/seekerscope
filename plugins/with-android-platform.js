// SeekerScope Android platform hardening (versioned config plugin).
//
// Three findings from the APK-level review of v1.3.6, all invisible
// from source review because the generated android/ folder is
// gitignored and carried template defaults:
//
//   1. allowBackup="true" with no data extraction rules — the MMKV
//      stores (which hold, among other things, the CoinGecko proxy
//      access token added in v1.3.7) were inside Auto Backup scope.
//      Fixed by turning Auto Backup off AND shipping extraction
//      rules that exclude the MMKV directory, so the exclusion
//      survives even if backup is ever re-enabled.
//   2. No networkSecurityConfig — on targetSdk 36 the platform
//      blocks cleartext, which silently broke the documented LAN
//      proxy path. The first fix permitted cleartext globally,
//      which Accio's verification round flagged as finding N1 (the
//      base-URL validator was left as the only guard); the config
//      now defaults cleartext OFF with a localhost-only
//      domain-config, and an app-layer guard
//      (core/util/cleartext-guard.ts) enforces the private-only
//      http rule over every fetch as the second layer. See the
//      long note in NETWORK_SECURITY_CONFIG below for the honest
//      bounds of both layers.
//   3. The release APK was a universal 4-ABI build (~150 MB,
//      including x86/x86_64 emulator libraries). The release now
//      ships arm64-v8a only — the Seeker phone is arm64. Two
//      settings have to agree before that is true, and the first
//      version of this plugin only set one of them: the injected
//      ndk abiFilters line in app/build.gradle does NOT decide the
//      shipped ABIs on its own, because the generated
//      gradle.properties carries reactNativeArchitectures with all
//      four ABIs and that property is what the React Native Gradle
//      plugin builds by. Finding N50 (Accio's APK-level audit of
//      v1.3.8, re-verified against the v1.3.7 artifact): both
//      releases shipped 116 .so entries across four ABI folders —
//      the arm64-only fix had never actually landed. The plugin
//      therefore ALSO pins reactNativeArchitectures to arm64-v8a
//      in the generated gradle.properties (see
//      applyReleaseAbiGradleProperties below), so the two sources
//      of truth cannot drift apart again. The configuration is
//      what the checks can pin; the proof is the next built APK.
//   4. The build.gradle injection used to be guarded by a bare
//      text marker — if app/build.gradle already contained the
//      string 'plugins/with-android-platform.js', the plugin
//      returned the file untouched. The injected comment itself
//      carries that path, so a folder generated before the N50
//      comment (or any future change to the block) kept its old
//      block forever while a fresh clone got the new one from the
//      same command (finding N53, the same defect the signing
//      plugin carried). The injected block now carries a version
//      stamp (INJECTION_VERSION below, in begin/end marker
//      comments), and the transform rewrites any block whose
//      stamp differs — including pre-versioning blocks, which it
//      strips by their known shape — so the next prebuild
//      upgrades a stale folder in place. A file already at the
//      current version is returned byte for byte. The XML files
//      below are written through withDangerousMod, which always
//      rewrites them; they were never part of this problem and
//      their behaviour is unchanged.
//   5. The release APK carried no VCS provenance (finding N54,
//      Accio's artifact audit of v1.3.8): AGP's
//      META-INF/version-control-info.textproto said
//      NO_SUPPORTED_VCS_FOUND, so the artifact itself could not
//      say which commit it was built from — every provenance claim
//      rested on the builder's notes. Two mechanisms now stamp the
//      origin into the artifact: gradle.properties gains
//      android.experimental.enableVcsInfo=true (so AGP writes the
//      real VCS info when it can read the tree), and a dangerous
//      mod writes META-INF/seekerscope-build.txt into
//      app/src/main/resources at prebuild time with the HEAD
//      commit, branch and dirty state read from the working tree
//      itself (AGP packages src/main/resources at the APK root).
//      The release gate (scripts/check-release-signing.sh) refuses
//      an APK whose marker is missing, whose commit is not a full
//      hash, or whose tree was dirty. What is pinned here is the
//      mechanism; the proof is the next built APK carrying the
//      marker with the commit it was built from.
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
} = require('@expo/config-plugins')

// The one ABI the release ships (finding N50 above): the Seeker
// phone is arm64, and every other ABI in the build is ~96 MB of
// native libraries no target device can load.
const RELEASE_ABI = 'arm64-v8a'
const REACT_NATIVE_ARCHITECTURES_KEY = 'reactNativeArchitectures'

// Force the generated gradle.properties to build RELEASE_ABI only.
// The properties list is the parsed gradle.properties: property
// items carry { type: 'property', key, value }, alongside comment
// and empty items, all of which pass through untouched. The first
// reactNativeArchitectures item is rewritten in place (keeping its
// position next to the template comment that explains it), any
// later duplicate is dropped, and the property is appended when
// the template did not carry it at all. Pure and exported so the
// offline checks exercise this exact transform.
// The injection version (finding N53): the abiFilters block this
// plugin writes into app/build.gradle opens and closes with a
// marker comment carrying this number. Bump it whenever the
// injected text changes. The transform below rewrites any block
// stamped with a different number — and any block written before
// the stamps existed — so a generated android/ folder can no
// longer freeze an old plugin's block in place.
const INJECTION_VERSION = 1

function injectionVersionOf(contents) {
  const match = contents.match(/\/\/ seekerscope:with-android-platform:abi-filters:v(\d+):begin/)
  return match ? Number(match[1]) : undefined
}

// The injected block, stamped. It lands directly after the
// template's `defaultConfig {` line and ends at the end marker
// with no trailing newline — the template's own following newline
// stays outside the block, which is what lets the strip below
// restore the exact pre-injection bytes.
const ABI_FILTERS_INJECTION = `
        // seekerscope:with-android-platform:abi-filters:v${INJECTION_VERSION}:begin
        // arm64-v8a only (plugins/with-android-platform.js): the
        // Seeker phone is arm64; the universal 4-ABI build was the
        // bulk of the ~150 MB v1.3.6 APK. The matching half of
        // this setting is the reactNativeArchitectures pin in
        // gradle.properties below — finding N50: this abiFilters
        // line alone never decided the shipped ABIs.
        ndk { abiFilters 'arm64-v8a' }
        // seekerscope:with-android-platform:abi-filters:v${INJECTION_VERSION}:end`

// Remove one stamped block (any version) from a generated
// app/build.gradle, restoring the bytes that surrounded it.
function stripVersionedAbiFilters(contents) {
  return contents.replace(
    /\n[ \t]*\/\/ seekerscope:with-android-platform:abi-filters:v\d+:begin\n[\s\S]*?\/\/ seekerscope:with-android-platform:abi-filters:v\d+:end/,
    '',
  )
}

// The pre-versioning block (finding N53) is the contiguous comment
// lines directly above the ndk line — the first of them carries
// the plugin path — plus the ndk line itself. Both shapes this
// plugin ever wrote (the short pre-N50 comment and the current
// long one) have exactly that layout, and the template's own
// `defaultConfig {` line above them is not a comment, so the walk
// cannot climb into template text. A block whose comment does not
// name this plugin is not the plugin's work and is left alone.
function stripLegacyAbiFilters(contents) {
  const lines = contents.split('\n')
  const ndkLine = lines.findIndex((line) => line.includes("ndk { abiFilters 'arm64-v8a' }"))
  if (ndkLine === -1) {
    return contents
  }
  let first = ndkLine
  while (first > 0 && /^\s*\/\//.test(lines[first - 1])) {
    first -= 1
  }
  if (
    !lines
      .slice(first, ndkLine + 1)
      .join('\n')
      .includes('plugins/with-android-platform.js')
  ) {
    return contents
  }
  lines.splice(first, ndkLine - first + 1)
  return lines.join('\n')
}

// The whole app/build.gradle transform, pure and exported so the
// offline checks can run it against the three states a generated
// folder can be in (finding N53): no injection yet, a current
// injection, and a stale one — pre-versioning or stamped with an
// older INJECTION_VERSION. Current in, byte-for-byte current out;
// anything else is stripped back to the template and re-injected,
// so the next prebuild upgrades a stale folder in place.
function applyAndroidPlatformGradle(contents) {
  if (injectionVersionOf(contents) === INJECTION_VERSION) {
    return contents
  }
  let next = stripVersionedAbiFilters(contents)
  if (next.includes('plugins/with-android-platform.js')) {
    next = stripLegacyAbiFilters(next)
  }
  if (!/defaultConfig\s*\{/.test(next)) {
    throw new Error('with-android-platform: defaultConfig block not found in app/build.gradle')
  }
  return next.replace(/defaultConfig\s*\{/, (match) => `${match}${ABI_FILTERS_INJECTION}`)
}

function applyReleaseAbiGradleProperties(properties) {
  let written = false
  const next = []
  for (const item of properties) {
    if (item.type === 'property' && item.key === REACT_NATIVE_ARCHITECTURES_KEY) {
      if (!written) {
        next.push({ ...item, value: RELEASE_ABI })
        written = true
      }
      continue
    }
    next.push(item)
  }
  if (!written) {
    next.push({ type: 'property', key: REACT_NATIVE_ARCHITECTURES_KEY, value: RELEASE_ABI })
  }
  return next
}

// Build provenance (finding N54, header note 5): AGP only writes
// real version-control info into the APK when this experimental
// flag is on; without it the artifact's textproto says
// NO_SUPPORTED_VCS_FOUND. Same set-one-key shape as the ABI pin
// above: first occurrence rewritten in place, duplicates dropped,
// appended when absent. Pure and exported for the offline checks.
const VCS_INFO_KEY = 'android.experimental.enableVcsInfo'

function applyBuildProvenanceGradleProperties(properties) {
  let written = false
  const next = []
  for (const item of properties) {
    if (item.type === 'property' && item.key === VCS_INFO_KEY) {
      if (!written) {
        next.push({ ...item, value: 'true' })
        written = true
      }
      continue
    }
    next.push(item)
  }
  if (!written) {
    next.push({ type: 'property', key: VCS_INFO_KEY, value: 'true' })
  }
  return next
}

// The marker file's text (finding N54): plain key=value lines the
// release gate can grep. A field the build could not determine is
// written as 'unknown' — never omitted, never invented — and the
// gate treats 'unknown' exactly like a missing marker. Pure and
// exported for the offline checks.
const BUILD_MARKER_PATH = 'META-INF/seekerscope-build.txt'

function formatBuildProvenanceMarker(provenance) {
  const field = (value) => (value === undefined || value === '' ? 'unknown' : value)
  const dirty = provenance.dirty === undefined ? 'unknown' : provenance.dirty ? 'true' : 'false'
  return [
    '# SeekerScope build provenance (plugins/with-android-platform.js).',
    '# Stamped at prebuild time from the working tree the build starts',
    '# from. The release gate (scripts/check-release-signing.sh) refuses',
    '# an APK without this marker, without a full commit hash, or built',
    '# from a dirty tree.',
    `commit=${field(provenance.commit)}`,
    `branch=${field(provenance.branch)}`,
    `dirty=${dirty}`,
    '',
  ].join('\n')
}

// Read the provenance from the working tree itself. Any git
// failure (no git, not a repository, a tarball build) yields
// undefined fields, which the formatter stamps as 'unknown' — the
// stamp stays honest about a build whose origin cannot be proven,
// and the release gate refuses such an artifact.
function gitOutput(projectRoot, args) {
  try {
    return execFileSync('git', args, {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return undefined
  }
}

function readBuildProvenance(projectRoot) {
  const commit = gitOutput(projectRoot, ['rev-parse', 'HEAD'])
  const branch = gitOutput(projectRoot, ['rev-parse', '--abbrev-ref', 'HEAD'])
  const status = gitOutput(projectRoot, ['status', '--porcelain'])
  return {
    branch: branch || undefined,
    commit: commit && /^[0-9a-f]{40}$/.test(commit) ? commit : undefined,
    dirty: status === undefined ? undefined : status.length > 0,
  }
}

// react-native-mmkv keeps every store under files/mmkv/ in the app
// sandbox; that whole directory is excluded from backup/transfer.
const DATA_EXTRACTION_RULES = `<?xml version="1.0" encoding="utf-8"?>
<!--
  SeekerScope data extraction rules (plugins/with-android-platform.js).
  Auto Backup is disabled in the manifest; these rules additionally
  exclude the MMKV stores (which hold the CoinGecko proxy token)
  from cloud backup and device transfer if backup is ever enabled.
-->
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="file" path="mmkv/" />
    </cloud-backup>
    <device-transfer>
        <exclude domain="file" path="mmkv/" />
    </device-transfer>
</data-extraction-rules>
`

const BACKUP_RULES = `<?xml version="1.0" encoding="utf-8"?>
<!--
  Legacy (pre-Android 12) backup rules; same MMKV exclusion as
  data_extraction_rules.xml. See plugins/with-android-platform.js.
-->
<full-backup-content>
    <exclude domain="file" path="mmkv/" />
</full-backup-content>
`

// Android's network security config cannot express CIDR ranges:
// <domain> entries match hostnames (or a single literal IP), never
// 10.0.0.0/8-style ranges, so no platform construct allows exactly
// localhost + the private ranges while blocking the rest.
//
// Finding N1 (Accio's full verification round) flagged the first
// version of this config: it set cleartextTrafficPermitted="true"
// GLOBALLY, leaving the base-URL validator as the single guard. The
// config now takes the strongest tightening the platform can
// express: cleartext is OFF by default (base-config), and the only
// domain-config exceptions are localhost and 127.0.0.1 — the local
// targets a <domain> entry can actually name. Two honest bounds
// remain, and both are deliberate:
//
//   - A self-hosted proxy at an arbitrary LAN IP (the documented
//     http://<that-machine>:8787 flow) is now blocked by THIS layer
//     even though the app-layer policy still allows private
//     addresses: the platform cannot enumerate the user's proxy IP.
//     On device, such a proxy must be reached over https (TLS
//     tunnel / reverse proxy) or via localhost forwarding
//     (adb reverse, USB tethering). The README says exactly this.
//   - Native image loading never passes through JS fetch; this
//     platform config is its only guard — which is why the default
//     here is deny, not permit.
//
// The second layer lives in the app itself
// (src/features/core/util/cleartext-guard.ts): it enforces the same
// private-only http rule over EVERY fetch the app makes — asserted
// in fetchWithTimeout and installed on the global fetch at startup —
// so the policy no longer rests on the single base-URL validator,
// and keeps holding if this platform config is ever loosened.
const NETWORK_SECURITY_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<!--
  SeekerScope network security config (plugins/with-android-platform.js).
  Cleartext is OFF by default. The only exceptions are localhost and
  127.0.0.1: Android domain entries cannot express private CIDR
  ranges, so a proxy at an arbitrary LAN IP is blocked at this layer
  and must be reached over https or via localhost forwarding. The
  app-layer cleartext guard (core/util/cleartext-guard.ts) enforces
  the private-only http rule over every JS fetch as a second layer.
  Accuracy note (finding N4): NOT every other endpoint is a
  hardcoded https URL — the Solana RPC cluster URLs are editable by
  the user in Settings. Those are covered differently: each
  user-editable URL field (the CoinGecko base URL and the cluster
  RPC URLs) is validated at its own field with this same policy
  (https for remote hosts, http only for local / private addresses),
  and the app-layer guard underneath refuses public http regardless
  of which field a URL came from.
-->
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">localhost</domain>
        <domain includeSubdomains="false">127.0.0.1</domain>
    </domain-config>
</network-security-config>
`

const XML_FILES = {
  'backup_rules.xml': BACKUP_RULES,
  'data_extraction_rules.xml': DATA_EXTRACTION_RULES,
  'network_security_config.xml': NETWORK_SECURITY_CONFIG,
}

function withAndroidPlatform(config) {
  config = withAndroidManifest(config, (config) => {
    const application = config.modResults.manifest.application[0]
    application.$['android:allowBackup'] = 'false'
    application.$['android:dataExtractionRules'] = '@xml/data_extraction_rules'
    application.$['android:fullBackupContent'] = '@xml/backup_rules'
    application.$['android:networkSecurityConfig'] = '@xml/network_security_config'
    return config
  })

  config = withDangerousMod(config, [
    'android',
    async (config) => {
      const xmlDir = path.join(config.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml')
      await fs.promises.mkdir(xmlDir, { recursive: true })
      for (const [fileName, contents] of Object.entries(XML_FILES)) {
        await fs.promises.writeFile(path.join(xmlDir, fileName), contents)
      }
      return config
    },
  ])

  config = withDangerousMod(config, [
    'android',
    async (config) => {
      // The build provenance marker (finding N54): AGP packages
      // app/src/main/resources at the APK root, so this file lands
      // as META-INF/seekerscope-build.txt inside the artifact.
      const markerPath = path.join(
        config.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'resources',
        'META-INF',
        'seekerscope-build.txt',
      )
      await fs.promises.mkdir(path.dirname(markerPath), { recursive: true })
      await fs.promises.writeFile(
        markerPath,
        formatBuildProvenanceMarker(readBuildProvenance(config.modRequest.projectRoot)),
      )
      return config
    },
  ])

  config = withAppBuildGradle(config, (config) => {
    config.modResults.contents = applyAndroidPlatformGradle(config.modResults.contents)
    return config
  })

  config = withGradleProperties(config, (config) => {
    config.modResults = applyBuildProvenanceGradleProperties(applyReleaseAbiGradleProperties(config.modResults))
    return config
  })

  return config
}

module.exports = withAndroidPlatform
// Exported for scripts/check-android-platform.mts: the offline
// checks run this module's own gradle-properties transform against
// the template's four-ABI value and pin the plugin's wiring, so the
// two ABI settings cannot silently drift apart again (finding N50).
module.exports.RELEASE_ABI = RELEASE_ABI
module.exports.REACT_NATIVE_ARCHITECTURES_KEY = REACT_NATIVE_ARCHITECTURES_KEY
module.exports.applyReleaseAbiGradleProperties = applyReleaseAbiGradleProperties
// Exported for the same checks (finding N53): the version stamp,
// the stamped block text, and the pure gradle transform they run
// against stale, current and unmarked build.gradle fixtures.
module.exports.INJECTION_VERSION = INJECTION_VERSION
module.exports.ABI_FILTERS_INJECTION = ABI_FILTERS_INJECTION
module.exports.applyAndroidPlatformGradle = applyAndroidPlatformGradle
// Exported for the same checks (finding N54): the VCS-info key,
// its gradle-properties transform, the marker path inside the APK,
// and the pure marker formatter.
module.exports.VCS_INFO_KEY = VCS_INFO_KEY
module.exports.BUILD_MARKER_PATH = BUILD_MARKER_PATH
module.exports.applyBuildProvenanceGradleProperties = applyBuildProvenanceGradleProperties
module.exports.formatBuildProvenanceMarker = formatBuildProvenanceMarker
