export function formatUsd(value: number, maximumFractionDigits = 2): string {
  return value.toLocaleString('en-US', {
    currency: 'USD',
    maximumFractionDigits,
    minimumFractionDigits: value !== 0 && Math.abs(value) < 0.01 ? 4 : 2,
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
