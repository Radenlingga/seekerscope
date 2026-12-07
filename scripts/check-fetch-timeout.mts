// Offline checks for the fetch timeout scope and the proxy token
// header scoping. Run with:
//   node scripts/check-fetch-timeout.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — the suite loads the app's module
// graph and needs node_modules in place.
//
// Finding N16: fetchWithTimeout cleared its abort timer as soon as
// fetch resolved (headers arrived), and every caller then read
// response.json() outside the timeout. A server that sent headers
// plus half a body and then stalled left the promise pending
// forever — React Query never errored, its retry never ran, and the
// screen sat on a skeleton until the app was restarted. Accio proved
// the asymmetry against the repo's own function with two local
// servers (no headers: aborted at 504 ms on a 500 ms timeout; half a
// body: still hanging after 3005 ms). fetchJsonWithTimeout keeps the
// timer armed until the body is parsed; the first checks below drive
// it against a local server on an ephemeral port and pin both halves
// of that proof, plus the status behaviour the call sites rely on.
//
// The same suite pins the proxy token header scoping from Accio's
// sweep note: getJson attached x-proxy-token to every request
// regardless of the base URL, so resetting the base URL to the public
// default kept sending the user's proxy token to api.coingecko.com.
// The header may only go to the user's own configured proxy.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { fetchCatalogMarkets, fetchJsonWithTimeout, shouldAttachProxyToken } =
  await import('../src/features/markets/data-access/coingecko-client.ts')
const { setActiveCoingeckoProxyToken } = await import('../src/features/markets/data-access/coingecko-token.ts')

let passed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed += 1
  console.log(`ok - ${name}`)
}

// --- Local test server -------------------------------------------------
// One server, path-driven behaviours, on an ephemeral port. Every
// request's headers are recorded so the header-scoping checks can see
// exactly what the client sent.
const seenHeaders: Record<string, string | string[] | undefined>[] = []
const server: Server = createServer((req, res) => {
  seenHeaders.push(req.headers)
  const path = req.url ?? ''
  if (path.startsWith('/never-headers')) {
    // Hold the socket open without sending anything at all.
    return
  }
  if (path.startsWith('/stall-body')) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.write('{"partial":')
    // Never end: the body stalls mid-JSON, the N16 shape.
    return
  }
  if (path.startsWith('/slow-body')) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.write('{"slow":')
    setTimeout(() => res.write('true'), 60)
    setTimeout(() => res.end('}'), 120)
    return
  }
  if (path.startsWith('/error-text')) {
    res.writeHead(503, { 'content-type': 'text/plain' })
    res.end('service unavailable')
    return
  }
  if (path.startsWith('/bad-json')) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('this is not json')
    return
  }
  // Default: an empty JSON array (fetchCatalogMarkets parses it to {}).
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end('[]')
})
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const address = server.address()
assert.ok(address && typeof address === 'object')
const base = `http://127.0.0.1:${address.port}`

async function expectAbort(name: string, url: string, timeoutMs: number) {
  const started = Date.now()
  let error: unknown
  try {
    await fetchJsonWithTimeout(url, undefined, timeoutMs)
  } catch (caught) {
    error = caught
  }
  const elapsed = Date.now() - started
  assert.ok(error instanceof Error, `${name}: the request must reject, not hang or resolve`)
  assert.equal((error as Error).name, 'AbortError', `${name}: rejection is the abort, got ${(error as Error).name}`)
  assert.ok(elapsed >= timeoutMs - 100, `${name}: aborted too early (${elapsed} ms for a ${timeoutMs} ms timeout)`)
  assert.ok(elapsed < timeoutMs + 2_500, `${name}: aborted too late (${elapsed} ms for a ${timeoutMs} ms timeout)`)
}

