// Offline checks for the shared amount parser (v1.3.7, finding B1).
// Run with:
//   node scripts/check-amount-parser.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Send and Swap used to parse amounts with `text.replace(',', '.')`,
// which replaces only the first comma, so "1,000" was read as 1 — a
// 1000x under-read on the money path. The shared parser in
// src/features/core/util/parse-amount.ts refuses ambiguous grouped
// input instead of guessing; these checks pin that policy down.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { formatBaseUnitsIdId, normalizeAmountInput, parseAmountInputToBaseUnits, thousandsSeparatorRisk } =
  await import('../src/features/core/util/parse-amount.ts')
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

// --- The final comma rule (Accio re-review table) ---
// One comma only. A fraction of 1-2 digits is always a decimal comma.
// A fraction of 3+ digits is a decimal comma ONLY when the whole part
// is zero (after leading-zero normalization); anything else is refused.
check('applies the final comma rule to the full review table', () => {
  // Refused: grouped or ambiguous.
  assert.equal(normalizeAmountInput('1,000'), undefined)
  assert.equal(normalizeAmountInput('10,000'), undefined)
  assert.equal(normalizeAmountInput('1,000,000'), undefined)
  assert.equal(normalizeAmountInput('12,345'), undefined)
  assert.equal(normalizeAmountInput('1,5000'), undefined)
  assert.equal(normalizeAmountInput('1000,500'), undefined)
  // Read as decimals.
  assert.equal(parseAmountInputToBaseUnits('1,5', 6), '1500000')
  assert.equal(parseAmountInputToBaseUnits('0,25', 6), '250000')
  assert.equal(parseAmountInputToBaseUnits('1,25', 6), '1250000')
  assert.equal(parseAmountInputToBaseUnits('0,500', 6), '500000')
  assert.equal(parseAmountInputToBaseUnits('0,125', 6), '125000')
})
check('normalizes leading zeros before applying the zero-whole rule', () => {
  assert.equal(parseAmountInputToBaseUnits('00,500', 6), '500000')
  assert.equal(normalizeAmountInput('00,500'), '0.500')
  assert.equal(normalizeAmountInput('0,000'), '0.000')
})
check('a zero comma amount is refused as zero, not as a format error', () => {
  const result = checkSendAmount({
    amountText: '0,000',
    balanceBaseUnits: 2_000_000_000n,
    decimals: 9,
    feeReserveLamports: 5_000n,
    isSol: true,
  })
  assert.equal(result.ok, false)
  assert.equal(!result.ok && result.reason, 'zero')
})
check('a fraction longer than the token decimals is still refused', () => {
  // "0,500" is a fine decimal comma for a 6-decimal token, but a
  // 2-decimal token cannot represent it (the pre-existing rule).
  assert.equal(parseAmountInputToBaseUnits('0,500', 2), undefined)
  assert.equal(parseAmountInputToBaseUnits('0,1234', 2), undefined)
  assert.equal(parseAmountInputToBaseUnits('0,50', 2), '50')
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

// --- Confirmation-layer mitigation (separate from the parser) ---
// The parser deliberately keeps the dot as the decimal separator, so
// "1.000" executes as 1 even though an Indonesian reader may mean one
// thousand. The screens mitigate at the confirmation layer: they show
// the parsed amount formatted id-ID and warn on the risky shape.
check('formats parsed amounts in id-ID with thousand grouping', () => {
  assert.equal(formatBaseUnitsIdId(1000n, 0), '1.000,00')
  assert.equal(formatBaseUnitsIdId(1n, 0), '1,00')
  assert.equal(formatBaseUnitsIdId(1_500_000n, 6), '1,50')
  assert.equal(formatBaseUnitsIdId(1n, 6), '0,000001')
  assert.equal(formatBaseUnitsIdId(123_456_789n, 6), '123,456789')
  assert.equal(formatBaseUnitsIdId(0n, 9), '0,00')
})
check('flags exactly the dot-plus-three-digits shape as a thousands risk', () => {
  assert.equal(thousandsSeparatorRisk('1.000'), '1000')
  assert.equal(thousandsSeparatorRisk('1.500'), '1500')
  assert.equal(thousandsSeparatorRisk('12.345'), '12345')
  assert.equal(thousandsSeparatorRisk(' 1.000 '), '1000')
  assert.equal(thousandsSeparatorRisk('1.5'), undefined)
  assert.equal(thousandsSeparatorRisk('1.50'), undefined)
  assert.equal(thousandsSeparatorRisk('1.0000'), undefined)
  assert.equal(thousandsSeparatorRisk('1000.000'), undefined)
  assert.equal(thousandsSeparatorRisk('1,000'), undefined)
  assert.equal(thousandsSeparatorRisk('1000'), undefined)
  assert.equal(thousandsSeparatorRisk(''), undefined)
})

console.log(`\n${passed} checks passed`)
