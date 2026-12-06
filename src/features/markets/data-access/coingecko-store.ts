import { atom } from 'nanostores'
import { createMMKV } from 'react-native-mmkv'

import { validateCoingeckoBaseUrl } from '@/features/markets/data-access/coingecko-base-url'
import { setActiveCoingeckoProxyToken } from '@/features/markets/data-access/coingecko-token'

// Base URL validation lives in the pure coingecko-base-url module
// (finding B3); re-exported here so existing imports keep working.
export { validateCoingeckoBaseUrl }

export const DEFAULT_COINGECKO_BASE_URL = 'https://api.coingecko.com/api/v3'
const STORAGE_ID = 'seekerscope'
const STORAGE_KEY = 'seekerscope:coingecko-base-url'
const PROXY_TOKEN_STORAGE_KEY = 'seekerscope:coingecko-proxy-token'

const storage = createMMKV({ id: STORAGE_ID })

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
