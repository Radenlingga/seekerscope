// On-chain decimals guard for the swap path (v1.3.7, finding N17).
//
// The swap screen parses the typed amount with the decimals carried
// by the selected token object — for picker tokens those come from
// the shared catalog, whose decimals were originally transcribed
// from CoinGecko's detail_platforms. One entry disagreed with the
// mint itself: AMDX carried 18 while the mint account on-chain has
// 8. Parsing with the wrong decimals scales the debit (10^10 in that
// case) while every derived figure — the You pay row, the parsed
// amount the N9/N13 expectation anchors to — is computed with the
// same wrong number, so the whole screen stays self-consistent and
// no downstream check can notice. The anchors verify the swap
// against the screen; this guard verifies the screen against the
// chain.
//
// The rule: when the on-chain decimals of the selected input mint
// are known (use-mint-decimals reads them from the mint account) and
// they differ from the decimals the screen would parse with, the
// swap stops — no quote is requested and nothing is signed — with a
// visible message. The screen never silently substitutes the
// on-chain value for the token's own decimals either: the amount the
// user typed was read against the displayed decimals, so swapping
// the scale mid-flight would change the meaning of their typing
// just as surely. While the on-chain value is still loading there is
// nothing to compare yet and the quote flow proceeds; the execute
// path re-checks at press time with whatever has loaded by then.

export function hasDecimalsMismatch(usedDecimals: number, onChainDecimals: number | undefined): boolean {
  return onChainDecimals !== undefined && onChainDecimals !== usedDecimals
}

export function decimalsMismatchMessage(symbol: string, usedDecimals: number, onChainDecimals: number): string {
  return (
    `Swap stopped: this app carries ${usedDecimals} decimals for ${symbol}, but the mint on-chain has ${onChainDecimals}. ` +
    'With the wrong decimals, the amount taken from your wallet would not match the amount shown, so nothing was quoted or signed.'
  )
}
