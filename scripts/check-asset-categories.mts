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
// stocks or commodities, and a provider symbol is never a category
// input.
//
// Finding N43 closed the remaining half: the provider symbol still
// resolved as the row's DISPLAY identity, so a junk token calling
// itself USDC rendered as "USDC" (with the provider logo beside
// it). Symbol resolution is now catalog-only too — a non-catalog
// mint resolves to no symbol and renders under the neutral label
// built from its own address — and the fetched-symbol pass is gone
// entirely. These checks pin both splits: category resolution and
// symbol resolution are separate paths, and neither of them ever
// looks at a provider-claimed symbol anymore.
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

check('an unknown mint stays in crypto and never resolves a provider-claimed symbol', () => {
  // Resolution takes no fetched-symbol input at all (finding N43):
  // whatever the provider's metadata claims for this mint — AAPL,
  // XAU, USDC — none of it can reach the resolver, so the mint
  // renders under its neutral address label...
  assert.equal(resolveTokenSymbol(UNKNOWN), undefined)
  // ...and the category path agrees: no catalog entry, no stocks
  // or commodities bucket.
  assert.equal(catalogByMint(UNKNOWN), undefined)
  assert.equal(categoryOf(UNKNOWN), 'crypto')
})

check('a catalog mint resolves to its own verified symbol', () => {
  assert.equal(resolveTokenSymbol(USDC), 'USDC')
  assert.equal(resolveTokenSymbol(AAPLX), 'AAPLX')
})

const marketsSource = readFileSync(
  new URL('../src/features/markets/markets-feature-entry.tsx', import.meta.url),
  'utf8',
)

check('the screen wires the category and the symbols to the catalog alone', () => {
  assert.ok(
    marketsSource.includes("catalogByMint(mint)?.category ?? 'crypto'"),
    'categoryOf reads the catalog entry, nothing else',
  )
  assert.ok(!marketsSource.includes('stockSymbols'), 'the provider stock symbol set is gone')
  assert.ok(!marketsSource.includes('commoditySymbols'), 'the provider commodity symbol set is gone')
  assert.ok(
    marketsSource.includes('resolveTokenSymbol(mint)'),
    'row symbols resolve through the catalog-only helper',
  )
  assert.ok(!marketsSource.includes('useTokenSymbols'), 'the fetched-symbol pass is gone from the screen')
  assert.ok(!marketsSource.includes('for (const mint of unknownMints)'), 'the sequential per-mint loop is gone')
  assert.ok(!marketsSource.includes('await fetchTokenInfo'), 'no single-token info call remains in the screen')
})

console.log(`\n${passed} asset category checks passed`)
