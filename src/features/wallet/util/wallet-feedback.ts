// Pure decision logic for wallet-attempt feedback (v1.3.7, real-device
// finding): every MWA attempt — connect, sign-in, sign message, sign and
// send transaction — must end in exactly one visible outcome for the
// user: success, canceled, error, or "interrupted" when the wallet app
// returns without the awaited promise ever settling (a known Mobile
// Wallet Adapter foreground behavior: the result can arrive through
// session state instead of the promise, or not arrive at all when the
// user comes back through Recents). Before this module, a successful
// connect resolved silently (the connect handler only toasted errors),
// no AppState listener existed anywhere, and a swallowed promise left
// screens stuck on "Waiting for wallet..." with no outcome at all.
//
// This module only decides WHICH toast to show; rendering and i18n live
// in the presenter hook. It is deliberately free of React Native imports
// so scripts/check-wallet-feedback.mts can pin the behavior offline.

export type WalletAttemptKind = 'connect' | 'signIn' | 'signMessage' | 'signTransaction'

export type WalletFeedbackStatus = 'success' | 'canceled' | 'error' | 'interrupted' | 'noResult'

export interface WalletToastPlan {
  attemptId: string
  kind: WalletAttemptKind
  status: WalletFeedbackStatus
  variant: 'success' | 'warning' | 'danger'
  /** i18n key for the toast label. */
  labelKey: string
  /** i18n key for the toast description, when the text is static. */
  descriptionKey?: string
  /** Dynamic description (wallet identity or an error message). */
  descriptionText?: string
  /** Wallet label/address for the connected description template. */
  accountLabel?: string
  accountAddress?: string
  /** Raw signature for the success description template. */
  detail?: string
  /** True only for connect rejections: the toast offers a retry action. */
  allowRetry: boolean
}

export type WalletAttemptOutcome =
  | { status: 'success'; accountLabel?: string; accountAddress?: string; detail?: string }
  | { status: 'canceled' }
  | { status: 'error'; errorMessage: string }

interface PendingAttempt {
  kind: WalletAttemptKind
  /** Timestamp of the first foreground return that found it unsettled. */
  foregroundAt?: number
}

export interface WalletFeedbackState {
  nextAttemptNumber: number
  pending: Readonly<Record<string, PendingAttempt>>
  shown: Readonly<Record<string, true>>
}

// How long a still-pending attempt gets after the app returns to the
// foreground before the outcome is declared from session state instead.
// The wallet result (or the account state) usually lands within this
// window; declaring earlier would race it and report a false failure.
export const WALLET_FEEDBACK_FOREGROUND_GRACE_MS = 2_000

export function createWalletFeedbackState(): WalletFeedbackState {
  return { nextAttemptNumber: 1, pending: {}, shown: {} }
}

/** Whether an attempt of this kind is still waiting for its outcome. */
export function hasPendingWalletAttempt(state: WalletFeedbackState, kind: WalletAttemptKind): boolean {
  return Object.values(state.pending).some((attempt) => attempt.kind === kind)
}

export function beginWalletAttempt(
  state: WalletFeedbackState,
  kind: WalletAttemptKind,
): { attemptId: string | null; state: WalletFeedbackState } {
  // One connect at a time (finding N47): while a connect attempt is
  // still pending, another connect begin allocates nothing and starts
  // no second wallet session. Two fast taps on the connect button used
  // to run two MWA sessions side by side, and when the account landed
  // the foreground planner settled EVERY pending connect as a success
  // — two toasts for one connection. The guard lives here, at the
  // allocation point, so every connect entry point (the gate, the
  // wallet card, the quick actions, the toast retry) is covered; the
  // caller gets a null id and simply does not start. Other kinds are
  // not single-flight: a sign flow never blocks a connect or vice
  // versa.
  if (kind === 'connect' && hasPendingWalletAttempt(state, 'connect')) {
    return { attemptId: null, state }
  }
  const attemptId = `${kind}-${state.nextAttemptNumber}`
  return {
    attemptId,
    state: {
      ...state,
      nextAttemptNumber: state.nextAttemptNumber + 1,
      pending: { ...state.pending, [attemptId]: { kind } },
    },
  }
}

