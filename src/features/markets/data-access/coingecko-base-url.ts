// Pure CoinGecko base URL validation (v1.3.7, finding B3), kept free
// of MMKV/React Native imports — the same split as coingecko-token —
// so the offline catalog checks can exercise it. Before v1.3.7 any
// string was accepted and stored permanently, so a social-engineered
// URL became the source of every price the app shows. Rules:
// - only http/https URLs;
// - the official CoinGecko hosts require https, exactly like any
//   other remote host (Accio re-review: the first draft let
//   http://api.coingecko.com through — official hosts get no http
//   exception);
// - plain http is allowed ONLY for a custom proxy on a local or
//   private-network address, where http is the norm for a proxy on
//   the user's own machine or LAN.
const OFFICIAL_HOSTS = new Set(['api.coingecko.com', 'pro-api.coingecko.com'])

export function isOfficialCoingeckoHost(hostname: string): boolean {
  return OFFICIAL_HOSTS.has(hostname.toLowerCase())
}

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

// Returns the normalized base URL when the value passes validation,
// or undefined when it must be rejected.
export function validateCoingeckoBaseUrl(value: string): string | undefined {
  const normalized = value.trim().replace(/\/+$/, '')
  if (normalized === '') {
    return undefined
  }
  let url: URL
  try {
    url = new URL(normalized)
  } catch {
    return undefined
  }
  if (url.protocol === 'https:') {
    return normalized
  }
  if (url.protocol === 'http:' && isLocalOrPrivateHost(url.hostname)) {
    return normalized
  }
  return undefined
}
