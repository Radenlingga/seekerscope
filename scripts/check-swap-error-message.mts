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
// not even be built. The mapping lives in the pure helper
// classifySwapError (src/features/swap/util/swap-error-message.ts),
// which since finding N39 delegates to the shared classifier
// classifyWalletTxError (src/features/wallet/util/
// wallet-error-message.ts) that Send, the account screen and the
// tools screens also use. The matching is precise (N39): the
// fee-payer-missing family, "insufficient lamports", "insufficient
// funds for fee", "insufficient balance" and the prior-credit
// runtime phrase become the plain localized insufficient-SOL
// sentence; "insufficient" alone does NOT — liquidity and
// output-amount shortfalls and the slippage (0x1771) and token
// balance (0x1) custom program errors stay generic, and anything
// else becomes a plain generic failure sentence. Raw SDK text
// never reaches the banner or the toast. A pre-flight refusal joins it: when the input is native SOL
// and the balance the screen already knows cannot cover the typed
// amount, the swap is refused with the same sentence instead of
// building a transaction that can only die inside the SDK — the
// decision is the pure isSolAmountAboveBalance. These checks pin the
// classification, the pre-flight rule, and the wiring that both the
// banner (setSwapError) and the toast (the settle outcome's
// errorMessage) speak the mapped sentence. The quote alert originally
// kept its own raw error as a deliberate carve-out; finding N55
// retired that carve-out — the alert now classifies through the same
// swap pair and its stale note is a dictionary key, so formatError
// renders nowhere in the app.
//
// Finding N30 (same phone session): the "Swap failed" banner also
// outlived its context — flip() cleared the error and the result,
// but changing a token (selectInput / selectOutput / onPickToken,
// including the custom-token paths) or editing the amount left the
// old banner standing under a selection it no longer described.
// Every change path now goes through the shared clearSwapOutcome
// helper; the last checks below pin that no token-change or
// amount-change path leaves a stale outcome behind.
//
// Finding N34 (Low, Accio): the no-route banner had the mirror-image
// problem — the quote query refreshes every 20 seconds, and one
// failed refresh left quote.data in place with quote.isError set, so
// the banner rendered "no route" directly above the still-rendered
// route panel and the still-active swap button executing that very
// quote. The banner is now gated on there being no usable quote;
// with data, the screen shows the stale idiom's small muted note
// instead. The banner's own content is unchanged when it does show.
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

check('the prior-credit runtime message classifies as insufficient SOL (N39 precision)', () => {
  assert.equal(
    classifySwapError(new Error('Attempt to debit an account but found no record of a prior credit')),
    'insufficientSol',
  )
  // The same phrase wrapped the way the runtime actually delivers it.
  assert.equal(
    classifySwapError(
      new Error(
        'Transaction simulation failed: Error processing Instruction 0: Attempt to debit an account but found no record of a prior credit',
      ),
    ),
    'insufficientSol',
  )
})

