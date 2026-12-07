// Offline checks for the Asset tab's category split and symbol
// resolution. Run with:
//   node scripts/check-asset-categories.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N41: the Asset total's crypto / stocks / commodities
// split inferred the category from the resolved symbol, and for
// non-catalog mints that symbol is whatever the provider's token
// metadata claims. A junk token naming itself AAPL or XAU therefore
// landed in the stocks or commodities bucket, even though the code
// comment promised "Unknown mints stay in crypto" and the Swap
// screen refuses outside labels for identity. The category is now
// read from the catalog entry alone: only catalog mints can be
// stocks or commodities, and a provider symbol is display text,
// never a category input. These checks pin that split — symbol
// resolution and category resolution are separate paths, and only
// one of them ever looks at fetched symbols.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { catalogByMint, resolveTokenSymbol } = await import('../src/features/catalog/token-catalog.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const AAPLX = 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp'
const PAXG = '5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW'
const UNKNOWN = 'StrayMint1111111111111111111111111111111'

// The category rule the screen applies, stated once here so the
// checks below read as the behaviour they pin: the catalog entry's
// own category, crypto for anything the catalog does not know.
const categoryOf = (mint: string) => catalogByMint(mint)?.category ?? 'crypto'

check('catalog mints keep the category the catalog itself declares', () => {
  assert.equal(categoryOf(USDC), 'crypto')
  assert.equal(categoryOf(AAPLX), 'stocks')
  assert.equal(categoryOf(PAXG), 'commodities')
})

check('an unknown mint stays in crypto whatever symbol the provider claims for it', () => {
  // The fetched symbol resolves for DISPLAY...
  assert.equal(resolveTokenSymbol(UNKNOWN, { [UNKNOWN]: 'AAPL' }), 'AAPL')
  assert.equal(resolveTokenSymbol(UNKNOWN, { [UNKNOWN]: 'XAU' }), 'XAU')
  // ...but the category path never consults it: no catalog entry,
  // no stocks or commodities bucket.
  assert.equal(catalogByMint(UNKNOWN), undefined)
  assert.equal(categoryOf(UNKNOWN), 'crypto')
})

check('the catalog symbol wins over a fetched symbol for the same mint', () => {
  assert.equal(resolveTokenSymbol(USDC, { [USDC]: 'FAKE' }), 'USDC')
  assert.equal(resolveTokenSymbol(AAPLX, {}), 'AAPLX')
})

check('an unknown mint with no fetched symbol resolves to no symbol at all', () => {
  assert.equal(resolveTokenSymbol(UNKNOWN, {}), undefined)
  assert.equal(resolveTokenSymbol(UNKNOWN), undefined)
})

const marketsSource = readFileSync(
  new URL('../src/features/markets/markets-feature-entry.tsx', import.meta.url),
  'utf8',
)

check('the screen wires the category to the catalog and the symbols to the batched hook', () => {
  assert.ok(
    marketsSource.includes("catalogByMint(mint)?.category ?? 'crypto'"),
    'categoryOf reads the catalog entry, nothing else',
  )
  assert.ok(!marketsSource.includes('stockSymbols'), 'the provider stock symbol set is gone')
  assert.ok(!marketsSource.includes('commoditySymbols'), 'the provider commodity symbol set is gone')
  assert.ok(
    marketsSource.includes('useTokenSymbols(unknownMints)'),
    'unknown-mint symbols come through the batched hook',
  )
  assert.ok(!marketsSource.includes('for (const mint of unknownMints)'), 'the sequential per-mint loop is gone')
  assert.ok(!marketsSource.includes('await fetchTokenInfo'), 'no single-token info call remains in the screen')
})

console.log(`\n${passed} asset category checks passed`)
