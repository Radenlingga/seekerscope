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
