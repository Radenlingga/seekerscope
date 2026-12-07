import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'

import { useWalletFeedbackToasts } from '@/features/wallet/data-access/use-wallet-feedback-toasts'
import { planForegroundWalletFeedback } from '@/features/wallet/data-access/wallet-feedback-store'
import { WALLET_FEEDBACK_FOREGROUND_GRACE_MS } from '@/features/wallet/util/wallet-feedback'

// Foreground reconciliation for wallet attempts (v1.3.7, real-device
// finding): opening a wallet app backgrounds SeekerScope, and Mobile
// Wallet Adapter does not guarantee the awaited promise settles when the
// user returns — with Solflare the authorization could land through
// session state, or not land at all, and the user got no notification
// either way. This watcher re-checks the real session state whenever
// the app comes back to the foreground (and whenever the account
// changes) and reports every still-pending attempt exactly once through
// the pure planner in util/wallet-feedback. Mounted once inside the
// wallet provider; renders nothing.
export function WalletFeedbackWatcher() {
  const { account } = useMobileWallet()
  const showWalletFeedback = useWalletFeedbackToasts()
  const accountRef = useRef(account)
  const showRef = useRef(showWalletFeedback)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reconcileRef = useRef<() => void>(() => {})

  // The refs mirror the latest render's values for the reconcile
  // closure below, and they are synced in effects, never during
  // render (finding N46): a render React discards must not publish
  // an account the session never committed, or the planner could
  // report an attempt from state that never happened. Effects run
  // in declaration order, so both mirrors are current before the
  // account effect further down can trigger a reconcile.
  useEffect(() => {
    accountRef.current = account
  }, [account])
  useEffect(() => {
    showRef.current = showWalletFeedback
  }, [showWalletFeedback])

  useEffect(() => {
    function reconcile() {
      const current = accountRef.current
      const { deferredAttemptIds, plans } = planForegroundWalletFeedback(
        {
          accountAddress: current ? String(current.address) : undefined,
          accountLabel: current?.label,
          accountPresent: Boolean(current),
        },
        Date.now(),
      )
      for (const plan of plans) {
        showRef.current(plan)
      }
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (deferredAttemptIds.length > 0) {
        // Something is still inside its grace window; check again just
        // after it closes so the outcome is reported without another
        // foreground cycle.
        timerRef.current = setTimeout(reconcile, WALLET_FEEDBACK_FOREGROUND_GRACE_MS + 250)
      }
    }
    reconcileRef.current = reconcile

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        reconcile()
      }
    })
    return () => {
      subscription.remove()
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [])

  // The account can land a beat after the foreground event; when it
  // does, a deferred connect attempt resolves as connected right away
  // instead of waiting out the grace window.
  useEffect(() => {
    if (account) {
      reconcileRef.current()
    }
  }, [account])

  return null
}
