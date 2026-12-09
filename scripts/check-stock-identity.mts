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
//
// Finding N70 (user order from the 1.3.10 APK test): the bStocks
// rows come out of the Stocks list entirely. bStocks has no
// verified mint in the catalog, so every bStocks row (NVDAB,
// CRCLB, SPCXB, COINB — 28 of the live category's 100 rows)
// could only ever answer "Not available for swap", and the user
// ordered them removed, not labelled. The filter keys on the
// issuer read from CoinGecko's name, never on the symbol suffix,
// and it is applied in the tokenized-stock fetch only — the
// commodities path shares the parser and keeps every row.
//
// Finding N71 (user report from the 1.3.10 APK test): the
// Strategy PP Variable xStock row (STRCX) answered with the
// not-available explanation even though it is a genuine xStocks
// token — it was simply missing from the catalog, so the exact
// match had nothing to find. Its mint was verified live on
// Solana mainnet (Token-2022, decimals 8, the xStocks extension
// pattern, read from two independent RPC endpoints) and the
// entry now sits in the catalog with the rest of the xStocks.
//
// Finding N75 (user order from the 1.3.11 APK test): the N70
// treatment extends to every row without a catalog match. The
// Stocks list still carried 51 explanation-only rows from the
// issuers with no Solana mint (Ondo, Reality, Robinhood,
// Coinbase, EQX, Backpack, Securitize — the user's screenshot
// names SECZ, RCRCL, PDDON, CRCL, CRCLON, RMSTR), and the user
// ordered them deleted from the list like bStocks, then
// extended the same Solana-only rule to Commodities (KAU, KAG
// and CGO leave; PAXG, XAUT0 and VNXAU stay). Both fetches now
// pass their parsed rows through onlySwappable, which keeps
// exactly the rows catalogMatchForStock resolves. Verified live
// 2026-12-09 through the real modules: stocks 100 parsed ->
// 21 listed (all xStocks), commodities 6 -> 3. The N70 checks
// below remain as pins of the first, issuer-keyed gate; the
// N75 checks pin the composed outcome.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { catalogMatchForStock, onlySwappable, stockCompanyName, stockIssuer, withoutBStocks } =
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

check('the Strategy PP Variable xStock row resolves to its own catalog entry (N71)', () => {
  const match = catalogMatchForStock(row('strategy-pp-variable-xstock', 'STRCX', 'Strategy PP Variable xStock'))
  assert.equal(match?.symbol, 'STRCX')
  assert.equal(match?.mint, 'Xs78JED6PFZxWc2wCEPspZW9kL3Se5J7L5TChKgsidH')
  assert.equal(match?.category, 'stocks')
  assert.equal(match?.decimals, 8)
})

check('the remaining live xStocks rows resolve to their own catalog entries (N74)', () => {
  const cases: [string, string, string, string][] = [
    ['anthropic-xstock', 'ANTX', 'Anthropic xStock', 'XsYzw7XHj8K2WHeoeNQVyevMmzjzXfcJ8tQ4FmdN1DL'],
    ['intel-xstock', 'INTCX', 'Intel xStock', 'XshPgPdXFRWB8tP1j82rebb2Q9rPgGX37RuqzohmArM'],
    [
      'sandisk-corporation-xstock',
      'SNDKX',
      'Sandisk Corporation xStock',
      'Xswbpc8UqU6e1j9QZEWCjBMjyvz4twqD7PCy6j2e7jj',
    ],
    ['sk-hynix-xstock', 'SKHYX', 'SK Hynix xStock', 'XsnhgGRQwhExfS2bmWzR6EYddKGPRGDEjeJsatkmKqU'],
    ['marvell-xstock', 'MRVLX', 'Marvell xStock', 'XsuxRGDzbLjnJ72v74b7p9VY6N66uYgTCyfwwRjVCJA'],
  ]
  for (const [id, symbol, name, mint] of cases) {
    const match = catalogMatchForStock(row(id, symbol, name))
    assert.equal(match?.symbol, symbol, `${symbol} resolves`)
    assert.equal(match?.mint, mint, `${symbol} opens its own mint`)
    assert.equal(match?.category, 'stocks')
    assert.equal(match?.decimals, 8)
  }
})

