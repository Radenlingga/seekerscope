// Offline checks for the swap screen's same-token state. Run with:
//   node scripts/check-swap-same-token.mts
// Exits non-zero on the first failed assertion.
//
// Finding N49 (Accio, cosmetic — no funds at risk): a swap deep
// link naming the current input mint with side=out
// (seekerscope://swap?mint=<input mint>&side=out) lands the same
// token on both sides of the pair. The token pickers can never
// produce that state (picking the other side's token flips the
// pair instead), and quoteParams rightly refuses it, so no quote
// is requested and the swap verification would reject the trade
// anyway — but every banner on the screen was gated on
// quoteParams, so the state rendered as a silent dead screen: two
// identical tokens, an empty output, a disabled button, and no
// explanation anywhere. The screen now names the state with its
// own alert, deliberately NOT gated on quoteParams. These checks
// pin the alert's wiring, that the quote gate itself is unchanged,
// and the two message keys in all eight dictionaries.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const entrySource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
const localesSource = readFileSync(
  new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
  'utf8',
)

check('the same-token state is detected from the pair itself (N49)', () => {
  assert.ok(
    entrySource.includes('const sameTokenPair = inputToken.mint === effectiveOutput.mint'),
    'the state is the two selected mints being identical',
  )
})

check('the state renders its own localized alert, outside the quoteParams gate (N49)', () => {
  const gateIndex = entrySource.indexOf('{sameTokenPair ? (')
  assert.ok(gateIndex >= 0, 'the alert is gated on the same-token state')
  const block = entrySource.slice(gateIndex, entrySource.indexOf(') : null}', gateIndex))
  assert.ok(block.includes('WalletUiStatusAlert'), 'the explanation is a status alert like the screen’s others')
  assert.ok(block.includes("t('swap.sameToken')"), 'the alert title is the same-token key')
  assert.ok(block.includes("t('swap.sameTokenHint')"), 'the alert description is the same-token hint key')
  assert.ok(
    !block.includes('quoteParams &&'),
    'the alert is not conditioned on quoteParams — the gate that silenced the state',
  )
})

check('the quote gate still refuses the pair — behaviour unchanged (N49)', () => {
  assert.ok(
    entrySource.includes('inputToken.mint !== effectiveOutput.mint'),
    'quoteParams still requires two different mints, so no quote is ever requested for the pair',
  )
})

check('the two message keys carry a real translation in all eight dictionaries (N49)', () => {
  for (const key of ['swap.sameToken', 'swap.sameTokenHint']) {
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

console.log(`\n${passed} swap same-token checks passed`)
