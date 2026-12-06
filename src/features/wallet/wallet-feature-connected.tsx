import Ionicons from '@expo/vector-icons/Ionicons'
import type { Account, useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Clipboard from 'expo-clipboard'
import { useRouter } from 'expo-router'
import { useToast } from 'heroui-native/toast'
import { Pressable, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { WalletFeatureAccount } from '@/features/wallet/wallet-feature-account'
import { CARD_CLASS, WalletPortfolioTokens, WalletPortfolioTotal } from '@/features/wallet/wallet-feature-portfolio'
import { ellipsify } from '@/features/wallet/util/ellipsify'

function clusterLabel(clusterId: string): string {
  if (clusterId.includes('mainnet')) {
    return 'Mainnet'
  }
  if (clusterId.includes('testnet')) {
    return 'Testnet'
  }
  return 'Devnet'
}

// Gradient avatar tile from the demo header: a rounded square filled with
// the Solana gradient and the wallet's initial on top.
function AvatarTile({ label }: { label: string }) {
  return (
    <View className="h-10 w-10 overflow-hidden rounded-[14px]">
      <Svg height="100%" width="100%" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        <Defs>
          <LinearGradient id="avatarGradient" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#9945FF" />
            <Stop offset="1" stopColor="#14F195" />
          </LinearGradient>
        </Defs>
        <Rect fill="url(#avatarGradient)" height="100%" width="100%" x="0" y="0" />
      </Svg>
      <View className="flex-1 items-center justify-center">
        <Text className="text-[15px] font-extrabold text-[#0A0F0C]">{label.slice(0, 1).toUpperCase()}</Text>
      </View>
    </View>
  )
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
// <cluster>" line, a settings gear, and the gradient avatar tile.
export function WalletScreenHeader({ avatarLabel }: { avatarLabel: string }) {
  const { cluster } = useAppCluster()
  const { t } = useLanguage()
  const router = useRouter()
  return (
    <View className="flex-row items-center justify-between px-0.5">
      <View>
        <Text className="text-2xl font-extrabold text-neutral-900 dark:text-white">{t('tab.wallet')}</Text>
        <Text className="mt-0.5 text-[13px] text-neutral-500 dark:text-[#A1A1AB]">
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
        <AvatarTile label={avatarLabel} />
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
  const { toast } = useToast()
  const walletName = account.label ?? 'SeekerScope'

  async function handleReceive() {
    await Clipboard.setStringAsync(String(account.address))
    toast.show({
      description: ellipsify(String(account.address), 8),
      label: t('wallet.copied'),
      placement: 'bottom',
    })
  }

  return (
    <View className="gap-4">
      <WalletScreenHeader avatarLabel={walletName} />

      <WalletPortfolioTotal account={account} />
      <WalletFeatureAccount account={account} disconnect={wallet.disconnect} signMessages={wallet.signMessages} />
      <DataSourceCard />

      <View className="w-full flex-row gap-2.5">
        <QuickAction icon="arrow-up" label={t('wallet.send')} onPress={() => router.push('/tools/wallet-actions')} />
        <QuickAction icon="arrow-down" label={t('wallet.receive')} onPress={() => void handleReceive()} />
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
