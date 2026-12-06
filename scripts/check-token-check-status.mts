// Offline checks for the token check card's row statuses. Run with:
//   node scripts/check-token-check-status.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N15: CheckRow took an optional boolean and rendered green
// for anything not explicitly false. The top-holder and liquidity
// rows never passed the boolean, so they showed a green checkmark
// next to ANY verdict — "Almost no liquidity" (whose own detail text
// says most orders will fail or execute at extreme prices) and a
// 97.3% top holder included, with no code path that could ever turn
// them red. Rows now carry an explicit three-level status computed
// by util/token-check-status. These checks pin the mappings and the
// screen wiring, the same way the token identity suite pins its
// wiring: a green checkmark must be earned by a computed 'ok'.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { authorityCheckStatus, liquidityCheckStatus, topHolderCheckStatus } =
  await import('../src/features/markets/util/token-check-status.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

check('an authority row is green only when the authority is disabled', () => {
  assert.equal(authorityCheckStatus(true), 'ok')
  assert.equal(authorityCheckStatus(false), 'bad')
})

check('top holder concentration maps by the documented thresholds', () => {
  assert.equal(topHolderCheckStatus(0), 'ok')
  assert.equal(topHolderCheckStatus(24.9), 'ok')
  assert.equal(topHolderCheckStatus(25), 'warn')
  assert.equal(topHolderCheckStatus(50), 'warn')
  assert.equal(topHolderCheckStatus(50.1), 'bad')
  // The finding's own example: a 97.3% top holder must not be green.
  assert.equal(topHolderCheckStatus(97.3), 'bad')
})

check('the four liquidity tiers map deep ok, moderate warn, thin and almost-none bad', () => {
  assert.equal(liquidityCheckStatus('deep'), 'ok')
  assert.equal(liquidityCheckStatus('moderate'), 'warn')
  assert.equal(liquidityCheckStatus('thin'), 'bad')
  // The finding's own example: "Almost no liquidity" must not be green.
  assert.equal(liquidityCheckStatus('almost-none'), 'bad')
})

const entrySource = readFileSync(new URL('../src/features/markets/markets-feature-entry.tsx', import.meta.url), 'utf8')

check('CheckRow requires an explicit status and has no optional boolean left', () => {
  assert.ok(entrySource.includes('status: TokenCheckStatus'), 'the row props declare a required status')
  assert.ok(!entrySource.includes('ok?: boolean'), 'the old optional boolean prop is gone')
  assert.ok(!entrySource.includes('ok === false'), 'the old green-by-default colour logic is gone')
})

check('every CheckRow call site passes a status and none passes the old boolean', () => {
  const blocks = entrySource.match(/<CheckRow[\s\S]*?\/>/g) ?? []
  assert.equal(blocks.length, 4, 'the card renders exactly four check rows')
  for (const block of blocks) {
    assert.ok(block.includes('status='), `every row computes a status: ${block.slice(0, 80)}`)
    assert.ok(!/\bok=/.test(block), `no row passes the old boolean: ${block.slice(0, 80)}`)
  }
})

check('the rows are fed by the status mappings, including the liquidity verdict status', () => {
  assert.ok(
    entrySource.includes('authorityCheckStatus(checks.data.mintAuthorityDisabled'),
    'mint authority row maps its boolean',
  )
  assert.ok(
    entrySource.includes('authorityCheckStatus(checks.data.freezeAuthorityDisabled'),
    'freeze authority row maps its boolean',
  )
  assert.ok(
    entrySource.includes('topHolderCheckStatus(checks.data.topHolderPct)'),
    'top holder row maps its percentage',
  )
  assert.ok(entrySource.includes('status={verdict.status}'), 'liquidity row carries the verdict status')
  for (const tier of ['deep', 'moderate', 'thin', 'almost-none']) {
    assert.ok(
      entrySource.includes(`liquidityCheckStatus('${tier}')`),
      `the verdict maps the ${tier} tier through the helper`,
    )
  }
})

console.log(`\n${passed} token check status checks passed`)
