import { useStore } from '@nanostores/react'
import { useMutation } from '@tanstack/react-query'
import type { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useEffect, useRef, useState } from 'react'

import { ToolsUiActionCard } from '@/features/tools/ui/tools-ui-action-card'
import { useWalletFeedbackToasts } from '@/features/wallet/data-access/use-wallet-feedback-toasts'
import {
  $walletFeedbackState,
  beginTrackedWalletAttempt,
  settleTrackedWalletAttempt,
} from '@/features/wallet/data-access/wallet-feedback-store'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { executeWalletSignMessage } from '@/features/wallet/util/execute-wallet-sign-message'
import { classifyWalletError } from '@/features/wallet/util/wallet-feedback'
import { friendlyWalletErrorKey } from '@/features/wallet/util/wallet-error-message'

export function ToolsFeatureSignMessage({
  signMessages,
}: {
  signMessages: ReturnType<typeof useMobileWallet>['signMessages']
}) {
  const { isPending, mutateAsync } = useMutation({
    mutationFn: (text: string) => executeWalletSignMessage({ text, signMessages }),
  })
  // The card keeps its inline status alert; the attempt is also tracked
  // so the outcome is toasted exactly once and a result swallowed by
  // the wallet app is reported (and the button released) by the
  // foreground watcher instead of spinning forever.
  const showWalletFeedback = useWalletFeedbackToasts()
  const { t } = useLanguage()
  const feedbackState = useStore($walletFeedbackState)
  const attemptRef = useRef<string | undefined>(undefined)
  const [interrupted, setInterrupted] = useState(false)

  useEffect(() => {
    const attemptId = attemptRef.current
    if (attemptId && !feedbackState.pending[attemptId]) {
      attemptRef.current = undefined
      setInterrupted(true)
    }
  }, [feedbackState])

  return (
    <ToolsUiActionCard
      actionLabel={t('tools.signMessage')}
      defaultText="Hello Solana!"
      description={t('tools.signMessageDesc')}
      isLoading={isPending && !interrupted}
      onSubmit={async (text) => {
        setInterrupted(false)
        const attemptId = beginTrackedWalletAttempt('signMessage')
        attemptRef.current = attemptId
        try {
          const signedPayload = await mutateAsync(text)
          const plan = settleTrackedWalletAttempt(attemptId, { detail: signedPayload, status: 'success' })
          if (plan) {
            showWalletFeedback(plan)
          }
          return {
            description: t('tools.signedPayloadDesc').replace('{payload}', signedPayload),
            status: 'success',
            title: t('tools.messageSigned'),
          }
        } catch (error) {
          const plan = settleTrackedWalletAttempt(
            attemptId,
            classifyWalletError(error) === 'canceled'
              ? { status: 'canceled' }
              : { errorMessage: t(friendlyWalletErrorKey(error)), status: 'error' },
          )
          if (plan) {
            showWalletFeedback(plan)
          }
          throw error
        }
      }}
      title={t('tools.signMessage')}
    />
  )
}
