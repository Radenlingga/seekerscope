import { address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { mintDecimalsQueryKey } from '@/features/cluster/data-access/cluster-query-keys'
import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { sanitizeDecimals } from '@/features/wallet/util/sanitize-decimals'

export function useMintDecimals(client: SolanaClient, mint: string | undefined) {
  const { cluster } = useAppCluster()

  return useQuery({
    enabled: Boolean(mint),
    queryFn: async () => {
      const response = await client.rpc.getAccountInfo(address(mint as string), { encoding: 'jsonParsed' }).send()
      const data = (
        response as unknown as {
          value?: { data?: { parsed?: { info?: { decimals?: unknown } } } }
        }
      ).value?.data
      const decimals = data?.parsed?.info?.decimals
      if (typeof decimals !== 'number') {
        throw new Error('That address is not a token mint on this cluster.')
      }
      // A number is not enough (finding N63, the N60 family): the
      // RPC is untrusted input, and a wild decimals — 1e9, 2e9,
      // Infinity, 9.5 — passes the typeof test above raw. One of
      // this hook's consumers places the value verbatim into a
      // pending-mint SwapToken (swap-feature-entry: a token
      // arriving from a Markets row or a deep link), whose
      // decimals then feed the swap screen's render conversions —
      // padEnd / padStart lengths in the amount parser and
      // formatters, the fraction digits of the onMax figure — so
      // one hostile mint read crashed the Swap screen on every
      // open, and 9.5 silently parsed the typed amount at scale 9.
      // The N17/N19/N58 guard could not catch it: for that token
      // the screen's decimals and the guard's on-chain reference
      // are this same read, so they always agree. The value is
      // therefore range-checked here, at the read boundary,
      // through the same sanitizeDecimals the token-account parser
      // uses (finding N62): every consumer of this hook — the
      // pending-mint token and both guard references — only ever
      // sees a finite integer in [0, 18], and every real mint
      // value passes through untouched.
      return sanitizeDecimals(decimals)
    },
    // The key carries the cluster (finding N11): decimals feed the
    // amount parser for deep-linked mints, so they must come from
    // the active cluster, never from a previous cluster's cache.
    queryKey: mintDecimalsQueryKey(cluster, mint),
    staleTime: 300_000,
  })
}
