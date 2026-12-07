// Offline checks for the Wallet screen's settings entry. Run with:
//   node scripts/check-settings-entry.mts
// Exits non-zero on the first failed assertion.
//
// Finding N31: when the Wallet header's gear became the language
// button (the user's call — the gear read as a settings button that
// did nothing), the settings and tools routes lost their only way
// in. Their tabs stay hidden (href: null in src/app/_layout.tsx),
// the settings sub-screens were still reachable from inside
// themselves (the data source card pushes '/settings/coingecko',
// the cluster picker '/settings/cluster'), but nothing navigated to
// '/settings' itself, so the settings home — theme picker, version
// line, the tools links — could not be opened at all. The fix is a
// single entry row on the Wallet screen, directly under the data
// source card in both the connected and disconnected layouts,
// navigating to '/settings' and labelled with the tab.settings key
// the dictionaries already carried for the old tab. These checks pin
// the wiring (the row, its place, its navigation), the label key's
// presence in all eight dictionaries, and the two things that must
// not move: the header keeps its language button and the settings /
// tools tabs stay hidden.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const connectedSource = readFileSync(
  new URL('../src/features/wallet/wallet-feature-connected.tsx', import.meta.url),
  'utf8',
)
const disconnectedSource = readFileSync(
  new URL('../src/features/wallet/wallet-feature-disconnected.tsx', import.meta.url),
  'utf8',
)
const layoutSource = readFileSync(new URL('../src/app/_layout.tsx', import.meta.url), 'utf8')
const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
const localesSource = readFileSync(
  new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
  'utf8',
)

check('the settings entry row navigates to /settings and labels itself with tab.settings (N31)', () => {
  assert.ok(connectedSource.includes('export function SettingsEntryRow()'), 'the entry row component exists')
  assert.ok(
    connectedSource.includes(`onPress={() => router.push('/settings')}`),
    'the row pushes the settings route itself, not a sub-screen',
  )
  assert.ok(connectedSource.includes(`{t('tab.settings')}`), 'the label comes from the shared i18n key')
})

check('the connected Wallet layout renders the row directly under the data source card', () => {
  assert.ok(
    connectedSource.includes('<DataSourceCard />\n      <SettingsEntryRow />'),
    'the settings row sits immediately below the data source card',
  )
})

check('the disconnected Wallet layout renders the row directly under the data source card too', () => {
  assert.ok(
    disconnectedSource.includes('SettingsEntryRow') &&
      disconnectedSource.includes("from '@/features/wallet/wallet-feature-connected'"),
    'the disconnected layout imports the shared row',
  )
  assert.ok(
    disconnectedSource.includes('<DataSourceCard />\n      <SettingsEntryRow />'),
    'the settings row sits immediately below the data source card',
  )
})

check('all eight dictionaries carry the tab.settings label with a real translation', () => {
  assert.equal((i18nSource.match(/'tab\.settings':/g) ?? []).length, 2, 'en + id dictionaries carry the key')
  assert.equal((localesSource.match(/'tab\.settings':/g) ?? []).length, 6, 'the six locale dictionaries carry the key')
  const values = [...(i18nSource + localesSource).matchAll(/'tab\.settings':\s*'([^']+)'/g)].map((m) => m[1])
  assert.equal(values.length, 8, 'one label per dictionary')
  assert.ok(
    values.every((value) => value.trim().length > 0),
    'no dictionary leaves the label blank',
  )
})

check('the layout no longer claims the gear door, and the settings/tools tabs stay hidden', () => {
  assert.ok(!layoutSource.includes('gear icon on the Wallet screen'), 'the stale gear comment is gone')
  assert.equal(
    (layoutSource.match(/options=\{\{ href: null \}\}/g) ?? []).length,
    2,
    'tools and settings still take no tab bar slots',
  )
})

check('the header language button is untouched', () => {
  assert.ok(connectedSource.includes('name="language-outline"'), 'the header button keeps the language icon')
  assert.ok(connectedSource.includes('setLanguageOpen'), 'the inline language picker still wires up')
})

console.log(`\n${passed} settings entry checks passed`)
