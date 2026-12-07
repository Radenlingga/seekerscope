// Offline checks for the shared wallet/transaction error mapping.
// Run with:
//   node scripts/check-wallet-error-message.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N39 (Accio): the friendly error mapping from N29 was
// installed only on the Swap screen. classifySwapError had exactly
// one importer, while Send (the other money path), the account
// screen and the tools screens (sign in, sign message, sign
// transaction, and the shared tools action card) still rendered the
// raw SDK error through formatError — a 0 SOL user trying to SEND a
// token still got the fee-payer decode instructions. The mapping
// now lives in the shared pure helper classifyWalletTxError
// (src/features/wallet/util/wallet-error-message.ts);
// classifySwapError delegates to it, and Send, the account screen
// and the tools surfaces classify through friendlyWalletErrorKey
// into the shared dictionary pair (wallet.insufficientSol /
// wallet.failedGeneric, all eight dictionaries), while user
// cancellation stays with classifyWalletError, asked first as
// before.
//
// The matching is precise, not the N29 loose net (same finding,
// second half): the old `includes('insufficient')` accused the user
// of lacking SOL for "insufficient liquidity" and "insufficient
// output amount" (slippage / thin pools) and missed the classic
// runtime phrase "Attempt to debit an account but found no record
// of a prior credit". These checks pin the exact class both ways,
// the agreement between the shared classifier and the swap name for
// it, the cancellation split, the two dictionary keys in all eight
// dictionaries, and the wiring on every surface that used to print
// formatError for a transaction/wallet error.
//
// Finding N55 (Accio, same contract, four surfaces the N39 round
// missed): the Activity and Balance banners still rendered
// formatError under hardcoded English titles, the swap quote banner
// still rendered the raw quote error (a carve-out an older check
// pinned as deliberate), and the shared connect handler still fed
// formatError into the toast outcome — whose presenter renders the
// raw descriptionText before any dictionary key, so a connect
// failure could show the full SDK decode sentence. All four now
// classify through this shared mapping, the two banner titles are
// dictionary keys, formatError survives only as a logs-only helper
// with no caller left in src, and the stale/subtitle/date sentences
// on those screens are dictionary keys in all eight languages.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { classifyWalletTxError, friendlyWalletErrorKey } =
  await import('../src/features/wallet/util/wallet-error-message.ts')
const { classifySwapError } = await import('../src/features/swap/util/swap-error-message.ts')
const { classifyWalletError } = await import('../src/features/wallet/util/wallet-feedback.ts')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

check('the fee-payer-missing family classifies as insufficient SOL in every carrier shape', () => {
  const phoneText = new Error(
    'Solana error #5663008; Decode this error by running `npx @solana/errors decode -- 5663008`',
  )
  assert.equal(classifyWalletTxError(phoneText), 'insufficientSol')
  assert.equal(classifyWalletTxError({ code: 5663008, message: 'failed' }), 'insufficientSol')
  assert.equal(classifyWalletTxError({ code: '5663008', message: 'failed' }), 'insufficientSol')
  assert.equal(classifyWalletTxError({ context: { __code: 5663008 }, message: 'failed' }), 'insufficientSol')
  assert.equal(
    classifyWalletTxError(new Error('Transaction failed to decompile: fee payer missing')),
    'insufficientSol',
  )
})

check('the exact SOL-shortage phrases classify as insufficient SOL', () => {
  assert.equal(classifyWalletTxError(new Error('insufficient lamports')), 'insufficientSol')
  assert.equal(classifyWalletTxError(new Error('Insufficient funds for fee')), 'insufficientSol')
  assert.equal(classifyWalletTxError('insufficient balance'), 'insufficientSol')
  assert.equal(
    classifyWalletTxError(new Error('Attempt to debit an account but found no record of a prior credit')),
    'insufficientSol',
  )
})

