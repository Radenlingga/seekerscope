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
//      proxy path (the app's own validator allows http only to a
//      self-hosted proxy on a local/private address). See the long
//      note in NETWORK_SECURITY_CONFIG below for why the platform
//      layer cannot express the private ranges itself and which
//      layer enforces them instead.
//   3. The release APK was a universal 4-ABI build (~150 MB,
//      including x86/x86_64 emulator libraries). The release now
//      ships arm64-v8a only — the Seeker phone is arm64.
const fs = require('fs')
const path = require('path')
const { withAndroidManifest, withAppBuildGradle, withDangerousMod } = require('@expo/config-plugins')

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
// localhost + the private ranges while blocking the rest. The
// documented LAN proxy flow needs http to an arbitrary private
// address, so cleartext is permitted at this layer and the binding
// restriction lives one layer up, in the app's own base-URL
// validator (validateCoingeckoBaseUrl): it is the only path that
// can set an http:// URL, it accepts http solely for localhost and
// private-range addresses, it refuses every public http host, and
// that rule is pinned by offline tests. Every other endpoint the
// app calls is a hardcoded https URL.
const NETWORK_SECURITY_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<!--
  SeekerScope network security config (plugins/with-android-platform.js).
  Cleartext is permitted at the platform level ONLY because Android
  cannot express the private CIDR ranges the policy targets; the
  enforced restriction is the app's base-URL validator, which
  accepts http solely for localhost / private-range addresses and
  refuses every public http host. All other app endpoints are
  hardcoded https URLs.
-->
<network-security-config>
    <base-config cleartextTrafficPermitted="true" />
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
        `${match}\n        // arm64-v8a only (plugins/with-android-platform.js): the\n        // Seeker phone is arm64; the universal 4-ABI build was the\n        // bulk of the ~150 MB v1.3.6 APK.\n        ndk { abiFilters 'arm64-v8a' }`,
    )
    config.modResults.contents = contents
    return config
  })

  return config
}

module.exports = withAndroidPlatform
