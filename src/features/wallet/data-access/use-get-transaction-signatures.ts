import type { Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { sanitizeSignatureInfos } from '@/features/wallet/util/sanitize-block-time'

export function useGetTransactionSignatures(address: Address) {
  const { client, cluster } = useAppCluster()

  return useQuery({
    queryFn: async () => {
      const entries = await client.rpc
        .getSignaturesForAddress(address, {
          commitment: 'confirmed',
          limit: 25,
        })
        .send()
      // Finding N60: blockTime is sanitized at this boundary (see
      // util/sanitize-block-time) — the Activity screen's date
      // formatters only guard null, and an out-of-range value from
      // the RPC threw inside them and killed the tab.
      return sanitizeSignatureInfos(entries)
    },
    queryKey: ['get-transaction-signatures', cluster.id, cluster.url, address],
  })
}
