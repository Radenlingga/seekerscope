// Offline checks for the non-catalog price cap and partial rounds.
// Run with:
//   node scripts/check-non-catalog-price-cap.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N48 (Accio, proven with a stubbed provider): on the
// official CoinGecko host — the app's DEFAULT base URL — the price
// batch size is 1 (finding N25), so fetchTokenPrices priced stray
// (non-catalog) mints one request per mint with no limit on how
// many, and since the N33/N38 honesty corrections any one failed
// batch made the whole round throw. A wallet full of airdrop spam
// fired 40 sequential requests into the public ~30/minute budget
// on a single load, and one 429 anywhere discarded the catalog
// prices and every surviving batch with it: the portfolio fell
// into its prices-unavailable state and the wallets most full of
// stray tokens lost their whole displayed value. The rule now:
// - a round attempts at most NON_CATALOG_PRICE_LIMIT non-catalog
//   mints, ranked by the balance the caller already holds —
//   largest first, so the cap spends the budget on the positions
//   that carry the value and leaves the dust unpriced;
// - a failed non-catalog batch no longer throws: the catalog
//   prices and the surviving batches resolve with the round,
//   marked partial (the catalog layer keeps its N33/N38 throw —
//   see check-catalog-price-failure.mts);
// - mints skipped by the cap mark the round partial too, and both
//   balance screens render the partial keys next to their totals
//   (wiring pinned below), so a part-priced total never poses as
//   complete.
//
// Finding N51 (Accio, stub arithmetic): the cap counted MINTS,
// not requests. On the official host a round carrying a catalog
// mint sent the catalog request PLUS 30 single-mint requests —
// 31 against the ~30-per-minute budget — so the 30th stray mint
// always ate a 429 and such a round was always partial. The
// budget is counted in requests now: on a per-mint base the
// catalog request spends from the same budget, leaving 29 slots
// for stray mints (pinned below by counting the round's TOTAL
// traffic, catalog request included).
//
// Finding N52 (Accio, stub execution): the cap ranked by raw
// amount, a number an attacker controls — 31 airdropped spam
// tokens claiming an amount of 1e12 permanently outranked one
// real position (5 tokens at a last known $100 = $500), which
// then never got priced and its value vanished from the total
// while its row kept rendering. The ranking is by value now:
// amount times the last known price, which the caller passes in
// on the holding (the previous round's prices — see
// useTokenPrices). A holding with a known value always outranks
// a priceless one; amount is the fallback among the priceless,
// and the input order settles the rest (pinned below with
// Accio's exact scenario).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { fetchTokenPrices, NON_CATALOG_PRICE_LIMIT } =
  await import('../src/features/markets/data-access/coingecko-client.ts')

let passed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const OFFICIAL = 'https://api.coingecko.com/api/v3'
const PROXY = 'https://proxy.example.com/api/v3'
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const strayMints = (count: number) => Array.from({ length: count }, (_, i) => `StrayMint${i}1111111111111111111111`)

let calls: string[] = []
// 1-based indices of /simple/token_price calls that answer 429.
let failPriceOnCalls = new Set<number>()

function resetStub() {
  calls = []
  failPriceOnCalls = new Set()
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
    return jsonResponse([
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
    ])
  }
  if (url.includes('/simple/token_price/')) {
    const addresses = decodeURIComponent(new URL(url).searchParams.get('contract_addresses') ?? '').split(',')
    // The official host's keyless limit is one address per request.
    if (new URL(url).hostname === 'api.coingecko.com' && addresses.length > 1) {
      return addressLimitResponse()
    }
    const callIndex = calls.filter((c) => c.includes('/simple/token_price/')).length
    if (failPriceOnCalls.has(callIndex)) {
      return rateLimitedResponse()
    }
    const data: Record<string, unknown> = {}
    for (const address of addresses) {
      data[address] = { usd: 0.5, usd_24h_change: 1 }
    }
    return jsonResponse(data)
  }
  throw new Error(`unexpected URL in stub fetch: ${url}`)
}

const priceCalls = () => calls.filter((url) => url.includes('/simple/token_price/'))
const addressesOf = (url: string) =>
  decodeURIComponent(new URL(url).searchParams.get('contract_addresses') ?? '').split(',')

const originalFetch = globalThis.fetch
globalThis.fetch = stubFetch as typeof fetch

