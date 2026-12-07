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

  config = withAppBuildGradle(config, (config) => {
    let contents = config.modResults.contents
    if (contents.includes('plugins/with-android-platform.js')) {
      return config
    }
    if (!/defaultConfig\s*\{/.test(contents)) {
      throw new Error('with-android-platform: defaultConfig block not found in app/build.gradle')
    }
    contents = contents.replace(
      /defaultConfig\s*\{/,
      (match) =>
        `${match}\n        // arm64-v8a only (plugins/with-android-platform.js): the\n        // Seeker phone is arm64; the universal 4-ABI build was the\n        // bulk of the ~150 MB v1.3.6 APK. The matching half of\n        // this setting is the reactNativeArchitectures pin in\n        // gradle.properties below — finding N50: this abiFilters\n        // line alone never decided the shipped ABIs.\n        ndk { abiFilters 'arm64-v8a' }`,
    )
    config.modResults.contents = contents
    return config
  })

  config = withGradleProperties(config, (config) => {
    config.modResults = applyReleaseAbiGradleProperties(config.modResults)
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
