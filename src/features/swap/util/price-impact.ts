// Price impact unit conversion (v1.3.7, finding N23).
//
// Jupiter's priceImpactPct is a FRACTION, not a percent — proven
// against a live lite-api.jup.ag quote whose priceImpactPct
// (0.7010568) equals exactly the rate drop implied by that same
// response's inAmount and outAmount: a 70.1% impact. The swap screen
// used the raw fraction as if it were already a percent, so a 70.1%
// impact printed as "0.701%" and the "High price impact" warning —
// thresholded at > 3 against the fraction — could only fire above a
// 300% impact: dead code, and the row was hard-colored in the success
// mint, so a severe impact rendered as a success. Deterministic, no
// hostile server required.
//
// priceImpactPercent is the single conversion point: fraction in,
// percent out (×100). Anything that is not a finite number — a
// missing field, a non-numeric string, NaN — comes back undefined
// ("unknown"), never a printed "NaN%".
export const HIGH_PRICE_IMPACT_PERCENT = 3

export function priceImpactPercent(priceImpactPct: unknown): number | undefined {
  // An empty string is not zero impact — Number('') is 0, which would
  // print a reassuring "0.000%" for a value that is simply absent.
  const raw =
    typeof priceImpactPct === 'string'
      ? priceImpactPct.trim() === ''
        ? undefined
        : Number(priceImpactPct)
      : priceImpactPct
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return undefined
  }
  return raw * 100
}

export function isHighPriceImpact(percent: number | undefined): boolean {
  return percent !== undefined && percent > HIGH_PRICE_IMPACT_PERCENT
}
