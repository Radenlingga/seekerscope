// Cleartext guard (v1.3.7, finding N1 from Accio's full verification
// round) — the app-layer half of the cleartext policy, kept free of
// React Native imports so the offline checks can exercise it.
//
// Background: Android's network security config cannot express CIDR
// ranges, so the platform layer (plugins/with-android-platform.js)
// now defaults cleartext OFF and permits it only for localhost /
// 127.0.0.1 — the only local targets a <domain> entry can name.
// Before that change the platform config permitted cleartext
// globally, and the ONLY thing keeping http away from public hosts
// was validateCoingeckoBaseUrl, a single function on a single path:
// any other code path that ever fetched an http URL would have gone
// out in cleartext unchecked.
//
// This module is the second, independent layer. It enforces the same
// rule the base-URL validator applies — plain http (and ws) is
// allowed ONLY to local or private-network addresses — over EVERY
// fetch the app makes:
//
//   - fetchWithTimeout (the wrapper behind the CoinGecko client, the
//     Jupiter client and the GeckoTerminal fallbacks) asserts the
//     policy on every call;
//   - installCleartextGuard() wraps the global fetch once at app
//     startup, which also covers consumers that call fetch directly,
//     such as the Solana RPC transports from @solana/kit;
//   - installCleartextGuard() also wraps the global WebSocket
//     constructor with the same URL policy. `ws:` was in
//     CLEARTEXT_SCHEMES from the start, but while only fetch was
//     wrapped a raw `new WebSocket('ws://…')` would have bypassed
//     this layer entirely (gap noted by Accio's verification of
//     f339de7). Nothing in the app opens a WebSocket today; the
//     wrap exists so the first future use is covered by default
//     instead of silently unguarded.
//
// The two layers disagree on purpose in one place: this app-layer
// guard still allows http to private LAN addresses (that is the
// documented self-hosted proxy policy), while the platform config
// now blocks even those at the OS level and only lets localhost
// through. The stricter layer wins on device; this guard exists so
// the policy never again rests on one function, and so it keeps
// holding if the platform config is ever loosened. Native image
// loading does not pass through JS fetch at all — it is governed by
// the platform config alone, which is default-deny now.

// Local / private-network host test. Moved here from
// markets/data-access/coingecko-base-url.ts (which re-exports it) so
// the base-URL validator and this guard share ONE definition of
// "local or private" and can never drift apart.
export function isLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host === '::1') {
    return true
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!ipv4) {
    return false
  }
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])]
  if (a === 127 || a === 10) {
    return true
  }
  if (a === 192 && b === 168) {
    return true
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true
  }
  return false
}

// Schemes that carry traffic in cleartext and are therefore subject
// to the private-only rule. Everything else (https, wss, data, blob,
// file, ...) is not cleartext network traffic and passes untouched.
const CLEARTEXT_SCHEMES = new Set(['http:', 'ws:'])

function urlOf(input: unknown): string | undefined {
  if (typeof input === 'string') {
    return input
  }
  if (typeof URL !== 'undefined' && input instanceof URL) {
    return input.toString()
  }
  if (typeof input === 'object' && input !== null && 'url' in input) {
    const url = (input as { url: unknown }).url
    return typeof url === 'string' ? url : undefined
  }
  return undefined
}

// The policy itself: may this URL be fetched at all?
// - https / wss / non-network schemes: always allowed.
// - http / ws: allowed only to a local or private-network host.
// - unparseable input: allowed only when it does not even claim to be
//   a cleartext URL (fetch itself will fail on garbage); a string
//   that starts with a cleartext scheme but cannot be parsed is
//   refused, never waved through.
export function isCleartextPolicySatisfied(rawUrl: string): boolean {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return !/^(http|ws):\/\//i.test(rawUrl.trim())
  }
  if (!CLEARTEXT_SCHEMES.has(url.protocol)) {
    return true
  }
  return isLocalOrPrivateHost(url.hostname)
}

