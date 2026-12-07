import { useStore } from '@nanostores/react'
import { useMutation } from '@tanstack/react-query'
import type { Account, useMobileWallet } from '@wallet-ui/react-native-kit'
import { useEffect, useRef, useState } from 'react'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { ToolsUiActionCard } from '@/features/tools/ui/tools-ui-action-card'
import { useWalletFeedbackToasts } from '@/features/wallet/data-access/use-wallet-feedback-toasts'
import {
  $walletFeedbackState,
  beginTrackedWalletAttempt,
  settleTrackedWalletAttempt,
} from '@/features/wallet/data-access/wallet-feedback-store'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { executeWalletSignTransaction } from '@/features/wallet/util/execute-wallet-sign-transaction'
import { classifyWalletError } from '@/features/wallet/util/wallet-feedback'
import { friendlyWalletErrorKey } from '@/features/wallet/util/wallet-error-message'

export function ToolsFeatureSignTransaction({
  account,
  client,
  signTransactions,
}: {
  account: Account
  client: SolanaClient
  signTransactions: ReturnType<typeof useMobileWallet>['signTransactions']
}) {
  const { isPending, mutateAsync } = useMutation({
    mutationFn: (text: string) => executeWalletSignTransaction({ account, client, signTransactions, text }),
  })
  // Same feedback treatment as the other sign surfaces: inline alert on
  // the card, a toast for the outcome, and foreground reporting when
  // the wallet app swallows the result.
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
      actionLabel={t('tools.signTransaction')}
      defaultText="Hello Solana!"
      description={t('tools.signTransactionDesc')}
      isLoading={isPending && !interrupted}
      onSubmit={async (text) => {
        setInterrupted(false)
        const attemptId = beginTrackedWalletAttempt('signTransaction')
        attemptRef.current = attemptId
        try {
          const signature = await mutateAsync(text)
          const plan = settleTrackedWalletAttempt(attemptId, { detail: signature, status: 'success' })
          if (plan) {
            showWalletFeedback(plan)
          }
          return {
            description: t('tools.signatureDesc').replace('{signature}', signature),
            status: 'success',
            title: t('tools.transactionSigned'),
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
      title={t('tools.signTransaction')}
    />
  )
}
