// Offline checks for the token-account decimals guard. Run with:
//   node scripts/check-holdings-decimals.mts
// Exits non-zero on the first failed assertion.
//
// Finding N62 (own finding F2 of pre-build re-check 2, proven by
// execution with the project's own modules): parseHoldings in
// use-get-token-accounts accepted the RPC's jsonParsed decimals
// with only a typeof test, so 1e9, 2e9, Infinity and 9.5 all
// passed through to the Send screen, which uses decimals as an
// exponent (the balance cap's 10 ** decimals) and as a string
// length (padEnd / padStart in the parser and formatters) during
// render — RangeError, and with no error boundary anywhere in
// src/ the Send screen crashed on every open while that RPC kept
// answering; 9.5 silently truncated to 9 and mis-scaled the cap.
// The guard now sits at the parse boundary: parseHoldings routes
// decimals through sanitizeDecimals, so an unusable value becomes
// 0 — the fallback the parser already used for a missing or
// non-number decimals — and never reaches the conversions raw.
// These checks pin the sanitizer against the proven values, run
// the surviving values through the Send screen's own conversion
// expressions to prove they cannot throw, and pin the hook
// wiring.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { MAX_TOKEN_DECIMALS, sanitizeDecimals } = await import('../src/features/wallet/util/sanitize-decimals.ts')
const { formatBaseUnitsIdId, parseAmountInputToBaseUnits } = await import('../src/features/core/util/parse-amount.ts')
const { formatBaseUnits } = await import('../src/features/swap/util/amount.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

// The Send screen's own expressions, verbatim in shape: the
// balance cap (send-feature-entry's toBaseUnits) and the three
// conversions that consume selected.decimals at render.
function sendConversions(decimals: number) {
  const cap = BigInt(Math.round(0.5 * 10 ** decimals))
  const parsed = parseAmountInputToBaseUnits('1', decimals)
  const formatted = formatBaseUnits('1', decimals)
  const formattedIdId = formatBaseUnitsIdId(1n, decimals)
  return { cap, formatted, formattedIdId, parsed }
}

check('the raw hostile values really do crash the Send conversions (finding N62)', () => {
  assert.throws(() => sendConversions(2_000_000_000), RangeError, 'padStart/padEnd at 2e9')
  assert.throws(() => sendConversions(1_000_000_000), RangeError, 'BigInt(Infinity) at 1e9')
  // 9.5 never throws — it silently truncates to 9 instead, which
  // is why the range check, not a try/catch, is the fix.
  assert.equal(parseAmountInputToBaseUnits('1', 9.5), '1000000000', 'raw 9.5 parses at the wrong scale')
})

check('hostile decimals become the absent value at the parse boundary', () => {
  assert.equal(sanitizeDecimals(1_000_000_000), 0, '1e9')
  assert.equal(sanitizeDecimals(2_000_000_000), 0, '2e9')
  assert.equal(sanitizeDecimals(Infinity), 0, 'Infinity (JSON 1e400)')
  assert.equal(sanitizeDecimals(9.5), 0, 'fractional 9.5 is not truncated to 9')
  assert.equal(sanitizeDecimals(-3), 0, 'negative')
  assert.equal(sanitizeDecimals(Number.NaN), 0, 'NaN')
  assert.equal(sanitizeDecimals('9'), 0, 'a string is not a number')
  assert.equal(sanitizeDecimals(undefined), 0, 'missing')
  assert.equal(sanitizeDecimals(null), 0, 'null')
  assert.equal(sanitizeDecimals(MAX_TOKEN_DECIMALS + 1), 0, 'one past the ceiling')
})

check('real decimals pass through untouched', () => {
  assert.equal(MAX_TOKEN_DECIMALS, 18)
  assert.equal(sanitizeDecimals(0), 0)
  assert.equal(sanitizeDecimals(6), 6)
  assert.equal(sanitizeDecimals(9), 9)
  assert.equal(sanitizeDecimals(MAX_TOKEN_DECIMALS), MAX_TOKEN_DECIMALS, 'the ceiling itself is valid')
})

check('after parsing, a hostile RPC payload can no longer throw in the Send conversions', () => {
  for (const hostile of [1_000_000_000, 2_000_000_000, Infinity, 9.5, -3]) {
    const decimals = sanitizeDecimals(hostile)
    const { cap, formatted, formattedIdId, parsed } = sendConversions(decimals)
    assert.equal(cap, 1n, `cap at sanitized decimals for ${hostile}`)
    assert.equal(parsed, '1', `parse at sanitized decimals for ${hostile}`)
    assert.equal(formatted, '1', `format at sanitized decimals for ${hostile}`)
    assert.equal(formattedIdId, '1,00', `id-ID format at sanitized decimals for ${hostile}`)
  }
  // And the sane values still convert at their true scale.
  assert.equal(parseAmountInputToBaseUnits('1', sanitizeDecimals(9)), '1000000000')
  assert.equal(formatBaseUnitsIdId(1n, sanitizeDecimals(6)), '0,000001')
})

check('the hook routes every parsed holding through the sanitizer', () => {
  const source = readFileSync(
    new URL('../src/features/wallet/data-access/use-get-token-accounts.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('decimals: sanitizeDecimals(decimals)'), 'holdings are sanitized at the parse boundary')
  assert.ok(
    !source.includes("typeof decimals === 'number' ? decimals : 0"),
    'the old typeof-only fallback is gone — no raw decimals can pass through',
  )
})

console.log(`\n${passed} holdings decimals checks passed`)
