// Offline checks for the catalog price failure rule. Run with:
//   node scripts/check-catalog-price-failure.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N33 (Accio, proven with a stubbed provider): fetchTokenPrices
// wrapped the single /coins/markets catalog request in a try/catch
// that swallowed the failure, so the function RESOLVED with partial
// data and the token-prices query never entered an error state. The
// effects stacked: no error status meant the N28 banner rule could
// never fire, catalog rows rendered without prices, and the portfolio
// total summed the missing values as 0 — a wallet holding 1,000 USDC
// plus 10 stray tokens at $0.50 saw a $5 total with no sign anything
// was wrong, instead of ~$1,005. One 429 on that one request blanks
// every catalog token at once (the whole 50-id catalog rides on it),
// which made this the largest silent price-loss path in the app. The
// rule now: a catalog failure is collected, the non-catalog batches
// still run, and then the failure is RETHROWN — a first load fails
// honestly (no data, real error), a failed refetch keeps the last
// data with the error set, which the N28 rule renders as last-known
// prices with no banner. Pinned behaviour:
// - catalog request fails → fetchTokenPrices rejects with that error;
// - catalog request succeeds → resolves with the catalog prices;
// - catalog fails while non-catalog mints are also requested → the
//   non-catalog batches are still attempted, and the call STILL
//   rejects (their prices never masquerade as a successful round);
// - everything succeeds → resolves with catalog and non-catalog
//   prices side by side;
// - no catalog mint requested → the catalog request never fires.
//
// The batch layer correction (same finding, second layer): the
// non-catalog batches had a swallow of their own — fetchPriceBatchInto
// caught every failure and returned void, so with EVERY endpoint at
// 429 the function still resolved {} as success and the token-prices
// query structurally could never error. The batches now return a
// failure signal (a failure = the request failed, including after the
// error_code 10012 per-address healing path failed; a successful
// response that simply has no entry for a mint is NOT a failure),
// the caller still runs every batch, and the round rejects when any
// of them failed. Further pinned behaviour:
// - every endpoint at 429 → the call rejects (Accio's case);
// - one batch fails while another succeeds → the call still rejects,
//   and both batches were attempted;
// - a 10012 rejection whose per-address fallback also fails → the
//   call rejects;
// - a mint the provider has no price for (successful response, no
//   entry) → the call resolves with that mint simply absent.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { CoingeckoRequestError, fetchTokenPrices } = await import(
  '../src/features/markets/data-access/coingecko-client.ts'
)

let passed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const BASE = 'https://proxy.example.com/api/v3'
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const STRAY_MINT = 'StrayMint111111111111111111111111111111'
const strayMints = (count: number) => Array.from({ length: count }, (_, i) => `StrayMint${i}1111111111111111111111`)

let calls: string[] = []
let catalogFails = false
// 1-based indices of /simple/token_price calls that answer 429.
let failPriceOnCalls = new Set<number>()
// The address limit the stub's provider enforces on this base;
// batches above it are rejected with error_code 10012.
let priceAddressLimit = Number.POSITIVE_INFINITY
// Addresses a successful price response simply has no entry for.
let unpricedByProvider = new Set<string>()

function resetStub() {
  calls = []
  catalogFails = false
  failPriceOnCalls = new Set()
  priceAddressLimit = Number.POSITIVE_INFINITY
  unpricedByProvider = new Set()
}

function jsonResponse(data: unknown) {
  return { json: async () => data, ok: true, status: 200 }
}

function rateLimitedResponse() {
  return {
    json: async () => ({ status: { error_message: 'Rate limit exceeded' } }),
    ok: false,
    status: 429,
  }
}

