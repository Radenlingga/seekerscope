// Offline checks for the Markets list load-state rule. Run with:
//   node scripts/check-markets-list-state.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N32 (Accio, proven with a real QueryClient): the trending
// pools, tokenized stocks and tokenized commodities sections branched
// on `query.isError` alone, so one failed background refetch (a 429
// after the staleTime passed) replaced a list that was already on
// screen with the error banner, even though React Query still held
// the data the list was rendered from. The decision now lives in the
// pure helper listLoadState: the banner only wins when the query has
// no data at all; with data the table renders, marked 'stale' when
// the last refetch failed — the same shape the wallet balance and
// activity screens already used. These checks pin the rule, and the
// wiring checks pin that all three sections route through the helper
// and none of them keeps the raw isError ternary.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { listLoadState } = await import('../src/features/markets/util/list-load-state.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const pools = [{ id: 'p1' }, { id: 'p2' }]

check('data with no error renders the table, unmarked', () => {
  assert.equal(listLoadState({ data: pools, isError: false }), 'ready')
})

check('data with a failed refetch still renders the table, marked stale (the N32 case)', () => {
  assert.equal(listLoadState({ data: pools, isError: true }), 'stale')
})

check('an error with no data at all earns the banner (first-load failure unchanged)', () => {
  assert.equal(listLoadState({ data: undefined, isError: true }), 'error')
})

check('no data and no error renders the table branch, as the old fall-through did', () => {
  assert.equal(listLoadState({ data: undefined, isError: false }), 'ready')
})

check('an empty-but-successful list still counts as data', () => {
  // A section can legitimately load zero rows; only `undefined`
  // means the query never produced anything.
  assert.equal(listLoadState({ data: [], isError: true }), 'stale')
  assert.equal(listLoadState({ data: [], isError: false }), 'ready')
})

const marketsSource = readFileSync(
  new URL('../src/features/markets/markets-feature-entry.tsx', import.meta.url),
  'utf8',
)

check('all three sections take their branch from the helper', () => {
  assert.ok(marketsSource.includes('listLoadState(trending)'), 'trending routes through listLoadState')
  assert.ok(marketsSource.includes('listLoadState(tokenizedStocks)'), 'stocks route through listLoadState')
  assert.ok(marketsSource.includes('listLoadState(tokenizedCommodities)'), 'commodities route through listLoadState')
})

check('the raw isError ternaries are gone from all three sections', () => {
  assert.ok(!marketsSource.includes('trending.isError ?'), 'trending no longer branches on isError')
  assert.ok(!marketsSource.includes('tokenizedStocks.isError ?'), 'stocks no longer branch on isError')
  assert.ok(!marketsSource.includes('tokenizedCommodities.isError ?'), 'commodities no longer branch on isError')
})

check('the three list alerts render friendly localized keys, never the raw error (finding N44)', () => {
  assert.ok(marketsSource.includes("title={t('markets.poolsLoadFailed')}"), 'the pools alert title is localized')
  assert.ok(marketsSource.includes("title={t('markets.stocksLoadFailed')}"), 'the stocks alert title is localized')
  assert.ok(
    marketsSource.includes("title={t('markets.commoditiesLoadFailed')}"),
    'the commodities alert title is localized',
  )
  assert.equal(
    (marketsSource.match(/description=\{t\('markets\.loadFailedHint'\)\}/g) ?? []).length,
    3,
    'all three alerts describe themselves with the shared friendly hint',
  )
  assert.ok(!marketsSource.includes('formatError('), 'no raw error text is rendered anywhere on this screen')
  assert.ok(!marketsSource.includes('title="Could not load'), 'the hardcoded English alert titles are gone')
})

check('the three stale notes render localized keys, never a hardcoded sentence (finding N55)', () => {
  assert.ok(marketsSource.includes("{t('markets.poolsStale')}"), 'the pools stale note is localized')
  assert.ok(marketsSource.includes("{t('markets.stocksStale')}"), 'the stocks stale note is localized')
  assert.ok(marketsSource.includes("{t('markets.commoditiesStale')}"), 'the commodities stale note is localized')
  assert.ok(!marketsSource.includes('Last known'), 'no hardcoded stale sentence remains on this screen')
})

check('the list alert keys carry a real translation in all eight dictionaries (finding N44)', () => {
  const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
  const localesSource = readFileSync(
    new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
    'utf8',
  )
  for (const key of [
    'markets.poolsLoadFailed',
    'markets.stocksLoadFailed',
    'markets.commoditiesLoadFailed',
    'markets.loadFailedHint',
    'markets.poolsStale',
    'markets.stocksStale',
    'markets.commoditiesStale',
  ]) {
    assert.equal((i18nSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 2, `en + id carry ${key}`)
    assert.equal(
      (localesSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length,
      6,
      `the six locale dictionaries carry ${key}`,
    )
    const values = [...(i18nSource + localesSource).matchAll(new RegExp(`'${key}':\\s*'([^']+)'`, 'g'))].map(
      (m) => m[1],
    )
    assert.equal(values.length, 8, `one ${key} label per dictionary`)
    assert.ok(
      values.every((value) => value.trim().length > 0),
      `no dictionary leaves ${key} blank`,
    )
  }
})

check('each section marks a stale list instead of hiding it', () => {
  assert.ok(marketsSource.includes("trendingState === 'stale'"), 'trending shows the stale note')
  assert.ok(marketsSource.includes("stocksState === 'stale'"), 'stocks show the stale note')
  assert.ok(marketsSource.includes("commoditiesState === 'stale'"), 'commodities show the stale note')
})

// The token check cards carried the same rule for a while (N32
// extended), but the feature itself is removed now, so its three
// wiring checks left with it; check-token-check-removed pins the
// absence.
//
// Finding N44 (remainder): WHEN the banner shows was fixed by the
// rule above, but WHAT it said was still raw — all three sections
// rendered formatError(error) under a hardcoded English title, the
// same developer-sentence problem the price banners had. The three
// list alerts now render friendly localized keys instead (a per-list
// title plus one shared hint), and the checks below pin that no raw
// error text reaches this screen at all.

check('the Markets subtitle no longer promises the removed token check (sweep finding)', () => {
  const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
  const localesSource = readFileSync(
    new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
    'utf8',
  )
  const values = [...(i18nSource + localesSource).matchAll(/'markets\.subtitle':\s*'([^']+)'/g)].map((m) => m[1])
  assert.equal(values.length, 8, 'one subtitle per dictionary')
  assert.equal(values[0], 'Prices, pools, stocks and commodities', 'the English subtitle names what the screen shows')
  for (const value of values) {
    assert.ok(
      !/check a token|cek token|kiểm tra token|檢查代幣|检查代币|टोकन जांचें|ตรวจสอบโทเคน|トークンをチェック/i.test(value),
      `no dictionary promises the removed token check: ${value}`,
    )
  }
})

console.log(`\n${passed} markets list state checks passed`)
