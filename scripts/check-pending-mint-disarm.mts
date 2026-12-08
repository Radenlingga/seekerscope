// Offline checks for the pending deep-link mint disarm. Run with:
//   node scripts/check-pending-mint-disarm.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N64 (finding F5-1 of pre-build check 5, proven by source
// pin): a token arriving from a Markets row or a deep link starts
// as a pending mint whose decimals are read from the mint account,
// and while that read is in flight the Swap screen is fully
// interactive. When the read landed, the render-phase settle
// adjustment applied the linked token unconditionally — so a user
// who opened the picker and chose a different token (or flipped
// the pair) during the read watched their pick silently discarded
// the moment the decimals arrived. setPendingMint was called in
// exactly three places (arm, settle-success, settle-error); no
// selection path disarmed it. Every selection path now disarms the
// pending mint next to the outcome clear it already performed
// (N30), so a manual pick made during the read is the pair the
// screen keeps. These checks pin that wiring per selection path,
// pin that an untouched pending mint still arms and applies
// exactly as before, and pin the one deliberate exclusion: typing
// an amount does not disarm, because preparing an amount for the
// linked token is not a change of mind about the token.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const entry = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')

// Slice one top-level handler's body out of the screen source so a
// pin speaks about that handler, not about the file as a whole.
function section(startMarker: string, endMarker: string): string {
  const start = entry.indexOf(startMarker)
  assert.ok(start >= 0, `marker not found: ${startMarker}`)
  const end = entry.indexOf(endMarker, start)
  assert.ok(end > start, `end marker not found after ${startMarker}: ${endMarker}`)
  return entry.slice(start, end)
}

check('the disarm helper clears the pending mint itself', () => {
  const helper = section('const disarmPendingMint = () => {', 'const flip = () => {')
  assert.ok(helper.includes('setPendingMint(undefined)'), 'the helper retires the pending mint state')
})

check('flip disarms a pending mint, so flipping during the read keeps the flipped pair', () => {
  const flip = section('const flip = () => {', 'const selectOutput = (token: SwapToken) => {')
  assert.ok(flip.includes('disarmPendingMint()'), 'flip retires the pending mint')
  assert.ok(flip.includes('clearSwapOutcome()'), 'flip still clears the previous outcome (N30)')
})

check('selectOutput disarms a pending mint, so a receive-side pick during the read survives', () => {
  const select = section('const selectOutput = (token: SwapToken) => {', 'const selectInput = (token: SwapToken) => {')
  assert.ok(select.includes('disarmPendingMint()'), 'selectOutput retires the pending mint')
  assert.ok(select.includes('clearSwapOutcome()'), 'selectOutput still clears the previous outcome (N30)')
})

check('selectInput disarms a pending mint, so a pay-side pick during the read survives', () => {
  const select = section('const selectInput = (token: SwapToken) => {', 'const onPickToken = (token: SwapToken) => {')
  assert.ok(select.includes('disarmPendingMint()'), 'selectInput retires the pending mint')
  assert.ok(select.includes('clearSwapOutcome()'), 'selectInput still clears the previous outcome (N30)')
})

check('onPickToken disarms a pending mint even on its direct custom-token paths', () => {
  const pick = section('const onPickToken = (token: SwapToken) => {', 'const onAmountTextChange = (text: string) => {')
  assert.ok(pick.includes('disarmPendingMint()'), 'a picker pick retires the pending mint before delegating')
  assert.ok(pick.includes('clearSwapOutcome()'), 'a picker pick still clears the previous outcome (N30)')
})

check('an untouched pending mint still arms from the link params and applies when its decimals land', () => {
  assert.ok(
    entry.includes("setPendingMint({ mint: params.mint, side: params.side === 'in' ? 'in' : 'out' })"),
    'the params adjustment still arms the pending mint (N46)',
  )
  assert.ok(
    entry.includes('if (pendingMint && mintDecimals.data !== undefined)'),
    'the settle adjustment still applies the pending mint once its decimals are read',
  )
  assert.ok(
    entry.includes('decimals: mintDecimals.data'),
    'the applied token is still built from the (sanitized, N63) mint read',
  )
  assert.ok(
    entry.includes('if (pendingMint && mintDecimals.isError)'),
    'the error adjustment still settles an unreadable mint instead of leaving it armed',
  )
})

check('typing an amount does not disarm the pending mint — preparing the linked swap is not a change of mind', () => {
  const typing = section('const onAmountTextChange = (text: string) => {', 'const onMax = () => {')
  assert.ok(!typing.includes('disarmPendingMint'), 'the amount field never retires the pending mint')
  assert.ok(!typing.includes('setPendingMint'), 'the amount field never touches the pending mint state')
  assert.ok(typing.includes('clearSwapOutcome()'), 'typing still retires the previous outcome (N30)')
})

console.log(`\n${passed} pending mint disarm checks passed`)
