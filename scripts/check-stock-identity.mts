// Offline checks for the tokenized-stock row identity. Run with:
//   node scripts/check-stock-identity.mts
// Exits non-zero on the first failed assertion.
//
// Finding N69 (user report from the 1.3.9 APK): in Markets >
// Stocks, the same company appeared again and again under
// suffixed symbols (COINB, COINX, COINON; METAX, METAON, EQMETA;
// MRVLB, MRVLX, MRVLON ...) with the names looking wrong or
// repeated and some logos not matching the company. Checked
// against the live CoinGecko tokenized-stock category (100 rows,
// 2026-12-08): the data is real — at least seven issuers
// (bStocks, xStocks, Ondo, Coinbase, EQX, Robinhood, Reality,
// Backpack) list the same companies side by side — but the row
// showed the issuer only inside the name's parenthetical, which
// the row's single line truncated away, so the variants were
// indistinguishable. Worse, the catalog match stripped one
// trailing X or B from both symbols before comparing, so every
// bStocks row and every bare-ticker Robinhood row silently
// opened the xStocks mint of the same company: 17 of the live
// top-100 rows traded a different issuer's token than the row
// the user tapped. The fix: rows render the company as the title
// and symbol · issuer as the sub-line (the issuer read from
// CoinGecko's own name, the authoritative identity), and the
// match is exact — CoinGecko id, then exact symbol among the
// stock/commodity entries. These checks run the real cases from
// the live category through the real modules, and pin the wiring.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { catalogMatchForStock, stockCompanyName, stockIssuer } =
  await import('../src/features/markets/util/stock-identity.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

function row(id: string, symbol: string, name: string) {
  return {
    change24h: undefined,
    id,
    imageUrl: undefined,
    marketCapUsd: undefined,
    name,
    priceUsd: 1,
    sparkline7d: undefined,
    symbol,
    volume24hUsd: undefined,
  }
}

check('the issuer is read from CoinGecko’s own name, for every issuer family in the live category', () => {
  const cases: [string, string][] = [
    ['NVIDIA (bStocks Tokenized Stock)', 'bStocks'],
    ['NVIDIA xStock', 'xStocks'],
    ['NVIDIA (Ondo Tokenized Stock)', 'Ondo'],
    ['Meta (Coinbase Tokenized Stock)', 'Coinbase'],
    ['Meta Platforms (EQX Tokenized Stock)', 'EQX'],
    ['Alphabet Class A • Robinhood Token', 'Robinhood'],
    ['SpaceX Tokenized Stock (Reality)', 'Reality'],
    ['SpaceX (Backpack Securities)', 'Backpack'],
  ]
  for (const [name, issuer] of cases) {
    assert.equal(stockIssuer(name), issuer, `${name} is a ${issuer} row`)
  }
  assert.equal(stockIssuer('Securitize'), undefined, 'a name with no issuer decoration claims none')
  assert.equal(stockIssuer('Tether Gold'), undefined, 'commodity names claim no stock issuer')
})

check('the company name drops the issuer decoration and keeps the company’s own qualifiers', () => {
  const cases: [string, string][] = [
    ['NVIDIA (bStocks Tokenized Stock)', 'NVIDIA'],
    ['NVIDIA xStock', 'NVIDIA'],
    ['Circle Internet Group (Ondo Tokenized Stock)', 'Circle Internet Group'],
    ['Strategy Stretch Preferred (Ondo Tokenized)', 'Strategy Stretch Preferred'],
    ['Strategy PP Variable xStock', 'Strategy PP Variable'],
    ['Alphabet Class A • Robinhood Token', 'Alphabet Class A'],
    ['Alphabet Class C (Ondo Tokenized Stock)', 'Alphabet Class C'],
    ['SpaceX Tokenized Stock (Reality)', 'SpaceX'],
    ['SpaceX (Backpack Securities)', 'SpaceX'],
    ['Wrapped SP500 xStock', 'Wrapped SP500'],
    ['Taiwan Semiconductor Manufacturing (Ondo Tokenized Stock)', 'Taiwan Semiconductor Manufacturing'],
    ['Securitize', 'Securitize'],
    ['Tether Gold', 'Tether Gold'],
  ]
  for (const [name, company] of cases) {
    assert.equal(stockCompanyName(name), company, `${name} reads as ${company}`)
  }
})

check('a catalog match is exact — an xStocks row finds its mint, by id and by exact symbol', () => {
  assert.equal(catalogMatchForStock(row('nvidia-xstock', 'NVDAX', 'NVIDIA xStock'))?.symbol, 'NVDAX')
  assert.equal(catalogMatchForStock(row('circle-xstock', 'CRCLX', 'Circle xStock'))?.symbol, 'CRCLX')
  assert.equal(catalogMatchForStock(row('spacex-xstocks', 'SPCXX', 'SpaceX xStock'))?.symbol, 'SPCXX')
  assert.equal(
    catalogMatchForStock(row('an-id-coingecko-renamed', 'AAPLX', 'Apple xStock'))?.symbol,
    'AAPLX',
    'the exact-symbol fallback still finds a renamed id',
  )
  assert.equal(catalogMatchForStock(row('pax-gold', 'PAXG', 'PAX Gold'))?.symbol, 'PAXG', 'commodities match by id')
})

check('no row opens another issuer’s token — the suffix-strip matches are gone', () => {
  const wrongBefore: [string, string, string][] = [
    ['nvidia-bstocks', 'NVDAB', 'NVIDIA (bStocks Tokenized Stock)'],
    ['coinbase-bstocks-tokenized-stock', 'COINB', 'Coinbase (bStocks Tokenized Stock)'],
    ['circle-internet-group-bstock', 'CRCLB', 'Circle Internet Group (bStocks Tokenized Stock)'],
    ['tesla-bstocks-tokenized-stock', 'TSLAB', 'Tesla (bStocks Tokenized Stock)'],
    ['apple-bstocks-tokenized-stock', 'AAPLB', 'Apple (bStocks Tokenized Stock)'],
    ['amazon-bstocks', 'AMZNB', 'Amazon (bStocks Tokenized Stock)'],
    ['nvidia-robinhood-tokenized-stock', 'NVDA', 'NVIDIA • Robinhood Token'],
    ['meta-platforms-robinhood-tokenized-stock', 'META', 'Meta Platforms • Robinhood Token'],
    ['tesla-robinhood-tokenized-stock', 'TSLA', 'Tesla • Robinhood Token'],
    ['circle-internet-group-robinhood-tokenized-stock', 'CRCL', 'Circle Internet Group • Robinhood Token'],
    ['spacex-backpack-securities', 'SPCX', 'SpaceX (Backpack Securities)'],
    ['spacex-robinhood-tokenized-stock', 'SPCX', 'SpaceX • Robinhood Token'],
    ['marvell-xstock', 'MRVLX', 'Marvell xStock'],
    ['tether-gold', 'XAUT', 'Tether Gold'],
  ]
  for (const [id, symbol, name] of wrongBefore) {
    assert.equal(catalogMatchForStock(row(id, symbol, name)), undefined, `${symbol} (${name}) matches nothing`)
  }
})

check('the wiring: the table renders the identity helpers and no suffix-strip survives in src', () => {
  const entrySource = readFileSync(
    new URL('../src/features/markets/markets-feature-entry.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(
    entrySource.includes("from '@/features/markets/util/stock-identity'"),
    'the Markets screen imports the identity helpers',
  )
  assert.ok(entrySource.includes('name={stockCompanyName(stock.name)}'), 'the row title is the company name')
  assert.ok(
    entrySource.includes('`${stock.symbol} · ${issuer}`'),
    'the row sub-line carries the symbol with its issuer',
  )
  assert.ok(!entrySource.includes('replace(/[XB]$/'), 'the entry no longer strips symbol suffixes')
  const utilSource = readFileSync(new URL('../src/features/markets/util/stock-identity.ts', import.meta.url), 'utf8')
  assert.ok(!utilSource.includes('replace(/[XB]$/'), 'the identity util never strips symbol suffixes')
})

console.log(`\n${passed} stock identity checks passed`)
