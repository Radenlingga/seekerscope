import { address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { mintChecksQueryKey } from '@/features/cluster/data-access/cluster-query-keys'
import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'

export interface MintChecks {
  freezeAuthorityDisabled?: boolean
  mintAuthorityDisabled?: boolean
  topHolderPct?: number
}

// On-chain safety checks for the token checker, read straight from the
// mint account on the current cluster: whether the mint and freeze
// authorities are revoked, and how much of the supply the largest holder
// controls. This is the data behind the demo result card's check list.
export function useMintChecks(client: SolanaClient, mint: string | undefined) {
  const { cluster } = useAppCluster()

  return useQuery({
    enabled: Boolean(mint),
    queryFn: async (): Promise<MintChecks> => {
      const response = await client.rpc
        .getAccountInfo(address(mint as string), { encoding: 'jsonParsed' })
        .send()
      const info = (
        response as unknown as {
          value?: {
            data?: {
              parsed?: {
                info?: {
                  freezeAuthority?: string | null
                  mintAuthority?: string | null
                  supply?: string
                }
              }
            }
          }
        }
      ).value?.data?.parsed?.info
      if (!info) {
        throw new Error('That address is not a token mint on this cluster.')
      }
      const checks: MintChecks = {
        freezeAuthorityDisabled: !info.freezeAuthority,
        mintAuthorityDisabled: !info.mintAuthority,
      }
      const supply = Number(info.supply ?? 0)
      if (supply > 0) {
        try {
          const largest = await client.rpc.getTokenLargestAccounts(address(mint as string)).send()
          const first = (largest as unknown as { value?: { amount?: string }[] }).value?.[0]
          if (first?.amount) {
            checks.topHolderPct = (Number(first.amount) / supply) * 100
          }
        } catch {
          // Largest-account read is best effort; the authority rows stand.
        }
      }
      return checks
    },
    // The key carries the cluster (finding N11): these checks are
    // read from the active cluster's RPC, so a verdict earned on one
    // cluster must never be served on another.
    queryKey: mintChecksQueryKey(cluster, mint),
    staleTime: 300_000,
  })
}
