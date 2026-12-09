// Offline checks for the v1.3.5 catalog-markets mapping. Run with:
//   node scripts/check-catalog-logic.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// The catalog used to be priced per mint (52 sequential /simple/token_price
// calls, one address each on the keyless API). v1.3.5 prices it from ONE
// /coins/markets response instead; parseCatalogMarkets is the pure mapping
// from that response to per-mint market data, checked here against a
// fixture shaped like the real response.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { parseCatalogMarkets, parseMarketChart, parseTokenizedMarkets } =
  await import('../src/features/markets/data-access/coingecko-client.ts')
const { deriveChange24h, resolveChange24h, resolveChartSeries, sparklineLast24h } =
  await import('../src/features/markets/util/chart-range.ts')
const { isOfficialCoingeckoHost, validateCoingeckoBaseUrl } =
  await import('../src/features/markets/data-access/coingecko-base-url.ts')
const { TOKEN_CATALOG } = await import('../src/features/catalog/token-catalog.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const bySymbol = (symbol: string) => TOKEN_CATALOG.find((entry) => entry.symbol === symbol)

// Fixture in the real /coins/markets shape (values abbreviated from a live
// response): one crypto, one stablecoin, one xStock, one commodity, one
// row that only carries the plain 24h field, one non-catalog row, and one
// malformed row.
const fixture = [
  {
    current_price: 60.19,
    id: 'solana',
    image: 'https://coin-images.coingecko.com/coins/images/4128/large/solana.png',
    market_cap: 34_500_000_000,
    price_change_percentage_24h: 7.5,
    price_change_percentage_24h_in_currency: 7.92026,
    symbol: 'sol',
    total_volume: 5_792_696_377,
  },
  {
    current_price: 0.999653,
    id: 'usd-coin',
    image: 'https://coin-images.coingecko.com/coins/images/6319/large/USDC.png',
    market_cap: 77_000_000_000,
    price_change_percentage_24h_in_currency: 0.00739,
    symbol: 'usdc',
    total_volume: 20_605_957_065,
  },
  {
    current_price: 0.206255,
    id: 'jupiter-exchange-solana',
    image: 'https://coin-images.coingecko.com/coins/images/29210/large/jupiter.png',
    market_cap: 685_000_000,
    price_change_percentage_24h_in_currency: 12.89,
    symbol: 'jup',
    total_volume: 42_000_000,
  },
  {
    current_price: 134.19,
    id: 'nvidia-xstock',
    image: 'https://coin-images.coingecko.com/coins/images/67920/large/nvdax.png',
    market_cap: 12_300_000,
    price_change_percentage_24h_in_currency: 0.16,
    symbol: 'nvdax',
    total_volume: 1_150_000,
  },
  {
    current_price: 2914.3,
    id: 'pax-gold',
    image: 'https://coin-images.coingecko.com/coins/images/9519/large/paxg.png',
    market_cap: 1_900_000_000,
    price_change_percentage_24h_in_currency: 0.42,
    symbol: 'paxg',
    total_volume: 88_000_000,
  },
  {
    current_price: 1.5,
    id: 'bonk',
    image: 'https://coin-images.coingecko.com/coins/images/28600/large/bonk.png',
    market_cap: 120_000_000,
    price_change_percentage_24h: -3.25,
    symbol: 'bonk',
    total_volume: 9_500_000,
  },
  { current_price: 42, id: 'some-unrelated-coin', image: 'https://example.com/x.png', symbol: 'xxx' },
  { id: 'tether', symbol: 'usdt' },
]

const markets = parseCatalogMarkets(fixture)

check('maps SOL by mint with price, change, volume and logo', () => {
  const sol = bySymbol('SOL')
  assert.ok(sol)
  const market = markets[sol.mint]
  assert.ok(market)
  assert.equal(market.priceUsd, 60.19)
  assert.equal(market.change24h, 7.92026)
  assert.equal(market.volume24hUsd, 5_792_696_377)
  assert.match(market.imageUrl ?? '', /solana\.png/)
})

check('maps USDC and JUP by mint', () => {
  assert.equal(markets[bySymbol('USDC')!.mint]?.priceUsd, 0.999653)
  assert.equal(markets[bySymbol('JUP')!.mint]?.priceUsd, 0.206255)
  assert.equal(markets[bySymbol('JUP')!.mint]?.change24h, 12.89)
})

check('maps an xStock (NVDAX) and a commodity (PAXG) by mint', () => {
  assert.equal(markets[bySymbol('NVDAX')!.mint]?.priceUsd, 134.19)
  assert.match(markets[bySymbol('NVDAX')!.mint]?.imageUrl ?? '', /nvdax\.png/)
  assert.equal(markets[bySymbol('PAXG')!.mint]?.priceUsd, 2914.3)
  assert.equal(markets[bySymbol('PAXG')!.mint]?.volume24hUsd, 88_000_000)
})

check('falls back to price_change_percentage_24h when the in-currency field is absent', () => {
  assert.equal(markets[bySymbol('BONK')!.mint]?.change24h, -3.25)
})

check('ignores non-catalog rows and rows without a price', () => {
  assert.equal(Object.keys(markets).length, 6)
  assert.equal(markets[bySymbol('USDT')!.mint], undefined)
})

check('catalog tokens missing from the response stay absent, never invented', () => {
  assert.equal(markets[bySymbol('WIF')!.mint], undefined)
  assert.equal(markets[bySymbol('VNXAU')!.mint], undefined)
})

check('the v1.3.6 cleanup removed the incomplete abrdn platinum and palladium xStocks', () => {
  assert.equal(bySymbol('PPLTX'), undefined)
  assert.equal(bySymbol('PALLX'), undefined)
  assert.equal(TOKEN_CATALOG.length, 52)
})

check('parses the 7d sparkline series and rejects stubs', () => {
  const withSpark = parseCatalogMarkets([
    { current_price: 10, id: 'solana', sparkline_in_7d: { price: Array.from({ length: 168 }, (_, i) => 10 + i / 10) } },
    { current_price: 1, id: 'usd-coin', sparkline_in_7d: { price: [1, 1, 1] } },
  ])
  assert.equal(withSpark[bySymbol('SOL')!.mint]?.sparkline7d?.length, 168)
  assert.equal(withSpark[bySymbol('USDC')!.mint]?.sparkline7d, undefined)
})

check('non-array input parses to an empty map', () => {
  assert.deepEqual(parseCatalogMarkets({ status: 'error' }), {})
  assert.deepEqual(parseCatalogMarkets(undefined), {})
})

// --- CoinGecko base URL validation (finding B3) ---
check('accepts the official CoinGecko hosts over https', () => {
  assert.equal(validateCoingeckoBaseUrl('https://api.coingecko.com/api/v3'), 'https://api.coingecko.com/api/v3')
  assert.equal(
    validateCoingeckoBaseUrl('https://pro-api.coingecko.com/api/v3/'),
    'https://pro-api.coingecko.com/api/v3',
  )
  // The official-host predicate itself (finding N18): the trailing
  // dot is the DNS root label — the same host, the same server — so
  // the dotted spelling is official too, while lookalike hosts are
  // not.
  assert.equal(isOfficialCoingeckoHost('api.coingecko.com'), true)
  assert.equal(isOfficialCoingeckoHost('pro-api.coingecko.com'), true)
  assert.equal(isOfficialCoingeckoHost('api.coingecko.com.'), true)
  assert.equal(isOfficialCoingeckoHost('pro-api.coingecko.com.'), true)
  assert.equal(isOfficialCoingeckoHost('API.COINGECKO.COM.'), true)
  assert.equal(isOfficialCoingeckoHost('api.coingecko.com.evil.example'), false)
  assert.equal(isOfficialCoingeckoHost('proxy.example.com'), false)
})
check('refuses http for the official hosts too', () => {
  // Accio re-review: the first draft gave official hosts an http
  // exception. https is required for every remote host.
  assert.equal(validateCoingeckoBaseUrl('http://api.coingecko.com/api/v3'), undefined)
  assert.equal(validateCoingeckoBaseUrl('http://pro-api.coingecko.com/api/v3'), undefined)
  assert.equal(validateCoingeckoBaseUrl('http://evil.example'), undefined)
})
check('allows https proxies and http only on local or private addresses', () => {
  assert.equal(validateCoingeckoBaseUrl('https://proxy.example.com'), 'https://proxy.example.com')
  assert.equal(validateCoingeckoBaseUrl('http://localhost:8787'), 'http://localhost:8787')
  assert.equal(validateCoingeckoBaseUrl('http://127.0.0.1:8787'), 'http://127.0.0.1:8787')
  assert.equal(validateCoingeckoBaseUrl('http://192.168.1.10:8787'), 'http://192.168.1.10:8787')
  assert.equal(validateCoingeckoBaseUrl('http://10.0.0.5:8787'), 'http://10.0.0.5:8787')
  assert.equal(validateCoingeckoBaseUrl('http://172.16.0.9:8787'), 'http://172.16.0.9:8787')
  assert.equal(validateCoingeckoBaseUrl('http://172.32.0.9:8787'), undefined)
  assert.equal(validateCoingeckoBaseUrl('http://8.8.8.8:8787'), undefined)
})
check('refuses non-URLs and non-http schemes', () => {
  assert.equal(validateCoingeckoBaseUrl(''), undefined)
  assert.equal(validateCoingeckoBaseUrl('not a url'), undefined)
  assert.equal(validateCoingeckoBaseUrl('ftp://api.coingecko.com'), undefined)
  assert.equal(validateCoingeckoBaseUrl('javascript:alert(1)'), undefined)
})

// --- 1D slicing and the derived 24h change (v1.3.7 chart ranges) ---
// The 7d sparkline is hourly: 168 points. Its last 24 hours are the
// final 25 points.
const ramp = Array.from({ length: 168 }, (_, i) => i)
const rising = Array.from({ length: 168 }, (_, i) => 100 + i)
const flatAt50 = Array.from({ length: 168 }, () => 50)

check('the 1D slice takes exactly the last 25 hourly points of the 7d series', () => {
  const day = sparklineLast24h(ramp)
  assert.equal(day?.length, 25)
  assert.equal(day?.[0], 143)
  assert.equal(day?.[24], 167)
})

check('a shorter series passes the 1D slice whole; missing and single-point series stay undefined', () => {
  assert.deepEqual(sparklineLast24h([3, 4, 5]), [3, 4, 5])
  assert.equal(sparklineLast24h(undefined), undefined)
  assert.equal(sparklineLast24h([7]), undefined)
})

check('derives the 24h change from the sparkline day slice when the official value is missing', () => {
  // Day slice starts at 50 (flat series), the row's price is 55: +10%.
  assert.equal(deriveChange24h(flatAt50, 55), 10)
  assert.equal(resolveChange24h(undefined, flatAt50, 55), 10)
})

check('the official change always wins over the derived one', () => {
  assert.equal(resolveChange24h(-3.25, flatAt50, 55), -3.25)
})

check('no sparkline (or an unusable one) derives nothing — the dash stays honest', () => {
  assert.equal(deriveChange24h(undefined, 55), undefined)
  assert.equal(
    deriveChange24h(
      Array.from({ length: 168 }, () => 0),
      55,
    ),
    undefined,
  )
  assert.equal(resolveChange24h(undefined, undefined, 55), undefined)
})

check('a catalog row with a null official change gets the sparkline-derived change', () => {
  const derived = parseCatalogMarkets([
    {
      current_price: 55,
      id: 'solana',
      price_change_percentage_24h: null,
      price_change_percentage_24h_in_currency: null,
      sparkline_in_7d: { price: flatAt50 },
    },
  ])
  assert.equal(derived[bySymbol('SOL')!.mint]?.change24h, 10)
})

check('tokenized rows with a null change (the DAKS/GOOGON shape) derive it from their sparkline', () => {
  const rows = parseTokenizedMarkets([
    {
      current_price: 8,
      id: 'draggable-aktionariat-ag',
      name: 'Draggable Aktionariat AG',
      price_change_percentage_24h: null,
      sparkline_in_7d: { price: Array.from({ length: 168 }, () => 10) },
      symbol: 'daks',
      total_volume: 14.46,
    },
    {
      current_price: 280.67,
      id: 'alphabet-class-c-ondo-tokenized-stock',
      name: 'Alphabet Class C (Ondo Tokenized Stock)',
      price_change_percentage_24h: null,
      symbol: 'googon',
      total_volume: 2806,
    },
    {
      current_price: 98.43,
      id: 'sandisk-corporation-xstock',
      name: 'SanDisk Corporation xStock',
      price_change_percentage_24h: 1.75,
      symbol: 'sndkx',
      total_volume: 929,
    },
  ])
  assert.equal(rows.length, 3)
  assert.equal(rows[0]?.change24h, -20)
  assert.equal(rows[1]?.change24h, undefined)
  assert.equal(rows[2]?.change24h, 1.75)
})

// --- Big-chart range resolution and the 1M series ---
check('parses a market_chart response into a bare price series', () => {
  assert.deepEqual(
    parseMarketChart({
      prices: [[1_700_000_000_000, 100], [1_700_003_600_000, 101.5], [1_700_007_200_000, 'x'], 'junk'],
    }),
    [100, 101.5],
  )
  assert.equal(parseMarketChart({ prices: [[1, 100]] }), undefined)
  assert.equal(parseMarketChart({}), undefined)
  assert.equal(parseMarketChart(undefined), undefined)
})

check('1D resolves to the day slice and 1W to the full series, each with its own change', () => {
  const day = resolveChartSeries({ range: '1d', sparkline7d: rising })
  assert.equal(day.effectiveRange, '1d')
  assert.equal(day.series?.length, 25)
  assert.equal(day.series?.[0], 243)
  assert.ok(Math.abs((day.changePct ?? 0) - ((267 - 243) / 243) * 100) < 1e-9)
  const week = resolveChartSeries({ range: '1w', sparkline7d: rising })
  assert.equal(week.effectiveRange, '1w')
  assert.equal(week.series?.length, 168)
  assert.ok(Math.abs((week.changePct ?? 0) - 167) < 1e-9)
})

check('1M resolves to the fetched month series with the month change', () => {
  const monthSeries = Array.from({ length: 30 }, (_, i) => 100 + i)
  const month = resolveChartSeries({ monthSeries, range: '1m', sparkline7d: rising })
  assert.equal(month.effectiveRange, '1m')
  assert.equal(month.series, monthSeries)
  assert.ok(Math.abs((month.changePct ?? 0) - 29) < 1e-9)
  assert.equal(month.fellBackToWeek, false)
})

check('a failed 1M fetch falls back to the week and flags the notice; a pending one does not', () => {
  const failed = resolveChartSeries({ monthFailed: true, range: '1m', sparkline7d: rising })
  assert.equal(failed.effectiveRange, '1w')
  assert.equal(failed.series, rising)
  assert.equal(failed.fellBackToWeek, true)
  const pending = resolveChartSeries({ range: '1m', sparkline7d: rising })
  assert.equal(pending.effectiveRange, '1w')
  assert.equal(pending.series, rising)
  assert.equal(pending.fellBackToWeek, false)
})

check('the on-chain decimals snapshot covers every catalog mint (finding N17)', () => {
  const snapshot = JSON.parse(
    readFileSync(new URL('./fixtures/catalog-onchain-decimals.json', import.meta.url), 'utf8'),
  ) as {
    decimals: Record<string, number>
  }
  assert.equal(Object.keys(snapshot.decimals).length, TOKEN_CATALOG.length, 'one snapshot value per catalog entry')
  for (const entry of TOKEN_CATALOG) {
    assert.ok(entry.mint in snapshot.decimals, `snapshot is missing ${entry.symbol} (${entry.mint})`)
  }
})

check('every catalog entry carries the decimals of its own mint account (finding N17)', () => {
  // The catalog's decimals were transcribed from CoinGecko's
  // detail_platforms and one entry disagreed with the mint itself:
  // AMDX carried 18 while the mint has 8 — a 10^10 scaling of any
  // amount parsed with it on the swap screen. The snapshot was read
  // from the mint accounts via two independent mainnet RPC endpoints
  // (see the fixture's own notes); this comparison runs offline and
  // fails the suite the day any entry drifts from the chain again.
  const snapshot = JSON.parse(
    readFileSync(new URL('./fixtures/catalog-onchain-decimals.json', import.meta.url), 'utf8'),
  ) as {
    decimals: Record<string, number>
  }
  for (const entry of TOKEN_CATALOG) {
    assert.equal(
      entry.decimals,
      snapshot.decimals[entry.mint],
      `${entry.symbol}: catalog carries ${entry.decimals} decimals, the mint account has ${snapshot.decimals[entry.mint]}`,
    )
  }
})

console.log(`\n${passed} catalog checks passed`)
