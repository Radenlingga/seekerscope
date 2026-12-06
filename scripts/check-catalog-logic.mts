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
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { parseCatalogMarkets } = await import('../src/features/markets/data-access/coingecko-client.ts')
const { validateCoingeckoBaseUrl } = await import(
  '../src/features/markets/data-access/coingecko-base-url.ts'
)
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
  assert.equal(TOKEN_CATALOG.length, 50)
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

console.log(`\n${passed} catalog checks passed`)
