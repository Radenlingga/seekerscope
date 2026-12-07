// Offline checks for the late-settle staleness guard. Run with:
//   node scripts/check-attempt-staleness.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N65 (finding F5-2 of pre-build check 5, proven by exact
// code traces): the foreground watcher's "interrupted" release —
// the designed escape from the MWA swallowed-result case — assumes
// the underlying promise is dead. It is not guaranteed to be. When
// the wallet result landed late, the released attempt's
// continuation still wrote into its screen: on Swap, attempt A's
// late success posted A's banner during attempt B and A's finally
// re-enabled the button mid-B; on Send, A's late success cleared
// the amount the user had re-typed after the release. The fix tags
// every continuation with its attempt id: a screen write happens
// only while isTrackedWalletAttemptCurrent holds — the attempt is
// still the one the screen's ref holds AND still pending in the
// feedback store (the watcher settle removes it from pending at
// once; the ref clears a render later, so each half covers the
// other's lag). These checks drive the real store module through
// both traces behind a small model of the screens' own ref
// discipline, and pin the screens' wiring.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { WALLET_FEEDBACK_FOREGROUND_GRACE_MS: GRACE } = await import('../src/features/wallet/util/wallet-feedback.ts')
const {
  $walletFeedbackState,
  beginTrackedWalletAttempt,
  isTrackedWalletAttemptCurrent,
  isWalletAttemptPending,
  planForegroundWalletFeedback,
  settleTrackedWalletAttempt,
} = await import('../src/features/wallet/data-access/wallet-feedback-store.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

// A minimal model of a money screen's attempt bookkeeping,
// following the two screens' own rules in shape: begin stores the
// id in the ref; the feedback subscription clears the ref when its
// attempt leaves pending; a continuation writes only while the
// shared currency predicate holds for its attempt.
function modelScreen() {
  const ref: { current: string | undefined } = { current: undefined }
  return {
    ref,
    begin() {
      const attemptId = beginTrackedWalletAttempt('signTransaction')
      ref.current = attemptId
      return attemptId
    },
    onFeedbackState() {
      const attemptId = ref.current
      if (attemptId && !$walletFeedbackState.get().pending[attemptId]) {
        ref.current = undefined
      }
    },
    mayWrite(attemptId: string) {
      return isTrackedWalletAttemptCurrent(attemptId, ref.current)
    },
  }
}

// The watcher's release, exactly as it happens on device: the
// first foreground return marks the attempt, the second — past
// the grace window — settles it as interrupted.
function releaseAsInterrupted(attemptId: string) {
  planForegroundWalletFeedback({ accountPresent: true }, 10_000)
  const { plans } = planForegroundWalletFeedback({ accountPresent: true }, 10_000 + GRACE)
  const plan = plans.find((candidate) => candidate.attemptId === attemptId)
  assert.ok(plan, 'the watcher reports the released attempt')
  assert.equal(plan.status, 'interrupted', 'the release reports interrupted, never a fake outcome')
  assert.equal(plan.labelKey, 'feedback.signInterrupted', 'the interrupted warning is the report the user gets')
  return plan
}

check('swap trace: a released attempt cannot write during its successor, and reports no second toast', () => {
  const screen = modelScreen()
  const attemptA = screen.begin()
  assert.equal(screen.mayWrite(attemptA), true, 'a live attempt may write')

  releaseAsInterrupted(attemptA)
  screen.onFeedbackState()
  assert.equal(screen.ref.current, undefined, 'the release effect clears the ref')
  assert.equal(screen.mayWrite(attemptA), false, 'a released attempt may no longer write')

  const attemptB = screen.begin()
  assert.equal(screen.mayWrite(attemptB), true, 'the successor attempt may write')
  assert.equal(screen.mayWrite(attemptA), false, "the released attempt stays barred under its successor's ref")
  assert.equal(screen.ref.current, attemptB, "the released attempt's finally condition (ref still its own) is false")

  // Attempt A's promise resolves late, successfully, mid-B: its
  // banner write is barred above, and its settle call must not
  // produce a second report — the interrupted toast already spoke.
  const latePlan = settleTrackedWalletAttempt(attemptA, { detail: 'sig-a', status: 'success' })
  assert.equal(latePlan, null, 'a late settle of a reported attempt plans no second toast')

  // Attempt B settles through its own handler and reports once.
  assert.equal(screen.mayWrite(attemptB), true, 'the successor is still current at its own settle')
  const planB = settleTrackedWalletAttempt(attemptB, { detail: 'sig-b', status: 'success' })
  assert.equal(planB?.status, 'success')
  assert.equal(settleTrackedWalletAttempt(attemptB, { detail: 'sig-b', status: 'success' }), null)
  screen.onFeedbackState()
})

check('the pending half of the guard bars a late settle even before the release effect has run', () => {
  const screen = modelScreen()
  const attempt = screen.begin()
  releaseAsInterrupted(attempt)
  // No onFeedbackState: the ref still holds the released attempt,
  // exactly the render lag between the watcher settle and the
  // screen's subscription. The ref half alone would pass; the
  // pending half must not.
  assert.equal(screen.ref.current, attempt, 'the ref has not been cleared yet in this interleaving')
  assert.equal(isWalletAttemptPending(attempt), false, 'the watcher settle already took the attempt out of pending')
  assert.equal(screen.mayWrite(attempt), false, 'the continuation is barred by the pending half alone')
  screen.onFeedbackState()
})

check("send trace: a released attempt's late success leaves the re-typed amount and the newer attempt alone", () => {
  const screen = modelScreen()
  let amountText = '5'
  const attemptA = screen.begin()
  const sentAmountText = amountText

  releaseAsInterrupted(attemptA)
  screen.onFeedbackState()
  // The user edits the form for the next send, then presses again.
  amountText = '7'
  const attemptB = screen.begin()

  // Attempt A's promise resolves late: the guarded success block
  // (banner + amount clear) runs only for a current attempt, so
  // neither write happens and the re-typed amount survives.
  if (screen.mayWrite(attemptA)) {
    amountText = amountText === sentAmountText ? '' : amountText
  }
  assert.equal(amountText, '7', 'the re-typed amount is not wiped by the released attempt')
  assert.equal(
    settleTrackedWalletAttempt(attemptA, { detail: 'sig-a', status: 'success' }),
    null,
    'the released attempt reports no second toast',
  )

  // The newer attempt's own success still clears what IT sent:
  // the field still holds its press-time text, so it clears.
  const sentByB = amountText
  if (screen.mayWrite(attemptB)) {
    amountText = amountText === sentByB ? '' : amountText
  }
  assert.equal(amountText, '', "a live attempt's success clears the amount it sent")
  assert.equal(settleTrackedWalletAttempt(attemptB, { detail: 'sig-b', status: 'success' })?.status, 'success')
  screen.onFeedbackState()
})

check('a live attempt still writes and reports exactly once, on success and on error', () => {
  const screen = modelScreen()
  const attempt = screen.begin()
  assert.equal(screen.mayWrite(attempt), true)
  const plan = settleTrackedWalletAttempt(attempt, { detail: 'sig', status: 'success' })
  assert.equal(plan?.status, 'success', 'the normal path still reports its outcome')
  screen.onFeedbackState()
  assert.equal(screen.ref.current, undefined, 'the ref clears after a normal settle too')

  const failing = screen.begin()
  assert.equal(screen.mayWrite(failing), true)
  const errorPlan = settleTrackedWalletAttempt(failing, { errorMessage: 'boom', status: 'error' })
  assert.equal(errorPlan?.status, 'error')
  screen.onFeedbackState()
})

check('the screens wire the guard into their continuations', () => {
  const store = readFileSync(
    new URL('../src/features/wallet/data-access/wallet-feedback-store.ts', import.meta.url),
    'utf8',
  )
  assert.ok(store.includes('export function isTrackedWalletAttemptCurrent'), 'the store exports the shared predicate')
  assert.ok(
    store.includes('currentAttemptId === attemptId && isWalletAttemptPending(attemptId)'),
    'the predicate requires both the ref match and the pending match',
  )

  const swap = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
  const onSwap = swap.slice(swap.indexOf('const onSwap = async () => {'), swap.indexOf('// Reference-value witness'))
  assert.ok(onSwap.includes('if (isCurrentSwapAttempt(attemptId))'), 'the swap continuation guards its writes')
  assert.ok(
    onSwap.split('if (isCurrentSwapAttempt(attemptId))').length - 1 >= 2,
    'both the success and the error write are guarded',
  )
  assert.ok(
    onSwap.includes('if (swapAttemptRef.current === attemptId)'),
    'the finally releases the button only for the attempt that still owns the ref',
  )
  assert.ok(
    onSwap.includes('settleTrackedWalletAttempt(attemptId'),
    'the settle call still runs unguarded — it self-gates to no second toast',
  )

  const send = readFileSync(new URL('../src/features/send/send-feature-entry.tsx', import.meta.url), 'utf8')
  const handleSend = send.slice(send.indexOf('async function handleSend() {'), send.indexOf('function renderOption'))
  assert.ok(handleSend.includes('if (isCurrentSendAttempt(attemptId))'), 'the send continuation guards its writes')
  assert.ok(
    handleSend.split('if (isCurrentSendAttempt(attemptId))').length - 1 >= 2,
    'both the success and the error write are guarded',
  )
  assert.ok(handleSend.includes('const sentAmountText = amountText'), 'the sent amount text is captured at press time')
  assert.ok(
    handleSend.includes("setAmountText((current) => (current === sentAmountText ? '' : current))"),
    'the amount clear fires only while the field still holds the sent text',
  )
})

console.log(`\n${passed} attempt staleness checks passed`)