check('the Tether Gold row resolves to the XAUT0 catalog entry (N73)', () => {
  const match = catalogMatchForStock(row('tether-gold-tokens', 'XAUT0', 'Tether Gold Tokens'))
  assert.equal(match?.symbol, 'XAUT0')
  assert.equal(match?.mint, 'AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P')
  assert.equal(match?.category, 'commodities')
  assert.equal(match?.decimals, 6)
  // The native coin's row can never resolve: CoinGecko lists no
  // Solana platform for tether-gold, so nothing may match it — the
  // commodities fetch lists tether-gold-tokens instead (N73).
  assert.equal(catalogMatchForStock(row('tether-gold', 'XAUT', 'Tether Gold')), undefined)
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
    ['tether-gold', 'XAUT', 'Tether Gold'],
  ]
  for (const [id, symbol, name] of wrongBefore) {
    assert.equal(catalogMatchForStock(row(id, symbol, name)), undefined, `${symbol} (${name}) matches nothing`)
  }
})

check('bStocks rows are excluded from the stocks list and every other issuer survives (N70)', () => {
  const rows = [
    row('nvidia-bstocks', 'NVDAB', 'NVIDIA (bStocks Tokenized Stock)'),
    row('nvidia-xstock', 'NVDAX', 'NVIDIA xStock'),
    row('circle-internet-group-bstock', 'CRCLB', 'Circle Internet Group (bStocks Tokenized Stock)'),
    row('circle-xstock', 'CRCLX', 'Circle xStock'),
    row('spacex-bstocks', 'SPCXB', 'SpaceX (bStocks Tokenized Stock)'),
    row('tesla-ondo-tokenized-stock', 'TSLAON', 'Tesla (Ondo Tokenized Stock)'),
    row('meta-coinbase-tokenized-stock', 'METAC', 'Meta (Coinbase Tokenized Stock)'),
    row('meta-platforms-eqx-tokenized-stock', 'EQMETA', 'Meta Platforms (EQX Tokenized Stock)'),
    row('nvidia-robinhood-tokenized-stock', 'NVDA', 'NVIDIA • Robinhood Token'),
    row('spacex-reality', 'SPCX', 'SpaceX Tokenized Stock (Reality)'),
    row('spacex-backpack-securities', 'SPCX', 'SpaceX (Backpack Securities)'),
    row('securitize', 'SCTZ', 'Securitize'),
  ]
  assert.deepEqual(
    withoutBStocks(rows).map((stock) => stock.id),
    [
      'nvidia-xstock',
      'circle-xstock',
      'tesla-ondo-tokenized-stock',
      'meta-coinbase-tokenized-stock',
      'meta-platforms-eqx-tokenized-stock',
      'nvidia-robinhood-tokenized-stock',
      'spacex-reality',
      'spacex-backpack-securities',
      'securitize',
    ],
    'only the bStocks rows are gone, the survivors keep their order',
  )
})

check('the exclusion keys on the issuer, never on a symbol ending in B (N70)', () => {
  assert.deepEqual(
    withoutBStocks([row('a-bstocks-row-with-a-plain-symbol', 'NVDA', 'NVIDIA (bStocks Tokenized Stock)')]),
    [],
    'a bStocks row is excluded even when its symbol carries no B suffix',
  )
  const bEndingNeighbours = [
    row('an-ondo-row-whose-symbol-ends-in-b', 'FOOB', 'Foo (Ondo Tokenized Stock)'),
    row('a-robinhood-row-whose-symbol-ends-in-b', 'BARB', 'Bar • Robinhood Token'),
  ]
  assert.deepEqual(
    withoutBStocks(bEndingNeighbours).map((stock) => stock.id),
    ['an-ondo-row-whose-symbol-ends-in-b', 'a-robinhood-row-whose-symbol-ends-in-b'],
    'another issuer’s B-ending symbol is a different token and stays listed',
  )
})

