// Offline checks for the CoinGecko proxy token's secure storage
// and legacy migration. Run with:
//   node scripts/check-proxy-token-storage.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Accio's sweep (finding N12) found the proxy access token stored
// as plaintext in MMKV (createMMKV without an encryption key). The
// token now lives in expo-secure-store (platform keystore), and the
// storage module migrates a legacy plaintext value on first load.
// These checks drive the storage logic with in-memory fakes —
// including the failure cases, where the migration must never lose
// the token and never fall back to a plaintext write — and pin the
// wiring in the store.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const {
  PROXY_TOKEN_SECURE_KEY,
  clearProxyToken,
  loadProxyToken,
  persistProxyToken,
  persistProxyTokenClear,
  saveProxyToken,
} = await import('../src/features/markets/data-access/coingecko-proxy-token-storage.ts')

let passed = 0
async function check(name: string, fn: () => Promise<void>) {
  await fn()
  passed += 1
  console.log(`ok - ${name}`)
}

function fakeSecure(initial?: string, options?: { failDelete?: boolean; failSet?: boolean }) {
  const state = { value: initial ?? null, deleted: false }
  return {
    state,
    delete: async (_key: string) => {
      if (options?.failDelete) {
        throw new Error('keystore unavailable')
      }
      state.value = null
      state.deleted = true
    },
    get: async (_key: string) => state.value,
    set: async (_key: string, value: string) => {
      if (options?.failSet) {
        throw new Error('keystore unavailable')
      }
      state.value = value
    },
  }
}

function fakeLegacy(initial?: string) {
  const state = { value: initial, removed: false }
  return {
    state,
    get: () => state.value,
    remove: () => {
      state.value = undefined
      state.removed = true
    },
  }
}

await check('a secure value is returned as-is when no legacy copy exists', async () => {
  const secure = fakeSecure('token-secure')
  const legacy = fakeLegacy(undefined)
  assert.equal(await loadProxyToken(secure, legacy), 'token-secure')
  assert.equal(legacy.state.removed, false)
})

await check('a secure value wins and a stale legacy plaintext copy is deleted', async () => {
  const secure = fakeSecure('token-secure')
  const legacy = fakeLegacy('token-old-plaintext')
  assert.equal(await loadProxyToken(secure, legacy), 'token-secure')
  assert.equal(legacy.state.removed, true, 'the plaintext copy must not survive')
})

await check('a legacy-only value migrates into secure storage and the plaintext is deleted', async () => {
  const secure = fakeSecure(undefined)
  const legacy = fakeLegacy('token-legacy')
  assert.equal(await loadProxyToken(secure, legacy), 'token-legacy')
  assert.equal(secure.state.value, 'token-legacy', 'value copied into secure storage')
  assert.equal(legacy.state.removed, true, 'plaintext copy deleted after a successful migration')
})

await check('a failed migration keeps the legacy copy so the next launch retries', async () => {
  const secure = fakeSecure(undefined, { failSet: true })
  const legacy = fakeLegacy('token-legacy')
  assert.equal(await loadProxyToken(secure, legacy), 'token-legacy', 'the session still gets the value')
  assert.equal(legacy.state.removed, false, 'plaintext copy kept for the retry — never lose the token')
})

await check('no value anywhere loads as empty', async () => {
  assert.equal(await loadProxyToken(fakeSecure(undefined), fakeLegacy(undefined)), '')
})

await check('saving writes to secure storage, trims, and removes any plaintext copy', async () => {
  const secure = fakeSecure(undefined)
  const legacy = fakeLegacy('token-old-plaintext')
  await saveProxyToken(secure, legacy, '  token-new  ')
  assert.equal(secure.state.value, 'token-new')
  assert.equal(legacy.state.removed, true)
})

await check('saving an empty value clears both stores', async () => {
  const secure = fakeSecure('token-secure')
  const legacy = fakeLegacy('token-old-plaintext')
  await saveProxyToken(secure, legacy, '   ')
  assert.equal(secure.state.value, null)
  assert.equal(legacy.state.removed, true)
})

await check('clearing removes both stores', async () => {
  const secure = fakeSecure('token-secure')
  const legacy = fakeLegacy('token-old-plaintext')
  await clearProxyToken(secure, legacy)
  assert.equal(secure.state.value, null)
  assert.equal(secure.state.deleted, true)
  assert.equal(legacy.state.removed, true)
})

await check('the Settings save path reports success when the token persists', async () => {
  const secure = fakeSecure(undefined)
  const legacy = fakeLegacy('token-old-plaintext')
  assert.equal(await persistProxyToken(secure, legacy, 'token-new'), true)
  assert.equal(secure.state.value, 'token-new')
  assert.equal(legacy.state.removed, true)
})

await check(
  'the Settings save path reports failure when the secure write fails, without a plaintext fallback',
  async () => {
    const secure = fakeSecure(undefined, { failSet: true })
    const legacy = fakeLegacy(undefined)
    // Must resolve false, not throw — the Settings screen awaits this
    // result to decide whether it may show "Saved" (finding N14).
    assert.equal(await persistProxyToken(secure, legacy, 'token-new'), false)
    assert.equal(secure.state.value, null, 'nothing reached secure storage')
    assert.equal(legacy.state.value, undefined, 'the token is never written to plaintext as a fallback')
  },
)

