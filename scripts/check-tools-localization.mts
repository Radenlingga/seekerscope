// Offline checks for the Tools screens' localization. Run with:
//   node scripts/check-tools-localization.mts
// Exits non-zero on the first failed assertion.
//
// Sweep finding (this round's own re-audit): the Tools route is
// reachable from Settings (settings.walletActions links to
// /tools/wallet-actions), but the four wallet-action cards, the
// shared action card, and the Tools index still carried hardcoded
// English — titles, descriptions, button labels, the input
// placeholder, the working label, the failure suffix and every
// success result — the same defect class finding N55 cleared from
// the main screens. All of it now comes from the dictionaries
// (twenty tools.* keys in all eight). The sample payloads the
// cards pre-fill ("Hello Solana!" and friends) deliberately stay:
// they are user-editable content to be signed, not UI chrome.
// These checks pin the wiring and the dictionary coverage.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf8')

const TOOL_FEATURES = [
  '../src/features/tools/tools-feature-sign-in.tsx',
  '../src/features/tools/tools-feature-sign-message.tsx',
  '../src/features/tools/tools-feature-sign-transaction.tsx',
  '../src/features/tools/tools-feature-sign-and-send-transaction.tsx',
]

check('no tool card carries a hardcoded title, description or action label', () => {
  for (const file of TOOL_FEATURES) {
    const source = read(file)
    assert.ok(!/title="/.test(source), `${file}: no literal title prop`)
    assert.ok(!/description="/.test(source), `${file}: no literal description prop`)
    assert.ok(!/actionLabel="/.test(source), `${file}: no literal action label prop`)
    assert.ok(source.includes("t('tools."), `${file}: the card text comes from the dictionaries`)
  }
})

check('the shared action card localizes its placeholder, working label and failure title', () => {
  const source = read('../src/features/tools/ui/tools-ui-action-card.tsx')
  assert.ok(source.includes("t('tools.textPlaceholder')"), 'the input placeholder is a dictionary key')
  assert.ok(source.includes("t('tools.working')"), 'the working label is a dictionary key')
  assert.ok(source.includes("t('tools.actionFailed')"), 'the failure title is a dictionary template')
  assert.ok(!source.includes('`${title} failed`'), 'no English failure suffix is concatenated')
  assert.ok(!source.includes("'Working...'"), 'no hardcoded working label remains')
})

check('the Tools index renders its card from dictionary keys', () => {
  const source = read('../src/features/tools/tools-feature-entry.tsx')
  assert.ok(source.includes("titleKey: 'tools.walletActions'"), 'the index card title is a key')
  assert.ok(source.includes("descriptionKey: 'tools.walletActionsDesc'"), 'the index card description is a key')
  assert.ok(!source.includes('Wallet actions'), 'no hardcoded index title remains')
})

check('all twenty tools keys exist in all eight dictionaries', () => {
  const i18nSource = read('../src/features/shell/data-access/i18n.ts')
  const localesSource = read('../src/features/shell/data-access/i18n-locales.ts')
  const keys = [
    'tools.actionFailed',
    'tools.messageSigned',
    'tools.signAndSend',
    'tools.signAndSendDesc',
    'tools.signIn',
    'tools.signInDesc',
    'tools.signMessage',
    'tools.signMessageDesc',
    'tools.signTransaction',
    'tools.signTransactionDesc',
    'tools.signatureDesc',
    'tools.signedIn',
    'tools.signedInDesc',
    'tools.signedPayloadDesc',
    'tools.textPlaceholder',
    'tools.transactionSent',
    'tools.transactionSigned',
    'tools.walletActions',
    'tools.walletActionsDesc',
    'tools.working',
  ]
  for (const key of keys) {
    assert.equal((i18nSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 2, `en + id carry ${key}`)
    assert.equal((localesSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 6, `the six locales carry ${key}`)
  }
})

console.log(`\n${passed} tools localization checks passed`)
