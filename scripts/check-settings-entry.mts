// Offline checks for the Wallet screen's settings entry. Run with:
//   node scripts/check-settings-entry.mts
// Exits non-zero on the first failed assertion.
//
// Finding N31: when the Wallet header's gear became the language
// button (the user's call — the gear read as a settings button that
// did nothing), the settings and tools routes lost their only way
// in. (They were hidden tabs then, href: null; since N67 they are
// root stack screens — see the N67 note below.) The settings sub-screens were still reachable from inside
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
// tools routes take no tab bar slots.
//
// Finding N67 (user report from the 1.3.9 APK, the second time this
// door failed on device — the first was the 1.3.7 header gear): the
// row's tap changed nothing. The row's own wiring never changed
// between the two reports; what both dead doors had in common is
// that /settings was a hidden tab (href: null) of the tab navigator,
// and navigating to it silently did nothing while stack pushes
// (Send, Receive) and the tab bar itself worked. The routes now
// live in the root stack (src/app/_layout.tsx) as ordinary stack
// screens beside the (tabs) group, so the row's unchanged push is
// the same push every other screen uses. The architecture checks
// below pin that placement: settings and tools are root stack
// screens, and no tab screen carries their names any more.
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
const tabsLayoutSource = readFileSync(new URL('../src/app/(tabs)/_layout.tsx', import.meta.url), 'utf8')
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

check('the layout no longer claims the gear door, and settings/tools are root stack screens, not tabs (N67)', () => {
  assert.ok(!layoutSource.includes('gear icon on the Wallet screen'), 'the stale gear comment is gone')
  assert.ok(!tabsLayoutSource.includes('gear icon on the Wallet screen'), 'the stale gear claim is gone everywhere')
  assert.ok(
    layoutSource.includes('<Stack.Screen name="settings" />') && layoutSource.includes('<Stack.Screen name="tools" />'),
    'settings and tools are screens of the root stack',
  )
  assert.ok(
    layoutSource.includes('<Stack.Screen name="(tabs)" />'),
    'the tab group is the root stack home screen',
  )
  assert.ok(
    !tabsLayoutSource.includes('name="settings"') && !tabsLayoutSource.includes('name="tools"'),
    'no tab screen carries the settings or tools routes any more',
  )
  assert.ok(
    !tabsLayoutSource.includes('options={{ href: null }}'),
    'the tab navigator hides nothing — a hidden tab is what swallowed the settings door (N67)',
  )
})

check('the header language button is untouched', () => {
  assert.ok(connectedSource.includes('name="language-outline"'), 'the header button keeps the language icon')
  assert.ok(connectedSource.includes('setLanguageOpen'), 'the inline language picker still wires up')
})

check('the Settings detail screens carry no hardcoded prose left (sweep completion of N55)', () => {
  const clusterSource = readFileSync(
    new URL('../src/features/settings/settings-feature-cluster.tsx', import.meta.url),
    'utf8',
  )
  const coingeckoSource = readFileSync(
    new URL('../src/features/settings/settings-feature-coingecko.tsx', import.meta.url),
    'utf8',
  )
  const selectSource = readFileSync(
    new URL('../src/features/cluster/ui/cluster-ui-select.tsx', import.meta.url),
    'utf8',
  )
  const switcherSource = readFileSync(
    new URL('../src/features/core/ui/app-cluster-switcher.tsx', import.meta.url),
    'utf8',
  )
  for (const literal of [
    'Leave the URL empty',
    'Update URL',
    'Reset to Default',
    'URL updated.',
    'Cluster settings reset',
    'RPC and wallet authorization target.',
  ]) {
    assert.ok(!clusterSource.includes(literal), `cluster settings: '${literal}' is gone`)
  }
  for (const literal of [
    'CoinGecko data source',
    'The app never carries',
    'Current: ',
    'Proxy access token (only',
    'placeholder="Optional"',
    '>Save<',
    'Use public API',
    'That URL was not accepted',
    'Saved. Prices will reload',
  ]) {
    assert.ok(!coingeckoSource.includes(literal), `coingecko settings: '${literal}' is gone`)
  }
  assert.ok(!selectSource.includes('Select cluster'), 'the cluster select placeholder is localized')
  assert.ok(!selectSource.includes('Manage clusters in Settings'), 'the cluster select description is localized')
  assert.ok(!switcherSource.includes('No RPC URL configured.'), 'the switcher empty-URL note is localized')
  assert.ok(
    !switcherSource.includes('>Active<') && !switcherSource.includes('>Ready<'),
    'the status chips are localized',
  )
  const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
  const localesSource = readFileSync(
    new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
    'utf8',
  )
  for (const key of [
    'settings.active',
    'settings.baseUrlRejected',
    'settings.clusterEmptyUrlHint',
    'settings.clusterResetDone',
    'settings.clusterSettings',
    'settings.clusterUrlUpdateFailed',
    'settings.clusterUrlUpdated',
    'settings.coingeckoAbout',
    'settings.coingeckoTitle',
    'settings.currentBaseUrl',
    'settings.disabled',
    'settings.manageClusters',
    'settings.noRpcUrl',
    'settings.optional',
    'settings.proxyTokenLabel',
    'settings.ready',
    'settings.resetToDefault',
    'settings.save',
    'settings.savedReload',
    'settings.selectCluster',
    'settings.updateUrl',
    'settings.urlTitle',
    'settings.usePublicApi',
  ]) {
    assert.equal((i18nSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 2, `en + id carry ${key}`)
    assert.equal((localesSource.match(new RegExp(`'${key}':`, 'g')) ?? []).length, 6, `the six locales carry ${key}`)
  }
})

console.log(`\n${passed} settings entry checks passed`)
