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
//
// The local/private test itself lives in core/util/cleartext-guard
// and is re-exported here: the app-wide cleartext guard and this
// validator share one definition, so the two layers of the cleartext
// policy can never drift apart (finding N1).
import { isLocalOrPrivateHost } from '@/features/core/util/cleartext-guard'

export { isLocalOrPrivateHost }

const OFFICIAL_HOSTS = new Set(['api.coingecko.com', 'pro-api.coingecko.com'])

export function isOfficialCoingeckoHost(hostname: string): boolean {
  // A trailing dot is the DNS root label: "api.coingecko.com." is a
  // valid spelling of the same host and resolves to the same server,
  // so it is stripped before matching (finding N18 — the dotted form
  // was not recognized as official, so the proxy token was attached
  // to a request that went to CoinGecko itself, the exact leak the
  // predicate exists to close).
  return OFFICIAL_HOSTS.has(hostname.toLowerCase().replace(/\.$/, ''))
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
