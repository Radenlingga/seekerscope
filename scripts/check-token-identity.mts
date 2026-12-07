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
//
// The S2 hardening (Accio's attack-class audit of the same code):
// the neutral label builder itself echoed non-mint input — a
// string like 'USDC' came back as the symbol 'USDC', and a path
// string came back as a mangled slice of itself. No caller could
// spend it yet (the one caller waits for on-chain decimals
// first), but the builder is display code and the next caller
// might not validate. The builder now checks the mint shape
// itself (base58, 32–44 characters) and answers anything else
// with one fixed label; the last checks pin Accio's exact cases.
//
// The same probe's tail (Accio's prebuild-path round): a doubled
// ?mint=a&mint=b parameter arrives as an array, the decimals
// query throws on it, and the pending mint stayed armed forever
// under a hardcoded English sentence. The rejection is unchanged
// — no token is applied — but the pending state now settles on
// the error and both of that block's sentences come from the
// dictionaries; the final checks pin the wiring and the keys.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { resolveTokenIdentity, shortMintLabel, UNKNOWN_TOKEN_LABEL } =
  await import('../src/features/swap/util/resolve-token-identity.ts')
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
// catalog — the attacker's mint from the finding. (The original
// fixture spelled 'EvilMintFake…', whose 'l' is not in the base58
// alphabet at all; since the S2 hardening the builder itself
// checks the shape, so the fixture has to be genuinely
// mint-shaped for the truncation checks below to mean anything.)
const FOREIGN_MINT = 'FakeMint111111111111111111111111111111'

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
  assert.match(identity.symbol, /^Fake\.\.\.1111$/)
})

check('the neutral label is the first 4 and last 4 characters of the mint', () => {
  assert.equal(shortMintLabel(FOREIGN_MINT), 'Fake...1111')
  assert.equal(shortMintLabel(USDC_MINT), 'EPjF...Dt1v')
})

// The S2 hardening (Accio's attack-class audit): the label builder
// used to echo any short input verbatim and slice anything longer,
// so a non-mint string handed to the resolver came back wearing
// the neutral label's clothes — resolveTokenIdentity('USDC')
// returned the symbol 'USDC' itself. The builder now only labels
// mint-shaped strings (base58, 32–44 chars); everything else gets
// the one fixed label that echoes nothing.
check('a non-mint input never echoes back as its own label (S2)', () => {
  const bySymbol = resolveTokenIdentity('USDC')
  assert.equal(bySymbol.known, false)
  assert.equal(bySymbol.symbol, UNKNOWN_TOKEN_LABEL)
  assert.notEqual(bySymbol.symbol, 'USDC')
  assert.equal(bySymbol.name, UNKNOWN_TOKEN_LABEL)

  const byPath = resolveTokenIdentity('../../etc/passwd')
  assert.equal(byPath.known, false)
  assert.equal(byPath.symbol, UNKNOWN_TOKEN_LABEL)
  assert.ok(!byPath.symbol.includes('..'), 'no fragment of the path survives into the label')
  assert.ok(!byPath.symbol.includes('/'), 'no path separator survives into the label')
})

check('the label builder accepts exactly the mint shape and nothing else (S2)', () => {
  // Both ends of the Solana base58 length range still truncate.
  assert.equal(shortMintLabel('1'.repeat(32)), '1111...1111')
  assert.equal(shortMintLabel('1'.repeat(44)), '1111...1111')
  // Too short, too long, empty, and off-alphabet inputs (0 and O
  // are not base58) all fall to the fixed label.
  assert.equal(shortMintLabel('abc123'), UNKNOWN_TOKEN_LABEL)
  assert.equal(shortMintLabel('1'.repeat(45)), UNKNOWN_TOKEN_LABEL)
  assert.equal(shortMintLabel(''), UNKNOWN_TOKEN_LABEL)
  assert.equal(shortMintLabel('0'.repeat(36)), UNKNOWN_TOKEN_LABEL)
  assert.equal(shortMintLabel('O'.repeat(36)), UNKNOWN_TOKEN_LABEL)
  assert.equal(UNKNOWN_TOKEN_LABEL, 'Unknown')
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

check('an unreadable deep-linked mint settles its pending state and speaks the dictionary', () => {
  const entrySource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
  assert.ok(
    /if \(pendingMint && mintDecimals\.isError\) \{\s*setPendingMint\(undefined\)\s*setLinkMintError\(true\)/.test(
      entrySource,
    ),
    'the error adjustment clears the pending mint and raises the note in the same pass',
  )
  assert.ok(entrySource.includes("t('swap.mintUnreadable')"), 'the error note renders from the dictionary')
  assert.ok(entrySource.includes("t('swap.readingMintDecimals')"), 'the pending note renders from the dictionary')
  assert.ok(
    !entrySource.includes('That mint could not be read on this cluster.'),
    'the hardcoded English error sentence is gone',
  )
  assert.ok(
    !entrySource.includes('Reading token decimals from the mint account...'),
    'the hardcoded English pending sentence is gone',
  )
})

check('the two mint-note keys carry a real translation in all eight dictionaries', () => {
  const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
  const localesSource = readFileSync(
    new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
    'utf8',
  )
  for (const key of ['swap.mintUnreadable', 'swap.readingMintDecimals']) {
    assert.equal((i18nSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 2, `en + id carry ${key}`)
    assert.equal(
      (localesSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length,
      6,
      `the six locale dictionaries carry ${key}`,
    )
    const values = [...(i18nSource + localesSource).matchAll(new RegExp(`'${key}':\\s*'([^']+)'`, 'g'))].map(
      (match) => match[1],
    )
    assert.equal(values.length, 8, `all eight dictionaries give ${key} a value`)
    assert.ok(
      values.every((value) => value.trim().length > 0),
      `no dictionary leaves ${key} blank`,
    )
  }
})

console.log(`\n${passed} token identity checks passed`)
