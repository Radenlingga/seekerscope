// Offline checks for the app-wide cleartext guard. Run with:
//   node scripts/check-cleartext-guard.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Accio's full verification round (finding N1) noted that the Android
// network security config permitted cleartext to ALL hosts, so the
// only thing keeping http away from public hosts was the single
// base-URL validator function. The platform config now defaults
// cleartext off (localhost / 127.0.0.1 domain-config only), and this
// guard is the second, independent app layer: it enforces the same
// private-only http rule over every fetch in the app. His later
// verification of f339de7 noted a residual gap: `ws:` was a guarded
// scheme but only fetch was wrapped, so a raw `new WebSocket()`
// would have bypassed the app layer — the installer now wraps the
// WebSocket constructor with the same policy. These checks pin the
// policy predicate, the fetch wrapper (a blocked request must never
// reach the underlying fetch), the WebSocket wrapper (a blocked URL
// must never construct the underlying socket), the shared
// local/private definition with the base-URL validator, and install
// idempotency.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const {
  assertCleartextAllowed,
  installCleartextGuard,
  isCleartextPolicySatisfied,
  isFetchGuarded,
  isLocalOrPrivateHost,
  isWebSocketGuarded,
  wrapFetchWithCleartextGuard,
  wrapWebSocketWithCleartextGuard,
} = await import('../src/features/core/util/cleartext-guard.ts')
const { isLocalOrPrivateHost: validatorHostTest, validateCoingeckoBaseUrl } =
  await import('../src/features/markets/data-access/coingecko-base-url.ts')

let passed = 0
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1
      console.log(`ok - ${name}`)
    })
}

await check('local/private host definition: loopback and private ranges pass', () => {
  for (const host of [
    'localhost',
    'LOCALHOST',
    '127.0.0.1',
    '127.1.2.3',
    '::1',
    '[::1]',
    '10.0.0.5',
    '192.168.1.10',
    '172.16.0.1',
    '172.31.255.255',
  ]) {
    assert.equal(isLocalOrPrivateHost(host), true, host)
  }
})

await check('local/private host definition: public hosts and range edges fail', () => {
  for (const host of [
    '8.8.8.8',
    '172.15.0.1',
    '172.32.0.1',
    '192.167.1.1',
    '11.0.0.1',
    'api.coingecko.com',
    'example.com',
    'localhost.evil.com',
  ]) {
    assert.equal(isLocalOrPrivateHost(host), false, host)
  }
})

await check('validator and guard share ONE local/private definition', () => {
  assert.equal(validatorHostTest, isLocalOrPrivateHost)
})

await check('policy: https and wss are always allowed', () => {
  assert.equal(isCleartextPolicySatisfied('https://api.coingecko.com/api/v3'), true)
  assert.equal(isCleartextPolicySatisfied('https://lite-api.jup.ag/swap/v1/quote'), true)
  assert.equal(isCleartextPolicySatisfied('wss://api.mainnet-beta.solana.com'), true)
})

await check('policy: http to public hosts is refused, including official hosts', () => {
  assert.equal(isCleartextPolicySatisfied('http://api.coingecko.com/api/v3'), false)
  assert.equal(isCleartextPolicySatisfied('http://8.8.8.8:8787'), false)
  assert.equal(isCleartextPolicySatisfied('http://evil.example/price'), false)
  assert.equal(isCleartextPolicySatisfied('ws://relay.example.com'), false)
})

await check('policy: http to local / private addresses is allowed', () => {
  assert.equal(isCleartextPolicySatisfied('http://localhost:8787'), true)
  assert.equal(isCleartextPolicySatisfied('http://127.0.0.1:8899'), true)
  assert.equal(isCleartextPolicySatisfied('http://192.168.1.10:8787/api/v3'), true)
  assert.equal(isCleartextPolicySatisfied('http://10.0.0.5:8787'), true)
  assert.equal(isCleartextPolicySatisfied('http://[::1]:8787'), true)
})

await check('policy: non-network schemes pass, malformed cleartext is refused', () => {
  assert.equal(isCleartextPolicySatisfied('data:text/plain;base64,SGVsbG8='), true)
  assert.equal(isCleartextPolicySatisfied('http://'), false)
})

await check('assertCleartextAllowed throws a named error for public http only', () => {
  assert.throws(() => assertCleartextAllowed('http://203.0.113.9/x'), /cleartext guard/)
  assert.doesNotThrow(() => assertCleartextAllowed('http://192.168.0.20:8787'))
  assert.doesNotThrow(() => assertCleartextAllowed('https://api.coingecko.com'))
})

await check('wrapper: blocked requests never reach the underlying fetch', async () => {
  let calls = 0
  const underlying = async () => {
    calls += 1
    return new Response('{}', { status: 200 })
  }
  const guarded = wrapFetchWithCleartextGuard(underlying as never)
  await assert.rejects(() => guarded('http://203.0.113.9/price' as never), /cleartext guard/)
  await assert.rejects(() => guarded({ url: 'http://203.0.113.9/price' } as never), /cleartext guard/)
  assert.equal(calls, 0)
})

await check('wrapper: allowed requests pass through untouched', async () => {
  const seen: unknown[] = []
  const underlying = async (input: unknown) => {
    seen.push(input)
    return new Response('{"ok":true}', { status: 200 })
  }
  const guarded = wrapFetchWithCleartextGuard(underlying as never)
  const init = { headers: { accept: 'application/json' } }
  const res = await guarded('https://api.coingecko.com/api/v3/ping' as never, init as never)
  assert.equal(res.status, 200)
  const res2 = await guarded('http://192.168.1.10:8787/api/v3/ping' as never)
  assert.equal(res2.status, 200)
  assert.equal(seen.length, 2)
})

