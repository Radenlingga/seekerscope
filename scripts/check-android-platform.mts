// Offline checks for the Android platform plugin's release ABI
// pin and the app-level configuration the same audit flagged.
// Run with:
//   node scripts/check-android-platform.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the plugin
// module and needs node_modules in place.
//
// Finding N50 (Accio's APK-level audit of v1.3.8, re-verified by
// the main agent against both release artifacts): the plugin
// injected ndk abiFilters 'arm64-v8a' into app/build.gradle and
// its header claimed the release ships arm64 only, yet the
// v1.3.7 and v1.3.8 APKs each carried 116 .so entries across
// four ABI folders (~131 MB of native libraries). The setting
// that actually decided the shipped ABIs was the generated
// gradle.properties, whose reactNativeArchitectures still listed
// all four ABIs — the abiFilters line never stood a chance. The
// plugin now pins BOTH sources to arm64-v8a. These checks run the
// plugin's OWN exported gradle-properties transform against the
// template's four-ABI value and pin the wiring, so the two
// settings cannot drift apart again unnoticed. The proof of the
// fix itself is the next built APK's zip listing; what can be
// locked here is the configuration that produces it.
//
// Finding N53 (Accio's prebuild-path audit) is pinned in the
// second half: the build.gradle injection was guarded by a bare
// text marker, so a generated folder kept whatever plugin
// version first wrote it — the local folder still carried the
// pre-N50 short comment while the plugin source had moved on.
// The block now carries a version stamp, the transform rewrites
// any block stamped differently (pre-versioning blocks
// included), and the generated file on disk must agree.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const require = createRequire(import.meta.url)
const plugin = require('../plugins/with-android-platform.js') as {
  ABI_FILTERS_INJECTION: string
  BUILD_MARKER_PATH: string
  INJECTION_VERSION: number
  RELEASE_ABI: string
  REACT_NATIVE_ARCHITECTURES_KEY: string
  VCS_INFO_KEY: string
  applyAndroidPlatformGradle: (contents: string) => string
  applyBuildProvenanceGradleProperties: (
    properties: { type: string; key?: string; value?: string }[],
  ) => { type: string; key?: string; value?: string }[]
  applyReleaseAbiGradleProperties: (
    properties: { type: string; key?: string; value?: string }[],
  ) => { type: string; key?: string; value?: string }[]
  formatBuildProvenanceMarker: (provenance: { branch?: string; commit?: string; dirty?: boolean }) => string
}
const { applyReleaseAbiGradleProperties } = plugin

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

check('the release ABI is arm64-v8a and the property key is reactNativeArchitectures', () => {
  assert.equal(plugin.RELEASE_ABI, 'arm64-v8a')
  assert.equal(plugin.REACT_NATIVE_ARCHITECTURES_KEY, 'reactNativeArchitectures')
})

check('the transform rewrites the template four-ABI value to arm64-v8a in place', () => {
  const template = [
    { type: 'comment', value: '# Use this property to specify which architecture you want to build.' },
    { type: 'property', key: 'reactNativeArchitectures', value: 'armeabi-v7a,arm64-v8a,x86,x86_64' },
    { type: 'property', key: 'newArchEnabled', value: 'true' },
  ]
  const result = applyReleaseAbiGradleProperties(template)
  assert.deepEqual(result, [
    { type: 'comment', value: '# Use this property to specify which architecture you want to build.' },
    { type: 'property', key: 'reactNativeArchitectures', value: 'arm64-v8a' },
    { type: 'property', key: 'newArchEnabled', value: 'true' },
  ])
})

check('the transform appends the property when the template does not carry it', () => {
  const result = applyReleaseAbiGradleProperties([{ type: 'property', key: 'newArchEnabled', value: 'true' }])
  assert.deepEqual(result, [
    { type: 'property', key: 'newArchEnabled', value: 'true' },
    { type: 'property', key: 'reactNativeArchitectures', value: 'arm64-v8a' },
  ])
})

check('the transform collapses duplicate architecture properties to the one pinned value', () => {
  const result = applyReleaseAbiGradleProperties([
    { type: 'property', key: 'reactNativeArchitectures', value: 'x86_64' },
    { type: 'property', key: 'reactNativeArchitectures', value: 'armeabi-v7a,arm64-v8a,x86,x86_64' },
  ])
  assert.deepEqual(result, [{ type: 'property', key: 'reactNativeArchitectures', value: 'arm64-v8a' }])
})