check('commodity rows pass the filter untouched — none of them is a bStocks row (N70)', () => {
  const commodities = [row('pax-gold', 'PAXG', 'PAX Gold'), row('tether-gold', 'XAUT', 'Tether Gold')]
  assert.deepEqual(withoutBStocks(commodities), commodities)
})

check('only catalog-matched rows reach the stocks list — the composed gates keep just the swappable (N75)', () => {
  const rows = [
    row('nvidia-bstocks', 'NVDAB', 'NVIDIA (bStocks Tokenized Stock)'),
    row('nvidia-xstock', 'NVDAX', 'NVIDIA xStock'),
    row('circle-internet-group-bstock', 'CRCLB', 'Circle Internet Group (bStocks Tokenized Stock)'),
    row('circle-xstock', 'CRCLX', 'Circle xStock'),
    row('spacex-bstocks', 'SPCXB', 'SpaceX (bStocks Tokenized Stock)'),
    row('tesla-ondo-tokenized-stock', 'TSLAON', 'Tesla (Ondo Tokenized Stock)'),
    row('meta-coinbase-tokenized-stock', 'METAC', 'Meta (Coinbase Tokenized Stock)'),
    row('meta-platforms-eqx-tokenized-stock', 'EQMETA', 'Meta Platforms (EQX Tokenized Stock)'),
    row('nvidia-robinhood-tokenized-stock', 'NVDA', 'NVIDIA • Robinhood Token'),
    row('spacex-reality', 'SPCX', 'SpaceX Tokenized Stock (Reality)'),
    row('spacex-backpack-securities', 'SPCX', 'SpaceX (Backpack Securities)'),
    row('securitize', 'SECZ', 'Securitize'),
  ]
  assert.deepEqual(
    onlySwappable(withoutBStocks(rows)).map((stock) => stock.id),
    ['nvidia-xstock', 'circle-xstock'],
    'of the live mix, only the two rows with a catalog mint are listed',
  )
  assert.deepEqual(
    onlySwappable(rows).map((stock) => stock.id),
    ['nvidia-xstock', 'circle-xstock'],
    'the swappable gate alone absorbs the bStocks rows too — they match nothing',
  )
})

check('the rows the user named from the 1.3.11 screenshot match nothing and never reach the list (N75)', () => {
  const named: [string, string, string][] = [
    ['securitize', 'SECZ', 'Securitize'],
    ['circle-internet-group-reality', 'RCRCL', 'Circle Internet Group Tokenized Stock (Reality)'],
    ['pdd-holdings-ondo-tokenized-stock', 'PDDON', 'PDD Holdings (Ondo Tokenized Stock)'],
    ['circle-internet-group-robinhood-tokenized-stock', 'CRCL', 'Circle Internet Group • Robinhood Token'],
    ['circle-internet-group-ondo-tokenized-stock', 'CRCLON', 'Circle Internet Group (Ondo Tokenized Stock)'],
    ['strategy-reality', 'RMSTR', 'Strategy Tokenized Stock (Reality)'],
  ]
  for (const [id, symbol, name] of named) {
    assert.equal(catalogMatchForStock(row(id, symbol, name)), undefined, `${symbol} (${name}) matches nothing`)
  }
  assert.deepEqual(
    onlySwappable(named.map(([id, symbol, name]) => row(id, symbol, name))),
    [],
    'none of the named rows survives the gate',
  )
})

