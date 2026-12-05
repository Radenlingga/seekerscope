import { address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'

export function useMintDecimals(client: SolanaClient, mint: string | undefined) {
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
    queryKey: ['mint-decimals', mint],
    staleTime: 300_000,
  })
}
