export function formatUsd(value: number, maximumFractionDigits = 2): string {
  // Sub-cent values print with 4 fraction digits so a real price under a
  // cent does not collapse to $0.00. The maximum must rise with the
  // minimum: Intl.NumberFormat throws a RangeError when minimum exceeds
  // maximum, and with no error boundary in the app that throw took the
  // whole screen down for an ordinary input (typing 0.0001 SOL on the
  // swap screen values the fiat side at about $0.006). Finding N24.
  const minimumFractionDigits = value !== 0 && Math.abs(value) < 0.01 ? 4 : 2
  return value.toLocaleString('en-US', {
    currency: 'USD',
    maximumFractionDigits: Math.max(maximumFractionDigits, minimumFractionDigits),
    minimumFractionDigits,
    style: 'currency',
  })
}

export function formatCompactUsd(value: number): string {
  if (value >= 1_000_000) {
    return `$${(value / 1_000_000).toFixed(2)}M`
  }
  if (value >= 1_000) {
    return `$${(value / 1_000).toFixed(1)}K`
  }
  return formatUsd(value)
}

export function formatChange(change: number | undefined): string {
  if (change === undefined) {
    return ''
  }
  const sign = change > 0 ? '+' : ''
  return `${sign}${change.toFixed(2)}%`
}

export function formatTokenAmount(amount: number): string {
  if (amount >= 1_000_000) {
    return `${(amount / 1_000_000).toFixed(3)}M`
  }
  if (amount >= 1_000) {
    return `${(amount / 1_000).toFixed(3)}K`
  }
  return amount.toLocaleString('en-US', { maximumFractionDigits: 4 })
}
