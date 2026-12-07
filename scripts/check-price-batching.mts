// Offline checks for the non-catalog price and image fetching.
// Run with:
//   node scripts/check-price-batching.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N21: fetchTokenPrices priced non-catalog mints ONE request
// per mint under a comment claiming the list is small by construction
// (a wallet's own holdings). It is not — a Solana wallet's token
// accounts are unbounded (airdrop/spam tokens arrive uninvited) and
// the portfolio caller passes every account's mint, so Accio counted
// 40 HTTP requests for 40 stray mints: linear latency, a burst into
// the public API's rate limit, and mints that failed on a 429 left
// unpriced, silently understating the portfolio total. The fix
// batched 30 addresses per request.
//
// Finding N25 — a regression born from that fix: the batch size was
// a constant, but the app's DEFAULT base URL is the official
// CoinGecko host, whose keyless /simple/token_price allows only ONE
// contract address per request. Verified live both ways: 1 address
// → HTTP 200 with a price; 2 addresses → HTTP 400, error_code 10012,
// "exceeds the allowed limit of 1 contract address ... the allowed
// limit may be adjusted periodically". A wallet with 2+ non-catalog
// mints lost ALL their prices at once: the one batch was rejected
// and the per-batch catch dropped every mint in it. The old version
// of this suite stayed green through the regression because it only
// pinned how the list was CUT (40 mints = 2 requests), never whether
// the provider ACCEPTS the resulting request. The stub below now
// models the provider: the official host enforces the 1-address
// limit with the real 10012 body shape, and a proxy base can be
// given a limit of its own. Pinned behaviour:
// - the price batch size comes from the base URL: 1 for the
//   official hosts, 30 for a custom proxy;
// - a batch rejected with error_code 10012 is retried one address
//   per request instead of being dropped, so a limiting proxy (or a
//   future provider limit change) still yields complete prices;
// - any other batch failure stays isolated to its batch WITHIN the
//   round — the other batches are still attempted and no price is
//   ever invented — as N21 required; the N33 correction made the
//   round itself reject on a batch failure, and finding N48 then
//   superseded that batch-layer half of the rule: on the default
//   official host the batches are single requests, so one 429 among
//   dozens of stray mints discarded the catalog prices and every
//   surviving batch with it. A batch failure now marks the round
//   PARTIAL and the surviving prices resolve with it (the catalog
//   layer keeps its N33/N38 throw — see the catalog suite). The
//   same finding caps how many non-catalog mints a round attempts
//   at all (NON_CATALOG_PRICE_LIMIT, largest balances first), so
//   the request counts pinned below are the capped ones;
// - fetchTokenImages keeps batching on every base: the
//   GeckoTerminal multi endpoint accepts 30 addresses at once
//   (verified live at 1, 2 and 30), and its single unbounded URL
//   previously lost EVERY logo at once past the endpoint limit.
//
// Finding N40: the Markets symbol pass never joined this batching.
// It looped over every unknown mint with one sequential
// single-token info request each (failures swallowed), so a wallet
// holding 40 stray airdrop mints cost 40 requests per pass — up to
// 120 with React Query retries — against a public rate limit, for
// symbols the screen only displays. The pass was first batched
// onto the same multi-token endpoint as the images, and then
// finding N43 removed it wholesale: provider-claimed symbols are
// no longer display identities anywhere, so the fetch, its hook
// and its checks here are gone with their last consumer. The
// batching pins below cover the two passes that remain — prices
// and images.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const {
  chunkAddresses,
  fetchTokenImages,
  fetchTokenPrices,
  priceAddressBatchSize,
  NON_CATALOG_PRICE_LIMIT,
  PRICE_ADDRESS_BATCH_SIZE,
} = await import('../src/features/markets/data-access/coingecko-client.ts')

let passed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const BASE = 'https://api.coingecko.com/api/v3'
const PROXY = 'https://proxy.example.com/api/v3'
const fakeMints = (count: number) => Array.from({ length: count }, (_, i) => `StrayMint${i}1111111111111111111111`)

