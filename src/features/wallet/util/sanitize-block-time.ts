// RPC data is untrusted input like every other provider's
// (finding N60). The Activity screen converts blockTime to a Date
// for every transaction it renders, and its formatters only guard
// null: a blockTime past the Date range throws RangeError inside
// Intl formatting and toISOString, and with no error boundary in
// the app one wild value from the RPC endpoint — which the user
// can point at any server in Settings — killed the whole Activity
// tab on every open. A blockTime of 0 separately grouped the
// entire history under Jan 1 1970. The guard lives at the fetch
// boundary (use-get-transaction-signatures routes every result
// through it), so every consumer downstream only ever sees a
// provably renderable value: out-of-range becomes null, which the
// screen already renders as its unknown-date group. The ceiling
// is the largest unix-seconds value a JS Date can hold
// (8.64e15 milliseconds exactly).
export const MAX_BLOCK_TIME_SECONDS = 8_640_000_000_000n

export function sanitizeBlockTime(blockTime: bigint | null | undefined): bigint | null {
  if (blockTime === null || blockTime === undefined || blockTime <= 0n || blockTime > MAX_BLOCK_TIME_SECONDS) {
    return null
  }
  return blockTime
}

export function sanitizeSignatureInfos<T extends { blockTime: bigint | null }>(entries: readonly T[]): T[] {
  return entries.map((entry) => ({ ...entry, blockTime: sanitizeBlockTime(entry.blockTime) }))
}
