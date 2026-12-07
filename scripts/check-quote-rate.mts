// Offline checks for the swap panel's quote arithmetic. Run with:
//   node scripts/check-quote-rate.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N35 (Accio, proven against the repo's own functions): the
// rate line divided two DISPLAY strings —
// Number(formatBaseUnits(outAmount)) / Number(formatBaseUnits(inAmount)).
// formatBaseUnits truncates the fraction at 6 digits, so for a
// 9-decimal token an input under 0.000001 formatted as "0", the
// divisor vanished, and the panel printed "1 X = ∞ Y" over a valid
// quote: type 0.0000001 SOL and the parser legitimately produces 100
// lamports, Jupiter quotes normally, but the rate is infinite and
// the Estimated / Minimum received rows print 0. The fiat caption
// was derived from the same truncated string. The panel now computes
// from the quote's raw base units (util/quote-rate): the rate in
// BigInt with decimal adjustment for both tokens, the fiat from the
// raw output amount, and receive-side amounts through a formatter
// that only departs from formatBaseUnits when a positive amount
// would otherwise print as a raw "0". These checks pin Accio's exact
// case, the 1,000-lamport boundary that was already correct, the
// ordinary renderings that must not move, and a sweep that must
// never print an infinite, NaN, or zero-collapsed positive rate.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { formatBaseUnits } = await import('../src/features/swap/util/amount.ts')
const { formatQuoteAmount, formatQuoteRate, quoteRateValue } = await import('../src/features/swap/util/quote-rate.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

check("Accio's exact case: 100 lamports in, 250 out — a finite, correct rate, not infinity", () => {
  // The old path, for the record: the input's display string was
  // "0", so the division blew up. formatBaseUnits itself is pinned
  // unchanged — the fix is that the rate no longer reads it.
  assert.equal(formatBaseUnits('100', 9), '0')
  const rate = quoteRateValue({ inAmount: '100', inputDecimals: 9, outAmount: '250', outputDecimals: 6 })
  assert.equal(rate, 2500)
  assert.ok(Number.isFinite(rate))
  assert.equal(formatQuoteRate(rate!), '2,500')
})

check('the 1,000-lamport boundary that was already correct renders identically', () => {
  // 1,000 lamports is the smallest input whose old display string
  // survived truncation ("0.000001"), so the old rate was right;
  // the raw computation must land on the same printed rate.
  assert.equal(formatBaseUnits('1000', 9), '0.000001')
  const rate = quoteRateValue({ inAmount: '1000', inputDecimals: 9, outAmount: '250', outputDecimals: 6 })
  assert.equal(rate, 250)
  assert.equal(formatQuoteRate(rate!), '250')
})

check('an ordinary SOL to USDT rate renders exactly as before', () => {
  // The phone's own quote: 0.1 SOL in, 6.275847 USDT out.
  const rate = quoteRateValue({ inAmount: '100000000', inputDecimals: 9, outAmount: '6275847', outputDecimals: 6 })
  assert.equal(rate, 62.75847)
  assert.equal(formatQuoteRate(rate!), '62.75847')
  assert.equal(formatQuoteRate(2500.123456), '2,500.123456')
  assert.equal(formatQuoteRate(0.5), '0.5')
})

check('a tiny rate keeps two significant digits instead of printing 0', () => {
  // Two significant digits, N26's rule: 1.88e-8 renders as 1.9e-8 —
  // a real, nonzero rate, where the old 6-digit cap printed "0".
  assert.equal(formatQuoteRate(1.88e-8), '0.000000019')
  // The same rate reached from raw amounts: 100 units of a
  // 9-decimal token in, 1,880 base units of a 9-decimal token out.
  const rate = quoteRateValue({ inAmount: '100000000000', inputDecimals: 9, outAmount: '1880', outputDecimals: 9 })
  assert.ok(rate !== undefined && Math.abs(rate! - 1.88e-8) < 1e-20, `rate is 1.88e-8, got ${rate}`)
  assert.equal(formatQuoteRate(rate!), '0.000000019')
})

check('no positive rate in the sweep prints as infinity, NaN, or a collapsed zero', () => {
  for (const inputDecimals of [6, 9]) {
    for (const outputDecimals of [6, 9]) {
      for (const inAmount of ['1', '100', '1000000000']) {
        for (const outAmount of ['1', '250', '999999999']) {
          const rate = quoteRateValue({ inAmount, inputDecimals, outAmount, outputDecimals })
          assert.ok(rate !== undefined && Number.isFinite(rate), `finite rate for ${inAmount}/${outAmount}`)
          assert.ok(rate! > 0, `positive rate for ${inAmount}/${outAmount}`)
          const text = formatQuoteRate(rate!)
          assert.ok(!text.includes('Infinity') && !text.includes('NaN'), `no infinite/NaN text: ${text}`)
          assert.notEqual(text, '0', `positive rate must not print as 0 for ${inAmount}/${outAmount}`)
        }
      }
    }
  }
})

check('unusable decimals fail safe instead of throwing', () => {
  // The decimals reach BigInt() exponents outside the amount
  // parse: NaN, a fraction, or a negative would throw there.
  // No caller produces them today; the function must still
  // answer undefined, not raise.
  for (const bad of [Number.NaN, -1, 9.5]) {
    assert.equal(
      quoteRateValue({ inAmount: '100', inputDecimals: bad, outAmount: '250', outputDecimals: 6 }),
      undefined,
      `inputDecimals ${bad}`,
    )
    assert.equal(
      quoteRateValue({ inAmount: '100', inputDecimals: 9, outAmount: '250', outputDecimals: bad }),
      undefined,
      `outputDecimals ${bad}`,
    )
  }
})

check('zero and unreadable quotes stay honest: no rate, or an honest zero', () => {
  assert.equal(quoteRateValue({ inAmount: '0', inputDecimals: 9, outAmount: '250', outputDecimals: 6 }), undefined)
  assert.equal(quoteRateValue({ inAmount: 'abc', inputDecimals: 9, outAmount: '250', outputDecimals: 6 }), undefined)
  assert.equal(quoteRateValue({ inAmount: '100', inputDecimals: 9, outAmount: 'xyz', outputDecimals: 6 }), undefined)
  const zero = quoteRateValue({ inAmount: '100', inputDecimals: 9, outAmount: '0', outputDecimals: 6 })
  assert.equal(zero, 0)
  assert.equal(formatQuoteRate(zero!), '0')
})

check('a positive micro output no longer prints as a raw 0', () => {
  assert.equal(formatQuoteAmount('250', 9), '0.00000025')
  assert.equal(formatQuoteAmount('100', 9), '0.0000001')
  assert.equal(formatQuoteAmount('1', 9), '0.000000001')
  assert.equal(formatQuoteAmount('10', 9), '0.00000001')
})

check('ordinary receive amounts render exactly as formatBaseUnits always rendered them', () => {
  assert.equal(formatQuoteAmount('1483627', 6), '1.483627')
  assert.equal(formatQuoteAmount('6275847', 6), '6.275847')
  assert.equal(formatQuoteAmount('1500000000', 9), '1.5')
  // The 6-digit truncation of a longer fraction is the standing
  // rendering for ordinary amounts — unchanged.
  assert.equal(formatQuoteAmount('123456789', 9), '0.123456')
  assert.equal(formatQuoteAmount('0', 9), '0')
})

const swapSource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')

check('the panel wires the rate, the fiat, and both receive rows to the raw amounts (N35)', () => {
  assert.ok(swapSource.includes('quoteRateValue({'), 'the rate comes from the raw-amount helper')
  assert.ok(swapSource.includes('formatQuoteRate(rateValue)'), 'the rate text renders through the magnitude formatter')
  assert.ok(
    !swapSource.includes('Number(formatBaseUnits(quote.data.outAmount'),
    'the rate no longer divides display strings',
  )
  assert.ok(
    swapSource.includes('(Number(quote.data.outAmount) / 10 ** effectiveOutput.decimals) * outputPrice'),
    'the fiat caption derives from the raw output amount',
  )
  assert.ok(!swapSource.includes('Number(outputAmountText'), 'the fiat no longer derives from the display string')
  assert.ok(
    swapSource.includes('formatQuoteAmount(quote.data.outAmount, effectiveOutput.decimals)'),
    'the receive figure and the estimated row render through the honest formatter',
  )
  assert.ok(
    swapSource.includes(
      'formatQuoteAmount(enforcedMinimumOut(quote.data, slippageBps).toString(), effectiveOutput.decimals)',
    ),
    'the minimum received row renders through the honest formatter',
  )
})

console.log(`\n${passed} quote rate checks passed`)