check('the plugin wires the transform through withGradleProperties and keeps the abiFilters half', () => {
  const source = readFileSync(new URL('../plugins/with-android-platform.js', import.meta.url), 'utf8')
  assert.ok(source.includes('withGradleProperties'), 'plugin must register a gradle properties mod')
  assert.ok(
    source.includes(
      'config.modResults = applyBuildProvenanceGradleProperties(applyReleaseAbiGradleProperties(config.modResults))',
    ),
    'the gradle properties mod must run the exported transforms over modResults (the ABI pin, chained with the N54 provenance pin)',
  )
  assert.ok(source.includes("ndk { abiFilters 'arm64-v8a' }"), 'the build.gradle abiFilters injection must stay')
})

check('the generated gradle.properties on disk, when present, agrees with the pin', () => {
  const gradlePropertiesUrl = new URL('../android/gradle.properties', import.meta.url)
  if (!existsSync(gradlePropertiesUrl)) {
    // Fresh clone: android/ is gitignored and not generated yet.
    return
  }
  const text = readFileSync(gradlePropertiesUrl, 'utf8')
  const line = text.split('\n').find((entry) => entry.startsWith('reactNativeArchitectures='))
  assert.equal(line, 'reactNativeArchitectures=arm64-v8a')
})

// Finding N53 (Accio's prebuild-path audit): the build.gradle
// injection was guarded by a bare text marker, so a generated
// folder kept whatever plugin version first wrote it — the local
// folder on disk still carried the pre-N50 short comment above
// its ndk line while the plugin source had already moved on. The
// block now carries a version stamp and the plugin's transform
// rewrites any block stamped differently. The three states a
// generated app/build.gradle can be in, exercised through the
// plugin's own exported transform:
const GRADLE_TEMPLATE = `android {
    namespace 'com.radenlingga.seekerscope'
    defaultConfig {
        applicationId 'com.radenlingga.seekerscope'
        minSdkVersion 24
    }
}
`

// The exact block the plugin wrote before N50 (and before the
// version stamps): the short comment, no markers. A folder
// generated then carries precisely this text today — the local
// generated folder did until this round aligned it.
const LEGACY_ABI_FILTERS = `
        // arm64-v8a only (plugins/with-android-platform.js): the
        // Seeker phone is arm64; the universal 4-ABI build was the
        // bulk of the ~150 MB v1.3.6 APK.
        ndk { abiFilters 'arm64-v8a' }`

check('a gradle file with no injection receives the current stamped abiFilters block (N53)', () => {
  const fresh = plugin.applyAndroidPlatformGradle(GRADLE_TEMPLATE)
  assert.ok(
    fresh.includes(`// seekerscope:with-android-platform:abi-filters:v${plugin.INJECTION_VERSION}:begin`),
    'the block carries the current version stamp',
  )
  assert.ok(fresh.includes("ndk { abiFilters 'arm64-v8a' }"), 'the abiFilters line is injected')
  const source = readFileSync(new URL('../plugins/with-android-platform.js', import.meta.url), 'utf8')
  assert.ok(
    source.includes('applyAndroidPlatformGradle(config.modResults.contents)'),
    'the app build gradle mod runs the exported transform',
  )
})

check('a current injection is returned byte for byte (N53)', () => {
  const fresh = plugin.applyAndroidPlatformGradle(GRADLE_TEMPLATE)
  assert.equal(plugin.applyAndroidPlatformGradle(fresh), fresh)
})

