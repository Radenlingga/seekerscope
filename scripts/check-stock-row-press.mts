// Offline checks for the Markets stock/commodity row press rule. Run
// with:
//   node scripts/check-stock-row-press.mts
// Exits non-zero on the first failed assertion.
//
// User report from the 1.3.8 APK: in the Markets stocks and
// commodities tables, some rows could not be tapped at all. A row
// earned a press handler only when catalogMatchForStock found a
// catalog token for it; the rest rendered as plain views — silently
// dead next to their tappable neighbours. The unmatched rows truly
// have nowhere honest to go (their CoinGecko category data carries
// no verified Solana mint, and the token check that used to receive
// them was removed), but silence was the bug: every row now answers
// a tap, a matched row opens Swap exactly as before, and an
// unmatched row raises the screen's usual status alert naming the
// state instead of pretending a swap destination exists. These
// checks pin the press wiring, that the alert pretends no
// destination, and the two message keys in all eight dictionaries.
//
// Accio's follow-up observation: the explanation state was never
// reset, so once raised the alert stayed for as long as the
// table stayed mounted — across filter changes it followed the
// table into a list it was never tapped in. The table now keys
// the state on its row set and resets it by the render-phase
// adjustment when the rows change (pinned below).
//
// Finding N68 (user report from the 1.3.9 APK — rows still read as
// dead): two leftovers of the same class. The explanation rendered
// UNDER the last row of a list that runs to a hundred rows, so a
// tap near the top raised it a full list away; it now renders at
// the top of the table. And the trending pool rows never got the
// 1.3.8 treatment at all: a pool whose base token the provider did
// not identify as a Solana mint rendered with no press handler —
// those rows now live in PoolTable with the same answer-a-tap rule
// and the same explanation. The same report's navigation half:
// every row press here targets the Swap TAB, so the presses now
// navigate (the tab verb) instead of push, the verb split N67/N68
// apply app-wide — push is for stack screens.
//
// Finding N72 (user report from the 1.3.10 APK): once raised, the
// explanation never went away — the row-set reset was its only
// exit, and it survived a filter switch that sorted to the same
// row order, a trip to Swap and back, and every attempt to tap it
// away. The lifecycle is now complete, in both tables: the note
// dismisses when tapped itself, a matched row's press clears it
// before navigating, and the reset key carries the caller's
// filter context alongside the row set, so a filter-chip switch
// clears it even when the rows come out in the same order. A
// category-tab switch needed no rule: the tabs render
// conditionally, so the table unmounts and the note dies with it.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const entrySource = readFileSync(new URL('../src/features/markets/markets-feature-entry.tsx', import.meta.url), 'utf8')
const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
const localesSource = readFileSync(
  new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
  'utf8',
)

check('every stock/commodity row carries a press handler — none is left unpressable', () => {
  assert.ok(entrySource.includes('catalogMatchForStock(stock)'), 'the row press branches on the catalog match')
  assert.ok(
    entrySource.includes(': () => setUnmatchedTapped(true)'),
    'the unmatched branch of the press raises the explanation state',
  )
  assert.ok(
    !entrySource.includes('? () => onRowPress(stock) : undefined'),
    'the old silent form — unmatched rows getting no handler at all — is gone',
  )
})

check('a catalog-matched row clears the explanation, then still calls onRowPress (N72)', () => {
  assert.ok(
    entrySource.includes('setUnmatchedTapped(false)\n                    onRowPress(stock)'),
    'the matched branch clears the explanation before delegating to the row press',
  )
  assert.ok(
    entrySource.includes("router.navigate({ params: { mint: entry.mint, symbol: entry.symbol }, pathname: '/swap' })"),
    'the row press still lands on Swap with the catalog mint preselected (navigate — Swap is a tab, N68)',
  )
})

check('an unmatched row raises the explanation alert and pretends no destination', () => {
  const gateIndex = entrySource.indexOf('{unmatchedTapped ? (')
  assert.ok(gateIndex >= 0, 'the explanation is gated on the unmatched-tap state')
  const block = entrySource.slice(gateIndex, entrySource.indexOf(') : null}', gateIndex))
  assert.ok(block.includes('WalletUiStatusAlert'), 'the explanation is a status alert like the screen’s others')
  assert.ok(block.includes("t('markets.notTradable')"), 'the alert title is the not-tradable key')
  assert.ok(block.includes("t('markets.notTradableHint')"), 'the alert description is the not-tradable hint key')
  assert.ok(!block.includes('onRowPress'), 'the explanation path never calls the row press')
  assert.ok(!block.includes('router.push'), 'the explanation navigates nowhere — no fake swap destination')
})