check('insufficient alone is not enough: liquidity, output and program errors stay generic', () => {
  assert.equal(classifyWalletTxError(new Error('insufficient liquidity')), 'generic')
  assert.equal(classifyWalletTxError(new Error('insufficient output amount')), 'generic')
  assert.equal(classifyWalletTxError(new Error('custom program error: 0x1771')), 'generic')
  assert.equal(classifyWalletTxError(new Error('custom program error: 0x1')), 'generic')
  assert.equal(classifyWalletTxError(new Error('blockhash not found')), 'generic')
  assert.equal(classifyWalletTxError(null), 'generic')
  assert.equal(classifyWalletTxError(undefined), 'generic')
  assert.equal(classifyWalletTxError({}), 'generic')
})

check('the shared classifier and the swap classifier agree on every shape', () => {
  const shapes: unknown[] = [
    new Error('Solana error #5663008; Decode this error by running `npx @solana/errors decode -- 5663008`'),
    { code: 5663008, message: 'failed' },
    { context: { __code: 5663008 }, message: 'failed' },
    new Error('Transaction failed to decompile: fee payer missing'),
    new Error('insufficient lamports'),
    new Error('Insufficient funds for fee'),
    'insufficient balance',
    new Error('Attempt to debit an account but found no record of a prior credit'),
    new Error('insufficient liquidity'),
    new Error('insufficient output amount'),
    new Error('custom program error: 0x1771'),
    new Error('custom program error: 0x1'),
    new Error('blockhash not found'),
    'a plain string failure',
    null,
    undefined,
    {},
  ]
  for (const shape of shapes) {
    assert.equal(classifyWalletTxError(shape), classifySwapError(shape), 'both names give the same kind')
  }
})

check('cancellation still belongs to classifyWalletError, and the shared classifier does not claim it', () => {
  assert.equal(classifyWalletError({ code: 'ERROR_ASSOCIATION_CANCELLED' }), 'canceled')
  assert.equal(classifyWalletError(new Error('user rejected the request')), 'canceled')
  assert.equal(classifyWalletError(new Error('android.security.KeyStoreException: CancellationException')), 'canceled')
  // The transaction classifier is only asked after cancellation is
  // ruled out; on its own it reads those shapes as generic failures.
  assert.equal(classifyWalletTxError(new Error('user rejected the request')), 'generic')
})

check('friendlyWalletErrorKey maps the kinds to the shared dictionary pair', () => {
  assert.equal(friendlyWalletErrorKey(new Error('insufficient lamports')), 'wallet.insufficientSol')
  assert.equal(friendlyWalletErrorKey(new Error('blockhash not found')), 'wallet.failedGeneric')
})

const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
const localesSource = readFileSync(
  new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
  'utf8',
)

