export function parseAmountToBaseUnits(text: string, decimals: number): string | undefined {
  const trimmed = text.trim().replace(',', '.')
  if (!/^\d*(\.\d*)?$/.test(trimmed) || trimmed === '' || trimmed === '.') {
    return undefined
  }
  const [wholePart, fractionPart = ''] = trimmed.split('.')
  if (fractionPart.length > decimals) {
    return undefined
  }
  const paddedFraction = fractionPart.padEnd(decimals, '0')
  const combined = `${wholePart === '' ? '0' : wholePart}${paddedFraction}`.replace(/^0+(?=\d)/, '')
  if (combined === '0') {
    return undefined
  }
  return combined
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
