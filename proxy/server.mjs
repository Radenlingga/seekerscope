// SeekerScope CoinGecko proxy.
//
// The SeekerScope app never ships a CoinGecko API key. Run this tiny server on
// a machine you control, put your CoinGecko Analyst key in its environment,
// and point the app at it in Settings > CoinGecko. The proxy forwards every
// request path to the CoinGecko API and injects the key server-side.
//
// Usage:
//   COINGECKO_API_KEY=your-key node proxy/server.mjs
// Without a key it forwards to the public API (no key, strict rate limits),
// which is handy for a quick smoke test.
//
// Access control (v1.3.7, finding B2): the proxy injects a paid API key,
// so an open proxy is an open relay for that key. Set PROXY_ACCESS_TOKEN
// to require a shared token: clients must send it in the `x-proxy-token`
// header (the app has a matching field in Settings > CoinGecko) or they
// get a 401. When the variable is not set the proxy stays open for local
// use and logs a warning at startup — do not expose an untokenized proxy
// to the internet.
//
//   PROXY_ACCESS_TOKEN=some-long-random-string node proxy/server.mjs
//
// Two further guards are always on: a rate limit (60 requests per
// minute) and a 30-second in-memory cache for identical GET responses,
// so repeated app polls do not burn upstream quota.
//
// The rate limit bucket is chosen so a shared deployment cannot be
// exhausted by — or blamed on — the wrong client:
// - When PROXY_ACCESS_TOKEN is set, the limit is counted PER TOKEN.
//   (Keying it by socket IP instead would be wrong behind the HTTPS
//   tunnel this file recommends: every user then arrives from the
//   tunnel's one address and shares a single 60/min budget, so app
//   polling alone would 429 everyone at once.)
// - When no token is set, the limit is per client IP. Behind a
//   reverse proxy or tunnel all socket addresses are the proxy's, so
//   set TRUST_PROXY=1 to key the limit by the first x-forwarded-for
//   entry instead. Only enable TRUST_PROXY when the proxy really is
//   behind a trusted proxy that sets that header — otherwise clients
//   can spoof it to dodge the limit. When you know the proxy's exact
//   addresses, prefer TRUSTED_PROXY_IPS (comma-separated) over the
//   boolean: x-forwarded-for is then honored ONLY when the socket
//   address is in that list, whatever TRUST_PROXY says.
//
// Three more guards (added after Accio's verification notes):
// - Failed authentication is NOT free. Token guesses are counted in
//   a separate per-client bucket (30 failures per minute); once a
//   client crosses it, further requests from that client get a 429
//   BEFORE the token is even compared — a correct token does not
//   reset or bypass the block, the failures simply age out of the
//   window. Without this, the 401 path was the one unlimited path
//   through the proxy and token guessing was unbounded.
// - The request/failure logs are BOUNDED. Each bucket array is pruned
//   to the current minute on every touch, and each map is capped
//   (1,000 keys, oldest evicted) so a long-running proxy cannot grow
//   memory without limit by spraying distinct IPs or tokens. The
//   response cache is capped the same way (500 keys).
// - IPv6-mapped IPv4 socket addresses (::ffff:1.2.3.4) are
//   normalized before comparison, so TRUSTED_PROXY_IPS entries can
//   be written in plain IPv4 form.
//
// Then point the app at the proxy: over plain http the app accepts
// only localhost / 127.0.0.1 (the Android network security config
// permits cleartext nowhere else, and the app-layer cleartext guard
// refuses plain http to any non-private host), so use
// http://localhost:8787 with the proxy on the same device, or on a
// machine forwarded to the phone (adb reverse tcp:8787 tcp:8787).
// A proxy on another machine on your LAN must be exposed behind
// your own HTTPS tunnel instead and entered as an https:// base
// URL.

import { Buffer } from 'node:buffer'
import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'

const API_KEY = process.env.COINGECKO_API_KEY ?? ''
const ACCESS_TOKEN = process.env.PROXY_ACCESS_TOKEN ?? ''
const TRUST_PROXY = process.env.TRUST_PROXY === '1'
const TRUSTED_PROXY_IPS = new Set(
  (process.env.TRUSTED_PROXY_IPS ?? '')
    .split(',')
    .map((ip) => normalizeIp(ip.trim()))
    .filter(Boolean),
)
const PORT = Number(process.env.PORT ?? 8787)
const UPSTREAM = API_KEY ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3'

const RATE_LIMIT_PER_MINUTE = 60
const FAILED_AUTH_LIMIT_PER_MINUTE = 30
const CACHE_TTL_MS = 30_000
const MAX_LOG_KEYS = 1_000
const MAX_CACHE_KEYS = 500

// bucket key -> array of request timestamps (ms) inside the window
const requestLog = new Map()
// client key -> array of failed-auth timestamps (ms) inside the window
const failedAuthLog = new Map()
// `${pathname}${search}` -> { status, body, expiresAt }
const responseCache = new Map()

function normalizeIp(ip) {
  // Node reports IPv4 peers on a dual-stack socket as ::ffff:1.2.3.4.
  return ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip
}

function isTrustedProxy(req) {
  // An explicit allowlist wins over the boolean: when
  // TRUSTED_PROXY_IPS is set, x-forwarded-for counts only if the
  // direct peer is one of those addresses.
  if (TRUSTED_PROXY_IPS.size > 0) {
    return TRUSTED_PROXY_IPS.has(normalizeIp(req.socket.remoteAddress ?? ''))
  }
  return TRUST_PROXY
}

