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
// The rule: when the on-chain decimals of a selected mint are known
// (use-mint-decimals reads them from the mint account) and they
// differ from the decimals the screen would use for that side, the
// swap stops — no quote is requested and nothing is signed — with a
// visible message. The screen never silently substitutes the
// on-chain value for the token's own decimals either: the amount the
// user typed was read against the displayed decimals, so swapping
// the scale mid-flight would change the meaning of their typing
// just as surely. While the on-chain value is still loading there is
// nothing to compare yet and the quote flow proceeds; the execute
// path re-checks at press time with whatever has loaded by then.
//
// Since finding N19 the guard covers BOTH sides of the pair: the
// output side's figures (Estimated received, Minimum received) are
// formatted with the output token's catalog decimals, so a wrong
// output entry would mis-scale what the user reads as arriving by
// the same 10^k class of error — latent while the catalog matches
// the pinned on-chain snapshot, but the guard closes the path
// instead of trusting the table. The user-facing text lives in the
// i18n dictionaries (swap.decimalsMismatchTitle / …Pay / …Receive,
// all 8 languages); the English pay-side text is the exact sentence
// this module used to build by hand.

export function hasDecimalsMismatch(usedDecimals: number, onChainDecimals: number | undefined): boolean {
  return onChainDecimals !== undefined && onChainDecimals !== usedDecimals
}

// The guard's full verdict for one side of the pair (finding N58).
// hasDecimalsMismatch alone fails OPEN: it is only true when a read
// SUCCEEDED and disagreed, so a mint read that errored (data stuck
// at undefined) disabled the guard entirely and silently — no quote
// block, no banner, no press-time refusal, and nothing on screen
// admitting the check was not running. The verdict separates the
// three states the screen must treat differently: a known
// disagreement ('mismatch', the N17 stop), a read that failed
// ('failed' — also a stop, with its own sentence: an absent check
// is not a passed check), and everything else ('ok' — agreement,
// or still loading, which keeps the long-standing behaviour of
// letting the quote flow proceed while the read is in flight).
export type DecimalsGuardStatus = 'failed' | 'mismatch' | 'ok'

export function decimalsGuardStatus(params: {
  isError: boolean
  onChainDecimals: number | undefined
  usedDecimals: number
}): DecimalsGuardStatus {
  if (hasDecimalsMismatch(params.usedDecimals, params.onChainDecimals)) {
    return 'mismatch'
  }
  if (params.isError) {
    return 'failed'
  }
  return 'ok'
}
