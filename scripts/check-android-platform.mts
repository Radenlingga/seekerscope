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
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const require = createRequire(import.meta.url)
const plugin = require('../plugins/with-android-platform.js') as {
  RELEASE_ABI: string
  REACT_NATIVE_ARCHITECTURES_KEY: string
  applyReleaseAbiGradleProperties: (
    properties: { type: string; key?: string; value?: string }[],
  ) => { type: string; key?: string; value?: string }[]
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
    source.includes('config.modResults = applyReleaseAbiGradleProperties(config.modResults)'),
    'the gradle properties mod must run the exported transform over modResults',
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

console.log(`check-android-platform: ${passed} checks passed`)
