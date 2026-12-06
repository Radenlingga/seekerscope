// Offline checks for the Send screen's pure logic. Run with:
//   node scripts/check-send-logic.mts
// Exits non-zero on the first failed assertion.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { formatBaseUnits, parseAmountToBaseUnits } = await import('../src/features/swap/util/amount.ts')
const { checkSendAmount, isValidRecipient, maxSendableBaseUnits } = await import(
  '../src/features/wallet/util/send-validation.ts'
)

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

// --- Address validation (real base58 Solana addresses) ---
check('accepts the wrapped SOL mint address', () => {
  assert.equal(isValidRecipient('So11111111111111111111111111111111111111112'), true)
})
check('accepts the USDC mint address, trims whitespace', () => {
  assert.equal(isValidRecipient('  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v '), true)
})
check('rejects empty and garbage input', () => {
  assert.equal(isValidRecipient(''), false)
  assert.equal(isValidRecipient('not an address'), false)
  assert.equal(isValidRecipient('0OIl'), false)
})
check('rejects over-long and non-base58 input', () => {
  // Note: a merely shortened base58 string can still decode to some
  // 32-byte address, so it cannot be told apart from a real one; that is
  // inherent to the encoding and true in every Solana wallet.
  assert.equal(isValidRecipient('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1vZZ'), false)
  assert.equal(isValidRecipient('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt0v'), false)
})

// --- Amount parsing and formatting round trips ---
check('parses whole and fractional amounts', () => {
  // parseAmountToBaseUnits returns base units as a decimal string.
  assert.equal(parseAmountToBaseUnits('1.5', 9), '1500000000')
  assert.equal(parseAmountToBaseUnits('0.000001', 6), '1')
  assert.equal(parseAmountToBaseUnits('12', 6), '12000000')
  assert.equal(parseAmountToBaseUnits('1,5', 9), '1500000000') // comma decimal separator
})
check('rejects malformed amounts', () => {
  assert.equal(parseAmountToBaseUnits('abc', 9), undefined)
  assert.equal(parseAmountToBaseUnits('1.2.3', 9), undefined)
  assert.equal(parseAmountToBaseUnits('-1', 9), undefined)
  assert.equal(parseAmountToBaseUnits('0.0000001', 6), undefined) // below one base unit
})
check('formats base units back', () => {
  assert.equal(formatBaseUnits('1500000000', 9), '1.5')
  assert.equal(formatBaseUnits('1000000', 6), '1')
  assert.equal(formatBaseUnits('1', 6), '0.000001')
})

// --- Send amount validation against balances ---
const SOL_BALANCE = 2_000_000_000n // 2 SOL
const FEE = 5_000n
check('SOL send within balance passes', () => {
  const result = checkSendAmount({ amountText: '1.25', balanceBaseUnits: SOL_BALANCE, decimals: 9, feeReserveLamports: FEE, isSol: true })
  assert.equal(result.ok, true)
  assert.equal(result.ok && result.baseUnits, 1_250_000_000n)
})
check('SOL send that would eat the fee reserve is refused', () => {
  const result = checkSendAmount({ amountText: '2', balanceBaseUnits: SOL_BALANCE, decimals: 9, feeReserveLamports: FEE, isSol: true })
  assert.equal(result.ok, false)
  assert.equal(!result.ok && result.reason, 'exceeds-spendable')
})
check('SPL send may use the full token balance', () => {
  const result = checkSendAmount({ amountText: '10', balanceBaseUnits: 10_000_000n, decimals: 6, feeReserveLamports: FEE, isSol: false })
  assert.equal(result.ok, true)
})
check('SPL send above balance is refused', () => {
  const result = checkSendAmount({ amountText: '10.000001', balanceBaseUnits: 10_000_000n, decimals: 6, feeReserveLamports: FEE, isSol: false })
  assert.equal(result.ok, false)
  assert.equal(!result.ok && result.reason, 'exceeds-balance')
})
check('zero and empty amounts are refused with reasons', () => {
  const zero = checkSendAmount({ amountText: '0', balanceBaseUnits: SOL_BALANCE, decimals: 9, feeReserveLamports: FEE, isSol: true })
  assert.equal(!zero.ok && zero.reason, 'zero')
  const empty = checkSendAmount({ amountText: '', balanceBaseUnits: SOL_BALANCE, decimals: 9, feeReserveLamports: FEE, isSol: true })
  assert.equal(!empty.ok && empty.reason, 'empty')
})
check('MAX leaves the fee reserve behind for SOL only', () => {
  assert.equal(maxSendableBaseUnits({ balanceBaseUnits: SOL_BALANCE, feeReserveLamports: FEE, isSol: true }), SOL_BALANCE - FEE)
  assert.equal(maxSendableBaseUnits({ balanceBaseUnits: 10_000_000n, feeReserveLamports: FEE, isSol: false }), 10_000_000n)
  assert.equal(maxSendableBaseUnits({ balanceBaseUnits: 1_000n, feeReserveLamports: FEE, isSol: true }), 0n)
})

console.log(`\n${passed} checks passed`)