check('the two shared keys carry a real translation in all eight dictionaries', () => {
  for (const key of ['wallet.failedGeneric', 'wallet.insufficientSol']) {
    assert.equal((i18nSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 2, `en + id carry ${key}`)
    assert.equal(
      (localesSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length,
      6,
      `the six locale dictionaries carry ${key}`,
    )
    const values = [...(i18nSource + localesSource).matchAll(new RegExp(`'${key}':\\s*'([^']+)'`, 'g'))].map(
      (m) => m[1],
    )
    assert.equal(values.length, 8, `one ${key} sentence per dictionary`)
    assert.ok(
      values.every((value) => value.trim().length > 0),
      `no dictionary leaves ${key} blank`,
    )
  }
})

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const sendSource = read('../src/features/send/send-feature-entry.tsx')
const accountSource = read('../src/features/wallet/wallet-feature-account.tsx')
const signInSource = read('../src/features/tools/tools-feature-sign-in.tsx')
const signMessageSource = read('../src/features/tools/tools-feature-sign-message.tsx')
const signTransactionSource = read('../src/features/tools/tools-feature-sign-transaction.tsx')
const actionCardSource = read('../src/features/tools/ui/tools-ui-action-card.tsx')
const swapErrorSource = read('../src/features/swap/util/swap-error-message.ts')
const activitySource = read('../src/features/wallet/wallet-feature-activity.tsx')
const balanceSource = read('../src/features/wallet/wallet-feature-balance.tsx')
const connectButtonSource = read('../src/features/wallet/ui/wallet-ui-connect-button.tsx')

check('the swap classifier delegates to the one shared implementation', () => {
  assert.ok(swapErrorSource.includes('classifyWalletTxError'), 'swap-error-message builds on the shared classifier')
  assert.ok(
    swapErrorSource.includes("from '@/features/wallet/util/wallet-error-message'"),
    'the delegation imports the shared util',
  )
})

check('Send speaks the friendly sentence on the banner and the toast, never the raw error', () => {
  assert.ok(sendSource.includes('const errorText = t(friendlyWalletErrorKey(error))'), 'the send catch classifies once')
  assert.ok(sendSource.includes('setSendError(errorText)'), 'the banner speaks the mapped sentence')
  assert.ok(sendSource.includes('errorMessage: errorText'), 'the toast speaks the same mapped sentence')
  assert.ok(!sendSource.includes('formatError'), 'formatError is gone from the send screen')
})

check('the account screen speaks the friendly sentence on every wallet error surface', () => {
  assert.ok(accountSource.includes('description: t(friendlyWalletErrorKey(error))'), 'the disconnect toast classifies')
  assert.ok(
    accountSource.includes('const errorText = t(friendlyWalletErrorKey(error))'),
    'the sign catch classifies once',
  )
  assert.ok(accountSource.includes('setSignNote(errorText)'), 'the inline note speaks the mapped sentence')
  assert.ok(accountSource.includes('errorMessage: errorText'), 'the toast speaks the same mapped sentence')
  assert.ok(!accountSource.includes('formatError'), 'formatError is gone from the account screen')
})

check('the tools surfaces speak the friendly sentence, never the raw error', () => {
  for (const [name, source] of [
    ['sign in', signInSource],
    ['sign message', signMessageSource],
    ['sign transaction', signTransactionSource],
  ] as const) {
    assert.ok(
      source.includes('errorMessage: t(friendlyWalletErrorKey(error))'),
      `the ${name} toast classifies through the shared mapping`,
    )
    assert.ok(!source.includes('formatError'), `formatError is gone from the ${name} screen`)
  }
  assert.ok(
    actionCardSource.includes('description: t(friendlyWalletErrorKey(error))'),
    'the shared action card classifies the rethrown error for its inline alert',
  )
  assert.ok(!actionCardSource.includes('formatError'), 'formatError is gone from the action card')
})

check('the activity and balance banners classify and speak localized titles (finding N55)', () => {
  assert.ok(
    activitySource.includes('description={t(friendlyWalletErrorKey(activity.error))}'),
    'the activity banner classifies its error',
  )
  assert.ok(activitySource.includes("title={t('wallet.activityLoadFailed')}"), 'the activity banner title is a key')
  assert.ok(!activitySource.includes('formatError'), 'formatError is gone from the activity screen')
  assert.ok(!activitySource.includes('title="Activity error"'), 'the hardcoded activity title is gone')
  assert.ok(
    balanceSource.includes('description={t(friendlyWalletErrorKey(balance.error))}'),
    'the balance banner classifies its error',
  )
  assert.ok(balanceSource.includes("title={t('wallet.balanceLoadFailed')}"), 'the balance banner title is a key')
  assert.ok(!balanceSource.includes('formatError'), 'formatError is gone from the balance card')
  assert.ok(!balanceSource.includes('title="Balance error"'), 'the hardcoded balance title is gone')
})

check('the connect toast classifies instead of feeding raw SDK text to the presenter (finding N55)', () => {
  assert.ok(
    connectButtonSource.includes('errorMessage: t(friendlyWalletErrorKey(error))'),
    'the connect outcome carries the friendly sentence',
  )
  assert.ok(!connectButtonSource.includes('formatError'), 'formatError is gone from the connect button')
})

check('no source file renders formatError anywhere (finding N55)', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`
      return entry.isDirectory() ? walk(path) : [path]
    })
  const offenders = walk(new URL('../src', import.meta.url).pathname)
    .filter((path) => /\.(ts|tsx)$/.test(path) && !path.endsWith('util/format-error.tsx'))
    .filter((path) => readFileSync(path, 'utf8').includes('formatError('))
  assert.deepEqual(offenders, [], 'formatError( survives only inside its own logs-only helper')
})

check('the N55 sentences carry a real translation in all eight dictionaries', () => {
  for (const key of [
    'wallet.activityLoadFailed',
    'wallet.balanceLoadFailed',
    'wallet.activityStale',
    'wallet.balanceStale',
    'wallet.unknownDate',
    'wallet.timeUnavailable',
  ]) {
    assert.equal((i18nSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 2, `en + id carry ${key}`)
    assert.equal(
      (localesSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length,
      6,
      `the six locale dictionaries carry ${key}`,
    )
    const values = [...(i18nSource + localesSource).matchAll(new RegExp(`'${key}':\\s*'([^']+)'`, 'g'))].map(
      (m) => m[1],
    )
    assert.equal(values.length, 8, `one ${key} sentence per dictionary`)
    assert.ok(
      values.every((value) => value.trim().length > 0),
      `no dictionary leaves ${key} blank`,
    )
  }
  const subtitles = [...(i18nSource + localesSource).matchAll(/'wallet\.activitySubtitle':\s*'([^']+)'/g)].map(
    (m) => m[1],
  )
  assert.equal(subtitles.length, 8, 'one activity subtitle per dictionary')
  assert.ok(
    subtitles.every((value) => value.includes('{cluster}')),
    'every activity subtitle keeps the cluster placeholder',
  )
  assert.ok(
    activitySource.includes("t('wallet.activitySubtitle').replace('{cluster}', cluster.label)"),
    'the activity subtitle renders through the dictionary with its placeholder filled',
  )
  assert.ok(activitySource.includes("t('wallet.activityStale')"), 'the activity stale note is localized')
  assert.ok(balanceSource.includes("t('wallet.balanceStale')"), 'the balance stale note is localized')
  assert.ok(!activitySource.includes('Last known activity'), 'the hardcoded activity stale sentence is gone')
  assert.ok(!balanceSource.includes('Last known value'), 'the hardcoded balance stale sentence is gone')
})