export function cleartextBlockedError(rawUrl: string): Error {
  return new Error(
    `Blocked cleartext request to ${rawUrl}: plain http is only allowed to local or private-network addresses (SeekerScope cleartext guard).`,
  )
}

// Assert the policy for one URL. Throws synchronously so callers like
// fetchWithTimeout fail before any byte leaves the device.
export function assertCleartextAllowed(rawUrl: string): void {
  if (!isCleartextPolicySatisfied(rawUrl)) {
    throw cleartextBlockedError(rawUrl)
  }
}

type FetchLike = (...args: never[]) => Promise<Response>

const GUARDED_MARKER = '__seekerscopeCleartextGuarded'

// Wrap a fetch implementation with the policy. The wrapped function
// rejects blocked requests WITHOUT calling the underlying fetch, and
// passes everything else through untouched (same arguments, same
// return value).
export function wrapFetchWithCleartextGuard<F extends FetchLike>(fetchImpl: F): F {
  const wrapped = async (...args: unknown[]): Promise<Response> => {
    const rawUrl = urlOf(args[0])
    if (rawUrl !== undefined) {
      assertCleartextAllowed(rawUrl)
    }
    return (fetchImpl as unknown as (...a: unknown[]) => Promise<Response>)(...args)
  }
  Object.defineProperty(wrapped, GUARDED_MARKER, { value: true })
  return wrapped as unknown as F
}

export function isFetchGuarded(fetchImpl: unknown): boolean {
  return (
    typeof fetchImpl === 'function' &&
    (fetchImpl as unknown as Record<string, unknown>)[GUARDED_MARKER] === true
  )
}

type WebSocketConstructorLike = new (...args: never[]) => object

const WEBSOCKET_GUARDED_MARKER = '__seekerscopeCleartextGuardedWebSocket'

// Wrap a WebSocket constructor with the same URL policy as fetch:
// the constructor asserts the policy on its URL argument BEFORE the
// underlying socket is created, so a blocked ws:// URL never opens a
// connection. Allowed URLs construct the real socket untouched (all
// arguments forwarded; the subclass inherits the implementation's
// statics such as CONNECTING / OPEN / CLOSED).
export function wrapWebSocketWithCleartextGuard<W extends WebSocketConstructorLike>(WebSocketImpl: W): W {
  class GuardedWebSocket extends (WebSocketImpl as unknown as new (...args: unknown[]) => object) {
    constructor(...args: unknown[]) {
      const rawUrl = urlOf(args[0])
      if (rawUrl !== undefined) {
        assertCleartextAllowed(rawUrl)
      }
      super(...args)
    }
  }
  Object.defineProperty(GuardedWebSocket, WEBSOCKET_GUARDED_MARKER, { value: true })
  return GuardedWebSocket as unknown as W
}

export function isWebSocketGuarded(ctor: unknown): boolean {
  return (
    typeof ctor === 'function' &&
    (ctor as unknown as Record<string, unknown>)[WEBSOCKET_GUARDED_MARKER] === true
  )
}

// Install the guard on the global fetch and the global WebSocket
// constructor. Idempotent: installing twice never double-wraps.
// Called once from install-cleartext-guard.ts, the side-effect module
// the root layout imports FIRST (finding N20), so the wrappers are in
// place before any other module — including transports that snapshot
// the globals at evaluation time — is evaluated.
export function installCleartextGuard(): void {
  const globalFetch = globalThis.fetch as FetchLike | undefined
  if (typeof globalFetch === 'function' && !isFetchGuarded(globalFetch)) {
    globalThis.fetch = wrapFetchWithCleartextGuard(globalFetch) as typeof fetch
  }
  const globals = globalThis as unknown as { WebSocket?: unknown }
  if (typeof globals.WebSocket === 'function' && !isWebSocketGuarded(globals.WebSocket)) {
    globals.WebSocket = wrapWebSocketWithCleartextGuard(globals.WebSocket as WebSocketConstructorLike)
  }
}
