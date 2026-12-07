import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AppIdentity } from '@wallet-ui/react-native-kit'
import { MobileWalletProvider } from '@wallet-ui/react-native-kit'
import { HeroUINativeProvider } from 'heroui-native/provider'
import { View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import type { PropsWithChildren, ReactNode } from 'react'

import { ClusterProvider, useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { createClusterProps } from '@/features/cluster/data-access/create-cluster-props'
import { ShellUiThemeStatusBar } from '@/features/shell/ui/shell-ui-theme-status-bar'
import { WalletFeedbackWatcher } from '@/features/wallet/ui/wallet-feedback-watcher'

const identity: AppIdentity = { name: 'SeekerScope', uri: 'seekerscope://seekerscope' }
// Bounded retries: a failing request is retried at most twice with a
// growing pause, never endlessly, so a bad connection cannot keep the app
// busy (and the UI stuck) forever.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      retryDelay: (attempt) => Math.min(1_500 * 2 ** attempt, 10_000),
    },
  },
})
const clusterConfig = createClusterProps()

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <HeroUINativeProvider config={{ devInfo: { stylingPrinciples: false } }}>
          <QueryClientProvider client={queryClient}>
            <ClusterProvider store={clusterConfig.store}>
              <AppWalletProviders>{children}</AppWalletProviders>
            </ClusterProvider>
          </QueryClientProvider>
        </HeroUINativeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

function AppWalletProviders({ children }: PropsWithChildren) {
  const { cluster } = useAppCluster()

  return (
    <MobileWalletProvider cluster={cluster} identity={identity}>
      <View className="flex-1 bg-white dark:bg-black">
        {children}
        <WalletFeedbackWatcher />
        <ShellUiThemeStatusBar />
      </View>
    </MobileWalletProvider>
  )
}