function clientIp(req) {
  if (isTrustedProxy(req)) {
    const forwarded = req.headers['x-forwarded-for']
    const first = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : ''
    if (first) {
      return first
    }
  }
  return req.socket.remoteAddress ?? 'unknown'
}

function rateLimitKey(req) {
  if (ACCESS_TOKEN) {
    // Per-token bucket: the caller has already authenticated by the
    // time this runs, so the shared token identifies the bucket.
    return `token:${req.headers['x-proxy-token']}`
  }
  return `ip:${clientIp(req)}`
}

// Evict oldest-inserted keys until the map is within its cap, so no
// log in this process can grow without bound.
function boundMap(map, maxKeys) {
  while (map.size > maxKeys) {
    const oldest = map.keys().next().value
    if (oldest === undefined) {
      break
    }
    map.delete(oldest)
  }
}

// Timestamps for `key` inside the current minute, pruned in place;
// an emptied bucket is dropped from the map entirely.
function recentHits(map, key) {
  const windowStart = Date.now() - 60_000
  const stored = map.get(key) ?? []
  const recent = stored.filter((at) => at > windowStart)
  if (recent.length === 0) {
    map.delete(key)
  } else if (recent.length !== stored.length) {
    map.set(key, recent)
  }
  return recent
}

function recordHit(map, key) {
  const recent = recentHits(map, key)
  recent.push(Date.now())
  map.set(key, recent)
  boundMap(map, MAX_LOG_KEYS)
  return recent.length
}

function isRateLimited(key) {
  return recordHit(requestLog, key) > RATE_LIMIT_PER_MINUTE
}

function isAuthBlocked(clientKey) {
  return recentHits(failedAuthLog, clientKey).length >= FAILED_AUTH_LIMIT_PER_MINUTE
}

function recordAuthFailure(clientKey) {
  recordHit(failedAuthLog, clientKey)
}

function tokenMatches(provided) {
  if (!provided) {
    return false
  }
  const expected = Buffer.from(ACCESS_TOKEN)
  const actual = Buffer.from(provided)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

const server = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'accept, content-type, x-proxy-token')
  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }
  if (req.method !== 'GET') {
    res.writeHead(405, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'Only GET is supported' }))
    return
  }
  if (ACCESS_TOKEN) {
    // Failed-auth block is checked BEFORE the token is compared, so
    // a client that has burned its failure budget stays blocked even
    // if it later presents the correct token (until failures age out
    // of the window). Each mismatch is recorded against the client.
    const clientKey = `authfail:${clientIp(req)}`
    if (isAuthBlocked(clientKey)) {
      res.writeHead(429, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'Too many failed authentication attempts, slow down' }))
      return
    }
    if (!tokenMatches(req.headers['x-proxy-token'])) {
      recordAuthFailure(clientKey)
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'Missing or invalid proxy access token' }))
      return
    }
  }
  if (isRateLimited(rateLimitKey(req))) {
    res.writeHead(429, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'Rate limit exceeded, slow down' }))
    return
  }
  try {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const cacheKey = `${url.pathname}${url.search}`
    const cached = responseCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      res.writeHead(cached.status, { 'content-type': 'application/json', 'x-proxy-cache': 'hit' })
      res.end(cached.body)
      return
    }
    const target = `${UPSTREAM}${url.pathname}${url.search}`
    const upstream = await fetch(target, {
      headers: {
        accept: 'application/json',
        ...(API_KEY ? { 'x-cg-pro-api-key': API_KEY } : {}),
      },
    })
    const body = await upstream.text()
    if (upstream.status === 200) {
      responseCache.set(cacheKey, { body, expiresAt: Date.now() + CACHE_TTL_MS, status: upstream.status })
      boundMap(responseCache, MAX_CACHE_KEYS)
    }
    res.writeHead(upstream.status, { 'content-type': 'application/json' })
    res.end(body)
  } catch (error) {
    res.writeHead(502, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({ error: `Proxy upstream failed: ${error instanceof Error ? error.message : String(error)}` }),
    )
  }
})

server.listen(PORT, () => {
  console.log(
    `SeekerScope CoinGecko proxy listening on port ${PORT} (key ${API_KEY ? 'configured' : 'not set, public API mode'})`,
  )
  if (ACCESS_TOKEN) {
    console.log(
      `Proxy access token required (x-proxy-token header); rate limit is counted per token; failed authentication attempts are limited to ${FAILED_AUTH_LIMIT_PER_MINUTE}/min per client.`,
    )
  } else {
    console.log(
      `Rate limit is counted per ${TRUSTED_PROXY_IPS.size > 0 || TRUST_PROXY ? 'x-forwarded-for client (trusted proxy)' : 'socket'} IP.`,
    )
    console.log(
      'WARNING: PROXY_ACCESS_TOKEN is not set, so anyone who can reach this proxy can use it (and your API key quota). Set PROXY_ACCESS_TOKEN before exposing it beyond your own network.',
    )
  }
  if (TRUSTED_PROXY_IPS.size > 0) {
    console.log(`x-forwarded-for is honored only from TRUSTED_PROXY_IPS (${[...TRUSTED_PROXY_IPS].join(', ')}).`)
  }
})
