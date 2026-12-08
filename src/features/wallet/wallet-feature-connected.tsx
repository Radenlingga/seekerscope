import Ionicons from '@expo/vector-icons/Ionicons'
import type { Account, useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Image, Pressable, Text, View } from 'react-native'

import appIcon from '@/assets/images/icon.png'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { LANGUAGE_OPTIONS, type AppLanguage } from '@/features/shell/data-access/language-store'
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

// The app's own icon as a plain still image in the header: not a
// button, not tappable, it opens nothing. It shows the same asset as
// the launcher icon — the black-to-teal tile with the three white
// chevrons — so the mark in the Wallet header is the mark on the
// home screen (the Seeker "S" it replaced survives only as the Seed
// Vault Wallet row image on the connect gate, where it denotes
// that wallet rather than this app).
function AppIconTile() {
  return <Image source={appIcon} style={{ borderRadius: 14, height: 40, width: 40 }} />
}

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

// Data source card from the demo: a gear tile, the title, and the note
// that prices load through the user's own proxy while the CoinGecko key
// stays on the server. Tapping it opens the CoinGecko settings.
export function DataSourceCard() {
  const { t } = useLanguage()
  const router = useRouter()
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/settings/coingecko')}>
      <View className={`${CARD_CLASS} flex-row items-start gap-[13px] p-5`}>
        <View
          className="h-10 w-10 items-center justify-center rounded-[13px]"
          style={{ backgroundColor: 'rgba(18,181,201,0.13)' }}
        >
          <Ionicons color="#8FE3F2" name="settings-outline" size={20} />
        </View>
        <View className="flex-1">
          <Text className="text-[14.5px] font-extrabold text-neutral-900 dark:text-white">
            {t('wallet.dataSource')}
          </Text>
          <Text className="mt-0.5 text-xs leading-relaxed text-neutral-500 dark:text-[#A1A1AB]">
            {t('wallet.dataSourceDesc')}
          </Text>
        </View>
      </View>
    </Pressable>
  )
}

// Settings entry row (v1.3.7, finding N31): when the Wallet header's
// gear became the language button, the settings and tools routes lost
// their only way in — their tabs are hidden and nothing navigated to
// '/settings' any more. This row sits directly under the data source
// card in both Wallet layouts and restores the door: one tap to the
// settings screen, from which the tools screens hang. The label reuses
// the tab.settings key, which all eight dictionaries already carry.
export function SettingsEntryRow() {
  const { t } = useLanguage()
  const router = useRouter()
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/settings')}>
      <View className={`${CARD_CLASS} flex-row items-center gap-[13px] p-5`}>
        <View
          className="h-10 w-10 items-center justify-center rounded-[13px]"
          style={{ backgroundColor: 'rgba(18,181,201,0.13)' }}
        >
          <Ionicons color="#8FE3F2" name="settings-outline" size={20} />
        </View>
        <Text className="flex-1 text-[14.5px] font-extrabold text-neutral-900 dark:text-white">
          {t('tab.settings')}
        </Text>
        <Ionicons color="#9CA3AF" name="chevron-forward" size={18} />
      </View>
    </Pressable>
  )
}

// Screen header from the demo, shared by the connected and disconnected
// Wallet layouts: the "Wallet" title, the "Seeker Wallet · Solana
// <cluster>" line, a language button, and the still app icon tile. The
// button carries the language icon plus the active language's code, so
// it reads as a language switch rather than a settings gear (user
// finding on a real phone: the gear looked like it did nothing). It
// opens an inline picker under the header, in the swap token picker's
// idiom; picking a language applies it and closes the panel. Settings
// keeps its own full language switcher over the same shared list.
export function WalletScreenHeader() {
  const { cluster } = useAppCluster()
  const { language, setLanguage, t } = useLanguage()
  const [languageOpen, setLanguageOpen] = useState(false)

  function pickLanguage(next: AppLanguage) {
    setLanguage(next)
    setLanguageOpen(false)
  }

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between px-0.5">
        <View>
          <Text className="text-[22px] font-extrabold text-neutral-900 dark:text-white">{t('tab.wallet')}</Text>
          <Text className="mt-0.5 text-xs text-neutral-500 dark:text-[#A1A1AB]">
            Seeker Wallet · Solana {clusterLabel(cluster.id)}
          </Text>
        </View>
        <View className="flex-row items-center gap-2">
          <Pressable
            accessibilityLabel={t('settings.language')}
            accessibilityRole="button"
            className="h-10 flex-row items-center gap-1.5 rounded-[14px] border border-neutral-200 bg-white px-3 dark:border-[#212D30] dark:bg-[#101D20]"
            onPress={() => setLanguageOpen((open) => !open)}
          >
            <Ionicons color="#A1A1AB" name="language-outline" size={19} />
            <Text className="text-[13px] font-bold text-neutral-900 dark:text-white">{language.toUpperCase()}</Text>
          </Pressable>
          <AppIconTile />
        </View>
      </View>
      {languageOpen ? (
        <View className={`w-full gap-1 p-5 ${CARD_CLASS}`}>
          <View className="flex-row items-center justify-between">
            <Text className="text-base font-extrabold text-neutral-900 dark:text-white">{t('settings.language')}</Text>
            <Pressable accessibilityRole="button" onPress={() => setLanguageOpen(false)}>
              <Ionicons color="#9CA3AF" name="close" size={22} />
            </Pressable>
          </View>
          {LANGUAGE_OPTIONS.map((option) => {
            const active = option.key === language
            return (
              <Pressable
                accessibilityRole="button"
                className="flex-row items-center justify-between rounded-xl px-3 py-2.5"
                key={option.key}
                onPress={() => pickLanguage(option.key)}
              >
                <Text
                  className={
                    active
                      ? 'text-base font-bold text-neutral-900 dark:text-white'
                      : 'text-base text-neutral-500 dark:text-[#A1A1AB]'
                  }
                >
                  {option.label}
                </Text>
                {active ? <Ionicons color="#34E3C0" name="checkmark" size={20} /> : null}
              </Pressable>
            )
          })}
        </View>
      ) : null}
    </View>
  )
}

// Wallet tab in the demo layout: header with language button and logo, portfolio
// card, connected wallet card, data source card, settings entry row, four
// action cards, then the token list.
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
      <SettingsEntryRow />

      {/* Send and Receive are screens of this tab's own stack, so they
          push; Swap and Markets are sibling tabs, so they navigate —
          the tab verb, not a push (finding N68: a push addressed to a
          tab route is the same shape as the settings door that
          silently did nothing, N67). */}
      <View className="w-full flex-row gap-2.5">
        <QuickAction icon="arrow-up" label={t('wallet.send')} onPress={() => router.push('/send')} />
        <QuickAction icon="arrow-down" label={t('wallet.receive')} onPress={() => router.push('/receive')} />
        <QuickAction
          icon="swap-horizontal"
          iconColor="#34E3C0"
          label={t('tab.swap')}
          onPress={() => router.navigate('/swap')}
        />
        <QuickAction icon="stats-chart" label={t('tab.markets')} onPress={() => router.navigate('/markets')} />
      </View>

      <WalletPortfolioTokens account={account} />
    </View>
  )
}