function planForOutcome(attemptId: string, kind: WalletAttemptKind, outcome: WalletAttemptOutcome): WalletToastPlan {
  switch (outcome.status) {
    case 'success':
      if (kind === 'connect') {
        return {
          attemptId,
          kind,
          status: 'success',
          variant: 'success',
          labelKey: 'feedback.connectSuccess',
          descriptionKey: 'feedback.connectSuccessDesc',
          accountLabel: outcome.accountLabel,
          accountAddress: outcome.accountAddress,
          allowRetry: false,
        }
      }
      if (kind === 'signIn') {
        return {
          attemptId,
          kind,
          status: 'success',
          variant: 'success',
          labelKey: 'feedback.signInSuccess',
          allowRetry: false,
        }
      }
      if (kind === 'signMessage') {
        return {
          attemptId,
          kind,
          status: 'success',
          variant: 'success',
          labelKey: 'feedback.signSuccess',
          descriptionKey: 'feedback.signSuccessDesc',
          detail: outcome.detail,
          allowRetry: false,
        }
      }
      return {
        attemptId,
        kind,
        status: 'success',
        variant: 'success',
        labelKey: 'feedback.txSuccess',
        descriptionKey: 'feedback.txSuccessDesc',
        detail: outcome.detail,
        allowRetry: false,
      }
    case 'canceled':
      if (kind === 'connect') {
        return {
          attemptId,
          kind,
          status: 'canceled',
          variant: 'warning',
          labelKey: 'feedback.connectCanceled',
          descriptionKey: 'feedback.connectCanceledDesc',
          allowRetry: true,
        }
      }
      if (kind === 'signTransaction') {
        return {
          attemptId,
          kind,
          status: 'canceled',
          variant: 'warning',
          labelKey: 'feedback.txCanceled',
          descriptionKey: 'feedback.txCanceledDesc',
          allowRetry: false,
        }
      }
      return {
        attemptId,
        kind,
        status: 'canceled',
        variant: 'warning',
        labelKey: 'feedback.signCanceled',
        descriptionKey: 'feedback.signCanceledDesc',
        allowRetry: false,
      }
    case 'error':
      if (kind === 'connect') {
        return {
          attemptId,
          kind,
          status: 'error',
          variant: 'danger',
          labelKey: 'feedback.connectFailed',
          descriptionText: outcome.errorMessage,
          allowRetry: true,
        }
      }
      if (kind === 'signTransaction') {
        return {
          attemptId,
          kind,
          status: 'error',
          variant: 'danger',
          labelKey: 'feedback.txFailed',
          descriptionText: outcome.errorMessage,
          allowRetry: false,
        }
      }
      return {
        attemptId,
        kind,
        status: 'error',
        variant: 'danger',
        labelKey: 'feedback.signFailed',
        descriptionText: outcome.errorMessage,
        allowRetry: false,
      }
  }
}

/**
 * Settle an attempt from its promise outcome. Returns the toast to show,
 * or null when the attempt is unknown or its outcome was already
 * reported (e.g. by the foreground planner) — an attempt never reports
 * twice.
 */
export function settleWalletAttempt(
  state: WalletFeedbackState,
  attemptId: string,
  outcome: WalletAttemptOutcome,
): { plan: WalletToastPlan | null; state: WalletFeedbackState } {
  const pending = state.pending[attemptId]
  if (!pending || state.shown[attemptId]) {
    return { plan: null, state }
  }
  const nextPending = { ...state.pending }
  delete nextPending[attemptId]
  return {
    plan: planForOutcome(attemptId, pending.kind, outcome),
    state: { ...state, pending: nextPending, shown: { ...state.shown, [attemptId]: true } },
  }
}

export interface ForegroundSnapshot {
  accountPresent: boolean
  accountLabel?: string
  accountAddress?: string
}

/**
 * Decide feedback when the app returns to the foreground (or the account
 * state changes) while attempts are still pending — the case where the
 * wallet app swallowed the promise result. A pending connect is judged
 * from the real session state: an account means it connected, no account
 * after the grace window means it did not. A pending sign attempt cannot
 * be judged from session state, so after the grace window it is reported
 * as interrupted (never as a fake success or failure). Attempts inside
 * the grace window are deferred, not reported.
 */