await check('install: wraps the global fetch once and stays idempotent', async () => {
  const original = globalThis.fetch
  try {
    let calls = 0
    globalThis.fetch = (async () => {
      calls += 1
      return new Response('{}', { status: 200 })
    }) as typeof fetch
    installCleartextGuard()
    const afterFirst = globalThis.fetch
    assert.equal(isFetchGuarded(afterFirst), true)
    installCleartextGuard()
    assert.equal(globalThis.fetch, afterFirst)
    await assert.rejects(() => globalThis.fetch('http://203.0.113.9/'), /cleartext guard/)
    assert.equal(calls, 0)
    await globalThis.fetch('https://api.coingecko.com/api/v3/ping')
    assert.equal(calls, 1)
  } finally {
    globalThis.fetch = original
  }
})

class FakeWebSocket {
  static constructedUrls: string[] = []
  readonly url: string
  constructor(url: string) {
    FakeWebSocket.constructedUrls.push(url)
    this.url = url
  }
}

await check('websocket wrapper: ws to public hosts is refused before any socket is constructed', () => {
  FakeWebSocket.constructedUrls = []
  const Guarded = wrapWebSocketWithCleartextGuard(FakeWebSocket as never) as unknown as typeof FakeWebSocket
  assert.equal(isWebSocketGuarded(Guarded), true)
  assert.throws(() => new Guarded('ws://relay.example.com'), /cleartext guard/)
  assert.throws(() => new Guarded('ws://8.8.8.8:8787'), /cleartext guard/)
  assert.equal(FakeWebSocket.constructedUrls.length, 0)
})

await check('websocket wrapper: wss anywhere and ws to local/private hosts construct untouched', () => {
  FakeWebSocket.constructedUrls = []
  const Guarded = wrapWebSocketWithCleartextGuard(FakeWebSocket as never) as unknown as typeof FakeWebSocket
  const secure = new Guarded('wss://api.mainnet-beta.solana.com')
  assert.ok(secure instanceof FakeWebSocket)
  const lan = new Guarded('ws://192.168.1.10:8787')
  assert.ok(lan instanceof FakeWebSocket)
  const loopback = new Guarded('ws://localhost:8899')
  assert.ok(loopback instanceof FakeWebSocket)
  assert.deepEqual(FakeWebSocket.constructedUrls, [
    'wss://api.mainnet-beta.solana.com',
    'ws://192.168.1.10:8787',
    'ws://localhost:8899',
  ])
})

await check('install: wraps the global WebSocket once and stays idempotent', () => {
  const globals = globalThis as unknown as { WebSocket?: unknown }
  const original = globals.WebSocket
  try {
    FakeWebSocket.constructedUrls = []
    globals.WebSocket = FakeWebSocket
    installCleartextGuard()
    const afterFirst = globals.WebSocket
    assert.equal(isWebSocketGuarded(afterFirst), true)
    installCleartextGuard()
    assert.equal(globals.WebSocket, afterFirst)
    const GuardedGlobal = afterFirst as typeof FakeWebSocket
    assert.throws(() => new GuardedGlobal('ws://203.0.113.9'), /cleartext guard/)
    assert.equal(FakeWebSocket.constructedUrls.length, 0)
  } finally {
    globals.WebSocket = original
  }
})

await check('subscription URL policy (N20): public ws refused, local ws and public wss pass', () => {
  // The exact predicate createSolanaClient applies to cluster.urlWs
  // before building the client.
  assert.equal(isCleartextPolicySatisfied('ws://api.mainnet-beta.solana.com'), false)
  assert.throws(() => assertCleartextAllowed('ws://203.0.113.9:8900'), /cleartext guard/)
  assert.equal(isCleartextPolicySatisfied('ws://localhost:8900'), true)
  assert.equal(isCleartextPolicySatisfied('ws://192.168.1.10:8900'), true)
  assert.doesNotThrow(() => assertCleartextAllowed('ws://127.0.0.1:8900'))
  assert.equal(isCleartextPolicySatisfied('wss://api.mainnet-beta.solana.com'), true)
  assert.doesNotThrow(() => assertCleartextAllowed('wss://solana-rpc.publicnode.com'))
})

await check('wiring (N20): guard side-effect import is first in the root layout; client validates urlWs', () => {
  const layout = readFileSync(new URL('../src/app/_layout.tsx', import.meta.url), 'utf8')
  const firstImport = layout.split('\n').find((line) => line.startsWith('import '))
  assert.equal(firstImport, "import '@/features/core/util/install-cleartext-guard'")
  assert.equal(layout.includes('installCleartextGuard()'), false)
  const installer = readFileSync(
    new URL('../src/features/core/util/install-cleartext-guard.ts', import.meta.url),
    'utf8',
  )
  assert.ok(installer.includes('installCleartextGuard()'))
  const client = readFileSync(
    new URL('../src/features/cluster/data-access/create-solana-client.ts', import.meta.url),
    'utf8',
  )
  const assertAt = client.indexOf('assertCleartextAllowed(cluster.urlWs)')
  assert.ok(assertAt >= 0)
  assert.ok(assertAt < client.indexOf('createClient()'))
})

await check('base-URL validator behavior is unchanged by the move', () => {
  assert.equal(validateCoingeckoBaseUrl('https://api.coingecko.com/api/v3'), 'https://api.coingecko.com/api/v3')
  assert.equal(validateCoingeckoBaseUrl('http://api.coingecko.com/api/v3'), undefined)
  assert.equal(validateCoingeckoBaseUrl('http://192.168.1.10:8787'), 'http://192.168.1.10:8787')
  assert.equal(validateCoingeckoBaseUrl('http://203.0.113.9:8787'), undefined)
})

console.log(`\n${passed} cleartext guard checks passed`)
