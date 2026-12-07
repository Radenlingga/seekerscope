import { fetchJsonWithTimeout } from '@/features/markets/data-access/coingecko-client'

export interface SwapToken {
  decimals: number
  mint: string
  name: string
  symbol: string
}

export const SOL_TOKEN: SwapToken = {
  decimals: 9,
  mint: 'So11111111111111111111111111111111111111112',
  name: 'Solana',
  symbol: 'SOL',
}

export const SWAP_TOKENS: SwapToken[] = [
  SOL_TOKEN,
  {
    decimals: 6,
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    name: 'USD Coin',
    symbol: 'USDC',
  },
  {
    decimals: 6,
    mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    name: 'Tether USD',
    symbol: 'USDT',
  },
  {
    decimals: 6,
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    name: 'Jupiter',
    symbol: 'JUP',
  },
  {
    decimals: 5,
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    name: 'Bonk',
    symbol: 'BONK',
  },
  {
    decimals: 6,
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    name: 'dogwifhat',
    symbol: 'WIF',
  },
]

export interface JupiterQuote {
  contextSlot?: number
  inAmount: string
  inputMint: string
  otherAmountThreshold: string
  outAmount: string
  outputMint: string
  priceImpactPct: string
  routePlan: { swapInfo: { label?: string } }[]
  slippageBps: number
}

const JUPITER_SWAP_API = 'https://lite-api.jup.ag/swap/v1'

export async function fetchJupiterQuote(params: {
  amount: string
  inputMint: string
  outputMint: string
  slippageBps: number
}): Promise<JupiterQuote> {
  const query = new URLSearchParams({
    amount: params.amount,
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    slippageBps: String(params.slippageBps),
  })
  // fetchJsonWithTimeout, not the raw-response wrapper: the timeout
  // covers reading the body too (finding N16) — a stalled quote body
  // used to leave the swap screen on "fetching quote" forever.
  const response = await fetchJsonWithTimeout(`${JUPITER_SWAP_API}/quote?${query.toString()}`)
  if (!response.ok) {
    throw new Error(`Swap quote failed with HTTP ${response.status}. The pair may have no route.`)
  }
  return assertJupiterQuoteShape(response.data)
}

// Minimal shape guard for the quote response (v1.3.7, finding N23
// rider): the payload used to be cast straight to JupiterQuote with
// no validation, so a malformed body surfaced later as a throw in
// the middle of rendering or inside a BigInt conversion at swap
// time. The fields the flow actually depends on — the three amount
// fields as integer strings, routePlan as an array — are checked
// here, and a bad shape fails through the quote's normal error path
// (the hook's error state, the panel's "no route" alert) instead.
// The amount check covers otherAmountThreshold and the numeric
// content of all three fields since v1.3.8 (finding N61): the
// guard's first version only asked that inAmount and outAmount be
// strings, so a quote with the threshold missing, or any amount
// spelled "not-a-number", passed the guard and then threw inside
// the render path's unguarded BigInt conversions — with no error
// boundary in the app, the whole swap screen went down instead of
// showing the quote error state.
const INTEGER_STRING = /^\d+$/

function isAmountString(value: unknown): value is string {
  return typeof value === 'string' && INTEGER_STRING.test(value)
}

export function assertJupiterQuoteShape(data: unknown): JupiterQuote {
  const record = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {}
  if (
    !isAmountString(record.inAmount) ||
    !isAmountString(record.outAmount) ||
    !isAmountString(record.otherAmountThreshold) ||
    !Array.isArray(record.routePlan)
  ) {
    throw new Error('The swap service returned a malformed quote. Request a fresh quote and try again.')
  }
  // The route plan's elements are checked against the declared
  // type too (finding N59): each step must be an object carrying a
  // swapInfo object, and a label, when present, must be a string.
  // Labels no longer reach the screen at all — the Route row shows
  // only the pair the user picked — but the cast above promised
  // this shape to every consumer, and a non-string label rendering
  // as [object Object] is how the lie used to surface.
  const routePlanValid = record.routePlan.every((step) => {
    if (typeof step !== 'object' || step === null) {
      return false
    }
    const swapInfo = (step as Record<string, unknown>).swapInfo
    if (typeof swapInfo !== 'object' || swapInfo === null) {
      return false
    }
    const label = (swapInfo as Record<string, unknown>).label
    return label === undefined || typeof label === 'string'
  })
  if (!routePlanValid) {
    throw new Error('The swap service returned a malformed quote. Request a fresh quote and try again.')
  }
  return data as JupiterQuote
}

export async function fetchJupiterSwapTransaction(params: {
  quote: JupiterQuote
  userPublicKey: string
}): Promise<string> {
  const response = await fetchJsonWithTimeout(
    `${JUPITER_SWAP_API}/swap`,
    {
      body: JSON.stringify({
        dynamicComputeUnitLimit: true,
        quoteResponse: params.quote,
        userPublicKey: params.userPublicKey,
        wrapAndUnwrapSol: true,
      }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    },
    15_000,
  )
  if (!response.ok) {
    throw new Error(`Swap build failed with HTTP ${response.status}. Request a fresh quote and try again.`)
  }
  const data = response.data as { swapTransaction?: string }
  if (!data.swapTransaction) {
    throw new Error('The swap service did not return a transaction.')
  }
  return data.swapTransaction
}
