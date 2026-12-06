// Pure Solana RPC cluster URL validation (v1.3.7, finding N4 from
// Accio's deepening round), kept free of React Native / wallet-kit
// imports so the offline checks can exercise it.
//
// Before this round the cluster URL was a free-text field end to
// end: createAppCluster only trimmed it, updateClusterUrl validated
// nothing, and a stored URL was loaded through the same unvalidated
// path. Once cleartext to private addresses is allowed at all, an
// http:// RPC on a PUBLIC host becomes fully functional — and every
// piece of display state (balances, token accounts, blockhashes,
// the fee estimate a send is checked against) is whatever that RPC
// says it is. That is state spoofing, not fund theft — signatures
// still happen in the wallet — but a user pasting a "faster RPC"
// link could be shown a wallet that does not exist.
//
// The policy is deliberately the SAME one the CoinGecko base URL
// validator applies, sharing the one local/private definition in
// core/util/cleartext-guard:
//   - the value must be a syntactically valid absolute URL;
//   - https is accepted for any host;
//   - http is accepted ONLY for localhost / private-range addresses
//     (a self-hosted validator on the user's own machine or LAN);
//   - everything else is rejected.
// The app-wide cleartext guard remains the second layer underneath
// this field-level validation.
//
// One cluster-specific case: an EMPTY URL is valid input and means
// "this cluster is disabled" (the settings screen documents exactly
// that, and the localnet default is empty). validateClusterUrl
// therefore returns '' for empty input instead of rejecting it.
import { isLocalOrPrivateHost } from '@/features/core/util/cleartext-guard'

// Returns the normalized URL (possibly '' for the disabled-cluster
// case) when the value passes validation, or undefined when it must
// be rejected.
export function validateClusterUrl(value: string): string | undefined {
  const normalized = value.trim().replace(/\/+$/, '')
  if (normalized === '') {
    return ''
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

// Resolution for a URL coming back OUT of storage (or any other
// untrusted source): the stored value wins only when it validates;
// otherwise the known-good fallback (the built-in default for that
// cluster) takes its place. A URL stored by an older, unvalidated
// version of the app can therefore never resurrect a public http
// RPC at load time.
export function resolveStoredClusterUrl(storedUrl: string | undefined, fallbackUrl: string): string {
  if (storedUrl === undefined) {
    return fallbackUrl
  }
  const validated = validateClusterUrl(storedUrl)
  return validated === undefined ? fallbackUrl : validated
}