try {
  await check('the official host caps a 40-mint stray round at the per-round limit (N48)', async () => {
    resetStub()
    const mints = strayMints(40)
    const result = await fetchTokenPrices(OFFICIAL, mints)
    // 30 single-address requests — one round inside the public
    // per-minute budget — not the 40 the unbounded pass fired.
    assert.equal(priceCalls().length, NON_CATALOG_PRICE_LIMIT)
    assert.ok(priceCalls().every((url) => addressesOf(url).length === 1))
    assert.equal(Object.keys(result.prices).length, NON_CATALOG_PRICE_LIMIT)
    // No holdings given: the input order decides, so the tail of
    // the list is what stays unpriced, and the round says so.
    assert.equal(result.prices[mints[29]].usd, 0.5)
    assert.equal(result.prices[mints[30]], undefined)
    assert.equal(result.partial, true)
  })

  await check('the largest balances are priced first — the cap spares value, not list position (N48)', async () => {
    resetStub()
    const mints = strayMints(35)
    // Amounts ascend with the list index, so the largest holding
    // sits at the END of the list: ranking by balance must price
    // it anyway, and the five smallest (the head of the list) are
    // the ones the cap leaves out.
    const holdings = mints.map((mint, index) => ({ amount: index + 1, mint }))
    const result = await fetchTokenPrices(OFFICIAL, mints, holdings)
    assert.equal(priceCalls().length, NON_CATALOG_PRICE_LIMIT)
    assert.equal(result.prices[mints[34]].usd, 0.5)
    assert.equal(result.prices[mints[5]].usd, 0.5)
    assert.equal(result.prices[mints[4]], undefined)
    assert.equal(result.prices[mints[0]], undefined)
    assert.equal(result.partial, true)
  })

  await check('one 429 mid-round keeps the catalog price and the surviving singles (N48)', async () => {
    resetStub()
    const strays = strayMints(5)
    // The third single-address request answers 429.
    failPriceOnCalls = new Set([3])
    const result = await fetchTokenPrices(OFFICIAL, [USDC_MINT, ...strays])
    // The round RESOLVES (the catalog layer did not fail): the
    // catalog price and the four surviving strays are all here,
    // the rate-limited mint is honestly absent, and the partial
    // flag carries the loss up to the screens.
    assert.equal(result.prices[USDC_MINT].usd, 1)
    assert.equal(Object.keys(result.prices).length, 5)
    assert.equal(result.prices[strays[2]], undefined)
    assert.equal(result.prices[strays[4]].usd, 0.5)
    assert.equal(result.partial, true)
    // Every attempted mint still got its request — isolation
    // within the round, as the batching rules always required.
    assert.equal(priceCalls().length, 5)
  })

  await check('a complete round is not partial (N48)', async () => {
    resetStub()
    const strays = strayMints(3)
    const result = await fetchTokenPrices(OFFICIAL, [USDC_MINT, ...strays])
    assert.equal(result.prices[USDC_MINT].usd, 1)
    assert.equal(Object.keys(result.prices).length, 4)
    assert.equal(result.partial, false)
  })

  await check('the proxy base rides the same cap in one batched request (N48)', async () => {
    resetStub()
    const mints = strayMints(40)
    const result = await fetchTokenPrices(PROXY, mints)
    assert.equal(priceCalls().length, 1)
    assert.equal(addressesOf(priceCalls()[0]).length, NON_CATALOG_PRICE_LIMIT)
    assert.equal(Object.keys(result.prices).length, NON_CATALOG_PRICE_LIMIT)
    assert.equal(result.partial, true)
  })

  await check('the budget counts requests: 30 strays beside a catalog mint price only 29 (N51)', async () => {
    resetStub()
    const strays = strayMints(30)
    const result = await fetchTokenPrices(OFFICIAL, [USDC_MINT, ...strays])
    // The round's TOTAL traffic — the one catalog request plus
    // the single-mint requests — is the budget, not a request
    // over it: the mint-count cap sent 31 here.
    assert.equal(calls.length, NON_CATALOG_PRICE_LIMIT)
    assert.equal(priceCalls().length, NON_CATALOG_PRICE_LIMIT - 1)
    assert.equal(result.prices[USDC_MINT].usd, 1)
    assert.equal(Object.keys(result.prices).length, NON_CATALOG_PRICE_LIMIT)
    assert.equal(result.prices[strays[28]].usd, 0.5)
    // The 30th stray is the one the budget leaves out, and the
    // round marks itself partial for it, as before.
    assert.equal(result.prices[strays[29]], undefined)
    assert.equal(result.partial, true)
  })

  await check('a catalog mint plus 29 strays fits the budget exactly — nothing skipped (N51)', async () => {
    resetStub()
    const strays = strayMints(29)
    const result = await fetchTokenPrices(OFFICIAL, [USDC_MINT, ...strays])
    assert.equal(calls.length, NON_CATALOG_PRICE_LIMIT)
    assert.equal(Object.keys(result.prices).length, NON_CATALOG_PRICE_LIMIT)
    assert.equal(result.partial, false)
  })

  await check('value ranking: one real $500 position outranks 31 priceless spam mints (N52)', async () => {
    resetStub()
    const realMint = 'RealPosition11111111111111111111111111111'
    const spam = strayMints(31)
    // Accio's scenario exactly: the real position is 5 tokens
    // whose last known price is $100 — $500 of value. Each spam
    // mint claims an amount of 1e12 and has no known price at
    // all. Ranked by raw amount, the spam took every slot and
    // the real position was never priced.
    const holdings = [{ amount: 5, mint: realMint, priceUsd: 100 }, ...spam.map((mint) => ({ amount: 1e12, mint }))]
    const result = await fetchTokenPrices(OFFICIAL, [realMint, ...spam], holdings)
    // The real position is priced FIRST — known value outranks
    // any priceless amount — and 29 spam mints fill the rest of
    // the budget; the last two stay unpriced, marked partial.
    assert.equal(priceCalls().length, NON_CATALOG_PRICE_LIMIT)
    assert.deepEqual(addressesOf(priceCalls()[0]), [realMint])
    assert.equal(result.prices[realMint].usd, 0.5)
    assert.equal(Object.keys(result.prices).length, NON_CATALOG_PRICE_LIMIT)
    assert.equal(result.partial, true)
  })
} finally {
  globalThis.fetch = originalFetch
}

