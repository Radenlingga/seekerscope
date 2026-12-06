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
//      asset and is rendered with unknown-token treatment.
//
// The swap quote path keys off mints only; this resolution feeds
// every surface that renders a name or symbol for the token, so what
// the user reads is always the asset the quote is actually about.

export interface ResolvedTokenIdentity {
  known: boolean
  name: string
  symbol: string
}

export function shortMintLabel(mint: string): string {
  return mint.length > 8 ? `${mint.slice(0, 4)}...${mint.slice(-4)}` : mint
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
