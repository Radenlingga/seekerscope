import type { JupiterQuote } from '@/features/swap/data-access/jupiter-client'

// User-anchored swap expectation (v1.3.7, finding N9). The N8
// verification layers originally measured the server-built
// transaction against the quote's OWN numbers — quote.inAmount and
// quote.otherAmountThreshold, both of which come from the same server
// response as the transaction itself. That proved "the transaction
// matches what the server said", not "the transaction matches what
// the user asked for": a response claiming inAmount = the user's
// whole balance and otherAmountThreshold = 0 is perfectly consistent
// with itself and would have sailed through both layers.
//
// This module rebuilds the expectation from the USER's side of the
// screen instead:
// - the input amount is the amount the user typed, parsed on the swap
//   screen (parseAmountToBaseUnits) — the quote is only accepted if
//   it quotes exactly that amount;
// - the minimum acceptable output is derived from the outAmount the
//   user is shown and the slippage the USER picked, and the server's
//   otherAmountThreshold only ever binds when it is STRICTER than
//   that user-side bound, never looser.
//
// buildSwapExpectation throws on an input-amount mismatch, and
// executeJupiterSwap calls it BEFORE the swap transaction is even
// fetched, so a quote that disagrees with the user's typing cancels
// the swap before any server-built transaction exists to measure.

export interface SwapExpectation {
  inAmount: bigint
  inputMint: string
  otherAmountThreshold: bigint
  outputMint: string
  userAddress: string
}

// The least output the user agreed to accept: the displayed outAmount
// reduced by the user's own slippage tolerance, floored (base units
// are integers; rounding the bound down by less than one base unit
// keeps it on the user's side of the displayed figure).
export function deriveUserMinimumOut(outAmount: bigint, slippageBps: number): bigint {
  const bps = Math.min(Math.max(slippageBps, 0), 10_000)
  return (outAmount * BigInt(10_000 - bps)) / 10_000n
}

export function buildSwapExpectation(params: {
  expectedInAmount: bigint
  quote: JupiterQuote
  slippageBps: number
  userAddress: string
}): SwapExpectation {
  const { expectedInAmount, quote, slippageBps, userAddress } = params
  if (BigInt(quote.inAmount) !== expectedInAmount) {
    throw new Error(
      'Swap cancelled before signing: the swap service quoted a different input amount than the amount you entered, so nothing was signed.',
    )
  }
  const userMinimumOut = deriveUserMinimumOut(BigInt(quote.outAmount), slippageBps)
  const serverThreshold = BigInt(quote.otherAmountThreshold)
  return {
    inAmount: expectedInAmount,
    inputMint: quote.inputMint,
    // The binding minimum is whichever bound is stricter. The
    // server's threshold is computed from the same response as
    // everything else, so it can only tighten the user's bound (for
    // example when the route's own threshold is higher), never
    // loosen it.
    otherAmountThreshold: serverThreshold > userMinimumOut ? serverThreshold : userMinimumOut,
    outputMint: quote.outputMint,
    userAddress,
  }
}