interface FetchCall {
  url: string
}

let calls: FetchCall[] = []
let failTokenPriceOnCall: number | undefined
let failMultiOnCalls = new Set<number>()
// The address limit the stub's "provider" enforces for the proxy
// host. The official host's limit is fixed at 1, as verified live.
let proxyAddressLimit = Number.POSITIVE_INFINITY

function jsonResponse(data: unknown) {
  return { json: async () => data, ok: true, status: 200 }
}

// The exact body shape the live public API returns for an
// over-limit request (captured 2026-12-07): the code at the top
// level, the message under status.
function addressLimitResponse() {
  return {
    json: async () => ({
      timestamp: '2026-12-07T00:00:00.000+00:00',
      error_code: 10012,
      status: {
        error_message:
          'Number of contract addresses in the request exceeds the allowed limit of 1 contract address. Please note that to ensure fair usage and prevent abuse, the allowed limit may be adjusted periodically.',
      },
    }),
    ok: false,
    status: 400,
  }
}

function providerAddressLimit(url: string): number {
  return new URL(url).hostname === 'api.coingecko.com' ? 1 : proxyAddressLimit
}

const countingFetch = async (input: unknown): Promise<unknown> => {
  const url = String(input)
  calls.push({ url })
  if (url.includes('/simple/token_price/')) {
    const addresses = decodeURIComponent(new URL(url).searchParams.get('contract_addresses') ?? '').split(',')
    if (addresses.length > providerAddressLimit(url)) {
      return addressLimitResponse()
    }
    const callIndex = calls.filter((c) => c.url.includes('/simple/token_price/')).length
    if (failTokenPriceOnCall === callIndex) {
      throw new Error('simulated 429')
    }
    const data: Record<string, unknown> = {}
    for (const address of addresses) {
      data[address] = { usd: 2.5, usd_24h_change: 1.25 }
    }
    return jsonResponse(data)
  }
  if (url.includes('/tokens/multi/')) {
    const callIndex = calls.filter((c) => c.url.includes('/tokens/multi/')).length
    if (failMultiOnCalls.has(callIndex)) {
      throw new Error('simulated failure')
    }
    const addresses = url.split('/tokens/multi/')[1]?.split(',') ?? []
    return jsonResponse({
      data: addresses.map((address) => ({
        attributes: { address, image_url: `https://img.example/${address}.png`, symbol: `s-${address}` },
      })),
    })
  }
  throw new Error(`unexpected URL in counting fetch: ${url}`)
}

const priceCalls = () => calls.filter((c) => c.url.includes('/simple/token_price/'))
const addressesOf = (call: FetchCall) =>
  decodeURIComponent(new URL(call.url).searchParams.get('contract_addresses') ?? '').split(',')

const originalFetch = globalThis.fetch
globalThis.fetch = countingFetch as typeof fetch

