import Ionicons from '@expo/vector-icons/Ionicons'
import type { Account, useMobileWallet } from '@wallet-ui/react-native-kit'
import { Link, useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { WalletFeatureAccount } from '@/features/wallet/wallet-feature-account'
import { WalletPortfolioTokens, WalletPortfolioTotal } from '@/features/wallet/wallet-feature-portfolio'

function clusterLabel(clusterId: string): string {
  if (clusterId.includes('mainnet')) {
    return 'Mainnet'
  }
  if (clusterId.includes('testnet')) {
    return 'Testnet'
  }
  return 'Devnet'
}

function QuickAction({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap
  label: string
  onPress: () => void
}) {
  return (
    <Pressable accessibilityRole="button" className="items-center gap-1.5" onPress={onPress}>
      <View className="items-center justify-center rounded-full bg-neutral-200 p-3.5 dark:bg-[#1A1A22]">
        <Ionicons color="#9945FF" name={icon} size={20} />
      </View>
      <Text className="text-xs text-neutral-500 dark:text-neutral-400">{label}</Text>
    </Pressable>
  )
}

// Wallet tab in the demo layout: title, big total, connected wallet card,
// quick actions, then the token list.
export function WalletFeatureConnected({
  account,
  wallet,
}: {
  account: Account
  wallet: ReturnType<typeof useMobileWallet>
}) {
  const { cluster } = useAppCluster()
  const { t } = useLanguage()
  const router = useRouter()

  return (
    <View className="gap-6">
      <View className="px-1">
        <Text className="text-3xl font-bold text-neutral-900 dark:text-white">{t('tab.wallet')}</Text>
        <Text className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Seeker Wallet · {clusterLabel(cluster.id)}
        </Text>
      </View>

      <WalletPortfolioTotal account={account} />
      <WalletFeatureAccount account={account} disconnect={wallet.disconnect} />

      <View className="w-full flex-row justify-between px-4">
        <QuickAction icon="swap-horizontal" label={t('tab.swap')} onPress={() => router.push('/swap')} />
        <QuickAction icon="pulse" label={t('tab.markets')} onPress={() => router.push('/markets')} />
        <QuickAction icon="create-outline" label={t('tab.tools')} onPress={() => router.push('/tools')} />
        <Link asChild href="./activity">
          <Pressable accessibilityRole="button" className="items-center gap-1.5">
            <View className="items-center justify-center rounded-full bg-neutral-200 p-3.5 dark:bg-[#1A1A22]">
              <Ionicons color="#9945FF" name="time-outline" size={20} />
            </View>
            <Text className="text-xs text-neutral-500 dark:text-neutral-400">{t('tab.activity')}</Text>
          </Pressable>
        </Link>
      </View>

      <WalletPortfolioTokens account={account} />
    </View>
  )
}