check('a row whose id names a catalog coin of another category matches nothing (N76)', () => {
  // catalogByCoinId searches the whole catalog: before N76 the id
  // half of the match returned a crypto entry for a category row
  // carrying that coin's id, where the symbol half has always
  // been bound to the stock and commodity entries. The id is the
  // authoritative identity, so such a row is that other coin, not
  // a stock row — it matches nothing and does not fall through to
  // the symbol half, even when its symbol is a stock symbol.
  assert.equal(catalogMatchForStock(row('solana', 'SOL', 'Solana')), undefined, 'a crypto id matches nothing')
  assert.equal(
    catalogMatchForStock(row('solana', 'NVDAX', 'NVIDIA xStock')),
    undefined,
    'a crypto id does not fall through to a stock symbol',
  )
  assert.deepEqual(
    onlySwappable([row('solana', 'SOL', 'Solana'), row('nvidia-xstock', 'NVDAX', 'NVIDIA xStock')]).map(
      (stock) => stock.id,
    ),
    ['nvidia-xstock'],
    'the gate drops the crypto-id row and keeps the genuine stock row',
  )
})

check('the commodities list carries only the three Solana rows (N75)', () => {
  const commodities = [
    row('pax-gold', 'PAXG', 'PAX Gold'),
    row('kinesis-gold', 'KAU', 'Kinesis Gold'),
    row('kinesis-silver', 'KAG', 'Kinesis Silver'),
    row('tether-gold-tokens', 'XAUT0', 'Tether Gold Tokens'),
    row('vnx-gold', 'VNXAU', 'VNX Gold'),
    row('comtech-gold', 'CGO', 'ComTech Gold'),
  ]
  assert.deepEqual(
    onlySwappable(commodities).map((stock) => stock.id),
    ['pax-gold', 'tether-gold-tokens', 'vnx-gold'],
    'PAXG, XAUT0 and VNXAU stay in their order; KAU, KAG and CGO are gone',
  )
})

check('the wiring: the bStocks filter is applied in the stocks fetch and nowhere else (N70)', () => {
  const utilSource = readFileSync(new URL('../src/features/markets/util/stock-identity.ts', import.meta.url), 'utf8')
  assert.ok(
    utilSource.includes("stockIssuer(stock.name) !== 'bStocks'"),
    'the filter decides by the issuer read from the name',
  )
  assert.ok(!utilSource.includes("endsWith('B')"), 'the filter never looks at the symbol suffix')
  const clientSource = readFileSync(
    new URL('../src/features/markets/data-access/coingecko-client.ts', import.meta.url),
    'utf8',
  )
  const stocksFetch = clientSource.slice(
    clientSource.indexOf('export async function fetchTokenizedStocks'),
    clientSource.indexOf('export async function fetchTokenizedCommodities'),
  )
  assert.ok(
    stocksFetch.includes('return onlySwappable(withoutBStocks(parseTokenizedMarkets(json)))'),
    'the tokenized-stock fetch composes the issuer gate and the swappable gate',
  )
  const commoditiesFetch = clientSource.slice(clientSource.indexOf('export async function fetchTokenizedCommodities'))
  assert.ok(!commoditiesFetch.includes('withoutBStocks'), 'the commodities fetch is not bStocks-filtered')
})

check('the wiring: the swappable gate decides by the catalog match and closes both fetches (N75)', () => {
  const utilSource = readFileSync(new URL('../src/features/markets/util/stock-identity.ts', import.meta.url), 'utf8')
  assert.ok(
    utilSource.includes('catalogMatchForStock(stock) !== undefined'),
    'the gate keeps exactly the rows the exact match resolves',
  )
  const clientSource = readFileSync(
    new URL('../src/features/markets/data-access/coingecko-client.ts', import.meta.url),
    'utf8',
  )
  const commoditiesFetch = clientSource.slice(clientSource.indexOf('export async function fetchTokenizedCommodities'))
  assert.ok(
    commoditiesFetch.includes('return onlySwappable(parseTokenizedMarkets(json))'),
    'the commodities fetch passes its parsed rows through the same gate',
  )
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
