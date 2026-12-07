// Offline checks for the mint-account decimals guard. Run with:
//   node scripts/check-mint-decimals.mts
// Exits non-zero on the first failed assertion.
//
// Finding N63 (own finding F3 of pre-build re-check 3, proven by
// execution with the project's own modules): useMintDecimals
// accepted the RPC's jsonParsed mint decimals with only a typeof
// test, and swap-feature-entry places that value verbatim into a
// pending-mint SwapToken (a token arriving from a Markets row or
// a deep link), whose decimals feed the Swap screen's render
// conversions — padEnd / padStart lengths in the amount parser
// and formatters, the fraction digits of the onMax figure — so
// 1e9, 2e9 and Infinity threw RangeError and, with no error
// boundary anywhere in src/, crashed the Swap screen on every
// open while that RPC kept answering; 9.5 silently parsed the
// typed amount at scale 9. The N17/N19/N58 guard could not catch
// it: for that token the screen's decimals and the guard's
// on-chain reference are the same read, so they always agree.
// The read now routes through sanitizeDecimals (the N62 check) at
// the hook boundary, so every consumer — the pending-mint token
// and both guard references — only ever sees a finite integer in
// [0, 18]. These checks pin the sanitizer against the proven
// values on the swap path, run the surviving values through the
// Swap screen's own conversion expressions to prove they cannot
// throw, and pin the hook wiring, including the non-mint throw
// the sanitizer must not swallow.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { MAX_TOKEN_DECIMALS, sanitizeDecimals } = await import('../src/features/wallet/util/sanitize-decimals.ts')
const { formatBaseUnitsIdId } = await import('../src/features/core/util/parse-amount.ts')
const { formatBaseUnits, parseAmountToBaseUnits } = await import('../src/features/swap/util/amount.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

// The Swap screen's own expressions, verbatim in shape: the
// amount parse and the two formatters that consume the selected
// token's decimals at render, and the onMax figure whose
// toLocaleString takes the input token's decimals as its
// maximumFractionDigits (swap-feature-entry).
function swapConversions(decimals: number) {
  const parsed = parseAmountToBaseUnits('1', decimals)
  const formatted = formatBaseUnits('1', decimals)
  const formattedIdId = formatBaseUnitsIdId(1n, decimals)
  const maxFigure = (0.5).toLocaleString('en-US', { maximumFractionDigits: decimals, useGrouping: false })
  return { formatted, formattedIdId, maxFigure, parsed }
}

// What the pending-mint path now delivers to the screen: the
// hook's read of the RPC value, range-checked at the boundary.
function pendingMintDecimals(rpcDecimals: unknown) {
  return sanitizeDecimals(rpcDecimals)
}

check('the raw hostile values really do crash the Swap conversions (finding N63)', () => {
  assert.throws(() => swapConversions(2_000_000_000), RangeError, 'padStart/padEnd at 2e9')
  assert.throws(() => swapConversions(1_000_000_000), RangeError, 'string length at 1e9')
  assert.throws(() => swapConversions(Infinity), RangeError, 'string length at Infinity')
  // 9.5 never throws — it silently truncates to 9 instead, which
  // is why the range check, not a try/catch, is the fix.
  assert.equal(parseAmountToBaseUnits('1', 9.5), '1000000000', 'raw 9.5 parses at the wrong scale')
})

check('hostile mint decimals become the absent value at the read boundary', () => {
  assert.equal(pendingMintDecimals(1_000_000_000), 0, '1e9')
  assert.equal(pendingMintDecimals(2_000_000_000), 0, '2e9')
  assert.equal(pendingMintDecimals(Infinity), 0, 'Infinity (JSON 1e400)')
  assert.equal(pendingMintDecimals(9.5), 0, 'fractional 9.5 is not truncated to 9')
  assert.equal(pendingMintDecimals(-3), 0, 'negative')
  assert.equal(pendingMintDecimals(Number.NaN), 0, 'NaN')
  assert.equal(pendingMintDecimals(MAX_TOKEN_DECIMALS + 1), 0, 'one past the ceiling')
})

check('real mint decimals pass through untouched', () => {
  assert.equal(MAX_TOKEN_DECIMALS, 18)
  assert.equal(pendingMintDecimals(0), 0)
  assert.equal(pendingMintDecimals(6), 6)
  assert.equal(pendingMintDecimals(9), 9)
  assert.equal(pendingMintDecimals(MAX_TOKEN_DECIMALS), MAX_TOKEN_DECIMALS, 'the ceiling itself is valid')
})

check('after the read, a hostile RPC payload can no longer throw in the Swap conversions', () => {
  for (const hostile of [1_000_000_000, 2_000_000_000, Infinity, 9.5, -3]) {
    const decimals = pendingMintDecimals(hostile)
    const { formatted, formattedIdId, maxFigure, parsed } = swapConversions(decimals)
    assert.equal(parsed, '1', `parse at sanitized decimals for ${hostile}`)
    assert.equal(formatted, '1', `format at sanitized decimals for ${hostile}`)
    assert.equal(formattedIdId, '1,00', `id-ID format at sanitized decimals for ${hostile}`)
    assert.equal(typeof maxFigure, 'string', `onMax figure at sanitized decimals for ${hostile}`)
  }
  // And the sane values still convert at their true scale.
  assert.equal(parseAmountToBaseUnits('1', pendingMintDecimals(9)), '1000000000')
  assert.equal(formatBaseUnits('1', pendingMintDecimals(6)), '0.000001')
  assert.equal(formatBaseUnitsIdId(1n, pendingMintDecimals(6)), '0,000001')
})

check('the hook routes the mint read through the sanitizer, and the non-mint throw survives', () => {
  const hook = readFileSync(new URL('../src/features/swap/data-access/use-mint-decimals.ts', import.meta.url), 'utf8')
  assert.ok(
    hook.includes("import { sanitizeDecimals } from '@/features/wallet/util/sanitize-decimals'"),
    'the hook imports the shared range check',
  )
  assert.ok(hook.includes('return sanitizeDecimals(decimals)'), 'the read is sanitized at the hook boundary')
  assert.ok(!hook.includes('return decimals'), 'the raw value can no longer pass through')
  assert.ok(
    hook.includes("throw new Error('That address is not a token mint on this cluster.')"),
    'a non-mint address still fails the read — sanitizing must not turn it into a 0-decimals token',
  )
  const entry = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
  assert.ok(
    entry.includes('decimals: mintDecimals.data'),
    'the pending-mint token is still built from the hook read — now the sanitized one',
  )
})

console.log(`\n${passed} mint decimals checks passed`)
