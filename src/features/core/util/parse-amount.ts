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
// - A single comma with one or two digits after it is a decimal comma:
//   "1,5" reads as 1.5, "0,25" as 0.25.
// - A single comma with three or more digits after it is read as a
//   decimal comma ONLY when the whole part is zero (leading zeros are
//   normalized away first): "0,500" reads as 0.5 and "0,125" as 0.125,
//   because nobody writes "zero thousand one hundred twenty-five".
//   With any other whole part it is the thousands-grouped or otherwise
//   ambiguous form ("1,000", "10,000", "12,345", "1,5000", "1000,500"):
//   REFUSED as invalid instead of guessed either way (Accio re-review
//   of v1.3.7: the first draft of this rule also refused the zero-whole
//   cases above, which are NOT ambiguous — that was a regression for
//   tokens with three or more decimals, xStocks among them).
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
    const [rawWholePart, fractionPart = ''] = trimmed.split(',')
    if (!/^\d*$/.test(rawWholePart) || !/^\d*$/.test(fractionPart)) {
      return undefined
    }
    // Leading zeros carry no meaning: "00,500" is judged by the same
    // rule as "0,500", so normalize the whole part before deciding.
    const wholePart = rawWholePart.replace(/^0+(?=\d)/, '')
    if (fractionPart.length >= 3 && wholePart !== '' && wholePart !== '0') {
      return undefined
    }
    normalized = `${wholePart}.${fractionPart}`
  }
  if (!/^\d*(\.\d*)?$/.test(normalized) || normalized === '.') {
    return undefined
  }
  return normalized
}

// Formats base units for the confirmation areas on Send and Swap in
// the id-ID locale: thousands grouped with dots, decimals after a
// comma, always at least two fraction digits (1000 shows as "1.000,00"
// and 1 as "1,00"). The point of the line is that the user sees the
// parsed MAGNITUDE, not the raw string they typed: an Indonesian user
// who typed "1.000" meaning one thousand sees "1,00" and can catch the
// mismatch before signing (confirmation-layer mitigation, Accio
// re-review of v1.3.7 — the parser itself deliberately keeps reading a
// dot as the decimal separator, so "1.500" stays 1.5).
export function formatBaseUnitsIdId(baseUnits: bigint, decimals: number): string {
  const negative = baseUnits < 0n
  const digits = (negative ? -baseUnits : baseUnits).toString().padStart(decimals + 1, '0')
  const whole = decimals > 0 ? digits.slice(0, digits.length - decimals) : digits
  let fraction = decimals > 0 ? digits.slice(digits.length - decimals) : ''
  fraction = fraction.replace(/0+$/, '')
  if (fraction.length < 2) {
    fraction = fraction.padEnd(2, '0')
  }
  const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${negative ? '-' : ''}${groupedWhole},${fraction}`
}

// Detects the one raw-input shape whose magnitude flips between the
// two separator conventions: a single dot followed by exactly three
// digits and nothing else ("1.000", "1.500", "12.345"). Under the
// app's canonical dot-decimal reading "1.000" executes as 1, while an
// Indonesian reader may have meant one thousand. Returns the amount
// the user may have meant, as plain digits without any separator
// ("1000"), or undefined when the input does not match the risky
// shape. The screens show a non-blocking warning built from this; the
// parse itself is NOT changed.
export function thousandsSeparatorRisk(text: string): string | undefined {
  const match = text.trim().match(/^(\d{1,3})\.(\d{3})$/)
  if (!match) {
    return undefined
  }
  return `${match[1]}${match[2]}`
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
