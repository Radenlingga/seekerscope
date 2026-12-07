// Offline checks for the release-signing guard's trigger rule and
// keystore path resolution. Run with:
//   node scripts/check-release-signing-guard.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the plugin module
// and needs node_modules in place.
//
// Accio's verification rounds left these findings on
// plugins/with-release-signing.js:
//   N2 — the fail-closed guard fired on ANY task whose name
//        contained "release", so testReleaseUnitTest and lintRelease
//        also went red without a keystore. The trigger is now
//        narrowed to tasks that actually package a release.
//   N3 — a relative storeFile was resolved by Gradle against
//        android/app/ instead of the project root, and the guard's
//        error never showed the resolved path.
//   N7 — the identity check handed keytool the store password as a
//        plain -storepass process argument (readable via ps and
//        /proc/<pid>/cmdline, captured in CI logs) and ran keytool
//        with no timeout. The password now travels via
//        -storepass:env or a 0600 -storepass:file temp file, and
//        keytool is time-bounded.
// These checks exercise the plugin's OWN exported matcher and
// credential hand-off mirror against examples, and pin the injected
// Groovy text for the narrowed trigger, the project-root path
// resolution, the password hand-off and the timeout. Parity between
// the JS definitions and the Groovy text is enforced HERE, by these
// pins — the Groovy writes its own literals and is not generated
// from the JS constants (claim correction from Accio's verification
// of f339de7). Executing the Gradle guard itself is part of the
// (still held) build.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const require = createRequire(import.meta.url)
const plugin = require('../plugins/with-release-signing.js') as {
  DEBUG_CERTIFICATE_SUBJECT: string
  FAIL_CLOSED_GUARD: string
  KEYTOOL_TIMEOUT_SECONDS: number
  RELEASE_SIGNING_CONFIG: string
  STOREPASS_ENV_VARIABLE: string
  isDebugCertificateIdentity: (keytoolOutput: string) => boolean
  isReleasePackagingTaskName: (name: string) => boolean
  keytoolStorepassArgs: (source: string, tempFilePath?: string) => string[]
}
const { isReleasePackagingTaskName } = plugin

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

// Tasks that package a release artifact: the guard MUST fire, so a
// missing keystore fails the build instead of signing with debug.
const MUST_TRIGGER = [
  'assembleRelease',
  'bundleRelease',
  'packageRelease',
  'packageReleaseBundle',
  'assemble',
  'bundle',
  'assembleArm64Release',
  ':app:assembleRelease'.split(':').pop() as string,
]

// Tasks that must stay runnable without a keystore: they sign
// nothing. The first two are the exact names from finding N2.
const MUST_NOT_TRIGGER = [
  'testReleaseUnitTest',
  'lintRelease',
  'assembleReleaseUnitTest',
  'assembleReleaseAndroidTest',
  'lint',
  'test',
  'check',
  'assembleDebug',
  'bundleDebug',
  'packageDebug',
  'compileReleaseKotlin',
  'processReleaseManifest',
  'mergeReleaseResources',
  'minifyReleaseWithR8',
  'validateSigningRelease',
  'preReleaseBuild',
]

check('packaging tasks trigger the guard', () => {
  for (const name of MUST_TRIGGER) {
    assert.equal(isReleasePackagingTaskName(name), true, name)
  }
})

check('test, lint and other non-packaging release tasks do NOT trigger the guard', () => {
  for (const name of MUST_NOT_TRIGGER) {
    assert.equal(isReleasePackagingTaskName(name), false, name)
  }
})

