import { formatBaseUnits } from '@/features/swap/util/amount'

// How the swap panel turns a quote's RAW amounts into displayed
// numbers (v1.3.7, finding N35). The rate line used to divide two
// DISPLAY strings: Number(formatBaseUnits(outAmount)) over
// Number(formatBaseUnits(inAmount)). formatBaseUnits truncates the
// fraction at 6 digits, so for a 9-decimal token any input under
// 0.000001 formatted as "0" — the divisor vanished and the panel
// printed "1 X = ∞ Y" over a perfectly valid quote (type 0.0000001
// SOL: 100 lamports in, a normal Jupiter quote back). The fiat
// caption was derived from the same truncated string, and the
// Estimated / Minimum received rows printed a raw 0 for any positive
// output under a millionth of a token. Everything below starts from
// the quote's raw base units; the display strings are outputs, never
// inputs.
//
// The rate is computed in BigInt at a fixed scale so the division
// keeps 18 significant decimal digits before it becomes a number —
// far beyond anything the panel prints — and can never come out
// infinite or NaN: a zero or unreadable input yields undefined (the
// panel hides the rate row) and a zero output yields an honest 0.
const RATE_SCALE_DIGITS = 18

export function quoteRateValue(args: {
  inAmount: string
  inputDecimals: number
  outAmount: string
  outputDecimals: number
}): number | undefined {
  // The decimals feed BigInt() exponents below, outside the parse
  // try: BigInt(NaN), BigInt(9.5) and a negative exponent all
  // throw, so an unusable decimals value must fail safe here
  // instead (Accio's note: no current caller can produce one, but
  // the guard is cheaper than the proof that none ever will).
  if (
    !Number.isInteger(args.inputDecimals) ||
    !Number.isInteger(args.outputDecimals) ||
    args.inputDecimals < 0 ||
    args.outputDecimals < 0
  ) {
    return undefined
  }
  let inBaseUnits: bigint
  let outBaseUnits: bigint
  try {
    inBaseUnits = BigInt(args.inAmount)
    outBaseUnits = BigInt(args.outAmount)
  } catch {
    return undefined
  }
  if (inBaseUnits <= 0n || outBaseUnits < 0n) {
    return undefined
  }
  if (outBaseUnits === 0n) {
    return 0
  }
  const numerator = outBaseUnits * 10n ** BigInt(args.inputDecimals + RATE_SCALE_DIGITS)
  const denominator = inBaseUnits * 10n ** BigInt(args.outputDecimals)
  const rate = Number(numerator / denominator) / 10 ** RATE_SCALE_DIGITS
  return Number.isFinite(rate) ? rate : undefined
}

// Rate rendering. Ordinary rates keep the panel's long-standing
// shape — en-US grouping, at most 6 fraction digits. A tiny rate
// raises the maximum with its magnitude, the rule finding N26 set
// for prices: enough digits that at least two significant digits
// show, capped at 15 fraction digits, so a positive rate never
// rounds down to a printed "0".
export function formatQuoteRate(rate: number): string {
  let maximumFractionDigits = 6
  if (rate !== 0 && Math.abs(rate) < 1) {
    let scaled = Math.abs(rate) * 10 ** maximumFractionDigits
    while (maximumFractionDigits < 15 && scaled < 10) {
      maximumFractionDigits += 1
      scaled *= 10
    }
  }
  return rate.toLocaleString('en-US', { maximumFractionDigits })
}

// Receive-side amounts (the big receive figure, Estimated received,
// Minimum received). Ordinary amounts render through formatBaseUnits
// exactly as before. A POSITIVE amount whose fraction truncates
// away at 6 digits would print a raw "0" for a real, nonzero output
// — that case re-renders with just enough digits for two
// significant figures, never more precision than the token itself
// carries. An actual zero stays "0".
export function formatQuoteAmount(amount: string, decimals: number): string {
  const text = formatBaseUnits(amount, decimals)
  if (text !== '0') {
    return text
  }
  let baseUnits: bigint
  try {
    baseUnits = BigInt(amount)
  } catch {
    return text
  }
  if (baseUnits <= 0n) {
    return text
  }
  // The first significant digit sits at fraction position
  // decimals - digitCount + 1; one more digit shows two.
  const digitCount = baseUnits.toString().length
  const digits = Math.min(decimals, decimals - digitCount + 2)
  return formatBaseUnits(amount, decimals, Math.max(6, digits))
}
