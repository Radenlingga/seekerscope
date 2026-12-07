import { TOKEN_CATALOG } from '@/features/catalog/token-catalog'
import { SWAP_TOKENS } from '@/features/swap/data-access/jupiter-client'

// Display identity for a mint that arrives from outside the app's own
// pickers — above all from a deep link (seekerscope://swap?mint=...).
//
// The URL is attacker-controlled, so a label that travels with it is
// never trusted: a link can pair any foreign mint with symbol=USDC,
// and the pre-fix code rendered "USDC" for an asset that is not USDC.
// The amount was never the problem there — the asset's identity was.
// The display identity is therefore resolved here, from sources the
// app itself stands behind, in this order:
//
//   1. the quick swap token list, then the shared catalog (curated,
//      CoinGecko-verified identities);
//   2. on-chain token metadata — the project has no metadata reader,
//      so this step does not exist yet;
//   3. a neutral label built from the mint address itself (first 4
//      and last 4 characters), which cannot impersonate another
//      asset and is rendered with unknown-token treatment. The
//      label is only built from a string that is actually
//      mint-shaped — base58, 32–44 characters; anything else gets
//      a fixed label that echoes nothing of the input (finding S2).
//
// The swap quote path keys off mints only; this resolution feeds
// every surface that renders a name or symbol for the token, so what
// the user reads is always the asset the quote is actually about.

export interface ResolvedTokenIdentity {
  known: boolean
  name: string
  symbol: string
}

// A Solana address in base58 runs 32–44 characters from the
// base58 alphabet (which excludes 0, O, I and l). The neutral
// label is only ever built from a string of that shape (finding
// S2): the old builder echoed a short input verbatim and sliced
// anything longer, so resolveTokenIdentity('USDC') returned the
// symbol 'USDC' and a path string came back as a mangled slice of
// itself — attacker text wearing the neutral label's clothes.
// Today's caller waits for on-chain decimals before applying a
// linked mint, so nothing could spend the echo yet, but this
// function exists for display and the next caller might not
// validate; the shape check lives here, in the builder, so no
// caller has to remember it.
const MINT_SHAPE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

// The fixed label for an input that is not mint-shaped at all. It
// echoes nothing of the input, so no attacker string can ride it
// onto a screen.
export const UNKNOWN_TOKEN_LABEL = 'Unknown'

export function shortMintLabel(mint: string): string {
  if (!MINT_SHAPE.test(mint)) {
    return UNKNOWN_TOKEN_LABEL
  }
  return `${mint.slice(0, 4)}...${mint.slice(-4)}`
}

export function resolveTokenIdentity(mint: string): ResolvedTokenIdentity {
  const quick = SWAP_TOKENS.find((token) => token.mint === mint)
  if (quick) {
    return { known: true, name: quick.name, symbol: quick.symbol }
  }
  const entry = TOKEN_CATALOG.find((token) => token.mint === mint)
  if (entry) {
    return { known: true, name: entry.name, symbol: entry.symbol }
  }
  const label = shortMintLabel(mint)
  return { known: false, name: label, symbol: label }
}