await check('the Settings save path reports an empty-token clear truthfully on success and failure', async () => {
  const okSecure = fakeSecure('token-secure')
  const okLegacy = fakeLegacy('token-old-plaintext')
  assert.equal(await persistProxyToken(okSecure, okLegacy, '   '), true)
  assert.equal(okSecure.state.value, null)
  const badSecure = fakeSecure('token-secure', { failDelete: true })
  assert.equal(await persistProxyToken(badSecure, fakeLegacy(undefined), ''), false)
})

await check('the reset clear path reports success and failure', async () => {
  const okSecure = fakeSecure('token-secure')
  assert.equal(await persistProxyTokenClear(okSecure, fakeLegacy('token-old-plaintext')), true)
  assert.equal(okSecure.state.value, null)
  const badSecure = fakeSecure('token-secure', { failDelete: true })
  assert.equal(await persistProxyTokenClear(badSecure, fakeLegacy(undefined)), false)
  assert.equal(badSecure.state.value, 'token-secure', 'a failed delete leaves the stored token in place')
})

// A secure fake whose set (or delete) completes only when the
// test releases it, so two persists can be held in flight together
// with a controlled completion order (finding N66).
function fakeSecureGated(initial: string | undefined, gated: 'set' | 'delete') {
  const state = { value: initial ?? null }
  let release: (() => void) | undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  return {
    state,
    release: () => release?.(),
    delete: async (_key: string) => {
      if (gated === 'delete') {
        await gate
      }
      state.value = null
    },
    get: async (_key: string) => state.value,
    set: async (_key: string, value: string) => {
      if (gated === 'set') {
        await gate
      }
      state.value = value
    },
  }
}

await check('a save issued before a reset cannot resurrect the token, however the writes complete', async () => {
  const secure = fakeSecureGated(undefined, 'set')
  const legacy = fakeLegacy(undefined)
  // The user taps Save, then Reset while the save's secure write
  // is still in flight, and the delete is free to complete first —
  // the exact F5-3 interleaving. Issued in that order, the reset
  // must be the durable result.
  const save = persistProxyToken(secure, legacy, 'token-new')
  const clear = persistProxyTokenClear(secure, legacy)
  secure.release()
  assert.equal(await save, true)
  assert.equal(await clear, true)
  assert.equal(secure.state.value, null, 'the later reset wins — the token stays cleared')
  assert.equal(await loadProxyToken(secure, legacy), '', 'and the next launch does not load it back')
})

await check('a reset issued before a save cannot erase the saved token, however the writes complete', async () => {
  const secure = fakeSecureGated('token-old', 'delete')
  const legacy = fakeLegacy(undefined)
  // The mirror race: Reset first with a slow delete, then Save —
  // the delete must not land after the set and erase the token
  // the user's last action saved.
  const clear = persistProxyTokenClear(secure, legacy)
  const save = persistProxyToken(secure, legacy, 'token-new')
  secure.release()
  assert.equal(await clear, true)
  assert.equal(await save, true)
  assert.equal(secure.state.value, 'token-new', 'the later save wins')
  assert.equal(await loadProxyToken(secure, legacy), 'token-new')
})

await check('a plain save through the wrappers round-trips through the next load', async () => {
  const secure = fakeSecure(undefined)
  const legacy = fakeLegacy(undefined)
  assert.equal(await persistProxyToken(secure, legacy, 'token-roundtrip'), true)
  assert.equal(await loadProxyToken(secure, legacy), 'token-roundtrip')
})

await check('the store wiring keeps the token out of plaintext MMKV', () => {
  const storeSource = readFileSync(
    new URL('../src/features/markets/data-access/coingecko-store.ts', import.meta.url),
    'utf8',
  )
  assert.ok(storeSource.includes("from 'expo-secure-store'"), 'store reads/writes the platform secure storage')
  assert.ok(storeSource.includes('loadProxyToken('), 'store loads (and migrates) the token at startup')
  assert.ok(storeSource.includes('persistProxyToken('), 'store saves through the result-reporting storage path')
  assert.ok(
    storeSource.includes('return persistProxyToken('),
    'the store setter returns the persistence result for the UI to await (finding N14)',
  )
  assert.ok(
    !storeSource.includes('void saveProxyToken('),
    'the token save is never fire-and-forget anymore (finding N14)',
  )
  const settingsSource = readFileSync(
    new URL('../src/features/settings/settings-feature-coingecko.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(
    settingsSource.includes('await setCoingeckoProxyToken('),
    'Settings awaits the token save before it may show Saved (finding N14)',
  )
  assert.ok(
    settingsSource.includes('await resetCoingeckoBaseUrl()'),
    'Settings awaits the reset (which clears the token) the same way (finding N14)',
  )
  assert.ok(
    settingsSource.includes("t('settings.proxyTokenSaveFailed')"),
    'Settings shows the visible save-failure state from the i18n key (finding N14)',
  )
  assert.ok(!storeSource.includes('storage.set(PROXY_TOKEN_STORAGE_KEY'), 'the token is never written to MMKV')
  assert.ok(
    !storeSource.includes('getString(PROXY_TOKEN_STORAGE_KEY) ?? '),
    'the token is not read back from MMKV as its home',
  )
  const pkg = readFileSync(new URL('../package.json', import.meta.url), 'utf8')
  assert.ok(pkg.includes('"expo-secure-store"'), 'expo-secure-store is a declared dependency')
  assert.ok(
    PROXY_TOKEN_SECURE_KEY.length > 0 && !PROXY_TOKEN_SECURE_KEY.includes(':'),
    'secure key is SecureStore-safe',
  )
})

console.log(`\n${passed} proxy token storage checks passed`)
