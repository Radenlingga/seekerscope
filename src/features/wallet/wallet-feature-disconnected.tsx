import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'

import { useLanguage } from '@/features/shell/data-access/i18n'
import { DataSourceCard, SettingsEntryRow, WalletScreenHeader } from '@/features/wallet/wallet-feature-connected'
import { CARD_CLASS } from '@/features/wallet/wallet-feature-portfolio'
import { useConnectHandler, WalletUiGradientConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'

function QuickAction({
  icon,
  iconColor = '#8FE3F2',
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
      className="min-h-[74px] flex-1 items-center justify-center gap-[7px] rounded-[20px] border border-neutral-200 bg-white px-1 py-[13px] dark:border-[#212D30] dark:bg-[#101D20]"
      onPress={onPress}
    >
      <Ionicons color={iconColor} name={icon} size={20} />
      <Text className="text-xs font-bold text-neutral-900 dark:text-white">{label}</Text>
    </Pressable>
  )
}

// The wallet card in its disconnected form, shared by every screen that
// needs a wallet: green wallet tile, an invitation, and a reasonably
// sized gradient connect button inside the card next to a short note.
export function WalletConnectCard({
  connect,
  description,
  title,
}: {
  connect: () => Promise<unknown>
  description?: string
  title?: string
}) {
  const { t } = useLanguage()
  return (
    <View className={`${CARD_CLASS} p-5`}>
      <View className="flex-row items-center gap-[13px]">
        <View
          className="h-11 w-11 items-center justify-center rounded-[15px]"
          style={{ backgroundColor: 'rgba(52,227,192,0.12)' }}
        >
          <Ionicons color="#34E3C0" name="wallet" size={22} />
        </View>
        <View className="flex-1">
          <Text className="text-[15px] font-extrabold text-neutral-900 dark:text-white">
            {title ?? t('wallet.connectCardTitle')}
          </Text>
          <Text className="mt-0.5 text-xs leading-relaxed text-neutral-500 dark:text-[#A1A1AB]">
            {description ?? t('wallet.connectCardDesc')}
          </Text>
        </View>
      </View>
      <View className="mt-[15px] flex-row items-center gap-3 border-t border-neutral-100 pt-3.5 dark:border-[#212D30]">
        <WalletUiGradientConnectButton compact connect={connect}>
          {t('swap.connectWallet')}
        </WalletUiGradientConnectButton>
        <Text className="flex-1 text-[11.5px] leading-relaxed text-neutral-500 dark:text-[#A1A1AB]">
          {t('wallet.connectNote')}
        </Text>
      </View>
    </View>
  )
}

// Wallet tab before a wallet is connected, in the same demo layout as the
// connected screen: header, total balance card, wallet card, data source
// card, settings entry row, four action cards, then the token section.
// Nothing is left blank:
// the total card shows its empty state, the wallet card carries the
// invitation and a reasonably sized connect button inside the card, and
// the token card explains that tokens appear after connecting.
export function WalletFeatureDisconnected({ connect }: { connect: () => Promise<unknown> }) {
  const { t } = useLanguage()
  const router = useRouter()
  // The Send/Receive shortcuts start a connect too; route them through
  // the shared handler so they get the same outcome toasts instead of
  // calling connect() bare with no feedback at all.
  const onConnect = useConnectHandler(connect)

  return (
    <View className="gap-4">
      <WalletScreenHeader />

      <View className={`${CARD_CLASS} gap-1 p-5`}>
        <Text className="text-[13px] font-semibold text-neutral-500 dark:text-[#A1A1AB]">
          {t('wallet.totalBalance')}
        </Text>
        <Text className="text-[34px] font-extrabold leading-[40px] text-neutral-900 dark:text-white">—</Text>
        <Text className="text-sm font-semibold text-neutral-500 dark:text-[#A1A1AB]">
          {t('wallet.connectToSeeBalance')}
        </Text>
        <View className="mt-3 flex-row gap-2">
          <View className="min-h-[44px] flex-1 flex-row items-center gap-2 rounded-[14px] bg-neutral-100 px-3 dark:bg-[#16262A]">
            <View className="h-2 w-2 rounded-full bg-[#6D6D77]" />
            <Text className="text-[13px] text-neutral-500 dark:text-[#A1A1AB]">{t('wallet.notConnected')}</Text>
          </View>
        </View>
      </View>

      <WalletConnectCard connect={connect} />

      <DataSourceCard />
      <SettingsEntryRow />

      <View className="w-full flex-row gap-2.5">
        <QuickAction icon="arrow-up" label={t('wallet.send')} onPress={onConnect} />
        <QuickAction icon="arrow-down" label={t('wallet.receive')} onPress={onConnect} />
        <QuickAction
          icon="swap-horizontal"
          iconColor="#34E3C0"
          label={t('tab.swap')}
          onPress={() => router.navigate('/swap')}
        />
        <QuickAction icon="stats-chart" label={t('tab.markets')} onPress={() => router.navigate('/markets')} />
      </View>

      <View className="w-full gap-2.5">
        <Text className="px-0.5 text-base font-extrabold text-neutral-900 dark:text-white">{t('wallet.tokens')}</Text>
        <View className={`${CARD_CLASS} overflow-hidden p-0`}>
          <Text className="px-4 py-3.5 text-sm text-neutral-500 dark:text-[#A1A1AB]">
            {t('wallet.connectToSeeTokens')}
          </Text>
        </View>
        <Text className="px-0.5 text-xs leading-relaxed text-neutral-400 dark:text-[#6D6D77]">
          {t('wallet.footer')}
        </Text>
      </View>
    </View>
  )
}
