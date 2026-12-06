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
//   can spoof it to dodge the limit.
//
// Then set the app base URL to http://<this-machine-ip>:8787 on the same
// network, or expose it behind your own HTTPS tunnel for wider use.

import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'

const API_KEY = process.env.COINGECKO_API_KEY ?? ''
const ACCESS_TOKEN = process.env.PROXY_ACCESS_TOKEN ?? ''
const TRUST_PROXY = process.env.TRUST_PROXY === '1'
const PORT = Number(process.env.PORT ?? 8787)
const UPSTREAM = API_KEY ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3'

const RATE_LIMIT_PER_MINUTE = 60
const CACHE_TTL_MS = 30_000

// bucket key -> array of request timestamps (ms) inside the window
const requestLog = new Map()
// `${pathname}${search}` -> { status, body, expiresAt }
const responseCache = new Map()

function rateLimitKey(req) {
  if (ACCESS_TOKEN) {
    // Per-token bucket: the caller has already authenticated by the
    // time this runs, so the shared token identifies the bucket.
    return `token:${req.headers['x-proxy-token']}`
  }
  if (TRUST_PROXY) {
    const forwarded = req.headers['x-forwarded-for']
    const first = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : ''
    if (first) {
      return `ip:${first}`
    }
  }
  return `ip:${req.socket.remoteAddress ?? 'unknown'}`
}

function isRateLimited(key) {
  const now = Date.now()
  const windowStart = now - 60_000
  const recent = (requestLog.get(key) ?? []).filter((at) => at > windowStart)
  recent.push(now)
  requestLog.set(key, recent)
  return recent.length > RATE_LIMIT_PER_MINUTE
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
  if (ACCESS_TOKEN && !tokenMatches(req.headers['x-proxy-token'])) {
    res.writeHead(401, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'Missing or invalid proxy access token' }))
    return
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
    }
    res.writeHead(upstream.status, { 'content-type': 'application/json' })
    res.end(body)
  } catch (error) {
    res.writeHead(502, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: `Proxy upstream failed: ${error instanceof Error ? error.message : String(error)}` }))
  }
})

server.listen(PORT, () => {
  console.log(`SeekerScope CoinGecko proxy listening on port ${PORT} (key ${API_KEY ? 'configured' : 'not set, public API mode'})`)
  if (ACCESS_TOKEN) {
    console.log('Proxy access token required (x-proxy-token header); rate limit is counted per token.')
  } else {
    console.log(`Rate limit is counted per ${TRUST_PROXY ? 'x-forwarded-for client (TRUST_PROXY=1)' : 'socket IP'}.`)
    console.log(
      'WARNING: PROXY_ACCESS_TOKEN is not set, so anyone who can reach this proxy can use it (and your API key quota). Set PROXY_ACCESS_TOKEN before exposing it beyond your own network.',
    )
  }
})
