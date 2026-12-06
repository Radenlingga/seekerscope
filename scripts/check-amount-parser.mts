// Offline checks for the shared amount parser (v1.3.7, finding B1).
// Run with:
//   node scripts/check-amount-parser.mts
// Exits non-zero on the first failed assertion.
//
// Send and Swap used to parse amounts with `text.replace(',', '.')`,
// which replaces only the first comma, so "1,000" was read as 1 — a
// 1000x under-read on the money path. The shared parser in
// src/features/core/util/parse-amount.ts refuses ambiguous grouped
// input instead of guessing; these checks pin that policy down.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { normalizeAmountInput, parseAmountInputToBaseUnits } = await import(
  '../src/features/core/util/parse-amount.ts'
)
const { parseAmountToBaseUnits } = await import('../src/features/swap/util/amount.ts')
const { checkSendAmount } = await import('../src/features/wallet/util/send-validation.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

// --- The B1 regression: thousands-grouped comma input is refused ---
check('refuses thousands-grouped comma amounts instead of reading them 1000x small', () => {
  assert.equal(normalizeAmountInput('1,000'), undefined)
  assert.equal(normalizeAmountInput('10,000'), undefined)
  assert.equal(normalizeAmountInput('100,000'), undefined)
  assert.equal(parseAmountInputToBaseUnits('1,000', 9), undefined)
  assert.equal(parseAmountToBaseUnits('10,000', 6), undefined)
  assert.equal(parseAmountToBaseUnits('1,000,000', 9), undefined)
  assert.equal(parseAmountToBaseUnits('1,000,000', 6), undefined)
})
check('refuses mixed separator conventions', () => {
  assert.equal(normalizeAmountInput('1.000,5'), undefined)
  assert.equal(normalizeAmountInput('1,000.5'), undefined)
})

// --- Decimal comma still works when it is unambiguous ---
check('reads a single comma with other than three digits after it as a decimal comma', () => {
  assert.equal(normalizeAmountInput('1,5'), '1.5')
  assert.equal(normalizeAmountInput('0,25'), '0.25')
  assert.equal(normalizeAmountInput('1,25'), '1.25')
  assert.equal(normalizeAmountInput('0,5'), '0.5')
  assert.equal(parseAmountInputToBaseUnits('1,5', 9), '1500000000')
  assert.equal(parseAmountInputToBaseUnits('0,25', 6), '250000')
  assert.equal(parseAmountInputToBaseUnits('1,25', 6), '1250000')
})

// --- Canonical forms are unchanged ---
check('dot decimals and plain integers parse exactly as before', () => {
  assert.equal(normalizeAmountInput('1.5'), '1.5')
  assert.equal(normalizeAmountInput('1000'), '1000')
  assert.equal(parseAmountInputToBaseUnits('1.5', 9), '1500000000')
  assert.equal(parseAmountInputToBaseUnits('1000', 6), '1000000000')
  assert.equal(parseAmountInputToBaseUnits('12', 6), '12000000')
  assert.equal(parseAmountInputToBaseUnits('0.000001', 6), '1')
  assert.equal(parseAmountInputToBaseUnits(' 2.5 ', 6), '2500000')
})
check('malformed and zero amounts are refused', () => {
  assert.equal(parseAmountInputToBaseUnits('', 9), undefined)
  assert.equal(parseAmountInputToBaseUnits('abc', 9), undefined)
  assert.equal(parseAmountInputToBaseUnits('1.2.3', 9), undefined)
  assert.equal(parseAmountInputToBaseUnits('-1', 9), undefined)
  assert.equal(parseAmountInputToBaseUnits('0', 9), undefined)
  assert.equal(parseAmountInputToBaseUnits('0.0000001', 6), undefined) // below one base unit
})

// --- Both money paths use the shared parser ---
check('swap parser refuses grouped input and keeps decimal comma', () => {
  assert.equal(parseAmountToBaseUnits('1,000', 9), undefined)
  assert.equal(parseAmountToBaseUnits('1,5', 9), '1500000000')
  assert.equal(parseAmountToBaseUnits('1.5', 9), '1500000000')
})
check('send validation refuses grouped input as invalid, not as a small amount', () => {
  const grouped = checkSendAmount({
    amountText: '1,000',
    balanceBaseUnits: 2_000_000_000n,
    decimals: 9,
    feeReserveLamports: 5_000n,
    isSol: true,
  })
  assert.equal(grouped.ok, false)
  assert.equal(!grouped.ok && grouped.reason, 'invalid')
  const decimalComma = checkSendAmount({
    amountText: '1,5',
    balanceBaseUnits: 2_000_000_000n,
    decimals: 9,
    feeReserveLamports: 5_000n,
    isSol: true,
  })
  assert.equal(decimalComma.ok, true)
  assert.equal(decimalComma.ok && decimalComma.baseUnits, 1_500_000_000n)
  const zero = checkSendAmount({
    amountText: '0',
    balanceBaseUnits: 2_000_000_000n,
    decimals: 9,
    feeReserveLamports: 5_000n,
    isSol: true,
  })
  assert.equal(!zero.ok && zero.reason, 'zero')
})

console.log(`\n${passed} checks passed`)
