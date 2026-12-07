// Offline checks for the Wallet portfolio's row symbols. Run with:
//   node scripts/check-portfolio-symbols.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N42 (inherited from v1.3.2): the portfolio rendered every
// SPL row with symbol={ellipsify(row.mint, 6)}, so USDC showed as
// EPjFWd...TDt1v even though its identity sits in the verified
// catalog and the Markets list showed USDC for the same holding —
// under a section comment that itself says "logo, symbol and
// balance". Rows now carry the resolved symbol: the shared
// resolveTokenSymbol the Markets asset list uses, with the
// ellipsified mint kept strictly as the last-resort fallback for a
// mint the catalog cannot name.
//
// Finding N43 then removed the middle tier the N42 fix had used:
// the batched fetched symbols let a junk airdrop token calling
// itself USDC render as "USDC", provider logo beside it — the
// impersonation the Swap screen's identity resolution refuses.
// Resolution is catalog-only now, and the portfolio takes no
// provider logo for a non-catalog mint either, so an unverified
// holding renders as its ellipsified mint with the neutral letter
// tile, never under a borrowed identity.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { resolveTokenSymbol } = await import('../src/features/catalog/token-catalog.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const UNKNOWN = 'StrayMint1111111111111111111111111111111'

check('a catalog holding shows its catalog symbol — USDC renders as USDC', () => {
  assert.equal(resolveTokenSymbol(USDC), 'USDC')
})

check('a non-catalog holding never renders a provider-claimed symbol (finding N43)', () => {
  // Resolution takes no fetched-symbol input at all: a junk token
  // whose provider metadata claims "USDC" has no path to that
  // label here — it resolves to undefined and the row falls back
  // to the ellipsified mint.
  assert.equal(resolveTokenSymbol(UNKNOWN), undefined)
})

const portfolioSource = readFileSync(
  new URL('../src/features/wallet/wallet-feature-portfolio.tsx', import.meta.url),
  'utf8',
)

check('the portfolio wires rows through the shared resolution, with the mint as fallback only', () => {
  assert.ok(
    portfolioSource.includes('resolveTokenSymbol(holding.mint)'),
    'rows resolve their symbol through the shared catalog-only helper',
  )
  assert.ok(!portfolioSource.includes('useTokenSymbols'), 'the fetched-symbol pass is gone from the portfolio')
  assert.ok(!portfolioSource.includes('useTokenImages'), 'no provider logo pass remains in the portfolio')
  assert.ok(
    portfolioSource.includes('symbol={row.symbol ?? ellipsify(row.mint, 6)}'),
    'the ellipsified mint is only the fallback when no symbol resolved',
  )
  assert.ok(!portfolioSource.includes('symbol={ellipsify(row.mint, 6)}'), 'the bare ellipsified symbol is gone')
  assert.ok(portfolioSource.includes('symbol="SOL"'), 'the native SOL row is unchanged')
})

console.log(`\n${passed} portfolio symbol checks passed`)
