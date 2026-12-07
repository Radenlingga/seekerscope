import { getBase64Decoder } from '@solana/kit'
import { useStore } from '@nanostores/react'
import type { Account, SignInOutput, SignInPayload, SolanaClusterId } from '@wallet-ui/react-native-kit'
import { useEffect, useRef, useState } from 'react'

import { ToolsUiActionCard } from '@/features/tools/ui/tools-ui-action-card'
import { useWalletFeedbackToasts } from '@/features/wallet/data-access/use-wallet-feedback-toasts'
import {
  $walletFeedbackState,
  beginTrackedWalletAttempt,
  settleTrackedWalletAttempt,
} from '@/features/wallet/data-access/wallet-feedback-store'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { useWalletSignIn } from '@/features/wallet/data-access/use-wallet-sign-in'
import { classifyWalletError } from '@/features/wallet/util/wallet-feedback'
import { friendlyWalletErrorKey } from '@/features/wallet/util/wallet-error-message'

export function ToolsFeatureSignIn({
  account,
  cluster,
  signIn,
}: {
  account: Account
  cluster: SolanaClusterId
  signIn: (signInPayload: SignInPayload) => Promise<SignInOutput>
}) {
  const { isPending, mutateAsync } = useWalletSignIn({ account, cluster, signIn })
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
      actionLabel={t('tools.signIn')}
      defaultText="We hope you enjoy your stay!"
      description={t('tools.signInDesc')}
      isLoading={isPending && !interrupted}
      onSubmit={async (statement) => {
        setInterrupted(false)
        const attemptId = beginTrackedWalletAttempt('signIn')
        attemptRef.current = attemptId
        try {
          const result = await mutateAsync(statement)
          const plan = settleTrackedWalletAttempt(attemptId, { status: 'success' })
          if (plan) {
            showWalletFeedback(plan)
          }
          return {
            description: t('tools.signedInDesc')
              .replace('{address}', result.account.address.toString())
              .replace('{signature}', getBase64Decoder().decode(result.signature)),
            status: 'success',
            title: t('tools.signedIn'),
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
      title={t('tools.signIn')}
    />
  )
}
