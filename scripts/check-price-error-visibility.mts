// Offline checks for the price-error visibility rule. Run with:
//   node scripts/check-price-error-visibility.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N28 (real phone): the Wallet portfolio's "Price error"
// banner never went away. React Query keeps a query's last
// successful data when a background refetch fails (one CoinGecko
// 429 is enough), but the error stays set on the query, and the card
// rendered `solPrice.error ?? tokenPrices.error` unconditionally —
// so the banner sat over figures that were already priced from the
// kept data, for the rest of the session. The rule now lives in the
// pure helper visiblePriceError: an error is shown only when the
// failed query has no data at all. These checks pin the rule, and
// the wiring checks pin that both screens which share the pattern
// (Wallet portfolio and the Markets asset view) route through the
// helper instead of the raw error chain.
//
// Finding N44: WHAT the banner says was as raw as when it showed.
// Both banners rendered formatError(error) under a hardcoded
// English "Price error" title, and the catalog-incompleteness error
// the N38 fix taught the client to throw is a developer sentence
// carrying a raw mint address — so that sentence could land on the
// user's screen verbatim. The banners now render only friendly
// localized keys (the pricesUnavailable title the totals already
// used, plus a priceErrorHint sentence), and the wiring checks
// below pin that no raw error text reaches either banner. The
// data-layer message itself stays informative for debugging; only
// the display changed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { visiblePriceError } = await import('../src/features/wallet/util/price-error.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const failed = new Error('CoinGecko request failed with status 429')
const solData = { usd: 150, usd24hChange: 1.2 }
const tokenData = { Mint111: { usd: 2, usd24hChange: 0 } }

check('no errors anywhere shows no banner', () => {
  assert.equal(
    visiblePriceError([
      { data: solData, error: null },
      { data: tokenData, error: null },
    ]),
    null,
  )
  assert.equal(
    visiblePriceError([
      { data: undefined, error: null },
      { data: undefined, error: null },
    ]),
    null,
  )
})

check('a first-load failure with no data shows the error (the banner still earns its place)', () => {
  assert.equal(
    visiblePriceError([
      { data: undefined, error: failed },
      { data: tokenData, error: null },
    ]),
    failed,
  )
  assert.equal(
    visiblePriceError([
      { data: solData, error: null },
      { data: undefined, error: failed },
    ]),
    failed,
  )
})

check('a failed refetch over kept data shows no banner (the N28 case)', () => {
  assert.equal(
    visiblePriceError([
      { data: solData, error: failed },
      { data: tokenData, error: null },
    ]),
    null,
  )
  assert.equal(
    visiblePriceError([
      { data: solData, error: null },
      { data: tokenData, error: failed },
    ]),
    null,
  )
  assert.equal(
    visiblePriceError([
      { data: solData, error: failed },
      { data: tokenData, error: failed },
    ]),
    null,
  )
})

check('a hidden first error does not mask a visible second one', () => {
  const second = new Error('token prices failed')
  assert.equal(
    visiblePriceError([
      { data: solData, error: failed },
      { data: undefined, error: second },
    ]),
    second,
  )
})

check('precedence is unchanged when both errors are visible: the first query wins', () => {
  const second = new Error('token prices failed')
  assert.equal(
    visiblePriceError([
      { data: undefined, error: failed },
      { data: undefined, error: second },
    ]),
    failed,
  )
})

check('empty-but-successful data still counts as data', () => {
  // A token-price success can legitimately be an empty record; only
  // `undefined` means the query never produced anything.
  assert.equal(
    visiblePriceError([
      { data: solData, error: null },
      { data: {}, error: failed },
    ]),
    null,
  )
})

const portfolioSource = readFileSync(
  new URL('../src/features/wallet/wallet-feature-portfolio.tsx', import.meta.url),
  'utf8',
)
const marketsSource = readFileSync(
  new URL('../src/features/markets/markets-feature-entry.tsx', import.meta.url),
  'utf8',
)

check('the Wallet portfolio routes its banner through the helper, not the raw error chain', () => {
  assert.ok(
    portfolioSource.includes('visiblePriceError([solPrice, tokenPrices])'),
    'the portfolio computes priceError through visiblePriceError',
  )
  assert.ok(!portfolioSource.includes('solPrice.error ?? tokenPrices.error'), 'the old raw error chain is gone')
})

check('the Markets asset view routes its banner through the same helper', () => {
  assert.ok(
    marketsSource.includes('visiblePriceError([solPrice, tokenPrices])'),
    'the markets entry computes priceError through visiblePriceError',
  )
  assert.ok(!marketsSource.includes('solPrice.error ?? tokenPrices.error'), 'the old raw error chain is gone')
})

check('the Wallet banner renders friendly keys, never the raw error (finding N44)', () => {
  assert.ok(
    portfolioSource.includes("description={t('wallet.priceErrorHint')}"),
    'the portfolio banner description is the friendly hint key',
  )
  assert.ok(
    portfolioSource.includes("title={t('wallet.pricesUnavailable')}"),
    'the portfolio banner title is the localized prices-unavailable key',
  )
  assert.ok(!portfolioSource.includes('formatError(data.priceError)'), 'the raw price error is not rendered')
  assert.ok(!portfolioSource.includes('title="Price error"'), 'the hardcoded English title is gone')
})

check('the Markets banner follows the same friendly rule (finding N44)', () => {
  assert.ok(
    marketsSource.includes("description={t('wallet.priceErrorHint')}"),
    'the markets banner description is the friendly hint key',
  )
  assert.ok(
    marketsSource.includes("title={t('wallet.pricesUnavailable')}"),
    'the markets banner title is the localized prices-unavailable key',
  )
  assert.ok(!marketsSource.includes('formatError(priceError)'), 'the raw price error is not rendered')
  assert.ok(!marketsSource.includes('title="Price error"'), 'the hardcoded English title is gone')
})

check('the banner keys carry real translations in all eight dictionaries (finding N44)', () => {
  const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
  const localesSource = readFileSync(
    new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
    'utf8',
  )
  const all = i18nSource + localesSource
  assert.equal(all.split("'wallet.priceErrorHint':").length - 1, 8, 'priceErrorHint is defined eight times')
  assert.equal(all.split("'wallet.pricesUnavailable':").length - 1, 8, 'pricesUnavailable is defined eight times')
})

console.log(`\n${passed} price error visibility checks passed`)
