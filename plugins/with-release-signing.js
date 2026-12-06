// SeekerScope release signing (versioned config plugin).
//
// Why this exists: the v1.3.6 release APK turned out to be signed
// with the Android DEBUG certificate (CN=Android Debug, v2 scheme
// only). The generated android/ folder is gitignored, so its
// build.gradle — which wires the release build type to
// signingConfigs.debug — was never versioned, and assembleRelease
// silently fell back to the debug key. Consequences: Google Play
// rejects the APK, no update path exists to a differently-signed
// build, and without v3 there is no key rotation either.
//
// This plugin injects the release signing configuration into the
// generated app/build.gradle at prebuild time, so the configuration
// itself is versioned here even though android/ is not:
//
//   - a `release` signing config that reads the keystore location
//     and passwords from release-signing.properties in the project
//     root (gitignored) or the SEEKER_RELEASE_* environment
//     variables — no keystore and no credential is ever committed;
//   - v2 AND v3 signing enabled (v3 is what makes future key
//     rotation possible);
//   - the release build type wired to signingConfigs.release;
//   - a fail-closed guard: when a task that actually PACKAGES a
//     release is in the Gradle task graph and the release keystore
//     or any credential is missing, the build throws with a clear
//     message instead of ever falling back to the debug key.
//
// Two refinements from Accio's full verification round:
//
//   - N2: the guard's first version fired on ANY task whose name
//     contained "release", which also blocked testReleaseUnitTest
//     and lintRelease — CI jobs that never sign anything went red
//     without a keystore. The trigger is now narrowed to packaging
//     tasks only (see isReleasePackagingTaskName below; the same
//     rule is generated into the Groovy guard, and the offline
//     check scripts/check-release-signing-guard.mts exercises the
//     shared definition). A full `gradle build` still fails closed,
//     because it includes the packaging tasks — that is intended.
//   - N3: a relative storeFile used to be resolved by Gradle
//     against android/app/, while the properties file itself lives
//     in the project root — a relative path failed with a
//     misleading message. Relative storeFile values are now
//     resolved against the PROJECT ROOT (the directory that holds
//     release-signing.properties), and the guard's error message
//     prints the resolved absolute path.
//   - N6: the guard used to check only that a keystore EXISTS, not
//     what it is — a debug keystore copied to the release path
//     would have passed and signed the release with the debug
//     certificate, recreating v1.3.6 behind a green build (only the
//     post-build gate script would have caught it). Once the
//     configuration is complete, the guard now verifies the
//     keystore's certificate identity with keytool (the store
//     password is already available at build time) and fails the
//     build when the certificate subject is the Android debug
//     identity. The identity predicate is mirrored in JS below
//     (isDebugCertificateIdentity) so the offline checks can
//     exercise the same rule the Groovy applies.
//
// Creating the actual release keystore is a user decision and is
// deliberately NOT part of this plugin. Until it exists, release
// builds fail closed — that is the point. Before any release is
// published, scripts/check-release-signing.sh must pass on the APK.
const { withAppBuildGradle } = require('@expo/config-plugins')

// The packaging-task rule, shared by the JS mirror below (which the
// offline checks exercise) and the Groovy guard generated from these
// same constants. A task triggers the fail-closed guard only when it
// actually packages a release artifact:
//   - the bare `assemble` / `bundle` tasks (they build every
//     variant, release included), or
//   - a task whose name starts with assemble / bundle / package and
//     names the release variant —
// but never unit-test, Android-test or lint tasks for the release
// variant (assembleReleaseUnitTest, testReleaseUnitTest,
// lintRelease, ...): those sign nothing and must stay runnable
// without a keystore.
const RELEASE_PACKAGING_TASK_PREFIXES = ['assemble', 'bundle', 'package']
const RELEASE_PACKAGING_BARE_TASKS = ['assemble', 'bundle']
const RELEASE_PACKAGING_EXCLUSIONS = ['unittest', 'androidtest', 'lint']

// The signing-identity rule (finding N6), shared by the JS mirror
// the offline checks exercise and the Groovy guard below: keytool's
// certificate listing for the Android debug key always carries this
// subject, in the Owner and Issuer lines, whatever the locale — the
// guard forces an English keytool locale anyway.
const DEBUG_CERTIFICATE_SUBJECT = 'CN=Android Debug'

