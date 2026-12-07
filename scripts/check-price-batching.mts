// Offline checks for the batched non-catalog price and image
// fetching. Run with:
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
// unpriced, silently understating the portfolio total. The multi
// form of the same endpoint takes many addresses at once. These
// checks stub the global fetch with a counting fake and pin: batched
// request counts (never one per mint), many addresses per URL,
// dedupe, per-batch failure isolation (a failed batch's mints stay
// unpriced — never an invented 0 — while other batches still land),
// and the same batching for fetchTokenImages, whose single unbounded
// URL previously lost EVERY logo at once past the endpoint limit.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { chunkAddresses, fetchTokenImages, fetchTokenPrices, PRICE_ADDRESS_BATCH_SIZE } = await import(
  '../src/features/markets/data-access/coingecko-client.ts'
)

let passed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const BASE = 'https://api.coingecko.com/api/v3'
const fakeMints = (count: number) => Array.from({ length: count }, (_, i) => `StrayMint${i}1111111111111111111111`)

interface FetchCall {
  url: string
}

let calls: FetchCall[] = []
let failTokenPriceOnCall: number | undefined
let failMultiOnCalls = new Set<number>()

function jsonResponse(data: unknown) {
  return { json: async () => data, ok: true, status: 200 }
}

const countingFetch = async (input: unknown): Promise<unknown> => {
  const url = String(input)
  calls.push({ url })
  if (url.includes('/simple/token_price/')) {
    const callIndex = calls.filter((c) => c.url.includes('/simple/token_price/')).length
    if (failTokenPriceOnCall === callIndex) {
      throw new Error('simulated 429')
    }
    const addresses = decodeURIComponent(new URL(url).searchParams.get('contract_addresses') ?? '').split(',')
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
      data: addresses.map((address) => ({ attributes: { address, image_url: `https://img.example/${address}.png` } })),
    })
  }
  throw new Error(`unexpected URL in counting fetch: ${url}`)
}

const originalFetch = globalThis.fetch
globalThis.fetch = countingFetch as typeof fetch

try {
  await check('chunking: dedupes and cuts at the batch size', () => {
    assert.equal(PRICE_ADDRESS_BATCH_SIZE, 30)
    const chunks = chunkAddresses(['a', 'b', 'a', 'c'], 2)
    assert.deepEqual(chunks, [['a', 'b'], ['c']])
    assert.equal(chunkAddresses(fakeMints(40)).length, 2)
  })

  await check('prices: 40 non-catalog mints cost 2 batched requests, not 40', async () => {
    calls = []
    failTokenPriceOnCall = undefined
    const mints = fakeMints(40)
    const prices = await fetchTokenPrices(BASE, mints)
    const priceCalls = calls.filter((c) => c.url.includes('/simple/token_price/'))
    assert.equal(priceCalls.length, 2)
    const firstAddresses = decodeURIComponent(
      new URL(priceCalls[0].url).searchParams.get('contract_addresses') ?? '',
    ).split(',')
    assert.equal(firstAddresses.length, 30)
    assert.equal(Object.keys(prices).length, 40)
    assert.equal(prices[mints[39]].usd, 2.5)
  })

  await check('prices: one failed batch leaves only its own mints unpriced, never zero-priced', async () => {
    calls = []
    failTokenPriceOnCall = 2
    const mints = fakeMints(40)
    const prices = await fetchTokenPrices(BASE, mints)
    assert.equal(Object.keys(prices).length, 30)
    assert.equal(prices[mints[0]].usd, 2.5)
    assert.equal(prices[mints[35]], undefined)
    assert.ok(Object.values(prices).every((price) => price.usd > 0))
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
