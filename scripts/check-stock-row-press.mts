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
  assert.ok(
    entrySource.includes(
      'onPress={catalogMatchForStock(stock) ? () => onRowPress(stock) : () => setUnmatchedTapped(true)}',
    ),
    'the row press branches on the catalog match, with the explanation state as the fallback',
  )
  assert.ok(
    !entrySource.includes('? () => onRowPress(stock) : undefined'),
    'the old silent form — unmatched rows getting no handler at all — is gone',
  )
})

check('a catalog-matched row still calls onRowPress, unchanged', () => {
  assert.ok(
    entrySource.includes('catalogMatchForStock(stock) ? () => onRowPress(stock)'),
    'the matched branch of the row press is the same onRowPress call as before',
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

check('the explanation resets when the row set changes — it never follows the table into a new list', () => {
  assert.ok(
    entrySource.includes("const rowsKey = rows.map((row) => row.id).join(',')"),
    'the table keys its context on the row set it is showing',
  )
  const resetIndex = entrySource.indexOf('if (seenRowsKey !== rowsKey) {')
  assert.ok(resetIndex >= 0, 'a changed row set is detected during render')
  const block = entrySource.slice(resetIndex, entrySource.indexOf('}', resetIndex))
  assert.ok(block.includes('setSeenRowsKey(rowsKey)'), 'the new row set becomes the remembered context')
  assert.ok(block.includes('setUnmatchedTapped(false)'), 'the explanation state clears with the context')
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
