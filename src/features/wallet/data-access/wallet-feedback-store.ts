import { atom } from 'nanostores'

import {
  beginWalletAttempt,
  createWalletFeedbackState,
  planForegroundFeedback,
  settleWalletAttempt,
  type ForegroundSnapshot,
  type WalletAttemptKind,
  type WalletAttemptOutcome,
  type WalletFeedbackState,
  type WalletToastPlan,
} from '@/features/wallet/util/wallet-feedback'

// Runtime store for wallet-attempt feedback. The decision logic is the
// pure module in util/wallet-feedback; this file only holds the current
// state in a nanostores atom (the app's store pattern) and applies the
// pure transitions. Screens subscribe to the atom to release their local
// "waiting for wallet" state when an attempt gets reported by the
// foreground watcher instead of by its own promise.
export const $walletFeedbackState = atom<WalletFeedbackState>(createWalletFeedbackState())

// Connect begins are single-flight (finding N47): the connect
// overload can return null when a connect attempt is already pending,
// and the caller must not start a second wallet session then. Every
// other kind always allocates, so their callers keep a plain string.
export function beginTrackedWalletAttempt(kind: 'connect'): string | null
export function beginTrackedWalletAttempt(kind: Exclude<WalletAttemptKind, 'connect'>): string
export function beginTrackedWalletAttempt(kind: WalletAttemptKind): string | null {
  const { attemptId, state } = beginWalletAttempt($walletFeedbackState.get(), kind)
  if (attemptId === null) {
    return null
  }
  $walletFeedbackState.set(state)
  return attemptId
}

export function settleTrackedWalletAttempt(attemptId: string, outcome: WalletAttemptOutcome): WalletToastPlan | null {
  const { plan, state } = settleWalletAttempt($walletFeedbackState.get(), attemptId, outcome)
  $walletFeedbackState.set(state)
  return plan
}

export function planForegroundWalletFeedback(
  snapshot: ForegroundSnapshot,
  now: number,
): { deferredAttemptIds: string[]; plans: WalletToastPlan[] } {
  const { deferredAttemptIds, plans, state } = planForegroundFeedback($walletFeedbackState.get(), snapshot, now)
  $walletFeedbackState.set(state)
  return { deferredAttemptIds, plans }
}

export function isWalletAttemptPending(attemptId: string): boolean {
  return Boolean($walletFeedbackState.get().pending[attemptId])
}

/**
 * Whether an attempt is still the one its screen is waiting on
 * (finding N65). Both halves are required: the attempt must be the
 * one the screen's current-attempt ref holds, and it must still be
 * pending here. The foreground watcher settling an attempt as
 * interrupted removes it from pending immediately, while the
 * screen's subscription clears the ref only on the next render —
 * either signal alone can lag the other, so a promise continuation
 * that resolves late checks both before it may write into the
 * screen. Once either fails, the attempt's outcome has already
 * been reported by whoever settled it (the watcher's interrupted
 * toast, or a newer attempt owns the screen now), and the late
 * continuation's own settle call below returns no second plan.
 */
export function isTrackedWalletAttemptCurrent(attemptId: string, currentAttemptId: string | undefined): boolean {
  return currentAttemptId === attemptId && isWalletAttemptPending(attemptId)
}
