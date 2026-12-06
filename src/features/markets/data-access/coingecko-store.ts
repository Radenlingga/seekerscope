import { atom } from 'nanostores'
import { createMMKV } from 'react-native-mmkv'

import { setActiveCoingeckoProxyToken } from '@/features/markets/data-access/coingecko-token'

export const DEFAULT_COINGECKO_BASE_URL = 'https://api.coingecko.com/api/v3'
const STORAGE_ID = 'seekerscope'
const STORAGE_KEY = 'seekerscope:coingecko-base-url'
const PROXY_TOKEN_STORAGE_KEY = 'seekerscope:coingecko-proxy-token'

const storage = createMMKV({ id: STORAGE_ID })

// Base URL validation (v1.3.7, finding B3). Before this, any string was
// accepted and stored permanently, so a social-engineered URL became
// the source of every price the app shows. Rules:
// - only http/https URLs;
// - the official CoinGecko hosts are always allowed;
// - any other host (a self-hosted proxy) must use https, EXCEPT local
//   or private-network addresses, where plain http is the norm for a
//   proxy on the user's own machine or LAN.
const OFFICIAL_HOSTS = new Set(['api.coingecko.com', 'pro-api.coingecko.com'])

function isLocalOrPrivateHost(hostname: string): boolean {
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
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return undefined
  }
  if (OFFICIAL_HOSTS.has(url.hostname.toLowerCase())) {
    return normalized
  }
  if (url.protocol === 'https:' || isLocalOrPrivateHost(url.hostname)) {
    return normalized
  }
  return undefined
}

const stored = storage.getString(STORAGE_KEY)
const validatedStored = stored && stored.length > 0 ? validateCoingeckoBaseUrl(stored) : undefined
// A stored value that fails validation (e.g. saved before v1.3.7) is
// dropped rather than kept as the price source.
const initial = validatedStored ?? DEFAULT_COINGECKO_BASE_URL
if (stored && !validatedStored) {
  storage.remove(STORAGE_KEY)
}

export const $coingeckoBaseUrl = atom<string>(initial)

// Saves a new base URL. Returns false (and keeps the previous URL,
// stored and in memory) when the value fails validation.
export function setCoingeckoBaseUrl(value: string): boolean {
  if (value.trim() === '') {
    resetCoingeckoBaseUrl()
    return true
  }
  const validated = validateCoingeckoBaseUrl(value)
  if (validated === undefined) {
    return false
  }
  storage.set(STORAGE_KEY, validated)
  $coingeckoBaseUrl.set(validated)
  return true
}

export function resetCoingeckoBaseUrl() {
  storage.remove(STORAGE_KEY)
  storage.remove(PROXY_TOKEN_STORAGE_KEY)
  $coingeckoBaseUrl.set(DEFAULT_COINGECKO_BASE_URL)
  $coingeckoProxyToken.set('')
  setActiveCoingeckoProxyToken('')
}

// Optional shared token for a self-hosted proxy that requires one
// (proxy/server.mjs, PROXY_ACCESS_TOKEN). Sent as the x-proxy-token
// header on every CoinGecko request; empty means no header.
const storedToken = storage.getString(PROXY_TOKEN_STORAGE_KEY) ?? ''
export const $coingeckoProxyToken = atom<string>(storedToken)
setActiveCoingeckoProxyToken(storedToken)

export function setCoingeckoProxyToken(value: string) {
  const trimmed = value.trim()
  if (trimmed === '') {
    storage.remove(PROXY_TOKEN_STORAGE_KEY)
  } else {
    storage.set(PROXY_TOKEN_STORAGE_KEY, trimmed)
  }
  $coingeckoProxyToken.set(trimmed)
  setActiveCoingeckoProxyToken(trimmed)
}