function isDebugCertificateIdentity(keytoolOutput) {
  return String(keytoolOutput).includes(DEBUG_CERTIFICATE_SUBJECT)
}

function isReleasePackagingTaskName(taskName) {
  const lower = String(taskName).toLowerCase()
  if (RELEASE_PACKAGING_BARE_TASKS.includes(lower)) {
    return true
  }
  if (RELEASE_PACKAGING_EXCLUSIONS.some((fragment) => lower.includes(fragment))) {
    return false
  }
  return (
    RELEASE_PACKAGING_TASK_PREFIXES.some((prefix) => lower.startsWith(prefix)) &&
    lower.includes('release')
  )
}

const RELEASE_SIGNING_CONFIG = `
        release {
            // Injected by plugins/with-release-signing.js (versioned).
            // Credentials come from release-signing.properties in the
            // project root (gitignored) or the SEEKER_RELEASE_*
            // environment variables. There is deliberately no fallback
            // to the debug key — see the guard at the bottom of this
            // file.
            //
            // Paths: a RELATIVE storeFile is resolved against the
            // project root (the directory holding
            // release-signing.properties — the parent of android/),
            // never against android/app/ (finding N3).
            def seekerscopeProjectRoot = rootProject.projectDir.parentFile
            def signingProps = new Properties()
            def signingPropsFile = new File(seekerscopeProjectRoot, 'release-signing.properties')
            if (signingPropsFile.exists()) {
                signingPropsFile.withInputStream { signingProps.load(it) }
            }
            def releaseProp = { String key, String envName ->
                signingProps.getProperty(key) ?: System.getenv(envName)
            }
            def releaseStoreFile = releaseProp('storeFile', 'SEEKER_RELEASE_STORE_FILE')
            if (releaseStoreFile) {
                def resolvedStoreFile = new File(releaseStoreFile)
                if (!resolvedStoreFile.isAbsolute()) {
                    resolvedStoreFile = new File(seekerscopeProjectRoot, releaseStoreFile)
                }
                storeFile resolvedStoreFile
            }
            storePassword releaseProp('storePassword', 'SEEKER_RELEASE_STORE_PASSWORD')
            keyAlias releaseProp('keyAlias', 'SEEKER_RELEASE_KEY_ALIAS')
            keyPassword releaseProp('keyPassword', 'SEEKER_RELEASE_KEY_PASSWORD')
            enableV2Signing true
            enableV3Signing true
        }
`

