import { useStore } from '@nanostores/react'
import { useQueryClient } from '@tanstack/react-query'
import type { SolanaCluster, SolanaClusterId } from '@wallet-ui/react-native-kit'
import type { PropsWithChildren } from 'react'
import { createContext, useContext, useEffect, useMemo, useRef } from 'react'

import type { AppCluster, ClusterStore } from '@/features/cluster/data-access/cluster-store'
import { invalidateClusterScopedQueries } from '@/features/cluster/data-access/cluster-query-keys'
import { createSolanaClient, type SolanaClient } from '@/features/cluster/data-access/create-solana-client'

export interface ClusterContextValue {
  client: SolanaClient
  cluster: SolanaCluster
  clusters: AppCluster[]
  resetClusters(): void
  setCluster(cluster: SolanaClusterId): void
  updateClusterUrl(cluster: SolanaClusterId, url: string): boolean
}

export interface ClusterProviderProps {
  store: ClusterStore
}

const ClusterContext = createContext<ClusterContextValue | undefined>(undefined)

export function ClusterProvider({ children, store }: PropsWithChildren<ClusterProviderProps>) {
  const cluster = useStore(store.$cluster)
  const clusters = useStore(store.$clusters)
  const client = useMemo(() => createSolanaClient(cluster), [cluster])
  const queryClient = useQueryClient()

  // Second layer for finding N11: cluster-scoped keys already carry
  // the cluster, but when the active cluster changes (switch, or the
  // active cluster's RPC URL edited) every cluster-scoped query
  // family is invalidated as well, so no active observer can keep
  // showing the previous cluster's data — including through any
  // future key that forgets the cluster segment. The first mount is
  // not a change and invalidates nothing.
  const previousClusterRef = useRef<{ id: string; url: string } | undefined>(undefined)
  useEffect(() => {
    const previous = previousClusterRef.current
    previousClusterRef.current = { id: cluster.id, url: cluster.url }
    if (previous && (previous.id !== cluster.id || previous.url !== cluster.url)) {
      invalidateClusterScopedQueries(queryClient)
    }
  }, [cluster.id, cluster.url, queryClient])

  const value = useMemo(
    () => ({
      client,
      cluster,
      clusters,
      resetClusters: store.resetClusters,
      setCluster: store.setCluster,
      updateClusterUrl: store.updateClusterUrl,
    }),
    [client, cluster, clusters, store.resetClusters, store.setCluster, store.updateClusterUrl],
  )

  return <ClusterContext.Provider value={value}>{children}</ClusterContext.Provider>
}

export function useAppCluster() {
  const context = useContext(ClusterContext)
  if (!context) {
    throw new Error('useAppCluster must be used within AppClusterProvider')
  }
  return context
}
