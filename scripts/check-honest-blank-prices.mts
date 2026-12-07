// Offline checks for the honest-blank price rule. Run with:
//   node scripts/check-honest-blank-prices.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N36 (latent, Accio): coingecko-client.ts states its own
// rule in the catalog parser — a field missing from the response
// "stays absent (their price renders as an honest blank, never an
// invented number)" — but five lines elsewhere in the same file
// broke it with `?? 0`: the trending pool price, reserve and 24h
// volume, and the token-info price in both parsers (onchain and
// coin detail). A field the provider did not send could print as
// $0.00 / $0.000000 as if it were a real price. Accio measured 20
// live trending Solana pools and none was missing the fields, so
// this is an inconsistency, not an observed failure; it is fixed by
// aligning the five lines with the file's own rule — the fields
// parse as undefined, their types become optional like the file's
// other optional fields, and the renderers show the same honest
// dash the neighbouring rows already use. These checks drive the
// exported fetch functions through a stubbed provider: payloads
// missing the fields must yield undefined (never 0), and complete
// payloads must parse byte-identically to before.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { fetchTokenInfo, fetchTokenInfoById, fetchTrendingPools } = await import(
  '../src/features/markets/data-access/coingecko-client.ts'
)

let passed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const BASE = 'https://proxy.example.com/api/v3'
const MINT = 'So11111111111111111111111111111111111111112'

let trendingPayload: unknown
let tokenPayload: unknown
let coinPayload: unknown

function jsonResponse(data: unknown) {
  return { json: async () => data, ok: true, status: 200 }
}

const stubFetch = async (input: unknown): Promise<unknown> => {
  const url = String(input)
  if (url.includes('/onchain/networks/solana/trending_pools')) {
    return jsonResponse(trendingPayload)
  }
  if (url.includes('/onchain/networks/solana/tokens/')) {
    return jsonResponse(tokenPayload)
  }
  if (url.includes('/coins/')) {
    return jsonResponse(coinPayload)
  }
  throw new Error(`unexpected URL in stub fetch: ${url}`)
}

const poolEntry = (attributes: Record<string, unknown>) => ({
  data: [
    {
      attributes: { name: 'SOL / USDC', ...attributes },
      id: 'solana_pool1',
      relationships: { base_token: { data: { id: `solana_${MINT}` } } },
    },
  ],
})

const originalFetch = globalThis.fetch
globalThis.fetch = stubFetch as typeof fetch

try {
  await check('a trending pool missing price, reserve, and volume parses all three as absent, not 0', async () => {
    trendingPayload = poolEntry({ price_change_percentage: { h24: '1.5' } })
    const pools = await fetchTrendingPools(BASE)
    assert.equal(pools.length, 1)
    assert.equal(pools[0].priceUsd, undefined)
    assert.equal(pools[0].reserveUsd, undefined)
    assert.equal(pools[0].volume24hUsd, undefined)
    // The fields that WERE sent still parse.
    assert.equal(pools[0].change24h, 1.5)
    assert.equal(pools[0].baseMint, MINT)
  })

  await check('a complete trending pool payload parses exactly as before', async () => {
    trendingPayload = poolEntry({
      base_token_price_usd: '0.00002184',
      price_change_percentage: { h24: '2.5' },
      reserve_in_usd: '123456.78',
      volume_usd: { h24: '98765.43' },
    })
    const pools = await fetchTrendingPools(BASE)
    assert.equal(pools[0].priceUsd, 0.00002184)
    assert.equal(pools[0].reserveUsd, 123456.78)
    assert.equal(pools[0].volume24hUsd, 98765.43)
    assert.equal(pools[0].change24h, 2.5)
  })

  await check('onchain token info missing its price parses the price as absent, not 0', async () => {
    tokenPayload = {
      data: {
        attributes: { decimals: 9, fdv_usd: '1000000', name: 'Wrapped SOL', symbol: 'SOL' },
      },
    }
    const info = await fetchTokenInfo(BASE, MINT)
    assert.equal(info.priceUsd, undefined)
    assert.equal(info.fdvUsd, 1000000)
    assert.equal(info.decimals, 9)
  })

  await check('complete onchain token info parses its price exactly as before', async () => {
    tokenPayload = {
      data: {
        attributes: { decimals: 9, name: 'Wrapped SOL', price_usd: '214.36', symbol: 'SOL' },
      },
    }
    const info = await fetchTokenInfo(BASE, MINT)
    assert.equal(info.priceUsd, 214.36)
  })

  await check('coin detail missing its current price parses the price as absent, not 0', async () => {
    coinPayload = {
      market_data: { total_volume: { usd: 12345 } },
      name: 'Solana',
      symbol: 'sol',
    }
    const info = await fetchTokenInfoById(BASE, 'solana')
    assert.equal(info.priceUsd, undefined)
    assert.equal(info.volume24hUsd, 12345)
  })

  await check('complete coin detail parses its price exactly as before', async () => {
    coinPayload = {
      market_data: { current_price: { usd: 214.36 } },
      name: 'Solana',
      symbol: 'sol',
    }
    const info = await fetchTokenInfoById(BASE, 'solana')
    assert.equal(info.priceUsd, 214.36)
    assert.equal(info.symbol, 'SOL')
  })
} finally {
  globalThis.fetch = originalFetch
}

const clientSource = readFileSync(
  new URL('../src/features/markets/data-access/coingecko-client.ts', import.meta.url),
  'utf8',
)
const marketsSource = readFileSync(
  new URL('../src/features/markets/markets-feature-entry.tsx', import.meta.url),
  'utf8',
)

await check('no invented zero survives in the five parser lines, and the types are optional (N36)', () => {
  for (const line of [
    'base_token_price_usd) ?? 0',
    'reserve_in_usd) ?? 0',
    'volume_usd).h24) ?? 0',
    'attributes.price_usd) ?? 0',
    'current_price).usd) ?? 0',
  ]) {
    assert.ok(!clientSource.includes(line), `the invented zero is gone: ${line}`)
  }
  assert.ok(clientSource.includes('priceUsd?: number'), 'the affected price fields are typed optional')
  assert.ok(clientSource.includes('reserveUsd?: number'), 'the pool reserve is typed optional')
})

await check('the renderers show the honest dash for an absent pool or token price (N36)', () => {
  assert.ok(
    marketsSource.includes("pool.priceUsd !== undefined ? formatPlain(pool.priceUsd) : '—'"),
    'the pool price renders a dash when absent',
  )
  assert.ok(
    marketsSource.includes("data.priceUsd !== undefined ? formatUsd(data.priceUsd, 6) : '—'"),
    'the token check price renders a dash when absent',
  )
  assert.ok(
    marketsSource.includes("pool.volume24hUsd !== undefined ? formatCompactUsd(pool.volume24hUsd) : '—'"),
    'the pool volume renders a dash when absent',
  )
  assert.ok(
    marketsSource.includes("pool.reserveUsd !== undefined ? formatCompactUsd(pool.reserveUsd) : '—'"),
    'the pool reserve renders a dash when absent',
  )
})

console.log(`\n${passed} honest blank price checks passed`)