function buildFailClosedGuard() {
  const prefixes = RELEASE_PACKAGING_TASK_PREFIXES.map((prefix) => `'${prefix}'`).join(', ')
  const bareTasks = RELEASE_PACKAGING_BARE_TASKS.map((name) => `'${name}'`).join(', ')
  const exclusions = RELEASE_PACKAGING_EXCLUSIONS.map((fragment) => `lower.contains('${fragment}')`).join(' || ')
  return `
// SeekerScope release-signing guard, injected by
// plugins/with-release-signing.js: a release build must never be
// signed with the debug key by accident. The guard fires ONLY for
// tasks that actually package a release (assemble/bundle/package of
// the release variant, or the bare assemble/bundle tasks) — unit
// tests and lint for the release variant sign nothing and are NOT
// blocked (finding N2). When such a packaging task is requested and
// the release signing configuration is incomplete, fail here with
// the reason — including the resolved absolute keystore path
// (finding N3) — instead of producing a debug-signed APK.
gradle.taskGraph.whenReady { graph ->
    def releasePackagingPrefixes = [${prefixes}]
    def isReleasePackagingTask = { String taskName ->
        def lower = taskName.toLowerCase()
        if ([${bareTasks}].contains(lower)) {
            return true
        }
        if (${exclusions}) {
            return false
        }
        return releasePackagingPrefixes.any { prefix -> lower.startsWith(prefix) } && lower.contains('release')
    }
    def wantsRelease = graph.allTasks.any { task -> isReleasePackagingTask(task.name) }
    if (wantsRelease) {
        def releaseConfig = android.signingConfigs.release
        def missing = []
        if (releaseConfig.storeFile == null) {
            missing << 'storeFile (not configured)'
        } else if (!releaseConfig.storeFile.exists()) {
            missing << "storeFile (resolved to \${releaseConfig.storeFile.absolutePath}, which does not exist)"
        }
        if (!releaseConfig.storePassword) missing << 'storePassword'
        if (!releaseConfig.keyAlias) missing << 'keyAlias'
        if (!releaseConfig.keyPassword) missing << 'keyPassword'
        if (!missing.isEmpty()) {
            throw new GradleException('SeekerScope release signing is not configured (missing: ' + missing.join(', ') + '). Provide release-signing.properties in the project root or the SEEKER_RELEASE_* environment variables; a relative storeFile is resolved against the project root. Refusing to build a release that would fall back to the debug key.')
        }
        // Identity check (finding N6): existence is not identity. A
        // debug keystore copied to the release path passes every
        // check above and would sign the release with the debug
        // certificate — exactly the v1.3.6 condition — so verify the
        // configured keystore's certificate with keytool and refuse
        // the debug identity by name.
        def keytoolFile = new File(System.getProperty('java.home'), 'bin/keytool')
        if (!keytoolFile.exists()) {
            throw new GradleException('SeekerScope release signing identity check could not run: keytool not found at ' + keytoolFile.absolutePath + '. Refusing to build a release whose signing identity is unverified.')
        }
        def keytoolCommand = [keytoolFile.absolutePath, '-J-Duser.language=en', '-J-Duser.country=US', '-list', '-v', '-keystore', releaseConfig.storeFile.absolutePath, '-storepass', String.valueOf(releaseConfig.storePassword), '-alias', String.valueOf(releaseConfig.keyAlias)]
        def keytoolProcess = new ProcessBuilder(keytoolCommand).redirectErrorStream(true).start()
        def keytoolOutput = keytoolProcess.inputStream.getText('UTF-8')
        keytoolProcess.waitFor()
        if (keytoolProcess.exitValue() != 0) {
            throw new GradleException('SeekerScope release signing identity check failed: keytool could not read the configured keystore (exit ' + keytoolProcess.exitValue() + '). Check storeFile, storePassword and keyAlias in release-signing.properties or the SEEKER_RELEASE_* environment variables. Refusing to build a release whose signing identity is unverified.')
        }
        if (keytoolOutput.contains('${DEBUG_CERTIFICATE_SUBJECT}')) {
            throw new GradleException('SeekerScope release signing identity check failed: the configured keystore at ' + releaseConfig.storeFile.absolutePath + ' holds the Android DEBUG certificate (${DEBUG_CERTIFICATE_SUBJECT}). A release signed with it is the v1.3.6 condition — Play rejects it and there is no update path. Configure the real release keystore. Refusing to build.')
        }
    }
}
`
}

const FAIL_CLOSED_GUARD = buildFailClosedGuard()

function withReleaseSigning(config) {
  return withAppBuildGradle(config, (config) => {
    let contents = config.modResults.contents
    if (contents.includes('plugins/with-release-signing.js')) {
      return config
    }
    if (!/signingConfigs\s*\{/.test(contents)) {
      throw new Error('with-release-signing: signingConfigs block not found in app/build.gradle')
    }
    contents = contents.replace(/signingConfigs\s*\{/, (match) => `${match}${RELEASE_SIGNING_CONFIG}`)
    // Point the release build type at the release signing config. The
    // anchor is the release block itself, so the debug build type
    // keeps its debug signing.
    const releaseWired = contents.replace(
      /(release\s*\{[^}]*?)signingConfig signingConfigs\.debug/,
      '$1signingConfig signingConfigs.release',
    )
    if (releaseWired === contents) {
      throw new Error('with-release-signing: release build type signingConfig not found in app/build.gradle')
    }
    contents = releaseWired + FAIL_CLOSED_GUARD
    config.modResults.contents = contents
    return config
  })
}

module.exports = withReleaseSigning
// Exported for scripts/check-release-signing-guard.mts: the offline
// checks exercise the SAME matcher definition and generated guard
// text that prebuild injects, not a copy of them.
module.exports.isReleasePackagingTaskName = isReleasePackagingTaskName
module.exports.isDebugCertificateIdentity = isDebugCertificateIdentity
module.exports.DEBUG_CERTIFICATE_SUBJECT = DEBUG_CERTIFICATE_SUBJECT
module.exports.RELEASE_PACKAGING_TASK_PREFIXES = RELEASE_PACKAGING_TASK_PREFIXES
module.exports.RELEASE_SIGNING_CONFIG = RELEASE_SIGNING_CONFIG
module.exports.FAIL_CLOSED_GUARD = FAIL_CLOSED_GUARD
