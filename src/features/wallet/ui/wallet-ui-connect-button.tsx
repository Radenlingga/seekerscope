import { Button, type ButtonRootProps } from 'heroui-native/button'
import type { PropsWithChildren } from 'react'

import { ShellUiGradientButton } from '@/features/shell/ui/shell-ui-gradient-button'
import {
  beginTrackedWalletAttempt,
  settleTrackedWalletAttempt,
} from '@/features/wallet/data-access/wallet-feedback-store'
import { useWalletFeedbackToasts } from '@/features/wallet/data-access/use-wallet-feedback-toasts'
import { formatError } from '@/features/wallet/util/format-error'
import { classifyWalletError } from '@/features/wallet/util/wallet-feedback'

// Shared connect flow: runs the wallet connection and reports the
// outcome as a toast — success included. Before v1.3.7 only failures
// toasted, so a connect that completed in the wallet app unlocked the
// tabs with no notification at all (real-device finding). The attempt is
// tracked in the wallet feedback store, so when the wallet app swallows
// the promise result on the way back, the foreground watcher still
// reports the attempt from the real session state, exactly once.
export function useConnectHandler(connect: () => Promise<unknown>) {
  const showWalletFeedback = useWalletFeedbackToasts()

  async function handleConnect() {
    const attemptId = beginTrackedWalletAttempt('connect')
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
          : { errorMessage: formatError(error), status: 'error' },
      )
      if (plan) {
        showWalletFeedback(plan, { onRetry: () => void handleConnect() })
      }
    }
  }

  return () => void handleConnect()
}

export function WalletUiConnectButton({
  children = 'Connect Wallet',
  connect,
  size,
}: PropsWithChildren<{ connect: () => Promise<unknown>; size?: ButtonRootProps['size'] }>) {
  const onPress = useConnectHandler(connect)

  return (
    <Button size={size} onPress={onPress}>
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

  return (
    <ShellUiGradientButton compact={compact} onPress={onPress}>
      {String(children)}
    </ShellUiGradientButton>
  )
}
