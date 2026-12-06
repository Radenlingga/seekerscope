// Offline checks for the cluster-scoped query keys and the
// cluster-change invalidation pass. Run with:
//   node scripts/check-cluster-query-keys.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Accio's sweep (finding N11) found the query client is a module
// singleton with no invalidation on cluster change, and two
// mint-scoped keys — ['mint-checks', mint] and ['mint-decimals',
// mint], both with a 300-second staleTime — that did not carry the
// cluster, unlike the balance / token-account keys which follow the
// [head, cluster.id, cluster.url, subject] pattern. After switching
// clusters the token checker's safety verdict and the decimals used
// to parse deep-linked amounts could describe the previous cluster
// for up to five minutes. These checks pin the key builders, the
// invalidation behavior against a real QueryClient, and the wiring
// in the hooks and the cluster provider.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { QueryClient } = await import('@tanstack/react-query')
const { CLUSTER_SCOPED_QUERY_HEADS, invalidateClusterScopedQueries, mintChecksQueryKey, mintDecimalsQueryKey } =
  await import('../src/features/cluster/data-access/cluster-query-keys.ts')

let passed = 0
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1
      console.log(`ok - ${name}`)
    })
}

const mainnet = { id: 'solana:mainnet', url: 'https://api.mainnet-beta.solana.com' }
const devnet = { id: 'solana:devnet', url: 'https://api.devnet.solana.com' }
const MINT = 'So11111111111111111111111111111111111111112'

await check('mint keys follow the established cluster pattern', () => {
  assert.deepEqual(mintChecksQueryKey(mainnet as never, MINT), ['mint-checks', mainnet.id, mainnet.url, MINT])
  assert.deepEqual(mintDecimalsQueryKey(mainnet as never, MINT), ['mint-decimals', mainnet.id, mainnet.url, MINT])
})

await check('the same mint on two clusters produces different keys', () => {
  assert.notDeepEqual(mintChecksQueryKey(mainnet as never, MINT), mintChecksQueryKey(devnet as never, MINT))
  assert.notDeepEqual(mintDecimalsQueryKey(mainnet as never, MINT), mintDecimalsQueryKey(devnet as never, MINT))
  // Same cluster id but an edited RPC URL is also a different key:
  // the data comes from that URL, not from the id.
  const edited = { id: mainnet.id, url: 'https://rpc.example.com' }
  assert.notDeepEqual(mintChecksQueryKey(mainnet as never, MINT), mintChecksQueryKey(edited as never, MINT))
})

await check('the same mint on the same cluster produces a stable key', () => {
  assert.deepEqual(mintChecksQueryKey(mainnet as never, MINT), mintChecksQueryKey({ ...mainnet } as never, MINT))
  assert.deepEqual(mintDecimalsQueryKey(devnet as never, MINT), mintDecimalsQueryKey(devnet as never, MINT))
})

await check('invalidation covers exactly the cluster-scoped heads', () => {
  const calls: unknown[] = []
  const fake = {
    invalidateQueries: (options: unknown) => {
      calls.push(options)
    },
  }
  invalidateClusterScopedQueries(fake)
  assert.deepEqual(
    calls,
    CLUSTER_SCOPED_QUERY_HEADS.map((head) => ({ queryKey: [head] })),
  )
  // Cluster-independent families are not in the list: CoinGecko
  // (base-URL keyed), Jupiter quotes (external API), and the SKR /
  // genesis checks (fixed mainnet RPC by design).
  for (const excluded of ['coingecko', 'jupiter', 'get-primary-skr-domain', 'has-seeker-genesis-token']) {
    assert.ok(!CLUSTER_SCOPED_QUERY_HEADS.includes(excluded as never), `${excluded} must not be invalidated`)
  }
})

await check('a real QueryClient invalidates cluster data but leaves CoinGecko data fresh', async () => {
  const client = new QueryClient()
  const balanceKey = ['get-balance', mainnet.id, mainnet.url, 'addr']
  const checksKey = mintChecksQueryKey(mainnet as never, MINT)
  const decimalsKey = mintDecimalsQueryKey(mainnet as never, MINT)
  const coingeckoKey = ['coingecko', 'sol-price', 'https://api.coingecko.com/api/v3']
  for (const key of [balanceKey, checksKey, decimalsKey, coingeckoKey]) {
    client.setQueryData(key, { seeded: true })
  }
  invalidateClusterScopedQueries(client)
  for (const key of [balanceKey, checksKey, decimalsKey]) {
    assert.equal(client.getQueryState(key)?.isInvalidated, true, `${key[0]} must be invalidated`)
  }
  assert.equal(client.getQueryState(coingeckoKey)?.isInvalidated, false, 'CoinGecko data is cluster-independent')
})

await check('the two mint hooks build their keys from the cluster', () => {
  const checksSource = readFileSync(
    new URL('../src/features/markets/data-access/use-mint-checks.ts', import.meta.url),
    'utf8',
  )
  assert.ok(checksSource.includes('mintChecksQueryKey(cluster, mint)'), 'mint checks use the shared key builder')
  assert.ok(!checksSource.includes("['mint-checks', mint]"), 'the unscoped mint-checks key is gone')
  const decimalsSource = readFileSync(
    new URL('../src/features/swap/data-access/use-mint-decimals.ts', import.meta.url),
    'utf8',
  )
  assert.ok(decimalsSource.includes('mintDecimalsQueryKey(cluster, mint)'), 'mint decimals use the shared key builder')
  assert.ok(!decimalsSource.includes("['mint-decimals', mint]"), 'the unscoped mint-decimals key is gone')
})

await check('the previously correct keys still carry the cluster (audit pin)', () => {
  for (const file of ['use-get-balance.ts', 'use-get-token-accounts.ts', 'use-get-transaction-signatures.ts']) {
    const source = readFileSync(new URL(`../src/features/wallet/data-access/${file}`, import.meta.url), 'utf8')
    assert.ok(source.includes('cluster.id, cluster.url'), `${file} keeps cluster.id and cluster.url in its key`)
  }
})

await check('the cluster provider invalidates when the active cluster changes', () => {
  const providerSource = readFileSync(
    new URL('../src/features/cluster/data-access/cluster-provider.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(
    providerSource.includes('invalidateClusterScopedQueries(queryClient)'),
    'provider runs the invalidation pass',
  )
  assert.ok(providerSource.includes('previousClusterRef'), 'the first mount is not treated as a change')
})

console.log(`\n${passed} cluster query key checks passed`)
