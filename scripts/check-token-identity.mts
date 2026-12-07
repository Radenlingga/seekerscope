// Offline checks for the deep-link token identity resolution. Run with:
//   node scripts/check-token-identity.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Accio's APK-level review of v1.3.6 found that the swap screen took
// the display symbol for a deep-linked mint from the URL itself:
// seekerscope://swap?mint=<foreign mint>&symbol=USDC rendered "USDC"
// for an asset that is not USDC. The fix resolves the display
// identity from the app's own sources only (quick swap list, then the
// shared catalog, else a neutral truncated-address label), and the
// swap entry no longer reads the symbol parameter at all. These
// checks pin that resolution logic.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { resolveTokenIdentity, shortMintLabel } = await import('../src/features/swap/util/resolve-token-identity.ts')
const { TOKEN_CATALOG } = await import('../src/features/catalog/token-catalog.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const SOL_MINT = 'So11111111111111111111111111111111111111112'
// A base58-shaped mint that is in neither the quick list nor the
// catalog — the attacker's mint from the finding.
const FOREIGN_MINT = 'EvilMintFake1111111111111111111111111111111'

check('the foreign mint used by the checks is really unknown to the app', () => {
  assert.equal(
    TOKEN_CATALOG.find((entry) => entry.mint === FOREIGN_MINT),
    undefined,
  )
})

check('a catalog mint resolves to the catalog identity even when the URL claims another symbol', () => {
  // Models the entry flow: the link carried symbol=EVIL, the entry
  // ignores it and resolves from the mint alone.
  const identity = resolveTokenIdentity(USDC_MINT)
  assert.equal(identity.known, true)
  assert.equal(identity.symbol, 'USDC')
  assert.equal(identity.name, 'USD Coin')
})

check('a quick-list mint resolves to its own identity', () => {
  const identity = resolveTokenIdentity(SOL_MINT)
  assert.equal(identity.known, true)
  assert.equal(identity.symbol, 'SOL')
})

check('a catalog-only mint resolves to the catalog identity', () => {
  const pyth = TOKEN_CATALOG.find((entry) => entry.symbol === 'PYTH')
  assert.ok(pyth)
  const identity = resolveTokenIdentity(pyth.mint)
  assert.equal(identity.known, true)
  assert.equal(identity.symbol, 'PYTH')
  assert.equal(identity.name, pyth.name)
})

check('a foreign mint labelled USDC by the URL gets the truncated-address label, never USDC', () => {
  const identity = resolveTokenIdentity(FOREIGN_MINT)
  assert.equal(identity.known, false)
  assert.equal(identity.symbol, shortMintLabel(FOREIGN_MINT))
  assert.notEqual(identity.symbol, 'USDC')
  assert.equal(identity.name, identity.symbol)
})

check('a foreign mint with no symbol parameter at all resolves the same safe way', () => {
  const identity = resolveTokenIdentity(FOREIGN_MINT)
  assert.equal(identity.known, false)
  assert.match(identity.symbol, /^Evil\.\.\.1111$/)
})

check('the neutral label is the first 4 and last 4 characters of the mint', () => {
  assert.equal(shortMintLabel(FOREIGN_MINT), 'Evil...1111')
  assert.equal(shortMintLabel(USDC_MINT), 'EPjF...Dt1v')
})

// Wiring check (Accio suggestion, round 137d): the resolver checks
// above stay green even if someone re-wires the swap screen to trust
// the URL again, so pin the WIRING itself — the deep-link params of
// the swap entry must not carry a symbol at all.
check('the swap screen wiring never reads a symbol from the deep link', () => {
  const entrySource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
  assert.ok(!entrySource.includes('params.symbol'), 'params.symbol must not be read anywhere in the swap entry')
  const paramsType = entrySource.match(/useLocalSearchParams<\{[^}]*\}>/)
  assert.ok(paramsType, 'the deep-link params type is present')
  assert.ok(!paramsType[0].includes('symbol'), 'the deep-link params type must not declare a symbol field')
  const pendingType = entrySource.match(/\[pendingMint, setPendingMint\] = useState<\{([^}]*)\}/)
  assert.ok(pendingType, 'the pending mint state type is present')
  assert.ok(!pendingType[1].includes('symbol'), 'the pending mint state must not carry a symbol field')
  assert.ok(
    entrySource.includes('resolveTokenIdentity(pendingMint.mint)'),
    'the display identity comes from the resolver',
  )
})

console.log(`\n${passed} token identity checks passed`)