// The live public API's over-limit body shape (see the price
// batching suite): code at the top level, message under status.
function addressLimitResponse() {
  return {
    json: async () => ({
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

const stubFetch = async (input: unknown): Promise<unknown> => {
  const url = String(input)
  calls.push(url)
  if (url.includes('/coins/markets')) {
    if (catalogFails) {
      return rateLimitedResponse()
    }
    // The real response carries one row per catalog id asked for;
    // the parser keeps only the rows it is given.
    return jsonResponse([
      {
        current_price: 1,
        id: 'usd-coin',
        image: 'https://img.example/usdc.png',
        market_cap: 40_000_000_000,
        price_change_percentage_24h_in_currency: 0.01,
        total_volume: 5_000_000_000,
      },
    ])
  }
  if (url.includes('/simple/token_price/')) {
    const addresses = decodeURIComponent(new URL(url).searchParams.get('contract_addresses') ?? '').split(',')
    if (addresses.length > priceAddressLimit) {
      return addressLimitResponse()
    }
    const callIndex = calls.filter((c) => c.includes('/simple/token_price/')).length
    if (failPriceOnCalls.has(callIndex)) {
      return rateLimitedResponse()
    }
    const data: Record<string, unknown> = {}
    for (const address of addresses) {
      if (!unpricedByProvider.has(address)) {
        data[address] = { usd: 0.5, usd_24h_change: 1 }
      }
    }
    return jsonResponse(data)
  }
  throw new Error(`unexpected URL in stub fetch: ${url}`)
}

const catalogCalls = () => calls.filter((url) => url.includes('/coins/markets'))
const priceCalls = () => calls.filter((url) => url.includes('/simple/token_price/'))

const originalFetch = globalThis.fetch
globalThis.fetch = stubFetch as typeof fetch

try {
  await check('a failed catalog request makes fetchTokenPrices reject with that error', async () => {
    resetStub()
    catalogFails = true
    await assert.rejects(fetchTokenPrices(BASE, [USDC_MINT]), (error: unknown) => {
      assert.ok(error instanceof CoingeckoRequestError, 'the catalog error itself is rethrown')
      assert.equal(error.status, 429)
      return true
    })
    assert.equal(catalogCalls().length, 1)
  })

  await check('a successful catalog request resolves with the catalog price', async () => {
    resetStub()
    const prices = await fetchTokenPrices(BASE, [USDC_MINT])
    assert.equal(prices[USDC_MINT].usd, 1)
    assert.equal(prices[USDC_MINT].usd24hChange, 0.01)
  })

  await check('catalog failure with non-catalog mints present still rejects, after attempting their batches', async () => {
    resetStub()
    catalogFails = true
    await assert.rejects(fetchTokenPrices(BASE, [USDC_MINT, STRAY_MINT]), CoingeckoRequestError)
    // The stray mint's batch was still attempted this round — the
    // rethrow happens after the non-catalog pass, not instead of it.
    assert.equal(priceCalls().length, 1)
  })

  await check('catalog and non-catalog prices resolve side by side when everything succeeds', async () => {
    resetStub()
    const prices = await fetchTokenPrices(BASE, [USDC_MINT, STRAY_MINT])
    assert.equal(prices[USDC_MINT].usd, 1)
    assert.equal(prices[STRAY_MINT].usd, 0.5)
  })

  await check('no catalog mint requested means the catalog request never fires', async () => {
    resetStub()
    catalogFails = true
    const prices = await fetchTokenPrices(BASE, [STRAY_MINT])
    assert.equal(catalogCalls().length, 0)
    assert.equal(prices[STRAY_MINT].usd, 0.5)
  })

  await check('every endpoint at 429 rejects instead of resolving empty (the batch-layer swallow)', async () => {
    resetStub()
    catalogFails = true
    failPriceOnCalls = new Set([1])
    await assert.rejects(fetchTokenPrices(BASE, [USDC_MINT, STRAY_MINT]), CoingeckoRequestError)
    assert.equal(catalogCalls().length, 1)
    assert.equal(priceCalls().length, 1)
  })

  await check('one failed batch rejects the round even though the other batch succeeded', async () => {
    resetStub()
    // 31 stray mints on a proxy base cut into batches of 30 + 1;
    // the second batch's request answers 429.
    failPriceOnCalls = new Set([2])
    await assert.rejects(fetchTokenPrices(BASE, strayMints(31)), CoingeckoRequestError)
    // Both batches were still attempted — isolation within the round.
    assert.equal(priceCalls().length, 2)
  })

  await check('a 10012 rejection whose per-address fallback also fails rejects the round', async () => {
    resetStub()
    priceAddressLimit = 1
    // Call 1 is the two-address batch (rejected 10012); calls 2 and
    // 3 are the per-address healing attempts, both answering 429.
    failPriceOnCalls = new Set([2, 3])
    await assert.rejects(fetchTokenPrices(BASE, strayMints(2)), CoingeckoRequestError)
    assert.equal(priceCalls().length, 3)
  })

  await check('a mint the provider has no price for is not a failure: the round resolves without it', async () => {
    resetStub()
    unpricedByProvider = new Set([STRAY_MINT])
    const prices = await fetchTokenPrices(BASE, [STRAY_MINT])
    assert.equal(prices[STRAY_MINT], undefined)
    assert.deepEqual(Object.keys(prices), [])
  })
} finally {
  globalThis.fetch = originalFetch
}

console.log(`\n${passed} catalog price failure checks passed`)