check('the generated Groovy guard carries the narrowed trigger, not the old substring match', () => {
  const guard = plugin.FAIL_CLOSED_GUARD
  assert.ok(guard.includes('isReleasePackagingTask'), 'guard defines the packaging matcher')
  assert.ok(guard.includes("lower.contains('unittest')"), 'guard excludes unit tests')
  assert.ok(guard.includes("lower.contains('androidtest')"), 'guard excludes android tests')
  assert.ok(guard.includes("lower.contains('lint')"), 'guard excludes lint')
  assert.ok(!guard.includes("task.name.toLowerCase().contains('release')"), 'the old any-release-name trigger is gone')
  for (const prefix of ['assemble', 'bundle', 'package']) {
    assert.ok(guard.includes(`'${prefix}'`), `guard embeds the ${prefix} prefix`)
  }
})

check('the guard error shows the resolved absolute keystore path (N3)', () => {
  const guard = plugin.FAIL_CLOSED_GUARD
  assert.ok(guard.includes('releaseConfig.storeFile.absolutePath'), 'guard prints the resolved path')
  assert.ok(guard.includes('which does not exist'), 'guard says why the path failed')
  assert.ok(guard.includes('storeFile (not configured)'), 'guard distinguishes unset storeFile')
})

check('the injected signing config resolves a relative storeFile against the project root (N3)', () => {
  const config = plugin.RELEASE_SIGNING_CONFIG
  assert.ok(config.includes('rootProject.projectDir.parentFile'), 'project root is derived from rootProject')
  assert.ok(
    config.includes('new File(seekerscopeProjectRoot, releaseStoreFile)'),
    'relative storeFile joins the project root',
  )
  assert.ok(!config.includes('storeFile file(releaseStoreFile)'), 'the old android/app-relative resolution is gone')
  assert.ok(
    config.includes("new File(seekerscopeProjectRoot, 'release-signing.properties')"),
    'properties file is read from the project root',
  )
  assert.ok(
    config.includes('enableV2Signing true') && config.includes('enableV3Signing true'),
    'v2 and v3 stay enabled',
  )
})

// Sample keytool -list -v output shapes for the identity predicate
// (finding N6). The debug sample mirrors the certificate Accio
// extracted from the v1.3.6 APK (subject CN=Android Debug, SHA-1
// 5e8f1606...). Executing keytool inside the real Gradle guard is
// part of the still-held build; what is pinned here is the shared
// predicate and the generated guard text.
const DEBUG_KEYTOOL_OUTPUT = [
  'Keystore type: PKCS12',
  'Your keystore contains 1 entry',
  'Alias name: androiddebugkey',
  'Entry type: PrivateKeyEntry',
  'Owner: CN=Android Debug, OU=Android, O=Unknown, L=Unknown, ST=Unknown, C=US',
  'Issuer: CN=Android Debug, OU=Android, O=Unknown, L=Unknown, ST=Unknown, C=US',
  'Certificate fingerprints:',
  '\t SHA1: 5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25',
].join('\n')

const RELEASE_KEYTOOL_OUTPUT = [
  'Keystore type: PKCS12',
  'Your keystore contains 1 entry',
  'Alias name: seekerscope-release',
  'Entry type: PrivateKeyEntry',
  'Owner: CN=SeekerScope Release, O=Radenlingga, C=ID',
  'Issuer: CN=SeekerScope Release, O=Radenlingga, C=ID',
].join('\n')

check('identity predicate flags the debug certificate and only it (N6)', () => {
  assert.equal(plugin.isDebugCertificateIdentity(DEBUG_KEYTOOL_OUTPUT), true)
  assert.equal(plugin.isDebugCertificateIdentity(RELEASE_KEYTOOL_OUTPUT), false)
  assert.equal(plugin.isDebugCertificateIdentity(''), false)
  assert.equal(plugin.DEBUG_CERTIFICATE_SUBJECT, 'CN=Android Debug')
})

