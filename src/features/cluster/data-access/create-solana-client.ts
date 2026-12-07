import { createClient } from '@solana/kit'
import { solanaRpcConnection } from '@solana/kit-plugin-rpc'
import type { SolanaCluster } from '@wallet-ui/react-native-kit'

import { assertCleartextAllowed } from '@/features/core/util/cleartext-guard'

export function createSolanaClient(cluster: SolanaCluster) {
  // Subscription URL policy (v1.3.7, finding N20): the websocket
  // transport captures `globalThis.WebSocket` when its module is
  // evaluated, so the app-layer guard's wrapper cannot be relied on
  // for this path. Validate the URL against the SAME cleartext policy
  // the guard enforces (one shared predicate in cleartext-guard.ts:
  // wss anywhere, ws only to local/private hosts) and refuse before
  // any client — and therefore any subscription — is created.
  if (cluster.urlWs !== undefined) {
    assertCleartextAllowed(cluster.urlWs)
  }
  return createClient().use(
    solanaRpcConnection({
      rpcSubscriptionsUrl: cluster.urlWs,
      rpcUrl: cluster.url,
    }),
  )
}

export type SolanaClient = ReturnType<typeof createSolanaClient>
