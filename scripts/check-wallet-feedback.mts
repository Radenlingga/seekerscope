// Offline checks for the wallet-attempt feedback planner (v1.3.7,
// real-device finding). Run with:
//   node scripts/check-wallet-feedback.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// On a real phone (Solflare), a successful connect and a completed
// signature produced no notification at all: the connect handler only
// toasted errors, nothing re-checked the session when the app returned
// to the foreground, and a promise swallowed by the wallet app left
// screens stuck on "Waiting for wallet...". The pure planner in
// src/features/wallet/util/wallet-feedback.ts decides the single toast
// each attempt ends with; these checks pin that behavior down.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const {
  WALLET_FEEDBACK_FOREGROUND_GRACE_MS,
  beginWalletAttempt,
  classifyWalletError,
  createWalletFeedbackState,
  hasPendingWalletAttempt,
  planForegroundFeedback,
  settleWalletAttempt,
} = await import('../src/features/wallet/util/wallet-feedback.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const GRACE = WALLET_FEEDBACK_FOREGROUND_GRACE_MS

// --- Settled attempts report exactly once -------------------------------
check('a settled connect success plans one success toast with the wallet identity', () => {
  let state = createWalletFeedbackState()
  const begun = beginWalletAttempt(state, 'connect')
  state = begun.state
  const { plan, state: settled } = settleWalletAttempt(state, begun.attemptId, {
    accountAddress: '8x3fJk2ExampleAddress1111111111111111',
    accountLabel: 'Solflare',
    status: 'success',
  })
  assert.equal(plan?.status, 'success')
  assert.equal(plan?.variant, 'success')
  assert.equal(plan?.labelKey, 'feedback.connectSuccess')
  assert.equal(plan?.accountLabel, 'Solflare')
  assert.equal(plan?.allowRetry, false)
  // A second settle of the same attempt reports nothing.
  const again = settleWalletAttempt(settled, begun.attemptId, { status: 'success' })
  assert.equal(again.plan, null)
})

check('a dismissed wallet prompt classifies and plans as canceled, an ordinary failure as error', () => {
  assert.equal(classifyWalletError({ code: 'ERROR_ASSOCIATION_CANCELLED' }), 'canceled')
  assert.equal(classifyWalletError(new Error('Local association cancelled by user')), 'canceled')
  assert.equal(classifyWalletError(new Error('Socket closed')), 'error')

  // Finding N56 (Accio's exact fixtures): the MWA protocol refusal
  // codes and the cancellation phrasings other wallets use all read
  // as dismissals, not failures.
  for (const phrase of [
    'Transaction rejected by user',
    'Request rejected',
    'rejected by user',
    'The user has rejected the request',
    'User declined',
    'User cancelled',
  ]) {
    assert.equal(classifyWalletError(new Error(phrase)), 'canceled', `"${phrase}" is a dismissal`)
  }
  for (const shape of [
    { code: -3 },
    { code: -4 },
    { code: '-3' },
    { code: '-4' },
    { context: { __code: -3 } },
    { context: { __code: -4 } },
  ]) {
    assert.equal(classifyWalletError(shape), 'canceled', 'an MWA refusal code is a dismissal')
  }
  // The neighbouring protocol codes and genuine failures stay errors.
  for (const shape of [{ code: -1 }, { code: -2 }, { code: -5 }, { context: { __code: -1 } }]) {
    assert.equal(classifyWalletError(shape), 'error', 'a non-refusal protocol code stays an error')
  }
  assert.equal(classifyWalletError(new Error('insufficient lamports')), 'error')
  assert.equal(classifyWalletError(new Error('blockhash not found')), 'error')

  let state = createWalletFeedbackState()
  const begun = beginWalletAttempt(state, 'signMessage')
  state = begun.state
  const canceled = settleWalletAttempt(state, begun.attemptId, { status: 'canceled' })
  assert.equal(canceled.plan?.status, 'canceled')
  assert.equal(canceled.plan?.variant, 'warning')
  assert.equal(canceled.plan?.labelKey, 'feedback.signCanceled')

  const begun2 = beginWalletAttempt(canceled.state, 'signTransaction')
  const errored = settleWalletAttempt(begun2.state, begun2.attemptId, {
    errorMessage: 'blockhash not found',
    status: 'error',
  })
  assert.equal(errored.plan?.status, 'error')
  assert.equal(errored.plan?.variant, 'danger')
  assert.equal(errored.plan?.labelKey, 'feedback.txFailed')
  assert.equal(errored.plan?.descriptionText, 'blockhash not found')
})

// --- Foreground reconciliation ------------------------------------------
check('foreground with a pending connect and a live session reports connected, once', () => {
  let state = createWalletFeedbackState()
  const begun = beginWalletAttempt(state, 'connect')
  state = begun.state
  const first = planForegroundFeedback(
    state,
    { accountAddress: '8x3fJk2ExampleAddress1111111111111111', accountLabel: 'Solflare', accountPresent: true },
    10_000,
  )
  assert.equal(first.plans.length, 1)
  assert.equal(first.plans[0]?.status, 'success')
  assert.equal(first.plans[0]?.accountLabel, 'Solflare')
  // Already reported: a later foreground pass stays silent.
  const second = planForegroundFeedback(first.state, { accountPresent: true }, 20_000)
  assert.equal(second.plans.length, 0)
  // And the promise settling late cannot report a second time.
  const late = settleWalletAttempt(first.state, begun.attemptId, { status: 'success' })
  assert.equal(late.plan, null)
})

check('foreground with a pending connect and no session defers inside the grace window, then reports no result', () => {
  let state = createWalletFeedbackState()
  const begun = beginWalletAttempt(state, 'connect')
  state = begun.state
  const t0 = 50_000
  const first = planForegroundFeedback(state, { accountPresent: false }, t0)
  assert.equal(first.plans.length, 0)
  assert.deepEqual(first.deferredAttemptIds, [begun.attemptId])
  const insideGrace = planForegroundFeedback(first.state, { accountPresent: false }, t0 + GRACE - 1)
  assert.equal(insideGrace.plans.length, 0)
  assert.deepEqual(insideGrace.deferredAttemptIds, [begun.attemptId])
  const afterGrace = planForegroundFeedback(insideGrace.state, { accountPresent: false }, t0 + GRACE)
  assert.equal(afterGrace.plans.length, 1)
  assert.equal(afterGrace.plans[0]?.status, 'noResult')
  assert.equal(afterGrace.plans[0]?.labelKey, 'feedback.connectFailed')
  // Reported once: nothing more on later passes.
  const later = planForegroundFeedback(afterGrace.state, { accountPresent: false }, t0 + GRACE + 60_000)
  assert.equal(later.plans.length, 0)
})

check('a session landing inside the grace window still reports connected, not failed', () => {
  let state = createWalletFeedbackState()
  const begun = beginWalletAttempt(state, 'connect')
  state = begun.state
  const t0 = 90_000
  const first = planForegroundFeedback(state, { accountPresent: false }, t0)
  assert.equal(first.plans.length, 0)
  const landed = planForegroundFeedback(
    first.state,
    { accountLabel: 'Phantom', accountPresent: true },
    t0 + GRACE - 500,
  )
  assert.equal(landed.plans.length, 1)
  assert.equal(landed.plans[0]?.status, 'success')
  assert.equal(landed.plans[0]?.accountLabel, 'Phantom')
})

check('foreground with a pending sign attempt defers, then reports interrupted — never a fake outcome', () => {
  let state = createWalletFeedbackState()
  const begun = beginWalletAttempt(state, 'signTransaction')
  state = begun.state
  const t0 = 130_000
  // Session state says nothing about a signature: even with an account
  // present the attempt is only deferred, never "successful".
  const first = planForegroundFeedback(state, { accountPresent: true }, t0)
  assert.equal(first.plans.length, 0)
  assert.deepEqual(first.deferredAttemptIds, [begun.attemptId])
  const afterGrace = planForegroundFeedback(first.state, { accountPresent: true }, t0 + GRACE)
  assert.equal(afterGrace.plans.length, 1)
  assert.equal(afterGrace.plans[0]?.status, 'interrupted')
  assert.equal(afterGrace.plans[0]?.labelKey, 'feedback.signInterrupted')
  // A promise settling after the interrupted report is suppressed.
  const late = settleWalletAttempt(afterGrace.state, begun.attemptId, { status: 'success' })
  assert.equal(late.plan, null)
})

// --- Connect attempts are single-flight (finding N47) -------------------
check('a second connect begin while one is pending allocates nothing', () => {
  let state = createWalletFeedbackState()
  const first = beginWalletAttempt(state, 'connect')
  assert.ok(first.attemptId)
  state = first.state
  const second = beginWalletAttempt(state, 'connect')
  assert.equal(second.attemptId, null, 'the duplicate begin gets no attempt id')
  assert.equal(second.state, state, 'the refused begin leaves the state untouched')
  assert.deepEqual(Object.keys(second.state.pending), [first.attemptId], 'still exactly one pending connect')
  // The one running attempt still settles and reports, exactly once.
  const settled = settleWalletAttempt(second.state, first.attemptId, { status: 'success' })
  assert.equal(settled.plan?.status, 'success')
  // And once it has settled, a fresh connect may begin again.
  const third = beginWalletAttempt(settled.state, 'connect')
  assert.ok(third.attemptId)
  assert.notEqual(third.attemptId, first.attemptId)
})

check('the single-flight guard is connect-only: other kinds still allocate over a pending attempt', () => {
  let state = createWalletFeedbackState()
  const connect = beginWalletAttempt(state, 'connect')
  state = connect.state
  const sign = beginWalletAttempt(state, 'signMessage')
  assert.ok(sign.attemptId, 'a sign begin is not blocked by the pending connect')
  const sign2 = beginWalletAttempt(sign.state, 'signMessage')
  assert.ok(sign2.attemptId, 'a second sign begin still allocates')
  assert.notEqual(sign2.attemptId, sign.attemptId)
})

check('hasPendingWalletAttempt reads the pending table per kind', () => {
  const state = createWalletFeedbackState()
  assert.equal(hasPendingWalletAttempt(state, 'connect'), false)
  const begun = beginWalletAttempt(state, 'connect')
  assert.equal(hasPendingWalletAttempt(begun.state, 'connect'), true)
  assert.equal(hasPendingWalletAttempt(begun.state, 'signMessage'), false)
})

check('foreground with nothing pending plans nothing', () => {
  const state = createWalletFeedbackState()
  const result = planForegroundFeedback(state, { accountPresent: false }, 0)
  assert.equal(result.plans.length, 0)
  assert.equal(result.deferredAttemptIds.length, 0)
})

console.log(`\n${passed} wallet-feedback checks passed`)
