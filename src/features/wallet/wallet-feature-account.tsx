import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { Account, useMobileWallet } from '@wallet-ui/react-native-kit'
import { Chip } from 'heroui-native/chip'
import { useToast } from 'heroui-native/toast'
import { useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'

import { useLanguage } from '@/features/shell/data-access/i18n'
import { CARD_CLASS } from '@/features/wallet/wallet-feature-portfolio'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { useWalletFeedbackToasts } from '@/features/wallet/data-access/use-wallet-feedback-toasts'
import {
  $walletFeedbackState,
  beginTrackedWalletAttempt,
  settleTrackedWalletAttempt,
} from '@/features/wallet/data-access/wallet-feedback-store'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { executeWalletSignMessage } from '@/features/wallet/util/execute-wallet-sign-message'
import { classifyWalletError } from '@/features/wallet/util/wallet-feedback'
import { friendlyWalletErrorKey } from '@/features/wallet/util/wallet-error-message'

const WALLET_DISCONNECT_TOAST_ID = 'wallet-disconnect-error'
const SIGN_MESSAGE_TEXT = 'SeekerScope login'

// Connected wallet card in the demo layout: green-tinted wallet tile, the
// wallet name with a soft Connected pill and a Disconnect link on the
// right, and a Sign message row under a hairline divider.
export function WalletFeatureAccount({
  account,
  disconnect,
  signMessages,
}: {
  account: Account
  disconnect: () => Promise<void>
  signMessages: ReturnType<typeof useMobileWallet>['signMessages']
}) {
  const label = account.label ?? 'Mobile wallet'
  const { t } = useLanguage()
  const { toast } = useToast()
  const showWalletFeedback = useWalletFeedbackToasts()
  const feedbackState = useStore($walletFeedbackState)
  const signAttemptRef = useRef<string | undefined>(undefined)
  const [isDisconnecting, setIsDisconnecting] = useState(false)
  const [isSigning, setIsSigning] = useState(false)
  const [signNote, setSignNote] = useState<string | undefined>(undefined)
  const [signDone, setSignDone] = useState(false)

  // If the wallet app swallows the sign result, the foreground watcher
  // reports the attempt from session state; release the button then
  // instead of leaving it on "signing" forever.
  useEffect(() => {
    const attemptId = signAttemptRef.current
    if (attemptId && !feedbackState.pending[attemptId]) {
      signAttemptRef.current = undefined
      setIsSigning(false)
    }
  }, [feedbackState])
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
        description: t(friendlyWalletErrorKey(error)),
        id: WALLET_DISCONNECT_TOAST_ID,
        label: 'Could not disconnect wallet',
        placement: 'bottom',
        variant: 'danger',
      })
    } finally {
      setIsDisconnecting(false)
    }
  }

  async function handleSignMessage() {
    if (isSigning) {
      return
    }
    setIsSigning(true)
    // Track the attempt so its outcome is toasted exactly once — here on
    // settle, or by the foreground watcher when the wallet app returns
    // without settling the promise (the small inline note alone was the
    // only feedback before, and it never updated in that case).
    const attemptId = beginTrackedWalletAttempt('signMessage')
    signAttemptRef.current = attemptId
    try {
      const signature = await executeWalletSignMessage({ signMessages, text: SIGN_MESSAGE_TEXT })
      setSignNote(`Signed · sig ${ellipsify(signature, 4)}`)
      setSignDone(true)
      const plan = settleTrackedWalletAttempt(attemptId, { detail: signature, status: 'success' })
      if (plan) {
        showWalletFeedback(plan)
      }
    } catch (error) {
      // The shared friendly mapping (finding N39): the inline note
      // and the toast speak the same plain localized sentence, never
      // the raw SDK text.
      const errorText = t(friendlyWalletErrorKey(error))
      setSignNote(errorText)
      setSignDone(false)
      const plan = settleTrackedWalletAttempt(
        attemptId,
        classifyWalletError(error) === 'canceled'
          ? { status: 'canceled' }
          : { errorMessage: errorText, status: 'error' },
      )
      if (plan) {
        showWalletFeedback(plan)
      }
    } finally {
      setIsSigning(false)
    }
  }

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
            {label} {t('wallet.connected').toLowerCase()}
          </Text>
          <Text className="mt-0.5 text-xs text-neutral-500 dark:text-[#A1A1AB]">
            {skrDomain ? `${skrDomain} · ` : ''}
            {ellipsify(String(account.address))}
          </Text>
          {isSeekerVerified ? (
            <View className="mt-1.5 self-start">
              <Chip color="success" size="sm" variant="soft">
                {t('wallet.seekerVerified')}
              </Chip>
            </View>
          ) : null}
        </View>
        <View className="items-end">
          <View className="rounded-full px-2.5 py-[5px]" style={{ backgroundColor: 'rgba(52,227,192,0.12)' }}>
            <Text className="text-[11px] font-extrabold text-[#34E3C0]">{t('wallet.connected')}</Text>
          </View>
          <Pressable
            accessibilityLabel={t('wallet.disconnect')}
            accessibilityRole="button"
            disabled={isDisconnecting}
            onPress={() => void handleDisconnect()}
          >
            <Text className="mt-1 text-xs font-bold text-[#8FE3F2]">{t('wallet.disconnect')}</Text>
          </Pressable>
        </View>
      </View>
      <View className="mt-[15px] flex-row items-center gap-3 border-t border-neutral-100 pt-3.5 dark:border-[#212D30]">
        <Pressable
          accessibilityRole="button"
          className="min-h-[44px] flex-row items-center gap-1.5 rounded-[13px] px-3.5"
          disabled={isSigning}
          onPress={() => void handleSignMessage()}
          style={{ backgroundColor: 'rgba(18,181,201,0.14)', borderColor: 'rgba(18,181,201,0.5)', borderWidth: 1 }}
        >
          <Ionicons color="#A8ECF5" name="create-outline" size={15} />
          <Text className="text-[13px] font-extrabold text-[#A8ECF5]">{t('wallet.signMessage')}</Text>
        </Pressable>
        <Text
          className={`flex-1 text-[11.5px] leading-relaxed ${signDone ? '' : 'text-neutral-500 dark:text-[#A1A1AB]'}`}
          style={signDone ? { color: '#34E3C0' } : undefined}
        >
          {signNote ?? t('wallet.signNote')}
        </Text>
      </View>
    </View>
  )
}