check('the generated Groovy guard verifies the keystore identity with keytool (N6)', () => {
  const guard = plugin.FAIL_CLOSED_GUARD
  assert.ok(guard.includes("'bin/keytool'"), 'guard locates keytool in the build JDK')
  assert.ok(guard.includes("'-list', '-v', '-keystore'"), 'guard lists the configured keystore certificate')
  assert.ok(guard.includes('releaseConfig.storeFile.absolutePath'), 'guard inspects the resolved keystore path')
  assert.ok(guard.includes("keytoolOutput.contains('CN=Android Debug')"), 'guard refuses the debug identity by name')
  assert.ok(guard.includes('identity check failed'), 'guard fails closed when keytool cannot read the keystore')
  assert.ok(guard.includes('identity check could not run'), 'guard fails closed when keytool is missing')
  assert.ok(
    !guard.includes("storePassword)' + keytoolOutput") && !guard.includes('+ keytoolOutput'),
    'guard never prints keytool output (which the command keeps password-free, but belt and braces)',
  )
})

check('storepass hand-off mirror: env source reads the variable, never an argv password (N7)', () => {
  assert.deepEqual(plugin.keytoolStorepassArgs('env'), ['-storepass:env', 'SEEKER_RELEASE_STORE_PASSWORD'])
  assert.equal(plugin.STOREPASS_ENV_VARIABLE, 'SEEKER_RELEASE_STORE_PASSWORD')
})

check('storepass hand-off mirror: properties source uses a temp file (N7)', () => {
  assert.deepEqual(plugin.keytoolStorepassArgs('properties', '/build/seekerscope-keytool-storepass.tmp'), [
    '-storepass:file',
    '/build/seekerscope-keytool-storepass.tmp',
  ])
  assert.throws(() => plugin.keytoolStorepassArgs('properties'), /requires a temp file path/)
})

check('the generated Groovy guard never puts the store password on the keytool command line (N7)', () => {
  const guard = plugin.FAIL_CLOSED_GUARD
  assert.ok(
    guard.includes("'-storepass:env', 'SEEKER_RELEASE_STORE_PASSWORD'"),
    'env-sourced password goes through -storepass:env',
  )
  assert.ok(
    guard.includes("'-storepass:file', storepassTempFile.absolutePath"),
    'properties-sourced password goes through -storepass:file',
  )
  assert.ok(!guard.includes("'-storepass',"), 'the old bare -storepass argument (password in the process list) is gone')
  assert.ok(
    !guard.includes("'-storepass', String.valueOf(releaseConfig.storePassword)"),
    'the password value is never interpolated into the keytool command',
  )
})

check('the generated Groovy guard keeps the temp storepass file owner-only and deletes it in finally (N7)', () => {
  const guard = plugin.FAIL_CLOSED_GUARD
  assert.ok(
    guard.includes('setReadable(false, false)') && guard.includes('setWritable(false, false)'),
    'temp file permissions are tightened before the password is written',
  )
  assert.ok(guard.includes('0600'), 'guard documents the 0600 intent')
  assert.ok(guard.includes('finally'), 'cleanup runs in a finally block')
  assert.ok(guard.includes('storepassTempFile.delete()'), 'temp storepass file is deleted')
  assert.ok(guard.includes('keytoolOutputFile.delete()'), 'keytool output temp file is deleted')
})

check('keytool runs under a hard timeout that fails the build closed (N7)', () => {
  assert.ok(
    plugin.KEYTOOL_TIMEOUT_SECONDS >= 10 && plugin.KEYTOOL_TIMEOUT_SECONDS <= 120,
    'timeout constant is a sane bound',
  )
  const guard = plugin.FAIL_CLOSED_GUARD
  assert.ok(
    guard.includes(`def keytoolTimeoutSeconds = ${plugin.KEYTOOL_TIMEOUT_SECONDS}`),
    'guard embeds the same timeout constant the mirror exports',
  )
  assert.ok(
    guard.includes('waitFor(keytoolTimeoutSeconds, java.util.concurrent.TimeUnit.SECONDS)'),
    'guard waits with the timeout',
  )
  assert.ok(guard.includes('destroyForcibly()'), 'guard kills a hung keytool')
  assert.ok(guard.includes('identity check timed out'), 'timeout fails the build closed with a clear message')
})

console.log(`\n${passed} release signing guard checks passed`)