try {
  await check('a server that never sends headers is aborted at the timeout', async () => {
    await expectAbort('no headers', `${base}/never-headers`, 300)
  })

  await check('a server that stalls mid-body is aborted at the timeout too (N16 regression)', async () => {
    await expectAbort('stalled body', `${base}/stall-body`, 300)
  })

  await check('a slow body that completes before the timeout succeeds', async () => {
    const response = await fetchJsonWithTimeout(`${base}/slow-body`, undefined, 3_000)
    assert.equal(response.ok, true)
    assert.equal(response.status, 200)
    assert.deepEqual(response.data, { slow: true })
  })

  await check('an error status with a non-JSON body reports the status instead of a parse error', async () => {
    const response = await fetchJsonWithTimeout(`${base}/error-text`, undefined, 3_000)
    assert.equal(response.ok, false)
    assert.equal(response.status, 503)
    assert.equal(response.data, undefined)
  })

  await check('a success status with an unparseable body throws the parse error', async () => {
    await assert.rejects(() => fetchJsonWithTimeout(`${base}/bad-json`, undefined, 3_000))
  })

  await check('the proxy token is never attached for the official CoinGecko hosts', () => {
    assert.equal(shouldAttachProxyToken('https://api.coingecko.com/api/v3'), false)
    assert.equal(shouldAttachProxyToken('https://pro-api.coingecko.com/api/v3'), false)
    // Finding N18: the trailing-dot DNS spelling names the same host
    // and resolves to the same server — it must not slip the token
    // past the predicate.
    assert.equal(shouldAttachProxyToken('https://api.coingecko.com./api/v3'), false)
    assert.equal(shouldAttachProxyToken('https://pro-api.coingecko.com./api/v3'), false)
    assert.equal(shouldAttachProxyToken('https://API.COINGECKO.COM./api/v3'), false)
  })

  await check('the proxy token is attached for a user-configured proxy base URL', () => {
    assert.equal(shouldAttachProxyToken('https://proxy.example.com/api/v3'), true)
    assert.equal(shouldAttachProxyToken('http://192.168.1.5:8787'), true)
    assert.equal(shouldAttachProxyToken('http://127.0.0.1:8787/api/v3'), true)
  })

  await check('an unparseable base URL gets no proxy token', () => {
    assert.equal(shouldAttachProxyToken('not a url'), false)
    assert.equal(shouldAttachProxyToken(''), false)
  })

  await check('a request to the configured proxy base carries the token header', async () => {
    setActiveCoingeckoProxyToken('tok-secret-123')
    seenHeaders.length = 0
    await fetchCatalogMarkets(`${base}/api/v3`)
    assert.equal(seenHeaders.length, 1)
    assert.equal(seenHeaders[0]['x-proxy-token'], 'tok-secret-123')
  })

  await check('with no token configured, no header is sent even to a proxy base', async () => {
    setActiveCoingeckoProxyToken('')
    seenHeaders.length = 0
    await fetchCatalogMarkets(`${base}/api/v3`)
    assert.equal(seenHeaders.length, 1)
    assert.equal(seenHeaders[0]['x-proxy-token'], undefined)
  })

  await check('the client reads a JSON body in exactly one place, inside the timed helper', () => {
    const clientSource = readFileSync(
      new URL('../src/features/markets/data-access/coingecko-client.ts', import.meta.url),
      'utf8',
    )
    const bodyReads = clientSource.match(/await response\.json\(\)/g) ?? []
    assert.equal(bodyReads.length, 1, 'exactly one body read call site in the CoinGecko client')
    const helperStart = clientSource.indexOf('export async function fetchJsonWithTimeout')
    const readAt = clientSource.indexOf('await response.json()')
    assert.ok(helperStart >= 0 && readAt > helperStart, 'the single body read lives inside fetchJsonWithTimeout')
    const jupiterSource = readFileSync(
      new URL('../src/features/swap/data-access/jupiter-client.ts', import.meta.url),
      'utf8',
    )
    assert.ok(!jupiterSource.includes('.json()'), 'the Jupiter client never reads a body outside the timed helper')
    assert.ok(jupiterSource.includes('fetchJsonWithTimeout'), 'the Jupiter client goes through the timed helper')
  })

  await check('getJson conditions the token header on the proxy scoping helper', () => {
    const clientSource = readFileSync(
      new URL('../src/features/markets/data-access/coingecko-client.ts', import.meta.url),
      'utf8',
    )
    assert.ok(
      clientSource.includes('proxyToken && shouldAttachProxyToken(baseUrl)'),
      'the x-proxy-token header is spread only when the scoping helper allows it',
    )
  })
} finally {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
}

console.log(`\n${passed} fetch timeout checks passed`)
