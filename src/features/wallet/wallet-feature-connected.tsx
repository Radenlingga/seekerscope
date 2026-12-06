import Ionicons from '@expo/vector-icons/Ionicons'
import type { Account, useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRouter } from 'expo-router'
import { Image, Pressable, Text, View } from 'react-native'

import seekerLogo from '@/assets/images/seeker-logo.jpg'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { WalletFeatureAccount } from '@/features/wallet/wallet-feature-account'
import { CARD_CLASS, WalletPortfolioTokens, WalletPortfolioTotal } from '@/features/wallet/wallet-feature-portfolio'

function clusterLabel(clusterId: string): string {
  if (clusterId.includes('mainnet')) {
    return 'Mainnet'
  }
  if (clusterId.includes('testnet')) {
    return 'Testnet'
  }
  return 'Devnet'
}

// The original Seeker logo as a plain still image in the header: not a
// button, not tappable, it opens nothing. It replaced the old gradient
// initial tile (and the short-lived profile page) at the user's request.
function SeekerLogoTile() {
  return <Image source={seekerLogo} style={{ borderRadius: 14, height: 40, width: 40 }} />
}

function QuickAction({
  icon,
  iconColor = '#CDA6FF',
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap
  iconColor?: string
  label: string
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      className="min-h-[74px] flex-1 items-center justify-center gap-[7px] rounded-[20px] border border-neutral-200 bg-white px-1 py-[13px] dark:border-[#232329] dark:bg-[#17171D]"
      onPress={onPress}
    >
      <Ionicons color={iconColor} name={icon} size={20} />
      <Text className="text-xs font-bold text-neutral-900 dark:text-white">{label}</Text>
    </Pressable>
  )
}

// Data source card from the demo: a gear tile, the title, and the note
// that prices load through the user's own proxy while the CoinGecko key
// stays on the server. Tapping it opens the CoinGecko settings.
export function DataSourceCard() {  const { t } = useLanguage()
  const router = useRouter()
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/settings/coingecko')}>
      <View className={`${CARD_CLASS} flex-row items-start gap-[13px] p-5`}>
        <View
          className="h-10 w-10 items-center justify-center rounded-[13px]"
          style={{ backgroundColor: 'rgba(153,69,255,0.13)' }}
        >
          <Ionicons color="#CDA6FF" name="settings-outline" size={20} />
        </View>
        <View className="flex-1">
          <Text className="text-[14.5px] font-extrabold text-neutral-900 dark:text-white">{t('wallet.dataSource')}</Text>
          <Text className="mt-0.5 text-xs leading-relaxed text-neutral-500 dark:text-[#A1A1AB]">
            {t('wallet.dataSourceDesc')}
          </Text>
        </View>
      </View>
    </Pressable>
  )
}

// Screen header from the demo, shared by the connected and disconnected
// Wallet layouts: the "Wallet" title, the "Seeker Wallet · Solana
// <cluster>" line, a settings gear, and the still Seeker logo.
export function WalletScreenHeader() {
  const { cluster } = useAppCluster()
  const { t } = useLanguage()
  const router = useRouter()
  return (
    <View className="flex-row items-center justify-between px-0.5">
      <View>
        <Text className="text-[22px] font-extrabold text-neutral-900 dark:text-white">{t('tab.wallet')}</Text>
        <Text className="mt-0.5 text-xs text-neutral-500 dark:text-[#A1A1AB]">
          Seeker Wallet · Solana {clusterLabel(cluster.id)}
        </Text>
      </View>
      <View className="flex-row items-center gap-2">
        <Pressable
          accessibilityLabel={t('tab.settings')}
          accessibilityRole="button"
          className="h-10 w-10 items-center justify-center rounded-[14px] border border-neutral-200 bg-white dark:border-[#232329] dark:bg-[#17171D]"
          onPress={() => router.push('/settings')}
        >
          <Ionicons color="#A1A1AB" name="settings-outline" size={20} />
        </Pressable>
        <SeekerLogoTile />
      </View>
    </View>
  )
}

// Wallet tab in the demo layout: header with gear and avatar, portfolio
// card, connected wallet card, data source card, four action cards, then
// the token list.
export function WalletFeatureConnected({
  account,
  wallet,
}: {
  account: Account
  wallet: ReturnType<typeof useMobileWallet>
}) {
  const { t } = useLanguage()
  const router = useRouter()

  return (
    <View className="gap-4">
      <WalletScreenHeader />

      <WalletPortfolioTotal account={account} />
      <WalletFeatureAccount account={account} disconnect={wallet.disconnect} signMessages={wallet.signMessages} />
      <DataSourceCard />

      <View className="w-full flex-row gap-2.5">
        <QuickAction icon="arrow-up" label={t('wallet.send')} onPress={() => router.push('/send')} />
        <QuickAction icon="arrow-down" label={t('wallet.receive')} onPress={() => router.push('/receive')} />
        <QuickAction
          icon="swap-horizontal"
          iconColor="#14F195"
          label={t('tab.swap')}
          onPress={() => router.push('/swap')}
        />
        <QuickAction icon="stats-chart" label={t('tab.markets')} onPress={() => router.push('/markets')} />
      </View>

      <WalletPortfolioTokens account={account} />
    </View>
  )
}
