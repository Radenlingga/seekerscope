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
// and the caller still runs every batch.
//
// The N48 correction (the batch-layer half of the rule above is
// superseded; the catalog half stands): under the throw rule one
// 429 in the non-catalog pass — on the default official host those
// are single-mint requests, dozens per load for a spam-filled
// wallet — discarded the catalog prices and every surviving batch
// with it, so the wallets most full of stray tokens lost their
// whole portfolio value to one rate limit. A batch failure now
// marks the round PARTIAL and the surviving prices resolve; the
// round also caps how many non-catalog mints it attempts
// (NON_CATALOG_PRICE_LIMIT, largest balances first — pinned in
// check-non-catalog-price-cap.mts), and skipped mints mark the
// round partial too. The catalog layer is unchanged: its failure
// or incompleteness still rejects the whole round. Further pinned
// behaviour:
// - every endpoint at 429 → the call still rejects (the catalog
//   failure is what rejects; Accio's case);
// - one batch fails while another succeeds → the call RESOLVES
//   partial with the surviving batch's prices, and both batches
//   were attempted;
// - a 10012 rejection whose per-address fallback also fails → the
//   call resolves partial with none of those mints priced;
// - a mint the provider has no price for (successful response, no
//   entry) → the call resolves with that mint simply absent, and
//   the round is NOT partial — an honest blank is not a failure.
//
// The incomplete-response correction (finding N38): N33 closed the
// failed REQUEST, but a successful response can still be incomplete
// for the catalog — a requested catalog mint's row absent from the
// /coins/markets response, or present with a null current_price
// (parseCatalogMarkets drops both). That resolved as success: the
// query never errored, the row rendered blank, the total summed the
// absence as 0, and no recovery existed (the non-catalog pass
// filters catalog mints out by construction). A requested catalog
// mint that produces no price is now collected as the catalog
// failure and rethrown under the same rule. Further pinned
// behaviour:
// - one of two requested catalog mints absent from the response →
//   the call rejects, after the non-catalog batches still ran;
// - a requested catalog row present but current_price null → the
//   call rejects;
// - a complete response → resolves with every requested price
//   unchanged;
// - a catalog mint nobody requested missing from the response →
//   not a failure; the call resolves as before.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { CoingeckoRequestError, fetchTokenPrices } =
  await import('../src/features/markets/data-access/coingecko-client.ts')

let passed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const BASE = 'https://proxy.example.com/api/v3'
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const SOL_MINT = 'So11111111111111111111111111111111111111112'
const STRAY_MINT = 'StrayMint111111111111111111111111111111'
const strayMints = (count: number) => Array.from({ length: count }, (_, i) => `StrayMint${i}1111111111111111111111`)

