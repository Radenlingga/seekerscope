// RPC data is untrusted input like every other provider's
// (finding N62, the N60 family). parseHoldings reads the token
// decimals out of the RPC's jsonParsed tokenAmount with only a
// typeof test, so any JSON number passed: 1e9, 2e9, Infinity
// (JSON 1e400), 9.5. The Send screen then uses that value as an
// exponent (10 ** decimals in the balance cap) and as a string
// length (padEnd / padStart in the amount parser and formatters)
// during render, and with no error boundary in the app one wild
// decimals from the RPC endpoint — which the user can point at
// any server in Settings — crashed the Send screen on every
// open; a fractional 9.5 did not crash but was silently
// truncated to 9, mis-scaling the cap the user is shown. The
// guard lives at the parse boundary (parseHoldings routes every
// holding through it), so every consumer downstream only ever
// sees a usable value: a finite integer inside the range real
// Solana mints live in. Anything else becomes 0, the value the
// parser already fell back to for a missing or non-number
// decimals — an unusable decimals is treated as an absent one,
// never trusted and never passed on raw.
// Since finding N63 the mint-account read (useMintDecimals)
// routes through the same check: it is the other RPC decimals
// that lands in a token the screens convert with.
export const MAX_TOKEN_DECIMALS = 18

export function sanitizeDecimals(decimals: unknown): number {
  if (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0 || decimals > MAX_TOKEN_DECIMALS) {
    return 0
  }
  return decimals
}
