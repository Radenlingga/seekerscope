// Offline checks for the swap error mapping. Run with:
//   node scripts/check-swap-error-message.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N29 (real phone): the "Swap failed" banner showed the raw
// SDK error text — "Solana error #5663008; Decode this error by
// running `npx @solana/errors decode -- 5663008`" — developer
// instructions no user can act on. Code 5663008 is the fee-payer-
// missing error: the connected wallet held 0 SOL, so the swap could
// not even be built. The mapping now lives in the pure helper
// classifySwapError (src/features/swap/util/swap-error-message.ts):
// fee-payer-missing in any shape, or an insufficient-funds /
// insufficient-lamports message, becomes the plain localized
// insufficient-SOL sentence; anything else becomes a plain generic
// failure sentence. Raw SDK text never reaches the banner or the
// toast. A pre-flight refusal joins it: when the input is native SOL
// and the balance the screen already knows cannot cover the typed
// amount, the swap is refused with the same sentence instead of
// building a transaction that can only die inside the SDK — the
// decision is the pure isSolAmountAboveBalance. These checks pin the
// classification, the pre-flight rule, and the wiring that both the
// banner (setSwapError) and the toast (the settle outcome's
// errorMessage) speak the mapped sentence, while the quote alert
// keeps its own raw error and formatError stays untouched.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { classifySwapError, isSolAmountAboveBalance } = await import('../src/features/swap/util/swap-error-message.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

check('the exact banner text from the phone classifies as insufficient SOL', () => {
  const error = new Error('Solana error #5663008; Decode this error by running `npx @solana/errors decode -- 5663008`')
  assert.equal(classifySwapError(error), 'insufficientSol')
})

check('the fee-payer-missing code classifies as insufficient SOL in every carrier shape', () => {
  assert.equal(classifySwapError({ code: 5663008, message: 'failed' }), 'insufficientSol')
  assert.equal(classifySwapError({ code: '5663008', message: 'failed' }), 'insufficientSol')
  assert.equal(classifySwapError({ context: { __code: 5663008 }, message: 'failed' }), 'insufficientSol')
  assert.equal(classifySwapError(new Error('Transaction failed to decompile: fee payer missing')), 'insufficientSol')
})

check('insufficient funds and insufficient lamports messages classify as insufficient SOL', () => {
  assert.equal(classifySwapError(new Error('insufficient lamports')), 'insufficientSol')
  assert.equal(classifySwapError(new Error('Insufficient funds for fee')), 'insufficientSol')
  assert.equal(classifySwapError('insufficient balance'), 'insufficientSol')
})

check('unknown errors classify as generic, whatever their shape, and never throw', () => {
  assert.equal(classifySwapError(new Error('blockhash not found')), 'generic')
  assert.equal(classifySwapError(new Error('some RPC outage')), 'generic')
  assert.equal(classifySwapError('a plain string failure'), 'generic')
  assert.equal(classifySwapError({ message: 'object shaped failure' }), 'generic')
  assert.equal(classifySwapError(null), 'generic')
  assert.equal(classifySwapError(undefined), 'generic')
  assert.equal(classifySwapError({}), 'generic')
})

check('the pre-flight rule refuses only a known balance below the amount', () => {
  // The phone case: 0 SOL balance, any positive amount.
  assert.equal(isSolAmountAboveBalance(10_000_000n, 0n), true)
  assert.equal(isSolAmountAboveBalance(1n, 0n), true)
  // Balance covering or exactly matching the amount does not refuse.
  assert.equal(isSolAmountAboveBalance(10_000_000n, 10_000_000n), false)
  assert.equal(isSolAmountAboveBalance(10_000_000n, 20_000_000n), false)
  // An unknown balance never blocks — the old flow runs.
  assert.equal(isSolAmountAboveBalance(10_000_000n, undefined), false)
})

const swapSource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')

check('the swap catch maps the error for both the banner and the toast', () => {
  assert.ok(swapSource.includes('classifySwapError(error)'), 'the catch classifies through classifySwapError')
  assert.ok(swapSource.includes("? 'swap.insufficientSol' : 'swap.failedGeneric'"), 'the kind maps to the two new keys')
  assert.ok(swapSource.includes('setSwapError(errorText)'), 'the banner speaks the mapped sentence')
  assert.ok(swapSource.includes('errorMessage: errorText'), 'the toast speaks the same mapped sentence')
  assert.ok(!swapSource.includes('setSwapError(formatError(error))'), 'the raw SDK text no longer reaches the banner')
  assert.ok(!swapSource.includes('errorMessage: formatError(error)'), 'the raw SDK text no longer reaches the toast')
})

check('the pre-flight refusal is wired before the transaction is built', () => {
  assert.ok(
    swapSource.includes('isSolAmountAboveBalance(BigInt(amount), solBalance.data?.value)'),
    'the check reads the known SOL balance',
  )
  assert.ok(swapSource.includes('inputToken.mint === SOL_TOKEN.mint'), 'the check is scoped to native SOL input')
  assert.ok(
    swapSource.includes("setSwapError(t('swap.insufficientSol'))"),
    'the refusal shows the insufficient-SOL sentence',
  )
})

check('the quote alert keeps its own behaviour (out of scope, unchanged)', () => {
  assert.ok(
    swapSource.includes('formatError(quote.error)'),
    'the no-route alert still renders the quote error as before',
  )
})

console.log(`\n${passed} swap error message checks passed`)