check('a pre-versioning block is upgraded to the current text, not left stale (N53)', () => {
  const stale = GRADLE_TEMPLATE.replace(/defaultConfig\s*\{/, (match) => `${match}${LEGACY_ABI_FILTERS}`)
  const upgraded = plugin.applyAndroidPlatformGradle(stale)
  assert.notEqual(upgraded, stale, "Accio's scenario: the old plugin returned the stale file unchanged")
  assert.ok(upgraded.includes('reactNativeArchitectures pin'), 'the upgraded block carries the N50 comment')
  assert.equal(upgraded, plugin.applyAndroidPlatformGradle(GRADLE_TEMPLATE), 'the upgrade lands on the fresh text')
  assert.equal(plugin.applyAndroidPlatformGradle(upgraded), upgraded, 'the upgraded file is then stable')
})

check('a file stamped with an older injection version is rewritten to the current text (N53)', () => {
  const fresh = plugin.applyAndroidPlatformGradle(GRADLE_TEMPLATE)
  const downgraded = fresh.split(`:v${plugin.INJECTION_VERSION}:`).join(':v0:')
  assert.notEqual(downgraded, fresh, 'the downgrade actually changed the stamp')
  assert.equal(plugin.applyAndroidPlatformGradle(downgraded), fresh)
})

check('the generated app/build.gradle on disk, when present, carries the current stamped blocks', () => {
  const buildGradleUrl = new URL('../android/app/build.gradle', import.meta.url)
  if (!existsSync(buildGradleUrl)) {
    // Fresh clone: android/ is gitignored and not generated yet.
    return
  }
  const text = readFileSync(buildGradleUrl, 'utf8')
  assert.ok(
    text.includes(`// seekerscope:with-android-platform:abi-filters:v${plugin.INJECTION_VERSION}:begin`),
    'the generated build.gradle must carry the current platform stamp (run prebuild or the alignment to refresh it)',
  )
  assert.ok(
    text.includes(`// seekerscope:with-release-signing:signing-config:v${plugin.INJECTION_VERSION}:begin`),
    'the generated build.gradle must carry the current signing stamp',
  )
  assert.ok(
    text.includes(`// seekerscope:with-release-signing:guard:v${plugin.INJECTION_VERSION}:begin`),
    'the generated build.gradle must carry the current guard stamp',
  )
})

// The three small notes from the same APK-level audit, pinned at
// their configuration sources so a regenerated android/ folder
// cannot quietly reintroduce them:
//   - the embedded app.config advertised "check any token before
//     you trade" — the token check feature was removed, and the
//     text came from the package.json description Expo embeds;
//   - the updates meta-data disagreed with itself (ENABLED=false
//     next to CHECK_ON_LAUNCH=ALWAYS) because app.json said
//     nothing about updates and the template default filled in;
//   - READ/WRITE_EXTERNAL_STORAGE were requested although no
//     feature uses them — they arrive from the expo-file-system
//     library manifest (a transitive dependency nothing in src
//     imports), and app.json blockedPermissions is the removal
//     mechanism this repo already uses for SYSTEM_ALERT_WINDOW.
const appJson = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')) as {
  expo: {
    updates?: { checkAutomatically?: string; enabled?: boolean }
    android?: { blockedPermissions?: string[] }
  }
}
const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  description?: string
}

check('the package description no longer promises the removed token check', () => {
  assert.ok(packageJson.description, 'package.json must carry a description')
  assert.ok(
    !packageJson.description.toLowerCase().includes('check any token'),
    'the description embedded in app.config must not advertise the removed token check',
  )
})

check('the updates configuration is consistently off: disabled and never checked on launch', () => {
  assert.equal(appJson.expo.updates?.enabled, false)
  assert.equal(appJson.expo.updates?.checkAutomatically, 'NEVER')
})

check('the unused external storage permissions are blocked at the manifest merger', () => {
  const blocked = appJson.expo.android?.blockedPermissions ?? []
  assert.ok(blocked.includes('android.permission.READ_EXTERNAL_STORAGE'))
  assert.ok(blocked.includes('android.permission.WRITE_EXTERNAL_STORAGE'))
  assert.ok(
    blocked.includes('android.permission.SYSTEM_ALERT_WINDOW'),
    'the pre-existing blocked permission must stay blocked',
  )
})

check('the generated AndroidManifest on disk, when present, agrees with all three sources', () => {
  const manifestUrl = new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url)
  if (!existsSync(manifestUrl)) {
    // Fresh clone: android/ is gitignored and not generated yet.
    return
  }
  const text = readFileSync(manifestUrl, 'utf8')
  assert.ok(
    text.includes('expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH" android:value="NEVER"'),
    'the generated manifest must not check for updates on launch while updates are disabled',
  )
  for (const permission of ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE']) {
    assert.ok(
      text.includes(`android.permission.${permission}" tools:node="remove"`),
      `the generated manifest must carry the removal marker for ${permission}`,
    )
  }
})