export function planForegroundFeedback(
  state: WalletFeedbackState,
  snapshot: ForegroundSnapshot,
  now: number,
): { deferredAttemptIds: string[]; plans: WalletToastPlan[]; state: WalletFeedbackState } {
  const plans: WalletToastPlan[] = []
  const deferredAttemptIds: string[] = []
  let pending = state.pending
  let shown = state.shown
  let changed = false

  const markForeground = (attemptId: string, attempt: PendingAttempt) => {
    pending = { ...pending, [attemptId]: { ...attempt, foregroundAt: now } }
    changed = true
  }
  const resolve = (attemptId: string, plan: WalletToastPlan) => {
    const nextPending = { ...pending }
    delete nextPending[attemptId]
    pending = nextPending
    shown = { ...shown, [attemptId]: true }
    changed = true
    plans.push(plan)
  }

  for (const [attemptId, attempt] of Object.entries(state.pending)) {
    if (shown[attemptId]) {
      continue
    }
    if (attempt.kind === 'connect' && snapshot.accountPresent) {
      resolve(attemptId, {
        attemptId,
        kind: 'connect',
        status: 'success',
        variant: 'success',
        labelKey: 'feedback.connectSuccess',
        descriptionKey: 'feedback.connectSuccessDesc',
        accountLabel: snapshot.accountLabel,
        accountAddress: snapshot.accountAddress,
        allowRetry: false,
      })
      continue
    }
    if (attempt.foregroundAt === undefined) {
      markForeground(attemptId, attempt)
      deferredAttemptIds.push(attemptId)
      continue
    }
    if (now - attempt.foregroundAt < WALLET_FEEDBACK_FOREGROUND_GRACE_MS) {
      deferredAttemptIds.push(attemptId)
      continue
    }
    if (attempt.kind === 'connect') {
      resolve(attemptId, {
        attemptId,
        kind: 'connect',
        status: 'noResult',
        variant: 'warning',
        labelKey: 'feedback.connectFailed',
        descriptionKey: 'feedback.connectNoResultDesc',
        allowRetry: false,
      })
    } else {
      resolve(attemptId, {
        attemptId,
        kind: attempt.kind,
        status: 'interrupted',
        variant: 'warning',
        labelKey: 'feedback.signInterrupted',
        descriptionKey: 'feedback.signInterruptedDesc',
        allowRetry: false,
      })
    }
  }

  return { deferredAttemptIds, plans, state: changed ? { ...state, pending, shown } : state }
}

function getErrorCode(error: unknown) {
  if (error !== null && typeof error === 'object' && 'code' in error) {
    return String(error.code)
  }
  return ''
}

function getNestedErrorCode(error: unknown) {
  if (error !== null && typeof error === 'object') {
    // @solana/errors errors carry the numeric code in context.__code.
    const context = (error as { context?: unknown }).context
    if (context !== null && typeof context === 'object' && '__code' in context) {
      return String((context as { __code: unknown }).__code)
    }
  }
  return ''
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  if (error !== null && typeof error === 'object' && 'message' in error) {
    return String(error.message)
  }
  return typeof error === 'string' ? error : ''
}

// Mobile Wallet Adapter protocol codes for a request the user
// refused (finding N56): ERROR_NOT_SIGNED (-3) and
// ERROR_NOT_SUBMITTED (-4) are the wallet answering the JSON-RPC
// request with an error instead of a signature — a dismissal, not a
// failure. The other protocol codes (-1 authorization failed, -2
// invalid payloads, -5 too many payloads) stay real errors.
const MWA_USER_REFUSAL_CODES = [-3, -4]

// Cancellation phrasings, matched against the lowercased message
// (finding N56): the original classifier knew only 'user rejected',
// so the same dismissal worded by another wallet ('rejected by
// user', 'user declined', 'user cancelled', …) fell through to the
// failure banner with a retry offer. The list stays specific —
// every entry names the user or the request as what was refused —
// so genuine failures keep reading 'error', and the transaction
// classes in wallet-error-message are untouched.
const CANCELLATION_PHRASES = [
  'cancellationexception',
  'local association cancelled by user',
  'user rejected',
  'rejected by user',
  'rejected the request',
  'request rejected',
  'user declined',
  'declined by user',
  'user cancelled',
  'user canceled',
  'cancelled by user',
  'canceled by user',
]

/**
 * Classify a wallet rejection: a dismissal by the user (or a canceled
 * local association) is 'canceled'; anything else is a real 'error'.
 * Shared by every attempt kind so a dismissed Solflare prompt reads the
 * same everywhere.
 */
export function classifyWalletError(error: unknown): 'canceled' | 'error' {
  const code = getErrorCode(error)
  const nestedCode = getNestedErrorCode(error)
  const message = getErrorMessage(error).toLowerCase()

  return code === 'ERROR_ASSOCIATION_CANCELLED' ||
    code === 'Session not established: Local association cancelled by user' ||
    MWA_USER_REFUSAL_CODES.includes(Number(code)) ||
    MWA_USER_REFUSAL_CODES.includes(Number(nestedCode)) ||
    CANCELLATION_PHRASES.some((phrase) => message.includes(phrase))
    ? 'canceled'
    : 'error'
}