try {
  await check('chunking: dedupes and cuts at the batch size; batch size follows the base URL', () => {
    assert.equal(PRICE_ADDRESS_BATCH_SIZE, 30)
    const chunks = chunkAddresses(['a', 'b', 'a', 'c'], 2)
    assert.deepEqual(chunks, [['a', 'b'], ['c']])
    assert.equal(chunkAddresses(fakeMints(40)).length, 2)
    // The official hosts price one address per request (N25); a
    // custom proxy base keeps the full batch.
    assert.equal(priceAddressBatchSize(BASE), 1)
    assert.equal(priceAddressBatchSize('https://pro-api.coingecko.com/api/v3'), 1)
    assert.equal(priceAddressBatchSize(PROXY), PRICE_ADDRESS_BATCH_SIZE)
  })

  await check('prices: the official base prices one address per request, capped per round (N48)', async () => {
    calls = []
    failTokenPriceOnCall = undefined
    const mints = fakeMints(40)
    const result = await fetchTokenPrices(BASE, mints)
    // The stub enforces the live 1-address limit on this host, so
    // any batching here would surface as rejections, not prices.
    // The N48 cap stops the round at NON_CATALOG_PRICE_LIMIT mints:
    // 30 single-address requests, not 40, and the 10 unattempted
    // mints mark the round partial instead of silently vanishing.
    assert.equal(NON_CATALOG_PRICE_LIMIT, 30)
    assert.equal(priceCalls().length, NON_CATALOG_PRICE_LIMIT)
    assert.ok(priceCalls().every((call) => addressesOf(call).length === 1))
    assert.equal(Object.keys(result.prices).length, NON_CATALOG_PRICE_LIMIT)
    assert.equal(result.prices[mints[0]].usd, 2.5)
    assert.equal(result.prices[mints[39]], undefined)
    assert.equal(result.partial, true)
  })

  await check('prices: a proxy base batches the capped list — 40 mints cost 1 request of 30 (N48)', async () => {
    calls = []
    const mints = fakeMints(40)
    const result = await fetchTokenPrices(PROXY, mints)
    assert.equal(priceCalls().length, 1)
    assert.equal(addressesOf(priceCalls()[0]).length, NON_CATALOG_PRICE_LIMIT)
    assert.equal(Object.keys(result.prices).length, NON_CATALOG_PRICE_LIMIT)
    assert.equal(result.prices[mints[29]].usd, 2.5)
    assert.equal(result.partial, true)
  })

  await check('prices: a batch rejected with error_code 10012 is retried per address, not dropped', async () => {
    calls = []
    proxyAddressLimit = 1
    const mints = fakeMints(5)
    const result = await fetchTokenPrices(PROXY, mints)
    proxyAddressLimit = Number.POSITIVE_INFINITY
    // One rejected batch of 5, then 5 single-address retries.
    assert.equal(priceCalls().length, 6)
    assert.equal(addressesOf(priceCalls()[0]).length, 5)
    assert.ok(
      priceCalls()
        .slice(1)
        .every((call) => addressesOf(call).length === 1),
    )
    assert.equal(Object.keys(result.prices).length, 5)
    assert.equal(result.prices[mints[4]].usd, 2.5)
    // Healed completely: the round is not partial.
    assert.equal(result.partial, false)
  })

  await check('prices: one failed request no longer rejects the round — it resolves partial (N48)', async () => {
    calls = []
    failTokenPriceOnCall = 2
    const mints = fakeMints(10)
    // On the official host every mint is its own request. The N33
    // rule made this round reject outright; under N48 the failed
    // mint stays unpriced, the other nine resolve, and the round
    // reports itself partial — the isolation N21 required, without
    // discarding the surviving prices (and, in the real caller,
    // the catalog prices riding in the same result).
    const result = await fetchTokenPrices(BASE, mints)
    assert.equal(priceCalls().length, 10)
    assert.equal(Object.keys(result.prices).length, 9)
    assert.equal(result.prices[mints[1]], undefined)
    assert.equal(result.prices[mints[9]].usd, 2.5)
    assert.equal(result.partial, true)
    failTokenPriceOnCall = undefined
  })

  await check('images: 40 mints cost 2 batched multi requests; a failed batch costs only its logos', async () => {
    calls = []
    failMultiOnCalls = new Set()
    const mints = fakeMints(40)
    const images = await fetchTokenImages(BASE, mints)
    // Both the proxy attempt and (on success) no fallback: exactly 2.
    assert.equal(calls.filter((c) => c.url.includes('/tokens/multi/')).length, 2)
    assert.equal(Object.keys(images).length, 40)

    calls = []
    // Batch 2 fails on BOTH routes: its proxy call (multi call 2) and
    // its GeckoTerminal fallback (multi call 3).
    failMultiOnCalls = new Set([2, 3])
    const partial = await fetchTokenImages(BASE, mints)
    assert.equal(Object.keys(partial).length, 30)
    assert.equal(partial[mints[35]], undefined)
    failMultiOnCalls = new Set()
  })
} finally {
  globalThis.fetch = originalFetch
}

console.log(`\n${passed} price batching checks passed`)
