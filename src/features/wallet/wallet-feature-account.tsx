import Ionicons from '@expo/vector-icons/Ionicons'
import { Account } from '@wallet-ui/react-native-kit'
import { Chip } from 'heroui-native/chip'
import { useToast } from 'heroui-native/toast'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'

import { useLanguage } from '@/features/shell/data-access/i18n'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'

const WALLET_DISCONNECT_TOAST_ID = 'wallet-disconnect-error'

// Connected wallet card in the demo layout: wallet icon in a purple tile,
// name and address, a green Connected pill, and a disconnect action.
export function WalletFeatureAccount({ account, disconnect }: { account: Account; disconnect: () => Promise<void> }) {
  const label = account.label ?? 'Mobile wallet'
  const { tintColor } = useTheme()
  const { t } = useLanguage()
  const { toast } = useToast()
  const [isDisconnecting, setIsDisconnecting] = useState(false)
  const { data: skrDomain } = useGetPrimarySkrDomain(account.address)
  const { data: isSeekerVerified } = useHasSeekerGenesisToken(account.address)

  async function handleDisconnect() {
    if (isDisconnecting) {
      return
    }

    setIsDisconnecting(true)
    try {
      toast.hide(WALLET_DISCONNECT_TOAST_ID)
      await disconnect()
    } catch (error) {
      toast.show({
        description: formatError(error),
        id: WALLET_DISCONNECT_TOAST_ID,
        label: 'Could not disconnect wallet',
        placement: 'bottom',
        variant: 'danger',
      })
    } finally {
      setIsDisconnecting(false)
    }
  }

  return (
    <View className="w-full gap-3 rounded-3xl bg-neutral-100 p-4 dark:bg-[#121218]">
      <View className="flex-row items-center gap-3">
        <View className="items-center justify-center rounded-2xl bg-[#9945FF] p-2.5">
          <Ionicons color="#FFFFFF" name="wallet" size={20} />
        </View>
        <View className="flex-1">
          <Text className="text-base font-bold text-neutral-900 dark:text-white">{t('wallet.connectedWallet')}</Text>
          <Text className="text-sm text-neutral-500 dark:text-neutral-400">
            {skrDomain ? `${skrDomain} · ` : ''}
            {ellipsify(account.address)}
          </Text>
        </View>
        <View className="rounded-full bg-[#14F195] px-2.5 py-1">
          <Text className="text-xs font-bold text-black">{t('wallet.connected')}</Text>
        </View>
      </View>
      <View className="flex-row items-center justify-between">
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">{label}</Text>
        <View className="flex-row items-center gap-3">
          {isSeekerVerified ? (
            <Chip color="success" size="sm" variant="soft">
              {t('wallet.seekerVerified')}
            </Chip>
          ) : null}
          <Pressable
            accessibilityLabel={t('wallet.disconnect')}
            accessibilityRole="button"
            className="flex-row items-center gap-1"
            disabled={isDisconnecting}
            onPress={() => void handleDisconnect()}
          >
            <Ionicons color={tintColor} name="power" size={16} />
            <Text className="text-sm font-semibold" style={{ color: tintColor }}>
              {t('wallet.disconnect')}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  )
}
