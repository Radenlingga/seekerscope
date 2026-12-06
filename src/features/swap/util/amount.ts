import { parseAmountInputToBaseUnits } from '@/features/core/util/parse-amount'

// Swap amount parsing delegates to the one shared parser in
// features/core/util/parse-amount (also used by Send), so the two money
// paths can never drift apart again. See that file for the
// refuse-don't-guess policy on comma input (v1.3.7, finding B1).
export function parseAmountToBaseUnits(text: string, decimals: number): string | undefined {
  return parseAmountInputToBaseUnits(text, decimals)
}

export function formatBaseUnits(amount: string, decimals: number, maximumFractionDigits = 6): string {
  const negative = amount.startsWith('-')
  const digits = (negative ? amount.slice(1) : amount).padStart(decimals + 1, '0')
  const whole = digits.slice(0, digits.length - decimals) || '0'
  let fraction = decimals > 0 ? digits.slice(digits.length - decimals) : ''
  fraction = fraction.slice(0, maximumFractionDigits).replace(/0+$/, '')
  const wholeFormatted = BigInt(whole).toLocaleString('en-US')
  return `${negative ? '-' : ''}${wholeFormatted}${fraction ? `.${fraction}` : ''}`
}
