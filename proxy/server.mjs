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
// Then set the app base URL to http://<this-machine-ip>:8787 on the same
// network, or expose it behind your own HTTPS tunnel for wider use.

import { createServer } from 'node:http'

const API_KEY = process.env.COINGECKO_API_KEY ?? ''
const PORT = Number(process.env.PORT ?? 8787)
const UPSTREAM = API_KEY ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3'

const server = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'accept, content-type')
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
  try {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const target = `${UPSTREAM}${url.pathname}${url.search}`
    const upstream = await fetch(target, {
      headers: {
        accept: 'application/json',
        ...(API_KEY ? { 'x-cg-pro-api-key': API_KEY } : {}),
      },
    })
    const body = await upstream.text()
    res.writeHead(upstream.status, { 'content-type': 'application/json' })
    res.end(body)
  } catch (error) {
    res.writeHead(502, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: `Proxy upstream failed: ${error instanceof Error ? error.message : String(error)}` }))
  }
})

server.listen(PORT, () => {
  console.log(`SeekerScope CoinGecko proxy listening on port ${PORT} (key ${API_KEY ? 'configured' : 'not set, public API mode'})`)
})
