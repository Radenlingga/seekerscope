// Offline checks for the trending-pool listing gate. Run with:
//   node scripts/check-pool-identity.mts
// Exits non-zero on the first failed assertion.
//
// Finding N77 (user order 2026-12-09, extending the N75 rule to
// Crypto): every Markets list carries only what supports Solana
// and can be swapped. Stocks and Commodities got that gate in
// N75 (onlySwappable); the Crypto tab's catalog half needs none
// (every catalog entry carries a verified mint), but its
// trending pools are provider rows whose base token the provider
// did not always identify as a Solana mint — those rows parsed
// with baseMint undefined, stayed listed, and could only answer
// a tap with the not-tradable explanation (the N68 treatment).
// Now the pools fetch passes its parsed rows through
// onlyIdentifiedPools on both of its paths, and an unidentified
// pool never reaches the table. Verified live 2026-12-09 through
// the real modules, both directions: the trending page carried
// 20 pools and all 20 were identified, so the gate changes no
// live row today — these checks pin the unidentified case
// offline, through the real fetch, with a stubbed provider.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { onlyIdentifiedPools } = await import('../src/features/markets/util/pool-identity.ts')
const { fetchTrendingPools } = await import('../src/features/markets/data-access/coingecko-client.ts')

let passed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed += 1
  console.log(`ok - ${name}`)
}

function pool(id: string, baseMint?: string) {
  return { baseMint, baseSymbol: 'TOK', id, name: `Pool ${id}` }
}

check('only identified pools are listed, in their order (N77)', () => {
  const pools = [pool('a', 'MintA'), pool('b'), pool('c', 'MintC'), pool('d')]
  assert.deepEqual(
    onlyIdentifiedPools(pools).map((entry) => entry.id),
    ['a', 'c'],
    'the two pools with an identified Solana base mint stay, in order; the rest are gone',
  )
  assert.deepEqual(onlyIdentifiedPools([pool('x'), pool('y')]), [], 'a page of unidentified pools lists nothing')
  assert.deepEqual(onlyIdentifiedPools([]), [], 'an empty page stays empty')
})

check('the gate decides by the base mint alone — an identified pool with no price stays (N77)', () => {
  const unpriced = { ...pool('a', 'MintA'), priceUsd: undefined }
  assert.deepEqual(
    onlyIdentifiedPools([unpriced]).map((entry) => entry.id),
    ['a'],
    'a missing price is the honest blank (N36), not a listing failure — the mint is the criterion',
  )
})

const BASE = 'https://proxy.example.com/api/v3'
const MINT = 'So11111111111111111111111111111111111111112'

let primaryPayload: unknown
let fallbackPayload: unknown

function jsonResponse(data: unknown) {
  return { json: async () => data, ok: true, status: 200 }
}

const stubFetch = async (input: unknown): Promise<unknown> => {
  const url = String(input)
  if (url.includes('api.geckoterminal.com')) {
    return jsonResponse(fallbackPayload)
  }
  if (url.includes('/onchain/networks/solana/trending_pools')) {
    return jsonResponse(primaryPayload)
  }
  throw new Error(`unexpected URL in stub fetch: ${url}`)
}

const poolEntry = (id: string, name: string, baseTokenId?: string) => ({
  attributes: {
    base_token_price_usd: '1.5',
    name,
    price_change_percentage: { h24: '1.5' },
    reserve_in_usd: '1000',
    volume_usd: { h24: '500' },
  },
  id,
  relationships: baseTokenId ? { base_token: { data: { id: baseTokenId } } } : {},
})

const identifiedEntry = poolEntry('solana_pool1', 'SOL / USDC', `solana_${MINT}`)
const otherNetworkEntry = poolEntry('pool2', 'WETH / USDC', 'eth_0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2')
const noRelationshipEntry = poolEntry('pool3', 'MYSTERY / SOL')

const originalFetch = globalThis.fetch
globalThis.fetch = stubFetch as typeof fetch

try {
  await check('the fetch lists only the pool whose base token is an identified Solana mint (N77)', async () => {
    primaryPayload = { data: [identifiedEntry, otherNetworkEntry, noRelationshipEntry] }
    const pools = await fetchTrendingPools(BASE)
    assert.equal(pools.length, 1, 'the other-network pool and the relationshipless pool are gone')
    assert.equal(pools[0].baseMint, MINT, 'the surviving pool keeps its identified mint')
    assert.equal(pools[0].name, 'SOL / USDC')
  })

  await check('the GeckoTerminal fallback is gated the same way (N77)', async () => {
    primaryPayload = { data: [] }
    fallbackPayload = { data: [otherNetworkEntry, identifiedEntry] }
    const pools = await fetchTrendingPools(BASE)
    assert.equal(pools.length, 1)
    assert.equal(pools[0].baseMint, MINT)
  })

  await check(
    'a primary page of only unidentified pools counts as no listable pools — the fallback gets its turn (N77)',
    async () => {
      primaryPayload = { data: [otherNetworkEntry, noRelationshipEntry] }
      fallbackPayload = { data: [identifiedEntry] }
      const pools = await fetchTrendingPools(BASE)
      assert.equal(pools.length, 1, 'the gate runs before the empty check, so the fallback still serves the list')
      assert.equal(pools[0].baseMint, MINT)
    },
  )
} finally {
  globalThis.fetch = originalFetch
}

await check('the wiring: the gate decides by baseMint and closes both fetch paths (N77)', () => {
  const utilSource = readFileSync(new URL('../src/features/markets/util/pool-identity.ts', import.meta.url), 'utf8')
  assert.ok(
    utilSource.includes('pool.baseMint !== undefined'),
    'the gate keeps exactly the pools with an identified base mint',
  )
  const clientSource = readFileSync(
    new URL('../src/features/markets/data-access/coingecko-client.ts', import.meta.url),
    'utf8',
  )
  assert.ok(
    clientSource.includes('const pools = onlyIdentifiedPools(parseTrendingPools(json))'),
    'the primary path passes its parsed pools through the gate',
  )
  assert.ok(
    clientSource.includes('return onlyIdentifiedPools(parseTrendingPools(asRecord(response.data)))'),
    'the fallback path passes its parsed pools through the gate',
  )
})

console.log(`\n${passed} pool identity checks passed`)
