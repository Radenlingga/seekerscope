// Reference-value check for a swap quote (v1.3.7, finding N22) — a
// heuristic WARNING, never a blocker.
//
// The received side of the swap panel had no independent witness:
// the quote's own outAmount filled "Estimated received" AND derived
// "Minimum received" (via enforcedMinimumOut), so a response that
// inflated outAmount raised the display and loosened the enforced
// bound in the same motion, with nothing anywhere comparing the
// quote's implied rate against a second source. The screen already
// holds independent CoinGecko prices for both mints (used only for
// the fiat captions); this module puts them to work as that witness.
//
// compareQuoteToReferencePrices values BOTH sides of the quote at the
// reference prices and returns the relative shortfall of the output
// side. The comparison only applies when both reference prices are
// available and positive — a missing feed disables the check, it
// never fabricates one. The warning threshold is deliberately wide
// (25%): reference feeds lag and thin tokens legitimately trade at
// wide spreads, so only a gross divergence — the shape of an
// inflated quote — trips it. Even then the swap is NOT blocked: the
// user decides, with both values in front of them.
export const QUOTE_VALUE_WARNING_DEVIATION = 0.25

export interface QuoteValueComparison {
  // (inputValue - outputValue) / inputValue; negative when the quote
  // is BETTER than the reference prices imply.
  deviation: number
  inputValueUsd: number
  outputValueUsd: number
  warns: boolean
}

export function compareQuoteToReferencePrices(args: {
  inAmount: string
  inputDecimals: number
  inputPriceUsd?: number
  outAmount: string
  outputDecimals: number
  outputPriceUsd?: number
}): QuoteValueComparison | undefined {
  const { inputPriceUsd, outputPriceUsd } = args
  if (
    inputPriceUsd === undefined ||
    outputPriceUsd === undefined ||
    !Number.isFinite(inputPriceUsd) ||
    !Number.isFinite(outputPriceUsd) ||
    inputPriceUsd <= 0 ||
    outputPriceUsd <= 0
  ) {
    return undefined
  }
  const inBaseUnits = Number(args.inAmount)
  const outBaseUnits = Number(args.outAmount)
  if (!Number.isFinite(inBaseUnits) || !Number.isFinite(outBaseUnits)) {
    return undefined
  }
  const inputValueUsd = (inBaseUnits / 10 ** args.inputDecimals) * inputPriceUsd
  const outputValueUsd = (outBaseUnits / 10 ** args.outputDecimals) * outputPriceUsd
  if (!(inputValueUsd > 0)) {
    return undefined
  }
  const deviation = (inputValueUsd - outputValueUsd) / inputValueUsd
  return {
    deviation,
    inputValueUsd,
    outputValueUsd,
    warns: deviation > QUOTE_VALUE_WARNING_DEVIATION,
  }
}
