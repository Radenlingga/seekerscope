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
// - the token pair is the pair the user selected on the swap screen
//   (finding N13) — the quote is only accepted if it quotes exactly
//   those mints. Anchoring the amount alone left the pair measured
//   against the response itself: a quote for a different pair with
//   the same decimals (USDT instead of USDC, both 6) matched the
//   typed inAmount and passed both layers, while the screen kept
//   showing the symbols of the user's own selection;
// - the minimum acceptable output is derived from the outAmount the
//   user is shown and the slippage the USER picked, and the server's
//   otherAmountThreshold only ever binds when it is STRICTER than
//   that user-side bound, never looser.
//
// buildSwapExpectation throws on an input-amount or token-pair
// mismatch, and executeJupiterSwap calls it BEFORE the swap
// transaction is even fetched, so a quote that disagrees with the
// user's typing or selection cancels the swap before any
// server-built transaction exists to measure.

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

// The minimum output the verification actually enforces for a quote:
// whichever bound is stricter — the user's own bound derived above,
// or the server's otherAmountThreshold when the route's threshold is
// higher. The server's number is computed from the same response as
// everything else, so it can only ever tighten the user's bound,
// never loosen it. buildSwapExpectation stores exactly this value in
// the expectation, and the confirmation panel prints it as
// "Minimum received" — the row used to print the raw server
// threshold, which understated the enforced minimum whenever the
// user's bound was the stricter one (Accio display-honesty note).
export function enforcedMinimumOut(quote: JupiterQuote, slippageBps: number): bigint {
  const userMinimumOut = deriveUserMinimumOut(BigInt(quote.outAmount), slippageBps)
  const serverThreshold = BigInt(quote.otherAmountThreshold)
  return serverThreshold > userMinimumOut ? serverThreshold : userMinimumOut
}

export function buildSwapExpectation(params: {
  expectedInAmount: bigint
  // The mints of the tokens the user selected on the swap screen
  // (finding N13) — the authoritative pair for the expectation, the
  // same role expectedInAmount plays for the amount.
  expectedInputMint: string
  expectedOutputMint: string
  quote: JupiterQuote
  slippageBps: number
  userAddress: string
}): SwapExpectation {
  const { expectedInAmount, expectedInputMint, expectedOutputMint, quote, slippageBps, userAddress } = params
  if (BigInt(quote.inAmount) !== expectedInAmount) {
    throw new Error(
      'Swap cancelled before signing: the swap service quoted a different input amount than the amount you entered, so nothing was signed.',
    )
  }
  if (quote.inputMint !== expectedInputMint) {
    throw new Error(
      'Swap cancelled before signing: the swap service quoted a different input token than the one you selected, so nothing was signed.',
    )
  }
  if (quote.outputMint !== expectedOutputMint) {
    throw new Error(
      'Swap cancelled before signing: the swap service quoted a different output token than the one you selected, so nothing was signed.',
    )
  }
  return {
    inAmount: expectedInAmount,
    // The anchored pair is the user's selection; the checks above
    // have already proven the quote names the same mints.
    inputMint: expectedInputMint,
    // The binding minimum, from the one derivation the panel also
    // prints (see enforcedMinimumOut above).
    otherAmountThreshold: enforcedMinimumOut(quote, slippageBps),
    outputMint: expectedOutputMint,
    userAddress,
  }
}
