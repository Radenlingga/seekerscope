import { address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { mintDecimalsQueryKey } from '@/features/cluster/data-access/cluster-query-keys'
import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'

export function useMintDecimals(client: SolanaClient, mint: string | undefined) {
  const { cluster } = useAppCluster()

  return useQuery({
    enabled: Boolean(mint),
    queryFn: async () => {
      const response = await client.rpc
        .getAccountInfo(address(mint as string), { encoding: 'jsonParsed' })
        .send()
      const data = (
        response as unknown as {
          value?: { data?: { parsed?: { info?: { decimals?: unknown } } } }
        }
      ).value?.data
      const decimals = data?.parsed?.info?.decimals
      if (typeof decimals !== 'number') {
        throw new Error('That address is not a token mint on this cluster.')
      }
      return decimals
    },
    // The key carries the cluster (finding N11): decimals feed the
    // amount parser for deep-linked mints, so they must come from
    // the active cluster, never from a previous cluster's cache.
    queryKey: mintDecimalsQueryKey(cluster, mint),
    staleTime: 300_000,
  })
}