// Finding N54 (Accio's artifact audit of v1.3.8): the release APK
// carried no VCS provenance — AGP's version-control-info.textproto
// said NO_SUPPORTED_VCS_FOUND, so the artifact could not say which
// commit it was built from. The plugin now pins the VCS-info flag
// in gradle.properties and stamps a marker file the release gate
// requires. The mechanism is what these checks pin; the proof is
// the next built APK.
check('the provenance transform pins android.experimental.enableVcsInfo=true (N54)', () => {
  const { applyBuildProvenanceGradleProperties } = plugin
  assert.deepEqual(applyBuildProvenanceGradleProperties([]), [
    { type: 'property', key: 'android.experimental.enableVcsInfo', value: 'true' },
  ])
  assert.deepEqual(
    applyBuildProvenanceGradleProperties([
      { type: 'comment', value: '# template' },
      { type: 'property', key: 'android.experimental.enableVcsInfo', value: 'false' },
      { type: 'property', key: 'android.experimental.enableVcsInfo', value: 'false' },
      { type: 'property', key: 'other.key', value: 'kept' },
    ]),
    [
      { type: 'comment', value: '# template' },
      { type: 'property', key: 'android.experimental.enableVcsInfo', value: 'true' },
      { type: 'property', key: 'other.key', value: 'kept' },
    ],
  )
  assert.equal(plugin.VCS_INFO_KEY, 'android.experimental.enableVcsInfo')
})

check('the provenance marker states commit, branch and dirty — unknown when unproven (N54)', () => {
  const marker = plugin.formatBuildProvenanceMarker({
    branch: 'fix/v1.3.7-review',
    commit: 'a'.repeat(40),
    dirty: false,
  })
  assert.ok(marker.includes(`commit=${'a'.repeat(40)}\n`))
  assert.ok(marker.includes('branch=fix/v1.3.7-review\n'))
  assert.ok(marker.includes('dirty=false\n'))
  const unknown = plugin.formatBuildProvenanceMarker({})
  assert.ok(unknown.includes('commit=unknown\n'), 'an unproven commit is stamped unknown, never omitted')
  assert.ok(unknown.includes('dirty=unknown\n'))
  assert.equal(plugin.BUILD_MARKER_PATH, 'META-INF/seekerscope-build.txt')
})

check('the plugin wires the provenance stamp and the release gate requires it (N54)', () => {
  const source = readFileSync(new URL('../plugins/with-android-platform.js', import.meta.url), 'utf8')
  assert.ok(
    source.includes(
      'config.modResults = applyBuildProvenanceGradleProperties(applyReleaseAbiGradleProperties(config.modResults))',
    ),
    'the gradle properties mod must run the provenance transform alongside the ABI pin',
  )
  assert.ok(source.includes("'resources'"), 'the marker is written under src/main/resources (packaged at the APK root)')
  assert.ok(
    source.includes('readBuildProvenance(config.modRequest.projectRoot)'),
    'the stamp is read from the build tree itself',
  )
  const gate = readFileSync(new URL('./check-release-signing.sh', import.meta.url), 'utf8')
  assert.ok(gate.includes('META-INF/seekerscope-build.txt'), 'the release gate reads the provenance marker')
  assert.ok(gate.includes("grep -qE '^[0-9a-f]{40}$'"), 'the release gate requires a full commit hash')
  assert.ok(gate.includes("grep -q '^dirty=false$'"), 'the release gate requires a clean build tree')
})

check('the generated gradle.properties on disk, when present, carries the VCS flag (N54)', () => {
  const gradlePropertiesUrl = new URL('../android/gradle.properties', import.meta.url)
  if (!existsSync(gradlePropertiesUrl)) {
    return
  }
  const text = readFileSync(gradlePropertiesUrl, 'utf8')
  const line = text.split('\n').find((entry) => entry.startsWith('android.experimental.enableVcsInfo='))
  assert.equal(line, 'android.experimental.enableVcsInfo=true')
})

console.log(`check-android-platform: ${passed} checks passed`)
