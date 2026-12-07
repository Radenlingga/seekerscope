import { useStore } from '@nanostores/react'
import { Button, type ButtonRootProps } from 'heroui-native/button'
import type { PropsWithChildren } from 'react'

import { useLanguage } from '@/features/shell/data-access/i18n'
import { ShellUiGradientButton } from '@/features/shell/ui/shell-ui-gradient-button'
import {
  $walletFeedbackState,
  beginTrackedWalletAttempt,
  settleTrackedWalletAttempt,
} from '@/features/wallet/data-access/wallet-feedback-store'
import { useWalletFeedbackToasts } from '@/features/wallet/data-access/use-wallet-feedback-toasts'
import { classifyWalletError, hasPendingWalletAttempt } from '@/features/wallet/util/wallet-feedback'
import { friendlyWalletErrorKey } from '@/features/wallet/util/wallet-error-message'

// Shared connect flow: runs the wallet connection and reports the
// outcome as a toast — success included. Before v1.3.7 only failures
// toasted, so a connect that completed in the wallet app unlocked the
// tabs with no notification at all (real-device finding). The attempt is
// tracked in the wallet feedback store, so when the wallet app swallows
// the promise result on the way back, the foreground watcher still
// reports the attempt from the real session state, exactly once.
export function useConnectHandler(connect: () => Promise<unknown>) {
  const showWalletFeedback = useWalletFeedbackToasts()
  const { t } = useLanguage()

  async function handleConnect() {
    const attemptId = beginTrackedWalletAttempt('connect')
    if (attemptId === null) {
      // A connect attempt is already in flight (finding N47): this
      // press starts no second wallet session and reports nothing —
      // the running attempt owns the outcome, and its single toast.
      return
    }
    try {
      const result = await connect()
      const account =
        result !== null && typeof result === 'object' ? (result as { address?: unknown; label?: string }) : undefined
      const plan = settleTrackedWalletAttempt(attemptId, {
        accountAddress: account?.address ? String(account.address) : undefined,
        accountLabel: account?.label,
        status: 'success',
      })
      if (plan) {
        showWalletFeedback(plan)
      }
    } catch (error) {
      const plan = settleTrackedWalletAttempt(
        attemptId,
        classifyWalletError(error) === 'canceled'
          ? { status: 'canceled' }
          : { errorMessage: t(friendlyWalletErrorKey(error)), status: 'error' },
      )
      if (plan) {
        showWalletFeedback(plan, { onRetry: () => void handleConnect() })
      }
    }
  }

  return () => void handleConnect()
}

// True while a connect attempt is waiting for its outcome, from the
// same feedback store the handler allocates in (finding N47). Connect
// buttons render disabled on this, so the in-flight state is visible
// as well as enforced; the store subscription is the app's nanostores
// pattern.
export function useConnectInFlight(): boolean {
  const feedbackState = useStore($walletFeedbackState)
  return hasPendingWalletAttempt(feedbackState, 'connect')
}

export function WalletUiConnectButton({
  children = 'Connect Wallet',
  connect,
  size,
}: PropsWithChildren<{ connect: () => Promise<unknown>; size?: ButtonRootProps['size'] }>) {
  const onPress = useConnectHandler(connect)
  const connectInFlight = useConnectInFlight()

  return (
    <Button isDisabled={connectInFlight} size={size} onPress={onPress}>
      {children}
    </Button>
  )
}

// Same connect flow in the demo's gradient button style, so connect
// actions inside cards match the rest of the demo layout instead of the
// stock full-width pill. `compact` renders the smaller in-card variant.
export function WalletUiGradientConnectButton({
  children = 'Connect Wallet',
  compact,
  connect,
}: PropsWithChildren<{ compact?: boolean; connect: () => Promise<unknown> }>) {
  const onPress = useConnectHandler(connect)
  const connectInFlight = useConnectInFlight()

  return (
    <ShellUiGradientButton compact={compact} disabled={connectInFlight} onPress={onPress}>
      {String(children)}
    </ShellUiGradientButton>
  )
}