const portfolioSource = readFileSync(
  new URL('../src/features/wallet/wallet-feature-portfolio.tsx', import.meta.url),
  'utf8',
)
const marketsSource = readFileSync(
  new URL('../src/features/markets/markets-feature-entry.tsx', import.meta.url),
  'utf8',
)
const swapSource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')

await check('both balance screens pass their holdings as the ranking input and mark partial totals (N48)', () => {
  for (const [name, source] of [
    ['portfolio', portfolioSource],
    ['markets', marketsSource],
  ] as const) {
    assert.ok(
      source.includes('useTokenPrices(mints, tokenAccounts.data)'),
      `${name} passes its holdings into the price query`,
    )
    assert.ok(source.includes("t('wallet.pricesPartial')"), `${name} renders the partial title next to its total`)
    assert.ok(source.includes("t('wallet.pricesPartialHint')"), `${name} renders the partial hint next to its total`)
    assert.ok(source.includes('tokenPrices.data?.prices['), `${name} reads prices from the round result`)
  }
  assert.ok(swapSource.includes('prices.data?.prices['), 'the swap screen reads its two prices from the round result')
})

const hookSource = readFileSync(
  new URL('../src/features/markets/data-access/use-coingecko.ts', import.meta.url),
  'utf8',
)

await check('the price hook feeds the previous round’s prices back in as the value input (N52)', () => {
  assert.ok(hookSource.includes('lastPricesRef'), 'the hook remembers the previous round’s prices across refetches')
  assert.ok(
    hookSource.includes('priceUsd: lastPrices[holding.mint]?.usd'),
    'each holding carries its last known price into the ranking',
  )
  assert.ok(
    hookSource.includes('lastPricesRef.current = { ...lastPricesRef.current, ...query.data.prices }'),
    'every resolved round refreshes the remembered prices',
  )
})

const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
const localesSource = readFileSync(
  new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
  'utf8',
)

await check('the partial keys carry a real translation in all eight dictionaries (N48)', () => {
  for (const key of ['wallet.pricesPartial', 'wallet.pricesPartialHint']) {
    assert.equal((i18nSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 2, `en + id carry ${key}`)
    assert.equal(
      (localesSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length,
      6,
      `the six locale dictionaries carry ${key}`,
    )
    const values = [...(i18nSource + localesSource).matchAll(new RegExp(`'${key}':\\s*'([^']+)'`, 'g'))].map(
      (m) => m[1],
    )
    assert.equal(values.length, 8, `one ${key} label per dictionary`)
    assert.ok(
      values.every((value) => value.trim().length > 0),
      `no dictionary leaves ${key} blank`,
    )
  }
})

console.log(`\n${passed} non-catalog price cap checks passed`)
