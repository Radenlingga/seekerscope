// The single amount-input parser shared by Send and Swap.
//
// Before v1.3.7 each screen parsed amounts on its own with
// `text.replace(',', '.')`, which replaces only the FIRST comma, so a
// thousands-grouped amount like "1,000" was silently read as 1 — a
// 1000x under-read on the money path (Accio review of v1.3.6, finding
// B1). This parser replaces both copies and follows a refuse-don't-guess
// policy for ambiguous input:
//
// - A dot is the canonical decimal separator: "1.5" reads as 1.5.
// - A single comma followed by anything other than exactly three digits
//   is a decimal comma: "1,5" reads as 1.5, "0,25" as 0.25.
// - A single comma followed by exactly three digits, with a one-to-
//   three digit whole part, is the thousands-grouped form ("1,000",
//   "10,000"): REFUSED as invalid instead of guessed either way.
// - More than one comma ("1,000,000") is REFUSED for the same reason.
// - A comma and a dot in the same input ("1.000,5") is REFUSED: the two
//   separator conventions cannot be told apart safely.
//
// Returns the amount normalized to a dot-decimal string, or undefined
// when the input is empty, malformed, or ambiguous.
export function normalizeAmountInput(text: string): string | undefined {
  const trimmed = text.trim()
  if (trimmed === '') {
    return undefined
  }
  const commaCount = trimmed.split(',').length - 1
  if (commaCount > 1) {
    return undefined
  }
  let normalized = trimmed
  if (commaCount === 1) {
    if (trimmed.includes('.')) {
      return undefined
    }
    const [wholePart, fractionPart = ''] = trimmed.split(',')
    const isThousandsForm =
      /^\d{1,3}$/.test(wholePart) && /^\d{3}$/.test(fractionPart)
    if (isThousandsForm) {
      return undefined
    }
    normalized = `${wholePart}.${fractionPart}`
  }
  if (!/^\d*(\.\d*)?$/.test(normalized) || normalized === '.') {
    return undefined
  }
  return normalized
}

// Parses a user-typed amount into base units for a token with the given
// decimals, using normalizeAmountInput. Returns the base units as a
// decimal string, or undefined when the input is invalid or rounds to
// zero.
export function parseAmountInputToBaseUnits(text: string, decimals: number): string | undefined {
  const normalized = normalizeAmountInput(text)
  if (normalized === undefined) {
    return undefined
  }
  const [wholePart, fractionPart = ''] = normalized.split('.')
  if (fractionPart.length > decimals) {
    return undefined
  }
  const paddedFraction = fractionPart.padEnd(decimals, '0')
  const combined = `${wholePart === '' ? '0' : wholePart}${paddedFraction}`.replace(/^0+(?=\d)/, '')
  if (combined === '' || combined === '0') {
    return undefined
  }
  return combined
}
