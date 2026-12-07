// Offline checks that the token check feature is fully removed.
// Run with:
//   node scripts/check-token-check-removed.mts
// Exits non-zero on the first failed assertion.
//
// The token check (the Markets card where a pasted address or a
// mint-less list row opened a CoinGecko detail card with on-chain
// authority / top-holder rows and a liquidity verdict) was removed
// on the user's direct order. A feature removed in pieces leaves
// the classic wreckage behind: dead navigation into a screen that
// no longer exists, orphaned imports, dictionary keys referenced
// by nothing, and a status util whose only consumer is gone. These
// checks scan all of src for the feature's identifiers and key
// names, and confirm its exclusive files are deleted, so the
// removal stays complete instead of quietly regrowing a reference.
// Historical prose mentions in comments (release notes in suite
// headers and the like) are not references and are not scanned for.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const srcRoot = new URL('../src/', import.meta.url)
const sourceFiles: { path: string; text: string }[] = []
function walk(dir: URL) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, dir)
    if (entry.isDirectory()) {
      walk(child)
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      sourceFiles.push({ path: child.pathname, text: readFileSync(child, 'utf8') })
    }
  }
}
walk(srcRoot)

const FORBIDDEN = [
  'TokenCheck',
  'token-check',
  'tokenCheck',
  'TokenCheckStatus',
  'useMintChecks',
  'MintChecks',
  'mint-checks',
  'mintChecksQueryKey',
  'CheckRow',
  'liquidityVerdict',
  'GradientCheckButton',
  'useTokenInfo',
  'markets.checkTitle',
  'markets.checkButton',
  'markets.mintAuthority',
  'markets.freezeAuthority',
  'markets.topHolder',
  'markets.disabled',
  'markets.enabled',
  'markets.volume24h',
  'markets.marketCap',
]

check('no source file references the removed feature, its hooks, or its dictionary keys', () => {
  const violations: string[] = []
  for (const file of sourceFiles) {
    for (const needle of FORBIDDEN) {
      if (file.text.includes(needle)) {
        violations.push(`${needle} in ${file.path.split('/src/')[1]}`)
      }
    }
  }
  assert.deepEqual(violations, [])
})

check('the files that existed only for the feature are deleted', () => {
  for (const relative of [
    '../src/features/markets/util/token-check-status.ts',
    '../src/features/markets/data-access/use-mint-checks.ts',
    './check-token-check-status.mts',
  ]) {
    assert.ok(!existsSync(new URL(relative, import.meta.url)), `${relative} is gone`)
  }
})

console.log(`\n${passed} token check removal checks passed`)
