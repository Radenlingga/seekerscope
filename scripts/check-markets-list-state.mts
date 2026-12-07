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

const marketsSource = readFileSync(new URL('../src/features/markets/markets-feature-entry.tsx', import.meta.url), 'utf8')

check('all three sections take their branch from the helper', () => {
  assert.ok(marketsSource.includes('listLoadState(trending)'), 'trending routes through listLoadState')
  assert.ok(marketsSource.includes('listLoadState(tokenizedStocks)'), 'stocks route through listLoadState')
  assert.ok(
    marketsSource.includes('listLoadState(tokenizedCommodities)'),
    'commodities route through listLoadState',
  )
})

check('the raw isError ternaries are gone from all three sections', () => {
  assert.ok(!marketsSource.includes('trending.isError ?'), 'trending no longer branches on isError')
  assert.ok(!marketsSource.includes('tokenizedStocks.isError ?'), 'stocks no longer branch on isError')
  assert.ok(!marketsSource.includes('tokenizedCommodities.isError ?'), 'commodities no longer branch on isError')
})

check('each section marks a stale list instead of hiding it', () => {
  assert.ok(marketsSource.includes("trendingState === 'stale'"), 'trending shows the stale note')
  assert.ok(marketsSource.includes("stocksState === 'stale'"), 'stocks show the stale note')
  assert.ok(marketsSource.includes("commoditiesState === 'stale'"), 'commodities show the stale note')
})

// The token check cards were the same bug one component over (N32
// extended): TokenCheckResult and TokenCheckByIdResult branched on
// `info.isError || !info.data`, so a failed background refetch threw
// away the detail card the user was reading even though the query
// still held its data.
check('both token check results take their branch from the helper', () => {
  const uses = marketsSource.split('listLoadState(info)').length - 1
  assert.equal(uses, 2, 'TokenCheckResult and TokenCheckByIdResult both route through listLoadState')
})

check('the raw isError-or-no-data branch is gone from the token check results', () => {
  assert.ok(!marketsSource.includes('info.isError || !info.data'), 'neither card branches on isError any more')
})

check('both token check results mark a stale card instead of hiding it', () => {
  const marks = marketsSource.split("state === 'stale'").length - 1
  assert.equal(marks, 2, 'both cards show the stale note when the last refetch failed')
  const notes = marketsSource.split('Last known token data; refresh failed').length - 1
  assert.equal(notes, 2, 'both cards word the stale note the same way')
})

console.log(`\n${passed} markets list state checks passed`)