check('the explanation resets when the row set or the filter context changes (N72)', () => {
  assert.ok(
    entrySource.includes("const rowsKey = `${contextKey}|${rows.map((row) => row.id).join(',')}`"),
    'the stock table keys its context on the filter context and the row set it is showing',
  )
  assert.ok(
    entrySource.includes("const rowsKey = `${contextKey}|${pools.map((pool) => pool.id).join(',')}`"),
    'the pool table keys its context the same way',
  )
  assert.equal(
    (entrySource.match(/contextKey=\{filter\}/g) ?? []).length,
    3,
    'the screen passes its active filter as the context to both stock tables and the pool table',
  )
  const resetIndex = entrySource.indexOf('if (seenRowsKey !== rowsKey) {')
  assert.ok(resetIndex >= 0, 'a changed context is detected during render')
  const block = entrySource.slice(resetIndex, entrySource.indexOf('}', resetIndex))
  assert.ok(block.includes('setSeenRowsKey(rowsKey)'), 'the new context becomes the remembered context')
  assert.ok(block.includes('setUnmatchedTapped(false)'), 'the explanation state clears with the context')
})

check('the explanation dismisses when tapped, in both tables (N72)', () => {
  assert.ok(
    entrySource.includes(
      '<Pressable accessibilityRole="button" className="pb-2" onPress={() => setUnmatchedTapped(false)}>',
    ),
    'the stock table explanation is a pressable that clears its own state',
  )
  assert.ok(
    entrySource.includes(
      '<Pressable accessibilityRole="button" className="pb-2" onPress={() => setUnresolvableTapped(false)}>',
    ),
    'the pool table explanation dismisses the same way',
  )
})

check('a pool press that navigates to Swap clears the explanation on the way out (N72)', () => {
  const poolStart = entrySource.indexOf('function PoolTable(')
  const poolBlock = entrySource.slice(poolStart, entrySource.indexOf('\nfunction ', poolStart + 1))
  const clearIndex = poolBlock.indexOf('setUnresolvableTapped(false)\n                  router.navigate({')
  assert.ok(clearIndex >= 0, 'the identified-mint branch clears the explanation before navigating')
})

check('the explanation renders at the top of the table, where the tap happened (N68)', () => {
  const tableStart = entrySource.indexOf('function StockTable')
  const gateIndex = entrySource.indexOf('{unmatchedTapped ? (', tableStart)
  const headerIndex = entrySource.indexOf('<TableHeader />', tableStart)
  assert.ok(gateIndex >= 0 && headerIndex >= 0, 'the table renders both the explanation gate and its header')
  assert.ok(gateIndex < headerIndex, 'the explanation sits above the rows, not under the last one')
})

check('trending pool rows answer every tap too — no handler-less rows remain (N68)', () => {
  assert.ok(entrySource.includes('function PoolTable('), 'the pools render through their own table component')
  const poolStart = entrySource.indexOf('function PoolTable(')
  const poolBlock = entrySource.slice(poolStart, entrySource.indexOf('\nfunction ', poolStart + 1))
  assert.ok(
    poolBlock.includes(': () => setUnresolvableTapped(true)'),
    'a pool with no identified Solana base mint answers with the explanation state',
  )
  assert.ok(
    !poolBlock.includes(': undefined\n          }'),
    'the pool press ternary no longer falls back to undefined — the old silent dead row',
  )
  assert.ok(
    poolBlock.includes("params: { mint: pool.baseMint, symbol: pool.baseSymbol ?? 'TOKEN' }"),
    'a pool with an identified base mint still opens Swap for that mint',
  )
  assert.ok(poolBlock.includes('router.navigate({'), 'the pool press navigates — Swap is a tab (N68)')
})

check('the two message keys carry a real translation in all eight dictionaries', () => {
  for (const key of ['markets.notTradable', 'markets.notTradableHint']) {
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

console.log(`\n${passed} stock row press checks passed`)
