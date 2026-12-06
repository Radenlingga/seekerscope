// Status mapping for the token check card's check rows (finding
// N15). Before v1.3.7 the row component took an optional boolean and
// rendered green for anything that was not explicitly false, so the
// two rows that never passed the boolean — top holder and liquidity —
// showed a green checkmark next to ANY verdict, including "Almost no
// liquidity" and a 97.3% top holder. A row now carries an explicit
// three-level status and every caller must compute one; there is no
// default. The mappings live here, pure, so the offline checks can
// pin them and the wiring that feeds them.

// 'ok' renders the green checkmark, 'warn' an amber alert, 'bad' a
// red alert. A row may only be green when its status was computed
// from the underlying value and came out 'ok'.
export type TokenCheckStatus = 'ok' | 'warn' | 'bad'

// A mint or freeze authority that is still enabled lets its holder
// mint more supply or freeze holder accounts at will — that is the
// bad case, not a warning. Disabled is the only green.
export function authorityCheckStatus(disabled: boolean): TokenCheckStatus {
  return disabled ? 'ok' : 'bad'
}

// Top holder concentration, as the largest token account's share of
// the supply (see use-mint-checks). Thresholds: below 25% no single
// holder can dominate the market on their own — ok. From 25% to 50%
// one holder is large enough to move the price by selling, but does
// not control the supply — warn. Above 50% a single account holds
// the majority and can drain the market unilaterally — bad.
export function topHolderCheckStatus(topHolderPct: number): TokenCheckStatus {
  if (topHolderPct > 50) {
    return 'bad'
  }
  if (topHolderPct >= 25) {
    return 'warn'
  }
  return 'ok'
}

// The four liquidity tiers of the token check verdict (see
// liquidityVerdict in markets-feature-entry). Deep pools trade close
// to the quoted price — ok. Moderate pools move under larger trades,
// which is a sizing warning, not a danger — warn. Thin pools slip
// even on small trades, and "almost no liquidity" means most orders
// fail or execute at extreme prices — both bad.
export type LiquidityTier = 'deep' | 'moderate' | 'thin' | 'almost-none'

export function liquidityCheckStatus(tier: LiquidityTier): TokenCheckStatus {
  switch (tier) {
    case 'deep':
      return 'ok'
    case 'moderate':
      return 'warn'
    case 'thin':
    case 'almost-none':
      return 'bad'
  }
}