let calls: string[] = []
let catalogFails = false
// Catalog ids the stub's /coins/markets response leaves out
// entirely, and ids whose row it returns with a null current_price
// (finding N38's two incomplete shapes).
let catalogOmitIds = new Set<string>()
let catalogNullPriceIds = new Set<string>()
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
  catalogOmitIds = new Set()
  catalogNullPriceIds = new Set()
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
    // The stub's full response carries a row for each of the two
    // catalog ids the checks ask about; the parser keeps only the
    // rows it is given. The N38 controls cut a row out entirely or
    // null its price.
    const rows = [
      {
        current_price: 1,
        id: 'usd-coin',
        image: 'https://img.example/usdc.png',
        market_cap: 40_000_000_000,
        price_change_percentage_24h_in_currency: 0.01,
        total_volume: 5_000_000_000,
      },
      {
        current_price: 150,
        id: 'solana',
        image: 'https://img.example/sol.png',
        market_cap: 70_000_000_000,
        price_change_percentage_24h_in_currency: 2.5,
        total_volume: 3_000_000_000,
      },
    ]
    return jsonResponse(
      rows
        .filter((row) => !catalogOmitIds.has(row.id))
        .map((row) => (catalogNullPriceIds.has(row.id) ? { ...row, current_price: null } : row)),
    )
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
    const result = await fetchTokenPrices(BASE, [USDC_MINT])
    assert.equal(result.prices[USDC_MINT].usd, 1)
    assert.equal(result.prices[USDC_MINT].usd24hChange, 0.01)
    assert.equal(result.partial, false)
  })

  await check(
    'catalog failure with non-catalog mints present still rejects, after attempting their batches',
    async () => {
      resetStub()
      catalogFails = true
      await assert.rejects(fetchTokenPrices(BASE, [USDC_MINT, STRAY_MINT]), CoingeckoRequestError)
      // The stray mint's batch was still attempted this round — the
      // rethrow happens after the non-catalog pass, not instead of it.
      assert.equal(priceCalls().length, 1)
    },
  )

  await check('catalog and non-catalog prices resolve side by side when everything succeeds', async () => {
    resetStub()
    const result = await fetchTokenPrices(BASE, [USDC_MINT, STRAY_MINT])
    assert.equal(result.prices[USDC_MINT].usd, 1)
    assert.equal(result.prices[STRAY_MINT].usd, 0.5)
    assert.equal(result.partial, false)
  })

  await check('no catalog mint requested means the catalog request never fires', async () => {
    resetStub()
    catalogFails = true
    const result = await fetchTokenPrices(BASE, [STRAY_MINT])
    assert.equal(catalogCalls().length, 0)
    assert.equal(result.prices[STRAY_MINT].usd, 0.5)
    assert.equal(result.partial, false)
  })

  await check('every endpoint at 429 rejects instead of resolving empty (the batch-layer swallow)', async () => {
    resetStub()
    catalogFails = true
    failPriceOnCalls = new Set([1])
    await assert.rejects(fetchTokenPrices(BASE, [USDC_MINT, STRAY_MINT]), CoingeckoRequestError)
    assert.equal(catalogCalls().length, 1)
    assert.equal(priceCalls().length, 1)
  })

  await check('one failed batch resolves partial with the surviving prices, both batches attempted (N48)', async () => {
    resetStub()
    // 31 stray mints on a proxy base: the N48 cap attempts the
    // first 30 as one batch; that batch's request answers 429.
    // Under the old batch-layer throw this rejected the round;
    // now it resolves partial — nothing priced, the failure and
    // the cap-skipped 31st mint both recorded in the flag.
    failPriceOnCalls = new Set([1])
    const result = await fetchTokenPrices(BASE, strayMints(31))
    assert.equal(priceCalls().length, 1)
    assert.deepEqual(Object.keys(result.prices), [])
    assert.equal(result.partial, true)
  })

  await check('a 10012 rejection whose per-address fallback also fails resolves partial (N48)', async () => {
    resetStub()
    priceAddressLimit = 1
    // Call 1 is the two-address batch (rejected 10012); calls 2 and
    // 3 are the per-address healing attempts, both answering 429.
    failPriceOnCalls = new Set([2, 3])
    const result = await fetchTokenPrices(BASE, strayMints(2))
    assert.equal(priceCalls().length, 3)
    assert.deepEqual(Object.keys(result.prices), [])
    assert.equal(result.partial, true)
  })

  await check('a mint the provider has no price for is not a failure: the round resolves without it', async () => {
    resetStub()
    unpricedByProvider = new Set([STRAY_MINT])
    const result = await fetchTokenPrices(BASE, [STRAY_MINT])
    assert.equal(result.prices[STRAY_MINT], undefined)
    assert.deepEqual(Object.keys(result.prices), [])
    // An honest blank is not an incompleteness either (N48): the
    // round priced everything it attempted.
    assert.equal(result.partial, false)
  })

  await check('a catalog response missing a requested mint rejects, after the other batches ran (N38)', async () => {
    resetStub()
    catalogOmitIds = new Set(['solana'])
    await assert.rejects(fetchTokenPrices(BASE, [USDC_MINT, SOL_MINT, STRAY_MINT]), (error: unknown) => {
      assert.ok(error instanceof Error, 'the incomplete round rejects')
      assert.ok(error.message.includes(SOL_MINT), 'the failure names the unpriced catalog mint')
      return true
    })
    // The stray mint's batch was still attempted — the incompleteness
    // is collected and rethrown at the end, like a failed request.
    assert.equal(priceCalls().length, 1)
  })

  await check('a catalog row present with a null current_price rejects (N38)', async () => {
    resetStub()
    catalogNullPriceIds = new Set(['solana'])
    await assert.rejects(fetchTokenPrices(BASE, [USDC_MINT, SOL_MINT]), /no price/)
  })

  await check('a complete catalog response resolves with every requested price unchanged (N38)', async () => {
    resetStub()
    const result = await fetchTokenPrices(BASE, [USDC_MINT, SOL_MINT])
    assert.equal(result.prices[USDC_MINT].usd, 1)
    assert.equal(result.prices[SOL_MINT].usd, 150)
    assert.equal(result.prices[SOL_MINT].usd24hChange, 2.5)
    assert.equal(result.partial, false)
  })

  await check('a catalog mint nobody requested missing from the response is not a failure (N38)', async () => {
    resetStub()
    catalogOmitIds = new Set(['solana'])
    const result = await fetchTokenPrices(BASE, [USDC_MINT])
    assert.equal(result.prices[USDC_MINT].usd, 1)
    assert.deepEqual(Object.keys(result.prices), [USDC_MINT])
  })
} finally {
  globalThis.fetch = originalFetch
}

console.log(`\n${passed} catalog price failure checks passed`)
