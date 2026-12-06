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
//   - a fail-closed guard: when a release task is in the Gradle
//     task graph and the release keystore or any credential is
//     missing, the build throws with a clear message instead of
//     ever falling back to the debug key.
//
// Creating the actual release keystore is a user decision and is
// deliberately NOT part of this plugin. Until it exists, release
// builds fail closed — that is the point. Before any release is
// published, scripts/check-release-signing.sh must pass on the APK.
const { withAppBuildGradle } = require('@expo/config-plugins')

const RELEASE_SIGNING_CONFIG = `
        release {
            // Injected by plugins/with-release-signing.js (versioned).
            // Credentials come from release-signing.properties in the
            // project root (gitignored) or the SEEKER_RELEASE_*
            // environment variables. There is deliberately no fallback
            // to the debug key — see the guard at the bottom of this
            // file.
            def signingProps = new Properties()
            def signingPropsFile = rootProject.file('../release-signing.properties')
            if (signingPropsFile.exists()) {
                signingPropsFile.withInputStream { signingProps.load(it) }
            }
            def releaseProp = { String key, String envName ->
                signingProps.getProperty(key) ?: System.getenv(envName)
            }
            def releaseStoreFile = releaseProp('storeFile', 'SEEKER_RELEASE_STORE_FILE')
            if (releaseStoreFile) {
                storeFile file(releaseStoreFile)
            }
            storePassword releaseProp('storePassword', 'SEEKER_RELEASE_STORE_PASSWORD')
            keyAlias releaseProp('keyAlias', 'SEEKER_RELEASE_KEY_ALIAS')
            keyPassword releaseProp('keyPassword', 'SEEKER_RELEASE_KEY_PASSWORD')
            enableV2Signing true
            enableV3Signing true
        }
`

const FAIL_CLOSED_GUARD = `
// SeekerScope release-signing guard, injected by
// plugins/with-release-signing.js: a release build must never be
// signed with the debug key by accident. When a release task is
// requested and the release signing configuration is incomplete,
// fail here with the reason instead of producing a debug-signed APK.
gradle.taskGraph.whenReady { graph ->
    def wantsRelease = graph.allTasks.any { task -> task.name.toLowerCase().contains('release') }
    if (wantsRelease) {
        def releaseConfig = android.signingConfigs.release
        def missing = []
        if (releaseConfig.storeFile == null || !releaseConfig.storeFile.exists()) {
            missing << 'storeFile (an existing keystore file)'
        }
        if (!releaseConfig.storePassword) missing << 'storePassword'
        if (!releaseConfig.keyAlias) missing << 'keyAlias'
        if (!releaseConfig.keyPassword) missing << 'keyPassword'
        if (!missing.isEmpty()) {
            throw new GradleException('SeekerScope release signing is not configured (missing: ' + missing.join(', ') + '). Provide release-signing.properties in the project root or the SEEKER_RELEASE_* environment variables. Refusing to build a release that would fall back to the debug key.')
        }
    }
}
`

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
