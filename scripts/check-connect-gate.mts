// Offline checks for the connect gate's honest design. Run with:
//   node scripts/check-connect-gate.mts
// Exits non-zero on the first failed assertion.
//
// Finding N37: the gate listed the supported wallets as tappable
// rows, one per name, but every row ran the exact same generic MWA
// connect — no wallet publishes an MWA association baseUri a dApp
// could target, so Android decided which wallet app opened (the user
// tapped the Phantom row and Solflare opened). The user approved the
// honest design: one connect button running the existing handler
// (success / failure / cancel behaviour unchanged), and the named
// wallets below it as plain supported-wallet information — no
// per-row Pressable, no chevron, and the generic "Other" row gone
// because the button itself is the generic flow. These checks pin
// the single wired connect action, the absence of tappable rows,
// the new label keys in all eight dictionaries, and the supported
// list still rendering.
//
// Leftover from the artifact-notes round: the connect card's
// description (wallet.connectCardDesc, rendered under the gate)
// still promised "check any token" in all eight dictionaries
// after the token check itself was removed — the package.json
// half of that stale promise was fixed with the app config, and
// the dictionary half is pinned below: the key stays present and
// non-blank in all eight, and no language's text names a token
// check — or a token at all.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const gateSource = readFileSync(
  new URL('../src/features/wallet/wallet-feature-connect-gate.tsx', import.meta.url),
  'utf8',
)
const connectButtonSource = readFileSync(
  new URL('../src/features/wallet/ui/wallet-ui-connect-button.tsx', import.meta.url),
  'utf8',
)
const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
const localesSource = readFileSync(
  new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
  'utf8',
)

check('exactly one connect action, wired to the existing handler (N37)', () => {
  assert.ok(gateSource.includes('useMobileWallet()'), 'the gate still takes connect from the mobile wallet kit')
  assert.equal(
    (gateSource.match(/useConnectHandler\(connect\)/g) ?? []).length,
    1,
    'the shared connect handler is built exactly once',
  )
  assert.equal((gateSource.match(/onPress/g) ?? []).length, 1, 'one press target on the whole gate')
  assert.ok(gateSource.includes('onPress={onConnect}'), 'that press target runs the shared handler')
  assert.ok(gateSource.includes("{t('connect.button')}"), 'the button labels itself with the connect key')
})

check('no wallet row is tappable and the choose/other promises are gone', () => {
  assert.ok(!gateSource.includes('Pressable'), 'the gate renders no Pressable of its own')
  assert.ok(!gateSource.includes('chevron-forward'), 'no row wears a navigation chevron')
  assert.ok(!gateSource.includes("t('connect.choose')"), 'the "choose a wallet" heading is not rendered')
  assert.ok(!gateSource.includes("t('connect.other')"), 'the generic Other row is not rendered')
  assert.ok(!gateSource.includes('WalletOptionRow'), 'the old tappable row component is gone')
})

check('the supported wallets still render, as information rows without a press handler', () => {
  for (const name of ['Seed Vault Wallet', 'Phantom', 'Solflare', 'Backpack', 'Glow']) {
    assert.ok(gateSource.includes(`name: '${name}'`), `${name} stays on the supported list`)
  }
  for (const descKey of [
    'connect.seedVaultDesc',
    'connect.phantomDesc',
    'connect.solflareDesc',
    'connect.backpackDesc',
    'connect.glowDesc',
  ]) {
    assert.ok(gateSource.includes(descKey), `${descKey} still describes its wallet`)
  }
  assert.ok(gateSource.includes('SUPPORTED_WALLETS.map'), 'the list renders from the supported wallets table')
  assert.ok(
    gateSource.includes("t('connect.supported')"),
    'the section heading reads as supported wallets, not a choice',
  )
  const rowComponent = gateSource.slice(gateSource.indexOf('function SupportedWalletRow'))
  assert.ok(
    !rowComponent.slice(0, rowComponent.indexOf('export function')).includes('onPress'),
    'the row takes no press handler',
  )
})

check('the gate button renders disabled while a connect is in flight (finding N47)', () => {
  assert.ok(gateSource.includes('useConnectInFlight()'), 'the gate reads the in-flight state')
  assert.ok(gateSource.includes('disabled={connectInFlight}'), 'the connect button is disabled while an attempt runs')
})

check('the shared handler refuses a second session while a connect attempt is pending (finding N47)', () => {
  assert.ok(
    connectButtonSource.includes("beginTrackedWalletAttempt('connect')"),
    'the handler allocates through the tracked store',
  )
  assert.ok(
    connectButtonSource.includes('attemptId === null'),
    'a refused allocation returns before any wallet session starts',
  )
  assert.ok(
    connectButtonSource.includes('hasPendingWalletAttempt'),
    'the in-flight state reads the shared pending table',
  )
  assert.ok(
    connectButtonSource.includes('disabled={connectInFlight}'),
    'the shared gradient connect button renders disabled in flight',
  )
  assert.ok(
    connectButtonSource.includes('isDisabled={connectInFlight}'),
    'the shared plain connect button renders disabled in flight',
  )
})

check('the two new label keys carry a real translation in all eight dictionaries', () => {
  for (const key of ['connect.button', 'connect.supported']) {
    assert.equal((i18nSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 2, `en + id carry ${key}`)
    assert.equal(
      (localesSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length,
      6,
      `the six locale dictionaries carry ${key}`,
    )
    const values = [...(i18nSource + localesSource).matchAll(new RegExp(`'${key}':\\s*'([^']+)'`, 'g'))].map(
      (m) => m[1],
    )
    assert.equal(values.length, 8, `one ${key} label per dictionary`)
    assert.ok(
      values.every((value) => value.trim().length > 0),
      `no dictionary leaves ${key} blank`,
    )
  }
})

check('the connect card description promises only what the app still does, in all eight dictionaries', () => {
  const key = 'wallet.connectCardDesc'
  assert.equal((i18nSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 2, `en + id carry ${key}`)
  assert.equal(
    (localesSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length,
    6,
    `the six locale dictionaries carry ${key}`,
  )
  const values = [...(i18nSource + localesSource).matchAll(new RegExp(`'${key}':\\s*'([^']+)'`, 'g'))].map((m) => m[1])
  assert.equal(values.length, 8, `one ${key} label per dictionary`)
  assert.ok(
    values.every((value) => value.trim().length > 0),
    `no dictionary leaves ${key} blank`,
  )
  // The removed token check must not stay promised on the card
  // in any language — no dictionary's text names a token at all.
  for (const word of ['token', '代幣', '代币', 'टोकन', 'โทเคน', 'トークン']) {
    assert.ok(
      values.every((value) => !value.toLowerCase().includes(word)),
      `no dictionary's card text names a token (${word})`,
    )
  }
})

console.log(`\n${passed} connect gate checks passed`)
