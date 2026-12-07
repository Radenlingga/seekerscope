// Offline checks for the Solana RPC cluster URL validation. Run
// with:
//   node scripts/check-cluster-url.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Accio's deepening round (finding N4) showed the cluster RPC URL
// was free text end to end: no validation on edit, no validation on
// load. With cleartext allowed to private addresses at all, a
// public http:// RPC would have worked — and every balance, token
// account and blockhash the app displays would come from whoever
// runs that RPC (state spoofing). The validator here applies the
// same policy as the CoinGecko base URL: https for remote hosts,
// http only for localhost / private ranges, valid URL shape. These
// checks pin the validator, the stored-value resolution, and the
// enforcement call sites in the cluster store.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { resolveStoredClusterUrl, validateClusterUrl } =
  await import('../src/features/cluster/data-access/cluster-url.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

check('https RPC URLs are accepted and normalized', () => {
  assert.equal(validateClusterUrl('https://api.mainnet-beta.solana.com'), 'https://api.mainnet-beta.solana.com')
  assert.equal(validateClusterUrl('  https://rpc.example.com/  '), 'https://rpc.example.com')
  assert.equal(validateClusterUrl('https://rpc.example.com:8443/solana'), 'https://rpc.example.com:8443/solana')
})

check('http RPC URLs to local / private addresses are accepted', () => {
  assert.equal(validateClusterUrl('http://localhost:8899'), 'http://localhost:8899')
  assert.equal(validateClusterUrl('http://127.0.0.1:8899'), 'http://127.0.0.1:8899')
  assert.equal(validateClusterUrl('http://192.168.1.20:8899'), 'http://192.168.1.20:8899')
  assert.equal(validateClusterUrl('http://10.0.0.8:8899'), 'http://10.0.0.8:8899')
})

check('http RPC URLs to PUBLIC hosts are rejected (the N4 core case)', () => {
  assert.equal(validateClusterUrl('http://203.0.113.9:8899'), undefined)
  assert.equal(validateClusterUrl('http://rpc.evil.example'), undefined)
  assert.equal(validateClusterUrl('http://api.mainnet-beta.solana.com'), undefined)
})

check('non-URL input and non-http(s) schemes are rejected', () => {
  assert.equal(validateClusterUrl('not a url'), undefined)
  assert.equal(validateClusterUrl('api.mainnet-beta.solana.com'), undefined)
  assert.equal(validateClusterUrl('ws://203.0.113.9:8900'), undefined)
  assert.equal(validateClusterUrl('ftp://example.com/rpc'), undefined)
})

check('an empty URL is valid input and means the cluster is disabled', () => {
  assert.equal(validateClusterUrl(''), '')
  assert.equal(validateClusterUrl('   '), '')
})

check('stored URLs resolve through the same validation at load', () => {
  const fallback = 'https://api.mainnet-beta.solana.com'
  assert.equal(resolveStoredClusterUrl(undefined, fallback), fallback)
  assert.equal(resolveStoredClusterUrl('https://rpc.example.com', fallback), 'https://rpc.example.com')
  assert.equal(resolveStoredClusterUrl('http://192.168.1.20:8899', fallback), 'http://192.168.1.20:8899')
  assert.equal(resolveStoredClusterUrl('', 'https://api.devnet.solana.com'), '')
  // A public http RPC stored by an older unvalidated version falls
  // back to the default instead of being resurrected.
  assert.equal(resolveStoredClusterUrl('http://203.0.113.9:8899', fallback), fallback)
  assert.equal(resolveStoredClusterUrl('garbage', fallback), fallback)
})

check('the cluster store enforces validation on update AND on load', () => {
  const storeSource = readFileSync(
    new URL('../src/features/cluster/data-access/cluster-store.ts', import.meta.url),
    'utf8',
  )
  assert.ok(storeSource.includes('validateClusterUrl(url)'), 'updateClusterUrl validates before applying')
  assert.ok(
    storeSource.includes('resolveStoredClusterUrl(storedCluster?.url, cluster.url)'),
    'normalizeState re-validates stored URLs',
  )
  assert.ok(storeSource.includes('if (validated === undefined)'), 'updateClusterUrl rejects without touching state')
})

check('the settings screen surfaces the rejection with the shared i18n key', () => {
  const screenSource = readFileSync(
    new URL('../src/features/settings/settings-feature-cluster.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(screenSource.includes("t('settings.clusterUrlRejected')"), 'rejection message comes from the dictionaries')
  assert.ok(screenSource.includes('if (!accepted)'), 'screen branches on the store result')
  const i18n = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
  const locales = readFileSync(new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url), 'utf8')
  assert.equal((i18n.match(/settings\.clusterUrlRejected/g) ?? []).length, 2, 'en + id dictionaries carry the key')
  assert.equal(
    (locales.match(/settings\.clusterUrlRejected/g) ?? []).length,
    6,
    'the other six dictionaries carry the key',
  )
})

console.log(`\n${passed} cluster URL checks passed`)
