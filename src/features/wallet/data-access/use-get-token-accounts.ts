import type { Address } from '@solana/kit'
import { address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { sanitizeDecimals } from '@/features/wallet/util/sanitize-decimals'

const TOKEN_PROGRAM_ID = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
const TOKEN_2022_PROGRAM_ID = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')

export interface TokenHolding {
  mint: string
  amount: number
  decimals: number
}

interface ParsedTokenAccountData {
  parsed?: {
    info?: {
      mint?: string
      tokenAmount?: {
        uiAmount?: number | null
        decimals?: number
      }
    }
  }
}

function parseHoldings(value: unknown): TokenHolding[] {
  const holdings: TokenHolding[] = []
  if (!Array.isArray(value)) {
    return holdings
  }
  for (const entry of value) {
    const data = (entry as { account?: { data?: ParsedTokenAccountData } }).account?.data
    const info = data?.parsed?.info
    const mint = info?.mint
    const uiAmount = info?.tokenAmount?.uiAmount
    const decimals = info?.tokenAmount?.decimals
    if (typeof mint === 'string' && typeof uiAmount === 'number' && uiAmount > 0) {
      holdings.push({ amount: uiAmount, decimals: sanitizeDecimals(decimals), mint })
    }
  }
  return holdings
}

export function useGetTokenAccounts(owner: Address) {
  const { client, cluster } = useAppCluster()

  return useQuery({
    queryFn: async () => {
      const [classic, token2022] = await Promise.all([
        client.rpc.getTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }, { encoding: 'jsonParsed' }).send(),
        client.rpc
          .getTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }, { encoding: 'jsonParsed' })
          .send(),
      ])
      const byMint = new Map<string, TokenHolding>()
      for (const holding of [...parseHoldings(classic.value), ...parseHoldings(token2022.value)]) {
        const existing = byMint.get(holding.mint)
        if (existing) {
          existing.amount += holding.amount
        } else {
          byMint.set(holding.mint, { ...holding })
        }
      }
      return [...byMint.values()].sort((a, b) => b.amount - a.amount)
    },
    queryKey: ['get-token-accounts', cluster.id, cluster.url, owner],
  })
}
