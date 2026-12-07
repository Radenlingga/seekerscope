// Offline checks for the Activity blockTime guard. Run with:
//   node scripts/check-activity-block-time.mts
// Exits non-zero on the first failed assertion.
//
// Finding N60 (Accio, proven by execution with the screen's own
// expressions): blockTime from the RPC was trusted raw. The
// Activity formatters guard only null, so blockTime
// 8_640_000_000_001 and the u64 maximum both throw RangeError
// ("Invalid time value") inside Intl formatting and toISOString —
// and with no error boundary anywhere in src/, one wild value
// from the RPC endpoint (user-pointable in Settings) killed the
// Activity tab on every open; blockTime 0 grouped the whole
// history under Jan 1 1970. The guard now sits at the fetch
// boundary in use-get-transaction-signatures: out-of-range values
// become null, the screen's existing unknown-date group. These
// checks pin the sanitizer against Accio's exact values and run
// the surviving values through the screen's own date expressions
// to prove they cannot throw.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { MAX_BLOCK_TIME_SECONDS, sanitizeBlockTime, sanitizeSignatureInfos } =
  await import('../src/features/wallet/util/sanitize-block-time.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

check('hostile and empty blockTime values become the unknown group (finding N60)', () => {
  assert.equal(sanitizeBlockTime(8_640_000_000_001n), null, 'one second past the Date ceiling')
  assert.equal(sanitizeBlockTime(18_446_744_073_709_551_615n), null, 'the u64 maximum')
  assert.equal(sanitizeBlockTime(0n), null, 'zero is not Jan 1 1970')
  assert.equal(sanitizeBlockTime(-1n), null, 'negative values are not dates')
  assert.equal(sanitizeBlockTime(null), null)
  assert.equal(sanitizeBlockTime(undefined), null)
})

check('sane blockTime values pass through untouched and cannot throw in the formatters', () => {
  assert.equal(MAX_BLOCK_TIME_SECONDS, 8_640_000_000_000n)
  assert.equal(sanitizeBlockTime(MAX_BLOCK_TIME_SECONDS), MAX_BLOCK_TIME_SECONDS, 'the ceiling itself is valid')
  assert.equal(sanitizeBlockTime(1_700_000_000n), 1_700_000_000n)
  const dateFormatter = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  for (const value of [MAX_BLOCK_TIME_SECONDS, 1_700_000_000n, 1n]) {
    const sanitized = sanitizeBlockTime(value)
    assert.ok(sanitized !== null)
    // The screen's own expressions, verbatim: grouping key and title.
    assert.equal(new Date(Number(sanitized) * 1000).toISOString().slice(0, 10).length, 10)
    assert.ok(dateFormatter.format(new Date(Number(sanitized) * 1000)).length > 0)
  }
  assert.equal(new Date(Number(sanitizeBlockTime(1_700_000_000n)) * 1000).toISOString().slice(0, 10), '2023-11-14')
})

check('the sanitizer maps whole result lists and leaves the other fields alone', () => {
  const entries = [
    { blockTime: 1_700_000_000n, signature: 'a' },
    { blockTime: 0n, signature: 'b' },
    { blockTime: null, signature: 'c' },
    { blockTime: 18_446_744_073_709_551_615n, signature: 'd' },
  ]
  const sanitized = sanitizeSignatureInfos(entries)
  assert.deepEqual(
    sanitized.map((entry) => entry.blockTime),
    [1_700_000_000n, null, null, null],
  )
  assert.deepEqual(
    sanitized.map((entry) => entry.signature),
    ['a', 'b', 'c', 'd'],
  )
})

check('the hook routes every fetched entry through the sanitizer', () => {
  const source = readFileSync(
    new URL('../src/features/wallet/data-access/use-get-transaction-signatures.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('return sanitizeSignatureInfos(entries)'), 'the query result is sanitized at the boundary')
  const activitySource = readFileSync(
    new URL('../src/features/wallet/wallet-feature-activity.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(
    activitySource.includes('if (blockTime === null)'),
    'the formatters keep their null contract — the guard upstream is what changed',
  )
})

console.log(`\n${passed} activity block time checks passed`)
