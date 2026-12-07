import Ionicons from '@expo/vector-icons/Ionicons'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Image, Pressable, Text, View } from 'react-native'

import backpackLogo from '@/assets/images/wallets/backpack.jpg'
import glowLogo from '@/assets/images/wallets/glow.png'
import phantomLogo from '@/assets/images/wallets/phantom.png'
import solflareLogo from '@/assets/images/wallets/solflare.png'
import seekerLogo from '@/assets/images/seeker-logo.jpg'
import { useLanguage, type TranslationKey } from '@/features/shell/data-access/i18n'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { useConnectHandler } from '@/features/wallet/ui/wallet-ui-connect-button'
import { CARD_CLASS } from '@/features/wallet/wallet-feature-portfolio'

// The entry screen after the opening animation (v1.3.6): pick a wallet
// that is already on the phone and connect through Mobile Wallet
// Adapter. There is no import and no create-new-wallet here — the keys
// and the seed phrase stay inside the wallet apps, and every signature
// happens in the wallet app, never in SeekerScope. The main tabs stay
// locked until a wallet is connected; the root layout renders this gate
// instead of the tabs while no account exists.
//
// Every row runs the same standard MWA connect flow: MWA opens the
// wallet picker / the chosen wallet app to approve the connection, which
// is how MWA targeting works on Android. The named rows mirror the
// approved web demo's list, with Seed Vault Wallet first — it is the
// wallet built into Seeker itself, made with Solflare.
const WALLET_OPTIONS: { descKey: TranslationKey; icon?: 'wallet-outline'; image?: number; name: string }[] = [
  { descKey: 'connect.seedVaultDesc', image: seekerLogo, name: 'Seed Vault Wallet' },
  { descKey: 'connect.phantomDesc', image: phantomLogo, name: 'Phantom' },
  { descKey: 'connect.solflareDesc', image: solflareLogo, name: 'Solflare' },
  { descKey: 'connect.backpackDesc', image: backpackLogo, name: 'Backpack' },
  { descKey: 'connect.glowDesc', image: glowLogo, name: 'Glow' },
  { descKey: 'connect.otherDesc', icon: 'wallet-outline', name: '' },
]

function WalletOptionRow({
  descKey,
  icon,
  image,
  name,
  onPress,
}: {
  descKey: TranslationKey
  icon?: 'wallet-outline'
  image?: number
  name: string
  onPress: () => void
}) {
  const { t } = useLanguage()
  return (
    <Pressable accessibilityRole="button" onPress={onPress}>
      <View className={`${CARD_CLASS} flex-row items-center gap-[13px] p-4`}>
        {image ? (
          <Image source={image} style={{ borderRadius: 13, height: 44, width: 44 }} />
        ) : (
          <View
            className="h-11 w-11 items-center justify-center rounded-[13px]"
            style={{ backgroundColor: 'rgba(52,227,192,0.12)' }}
          >
            <Ionicons color="#34E3C0" name={icon ?? 'wallet-outline'} size={22} />
          </View>
        )}
        <View className="flex-1">
          <Text className="text-[15px] font-extrabold text-neutral-900 dark:text-white">
            {name === '' ? t('connect.other') : name}
          </Text>
          <Text className="mt-0.5 text-xs leading-relaxed text-neutral-500 dark:text-[#A1A1AB]">{t(descKey)}</Text>
        </View>
        <Ionicons color="#6D6D77" name="chevron-forward" size={18} />
      </View>
    </Pressable>
  )
}

export function WalletFeatureConnectGate() {
  const { connect } = useMobileWallet()
  const { t } = useLanguage()
  const onConnect = useConnectHandler(connect)

  return (
    <ShellUiPage safeTop>
      <View className="items-center gap-3 pt-6">
        <Image source={seekerLogo} style={{ borderRadius: 22, height: 84, width: 84 }} />
        <Text className="text-center text-[22px] font-extrabold text-neutral-900 dark:text-white">{t('connect.title')}</Text>
        <Text className="px-2 text-center text-[13px] leading-relaxed text-neutral-500 dark:text-[#A1A1AB]">
          {t('connect.subtitle')}
        </Text>
      </View>

      <View className="gap-2.5">
        <Text className="px-0.5 text-[13px] font-bold text-neutral-500 dark:text-[#A1A1AB]">{t('connect.choose')}</Text>
        {WALLET_OPTIONS.map((option) => (
          <WalletOptionRow
            descKey={option.descKey}
            icon={option.icon}
            image={option.image}
            key={option.name === '' ? 'other' : option.name}
            name={option.name}
            onPress={onConnect}
          />
        ))}
      </View>

      <Text className="px-2 text-center text-[11.5px] leading-relaxed text-neutral-400 dark:text-[#6D6D77]">
        {t('wallet.connectNote')}
      </Text>
    </ShellUiPage>
  )
}
