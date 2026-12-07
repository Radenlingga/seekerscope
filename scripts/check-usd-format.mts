// Offline checks for the USD formatters. Run with:
//   node scripts/check-usd-format.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N24: formatUsd raised minimumFractionDigits to 4 for
// sub-cent values while maximumFractionDigits stayed at the caller's
// value (default 2). Intl.NumberFormat throws a RangeError when the
// minimum exceeds the maximum, and the app has no error boundary, so
// an ordinary render — typing 0.0001 SOL on the swap screen (fiat
// about $0.006), or opening a token priced under a cent — crashed
// the screen. The fix lifts the maximum to at least the chosen
// minimum, the same alignment formatPlain already applied. These
// checks pin the sub-cent rendering and that ordinary values render
// exactly as before.
//
// Finding N26: the 4-digit cap itself rounded every price under
// $0.00005 to $0.0000, so the most common class of Solana token read
// as worthless wherever a caller did not pass a larger maximum (the
// swap screen's output-token price label, markets portfolio values).
// The maximum now rises with the value's magnitude — enough for at
// least two significant digits, capped at 10 fraction digits — and
// the last three checks pin the finding's own table and a magnitude
// sweep that must never render as zero.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { formatCompactUsd, formatUsd } = await import('../src/features/markets/util/format.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

check('a sub-cent value renders with four fraction digits instead of throwing', () => {
  // The finding's own trigger: the fiat side of 0.0001 SOL.
  assert.equal(formatUsd(0.006), '$0.0060')
  assert.equal(formatUsd(0.0001), '$0.0001')
  assert.equal(formatUsd(0.0099), '$0.0099')
})

check('zero still renders as $0.00', () => {
  assert.equal(formatUsd(0), '$0.00')
})

check('ordinary dollar values keep exactly two fraction digits', () => {
  assert.equal(formatUsd(1.5), '$1.50')
  assert.equal(formatUsd(1234.5), '$1,234.50')
  assert.equal(formatUsd(0.01), '$0.01')
  assert.equal(formatUsd(0.5), '$0.50')
})

check('a negative sub-cent value is safe and keeps its sign', () => {
  assert.equal(formatUsd(-0.006), '-$0.0060')
  assert.equal(formatUsd(-42.1), '-$42.10')
})

check('a caller maximum above the sub-cent minimum is unchanged', () => {
  // The send screen and the markets price pass 6 for sub-cent prices.
  // Intl pads only up to the minimum; extra digits appear when the
  // value needs them — both exactly as before the fix.
  assert.equal(formatUsd(0.006, 6), '$0.0060')
  assert.equal(formatUsd(0.006123, 6), '$0.006123')
  assert.equal(formatUsd(2.5, 6), '$2.50')
})

check('a caller maximum below the sub-cent minimum is lifted, not thrown', () => {
  assert.equal(formatUsd(0.006, 3), '$0.0060')
  assert.equal(formatUsd(0.006, 0), '$0.0060')
})

check('no magnitude in the sweep throws', () => {
  const magnitudes = [
    0, 1e-8, 0.000001, 0.0001, 0.001, 0.009999, 0.01, 0.1, 0.99, 1, 9.99, 100, 123456.78, 1e6, 1e9,
  ]
  for (const value of [...magnitudes, ...magnitudes.map((v) => -v)]) {
    const text = formatUsd(value)
    assert.ok(text.includes('$'), `renders a currency string for ${value}: ${text}`)
    assert.ok(!text.includes('NaN'), `never renders NaN for ${value}: ${text}`)
  }
})

check('the compact formatter inherits the sub-cent fix', () => {
  assert.equal(formatCompactUsd(0.006), '$0.0060')
  assert.equal(formatCompactUsd(1500), '$1.5K')
  assert.equal(formatCompactUsd(2_500_000), '$2.50M')
})

check('prices under $0.00005 no longer round to $0.0000 (N26 table)', () => {
  // The finding's own table, default maximum: before the fix every
  // one of these printed $0.0000 except the first, which printed
  // $0.0001. The last is BONK's live price from the N25 round.
  assert.equal(formatUsd(0.00005), '$0.00005')
  assert.equal(formatUsd(0.000049), '$0.000049')
  assert.equal(formatUsd(0.00000188), '$0.0000019')
})

check('two significant digits survive rounding at tiny magnitudes', () => {
  assert.equal(formatUsd(0.0000049), '$0.0000049')
  assert.equal(formatUsd(-0.00000188), '-$0.0000019')
  assert.equal(formatUsd(0.00000188, 6), '$0.0000019')
})

check('no nonzero magnitude from 1e-2 down to 1e-9 renders as zero', () => {
  for (let exponent = -2; exponent >= -9; exponent--) {
    for (const mantissa of [1, 5]) {
      const value = mantissa * 10 ** exponent
      for (const signed of [value, -value]) {
        const text = formatUsd(signed)
        assert.notEqual(text, '$0.0000', `renders as zero for ${signed}`)
        assert.notEqual(text, '-$0.0000', `renders as zero for ${signed}`)
        const parsed = Number(text.replace(/[$,]/g, ''))
        assert.ok(parsed !== 0, `parses back to zero for ${signed}: ${text}`)
        assert.equal(Math.sign(parsed), Math.sign(signed), `keeps its sign for ${signed}: ${text}`)
      }
    }
  }
})

check('the compact formatter inherits the tiny-price fix', () => {
  assert.equal(formatCompactUsd(0.00000188), '$0.0000019')
})

console.log(`\n${passed} USD format checks passed`)