await check('the Activity and Balance cards carry no hardcoded English left (sweep completion of N55)', () => {
  const activitySource = readFileSync(
    new URL('../src/features/wallet/wallet-feature-activity.tsx', import.meta.url),
    'utf8',
  )
  const balanceSource = readFileSync(
    new URL('../src/features/wallet/wallet-feature-balance.tsx', import.meta.url),
    'utf8',
  )
  for (const literal of [
    '>Activity<',
    'Refresh activity',
    'Loading activity...',
    'Unable to load activity.',
    'No recent activity found.',
    "'Failed'",
    "'Success'",
    "'Confirmed'",
    "'Pending'",
    'Slot {',
    'Open transaction',
    'Opens this transaction',
  ]) {
    assert.ok(!activitySource.includes(literal), `activity screen: '${literal}' is gone`)
  }
  for (const key of [
    'wallet.activityTitle',
    'wallet.refreshActivity',
    'wallet.loadingActivity',
    'wallet.activityUnavailable',
    'wallet.noActivity',
    'wallet.statusFailed',
    'wallet.statusSuccess',
    'wallet.statusConfirmed',
    'wallet.statusPending',
    'wallet.slotLabel',
    'wallet.openTransaction',
    'wallet.openInExplorerHint',
  ]) {
    assert.ok(activitySource.includes(`t('${key}')`), `activity screen uses ${key}`)
  }
  for (const literal of ['>Balance<', 'Refresh balance', "'Unable to load'", "'Loading...'"]) {
    assert.ok(!balanceSource.includes(literal), `balance card: '${literal}' is gone`)
  }
  for (const key of [
    'wallet.balanceTitle',
    'wallet.refreshBalance',
    'wallet.balanceUnavailable',
    'wallet.balanceLoading',
  ]) {
    assert.ok(balanceSource.includes(`t('${key}')`), `balance card uses ${key}`)
  }
  const swapSource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
  assert.ok(swapSource.includes("t('swap.swapButton')"), 'the swap button label comes from the dictionaries')
  assert.ok(!swapSource.includes('`Swap ${'), 'no hardcoded swap button template remains')
})

console.log(`\n${passed} wallet error message checks passed`)
