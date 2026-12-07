import Ionicons from '@expo/vector-icons/Ionicons'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import QRCode from 'react-native-qrcode-svg'

import { useLanguage } from '@/features/shell/data-access/i18n'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { CARD_CLASS } from '@/features/wallet/wallet-feature-portfolio'
import { WalletConnectCard } from '@/features/wallet/wallet-feature-disconnected'
import { ellipsify } from '@/features/wallet/util/ellipsify'

// Receive screen: the connected wallet's own address as a scannable QR
// code plus the full address in text, with a copy button that confirms
// visibly (label flips to "Copied" and a check icon appears). Before a
// wallet is connected it shows the shared connect card, like every other
// screen that needs a wallet.
export function ReceiveFeatureEntry() {
  const { t } = useLanguage()
  const { account, connect } = useMobileWallet()
  const [copied, setCopied] = useState(false)

  if (!account) {
    return (
      <ShellUiPage>
        <WalletConnectCard connect={connect} />
      </ShellUiPage>
    )
  }

  const addressText = String(account.address)

  async function handleCopy() {
    await Clipboard.setStringAsync(addressText)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  return (
    <ShellUiPage>
      <View className={`${CARD_CLASS} items-center gap-4 p-6`}>
        <Text className="text-center text-sm leading-relaxed text-neutral-500 dark:text-[#A1A1AB]">
          {t('receive.hint')}
        </Text>
        <View className="rounded-[20px] bg-white p-4">
          <QRCode backgroundColor="#FFFFFF" color="#071113" size={208} value={addressText} />
        </View>
        <View className="w-full gap-1">
          <Text className="text-center text-[11.5px] font-semibold text-neutral-400 dark:text-[#6D6D77]">
            {account.label ?? t('wallet.mainWallet')} · {ellipsify(addressText, 6)}
          </Text>
          <Text
            className="text-center text-[13px] font-semibold leading-relaxed text-neutral-900 dark:text-white"
            selectable
          >
            {addressText}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          className="min-h-[46px] flex-row items-center gap-2 rounded-[14px] px-5"
          onPress={() => void handleCopy()}
          style={{
            backgroundColor: copied ? 'rgba(52,227,192,0.14)' : 'rgba(18,181,201,0.14)',
            borderColor: copied ? 'rgba(52,227,192,0.5)' : 'rgba(18,181,201,0.5)',
            borderWidth: 1,
          }}
        >
          <Ionicons color={copied ? '#34E3C0' : '#A8ECF5'} name={copied ? 'checkmark' : 'copy-outline'} size={16} />
          <Text className="text-sm font-extrabold" style={{ color: copied ? '#34E3C0' : '#A8ECF5' }}>
            {copied ? t('wallet.copied') : t('receive.copyAddress')}
          </Text>
        </Pressable>
      </View>
      <Text className="px-0.5 text-xs leading-relaxed text-neutral-400 dark:text-[#6D6D77]">
        {t('receive.warning')}
      </Text>
    </ShellUiPage>
  )
}
