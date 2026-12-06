// Cluster-scoped React Query keys and the cluster-change
// invalidation pass (finding N11).
//
// Every query whose result is read from the active cluster's RPC
// must carry the cluster in its key, following the pattern the
// balance / token-account / signature hooks already used:
// [head, cluster.id, cluster.url, ...subject]. Two mint-scoped hooks
// broke that pattern — ['mint-checks', mint] and
// ['mint-decimals', mint] with a 300-second staleTime — so for up to
// five minutes after switching clusters the token checker's safety
// verdict (mint authority, freeze authority, top holder) and the
// decimals used to parse amounts for deep-linked mints could still
// describe the PREVIOUS cluster. The verdict panel is a buy /
// don't-buy input, so stale cross-cluster data there is a
// correctness bug, not a cosmetic one.
//
// The key builders below are the single source for the two mint
// keys. The invalidation helper is the second layer: when the
// active cluster changes, every cluster-scoped head is invalidated
// so even a future key that forgets the cluster segment cannot keep
// serving the old cluster's data to an active observer.
import type { SolanaCluster } from '@wallet-ui/react-native-kit'

type ClusterKeyPart = Pick<SolanaCluster, 'id' | 'url'>

export function mintChecksQueryKey(cluster: ClusterKeyPart, mint: string | undefined) {
  return ['mint-checks', cluster.id, cluster.url, mint] as const
}

export function mintDecimalsQueryKey(cluster: ClusterKeyPart, mint: string | undefined) {
  return ['mint-decimals', cluster.id, cluster.url, mint] as const
}

// Heads of every query family whose data comes from the active
// cluster's RPC. Deliberately NOT here: the CoinGecko families
// (keyed by base URL, data from the CoinGecko API), the Jupiter
// quote (data from Jupiter's API), and the SKR domain / Seeker
// Genesis checks (they read through a fixed mainnet RPC by design).
export const CLUSTER_SCOPED_QUERY_HEADS = [
  'get-balance',
  'get-token-accounts',
  'get-transaction-signatures',
  'mint-checks',
  'mint-decimals',
] as const

export interface QueryInvalidator {
  invalidateQueries(options: { queryKey: readonly string[] }): unknown
}

export function invalidateClusterScopedQueries(client: QueryInvalidator) {
  for (const head of CLUSTER_SCOPED_QUERY_HEADS) {
    client.invalidateQueries({ queryKey: [head] })
  }
}
