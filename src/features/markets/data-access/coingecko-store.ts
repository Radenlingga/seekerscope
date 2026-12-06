import { atom } from 'nanostores'
import * as SecureStore from 'expo-secure-store'
import { createMMKV } from 'react-native-mmkv'

import { validateCoingeckoBaseUrl } from '@/features/markets/data-access/coingecko-base-url'
import {
  loadProxyToken,
  persistProxyToken,
  persistProxyTokenClear,
  type LegacyTokenStorage,
  type SecureTokenStorage,
} from '@/features/markets/data-access/coingecko-proxy-token-storage'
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

// Resets the base URL and clears the proxy token. The in-memory
// reset applies immediately; the returned promise reports whether
// the token clear actually persisted (finding N14) — a failed
// secure delete is retried by the next load's migration pass, but
// the caller can now say so instead of claiming a clean reset.
export async function resetCoingeckoBaseUrl(): Promise<boolean> {
  storage.remove(STORAGE_KEY)
  proxyTokenTouched = true
  $coingeckoBaseUrl.set(DEFAULT_COINGECKO_BASE_URL)
  $coingeckoProxyToken.set('')
  setActiveCoingeckoProxyToken('')
  return persistProxyTokenClear(secureTokenStorage, legacyTokenStorage)
}

// Optional shared token for a self-hosted proxy that requires one
// (proxy/server.mjs, PROXY_ACCESS_TOKEN). Sent as the x-proxy-token
// header on every CoinGecko request; empty means no header.
//
// Since v1.3.7 (finding N12) the token's durable home is the
// platform secure storage, not plaintext MMKV. Secure storage is
// asynchronous, so the atom starts empty and the stored value is
// loaded (and any legacy plaintext value migrated) in the
// background right away; a CoinGecko request fired in that brief
// window goes out without the header and is covered by the query
// client's bounded retries.
const secureTokenStorage: SecureTokenStorage = {
  delete: (key) => SecureStore.deleteItemAsync(key),
  get: (key) => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value),
}
const legacyTokenStorage: LegacyTokenStorage = {
  get: () => storage.getString(PROXY_TOKEN_STORAGE_KEY),
  remove: () => {
    storage.remove(PROXY_TOKEN_STORAGE_KEY)
  },
}

// Set when the user edits or resets the token before the background
// load lands, so a late load result can never overwrite a fresher
// explicit value.
let proxyTokenTouched = false

export const $coingeckoProxyToken = atom<string>('')

void loadProxyToken(secureTokenStorage, legacyTokenStorage)
  .then((loaded) => {
    if (!proxyTokenTouched && loaded !== '') {
      $coingeckoProxyToken.set(loaded)
      setActiveCoingeckoProxyToken(loaded)
    }
  })
  .catch(() => {
    // Secure storage unavailable: the session simply runs without
    // a proxy token (the public API path), and the next launch
    // retries the load and migration.
  })

// Applies a new proxy token for this session and persists it to
// secure storage. The returned promise resolves true only when the
// value actually persisted (finding N14): the session value above
// applies either way and persistence is retried on the next save or
// launch — the token is never written back to plaintext as a
// fallback — but the Settings screen waits for this result before
// it may tell the user the token was saved.
export async function setCoingeckoProxyToken(value: string): Promise<boolean> {
  const trimmed = value.trim()
  proxyTokenTouched = true
  $coingeckoProxyToken.set(trimmed)
  setActiveCoingeckoProxyToken(trimmed)
  return persistProxyToken(secureTokenStorage, legacyTokenStorage, trimmed)
}
