import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Image, Text, View } from 'react-native'

import appIcon from '@/assets/images/icon.png'
import backpackLogo from '@/assets/images/wallets/backpack.jpg'
import glowLogo from '@/assets/images/wallets/glow.png'
import phantomLogo from '@/assets/images/wallets/phantom.png'
import solflareLogo from '@/assets/images/wallets/solflare.png'
import seekerLogo from '@/assets/images/seeker-logo.jpg'
import { useLanguage, type TranslationKey } from '@/features/shell/data-access/i18n'
import { ShellUiGradientButton } from '@/features/shell/ui/shell-ui-gradient-button'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { useConnectHandler, useConnectInFlight } from '@/features/wallet/ui/wallet-ui-connect-button'
import { CARD_CLASS } from '@/features/wallet/wallet-feature-portfolio'

// The entry screen after the opening animation: connect a wallet that
// is already on the phone through Mobile Wallet Adapter. There is no
// import and no create-new-wallet here — the keys and the seed phrase
// stay inside the wallet apps, and every signature happens in the
// wallet app, never in SeekerScope. The main tabs stay locked until a
// wallet is connected; the root layout renders this gate instead of
// the tabs while no account exists.
//
// One connect button, one MWA flow (v1.3.7 N37). Until now the gate
// listed the supported wallets as tappable rows, one per name, but
// every row ran the exact same generic MWA connect — no wallet
// publishes an MWA association baseUri a dApp could target, so Android
// decided which wallet app opened (the user tapped Phantom and
// Solflare opened). Rows that promise a per-wallet choice the app
// cannot keep are a broken promise, so the gate now says what it
// does: a single connect button running the standard MWA flow, where
// the wallet side picks the app that answers, and below it the
// supported wallets as plain information — names and logos, nothing
// to tap. Seed Vault Wallet is listed first — it is the wallet built
// into Seeker itself, made with Solflare.
const SUPPORTED_WALLETS: { descKey: TranslationKey; image: number; name: string }[] = [
  { descKey: 'connect.seedVaultDesc', image: seekerLogo, name: 'Seed Vault Wallet' },
  { descKey: 'connect.phantomDesc', image: phantomLogo, name: 'Phantom' },
  { descKey: 'connect.solflareDesc', image: solflareLogo, name: 'Solflare' },
  { descKey: 'connect.backpackDesc', image: backpackLogo, name: 'Backpack' },
  { descKey: 'connect.glowDesc', image: glowLogo, name: 'Glow' },
]

function SupportedWalletRow({ descKey, image, name }: { descKey: TranslationKey; image: number; name: string }) {
  const { t } = useLanguage()
  return (
    <View className={`${CARD_CLASS} flex-row items-center gap-[13px] p-4`}>
      <Image source={image} style={{ borderRadius: 13, height: 44, width: 44 }} />
      <View className="flex-1">
        <Text className="text-[15px] font-extrabold text-neutral-900 dark:text-white">{name}</Text>
        <Text className="mt-0.5 text-xs leading-relaxed text-neutral-500 dark:text-[#A1A1AB]">{t(descKey)}</Text>
      </View>
    </View>
  )
}

export function WalletFeatureConnectGate() {
  const { connect } = useMobileWallet()
  const { t } = useLanguage()
  const onConnect = useConnectHandler(connect)
  // While a connect attempt is running, the button shows it and
  // cannot be pressed again (finding N47); the handler itself also
  // refuses to start a second session, so the two layers agree.
  const connectInFlight = useConnectInFlight()

  return (
    <ShellUiPage safeTop>
      <View className="items-center gap-3 pt-6">
        {/* The hero is SeekerScope's own mark, so it shows the app
            icon asset — the same tile as the launcher icon and the
            Wallet header. The Seeker "S" further down is a different
            thing: it denotes Seed Vault Wallet in the supported
            list, and stays. */}
        <Image source={appIcon} style={{ borderRadius: 22, height: 84, width: 84 }} />
        <Text className="text-center text-[22px] font-extrabold text-neutral-900 dark:text-white">
          {t('connect.title')}
        </Text>
        <Text className="px-2 text-center text-[13px] leading-relaxed text-neutral-500 dark:text-[#A1A1AB]">
          {t('connect.subtitle')}
        </Text>
      </View>

      <ShellUiGradientButton disabled={connectInFlight} onPress={onConnect}>
        {t('connect.button')}
      </ShellUiGradientButton>

      <View className="gap-2.5">
        <Text className="px-0.5 text-[13px] font-bold text-neutral-500 dark:text-[#A1A1AB]">
          {t('connect.supported')}
        </Text>
        {SUPPORTED_WALLETS.map((wallet) => (
          <SupportedWalletRow descKey={wallet.descKey} image={wallet.image} key={wallet.name} name={wallet.name} />
        ))}
      </View>

      <Text className="px-2 text-center text-[11.5px] leading-relaxed text-neutral-400 dark:text-[#6D6D77]">
        {t('wallet.connectNote')}
      </Text>
    </ShellUiPage>
  )
}