check('insufficient liquidity and output shortfalls do NOT classify as insufficient SOL (N39 precision)', () => {
  assert.equal(classifySwapError(new Error('insufficient liquidity')), 'generic')
  assert.equal(classifySwapError(new Error('insufficient output amount')), 'generic')
  // Slippage and token-balance custom program errors are not a SOL
  // shortage either — the user must not be told to add SOL for them.
  assert.equal(classifySwapError(new Error('custom program error: 0x1771')), 'generic')
  assert.equal(classifySwapError(new Error('custom program error: 0x1')), 'generic')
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

check('the no-route banner only shows with no usable quote; a failed refresh over data reads stale (N34)', () => {
  assert.ok(
    swapSource.includes('quoteParams && quote.isError && !quote.data'),
    'the banner is gated on the quote having no data',
  )
  assert.ok(
    !swapSource.includes('quoteParams && quote.isError ?'),
    'the banner no longer renders on the error flag alone',
  )
  assert.ok(
    swapSource.includes('quoteParams && quote.isError && quote.data'),
    'a failed refresh over a kept quote takes the stale branch',
  )
  assert.ok(swapSource.includes("t('swap.quoteStale')"), 'the stale branch shows the muted localized note (N55)')
  assert.ok(!swapSource.includes('Last known quote; refresh failed'), 'the hardcoded stale sentence is gone (N55)')
  assert.ok(
    swapSource.includes('classifySwapError(quote.error)'),
    'when the banner does show, its description classifies the quote error (N55)',
  )
  assert.ok(!swapSource.includes('formatError(quote.error)'), 'the raw quote error no longer reaches the banner (N55)')
})

function bodyOf(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker)
  assert.notEqual(start, -1, `missing ${startMarker}`)
  const end = source.indexOf(endMarker, start)
  assert.notEqual(end, -1, `missing ${endMarker}`)
  return source.slice(start, end)
}

check('every token-change path clears the previous outcome (N30)', () => {
  assert.ok(swapSource.includes('const clearSwapOutcome = () =>'), 'the shared clearing helper exists')
  const flipBody = bodyOf(swapSource, 'const flip = () =>', 'const selectOutput')
  assert.ok(flipBody.includes('clearSwapOutcome()'), 'flip clears through the helper, as before')
  const selectOutputBody = bodyOf(swapSource, 'const selectOutput', 'const selectInput')
  assert.ok(selectOutputBody.includes('clearSwapOutcome()'), 'selectOutput clears the outcome')
  const selectInputBody = bodyOf(swapSource, 'const selectInput', 'const onPickToken')
  assert.ok(selectInputBody.includes('clearSwapOutcome()'), 'selectInput clears the outcome')
  const onPickTokenBody = bodyOf(swapSource, 'const onPickToken', 'const onAmountTextChange')
  assert.ok(
    onPickTokenBody.includes('clearSwapOutcome()'),
    'onPickToken clears the outcome, covering the custom-token paths',
  )
})

check('every amount-change path clears the previous outcome (N30)', () => {
  const handlerBody = bodyOf(swapSource, 'const onAmountTextChange', 'const onMax')
  assert.ok(handlerBody.includes('setAmountText(text)'), 'the amount handler still sets the text')
  assert.ok(handlerBody.includes('clearSwapOutcome()'), 'the amount handler clears the outcome')
  assert.ok(swapSource.includes('onChangeText={onAmountTextChange}'), 'the amount field binds the clearing handler')
  assert.ok(
    !swapSource.includes('onChangeText={setAmountText}'),
    'the amount field no longer binds setAmountText directly',
  )
  const onMaxBody = bodyOf(swapSource, 'const onMax = () =>', 'const onSwap')
  assert.ok(onMaxBody.includes('onAmountTextChange('), 'MAX routes through the clearing handler')
  assert.ok(!onMaxBody.includes('setAmountText('), 'MAX no longer sets the text directly')
})

check('the outcome banners speak through the dictionaries, not hardcoded English (finding N55)', () => {
  assert.ok(swapSource.includes("title={t('swap.failedTitle')}"), 'the failure banner title is a key')
  assert.ok(swapSource.includes("title={t('swap.sentTitle')}"), 'the sent banner title is a key')
  assert.ok(
    swapSource.includes("t('swap.sentDesc').replace('{sig}', ellipsify(result.signature, 10))"),
    'the sent banner description renders through the dictionary with its signature placeholder filled',
  )
  assert.ok(swapSource.includes("title={t('swap.highImpactTitle')}"), 'the price-impact banner title is a key')
  assert.ok(swapSource.includes("description={t('swap.highImpactDesc')}"), 'the price-impact description is a key')
  for (const literal of [
    'title="Swap failed"',
    'title="Swap sent"',
    'title="High price impact"',
    'The swap is submitted',
  ]) {
    assert.ok(!swapSource.includes(literal), `the hardcoded ${literal} is gone`)
  }
  const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
  const localesSource = readFileSync(
    new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
    'utf8',
  )
  for (const key of [
    'swap.failedTitle',
    'swap.sentTitle',
    'swap.sentDesc',
    'swap.highImpactTitle',
    'swap.highImpactDesc',
  ]) {
    assert.equal((i18nSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 2, `en + id carry ${key}`)
    assert.equal(
      (localesSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length,
      6,
      `the six locale dictionaries carry ${key}`,
    )
    const values = [...(i18nSource + localesSource).matchAll(new RegExp(`'${key}':\\s*'([^']+)'`, 'g'))].map(
      (m) => m[1],
    )
    assert.equal(values.length, 8, `one ${key} sentence per dictionary`)
    assert.ok(
      values.every((value) => value.trim().length > 0),
      `no dictionary leaves ${key} blank`,
    )
    if (key === 'swap.sentDesc') {
      assert.ok(
        values.every((value) => value.includes('{sig}')),
        'every sent description keeps the signature placeholder',
      )
    }
  }
})

console.log(`\n${passed} swap error message checks passed`)
