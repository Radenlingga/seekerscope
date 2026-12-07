// Offline checks for the Android platform plugin's release ABI
// pin. Run with:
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

console.log(`check-android-platform: ${passed} checks passed`)
